import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { canonicalizeIdentifiers, MAX_PLAYER_ENTITY_VALUES, type PlayerEntity } from './player-library.js';
import { playerNameSchema } from './schemas.js';
import { canonicalEntityRedirects, listPlayerLibrary, MAX_AUTOMATIC_EVIDENCE_BYTES, MAX_ENTITY_REDIRECTS, readAutomaticIdentityEvidence, readEntityRedirects, type EntityRedirect } from './library-store.js';
import { createSubmissionReconciler } from './library-submission-reconcile.js';
import { automaticIdentityGroups, type AutomaticIdentityEvidence } from './library-identity-policy.js';
import { buildConflictResolutionGroups } from './library-conflict-resolution.js';
import {
  createRejectionRule,
  listActiveRejectionRules,
  revokeRejectionRule,
  revokeRestoredRejectionRules,
  type CreateRejectionRuleInput,
  type RejectionRule,
} from './library-rejection-rules.js';
import { decryptLicenseKey } from './license-vault.js';

export const LIBRARY_ADMIN_MAX_BYTES = 256 * 1024;
export const revisionSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const libraryReviewGuardSchema = z.object({ revision: revisionSchema, submissionRevision: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const entityIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const valueSchema = z.string().max(128).refine(value => value.trim().length > 0 && !/[\u0000-\u001f]/u.test(value));
export const adminEntitySchema = z.object({
  entityId: entityIdSchema.optional(),
  names: z.array(playerNameSchema.pipe(valueSchema)).min(1).max(MAX_PLAYER_ENTITY_VALUES),
  gameIds: z.array(valueSchema).max(MAX_PLAYER_ENTITY_VALUES),
}).strip();
const payloadSchema = z.object({ entities: z.array(adminEntitySchema).min(1).max(10_000) }).strict();
const fields = ['names', 'gameIds'] as const;
export interface OwnershipConflict { kind: typeof fields[number]; value: string; entityIds: string[]; entityNames?: string[] }
export interface GameIdDeleteRequestInput { entityId?: string; playerName: string; gameId: string }
export interface GameIdDeleteRequest { entityId: string; playerName: string; gameId: string }
export class LibraryAdminError extends Error {
  constructor(
    public status: number,
    public code: string,
    public conflicts: OwnershipConflict[] = [],
    public extra?: Record<string, unknown>,
  ) { super(code); }
}
const key = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase();
function boundedJson(text: string): unknown {
  if (Buffer.byteLength(text, 'utf8') > LIBRARY_ADMIN_MAX_BYTES) throw new LibraryAdminError(413, 'library_too_large');
  // Bound nesting before JSON.parse, including adversarial arrays unrelated to the expected schema.
  let depth = 0; let quoted = false; let escaped = false;
  for (const character of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === '{' || character === '[') {
      if (++depth > 16) throw new LibraryAdminError(400, 'invalid_library');
    } else if (character === '}' || character === ']') depth--;
  }
  try { return JSON.parse(text); } catch { throw new LibraryAdminError(400, 'invalid_library'); }
}
export function parseAdminEntities(payload: unknown, fallbackId?: (index: number) => string): PlayerEntity[] {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) throw new LibraryAdminError(400, 'invalid_library');
  if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > LIBRARY_ADMIN_MAX_BYTES) throw new LibraryAdminError(413, 'library_too_large');
  const entities = parsed.data.entities.map((entity, index) => ({
    entityId: entity.entityId ?? fallbackId?.(index) ?? `player-${randomUUID()}`,
    names: canonicalizeIdentifiers(entity.names), gameIds: canonicalizeIdentifiers(entity.gameIds),
  }));
  if (new Set(entities.map(entity => entity.entityId)).size !== entities.length) throw new LibraryAdminError(400, 'duplicate_entity_id');
  return entities;
}
export function parseLibraryImport(text: string): PlayerEntity[] {
  if (Buffer.byteLength(text, 'utf8') > LIBRARY_ADMIN_MAX_BYTES) throw new LibraryAdminError(413, 'library_too_large');
  text = text.replace(/^\uFEFF/u, '').trim();
  if (text.startsWith('{') || text.startsWith('[')) {
    const envelope = z.object({ entities: z.unknown(), revision: revisionSchema.optional(), schemaVersion: z.literal(2).optional() }).strict().safeParse(boundedJson(text));
    if (!envelope.success) throw new LibraryAdminError(400, 'invalid_library');
    return parseAdminEntities({ entities: envelope.data.entities });
  }
  const rows = new Map<string, PlayerEntity>();
  for (const [index, raw] of text.split(/\r?\n/u).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('//')) continue;
    const separator = line.search(/[=＝]/u);
    const name = line.slice(0, separator).trim();
    const ids = line.slice(separator + 1).trim();
    if (separator < 1 || !ids) throw new LibraryAdminError(400, `invalid_import_line_${index + 1}`);
    let values: string[];
    if (/[()（）]/u.test(ids)) {
      values = [];
      let cursor = 0;
      while (cursor < ids.length) {
        if (/\s/u.test(ids[cursor])) { cursor++; continue; }
        const close = ids[cursor] === '(' ? ')' : ids[cursor] === '（' ? '）' : '';
        const end = close ? ids.indexOf(close, cursor + 1) : -1;
        const value = ids.slice(cursor + 1, end);
        if (end < 0 || !value.trim() || /[()（）]/u.test(value)) throw new LibraryAdminError(400, `invalid_import_line_${index + 1}`);
        values.push(value); cursor = end + 1;
      }
    } else values = ids.split(/[,，;；]/u);
    const row = rows.get(key(name)) ?? { entityId: `legacy-${createHash('sha256').update(key(name)).digest('hex').slice(0, 24)}`, names: [name], gameIds: [] };
    row.gameIds.push(...values);
    rows.set(key(name), row);
  }
  return parseAdminEntities({ entities: [...rows.values()] });
}
export function ownershipConflicts(entities: readonly PlayerEntity[]): OwnershipConflict[] {
  const result: OwnershipConflict[] = [];
  for (const field of ['names'] as const) {
    const owners = new Map<string, { value: string; ids: Set<string> }>();
    for (const entity of entities) for (const value of entity[field]) {
      const entry = owners.get(key(value)) ?? { value, ids: new Set<string>() };
      entry.ids.add(entity.entityId); owners.set(key(value), entry);
    }
    for (const entry of owners.values()) if (entry.ids.size > 1) result.push({ kind: field, value: entry.value, entityIds: [...entry.ids] });
  }
  return result;
}
export function gameIdOwnershipConflicts(entities: readonly PlayerEntity[]): OwnershipConflict[] {
  const result: OwnershipConflict[] = [];
  const owners = new Map<string, { value: string; ids: Set<string> }>();
  for (const entity of entities) for (const value of entity.gameIds) {
    const entry = owners.get(key(value)) ?? { value, ids: new Set<string>() };
    entry.ids.add(entity.entityId); owners.set(key(value), entry);
  }
  for (const entry of owners.values()) if (entry.ids.size > 1) result.push({ kind: 'gameIds', value: entry.value, entityIds: [...entry.ids] });
  return result;
}
export function newGameIdConflicts(previous: readonly PlayerEntity[], next: readonly PlayerEntity[]): OwnershipConflict[] {
  const previousOwners = new Map<string, Set<string>>();
  for (const entity of previous) {
    for (const value of entity.gameIds) {
      const norm = key(value);
      const set = previousOwners.get(norm) ?? new Set<string>();
      set.add(entity.entityId);
      previousOwners.set(norm, set);
    }
  }
  return gameIdOwnershipConflicts(next).filter(conflict => {
    const prior = previousOwners.get(key(conflict.value));
    if (!prior || prior.size < 2) return true;
    // Allow unrelated edits while legacy public duplicates remain; block any new entity claiming the duplicate ID.
    return conflict.entityIds.some(entityId => !prior.has(entityId));
  });
}
export function requireLibraryRevision(db: Database.Database, revision: number) {
  const library = listPlayerLibrary(db);
  if (library.revision !== revision) throw new LibraryAdminError(409, 'stale_revision');
  return library;
}
function additiveEntities(existing: PlayerEntity[], incoming: PlayerEntity[]): PlayerEntity[] {
  const byId = new Map(existing.map(entity => [entity.entityId, structuredClone(entity)]));
  for (const entity of incoming) {
    const current = byId.get(entity.entityId);
    if (!current) byId.set(entity.entityId, structuredClone(entity));
    else for (const field of fields) current[field] = canonicalizeIdentifiers([...current[field], ...entity[field]]);
  }
  return [...byId.values()];
}
function normalizePublicEntities(previous: PlayerEntity[], incoming: PlayerEntity[], evidence: AutomaticIdentityEvidence = new Map(), automatic = true) {
  const existing = new Set(previous.map(entity => entity.entityId));
  const byId = new Map(incoming.map(entity => [entity.entityId, entity]));
  const targets = new Map<string, string>();
  const groups = (automatic ? automaticIdentityGroups(incoming, evidence) : []).map(ids => ids.sort((a, b) =>
    Number(existing.has(b)) - Number(existing.has(a)) || (a < b ? -1 : a > b ? 1 : 0)));
  const nextEvidence = new Map([...evidence].filter(([id]) => byId.has(id)));
  const members = new Map<string, string[]>();
  for (const ids of groups) {
    const target = ids[0];
    // Capture each constituent before replacing the target with its public union.
    const originals = ids.flatMap(id => evidence.get(id) ?? [byId.get(id)!]);
    for (const id of ids) nextEvidence.delete(id);
    nextEvidence.set(target, originals);
    members.set(target, ids);
    for (const id of ids) targets.set(id, target);
    byId.set(target, additiveEntities([byId.get(target)!], ids.slice(1).map(id => ({ ...byId.get(id)!, entityId: target })))[0]);
  }
  const entities = incoming.filter(entity => !targets.has(entity.entityId) || targets.get(entity.entityId) === entity.entityId)
    .map(entity => byId.get(entity.entityId)!);
  // Report original members so partial review blocks every source represented by a conflicting union.
  // Game IDs are allowed to be shared across multiple players; only player names retain unique ownership.
  const nameConflicts = ownershipConflicts(entities);
  const conflicts = nameConflicts.map(conflict => {
    const resolvedIds = conflict.entityIds.flatMap(id => members.get(id) ?? [id]);
    const entityNames = resolvedIds.map(id => {
      const ent = byId.get(id) ?? incoming.find(item => item.entityId === id);
      return ent?.names?.length ? ent.names.slice(0, 2).join('/') : id;
    });
    return { ...conflict, entityIds: resolvedIds, entityNames };
  });
  return { entities, conflicts, groups, targets, evidence: nextEvidence };
}
export function projectedLibrary(existing: PlayerEntity[], incoming: PlayerEntity[], evidence: AutomaticIdentityEvidence = new Map()) {
  const { entities, conflicts, groups } = normalizePublicEntities(existing, additiveEntities(existing, incoming), evidence);
  return { entities, conflicts, automaticGroups: groups };
}
export interface LibraryPublishDiff {
  addedPlayers: Array<{ playerName: string; names: string[]; gameIds: string[] }>;
  removedPlayers: Array<{ playerName: string; names: string[]; gameIds: string[] }>;
  updatedPlayers: Array<{
    playerName: string;
    addedNames: string[];
    removedNames: string[];
    addedGameIds: string[];
    removedGameIds: string[];
  }>;
  counts: {
    addedPlayers: number;
    removedPlayers: number;
    addedNames: number;
    removedNames: number;
    addedGameIds: number;
    removedGameIds: number;
  };
  summary: string;
}

export function computeLibraryDiff(
  previous: readonly PlayerEntity[],
  next: readonly PlayerEntity[],
): LibraryPublishDiff {
  const prevById = new Map(previous.map(entity => [entity.entityId, entity]));
  const nextById = new Map(next.map(entity => [entity.entityId, entity]));
  const addedPlayers: LibraryPublishDiff['addedPlayers'] = [];
  const removedPlayers: LibraryPublishDiff['removedPlayers'] = [];
  const updatedPlayers: LibraryPublishDiff['updatedPlayers'] = [];
  let addedNameCount = 0;
  let removedNameCount = 0;
  let addedGameIdCount = 0;
  let removedGameIdCount = 0;

  for (const entity of next) {
    const old = prevById.get(entity.entityId);
    const playerName = entity.names.join(' / ') || entity.entityId;
    if (!old) {
      addedGameIdCount += entity.gameIds.length;
      if (addedPlayers.length < 40) {
        addedPlayers.push({ playerName, names: [...entity.names], gameIds: entity.gameIds.slice(0, 30) });
      }
      continue;
    }
    const oldNameKeys = new Set(old.names.map(key));
    const nextNameKeys = new Set(entity.names.map(key));
    const addedNames = entity.names.filter(n => !oldNameKeys.has(key(n)));
    const removedNames = old.names.filter(n => !nextNameKeys.has(key(n)));
    const oldGidKeys = new Set(old.gameIds.map(key));
    const nextGidKeys = new Set(entity.gameIds.map(key));
    const addedGameIds = entity.gameIds.filter(g => !oldGidKeys.has(key(g)));
    const removedGameIds = old.gameIds.filter(g => !nextGidKeys.has(key(g)));
    addedNameCount += addedNames.length;
    removedNameCount += removedNames.length;
    addedGameIdCount += addedGameIds.length;
    removedGameIdCount += removedGameIds.length;
    if (addedNames.length || removedNames.length || addedGameIds.length || removedGameIds.length) {
      if (updatedPlayers.length < 60) {
        updatedPlayers.push({
          playerName,
          addedNames: addedNames.slice(0, 20),
          removedNames: removedNames.slice(0, 20),
          addedGameIds: addedGameIds.slice(0, 30),
          removedGameIds: removedGameIds.slice(0, 30),
        });
      }
    }
  }

  for (const old of previous) {
    if (nextById.has(old.entityId)) continue;
    removedGameIdCount += old.gameIds.length;
    if (removedPlayers.length < 40) {
      removedPlayers.push({
        playerName: old.names.join(' / ') || old.entityId,
        names: [...old.names],
        gameIds: old.gameIds.slice(0, 30),
      });
    }
  }

  const totalAddedPlayers = next.filter(e => !prevById.has(e.entityId)).length;
  const totalRemovedPlayers = previous.filter(e => !nextById.has(e.entityId)).length;
  const parts: string[] = [];
  if (totalAddedPlayers) parts.push(`新增选手 ${totalAddedPlayers} 位`);
  if (totalRemovedPlayers) parts.push(`删除选手 ${totalRemovedPlayers} 位`);
  if (addedNameCount || removedNameCount) {
    const segs: string[] = [];
    if (addedNameCount) segs.push(`+${addedNameCount}`);
    if (removedNameCount) segs.push(`-${removedNameCount}`);
    parts.push(`别名 ${segs.join('/')}`);
  }
  if (addedGameIdCount || removedGameIdCount) {
    const segs: string[] = [];
    if (addedGameIdCount) segs.push(`+${addedGameIdCount}`);
    if (removedGameIdCount) segs.push(`-${removedGameIdCount}`);
    parts.push(`游戏ID ${segs.join('/')}`);
  }

  return {
    addedPlayers,
    removedPlayers,
    updatedPlayers,
    counts: {
      addedPlayers: totalAddedPlayers,
      removedPlayers: totalRemovedPlayers,
      addedNames: addedNameCount,
      removedNames: removedNameCount,
      addedGameIds: addedGameIdCount,
      removedGameIds: removedGameIdCount,
    },
    summary: parts.length ? parts.join(' · ') : '无内容变化',
  };
}

function saveLibrarySnapshot(
  db: Database.Database,
  revision: number,
  entities: readonly PlayerEntity[],
  redirects: readonly EntityRedirect[],
  now: number,
  source: string,
  diff?: LibraryPublishDiff,
) {
  db.prepare(`INSERT INTO player_library_snapshots (revision, created_at, source, entities_json, redirects_json, diff_json)
    VALUES (?, ?, ?, ?, ?, ?)`).run(
    revision,
    now,
    source,
    JSON.stringify(entities),
    JSON.stringify(redirects),
    JSON.stringify(diff ?? {}),
  );
  // Keep latest 50 snapshots so rollback is always fast and storage stays tiny.
  db.prepare(`DELETE FROM player_library_snapshots
    WHERE id NOT IN (SELECT id FROM player_library_snapshots ORDER BY id DESC LIMIT 50)`).run();
}

export interface LibrarySnapshotActor {
  kind: 'client_admin' | 'admin' | 'rollback';
  deviceId?: string;
  licenseId?: number;
  broadcasterName?: string;
  licenseLabel?: string;
  groupName?: string;
  maskedKey?: string;
}

export interface LibrarySnapshotSummary {
  id: number;
  revision: number;
  createdAt: number;
  source: string;
  entityCount: number;
  gameIdCount: number;
  diff: LibraryPublishDiff | null;
  actor: LibrarySnapshotActor;
}

function maskLicenseKeyPreview(rawKey: string): string {
  const s = rawKey.trim();
  if (s.length <= 8) return s;
  if (s.length <= 14) return `${s.slice(0, 4)}****${s.slice(-4)}`;
  return `${s.slice(0, 8)}****${s.slice(-4)}`;
}

function resolveSnapshotActor(db: Database.Database, source: string): LibrarySnapshotActor {
  if (source.startsWith('rollback:')) return { kind: 'rollback' };
  if (!source.startsWith('client_admin:')) return { kind: 'admin' };
  const rest = source.slice('client_admin:'.length);
  const licMatch = rest.match(/^(.+?):lic#(\d+)$/);
  const deviceId = licMatch ? licMatch[1] : rest;
  const explicitLicenseId = licMatch ? Number(licMatch[2]) : null;
  const actor: LibrarySnapshotActor = { kind: 'client_admin', deviceId };
  try {
    const licRow = (explicitLicenseId
      ? db.prepare(`SELECT id, label, broadcaster_group_name, key_ciphertext, key_hash FROM licenses WHERE id = ? LIMIT 1`).get(explicitLicenseId)
      : db.prepare(`SELECT id, label, broadcaster_group_name, key_ciphertext, key_hash FROM licenses WHERE bound_device_id = ? ORDER BY library_admin DESC, id DESC LIMIT 1`).get(deviceId)
    ) as {
      id: number;
      label: string | null;
      broadcaster_group_name: string | null;
      key_ciphertext: string | null;
      key_hash: string;
    } | undefined;
    if (licRow) {
      actor.licenseId = licRow.id;
      if (licRow.label && licRow.label.trim()) actor.licenseLabel = licRow.label.trim();
      if (licRow.broadcaster_group_name && licRow.broadcaster_group_name.trim()) {
        actor.groupName = licRow.broadcaster_group_name.trim();
      }
      if (licRow.key_ciphertext) {
        try {
          actor.maskedKey = maskLicenseKeyPreview(decryptLicenseKey(db, licRow.key_ciphertext, licRow.key_hash));
        } catch { /* vault unavailable */ }
      }
    }
    const linkRow = (actor.licenseId
      ? db.prepare(`SELECT broadcaster_name FROM broadcaster_license_links WHERE license_id = ? ORDER BY updated_at DESC LIMIT 1`).get(actor.licenseId)
      : undefined
    ) as { broadcaster_name: string } | undefined
      ?? (db.prepare(`SELECT broadcaster_name FROM broadcaster_license_links WHERE license_device_id = ? ORDER BY updated_at DESC LIMIT 1`).get(deviceId) as { broadcaster_name: string } | undefined);
    if (linkRow?.broadcaster_name?.trim()) {
      actor.broadcasterName = linkRow.broadcaster_name.trim();
    }
  } catch { /* ignore attribution errors */ }
  return actor;
}

export function listLibrarySnapshots(db: Database.Database): LibrarySnapshotSummary[] {
  const rows = db.prepare(`SELECT id, revision, created_at, source, entities_json, diff_json
    FROM player_library_snapshots ORDER BY id DESC LIMIT 50`).all() as Array<{
    id: number;
    revision: number;
    created_at: number;
    source: string;
    entities_json: string;
    diff_json?: string;
  }>;
  return rows.map(row => {
    let entityCount = 0;
    let gameIdCount = 0;
    let diff: LibraryPublishDiff | null = null;
    try {
      const parsed = JSON.parse(row.entities_json) as PlayerEntity[];
      if (Array.isArray(parsed)) {
        entityCount = parsed.length;
        gameIdCount = parsed.reduce((sum, item) => sum + (Array.isArray(item.gameIds) ? item.gameIds.length : 0), 0);
      }
    } catch { /* ignore malformed */ }
    try {
      if (row.diff_json && row.diff_json !== '{}') {
        const parsedDiff = JSON.parse(row.diff_json) as LibraryPublishDiff;
        if (parsedDiff && typeof parsedDiff === 'object' && parsedDiff.counts) {
          diff = parsedDiff;
        }
      }
    } catch { /* ignore malformed */ }
    return {
      id: row.id,
      revision: row.revision,
      createdAt: row.created_at,
      source: row.source,
      entityCount,
      gameIdCount,
      diff,
      actor: resolveSnapshotActor(db, row.source),
    };
  });
}

function publishEntities(db: Database.Database, entities: PlayerEntity[], previous: PlayerEntity[], now: number,
  entityRedirects = readEntityRedirects(db, previous), manualTargetIds?: ReadonlySet<string>, snapshotSource = 'admin'): number {
  const prevRevision = (db.prepare('SELECT revision FROM player_library_meta WHERE id=1').get() as { revision: number }).revision;
  entities = entities.length ? parseAdminEntities({ entities }) : [];
  const beforeRedirects = readEntityRedirects(db, previous);
  const beforeEvidence = readAutomaticIdentityEvidence(db);
  const sourceEntities = new Map(entities.map(entity => [entity.entityId, entity]));
  const normalized = normalizePublicEntities(previous, entities, beforeEvidence, manualTargetIds === undefined);
  for (const targetEntityId of manualTargetIds ?? []) normalized.evidence.delete(targetEntityId);
  const { conflicts, groups, targets } = normalized;
  entities = normalized.entities;
  if (conflicts.length) throw new LibraryAdminError(409, 'ownership_conflict', conflicts);
  entityRedirects = [
    ...entityRedirects.map(item => ({ ...item, toEntityId: targets.get(item.toEntityId) ?? item.toEntityId })),
    ...groups.flatMap(ids => ids.slice(1).map(fromEntityId => ({ fromEntityId, toEntityId: ids[0] }))),
  ];
  if (entityRedirects.length > MAX_ENTITY_REDIRECTS) throw new LibraryAdminError(413, 'library_too_large');
  entityRedirects = canonicalEntityRedirects(entities, entityRedirects);
  if (Buffer.byteLength(JSON.stringify({ revision: Number.MAX_SAFE_INTEGER, entities, entityRedirects }), 'utf8') > LIBRARY_ADMIN_MAX_BYTES) throw new LibraryAdminError(413, 'library_too_large');
  // Validate the resulting additive union as well as each incoming entity.
  if (entities.length) parseAdminEntities({ entities });
  const evidenceRows = [...normalized.evidence].map(([id, originals]) => {
    if (originals.length > MAX_PLAYER_ENTITY_VALUES) throw new LibraryAdminError(413, 'library_too_large');
    return { id, json: JSON.stringify(originals) };
  });
  if (evidenceRows.reduce((bytes, row) => bytes + Buffer.byteLength(row.json, 'utf8'), 0) > MAX_AUTOMATIC_EVIDENCE_BYTES) {
    throw new LibraryAdminError(413, 'library_too_large');
  }
  const next = new Map(entities.map(entity => [entity.entityId, entity]));
  const old = new Map(previous.map(entity => [entity.entityId, entity]));
  let changed = JSON.stringify(beforeRedirects) !== JSON.stringify(entityRedirects);
  const same = (a: PlayerEntity, b: PlayerEntity) => fields.every(field =>
    JSON.stringify([...a[field]].sort()) === JSON.stringify([...b[field]].sort()));
  // Drop redirects that are no longer valid in the target projection (e.g. rollback or admin deletion).
  const nextRedirectMap = new Map(entityRedirects.map(redirect => [redirect.fromEntityId, redirect.toEntityId]));
  for (const prevRedirect of beforeRedirects) {
    if (!nextRedirectMap.has(prevRedirect.fromEntityId)) {
      db.prepare('DELETE FROM player_entity_redirects WHERE from_entity_id=?').run(prevRedirect.fromEntityId);
      changed = true;
    }
  }
  // Existing redirect targets must move before their old entity is cascade-deleted.
  for (const redirect of entityRedirects) {
    db.prepare('UPDATE player_entity_redirects SET to_entity_id=? WHERE from_entity_id=? AND to_entity_id<>?')
      .run(redirect.toEntityId, redirect.fromEntityId, redirect.toEntityId);
  }
  for (const entity of previous) if (!next.has(entity.entityId)) {
    db.prepare('DELETE FROM player_entities WHERE entity_id = ?').run(entity.entityId); changed = true;
  }
  // Remove changed ownership rows together before inserting the validated final projection.
  const updates = entities.filter(entity => !old.has(entity.entityId) || !same(entity, old.get(entity.entityId)!));
  for (const entity of updates) {
    db.prepare('DELETE FROM player_entity_names WHERE entity_id = ?').run(entity.entityId);
    db.prepare('DELETE FROM player_entity_identifiers WHERE entity_id = ?').run(entity.entityId);
  }
  for (const entity of updates) {
    db.prepare(`INSERT INTO player_entities (entity_id,created_at,updated_at) VALUES (?,?,?)
      ON CONFLICT(entity_id) DO UPDATE SET updated_at=excluded.updated_at`).run(entity.entityId, now, now);
    for (const name of entity.names) db.prepare('INSERT INTO player_entity_names (entity_id,name_norm,display_name) VALUES (?,?,?)').run(entity.entityId, key(name), name);
    for (const value of entity.gameIds) {
        db.prepare("INSERT INTO player_identifiers(kind,identifier_norm) VALUES('game',?) ON CONFLICT(kind,identifier_norm) DO NOTHING").run(key(value));
        db.prepare(`INSERT INTO player_identifier_spellings(identifier_id,display_value)
          SELECT identifier_id,? FROM player_identifiers WHERE kind='game' AND identifier_norm=?
          ON CONFLICT(identifier_id,display_value) DO NOTHING`).run(value, key(value));
        db.prepare(`INSERT INTO player_entity_identifiers(entity_id,identifier_id,spelling_id)
          SELECT ?,identifier_id,spelling_id FROM player_identifier_spellings JOIN player_identifiers USING(identifier_id)
          WHERE kind='game' AND identifier_norm=? AND display_value=?`).run(entity.entityId, key(value), value);
    }
    changed = true;
  }
  for (const redirect of entityRedirects) {
    db.prepare('INSERT INTO player_entity_redirects(from_entity_id,to_entity_id) VALUES(?,?) ON CONFLICT(from_entity_id) DO NOTHING')
      .run(redirect.fromEntityId, redirect.toEntityId);
  }
  for (const id of beforeEvidence.keys()) if (!normalized.evidence.has(id)) {
    db.prepare('DELETE FROM player_entity_auto_evidence WHERE entity_id=?').run(id);
    changed = true;
  }
  for (const row of evidenceRows) if (row.json !== JSON.stringify(beforeEvidence.get(row.id))) {
    db.prepare(`INSERT INTO player_entity_auto_evidence(entity_id,evidence_json) VALUES(?,?)
      ON CONFLICT(entity_id) DO UPDATE SET evidence_json=excluded.evidence_json`).run(row.id, row.json);
    changed = true;
  }
  const revokedRuleCount = revokeRestoredRejectionRules(db, entities, now);
  if (changed) {
    const publishDiff = computeLibraryDiff(previous, entities);
    saveLibrarySnapshot(db, prevRevision, previous, beforeRedirects, now, snapshotSource, publishDiff);
    db.prepare('UPDATE player_library_meta SET revision=revision+1 WHERE id=1').run();
  } else if (revokedRuleCount > 0) {
    db.prepare('UPDATE player_library_meta SET revision=revision+1 WHERE id=1').run();
  }
  const revision = (db.prepare('SELECT revision FROM player_library_meta WHERE id=1').get() as { revision: number }).revision;
  for (const ids of groups) {
    db.prepare(`INSERT INTO player_library_merge_audit(target_entity_id,revision,created_at,before_json,before_redirects_json,after_json,redirects_json,merge_kind,before_evidence_json,after_evidence_json)
      VALUES(?,?,?,?,?,?,?,'automatic',?,?)`).run(ids[0], revision, now,
      JSON.stringify(ids.map(id => old.get(id) ?? sourceEntities.get(id)!)), JSON.stringify(beforeRedirects),
      JSON.stringify(next.get(ids[0])), JSON.stringify(entityRedirects),
      JSON.stringify(Object.fromEntries(ids.map(id => [id, beforeEvidence.get(id) ?? [sourceEntities.get(id)!]]))),
      JSON.stringify({ [ids[0]]: normalized.evidence.get(ids[0]) }));
  }
  return revision;
}
export interface DeleteEntityOptions {
  purgeClients?: boolean;
  silenceRemoved?: boolean;
  clientDeleteRemoved?: boolean;
  cooldownDays?: number | null;
}

export function mutatePublicLibrary(db: Database.Database, revision: number, now: number,
  mode: 'create' | 'replace' | 'delete' | 'import', incoming: PlayerEntity[], entityId?: string,
  deleteOptions?: DeleteEntityOptions) {
  return db.transaction(() => {
    const current = requireLibraryRevision(db, revision);
    if (incoming.some(entity => current.entityRedirects.some(item => item.fromEntityId === entity.entityId))) {
      throw new LibraryAdminError(409, 'retired_entity_id');
    }
    const id = entityId ?? incoming[0]?.entityId;
    const previousEntity = (mode === 'delete' || mode === 'replace') ? current.entities.find(entity => entity.entityId === id) : undefined;
    const found = current.entities.some(entity => entity.entityId === id);
    if (mode === 'create' && found) throw new LibraryAdminError(409, 'entity_already_exists');
    if ((mode === 'replace' || mode === 'delete') && !found) throw new LibraryAdminError(404, 'entity_not_found');
    const projected = mode === 'import' ? additiveEntities(current.entities, incoming)
      : [...current.entities.filter(entity => mode === 'create' || entity.entityId !== id), ...incoming];
    const keptRedirects = mode === 'delete'
      ? current.entityRedirects.filter(item => item.toEntityId !== id && item.fromEntityId !== id)
      : undefined;
    const nextRevAfterPublish = publishEntities(db, projected, current.entities, now, keptRedirects);
    const alreadyBumped = nextRevAfterPublish > current.revision;
    let purgedRuleCount = 0;
    if (mode === 'delete' && previousEntity && deleteOptions?.purgeClients) {
      const cooldownDays = deleteOptions.cooldownDays === undefined ? 30 : deleteOptions.cooldownDays;
      const seenNames = new Set<string>();
      for (const name of previousEntity.names) {
        const clean = name.trim();
        if (!clean) continue;
        const norm = key(clean);
        if (seenNames.has(norm)) continue;
        seenNames.add(norm);
        createRejectionRule(db, {
          kind: 'player',
          entityId: previousEntity.entityId,
          targetName: clean,
          value: '',
          cooldownDays,
          clientDelete: true,
        }, now, { skipRevisionBump: alreadyBumped });
        purgedRuleCount += 1;
      }
    } else if (mode === 'replace' && previousEntity && deleteOptions?.silenceRemoved) {
      const cooldownDays = deleteOptions.cooldownDays === undefined ? 30 : deleteOptions.cooldownDays;
      const clientDelete = Boolean(deleteOptions.clientDeleteRemoved);
      const afterPublish = listPlayerLibrary(db);
      const resolvedId = afterPublish.entityRedirects.find(item => item.fromEntityId === id)?.toEntityId ?? id!;
      const updatedEntity = afterPublish.entities.find(entity => entity.entityId === resolvedId);
      const targetName = updatedEntity?.names[0] ?? previousEntity.names[0] ?? resolvedId;
      const nextNameKeys = new Set((updatedEntity?.names ?? []).map(key));
      const nextGameIdKeys = new Set((updatedEntity?.gameIds ?? []).map(key));

      const seenRemovedNames = new Set<string>();
      for (const oldName of previousEntity.names) {
        const clean = oldName.trim();
        if (!clean) continue;
        const norm = key(clean);
        if (nextNameKeys.has(norm) || seenRemovedNames.has(norm)) continue;
        seenRemovedNames.add(norm);
        createRejectionRule(db, {
          kind: 'alias',
          entityId: resolvedId,
          targetName,
          value: clean,
          cooldownDays,
          clientDelete,
        }, now, { skipRevisionBump: alreadyBumped });
        purgedRuleCount += 1;
      }

      const seenRemovedGameIds = new Set<string>();
      for (const oldGid of previousEntity.gameIds) {
        const clean = oldGid.trim();
        if (!clean) continue;
        const norm = key(clean);
        if (nextGameIdKeys.has(norm) || seenRemovedGameIds.has(norm)) continue;
        seenRemovedGameIds.add(norm);
        createRejectionRule(db, {
          kind: 'game_id',
          entityId: resolvedId,
          targetName,
          value: clean,
          cooldownDays,
          clientDelete,
        }, now, { skipRevisionBump: alreadyBumped });
        purgedRuleCount += 1;
      }
    }
    const published = listPlayerLibrary(db);
    const targetId = published.entityRedirects.find(item => item.fromEntityId === incoming[0]?.entityId)?.toEntityId ?? incoming[0]?.entityId;
    return { revision: published.revision, entity: published.entities.find(entity => entity.entityId === targetId), purgedRuleCount };
  }).immediate();
}

export function mergePublicLibrary(db: Database.Database, revision: number, now: number, targetEntityId: string, entityIds: string[]) {
  return db.transaction(() => {
    const current = requireLibraryRevision(db, revision);
    const selected = new Set(entityIds);
    if (selected.size < 2 || selected.size !== entityIds.length || !selected.has(targetEntityId)) throw new LibraryAdminError(400, 'invalid_request');
    const before = current.entities.filter(entity => selected.has(entity.entityId));
    if (before.length !== selected.size) throw new LibraryAdminError(404, 'entity_not_found');
    const target = before.find(entity => entity.entityId === targetEntityId)!;
    const entity = additiveEntities([target], before.filter(item => item !== target).map(item => ({ ...item, entityId: targetEntityId })))[0];
    const projected = [...current.entities.filter(item => !selected.has(item.entityId)), entity];
    const redirects: EntityRedirect[] = [
      ...current.entityRedirects.map(item => ({ ...item, toEntityId: selected.has(item.toEntityId) ? targetEntityId : item.toEntityId })),
      ...entityIds.filter(id => id !== targetEntityId).map(fromEntityId => ({ fromEntityId, toEntityId: targetEntityId })),
    ];
    if (redirects.length > MAX_ENTITY_REDIRECTS) throw new LibraryAdminError(413, 'library_too_large');
    const entityRedirects = canonicalEntityRedirects(projected, redirects);
    const beforeEvidence = readAutomaticIdentityEvidence(db);
    const nextRevision = publishEntities(db, projected, current.entities, now, entityRedirects, new Set([targetEntityId]));
    const published = listPlayerLibrary(db);
    const canonicalId = published.entityRedirects.find(item => item.fromEntityId === targetEntityId)?.toEntityId ?? targetEntityId;
    const publishedEntity = published.entities.find(item => item.entityId === canonicalId)!;
    db.prepare(`INSERT INTO player_library_merge_audit(target_entity_id,revision,created_at,before_json,before_redirects_json,after_json,redirects_json,merge_kind,before_evidence_json,after_evidence_json)
      VALUES(?,?,?,?,?,?,?,'manual',?,?)`).run(canonicalId, nextRevision, now, JSON.stringify(before), JSON.stringify(current.entityRedirects), JSON.stringify(publishedEntity), JSON.stringify(published.entityRedirects),
      JSON.stringify(Object.fromEntries(before.map(item => [item.entityId, beforeEvidence.get(item.entityId) ?? [item]]))),
      JSON.stringify({ [canonicalId]: [publishedEntity] }));
    return { revision: nextRevision, entity: publishedEntity, entityRedirects: published.entityRedirects };
  }).immediate();
}
export function normalizeDeleteRequests(
  publicEntities: readonly PlayerEntity[],
  entityRedirects: readonly EntityRedirect[],
  rawRequests: readonly GameIdDeleteRequestInput[],
): GameIdDeleteRequest[] {
  if (!Array.isArray(rawRequests) || !rawRequests.length) return [];
  const byId = new Map(publicEntities.map(entity => [entity.entityId, entity]));
  const redirects = new Map(entityRedirects.map(item => [item.fromEntityId, item.toEntityId]));
  const ownersByName = new Map<string, PlayerEntity[]>();
  for (const entity of publicEntities) {
    for (const name of entity.names) {
      const norm = key(name);
      const list = ownersByName.get(norm) ?? [];
      list.push(entity);
      ownersByName.set(norm, list);
    }
  }
  const seen = new Set<string>();
  const result: GameIdDeleteRequest[] = [];
  for (const raw of rawRequests) {
    const rawName = String(raw?.playerName ?? '').trim();
    const rawGameId = String(raw?.gameId ?? '').trim();
    if (!rawGameId) continue;
    let entity: PlayerEntity | undefined;
    if (raw?.entityId) {
      const resolvedId = redirects.get(raw.entityId) ?? raw.entityId;
      entity = byId.get(resolvedId);
    }
    if (!entity && rawName) {
      const matches = ownersByName.get(key(rawName)) ?? [];
      if (matches.length === 1) entity = matches[0];
    }
    if (!entity) continue;
    const matchedGameId = entity.gameIds.find(gid => key(gid) === key(rawGameId));
    if (!matchedGameId) continue;
    const dedupeKey = `${entity.entityId}\0${key(matchedGameId)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    result.push({
      entityId: entity.entityId,
      playerName: entity.names[0] ?? rawName,
      gameId: matchedGameId,
    });
  }
  return result;
}

function parseRawDeleteRequests(rawJson: string | null | undefined): GameIdDeleteRequestInput[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => item && typeof item === 'object')
      .map(item => ({
        entityId: typeof (item as { entityId?: unknown }).entityId === 'string' ? (item as { entityId: string }).entityId : undefined,
        playerName: String((item as { playerName?: unknown }).playerName ?? '').trim(),
        gameId: String((item as { gameId?: unknown }).gameId ?? '').trim(),
      }))
      .filter(item => item.gameId.length > 0);
  } catch {
    return [];
  }
}

export function readAdminSubmission(db: Database.Database, id: number, publicEntities = listPlayerLibrary(db).entities,
  reconcile = createSubmissionReconciler(publicEntities, readEntityRedirects(db, publicEntities),
    listActiveRejectionRules(db, Math.floor(Date.now() / 1000))),
  evidence: AutomaticIdentityEvidence = readAutomaticIdentityEvidence(db)) {
  const row = db.prepare('SELECT * FROM player_library_submissions WHERE id = ?').get(id) as
    { id: number; device_id: string; payload_json: string; delete_requests_json?: string; status: string; created_at: number; review_reason: string | null; review_note?: string } | undefined;
  if (!row) throw new LibraryAdminError(404, 'submission_not_found');
  let entities: PlayerEntity[] = []; let valid = true;
  try {
    const parsedPayload = boundedJson(row.payload_json) as { entities?: unknown };
    if (Array.isArray(parsedPayload?.entities) && parsedPayload.entities.length === 0) {
      entities = [];
    } else {
      entities = parseAdminEntities(parsedPayload, index => `submission-${id}-${index}`);
    }
  } catch { valid = false; }
  const redirects = readEntityRedirects(db, publicEntities);
  const rawDeleteRequests = parseRawDeleteRequests(row.delete_requests_json);
  const deleteRequests = normalizeDeleteRequests(publicEntities, redirects, rawDeleteRequests);
  const analysis = reconcile(entities);
  const { conflicts, automaticGroups } = projectedLibrary(publicEntities, analysis.entities, evidence);
  let source: { broadcaster_name: string; broadcaster_device_id: string } | undefined;
  try {
    source = db.prepare(`SELECT broadcaster_name,broadcaster_device_id
      FROM broadcaster_license_links WHERE license_device_id=?
      ORDER BY source='manual' DESC,updated_at DESC,rowid DESC LIMIT 1`).get(row.device_id) as typeof source;
  } catch {
    // Older standalone databases may not have initialized attribution tables yet.
  }
  return { id, deviceId: row.device_id,
    sourceBroadcasterName: source?.broadcaster_name ?? null,
    sourceBroadcasterDeviceId: source?.broadcaster_device_id ?? null,
    createdAt: row.created_at, status: row.status, valid, ...analysis, deleteRequests, conflicts, automaticGroups,
    reviewReason: row.review_reason,
    reviewNote: row.review_note ?? '',
    submissionRevision: createHash('sha256').update(JSON.stringify([row.payload_json, row.delete_requests_json ?? '[]', row.status])).digest('hex') };
}

export interface DeviceSubmissionRecord {
  id: number;
  status: 'pending' | 'approved' | 'rejected';
  isDirectPublish?: boolean;
  publishedRevision?: number;
  diff?: LibraryPublishDiff;
  createdAt: number;
  reviewedAt: number | null;
  reviewReason: string | null;
  reviewNote: string;
  addedEntityCount: number;
  addedGameIdCount: number;
  deleteRequestCount: number;
  addedPreview: Array<{ playerName: string; gameIds: string[] }>;
  deleteRequests: Array<{ playerName: string; gameId: string }>;
  summary: string;
}

export function listDeviceSubmissions(db: Database.Database, deviceId: string, limit = 25): DeviceSubmissionRecord[] {
  const rows = db.prepare(`SELECT id, payload_json, delete_requests_json, status, created_at, reviewed_at, review_reason, review_note
    FROM player_library_submissions
    WHERE device_id = ? AND client_visible = 1
    ORDER BY id DESC LIMIT ?`).all(deviceId, Math.max(1, Math.min(50, limit))) as Array<{
    id: number;
    payload_json: string;
    delete_requests_json?: string;
    status: 'pending' | 'approved' | 'rejected';
    created_at: number;
    reviewed_at: number | null;
    review_reason: string | null;
    review_note?: string;
  }>;
  type ParsedSubmissionPayload = {
    kind?: string;
    revision?: number;
    diff?: LibraryPublishDiff;
    entities?: Array<{ names?: string[]; gameIds?: string[] }>;
  };
  return rows.map(row => {
    let parsedPayload: ParsedSubmissionPayload | null = null;
    try {
      parsedPayload = JSON.parse(row.payload_json) as ParsedSubmissionPayload;
    } catch { /* ignore */ }

    if (row.review_reason === 'admin_direct_publish' || parsedPayload?.kind === 'admin_direct_publish') {
      const diff = parsedPayload?.diff;
      const publishedRevision = typeof parsedPayload?.revision === 'number' ? parsedPayload.revision : undefined;
      const addedPreview: Array<{ playerName: string; gameIds: string[] }> = [];
      const deleteRequests: Array<{ playerName: string; gameId: string }> = [];
      if (diff) {
        for (const p of diff.addedPlayers.slice(0, 12)) {
          addedPreview.push({ playerName: `新增选手：${p.playerName}`, gameIds: p.gameIds.slice(0, 8) });
        }
        for (const u of diff.updatedPlayers.slice(0, 20)) {
          if (u.addedGameIds.length || u.addedNames.length) {
            const items = [...u.addedNames.map(n => `别名:${n}`), ...u.addedGameIds];
            addedPreview.push({ playerName: u.playerName, gameIds: items.slice(0, 8) });
          }
          for (const g of u.removedGameIds.slice(0, 15)) {
            deleteRequests.push({ playerName: u.playerName, gameId: g });
          }
          for (const n of u.removedNames.slice(0, 10)) {
            deleteRequests.push({ playerName: u.playerName, gameId: `别名:${n}` });
          }
        }
        for (const r of diff.removedPlayers.slice(0, 12)) {
          deleteRequests.push({ playerName: r.playerName, gameId: `删除整位选手（原含 ${r.gameIds.length} 个游戏ID）` });
        }
      }
      return {
        id: row.id,
        status: 'approved',
        isDirectPublish: true,
        publishedRevision,
        diff,
        createdAt: row.created_at,
        reviewedAt: row.reviewed_at,
        reviewReason: row.review_reason,
        reviewNote: row.review_note ?? '',
        addedEntityCount: diff?.counts.addedPlayers ?? 0,
        addedGameIdCount: diff?.counts.addedGameIds ?? 0,
        deleteRequestCount: (diff?.counts.removedGameIds ?? 0) + (diff?.counts.removedPlayers ?? 0),
        addedPreview,
        deleteRequests,
        summary: diff?.summary || '管理员直写发布',
      };
    }

    const entities = Array.isArray(parsedPayload?.entities) ? parsedPayload.entities : [];
    const rawDeletes = parseRawDeleteRequests(row.delete_requests_json);
    let addedGameIdCount = 0;
    const addedPreview: Array<{ playerName: string; gameIds: string[] }> = [];
    for (const ent of entities) {
      const names = Array.isArray(ent.names) ? ent.names.filter(Boolean) : [];
      const gameIds = Array.isArray(ent.gameIds) ? ent.gameIds.filter(Boolean) : [];
      addedGameIdCount += gameIds.length;
      if (addedPreview.length < 10 && names.length) {
        addedPreview.push({ playerName: names.join(' / '), gameIds: gameIds.slice(0, 6) });
      }
    }
    const parts: string[] = [];
    if (entities.length || addedGameIdCount) parts.push(`提交 ${entities.length} 位选手 / ${addedGameIdCount} 个游戏ID`);
    if (rawDeletes.length) parts.push(`申请删除 ${rawDeletes.length} 个游戏ID`);
    const summary = parts.length ? parts.join(' · ') : '空投稿';
    return {
      id: row.id,
      status: row.status,
      createdAt: row.created_at,
      reviewedAt: row.reviewed_at,
      reviewReason: row.review_reason,
      reviewNote: row.review_note ?? '',
      addedEntityCount: entities.length,
      addedGameIdCount,
      deleteRequestCount: rawDeletes.length,
      addedPreview,
      deleteRequests: rawDeletes.map(item => ({ playerName: item.playerName || item.entityId || '未知选手', gameId: item.gameId })),
      summary,
    };
  });
}
export function listAdminSubmissions(db: Database.Database, publicEntities: PlayerEntity[],
  nowSec = Math.floor(Date.now() / 1000)) {
  const activeRejections = listActiveRejectionRules(db, nowSec);
  const reconcile = createSubmissionReconciler(publicEntities, readEntityRedirects(db, publicEntities), activeRejections);
  const evidence = readAutomaticIdentityEvidence(db);
  return (db.prepare("SELECT id FROM player_library_submissions WHERE status='pending' ORDER BY created_at,id").all() as { id: number }[])
    .map(row => readAdminSubmission(db, row.id, publicEntities, reconcile, evidence));
}

export function buildAdminConflictResolutionState(db: Database.Database,
  current: ReturnType<typeof listPlayerLibrary>,
  allSubmissions = listAdminSubmissions(db, current.entities)) {
  const submissions = allSubmissions.filter(submission => submission.valid);
  const evidence = readAutomaticIdentityEvidence(db);
  const conflicts = projectedLibrary(current.entities,
    submissions.flatMap(submission => submission.entities), evidence).conflicts;
  return {
    revision: current.revision,
    submissions,
    groups: buildConflictResolutionGroups({
      revision: current.revision,
      publicEntities: current.entities,
      submissions: submissions.map(({ id, submissionRevision, entities }) => ({ id, submissionRevision, entities })),
      conflicts,
    }),
  };
}

export function readAdminConflictResolutionState(db: Database.Database, nowSec = Math.floor(Date.now() / 1000)) {
  const current = listPlayerLibrary(db);
  return buildAdminConflictResolutionState(db, current, listAdminSubmissions(db, current.entities, nowSec));
}

export function rejectAdminAddition(db: Database.Database, now: number, input: CreateRejectionRuleInput) {
  return db.transaction(() => {
    const { rule, revision } = createRejectionRule(db, input, now);
    const current = listPlayerLibrary(db);
    const activeRules = listActiveRejectionRules(db, now);
    const pending = listAdminSubmissions(db, current.entities, now);
    let autoClosedSubmissionCount = 0;
    for (const submission of pending) {
      if (!submission.valid) continue;
      if (submission.addedEntityCount === 0 && submission.updatedEntityCount === 0 &&
        submission.conflicts.length === 0 && (submission.deleteRequests?.length ?? 0) === 0) {
        const row = db.prepare('SELECT payload_json FROM player_library_submissions WHERE id=?').get(submission.id) as
          { payload_json: string } | undefined;
        if (row) {
          db.prepare('INSERT OR IGNORE INTO player_library_submission_originals(submission_id,payload_json) VALUES(?,?)')
            .run(submission.id, row.payload_json);
        }
        db.prepare(`UPDATE player_library_submissions
          SET status='rejected', reviewed_at=?, review_reason='admin_item_rejected'
          WHERE id=? AND status='pending'`).run(now, submission.id);
        autoClosedSubmissionCount++;
      }
    }
    return { revision, rule, autoClosedSubmissionCount, activeRules };
  }).immediate();
}

export function revokeAdminRejection(db: Database.Database, id: number, now: number) {
  return db.transaction(() => {
    const result = revokeRejectionRule(db, id, now);
    if (!result.revoked) throw new LibraryAdminError(404, 'rejection_not_found');
    return { revision: result.revision, revoked: true, activeRules: listActiveRejectionRules(db, now) };
  }).immediate();
}

export function adminPublishPlayerLibrary(
  db: Database.Database,
  rawEntities: Array<{ entityId?: string; names: string[]; gameIds: string[] }>,
  now: number,
  source = 'client_admin',
  deviceId?: string,
  baseRevision?: number,
) {
  return db.transaction(() => {
    const current = listPlayerLibrary(db);
    if (typeof baseRevision === 'number' && Number.isFinite(baseRevision) && current.revision > baseRevision) {
      throw new LibraryAdminError(409, 'stale_revision', [], {
        serverRevision: current.revision,
        baseRevision,
      });
    }
    // Re-bind anonymous entities by unique existing public name/alias so stable public cloudIds are preserved!
    const publicOwnersByName = new Map<string, Set<string>>();
    for (const entity of current.entities) {
      for (const name of entity.names) {
        const norm = key(name);
        const set = publicOwnersByName.get(norm) ?? new Set<string>();
        set.add(entity.entityId);
        publicOwnersByName.set(norm, set);
      }
    }
    const existingRedirects = new Map(current.entityRedirects.map(item => [item.fromEntityId, item.toEntityId]));

    const normalizedRows = rawEntities
      .map(item => ({
        rawEntityId: item.entityId ? (existingRedirects.get(item.entityId) ?? item.entityId) : undefined,
        names: canonicalizeIdentifiers(item.names),
        gameIds: canonicalizeIdentifiers(item.gameIds),
      }))
      .filter(row => row.names.length > 0);

    // Pass 1: reserve every explicit entityId first so anonymous rows cannot steal an explicit cloudId.
    const assigned = new Set<string>();
    for (const row of normalizedRows) {
      if (row.rawEntityId) assigned.add(row.rawEntityId);
    }

    const mergedById = new Map<string, PlayerEntity>();
    const addOrMerge = (entityId: string, names: string[], gameIds: string[]) => {
      const existing = mergedById.get(entityId);
      if (!existing) {
        mergedById.set(entityId, { entityId, names: [...names], gameIds: [...gameIds] });
      } else {
        existing.names = canonicalizeIdentifiers([...existing.names, ...names]);
        existing.gameIds = canonicalizeIdentifiers([...existing.gameIds, ...gameIds]);
      }
    };

    for (const row of normalizedRows) {
      let entityId = row.rawEntityId;
      if (!entityId) {
        const matched = new Set<string>();
        for (const name of row.names) {
          for (const owner of publicOwnersByName.get(key(name)) ?? []) matched.add(owner);
        }
        if (matched.size === 1) {
          const candidate = [...matched][0];
          if (!assigned.has(candidate)) {
            entityId = candidate;
            assigned.add(entityId);
          }
        }
      }
      if (!entityId) {
        const anchor = [...row.names].map(key).sort()[0] ?? '';
        let suffix = 0;
        let candidate = `player-${createHash('sha256').update(JSON.stringify(['admin-publish-v1', anchor])).digest('hex').slice(0, 24)}`;
        while (assigned.has(candidate)) {
          suffix += 1;
          candidate = `player-${createHash('sha256').update(JSON.stringify(['admin-publish-v1', anchor, suffix])).digest('hex').slice(0, 24)}`;
        }
        entityId = candidate;
        assigned.add(entityId);
      }
      addOrMerge(entityId, row.names, row.gameIds);
    }

    const prepared = [...mergedById.values()];
    const liveIds = new Set(prepared.map(entity => entity.entityId));
    const keptRedirects = current.entityRedirects.filter(
      redirect => liveIds.has(redirect.toEntityId) && !liveIds.has(redirect.fromEntityId),
    );
    const nextRevision = publishEntities(db, prepared, current.entities, now, keptRedirects, new Set(), source);
    const published = listPlayerLibrary(db);
    const diff = computeLibraryDiff(current.entities, published.entities);
    const hasChanges = (
      diff.counts.addedPlayers + diff.counts.removedPlayers +
      diff.counts.addedNames + diff.counts.removedNames +
      diff.counts.addedGameIds + diff.counts.removedGameIds
    ) > 0;
    // Automatically write 30-day client_delete=1 rejection rules for anything deleted via admin direct-publish,
    // matching backend deletion semantics so stale clients / scoreboard syncs cannot resurrect deleted IDs/aliases/players.
    let purgedRuleCount = 0;
    if (hasChanges) {
      const alreadyBumped = nextRevision > current.revision;
      const publishedById = new Map(published.entities.map(entity => [entity.entityId, entity]));
      const publishedRedirects = new Map(published.entityRedirects.map(item => [item.fromEntityId, item.toEntityId]));
      const publishedAllNameKeys = new Set<string>();
      for (const entity of published.entities) {
        for (const name of entity.names) publishedAllNameKeys.add(key(name));
      }
      const cooldownDays = 30;
      for (const prevEntity of current.entities) {
        const resolvedId = publishedRedirects.get(prevEntity.entityId) ?? prevEntity.entityId;
        const updatedEntity = publishedById.get(resolvedId);
        if (!updatedEntity) {
          // Only treat as a deleted player if none of its names were moved/merged into another live entity.
          const anyNameSurvived = prevEntity.names.some(name => publishedAllNameKeys.has(key(name)));
          if (!anyNameSurvived) {
            const seenNames = new Set<string>();
            for (const name of prevEntity.names) {
              const clean = name.trim();
              if (!clean) continue;
              const norm = key(clean);
              if (seenNames.has(norm)) continue;
              seenNames.add(norm);
              createRejectionRule(db, {
                kind: 'player',
                entityId: prevEntity.entityId,
                targetName: clean,
                value: '',
                cooldownDays,
                clientDelete: true,
              }, now, { skipRevisionBump: alreadyBumped });
              purgedRuleCount += 1;
            }
          }
          continue;
        }
        const targetName = updatedEntity.names[0] ?? prevEntity.names[0] ?? resolvedId;
        const nextGameIdKeys = new Set(updatedEntity.gameIds.map(key));

        const seenRemovedNames = new Set<string>();
        for (const oldName of prevEntity.names) {
          const clean = oldName.trim();
          if (!clean) continue;
          const norm = key(clean);
          // Skip names that still exist on this or another entity (e.g., player split).
          if (publishedAllNameKeys.has(norm) || seenRemovedNames.has(norm)) continue;
          seenRemovedNames.add(norm);
          createRejectionRule(db, {
            kind: 'alias',
            entityId: resolvedId,
            targetName,
            value: clean,
            cooldownDays,
            clientDelete: true,
          }, now, { skipRevisionBump: alreadyBumped });
          purgedRuleCount += 1;
        }

        const seenRemovedGameIds = new Set<string>();
        for (const oldGid of prevEntity.gameIds) {
          const clean = oldGid.trim();
          if (!clean) continue;
          const norm = key(clean);
          if (nextGameIdKeys.has(norm) || seenRemovedGameIds.has(norm)) continue;
          seenRemovedGameIds.add(norm);
          createRejectionRule(db, {
            kind: 'game_id',
            entityId: resolvedId,
            targetName,
            value: clean,
            cooldownDays,
            clientDelete: true,
          }, now, { skipRevisionBump: alreadyBumped });
          purgedRuleCount += 1;
        }
      }
    }
    if (deviceId && hasChanges) {
      const removedList: Array<{ entityId: string; playerName: string; gameId: string }> = [];
      for (const u of diff.updatedPlayers) {
        for (const g of u.removedGameIds) removedList.push({ entityId: '', playerName: u.playerName, gameId: g });
      }
      db.prepare(`INSERT INTO player_library_submissions
        (device_id, payload_json, delete_requests_json, status, created_at, reviewed_at, review_reason, review_note, client_visible)
        VALUES (?, ?, ?, 'approved', ?, ?, 'admin_direct_publish', ?, 1)`).run(
        deviceId,
        JSON.stringify({ kind: 'admin_direct_publish', revision: nextRevision, diff, entities: [] }),
        JSON.stringify(removedList),
        now,
        now,
        `管理员直写免审生效（版本 v${nextRevision}）`,
      );
    }
    const finalRevision = (db.prepare('SELECT revision FROM player_library_meta WHERE id=1').get() as { revision: number }).revision;
    return {
      revision: finalRevision,
      entityCount: published.entities.length,
      gameIdCount: published.entities.reduce((sum, entity) => sum + entity.gameIds.length, 0),
      changed: hasChanges,
      purgedRuleCount,
      diffSummary: diff.summary,
      diff,
    };
  }).immediate();
}

export function rollbackLibrarySnapshot(db: Database.Database, snapshotId: number, now: number) {
  return db.transaction(() => {
    const row = db.prepare('SELECT id, revision, entities_json, redirects_json FROM player_library_snapshots WHERE id = ?')
      .get(snapshotId) as { id: number; revision: number; entities_json: string; redirects_json: string } | undefined;
    if (!row) throw new LibraryAdminError(404, 'snapshot_not_found');
    const current = listPlayerLibrary(db);
    const entities = parseAdminEntities({ entities: JSON.parse(row.entities_json) });
    const liveIds = new Set(entities.map(entity => entity.entityId));
    const rawRedirects = JSON.parse(row.redirects_json) as EntityRedirect[];
    const validRedirects = Array.isArray(rawRedirects)
      ? rawRedirects.filter(item => liveIds.has(item.toEntityId) && !liveIds.has(item.fromEntityId))
      : [];
    const nextRevision = publishEntities(db, entities, current.entities, now, validRedirects, new Set(), `rollback:v${row.revision}`);
    return { revision: nextRevision, restoredFromRevision: row.revision };
  }).immediate();
}

export interface ConflictResolutionDecision { token: string; targetEntityId: string }

export function resolveAdminConflictGroups(db: Database.Database, revision: number, now: number,
  decisions: ConflictResolutionDecision[]) {
  return db.transaction(() => {
    const current = requireLibraryRevision(db, revision);
    const state = buildAdminConflictResolutionState(db, current, listAdminSubmissions(db, current.entities, now));
    if (!decisions.length || new Set(decisions.map(decision => decision.token)).size !== decisions.length) {
      throw new LibraryAdminError(400, 'invalid_request');
    }

    const available = new Map(state.groups.map(group => [group.token, group]));
    const selected = decisions.map(decision => {
      const group = available.get(decision.token);
      if (!group) throw new LibraryAdminError(409, 'stale_conflict_group');
      const validTarget = group.kind === 'unique_name_target' || group.kind === 'new_name_target'
        ? decision.targetEntityId === group.suggestedTargetEntityId
        : group.kind === 'public_merge' && group.publicEntityIds.includes(decision.targetEntityId);
      if (!validTarget) throw new LibraryAdminError(400, 'invalid_conflict_target');
      return { group, targetEntityId: decision.targetEntityId };
    });

    const publicIds = new Set(current.entities.map(entity => entity.entityId));
    const newTargetIds = new Set(
      selected.filter(({ group }) => group.kind === 'new_name_target').map(({ targetEntityId }) => targetEntityId),
    );
    const targetById = new Map<string, string>();
    const selectedSourceKeys = new Set<string>();
    const manualTargets = new Set<string>();
    for (const { group, targetEntityId } of selected) {
      manualTargets.add(targetEntityId);
      for (const entityId of [...group.publicEntityIds, ...group.sources.map(source => source.entityId)]) {
        const previousTarget = targetById.get(entityId);
        if (previousTarget !== undefined && previousTarget !== targetEntityId) {
          throw new LibraryAdminError(409, 'conflicting_resolution');
        }
        targetById.set(entityId, targetEntityId);
      }
      for (const source of group.sources) {
        selectedSourceKeys.add(`${source.submissionId}\0${source.entityId}`);
      }
    }

    const next = new Map(current.entities.map(entity => [entity.entityId, structuredClone(entity)]));
    const append = (targetEntityId: string, source: PlayerEntity) => {
      let target = next.get(targetEntityId);
      if (!target && newTargetIds.has(targetEntityId)) {
        target = { entityId: targetEntityId, names: [], gameIds: [] };
        next.set(targetEntityId, target);
      }
      if (!target) throw new LibraryAdminError(404, 'entity_not_found');
      next.set(targetEntityId, additiveEntities([target], [{ ...source, entityId: targetEntityId }])[0]);
    };
    for (const entity of current.entities) {
      const targetEntityId = targetById.get(entity.entityId);
      if (targetEntityId !== undefined && targetEntityId !== entity.entityId) {
        append(targetEntityId, entity);
        next.delete(entity.entityId);
      }
    }
    for (const { group, targetEntityId } of selected) {
      for (const source of group.sources) append(targetEntityId, source);
    }

    const projected = [...next.values()];
    const redirectCandidates: EntityRedirect[] = [
      ...current.entityRedirects.map(redirect => ({
        ...redirect,
        toEntityId: targetById.get(redirect.toEntityId) ?? redirect.toEntityId,
      })),
      ...[...targetById]
        .filter(([fromEntityId, toEntityId]) => fromEntityId !== toEntityId)
        .map(([fromEntityId, toEntityId]) => ({ fromEntityId, toEntityId })),
    ];
    if (redirectCandidates.length > MAX_ENTITY_REDIRECTS) {
      throw new LibraryAdminError(413, 'library_too_large');
    }
    const redirects = canonicalEntityRedirects(projected, redirectCandidates);

    const nextRevision = publishEntities(db, projected, current.entities, now, redirects, manualTargets);
    let associatedEntityCount = 0;
    const affectedSubmissions: { id: number; submissionRevision: string }[] = [];
    for (const submission of state.submissions) {
      const acceptedIndexes = submission.entityTargets
        .map((entityId, index) => selectedSourceKeys.has(`${submission.id}\0${entityId}`) ? index : -1)
        .filter(index => index >= 0);
      if (!acceptedIndexes.length) continue;

      const row = db.prepare('SELECT payload_json FROM player_library_submissions WHERE id=?').get(submission.id) as
        { payload_json: string } | undefined;
      if (!row) throw new LibraryAdminError(409, 'stale_conflict_group');
      const raw = boundedJson(row.payload_json) as {
        entities: Array<Omit<PlayerEntity, 'entityId'> & { entityId?: string }>;
      };
      db.prepare(`INSERT OR IGNORE INTO player_library_submission_originals(submission_id,payload_json)
        VALUES(?,?)`).run(submission.id, row.payload_json);
      const accepted = new Set(acceptedIndexes);
      const remaining = raw.entities.flatMap((entity, index) =>
        (accepted.has(index) || submission.entityTargets[index] === '') ? [] : [{
          ...entity,
          entityId: entity.entityId ?? `submission-${submission.id}-${index}`,
        }]);
      const hasPendingDeletes = (submission.deleteRequests?.length ?? 0) > 0;
      const stillPending = remaining.length > 0 || hasPendingDeletes;
      db.prepare(`UPDATE player_library_submissions
        SET payload_json=?,status=?,reviewed_at=?,review_reason=? WHERE id=?`).run(
        stillPending ? JSON.stringify({ entities: remaining }) : row.payload_json,
        stillPending ? 'pending' : 'approved',
        now,
        stillPending ? 'admin_conflicts_partially_resolved' : 'admin_conflicts_resolved',
        submission.id,
      );
      associatedEntityCount += acceptedIndexes.length;
      affectedSubmissions.push({ id: submission.id, submissionRevision: submission.submissionRevision });
    }

    const published = listPlayerLibrary(db);
    db.prepare(`INSERT INTO player_library_conflict_resolution_audit
      (revision,created_at,groups_json,before_entities_json,after_entities_json,before_redirects_json,after_redirects_json,submissions_json)
      VALUES(?,?,?,?,?,?,?,?)`).run(
        nextRevision,
        now,
        JSON.stringify(selected),
        JSON.stringify(current.entities),
        JSON.stringify(published.entities),
        JSON.stringify(current.entityRedirects),
        JSON.stringify(published.entityRedirects),
        JSON.stringify(affectedSubmissions),
      );
    const pendingSubmissionCount = (db.prepare(`SELECT COUNT(*) AS count FROM player_library_submissions
      WHERE status='pending'`).get() as { count: number }).count;
    return {
      revision: nextRevision,
      resolvedGroupCount: selected.length,
      associatedEntityCount,
      mergedPublicEntityCount: [...targetById]
        .filter(([fromEntityId, toEntityId]) => fromEntityId !== toEntityId && publicIds.has(fromEntityId)).length,
      redirectCount: published.entityRedirects.length - current.entityRedirects.length,
      pendingSubmissionCount,
    };
  }).immediate();
}

function requireSubmission(db: Database.Database, id: number, token: string, publicEntities = listPlayerLibrary(db).entities,
  reconcile = createSubmissionReconciler(publicEntities, readEntityRedirects(db, publicEntities),
    listActiveRejectionRules(db, Math.floor(Date.now() / 1000))),
  evidence: AutomaticIdentityEvidence = readAutomaticIdentityEvidence(db)) {
  const submission = readAdminSubmission(db, id, publicEntities, reconcile, evidence);
  if (submission.status !== 'pending') throw new LibraryAdminError(409, 'submission_not_pending');
  if (submission.submissionRevision !== token) throw new LibraryAdminError(409, 'stale_submission');
  return submission;
}
export function editAdminSubmission(db: Database.Database, revision: number, id: number, token: string, entities: PlayerEntity[],
  confirmReconciliations = false) {
  entities = parseAdminEntities({ entities });
  return db.transaction(() => {
    requireLibraryRevision(db, revision);
    const submission = requireSubmission(db, id, token);
    if (submission.reconciliations.length && !confirmReconciliations) {
      throw new LibraryAdminError(409, 'reconciliation_confirmation_required');
    }
    // Explicit draft edits may accept a derived public ID; retain the unedited source for audit.
    db.prepare(`INSERT OR IGNORE INTO player_library_submission_originals (submission_id,payload_json)
      SELECT id,payload_json FROM player_library_submissions WHERE id=?`).run(id);
    db.prepare("UPDATE player_library_submissions SET payload_json=?,review_reason='admin_edited' WHERE id=?").run(JSON.stringify({ entities }), id);
    return { revision, submission: readAdminSubmission(db, id) };
  }).immediate();
}
export function reviewAdminSubmissions(db: Database.Database, revision: number, now: number, action: 'approve' | 'reject',
  refs: { id: number; submissionRevision: string }[], skipConflicts = false) {
  return db.transaction(() => {
    const current = requireLibraryRevision(db, revision);
    const activeRejections = listActiveRejectionRules(db, now);
    const reconcile = createSubmissionReconciler(current.entities, current.entityRedirects, activeRejections);
    const evidence = readAutomaticIdentityEvidence(db);
    const submissions = refs.map(ref => requireSubmission(db, ref.id, ref.submissionRevision, current.entities, reconcile, evidence));
    let nextRevision = revision;
    let conflicts: OwnershipConflict[] = [];
    const blocked = new Set<string>();
    let acceptedEntityCount = 0;
    const skippedEntities: { submissionId: number; submittedEntityId: string; entityId: string; names: string[]; conflicts: OwnershipConflict[] }[] = [];
    if (action === 'approve') {
      if (submissions.some(submission => !submission.valid)) throw new LibraryAdminError(400, 'invalid_library');
      // Analyze the entire projection before choosing any winner, including additions to known owners.
      const incoming = submissions.flatMap(submission => submission.entities);
      conflicts = projectedLibrary(current.entities, incoming, evidence).conflicts;
      if (conflicts.length && !skipConflicts) throw new LibraryAdminError(409, 'ownership_conflict', conflicts);
      for (const conflict of conflicts) for (const id of conflict.entityIds) blocked.add(id);
      const accepted = incoming.filter(entity => !blocked.has(entity.entityId));
      const allDeleteRequests = submissions.flatMap(submission => submission.deleteRequests ?? []);
      let nextEntities = accepted.length ? additiveEntities(current.entities, accepted) : structuredClone(current.entities);
      let appliedDeleteCount = 0;
      const executedDeletes: Array<{ entityId: string; targetName: string; gameId: string }> = [];
      if (allDeleteRequests.length) {
        const deleteMap = new Map<string, Set<string>>();
        for (const req of allDeleteRequests) {
          const set = deleteMap.get(req.entityId) ?? new Set<string>();
          set.add(key(req.gameId));
          deleteMap.set(req.entityId, set);
        }
        nextEntities = nextEntities.map(entity => {
          const toDelete = deleteMap.get(entity.entityId);
          if (!toDelete || !toDelete.size) return entity;
          const removedGids: string[] = [];
          const filtered = entity.gameIds.filter(gid => {
            if (toDelete.has(key(gid))) {
              removedGids.push(gid);
              return false;
            }
            return true;
          });
          if (removedGids.length) {
            appliedDeleteCount += removedGids.length;
            const targetName = entity.names[0] ?? entity.entityId;
            for (const gid of removedGids) {
              executedDeletes.push({ entityId: entity.entityId, targetName, gameId: gid });
            }
            return { ...entity, gameIds: filtered };
          }
          return entity;
        });
      }
      if (accepted.length || appliedDeleteCount > 0) {
        nextRevision = publishEntities(db, nextEntities, current.entities, now, undefined, undefined, 'review_approve');
        if (executedDeletes.length) {
          const alreadyBumped = nextRevision > current.revision;
          const publishedAfter = listPlayerLibrary(db);
          const publishedRedirects = new Map(publishedAfter.entityRedirects.map(item => [item.fromEntityId, item.toEntityId]));
          const publishedById = new Map(publishedAfter.entities.map(entity => [entity.entityId, entity]));
          const seenDeleted = new Set<string>();
          for (const del of executedDeletes) {
            const resolvedId = publishedRedirects.get(del.entityId) ?? del.entityId;
            const liveEntity = publishedById.get(resolvedId);
            const targetName = liveEntity?.names[0] ?? del.targetName;
            const dedupeKey = `${resolvedId}\0${key(del.gameId)}`;
            if (seenDeleted.has(dedupeKey)) continue;
            seenDeleted.add(dedupeKey);
            createRejectionRule(db, {
              kind: 'game_id',
              entityId: resolvedId,
              targetName,
              value: del.gameId,
              cooldownDays: 30,
              clientDelete: true,
            }, now, { skipRevisionBump: alreadyBumped });
          }
          nextRevision = (db.prepare('SELECT revision FROM player_library_meta WHERE id=1').get() as { revision: number }).revision;
        }
      }
    }
    const pendingIds: number[] = [];
    for (const submission of submissions) {
      const skipped = submission.entityTargets.map((id, index) => blocked.has(id) ? index : -1).filter(index => index >= 0);
      if (action === 'approve') acceptedEntityCount += submission.rawEntityCount - skipped.length;
      if (skipped.length) {
        const row = db.prepare('SELECT payload_json, delete_requests_json FROM player_library_submissions WHERE id=?').get(submission.id) as { payload_json: string; delete_requests_json?: string };
        const raw = boundedJson(row.payload_json) as { entities: PlayerEntity[] };
        // Preserve the exact source before rewriting pending rows, including prior admin edits.
        db.prepare('INSERT OR IGNORE INTO player_library_submission_originals(submission_id,payload_json) VALUES(?,?)').run(submission.id, row.payload_json);
        const remaining = skipped.map(index => {
          const source = raw.entities[index];
          const submittedEntityId = source.entityId ?? `submission-${submission.id}-${index}`;
          const entityId = submission.entityTargets[index];
          skippedEntities.push({ submissionId: submission.id, submittedEntityId, entityId, names: source.names,
            conflicts: conflicts.filter(conflict => conflict.entityIds.includes(entityId)) });
          return { ...source, entityId: submittedEntityId };
        });
        const hadExecutedDeletes = action === 'approve' && (submission.deleteRequests?.length ?? 0) > 0;
        const partial = skipped.length < submission.rawEntityCount || hadExecutedDeletes;
        db.prepare('UPDATE player_library_submissions SET payload_json=?,delete_requests_json=?,reviewed_at=?,review_reason=?,review_note=? WHERE id=?')
          .run(
            skipped.length < submission.rawEntityCount ? JSON.stringify({ entities: remaining }) : row.payload_json,
            action === 'approve' ? '[]' : (row.delete_requests_json ?? '[]'),
            now,
            partial || submission.reviewReason === 'admin_partially_approved' ? 'admin_partially_approved' : 'admin_conflicts_pending',
            partial ? (hadExecutedDeletes ? '部分通过（删除申请已执行），冲突项待处理' : '部分通过，冲突项待处理') : '存在冲突待处理',
            submission.id,
          );
        pendingIds.push(submission.id);
      } else {
        const delCount = (submission.deleteRequests ?? []).length;
        const note = action === 'approve'
          ? (delCount > 0 ? `已审核通过（含删除 ${delCount} 个游戏ID）` : '已审核通过')
          : '管理员已驳回';
        db.prepare('UPDATE player_library_submissions SET status=?,reviewed_at=?,review_reason=?,review_note=? WHERE id=?')
          .run(action === 'approve' ? 'approved' : 'rejected', now, action === 'approve' ? 'admin_approved' : 'admin_rejected', note, submission.id);
      }
    }
    const published = listPlayerLibrary(db);
    const pendingReconcile = createSubmissionReconciler(published.entities, published.entityRedirects, activeRejections);
    const pendingEvidence = readAutomaticIdentityEvidence(db);
    return { revision: nextRevision, reviewed: submissions.length, acceptedEntityCount, skippedEntityCount: skippedEntities.length,
      skippedEntities, conflicts, pendingSubmissionCount: pendingIds.length,
      pendingSubmissions: pendingIds.map(id => readAdminSubmission(db, id, published.entities, pendingReconcile, pendingEvidence)) };
  }).immediate();
}
