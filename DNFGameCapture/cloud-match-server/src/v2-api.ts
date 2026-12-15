import { createHash, randomBytes } from 'node:crypto';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
  type Router,
} from 'express';
import type Database from 'better-sqlite3';
import { z } from 'zod';

import type { BroadcasterAttributionService } from './broadcaster-attribution.js';
import { getActiveClientBan, type ClientBan } from './client-ban.js';
import {
  hashSessionToken,
  isLicenseUsable,
  type LicenseRecord,
} from './auth.js';
import {
  canonicalizeIdentifiers,
  MAX_PLAYER_ENTITY_VALUES,
  detectIdentifierConflicts,
  resolvePlayerIdentity,
  type PlayerEntity,
} from './player-library.js';
import { deviceIdSchema, playerNameSchema } from './schemas.js';
import { activateStoredLicense, disableLicense, LicenseError } from './license-store.js';
import { TtsQuotaError, type TtsGenerator } from './tts-generate.js';
import { VoiceError } from './voices.js';
export { createLicense, listLicenses } from './license-store.js';
import { listPlayerLibrary, readAutomaticIdentityEvidence } from './library-store.js';
import { reconcileLibrarySubmission } from './library-submission-reconcile.js';
import { listActiveRejectionRules, listClientDeletedAdditions, type RejectionRule } from './library-rejection-rules.js';
import { identityKey, type AutomaticIdentityEvidence } from './library-identity-policy.js';
import { applyPlayerNamePolicy, projectPlayerNamePolicy } from './player-name-policy.js';
import { canonicalEntityRedirects, type EntityRedirect } from './library-store.js';
export { listPlayerLibrary } from './library-store.js';
import {
  adminPublishPlayerLibrary, GameIdDeleteRequest, LibraryAdminError, libraryReviewGuardSchema,
  listDeviceSubmissions, mutatePublicLibrary, normalizeDeleteRequests, parseAdminEntities,
  readAdminSubmission, reviewAdminSubmissions, revisionSchema, projectedLibrary,
} from './library-admin-data.js';

const MAX_LIBRARY_BYTES = 256 * 1024;
const DEFAULT_SESSION_TTL_SECONDS = 5 * 24 * 60 * 60;
const entityIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const identifierSchema = z.string().min(1).max(128);
const playerEntityInputSchema = z.object({
  entityId: entityIdSchema.optional(),
  names: z.array(playerNameSchema).min(1).max(MAX_PLAYER_ENTITY_VALUES),
  gameIds: z.array(identifierSchema).max(MAX_PLAYER_ENTITY_VALUES),
}).strip();
const deleteRequestInputSchema = z.object({
  entityId: entityIdSchema.optional(),
  playerName: identifierSchema,
  gameId: identifierSchema,
}).strip();
const playerLibraryPayloadSchema = z.object({
  entities: z.array(playerEntityInputSchema).max(10_000),
  deleteRequests: z.array(deleteRequestInputSchema).max(200).optional(),
  baseRevision: revisionSchema.optional(),
}).strict();
const activateSchema = z.object({
  key: z.string().min(1).max(256),
  deviceId: deviceIdSchema,
  clientVersion: z.string().max(64).optional(),
}).strict();
const validateSchema = z.object({
  sessionToken: z.string().min(32).max(256),
  deviceId: deviceIdSchema,
}).strict();
const resolveSchema = z.object({
  gameIds: z.array(identifierSchema).max(64).default([]),
  activeEntityIds: z.array(entityIdSchema).max(8).refine(ids => new Set(ids).size === ids.length).optional(),
}).strip();

export interface V2ApiOptions {
  db: Database.Database;
  now(): number;
  serverUrl: string;
  sessionTtlSeconds?: number;
  allowLegacyPermanentKeys?: boolean;
  resolveClientIp?(remoteAddress: string): string;
  attribution?: BroadcasterAttributionService;
  /** 用户侧豆包语音生成（带额度 / 预算熔断）；不传则不开放 /tts 接口 */
  tts?: TtsGenerator;
}

export interface SubmittedPlayerEntity {
  entityId?: string;
  names: string[];
  gameIds: string[];
}

export interface PublicPlayerEntity extends PlayerEntity {}

export interface SessionContext {
  deviceId: string;
  license: LicenseRecord;
}

class V2RequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

function clientBanError(ban: ClientBan): V2RequestError {
  return new V2RequestError(403, 'account_banned', {
    bannedUntil: ban.expiresAt,
  });
}

function jsonByteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

function canonicalValues(values: readonly string[]): string[] {
  return [...new Set(values.map(identityKey))].sort();
}

function submissionSignature(entities: readonly PlayerEntity[], redirects: ReadonlyMap<string, string>): string {
  // Keep each source group and its identity; flattened public unions can hide new merge evidence.
  return JSON.stringify([...new Set(entities.map(entity => JSON.stringify([
    redirects.get(entity.entityId) ?? entity.entityId, canonicalValues(entity.names), canonicalValues(entity.gameIds),
  ])))].sort());
}

function normalizeSubmittedEntities(
  entities: readonly SubmittedPlayerEntity[],
): PlayerEntity[] {
  const merged = new Map<string, PlayerEntity>();
  for (const source of entities) {
    const names = canonicalizeIdentifiers(source.names), gameIds = canonicalizeIdentifiers(source.gameIds);
    // Use a deterministic name-based ID for anonymous entries so multiple broadcasters adding the same
    // new player share one entityId instead of creating per-device duplicate-name conflicts.
    const primaryName = canonicalValues(names)[0] ?? '';
    const entityId = source.entityId ?? `player-${createHash('sha256')
      .update(JSON.stringify(['submission-v2-name', primaryName]))
      .digest('hex').slice(0, 24)}`;
    const existing = merged.get(entityId);
    if (!existing) {
      merged.set(entityId, { entityId, names, gameIds });
    } else {
      existing.names = canonicalizeIdentifiers([...existing.names, ...names]);
      existing.gameIds = canonicalizeIdentifiers([...existing.gameIds, ...gameIds]);
    }
  }
  return [...merged.values()];
}

function createPendingSignature(
  current: ReturnType<typeof listPlayerLibrary>,
  evidence: AutomaticIdentityEvidence,
  rejectionRules: readonly RejectionRule[] = [],
) {
  const redirects = new Map(current.entityRedirects.map(item => [item.fromEntityId, item.toEntityId]));
  const known = new Map(current.entities.map(entity => [entity.entityId, {
    names: new Set(canonicalValues(entity.names)), gameIds: new Set(canonicalValues(entity.gameIds)),
  }]));
  return (entities: PlayerEntity[], projection?: ReturnType<typeof projectedLibrary>): string => {
    const reconciled = reconcileLibrarySubmission(current.entities, entities, current.entityRedirects, rejectionRules).entities;
    if (new Set(reconciled.map(entity => entity.entityId)).size !== reconciled.length) return submissionSignature(reconciled, redirects);
    const changed = reconciled.filter(entity => {
      const previous = known.get(redirects.get(entity.entityId) ?? entity.entityId);
      return !previous || entity.names.some(value => !previous.names.has(identityKey(value))) ||
        entity.gameIds.some(value => !previous.gameIds.has(identityKey(value)));
    });
    if (changed.length !== reconciled.length) {
      projection ??= projectedLibrary(current.entities, reconciled, evidence);
      // Even a no-op row can trigger publication when every changed row is blocked in partial review.
      // Prune it only when the full projection cannot create redirects or new automatic evidence.
      if (!projection.automaticGroups.length) return submissionSignature(changed, redirects);
    }
    return submissionSignature(reconciled, redirects);
  };
}

function deleteRequestsSignature(deleteRequests: readonly GameIdDeleteRequest[]): string {
  if (!deleteRequests.length) return '';
  return JSON.stringify(
    deleteRequests
      .map(item => `${item.entityId}\0${identityKey(item.gameId)}`)
      .sort(),
  );
}

function findPendingSubmission(db: Database.Database, deviceId: string, signature: string,
  signatureOf: ReturnType<typeof createPendingSignature>,
  deleteSig: string,
  current: ReturnType<typeof listPlayerLibrary>): number | undefined {
  const rows = db.prepare(`SELECT id,payload_json,delete_requests_json FROM player_library_submissions
    WHERE device_id=? AND status='pending' ORDER BY id`).iterate(deviceId) as Iterable<{ id: number; payload_json: string; delete_requests_json?: string }>;
  for (const row of rows) {
    if (Buffer.byteLength(row.payload_json, 'utf8') > MAX_LIBRARY_BYTES) continue;
    let entities: PlayerEntity[] = [];
    try {
      const parsed = JSON.parse(row.payload_json) as { entities?: unknown };
      if (Array.isArray(parsed?.entities) && parsed.entities.length === 0) {
        entities = [];
      } else {
        entities = parseAdminEntities(parsed, index => `submission-${row.id}-${index}`);
      }
    } catch { continue; }
    let rowDeleteSig = '';
    try {
      const rawDeletes = row.delete_requests_json ? JSON.parse(row.delete_requests_json) : [];
      const normalizedDeletes = normalizeDeleteRequests(current.entities, current.entityRedirects, Array.isArray(rawDeletes) ? rawDeletes : []);
      rowDeleteSig = deleteRequestsSignature(normalizedDeletes);
    } catch { rowDeleteSig = ''; }
    if (signatureOf(entities) === signature && rowDeleteSig === deleteSig) return row.id;
  }
  return undefined;
}

export interface PlayerLibraryReviewGuard { revision: number; submissionRevision: string }

export function approvePlayerLibrarySubmission(
  db: Database.Database, submissionId: number, nowSec: number, guard: PlayerLibraryReviewGuard,
): { ok: true; revision: number } | { ok: false; code: string } {
  try {
    const parsed = libraryReviewGuardSchema.safeParse(guard);
    if (!parsed.success) return { ok: false, code: 'invalid_request' };
    const result = reviewAdminSubmissions(db, parsed.data.revision, nowSec, 'approve',
      [{ id: submissionId, submissionRevision: parsed.data.submissionRevision }]);
    return { ok: true, revision: result.revision };
  } catch (error) {
    if (!(error instanceof LibraryAdminError)) return { ok: false, code: 'internal_error' };
    // Names retain unique ownership; identifier references can be shared.
    const code = error.code === 'ownership_conflict'
      ? error.conflicts.some(conflict => conflict.kind === 'names') ? 'name_conflict' : 'identifier_conflict'
      : error.code;
    return { ok: false, code };
  }
}

export function createPlayerLibraryEntity(
  db: Database.Database, entity: SubmittedPlayerEntity, nowSec: number, revision: number,
): { revision: number; entity: PublicPlayerEntity } {
  if (!revisionSchema.safeParse(revision).success) throw new LibraryAdminError(400, 'invalid_request');
  const result = mutatePublicLibrary(db, revision, nowSec, 'create', parseAdminEntities({ entities: [entity] }));
  return { revision: result.revision, entity: result.entity! };
}

export function loadSession(
  db: Database.Database,
  token: string,
  deviceId: string,
  nowSec: number,
): SessionContext | null {
  if (getActiveClientBan(db, [deviceId], nowSec)) return null;
  const row = db.prepare(
    `SELECT s.device_id, s.expires_at, l.id, l.key_hash, l.expires_at AS license_expires_at,
            l.player_name_policy, l.library_admin, l.library_submit_review,
            l.disabled_at, l.bound_device_id
     FROM auth_sessions AS s
     JOIN licenses AS l ON l.id = s.license_id
     WHERE s.token_hash = ? AND s.device_id = ?`,
  ).get(hashSessionToken(token), deviceId) as {
    device_id: string;
    expires_at: number;
    id: number;
    key_hash: string;
    license_expires_at: number | null;
    disabled_at: number | null;
    bound_device_id: string | null;
    player_name_policy: LicenseRecord['playerNamePolicy'];
    library_admin: number;
    library_submit_review: number;
  } | undefined;
  if (!row || nowSec >= row.expires_at || row.bound_device_id !== deviceId) return null;
  const license: LicenseRecord = {
    id: row.id,
    keyHash: row.key_hash,
    expiresAt: row.license_expires_at,
    disabledAt: row.disabled_at,
    boundDeviceId: row.bound_device_id,
    playerNamePolicy: row.player_name_policy,
    libraryAdmin: row.library_admin === 1,
    librarySubmitReview: row.library_submit_review === 1,
  };
  if (!isLicenseUsable(license, nowSec).ok) return null;
  db.prepare('UPDATE auth_sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowSec, hashSessionToken(token));
  return { deviceId, license };
}

function bearerToken(request: Request): string | null {
  const value = request.get('authorization');
  return value?.startsWith('Bearer ') ? value.slice(7).trim() || null : null;
}

function observeLicenseRequest(
  options: V2ApiOptions,
  request: Request,
  deviceId: string,
  license: LicenseRecord,
): void {
  if (!options.attribution) return;
  try {
    const remoteAddress = request.socket.remoteAddress ?? 'unknown';
    options.attribution.observeLicense({
      licenseId: license.id,
      licenseDeviceId: deviceId,
      ipAddress: options.resolveClientIp?.(remoteAddress) ?? remoteAddress,
      observedAt: options.now(),
    });
  } catch {
    // Attribution is diagnostic and must not block a valid authorization request.
  }
}

function requireSession(options: V2ApiOptions) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    const deviceId = typeof request.header('x-dnf-device-id') === 'string'
      ? request.header('x-dnf-device-id')!.trim()
      : '';
    const token = bearerToken(request);
    const parsedDevice = deviceIdSchema.safeParse(deviceId);
    const ban = parsedDevice.success
      ? getActiveClientBan(options.db, [parsedDevice.data], options.now())
      : null;
    if (ban) {
      next(clientBanError(ban));
      return;
    }
    const session = parsedDevice.success && token
      ? loadSession(options.db, token, parsedDevice.data, options.now())
      : null;
    if (!session) {
      next(new V2RequestError(401, 'unauthorized'));
      return;
    }
    (request as Request & { v2Session: SessionContext }).v2Session = session;
    observeLicenseRequest(options, request, session.deviceId, session.license);
    next();
  };
}

function currentPolicy(db: Database.Database, deviceId: string): number | null {
  return (db.prepare(
    'SELECT ocr_disabled_until FROM broadcaster_policies WHERE device_id = ?',
  ).get(deviceId) as { ocr_disabled_until: number | null } | undefined)?.ocr_disabled_until ?? null;
}

function playerLibraryForPolicy(
  library: ReturnType<typeof listPlayerLibrary>,
  policy: LicenseRecord['playerNamePolicy'],
): ReturnType<typeof listPlayerLibrary> {
  const projection = projectPlayerNamePolicy(library.entities, policy);
  const redirects: EntityRedirect[] = [];
  for (const redirect of library.entityRedirects) {
    const target = projection.entityIdMap.get(redirect.toEntityId);
    if (target) redirects.push({ fromEntityId: redirect.fromEntityId, toEntityId: target });
  }
  for (const entity of library.entities) {
    const target = projection.entityIdMap.get(entity.entityId);
    if (target && target !== entity.entityId) redirects.push({ fromEntityId: entity.entityId, toEntityId: target });
  }
  return {
    revision: library.revision,
    entities: projection.entities,
    entityRedirects: canonicalEntityRedirects(projection.entities, redirects),
  };
}

function authResponse(
  options: V2ApiOptions,
  deviceId: string,
  token: string,
  license: LicenseRecord,
): Record<string, unknown> {
  return {
    ok: true,
    sessionToken: token,
    cloudServerUrl: options.serverUrl,
    // Keep the wire value numeric so native clients can distinguish a
    // permanent license from an omitted/invalid expiry without relying on
    // JSON null conversion rules.
    licenseExpiresAt: license.expiresAt ?? 0xFFFFFFFF,
    ocrDisabledUntil: currentPolicy(options.db, deviceId),
    playerNamePolicy: license.playerNamePolicy,
    libraryAdmin: license.libraryAdmin === true,
    librarySubmitReview: license.librarySubmitReview === true,
    capabilities: [
      'server_auth_v2',
      'player_library_v2',
      'player_library_admin_mirror',
      'ocr_policy_v1',
    ],
  };
}

function handleError(
  error: unknown,
  _request: Request,
  response: Response,
  _next: NextFunction,
): void {
  if (error instanceof TtsQuotaError) {
    response.status(error.status).json({ ok: false, code: error.code, ...error.details });
    return;
  }
  if (error instanceof VoiceError) {
    response.status(error.status).json({ ok: false, code: error.code });
    return;
  }
  if (error instanceof LibraryAdminError) {
    response.status(error.status).json({ ok: false, code: error.code, conflicts: error.conflicts, ...(error.extra ?? {}) });
    return;
  }
  if (error instanceof V2RequestError || error instanceof LicenseError) {
    response.status(error.status).json({ ok: false, code: error.code,
      ...(error instanceof V2RequestError ? error.details : {}) });
    return;
  }
  response.status(500).json({ ok: false, code: 'internal_error' });
}

export function createV2Api(options: V2ApiOptions): Router {
  const router = express.Router();
  const sessionTtlSeconds = options.sessionTtlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  router.use(express.json({ limit: `${MAX_LIBRARY_BYTES + 32_768}b` }));

  // Read-only deployment probe: never activate a real card just to verify an upgrade.
  router.get('/health', (_request, response) => {
    response.json({ ok: true, protocolVersion: 2, cloudServerUrl: options.serverUrl,
      allowLegacyPermanentKeys: options.allowLegacyPermanentKeys === true });
  });

  router.post('/auth/activate', (request, response, next) => {
    try {
      const parsed = activateSchema.safeParse(request.body);
      if (!parsed.success) throw new V2RequestError(400, 'invalid_request');
      const { key, deviceId } = parsed.data;
      const ban = getActiveClientBan(options.db, [deviceId], options.now());
      if (ban) throw clientBanError(ban);
      const { token, license } = activateStoredLicense(options.db, key, deviceId, options.now(), sessionTtlSeconds,
        options.allowLegacyPermanentKeys);
      observeLicenseRequest(options, request, deviceId, license);
      response.json(authResponse(options, deviceId, token, license));
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/validate', (request, response, next) => {
    try {
      const parsed = validateSchema.safeParse(request.body);
      if (!parsed.success) throw new V2RequestError(400, 'invalid_request');
      const ban = getActiveClientBan(options.db, [parsed.data.deviceId], options.now());
      if (ban) throw clientBanError(ban);
      const session = loadSession(options.db, parsed.data.sessionToken, parsed.data.deviceId, options.now());
      if (!session) throw new V2RequestError(401, 'invalid_session');
      observeLicenseRequest(options, request, parsed.data.deviceId, session.license);
      response.json(authResponse(options, parsed.data.deviceId, parsed.data.sessionToken, session.license));
    } catch (error) {
      next(error);
    }
  });

  router.get('/player-library', requireSession(options), (request, response, next) => {
    try {
      const session = (request as Request & { v2Session: SessionContext }).v2Session;
      const library = playerLibraryForPolicy(listPlayerLibrary(options.db), session.license.playerNamePolicy);
      const deletedAdditions = listClientDeletedAdditions(
        options.db,
        options.now(),
        library.entities,
        library.entityRedirects,
      );
      const payload = {
        ok: true,
        ...library,
        deletedAdditions,
        libraryAdmin: session.license.libraryAdmin === true,
        librarySubmitReview: session.license.librarySubmitReview === true,
        authoritativeCloud: true,
        strictCloudMirror: false,
        aliasAppendSupported: true,
      };
      if (jsonByteLength(payload) > MAX_LIBRARY_BYTES) throw new V2RequestError(413, 'library_too_large');
      response.json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/player-library/resolve', requireSession(options), (request, response, next) => {
    try {
      const parsed = resolveSchema.safeParse(request.body);
      if (!parsed.success) throw new V2RequestError(400, 'invalid_request');
      const session = (request as Request & { v2Session: SessionContext }).v2Session;
      const library = playerLibraryForPolicy(listPlayerLibrary(options.db), session.license.playerNamePolicy);
      const redirects = new Map(library.entityRedirects.map(item => [item.fromEntityId, item.toEntityId]));
      const activeIds = parsed.data.activeEntityIds?.map(id => redirects.get(id) ?? id);
      if (activeIds && new Set(activeIds).size !== activeIds.length) throw new V2RequestError(400, 'ambiguous_active_roster');
      response.json({ ok: true, ...resolvePlayerIdentity(library.entities, parsed.data.gameIds, activeIds) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/player-library/admin-publish', requireSession(options), (request, response, next) => {
    try {
      const session = (request as Request & { v2Session: SessionContext }).v2Session;
      if (!session.license.libraryAdmin) {
        throw new V2RequestError(403, 'admin_required');
      }
      const parsed = playerLibraryPayloadSchema.safeParse(request.body);
      if (!parsed.success || jsonByteLength(request.body) > MAX_LIBRARY_BYTES) {
        throw new V2RequestError(400, 'invalid_library');
      }
      const result = adminPublishPlayerLibrary(
        options.db,
        parsed.data.entities,
        options.now(),
        `client_admin:${session.deviceId}:lic#${session.license.id}`,
        session.deviceId,
        parsed.data.baseRevision,
      );
      response.json({ ok: true, ...result });
    } catch (error) {
      next(error);
    }
  });

  router.get('/player-library/my-submissions', requireSession(options), (request, response, next) => {
    try {
      const session = (request as Request & { v2Session: SessionContext }).v2Session;
      const submissions = listDeviceSubmissions(options.db, session.deviceId, 25);
      response.json({ ok: true, submissions });
    } catch (error) {
      next(error);
    }
  });

  router.post('/player-library/submit', requireSession(options), (request, response, next) => {
    try {
      const session = (request as Request & { v2Session: SessionContext }).v2Session;
      if (!session.license.libraryAdmin && !session.license.librarySubmitReview) {
        throw new V2RequestError(403, 'submissions_disabled');
      }
      const parsed = playerLibraryPayloadSchema.safeParse(request.body);
      if (!parsed.success || jsonByteLength(request.body) > MAX_LIBRARY_BYTES) {
        throw new V2RequestError(400, 'invalid_library');
      }
      const normalized = applyPlayerNamePolicy(
        normalizeSubmittedEntities(parsed.data.entities),
        session.license.playerNamePolicy,
      );
      const rawDeleteRequests = parsed.data.deleteRequests ?? [];
      const result = options.db.transaction(() => {
        const current = listPlayerLibrary(options.db);
        const validDeleteRequests = normalizeDeleteRequests(current.entities, current.entityRedirects, rawDeleteRequests);
        if (!normalized.length && !validDeleteRequests.length) {
          return { ok: true, status: 'no_changes', revision: current.revision,
            identifierConflictCount: 0, ownershipConflictCount: 0, deleteRequestCount: 0 };
        }
        const activeRejections = listActiveRejectionRules(options.db, options.now());
        const analysis = reconcileLibrarySubmission(current.entities, normalized, current.entityRedirects, activeRejections);
        const effectiveEntities = analysis.entities;
        const evidence = readAutomaticIdentityEvidence(options.db);
        const projection = projectedLibrary(current.entities, effectiveEntities, evidence);
        const counts = { revision: current.revision,
          identifierConflictCount: projection.conflicts.filter(conflict => conflict.kind !== 'names').length,
          ownershipConflictCount: projection.conflicts.length,
          deleteRequestCount: validDeleteRequests.length };
        const hasEntityChanges = effectiveEntities.length > 0 && (
          analysis.addedEntityCount > 0 || analysis.updatedEntityCount > 0 ||
          projection.conflicts.length > 0 || projection.automaticGroups.length > 0
        );
        if (!hasEntityChanges && !validDeleteRequests.length) {
          return { ok: true, status: 'no_changes', ...counts };
        }
        // Store only delta additions for matched existing public entities so approving an older
        // submission later can never resurrect game IDs or aliases deleted in the meantime.
        let storedEntities: PlayerEntity[] = [];
        if (hasEntityChanges) {
          const publicById = new Map(current.entities.map(entity => [entity.entityId, entity]));
          const involvedIds = new Set<string>();
          for (const conflict of projection.conflicts) {
            for (const id of conflict.entityIds) involvedIds.add(id);
          }
          for (const group of projection.automaticGroups) {
            for (const id of group) involvedIds.add(id);
          }
          for (let i = 0; i < effectiveEntities.length; i += 1) {
            const ent = effectiveEntities[i];
            const change = analysis.entityChanges[i];
            if (!change) continue;
            if (change.status === 'added' || involvedIds.has(ent.entityId)) {
              storedEntities.push(ent);
              continue;
            }
            if (change.status === 'updated') {
              const pub = publicById.get(ent.entityId);
              const anchorName = pub?.names[0] ?? ent.names[0];
              const deltaNames = canonicalizeIdentifiers(
                anchorName ? [anchorName, ...change.additions.names] : change.additions.names,
              );
              const deltaGameIds = [...change.additions.gameIds];
              if (deltaNames.length > 0 && (change.additions.names.length > 0 || deltaGameIds.length > 0)) {
                storedEntities.push({
                  entityId: ent.entityId,
                  names: deltaNames,
                  gameIds: deltaGameIds,
                });
              }
            }
          }
        }
        const signatureOf = createPendingSignature(current, evidence, activeRejections);
        const delSig = deleteRequestsSignature(validDeleteRequests);
        const pendingId = findPendingSubmission(options.db, session.deviceId, signatureOf(storedEntities, projection), signatureOf, delSig, current);
        if (pendingId !== undefined) return { ok: true, status: 'already_pending', submissionId: pendingId, ...counts };
        // Store reconciled non-empty entities and verified explicit delete requests.
        const inserted = options.db.prepare(
          `INSERT INTO player_library_submissions (device_id, payload_json, delete_requests_json, status, created_at, client_visible)
           VALUES (?, ?, ?, 'pending', ?, 1)`,
        ).run(
          session.deviceId,
          JSON.stringify({ entities: storedEntities } satisfies { entities: PlayerEntity[] }),
          JSON.stringify(validDeleteRequests),
          options.now(),
        );
        return { ok: true, status: 'pending_review', submissionId: Number(inserted.lastInsertRowid), ...counts };
      }).immediate();
      response.status(result.status === 'pending_review' ? 202 : 200).json(result);
    } catch (error) {
      next(error);
    }
  });

  if (options.tts) {
    const tts = options.tts;
    const licenseOf = (request: Request): number =>
      (request as Request & { v2Session: SessionContext }).v2Session.license.id;
    router.get('/tts/status', requireSession(options), (request, response, next) => {
      try {
        response.json(tts.status(licenseOf(request)));
      } catch (error) {
        next(error);
      }
    });
    router.post('/tts/generate', requireSession(options), (request, response, next) => {
      tts.generate(licenseOf(request), request.body).then(result => {
        response.json({
          ok: true,
          cached: result.cached,
          voice: result.voiceId,
          text: result.text,
          chars: result.chars,
          usage: result.usage,
          audio: result.wav.toString('base64'),
        });
      }, next);
    });
  }

  router.use(handleError);
  return router;
}

export function listPendingPlayerLibrarySubmissions(db: Database.Database): Array<{
  id: number;
  deviceId: string;
  createdAt: number;
  status: string;
}> {
  return (db.prepare(
    `SELECT id, device_id, created_at, status
     FROM player_library_submissions WHERE status = 'pending' ORDER BY created_at, id`,
  ).all() as Array<{ id: number; device_id: string; created_at: number; status: string }>).map((row) => ({
    id: row.id,
    deviceId: row.device_id,
    createdAt: row.created_at,
    status: row.status,
  }));
}

export function getPlayerLibrarySubmission(db: Database.Database, submissionId: number) {
  try {
    return db.transaction(() => {
      const library = listPlayerLibrary(db);
      const submission = readAdminSubmission(db, submissionId, library.entities);
      return { ...submission, revision: library.revision, ownershipConflicts: submission.conflicts,
        conflicts: { gameIds: [] },
        sharedIdentifiers: detectIdentifierConflicts(submission.entities) };
    })();
  } catch (error) {
    if (error instanceof LibraryAdminError && error.code === 'submission_not_found') return null;
    throw error;
  }
}

export function rejectPlayerLibrarySubmission(
  db: Database.Database, submissionId: number, nowSec: number, guard: PlayerLibraryReviewGuard,
): boolean {
  const parsed = libraryReviewGuardSchema.safeParse(guard);
  if (!parsed.success) throw new LibraryAdminError(400, 'invalid_request');
  reviewAdminSubmissions(db, parsed.data.revision, nowSec, 'reject',
    [{ id: submissionId, submissionRevision: parsed.data.submissionRevision }]);
  return true;
}

export function setLicenseDisabled(
  db: Database.Database,
  licenseId: number,
  disabledAt: number | null,
  nowSec: number,
): boolean {
  if (!db.prepare('SELECT 1 FROM licenses WHERE id=?').get(licenseId)) return false;
  disableLicense(db, licenseId, disabledAt !== null, undefined, undefined, nowSec);
  return true;
}

export function setBroadcasterOcrDisabledUntil(
  db: Database.Database,
  deviceId: string,
  disabledUntil: number | null,
  nowSec: number,
): void {
  db.prepare(
    `INSERT INTO broadcaster_policies (device_id, ocr_disabled_until, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(device_id) DO UPDATE SET
       ocr_disabled_until = excluded.ocr_disabled_until,
       updated_at = excluded.updated_at`,
  ).run(deviceId, disabledUntil, nowSec);
}

export function getBroadcasterOcrDisabledUntil(
  db: Database.Database,
  deviceId: string,
): number | null {
  return currentPolicy(db, deviceId);
}
