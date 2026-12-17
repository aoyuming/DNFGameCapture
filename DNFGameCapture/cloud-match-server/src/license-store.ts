import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { createSessionToken, generateLicenseKey, hashLicenseKey, hashSessionToken, isLegacyPermanentLicenseKey, isLicenseUsable, normalizeLicenseKey, type LicenseRecord } from './auth.js';
import { decryptLicenseKey, encryptLicenseKey, LicenseVaultError } from './license-vault.js';

export const LICENSE_PRESETS = [
  { id: 'hour', label: '1小时', durationSeconds: 3600 },
  { id: 'day', label: '1天', durationSeconds: 86400 },
  { id: 'week', label: '7天', durationSeconds: 604800 },
  { id: 'ten_days', label: '10天', durationSeconds: 864000 },
  { id: 'quarter', label: '3个月（90天）', durationSeconds: 7776000 },
  { id: 'half_year', label: '半年（180天）', durationSeconds: 15552000 },
  { id: 'year', label: '1年（365天）', durationSeconds: 31536000 },
  { id: 'permanent', label: '永久', durationSeconds: null },
] as const;
export const MAX_LICENSE_BATCH = 200;
const MAX_EXPIRY = 0xFFFFFFFE;
export class LicenseError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}
export function presetSeconds(id: string): number | null {
  const found = LICENSE_PRESETS.find(p => p.id === id);
  if (!found) throw new LicenseError(400, 'invalid_preset');
  return found.durationSeconds;
}
function boundedTime(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_EXPIRY) throw new LicenseError(400, 'invalid_expiry');
  return value;
}
export interface ManagedLicense extends LicenseRecord {
  label: string; cardName: string; createdAt: number; updatedAt: number; revision: number;
  activationMode: 'fixed' | 'first_use'; durationSeconds: number | null; activatedAt: number | null; hasKey: boolean;
  libraryAdmin: boolean;
  librarySubmitReview: boolean;
  broadcasterGroupId: string | null;
  broadcasterGroupName: string | null;
}
type StoredLicenseRow = Omit<ManagedLicense, 'hasKey' | 'libraryAdmin' | 'librarySubmitReview'> & {
  keyCiphertext: string | null;
  libraryAdmin: number;
  librarySubmitReview: number;
};
type StoredLicense = Omit<ManagedLicense, 'hasKey'> & { keyCiphertext: string | null };
const columns = `id,key_hash AS keyHash,label,card_name AS cardName,expires_at AS expiresAt,disabled_at AS disabledAt,
  bound_device_id AS boundDeviceId,created_at AS createdAt,updated_at AS updatedAt,revision,
  player_name_policy AS playerNamePolicy,library_admin AS libraryAdmin,library_submit_review AS librarySubmitReview,
  broadcaster_group_id AS broadcasterGroupId,broadcaster_group_name AS broadcasterGroupName,
  activation_mode AS activationMode,duration_seconds AS durationSeconds,activated_at AS activatedAt,key_ciphertext AS keyCiphertext`;
function hydrateLicense(row: StoredLicenseRow): StoredLicense {
  return { ...row, libraryAdmin: row.libraryAdmin === 1, librarySubmitReview: row.librarySubmitReview === 1 };
}
function storedLicense(db: Database.Database, id: number): StoredLicense {
  const row = db.prepare(`SELECT ${columns} FROM licenses WHERE id=?`).get(id) as StoredLicenseRow | undefined;
  if (!row) throw new LicenseError(404, 'license_not_found');
  return hydrateLicense(row);
}
function publicLicense(row: StoredLicense) {
  const { keyHash: _hash, keyCiphertext, ...publicFields } = row;
  return { ...publicFields, hasKey: keyCiphertext !== null };
}
export function getManagedLicense(db: Database.Database, id: number) { return publicLicense(storedLicense(db, id)); }
export function listLicenses(db: Database.Database) {
  return (db.prepare(`SELECT ${columns} FROM licenses ORDER BY id DESC`).all() as StoredLicenseRow[]).map(row => publicLicense(hydrateLicense(row)));
}
export function getActiveLicenseIdForDevice(db: Database.Database, deviceId: string, nowSec: number): number | null {
  if (!deviceId) return null;
  const row = db.prepare(`
    SELECT session.license_id AS licenseId
    FROM auth_sessions AS session
    JOIN licenses AS license ON license.id = session.license_id
    WHERE session.device_id = ?
      AND session.expires_at > ?
      AND license.bound_device_id = session.device_id
      AND license.disabled_at IS NULL
      AND (license.expires_at IS NULL OR license.expires_at > ?)
    ORDER BY session.last_seen_at DESC, session.rowid DESC
    LIMIT 1
  `).get(deviceId, nowSec, nowSec) as { licenseId: number } | undefined;
  return row?.licenseId ?? null;
}
export function setLicenseCardName(db: Database.Database, id: number, name: string, nowSec: number): void {
  const normalized = name.trim();
  if (!normalized) return;
  db.prepare('UPDATE licenses SET card_name=?,updated_at=? WHERE id=? AND card_name<>?')
    .run(normalized, nowSec, id, normalized);
}
function audit(db: Database.Database, id: number, action: string, now: number, details: object) {
  db.prepare('INSERT INTO license_audit(license_id,action,created_at,details_json) VALUES(?,?,?,?)').run(id, action, now, JSON.stringify(details));
}
export function licenseAudit(db: Database.Database, id: number) {
  storedLicense(db, id);
  const rows = db.prepare('SELECT id,action,created_at AS createdAt,details_json AS details FROM license_audit WHERE license_id=? ORDER BY id DESC LIMIT 200').all(id) as
    { id: number; action: string; createdAt: number; details: string }[];
  return rows.map(row => ({ ...row, details: JSON.parse(row.details) as object }));
}
export function revealLicense(db: Database.Database, id: number): string {
  const row = storedLicense(db, id);
  if (!row.keyCiphertext) throw new LicenseError(404, 'key_unavailable');
  return decryptLicenseKey(db, row.keyCiphertext, row.keyHash);
}
function verifyRevision(row: StoredLicense, revision: number | undefined) {
  if (revision !== undefined && row.revision !== revision) throw new LicenseError(409, 'stale_license');
}
function operation<T>(db: Database.Database, requestId: string | undefined, payload: object, now: number, task: () => T): { value: T; replayed: boolean } {
  return db.transaction(() => {
    const fingerprint = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    if (requestId) {
      const old = db.prepare('SELECT fingerprint,result_json FROM license_admin_operations WHERE request_id=?').get(requestId) as { fingerprint: string; result_json: string } | undefined;
      if (old) {
        if (old.fingerprint !== fingerprint) throw new LicenseError(409, 'request_id_conflict');
        return { value: JSON.parse(old.result_json) as T, replayed: true };
      }
    }
    const value = task();
    if (requestId) db.prepare('INSERT INTO license_admin_operations VALUES(?,?,?,?)').run(requestId, fingerprint, JSON.stringify(value), now);
    return { value, replayed: false };
  }).immediate();
}
export function createLicense(db: Database.Database, input: { key: string; label?: string; expiresAt?: number | null; nowSec: number }) {
  return db.transaction(() => {
    const keyHash = hashLicenseKey(input.key), ciphertext = encryptLicenseKey(db, input.key);
    const expiresAt = input.expiresAt ?? null;
    if (expiresAt !== null) boundedTime(expiresAt);
    const result = db.prepare(`INSERT INTO licenses(key_hash,label,expires_at,created_at,updated_at,key_ciphertext) VALUES(?,?,?,?,?,?)`)
      .run(keyHash, input.label ?? '', expiresAt, input.nowSec, input.nowSec, ciphertext);
    const id = Number(result.lastInsertRowid); audit(db, id, 'generate', input.nowSec, { activationMode: 'fixed', expiresAt });
    return { id, keyHash, expiresAt };
  }).immediate();
}
export function generateLicenseBatch(db: Database.Database, input: { preset: string; count: number; label: string; key?: string; requestId: string }, now: number) {
  const duration = presetSeconds(input.preset);
  const result = operation(db, input.requestId, { action: 'generate', ...input }, now, () => {
    const ids: number[] = [];
    for (let i = 0; i < input.count; ++i) {
      const key = input.key || generateLicenseKey(duration ?? 0xFFFFFFFF);
      const hash = hashLicenseKey(key);
      if (db.prepare('SELECT 1 FROM licenses WHERE key_hash=?').get(hash)) throw new LicenseError(409, 'license_already_exists');
      const created = db.prepare(`INSERT INTO licenses(key_hash,label,expires_at,created_at,updated_at,activation_mode,duration_seconds,key_ciphertext)
        VALUES(?,?,NULL,?,?,'first_use',?,?)`).run(hash, input.label, now, now, duration, encryptLicenseKey(db, key));
      const id = Number(created.lastInsertRowid); ids.push(id);
      audit(db, id, 'generate', now, { activationMode: 'first_use', durationSeconds: duration, batchCount: input.count });
    }
    return ids;
  });
  return { licenses: result.value.map(id => ({ ...getManagedLicense(db, id), key: revealLicense(db, id) })), replayed: result.replayed };
}
export function extendLicense(db: Database.Database, id: number, preset: string, revision: number, requestId: string, now: number) {
  const added = presetSeconds(preset);
  const result = operation(db, requestId, { action: 'extend', id, preset, revision }, now, () => {
    const row = storedLicense(db, id); verifyRevision(row, revision);
    const pending = row.activationMode === 'first_use' && row.activatedAt === null;
    const expiresAt = pending || added === null || row.expiresAt === null ? null : boundedTime(Math.max(now, row.expiresAt) + added);
    const duration = added === null ? null : pending
      ? row.durationSeconds === null ? null : boundedTime(row.durationSeconds + added)
      : expiresAt === null ? null : row.durationSeconds;
    if (duration !== row.durationSeconds || expiresAt !== row.expiresAt) {
      db.prepare('UPDATE licenses SET expires_at=?,duration_seconds=?,updated_at=?,revision=revision+1 WHERE id=?').run(expiresAt, duration, now, id);
    }
    audit(db, id, 'extend', now, { preset, beforeExpiresAt: row.expiresAt, expiresAt, beforeDurationSeconds: row.durationSeconds, durationSeconds: duration });
    return id;
  });
  return { license: getManagedLicense(db, id), replayed: result.replayed };
}
export function listLicenseDevices(db: Database.Database) {
  // Authorization machine IDs and lobby device IDs belong to different namespaces.
  return db.prepare(`
    WITH identities AS (
      SELECT device_id AS deviceId FROM auth_sessions
      UNION SELECT bound_device_id FROM licenses WHERE bound_device_id IS NOT NULL
      UNION SELECT json_extract(details_json,'$.deviceId') FROM license_audit WHERE action='activate'
    )
    SELECT identity.deviceId,
           COALESCE(link.broadcaster_name,'') AS name,
           link.broadcaster_name AS broadcasterName,
           link.broadcaster_device_id AS broadcasterDeviceId
    FROM identities AS identity
    LEFT JOIN broadcaster_license_links AS link ON link.rowid=(
      SELECT candidate.rowid FROM broadcaster_license_links AS candidate
      WHERE candidate.license_device_id=identity.deviceId
      ORDER BY candidate.source='manual' DESC,candidate.updated_at DESC,candidate.rowid DESC
      LIMIT 1
    )
    WHERE identity.deviceId IS NOT NULL
    ORDER BY identity.deviceId
  `).all() as Array<{
    deviceId: string;
    name: string;
    broadcasterName: string | null;
    broadcasterDeviceId: string | null;
  }>;
}
export function rebindLicense(db: Database.Database, id: number, deviceId: string | null, revision: number, requestId: string, now: number) {
  const result = operation(db, requestId, { action: 'rebind', id, deviceId, revision }, now, () => {
    const row = storedLicense(db, id); verifyRevision(row, revision);
    if (deviceId !== null && !listLicenseDevices(db).some(d => d.deviceId === deviceId)) throw new LicenseError(400, 'unknown_device');
    db.prepare('DELETE FROM auth_sessions WHERE license_id=?').run(id);
    db.prepare('UPDATE licenses SET bound_device_id=?,updated_at=?,revision=revision+1 WHERE id=?').run(deviceId, now, id);
    audit(db, id, 'rebind', now, { beforeDeviceId: row.boundDeviceId, deviceId });
    return row.boundDeviceId;
  });
  return { license: getManagedLicense(db, id), replayed: result.replayed, oldDeviceId: result.value };
}
export function disableLicense(db: Database.Database, id: number, disabled: boolean, revision: number | undefined, requestId: string | undefined, now: number) {
  const result = operation(db, requestId, { action: 'disable', id, disabled, revision }, now, () => {
    const row = storedLicense(db, id); verifyRevision(row, revision);
    if (disabled) db.prepare('DELETE FROM auth_sessions WHERE license_id=?').run(id);
    if ((row.disabledAt !== null) !== disabled) {
      db.prepare('UPDATE licenses SET disabled_at=?,updated_at=?,revision=revision+1 WHERE id=?').run(disabled ? now : null, now, id);
      audit(db, id, disabled ? 'disable' : 'enable', now, {});
    }
    return row.boundDeviceId;
  });
  return { license: getManagedLicense(db, id), disabled, replayed: result.replayed, oldDeviceId: result.value };
}
export function recoverLicenseKey(db: Database.Database, id: number, key: string, revision: number, requestId: string, now: number) {
  const result = operation(db, requestId, { action: 'recover_key', id, keyHash: hashLicenseKey(key), revision }, now, () => {
    const row = storedLicense(db, id); verifyRevision(row, revision);
    if (hashLicenseKey(key) !== row.keyHash) throw new LicenseError(400, 'key_mismatch');
    db.prepare('UPDATE licenses SET key_ciphertext=?,updated_at=?,revision=revision+1 WHERE id=?').run(encryptLicenseKey(db, key), now, id);
    audit(db, id, 'recover_key', now, {}); return id;
  });
  return { license: getManagedLicense(db, id), replayed: result.replayed };
}

export function setLicensePlayerNamePolicy(
  db: Database.Database,
  id: number,
  policy: LicenseRecord['playerNamePolicy'],
  revision: number,
  requestId: string,
  now: number,
) {
  const result = operation(db, requestId, { action: 'player_name_policy', id, policy, revision }, now, () => {
    const row = storedLicense(db, id); verifyRevision(row, revision);
    if (row.playerNamePolicy !== policy) {
      db.prepare('UPDATE licenses SET player_name_policy=?,updated_at=?,revision=revision+1 WHERE id=?').run(policy, now, id);
      audit(db, id, 'player_name_policy', now, { before: row.playerNamePolicy, after: policy });
    }
    return id;
  });
  return { license: getManagedLicense(db, id), replayed: result.replayed };
}

export function setLicenseLibraryPermission(
  db: Database.Database,
  id: number,
  libraryAdmin: boolean,
  librarySubmitReview: boolean,
  revision: number,
  requestId: string,
  now: number,
) {
  // Direct admin write takes precedence; review-required submit applies when not direct admin.
  const nextAdmin = libraryAdmin;
  const nextSubmitReview = libraryAdmin ? false : librarySubmitReview;
  const result = operation(db, requestId, { action: 'library_admin', id, libraryAdmin: nextAdmin, librarySubmitReview: nextSubmitReview, revision }, now, () => {
    const row = storedLicense(db, id); verifyRevision(row, revision);
    if (row.libraryAdmin !== nextAdmin || row.librarySubmitReview !== nextSubmitReview) {
      db.prepare('UPDATE licenses SET library_admin=?,library_submit_review=?,updated_at=?,revision=revision+1 WHERE id=?')
        .run(nextAdmin ? 1 : 0, nextSubmitReview ? 1 : 0, now, id);
      const modeOf = (admin: boolean, review: boolean) => admin ? '管理员直写(免审核)' : review ? '允许推送(需审核)' : '仅同步(禁止推送)';
      audit(db, id, 'library_admin', now, {
        before: modeOf(row.libraryAdmin, row.librarySubmitReview),
        after: modeOf(nextAdmin, nextSubmitReview),
      });
    }
    return id;
  });
  return { license: getManagedLicense(db, id), replayed: result.replayed };
}

export function setLicenseLibraryAdmin(
  db: Database.Database,
  id: number,
  enabled: boolean,
  revision: number,
  requestId: string,
  now: number,
) {
  return setLicenseLibraryPermission(db, id, enabled, false, revision, requestId, now);
}

export function assignLicensesToGroup(
  db: Database.Database,
  licenseIds: number[],
  groupId: string,
  groupName: string,
  syncPermission: { libraryAdmin: boolean; librarySubmitReview: boolean } | null,
  now: number,
) {
  const uniqueIds = [...new Set(licenseIds.filter(id => Number.isSafeInteger(id) && id > 0))];
  if (!uniqueIds.length) throw new LicenseError(400, 'invalid_request');
  const cleanGroupId = groupId.trim().slice(0, 80);
  const cleanGroupName = groupName.trim().slice(0, 64);
  if (!cleanGroupId || !cleanGroupName) throw new LicenseError(400, 'invalid_request');

  return db.transaction(() => {
    const updated: ReturnType<typeof getManagedLicense>[] = [];
    const modeOf = (admin: boolean, review: boolean) => admin ? '管理员直写(免审核)' : review ? '允许推送(需审核)' : '仅同步(禁止推送)';
    for (const id of uniqueIds) {
      const row = storedLicense(db, id);
      if (syncPermission) {
        const nextAdmin = syncPermission.libraryAdmin;
        const nextReview = nextAdmin ? false : syncPermission.librarySubmitReview;
        db.prepare(`UPDATE licenses
          SET broadcaster_group_id=?, broadcaster_group_name=?, library_admin=?, library_submit_review=?, updated_at=?, revision=revision+1
          WHERE id=?`).run(cleanGroupId, cleanGroupName, nextAdmin ? 1 : 0, nextReview ? 1 : 0, now, id);
        audit(db, id, 'broadcaster_group', now, {
          groupId: cleanGroupId,
          groupName: cleanGroupName,
          beforePermission: modeOf(row.libraryAdmin, row.librarySubmitReview),
          afterPermission: modeOf(nextAdmin, nextReview),
        });
      } else {
        db.prepare(`UPDATE licenses
          SET broadcaster_group_id=?, broadcaster_group_name=?, updated_at=?, revision=revision+1
          WHERE id=?`).run(cleanGroupId, cleanGroupName, now, id);
        audit(db, id, 'broadcaster_group', now, {
          beforeGroup: row.broadcasterGroupName ?? row.broadcasterGroupId ?? null,
          afterGroup: cleanGroupName,
          groupId: cleanGroupId,
        });
      }
      updated.push(getManagedLicense(db, id));
    }
    // Keep group name aligned for any existing members of the same groupId.
    db.prepare('UPDATE licenses SET broadcaster_group_name=?, updated_at=? WHERE broadcaster_group_id=?')
      .run(cleanGroupName, now, cleanGroupId);
    return { groupId: cleanGroupId, groupName: cleanGroupName, licenses: updated };
  }).immediate();
}

export function renameLicenseGroup(
  db: Database.Database,
  groupId: string,
  licenseIds: number[],
  groupName: string,
  now: number,
) {
  const cleanGroupId = groupId.trim().slice(0, 80);
  const cleanGroupName = groupName.trim().slice(0, 64);
  if (!cleanGroupId || !cleanGroupName) throw new LicenseError(400, 'invalid_request');
  const uniqueIds = [...new Set(licenseIds.filter(id => Number.isSafeInteger(id) && id > 0))];
  return db.transaction(() => {
    const existingRows = db.prepare('SELECT id FROM licenses WHERE broadcaster_group_id=?').all(cleanGroupId) as Array<{ id: number }>;
    const allIds = [...new Set([...uniqueIds, ...existingRows.map(r => r.id)])];
    if (!allIds.length) throw new LicenseError(404, 'license_not_found');
    for (const id of allIds) {
      const row = storedLicense(db, id);
      db.prepare('UPDATE licenses SET broadcaster_group_id=?, broadcaster_group_name=?, updated_at=?, revision=revision+1 WHERE id=?')
        .run(cleanGroupId, cleanGroupName, now, id);
      audit(db, id, 'broadcaster_group', now, {
        before: row.broadcasterGroupName ?? null,
        after: cleanGroupName,
        groupId: cleanGroupId,
      });
    }
    return { groupId: cleanGroupId, groupName: cleanGroupName, count: allIds.length };
  }).immediate();
}

export function splitLicenseFromGroup(db: Database.Database, id: number, now: number) {
  return db.transaction(() => {
    const row = storedLicense(db, id);
    const soloGroupId = `solo-${id}`;
    db.prepare('UPDATE licenses SET broadcaster_group_id=?, broadcaster_group_name=NULL, updated_at=?, revision=revision+1 WHERE id=?')
      .run(soloGroupId, now, id);
    audit(db, id, 'broadcaster_group', now, {
      action: 'split',
      beforeGroup: row.broadcasterGroupName ?? row.broadcasterGroupId ?? null,
      afterGroup: soloGroupId,
    });
    return { license: getManagedLicense(db, id) };
  }).immediate();
}

export function setGroupLibraryPermission(
  db: Database.Database,
  licenseIds: number[],
  libraryAdmin: boolean,
  librarySubmitReview: boolean,
  now: number,
) {
  const uniqueIds = [...new Set(licenseIds.filter(id => Number.isSafeInteger(id) && id > 0))];
  if (!uniqueIds.length) throw new LicenseError(400, 'invalid_request');
  const nextAdmin = libraryAdmin;
  const nextReview = nextAdmin ? false : librarySubmitReview;
  const modeOf = (admin: boolean, review: boolean) => admin ? '管理员直写(免审核)' : review ? '允许推送(需审核)' : '仅同步(禁止推送)';
  return db.transaction(() => {
    const updated: ReturnType<typeof getManagedLicense>[] = [];
    for (const id of uniqueIds) {
      const row = storedLicense(db, id);
      if (row.libraryAdmin !== nextAdmin || row.librarySubmitReview !== nextReview) {
        db.prepare('UPDATE licenses SET library_admin=?, library_submit_review=?, updated_at=?, revision=revision+1 WHERE id=?')
          .run(nextAdmin ? 1 : 0, nextReview ? 1 : 0, now, id);
        audit(db, id, 'library_admin', now, {
          before: modeOf(row.libraryAdmin, row.librarySubmitReview),
          after: modeOf(nextAdmin, nextReview),
        });
      }
      updated.push(getManagedLicense(db, id));
    }
    return { licenses: updated };
  }).immediate();
}

function hasEquivalentLegacyLicense(db: Database.Database, key: string): boolean {
  const rows = db.prepare('SELECT key_hash FROM licenses').all() as { key_hash: string }[];
  if (!rows.length) return false;
  const hashes = new Set(rows.map(row => row.key_hash));
  const [, duration, nonce, rawSignature] = normalizeLicenseKey(key).split('-');
  const signature = BigInt('0x' + rawSignature).toString(16).toUpperCase();
  // Earlier admin APIs accepted leading zeroes and kept only the input hash.
  // Check equivalent spellings within their 256-character limit before enrollment.
  // Existing exact-key authentication never takes this compatibility-only path.
  const paddingLimit = 256 - `CDK-${duration}-${nonce}-${signature}`.length;
  for (let durationPadding = 0; durationPadding <= paddingLimit; durationPadding++) {
    const prefix = `CDK-${'0'.repeat(durationPadding)}${duration}-${nonce}-`;
    for (let padding = 0; padding <= paddingLimit - durationPadding; padding++) {
      if (hashes.has(hashLicenseKey(prefix + '0'.repeat(padding) + signature))) return true;
    }
  }
  return false;
}

export function activateStoredLicense(db: Database.Database, key: string, deviceId: string, now: number, sessionTtl: number,
  allowLegacyPermanentKeys = false) {
  return db.transaction(() => {
    const keyHash = hashLicenseKey(key);
    let match = db.prepare('SELECT id FROM licenses WHERE key_hash=?').get(keyHash) as { id: number } | undefined;
    if (!match) {
      if (!allowLegacyPermanentKeys || !isLegacyPermanentLicenseKey(key)) throw new LicenseError(401, 'invalid_license');
      if (hasEquivalentLegacyLicense(db, key)) throw new LicenseError(409, 'license_already_exists');
      const ciphertext = encryptLicenseKey(db, key);
      const inserted = db.prepare(`INSERT INTO licenses(key_hash,label,expires_at,created_at,updated_at,key_ciphertext)
        VALUES(?,?,NULL,?,?,?)`).run(keyHash, '旧永久卡自动登记', now, now, ciphertext);
      match = { id: Number(inserted.lastInsertRowid) };
      audit(db, match.id, 'enroll_legacy', now, { activationMode: 'fixed', expiresAt: null });
    }
    const row = storedLicense(db, match.id);
    const usable = isLicenseUsable(row, now);
    if (!usable.ok) throw new LicenseError(403, 'license_' + usable.code);
    if (row.boundDeviceId && row.boundDeviceId !== deviceId) throw new LicenseError(409, 'license_bound_to_other_device');
    const first = row.activatedAt === null;
    const expiresAt = first && row.activationMode === 'first_use'
      ? row.durationSeconds === null ? null : boundedTime(now + row.durationSeconds) : row.expiresAt;
    let ciphertext = row.keyCiphertext;
    if (!ciphertext) {
      try { ciphertext = encryptLicenseKey(db, normalizeLicenseKey(key)); }
      catch (error) { if (!(error instanceof LicenseVaultError)) throw error; }
    }
    const changed = first || row.boundDeviceId !== deviceId || ciphertext !== row.keyCiphertext;
    db.prepare(`UPDATE licenses SET expires_at=?,activated_at=COALESCE(activated_at,?),bound_device_id=?,key_ciphertext=?,updated_at=?,revision=revision+? WHERE id=?`)
      .run(expiresAt, now, deviceId, ciphertext, now, changed ? 1 : 0, row.id);
    const token = createSessionToken();
    db.prepare('DELETE FROM auth_sessions WHERE device_id=?').run(deviceId);
    db.prepare('INSERT INTO auth_sessions(token_hash,license_id,device_id,created_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?)')
      .run(hashSessionToken(token), row.id, deviceId, now, now, Math.min(now + sessionTtl, expiresAt ?? Number.MAX_SAFE_INTEGER));
    if (first || row.boundDeviceId !== deviceId) audit(db, row.id, 'activate', now, { deviceId, expiresAt, firstActivation: first });
    return { token, license: { ...row, expiresAt, boundDeviceId: deviceId } };
  }).immediate();
}
