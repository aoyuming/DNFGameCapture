import type Database from 'better-sqlite3';
import type { PlayerEntity } from './player-library.js';
import { canonicalEntityRedirects, type EntityRedirect } from './library-store.js';

export type RejectionKind = 'game_id' | 'alias' | 'player';

export interface RejectionRule {
  id: number;
  kind: RejectionKind;
  entityId: string | null;
  targetName: string;
  targetNameNorm: string;
  value: string;
  valueNorm: string;
  clientDelete: boolean;
  createdAt: number;
  expiresAt: number | null;
}

export interface ClientDeletedAddition {
  id: number;
  kind: RejectionKind;
  entityId?: string;
  targetName: string;
  value: string;
}

export interface CreateRejectionRuleInput {
  kind: RejectionKind;
  entityId?: string | null;
  targetName: string;
  value?: string;
  cooldownDays: number | null;
  clientDelete: boolean;
}

const normalizeKey = (value: string): string => value.normalize('NFC').trim().toLocaleLowerCase();

function rowToRule(row: {
  id: number;
  kind: string;
  entity_id: string | null;
  target_name: string;
  target_name_norm: string;
  value: string;
  value_norm: string;
  client_delete: number;
  created_at: number;
  expires_at: number | null;
}): RejectionRule {
  return {
    id: row.id,
    kind: row.kind as RejectionKind,
    entityId: row.entity_id,
    targetName: row.target_name,
    targetNameNorm: row.target_name_norm,
    value: row.value,
    valueNorm: row.value_norm,
    clientDelete: row.client_delete === 1,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export function listActiveRejectionRules(db: Database.Database, nowSec: number): RejectionRule[] {
  const rows = db.prepare(
    `SELECT id, kind, entity_id, target_name, target_name_norm, value, value_norm, client_delete, created_at, expires_at
     FROM player_library_rejected_additions
     WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
     ORDER BY id DESC
     LIMIT 2000`,
  ).all(nowSec) as Array<{
    id: number;
    kind: string;
    entity_id: string | null;
    target_name: string;
    target_name_norm: string;
    value: string;
    value_norm: string;
    client_delete: number;
    created_at: number;
    expires_at: number | null;
  }>;
  return rows.map(rowToRule);
}

export function listClientDeletedAdditions(
  db: Database.Database,
  nowSec: number,
  publicEntities: readonly PlayerEntity[],
  entityRedirects: readonly EntityRedirect[],
): ClientDeletedAddition[] {
  const active = listActiveRejectionRules(db, nowSec).filter(rule => rule.clientDelete);
  if (!active.length) return [];
  const redirects = new Map(
    canonicalEntityRedirects(publicEntities, entityRedirects).map(item => [item.fromEntityId, item.toEntityId]),
  );
  const liveIds = new Set(publicEntities.map(entity => entity.entityId));
  return active.map(rule => {
    const resolvedId = rule.entityId ? (redirects.get(rule.entityId) ?? rule.entityId) : null;
    return {
      id: rule.id,
      kind: rule.kind,
      ...(resolvedId && liveIds.has(resolvedId) ? { entityId: resolvedId } : {}),
      targetName: rule.targetName,
      value: rule.value,
    };
  });
}

function bumpLibraryRevision(db: Database.Database): number {
  db.prepare('UPDATE player_library_meta SET revision = revision + 1 WHERE id = 1').run();
  return (db.prepare('SELECT revision FROM player_library_meta WHERE id = 1').get() as
    { revision: number } | undefined)?.revision ?? 0;
}

export function createRejectionRule(
  db: Database.Database,
  input: CreateRejectionRuleInput,
  nowSec: number,
  options?: { skipRevisionBump?: boolean },
): { rule: RejectionRule; revision: number } {
  const targetName = input.targetName.trim();
  const targetNameNorm = normalizeKey(targetName);
  const value = input.kind === 'player' ? '' : (input.value ?? '').trim();
  const valueNorm = value ? normalizeKey(value) : '';
  const entityId = input.entityId?.trim() || null;
  const expiresAt = input.cooldownDays === null ? null : nowSec + Math.round(input.cooldownDays * 86400);
  const clientDeleteInt = input.clientDelete ? 1 : 0;

  const existing = db.prepare(
    `SELECT id, client_delete FROM player_library_rejected_additions
     WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
       AND kind = ? AND target_name_norm = ? AND value_norm = ?
       AND COALESCE(entity_id, '') = COALESCE(?, '')
     ORDER BY id DESC LIMIT 1`,
  ).get(nowSec, input.kind, targetNameNorm, valueNorm, entityId) as { id: number; client_delete: number } | undefined;

  let ruleId: number;
  let needsRevisionBump = false;
  if (existing) {
    db.prepare(
      `UPDATE player_library_rejected_additions
       SET target_name = ?, value = ?, client_delete = ?, created_at = ?, expires_at = ?
       WHERE id = ?`,
    ).run(targetName, value, clientDeleteInt, nowSec, expiresAt, existing.id);
    ruleId = existing.id;
    needsRevisionBump = clientDeleteInt === 1 || existing.client_delete === 1;
  } else {
    const inserted = db.prepare(
      `INSERT INTO player_library_rejected_additions
         (kind, entity_id, target_name, target_name_norm, value, value_norm, client_delete, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(input.kind, entityId, targetName, targetNameNorm, value, valueNorm, clientDeleteInt, nowSec, expiresAt);
    ruleId = Number(inserted.lastInsertRowid);
    needsRevisionBump = clientDeleteInt === 1;
  }

  const revision = (needsRevisionBump && !options?.skipRevisionBump)
    ? bumpLibraryRevision(db)
    : ((db.prepare('SELECT revision FROM player_library_meta WHERE id = 1').get() as
        { revision: number } | undefined)?.revision ?? 0);

  const row = db.prepare(
    `SELECT id, kind, entity_id, target_name, target_name_norm, value, value_norm, client_delete, created_at, expires_at
     FROM player_library_rejected_additions WHERE id = ?`,
  ).get(ruleId) as Parameters<typeof rowToRule>[0];
  return { rule: rowToRule(row), revision };
}

export function revokeRejectionRule(
  db: Database.Database,
  id: number,
  nowSec: number,
): { revoked: boolean; revision: number } {
  const row = db.prepare(
    'SELECT id, client_delete FROM player_library_rejected_additions WHERE id = ? AND revoked_at IS NULL',
  ).get(id) as { id: number; client_delete: number } | undefined;
  if (!row) {
    const revision = (db.prepare('SELECT revision FROM player_library_meta WHERE id = 1').get() as
      { revision: number } | undefined)?.revision ?? 0;
    return { revoked: false, revision };
  }
  db.prepare('UPDATE player_library_rejected_additions SET revoked_at = ? WHERE id = ?').run(nowSec, id);
  const revision = row.client_delete === 1
    ? bumpLibraryRevision(db)
    : ((db.prepare('SELECT revision FROM player_library_meta WHERE id = 1').get() as
        { revision: number } | undefined)?.revision ?? 0);
  return { revoked: true, revision };
}

export function revokeRestoredRejectionRules(
  db: Database.Database,
  liveEntities: readonly PlayerEntity[],
  nowSec: number,
): number {
  const activeRules = listActiveRejectionRules(db, nowSec);
  if (!activeRules.length || !liveEntities.length) return 0;

  const liveById = new Map<string, { nameKeys: Set<string>; gameIdKeys: Set<string> }>();
  const liveByName = new Map<string, Array<{ nameKeys: Set<string>; gameIdKeys: Set<string> }>>();
  for (const entity of liveEntities) {
    const entry = {
      nameKeys: new Set(entity.names.map(normalizeKey)),
      gameIdKeys: new Set(entity.gameIds.map(normalizeKey)),
    };
    liveById.set(entity.entityId, entry);
    for (const nameKey of entry.nameKeys) {
      const list = liveByName.get(nameKey) ?? [];
      list.push(entry);
      liveByName.set(nameKey, list);
    }
  }

  let revokedCount = 0;
  const stmt = db.prepare(
    'UPDATE player_library_rejected_additions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
  );
  for (const rule of activeRules) {
    const matchedEntries: Array<{ nameKeys: Set<string>; gameIdKeys: Set<string> }> = [];
    if (rule.entityId) {
      const byId = liveById.get(rule.entityId);
      if (byId) matchedEntries.push(byId);
    }
    const byName = liveByName.get(rule.targetNameNorm);
    if (byName) {
      for (const item of byName) {
        if (!matchedEntries.includes(item)) matchedEntries.push(item);
      }
    }
    if (!matchedEntries.length) continue;

    let restored = false;
    if (rule.kind === 'player') {
      restored = true;
    } else if (rule.kind === 'game_id' && rule.valueNorm) {
      restored = matchedEntries.some(item => item.gameIdKeys.has(rule.valueNorm));
    } else if (rule.kind === 'alias' && rule.valueNorm) {
      restored = matchedEntries.some(item => item.nameKeys.has(rule.valueNorm));
    }
    if (restored) {
      revokedCount += stmt.run(nowSec, rule.id).changes;
    }
  }
  return revokedCount;
}

export function filterEntityByRejectionRules(
  entity: PlayerEntity,
  publicKeysById: ReadonlyMap<string, { names: Set<string>; gameIds: Set<string> }>,
  rules: readonly RejectionRule[],
): { entity: PlayerEntity | null; droppedCount: number } {
  if (!rules.length) return { entity, droppedCount: 0 };

  const existingPublic = publicKeysById.get(entity.entityId);
  const nameKeys = new Set(entity.names.map(normalizeKey));
  const matching = rules.filter(rule =>
    (rule.entityId !== null && rule.entityId === entity.entityId) ||
    nameKeys.has(rule.targetNameNorm),
  );
  if (!matching.length) return { entity, droppedCount: 0 };

  // Never suppress an already-approved public entity via a 'player' rule.
  if (!existingPublic && matching.some(rule => rule.kind === 'player')) {
    return { entity: null, droppedCount: 1 };
  }

  const blockedGameIds = new Set(matching.filter(rule => rule.kind === 'game_id').map(rule => rule.valueNorm));
  const blockedAliases = new Set(matching.filter(rule => rule.kind === 'alias').map(rule => rule.valueNorm));

  let droppedCount = 0;
  let nextGameIds = entity.gameIds;
  if (blockedGameIds.size > 0) {
    nextGameIds = entity.gameIds.filter(value => {
      const norm = normalizeKey(value);
      // Never strip a gameId that is already approved in the public library.
      if (existingPublic?.gameIds.has(norm)) return true;
      if (blockedGameIds.has(norm)) {
        droppedCount++;
        return false;
      }
      return true;
    });
  }

  let nextNames = entity.names;
  if (blockedAliases.size > 0 && entity.names.length > 1) {
    const filtered = entity.names.filter(value => {
      const norm = normalizeKey(value);
      if (existingPublic?.names.has(norm)) return true;
      if (blockedAliases.has(norm)) return false;
      return true;
    });
    if (filtered.length > 0 && filtered.length < entity.names.length) {
      droppedCount += entity.names.length - filtered.length;
      nextNames = filtered;
    }
  }

  return {
    entity: droppedCount > 0 ? { ...entity, names: nextNames, gameIds: nextGameIds } : entity,
    droppedCount,
  };
}
