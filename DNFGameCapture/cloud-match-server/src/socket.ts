import { createHash, randomBytes } from 'node:crypto';
import type { Server as SocketIoServer, Socket } from 'socket.io';
import { z } from 'zod';

import type { BroadcasterAttributionService } from './broadcaster-attribution.js';
import { getActiveClientBan } from './client-ban.js';
import { compareRoomSnapshots, type RoomComparison } from './comparison.js';
import { ALL_BROADCASTERS_ROOM_ID, openDatabase } from './db.js';
import { authenticateDevice, touchLastSeen } from './identity.js';
import { getActiveLicenseIdForDevice, setLicenseCardName } from './license-store.js';
import { loadSession } from './v2-api.js';
import type { CloudMatchRateLimitService } from './rate-limits.js';
import type {
  BoundedRoomMembers,
  MembershipDto,
  RoomDto,
  RoomMemberDto,
} from './rooms.js';
import {
  deviceIdSchema,
  roomJoinSchema,
  roomRenameSchema,
  socketAuthSchema,
} from './schemas.js';
import {
  getRoomSnapshots,
  getSnapshot,
  saveSnapshot,
  type RoomSnapshotRow,
  type SaveSnapshotInput,
  type SaveSnapshotResult,
  type StoredSnapshot,
} from './snapshots.js';
import {
  isReverseRealtimeSyncBlocked,
  listAllRealtimeSync,
  listAllSyncHistory,
  listRealtimeSyncForDevice,
  listSyncHistory,
  recordSuccessfulSync,
  startRealtimeSync,
  heartbeatRealtimeSync,
  stopRealtimeSync,
  stopRealtimeSyncForTarget,
  transferRealtimeSyncTarget,
  pruneStaleRealtimeSync,
} from './sync-relations.js';
import {
  CLIENT_VERSION_PATTERN,
  isUnifiedBroadcasterNameTaken,
  joinUnifiedPool,
  listUnifiedBroadcasters,
  pruneExpiredBroadcasters,
  recordDeviceClientVersion,
  renameUnifiedBroadcaster,
  type ActiveClientInfo,
  type LanPeerInfo,
} from './unified.js';

type DatabaseConnection = ReturnType<typeof openDatabase>;
type MaybePromise<T> = T | Promise<T>;
type Acknowledge = (response: unknown) => void;

const MAX_SNAPSHOT_BYTES = 65_536;
const MAX_COMPARISON_PAGE_SIZE = 8;
const MAX_COMPARISON_MEMBERS = 128;
const MAX_COMPARISON_ACK_BYTES = 96 * 1_024;
const MAX_PROTOCOL_ACK_BYTES = 128 * 1_024;
const MAX_DEVICE_PENDING_OPERATIONS = 64;
const MAX_SHARED_COMPARISONS = 8;
const SHARED_COMPARISON_TTL_SECONDS = 5;
const COMPARISON_SESSION_TTL_SECONDS = 30;
const PRESENCE_DEBOUNCE_MS = 300;
const TEMPORARY_DEVICE_PREFIX = 'dnf-tmp-';
const TEMPORARY_DEVICE_DISCONNECT_GRACE_MS = 2_000;
const requestIdSchema = z.string().min(1).max(128);
const FIXED_ROOM_IDS = ['59', 'li-yong', 'wen-rou'] as const;
const UNIFIED_POOL_NAMESPACE = 'broadcasters:all';
const MAX_CLIENT_INFO_EVENTS_PER_CONNECTION = 5;
const MAX_LAN_PEER_EVENTS_PER_WINDOW = 60;
const LAN_PEER_WINDOW_MS = 60_000;
const RECENT_LAN_PEER_TTL_MS = 120_000;
const clientInfoSchema = z.object({
  clientVersion: z.string().trim().regex(CLIENT_VERSION_PATTERN),
}).passthrough();
const lanPeerSchema = z.object({
  connected: z.boolean(),
  role: z.enum(['server', 'client', 'standalone']).optional(),
  peerName: z.string().trim().max(128).optional(),
  peerDeviceId: z.union([deviceIdSchema, z.literal('')]).optional(),
  peerVersion: z.union([z.string().trim().regex(CLIENT_VERSION_PATTERN), z.literal('')]).optional(),
}).passthrough();
const unifiedNameSchema = z.object({
  broadcasterName: z.string().min(1).max(512),
  requestId: requestIdSchema.optional(),
}).strict();
const unifiedTargetSchema = z.object({
  targetDeviceId: deviceIdSchema,
  snapshotRevision: z.number().int().safe().min(1),
  requestId: requestIdSchema.optional(),
}).strict();
const broadcasterSnapshotSchema = z.object({
  targetDeviceId: deviceIdSchema,
  requestId: requestIdSchema.optional(),
}).strict();
const realtimeStartSchema = z.object({
  targetDeviceId: deviceIdSchema,
  targetName: z.string().min(1).max(512),
  requestId: requestIdSchema.optional(),
}).strict();
const realtimeHeartbeatSchema = z.object({ requestId: requestIdSchema.optional() }).strict();
const syncRecordSchema = z.object({
  targetDeviceId: deviceIdSchema,
  targetName: z.string().min(1).max(512),
  syncType: z.enum(['once', 'realtime']).default('once'),
  snapshotRevision: z.number().int().safe().min(1),
  merged: z.boolean().default(true),
  requestId: requestIdSchema.optional(),
}).strict();
const emptyPayloadSchema = z.object({ requestId: requestIdSchema.optional() }).strict();
const socketRoomJoinSchema = roomJoinSchema.extend({
  requestId: requestIdSchema.optional(),
});
const socketRoomRenameSchema = roomRenameSchema.extend({
  requestId: requestIdSchema.optional(),
});
const comparisonRequestSchema = z
  .object({
    cursor: deviceIdSchema.optional(),
    comparisonToken: z.string().min(32).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
    limit: z.number().int().min(1).max(64).optional(),
  })
  .strict()
  .superRefine((request, context) => {
    if ((request.cursor === undefined) !== (request.comparisonToken === undefined)) {
      context.addIssue({ code: z.ZodIssueCode.custom });
    }
  });
const snapshotUploadSchema = z
  .object({
    requestId: requestIdSchema.optional(),
    snapshot: z.unknown(),
  })
  .strict();
const snapshotGetSchema = z
  .object({
    targetDeviceId: deviceIdSchema,
    clientRevision: z.number().int().safe().min(1),
  })
  .strict();

export interface RoomService {
  listRooms(db: DatabaseConnection): MaybePromise<RoomDto[]>;
  getMembership(
    db: DatabaseConnection,
    deviceId: string,
  ): MaybePromise<MembershipDto | null>;
  listRoomMembers(
    db: DatabaseConnection,
    roomId: string,
  ): MaybePromise<RoomMemberDto[]>;
  listRoomMembersBounded(
    db: DatabaseConnection,
    roomId: string,
    requiredDeviceId: string,
    limit: number,
  ): MaybePromise<BoundedRoomMembers>;
  getRoomRevision(
    db: DatabaseConnection,
    roomId: string,
  ): MaybePromise<number>;
  incrementRoomRevision(db: DatabaseConnection, roomId: string): number;
  getRoomPresenceRevision(
    db: DatabaseConnection,
    roomId: string,
  ): MaybePromise<number>;
  incrementRoomPresenceRevision(db: DatabaseConnection, roomId: string): number;
  joinRoom(
    db: DatabaseConnection,
    deviceId: string,
    roomId: string,
    broadcasterName: string,
    nowSec: number,
  ): MaybePromise<MembershipDto | null>;
  renameBroadcaster(
    db: DatabaseConnection,
    deviceId: string,
    broadcasterName: string,
    nowSec: number,
  ): MaybePromise<MembershipDto | null>;
  leaveRoom(db: DatabaseConnection, deviceId: string): MaybePromise<void>;
}

export interface SnapshotService {
  saveSnapshot(
    db: DatabaseConnection,
    input: SaveSnapshotInput,
  ): SaveSnapshotResult;
  getSnapshot(
    db: DatabaseConnection,
    deviceId: string,
  ): MaybePromise<StoredSnapshot | null>;
  getRoomSnapshots(
    db: DatabaseConnection,
    roomId: string,
    deviceIds?: readonly string[],
  ): MaybePromise<RoomSnapshotRow[]>;
}

export interface ComparisonService {
  compareRoomSnapshots(
    rows: RoomSnapshotRow[],
    nowSec: number,
  ): MaybePromise<RoomComparison>;
}

export interface SocketRoomAdapter {
  join(socket: Socket, room: string): Promise<void>;
  leave(socket: Socket, room: string): Promise<void>;
}

export interface RegisterCloudMatchSocketHandlersContext {
  io: SocketIoServer;
  db: DatabaseConnection;
  now(): number;
  roomService: RoomService;
  snapshotService?: SnapshotService;
  comparisonService?: ComparisonService;
  rateLimitService: CloudMatchRateLimitService;
  resolveClientIp(remoteAddress: string): string;
  socketRoomAdapter: SocketRoomAdapter;
  attribution?: BroadcasterAttributionService;
}

export interface CloudMatchSocketHandlerRegistration {
  getActiveDeviceIds(): ReadonlySet<string>;
  getActiveClientInfo(): ReadonlyMap<string, ActiveClientInfo>;
  disconnectDevice(deviceId: string, error?: { code: string; bannedUntil?: number | null }): boolean;
  stopRealtimeViewer(viewerDeviceId: string): boolean;
  notifyDirectoryChanged(reason: string): void;
  close(): void;
}

interface AuthenticatedSocketData {
  deviceId: string;
  licenseSession?: { deviceId: string; token: string };
  licenseDeviceId?: string;
  clientVersion?: string;
  clientIp?: string;
  lanPeer?: LanPeerInfo | null;
}

function isTemporaryCloudDeviceId(deviceId: string): boolean {
  return deviceId.startsWith(TEMPORARY_DEVICE_PREFIX);
}

function deleteTemporaryCloudDevice(
  db: DatabaseConnection,
  deviceId: string,
): { deleted: boolean; removedRelations: number } {
  if (!isTemporaryCloudDeviceId(deviceId)) {
    return { deleted: false, removedRelations: 0 };
  }
  return db.transaction(() => {
    db.prepare(
      `DELETE FROM sync_history
       WHERE source_device_id = ? OR target_device_id = ?`,
    ).run(deviceId, deviceId);
    const removedRelations = db.prepare(
      `DELETE FROM realtime_sync
       WHERE viewer_device_id = ? OR target_device_id = ?`,
    ).run(deviceId, deviceId).changes;
    db.prepare('DELETE FROM snapshot_audit WHERE device_id = ?').run(deviceId);
    const deleted = db.prepare('DELETE FROM devices WHERE id = ?')
      .run(deviceId).changes === 1;
    return { deleted, removedRelations };
  })();
}

interface MaterializedComparison {
  roomId: string;
  roomRevision: number;
  comparisonRevision: number;
  generatedAt: number;
  consensusDeviceId: string | null;
  members: Array<Record<string, unknown>>;
  groups: Array<{ id: string; memberDeviceIds: string[] }>;
  totalMembers: number;
  boundedMembers: number;
  truncated: boolean;
}

interface ComparisonSession extends MaterializedComparison {
  token: string;
  expiresAt: number;
  expectedCursor: string | null;
}

interface SharedComparison {
  expiresAt: number;
  pending: Promise<MaterializedComparison>;
}

interface PendingPresenceState {
  deviceId: string;
  roomId: string;
  desiredOnline: boolean;
  lastEmittedOnline: boolean | null;
  timer: ReturnType<typeof setTimeout> | null;
}

type MaterializeComparisonResult =
  | { ok: true; comparison: MaterializedComparison }
  | { ok: false; code: 'comparison_changed' | 'rate_limited' };

function createSocketError(
  code: string,
  details: Record<string, unknown> = {},
): Error & { data: { code: string } & Record<string, unknown> } {
  const message =
    code === 'unsupported_protocol' ? 'Unsupported protocol' : 'Authentication failed';
  const error = new Error(message) as Error & {
    data: { code: string } & Record<string, unknown>;
  };
  error.data = { code, ...details };
  return error;
}

function invalidBroadcasterName(error: {
  issues: Array<{ path: Array<string | number> }>;
}): boolean {
  return error.issues.some((issue) => issue.path[0] === 'broadcasterName');
}

function roomNamespace(roomId: string): string {
  return `room:${roomId}`;
}

async function setAdapterMembership(
  adapter: SocketRoomAdapter,
  socket: Socket,
  previousRoomId: string | null,
  nextRoomId: string | null,
): Promise<void> {
  if (previousRoomId === nextRoomId) {
    if (nextRoomId) {
      await adapter.join(socket, roomNamespace(nextRoomId));
    }
    return;
  }
  if (previousRoomId) {
    await adapter.leave(socket, roomNamespace(previousRoomId));
  }
  if (nextRoomId) {
    await adapter.join(socket, roomNamespace(nextRoomId));
  }
}

async function restoreAdapterMembership(
  adapter: SocketRoomAdapter,
  socket: Socket,
  expectedRoomId: string | null,
  attemptedRoomId: string | null,
): Promise<void> {
  if (attemptedRoomId && attemptedRoomId !== expectedRoomId) {
    const attemptedNamespace = roomNamespace(attemptedRoomId);
    if (socket.rooms.has(attemptedNamespace)) {
      await adapter.leave(socket, attemptedNamespace);
    }
  }
  if (expectedRoomId) {
    const expectedNamespace = roomNamespace(expectedRoomId);
    if (!socket.rooms.has(expectedNamespace)) {
      await adapter.join(socket, expectedNamespace);
    }
  }
}

function safeAcknowledge(acknowledge: Acknowledge, response: unknown): void {
  try {
    acknowledge(response);
  } catch {
    // The client may disconnect between completing an operation and its ACK.
  }
}

function serializedByteLength(value: unknown): number | null {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === 'string'
      ? Buffer.byteLength(serialized, 'utf8')
      : null;
  } catch {
    return null;
  }
}

function safeRequestId(payload: unknown): string | undefined {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return undefined;
  }
  const requestId = (payload as { requestId?: unknown }).requestId;
  return typeof requestId === 'string' && requestId.length >= 1 && requestId.length <= 128
    ? requestId
    : undefined;
}

function safeSnapshotClientRevision(payload: unknown): number | undefined {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return undefined;
  }
  const snapshot = (payload as { snapshot?: unknown }).snapshot;
  if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return undefined;
  }
  const revision = (snapshot as { clientRevision?: unknown }).clientRevision;
  return typeof revision === 'number' && Number.isSafeInteger(revision)
    ? revision
    : undefined;
}

function boundedResponse(
  response: unknown,
  maximumBytes: number,
): unknown {
  const bytes = serializedByteLength(response);
  if (bytes === null || bytes > maximumBytes) {
    return { ok: false, code: 'response_too_large' };
  }
  return response;
}

export function registerCloudMatchSocketHandlers(
  context: RegisterCloudMatchSocketHandlersContext,
): CloudMatchSocketHandlerRegistration {
  const {
    io,
    db,
    now,
    roomService,
    rateLimitService,
    resolveClientIp,
    socketRoomAdapter,
    attribution,
    snapshotService = { saveSnapshot, getSnapshot, getRoomSnapshots },
    comparisonService = { compareRoomSnapshots },
  } = context;
  const activeSockets = new Map<string, Socket>();
  const recentLanPeers = new Map<
    string,
    { peerDeviceId: string | null; peerName: string; updatedAtMs: number }
  >();
  const deviceQueues = new Map<string, Promise<void>>();
  const temporaryCleanupTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  const comparisonCache = new Map<string, SharedComparison>();
  const pendingPresence = new Map<string, PendingPresenceState>();
  const lastAnnouncedDataRevision = new Map<string, number>(
    FIXED_ROOM_IDS.map((roomId) => [roomId, -1]),
  );
  let notificationsClosed = false;

  const buildUnifiedDirectory = (forDeviceId = '') => {
    const activeDeviceIds = new Set(activeSockets.keys());
    const broadcasters = listUnifiedBroadcasters(db, activeDeviceIds, now());
    const byId = new Map(broadcasters.map((item) => [item.deviceId, item]));
    for (const item of broadcasters) {
      const sock = activeSockets.get(item.deviceId);
      const raw = sock ? (sock.data as AuthenticatedSocketData).lanPeer : null;
      if (raw && raw.connected && raw.peerName) {
        const linked = raw.peerDeviceId && raw.peerDeviceId !== item.deviceId
          ? byId.get(raw.peerDeviceId)
          : undefined;
        item.lanPeer = {
          connected: true,
          role: raw.role,
          peerName: (linked?.broadcasterName || raw.peerName).trim(),
          peerDeviceId: raw.peerDeviceId && raw.peerDeviceId !== item.deviceId
            ? raw.peerDeviceId
            : null,
          peerVersion: linked?.clientVersion || raw.peerVersion || null,
        };
      } else {
        item.lanPeer = null;
      }
    }
    const relations = listAllRealtimeSync(db, now());
    return {
      broadcasters,
      relations,
      history: listAllSyncHistory(db, now()),
      self: broadcasters.find((item) => item.deviceId === forDeviceId) ?? null,
    };
  };

  const emitUnifiedChanged = (reason: string): void => {
    if (notificationsClosed) return;
    try {
      const directory = buildUnifiedDirectory();
      io.emit('broadcasters:changed', {
        ...directory,
        reason,
        generatedAt: now(),
      });
    } catch {
      // A disconnected client must never interrupt the mutation that caused this event.
    }
  };

  const cleanupTimer = setInterval(() => {
    if (notificationsClosed) return;
    try {
      const current = now();
      const removedBroadcasters = pruneExpiredBroadcasters(db, current);
      const removedRelations = pruneStaleRealtimeSync(db, current);
      if (removedRelations > 0) {
        io.emit('sync:relations_changed', {
          relations: listAllRealtimeSync(db, current),
        });
      }
      if (removedBroadcasters > 0) emitUnifiedChanged('retention_cleanup');
      const nowMs = Date.now();
      for (const [key, rec] of recentLanPeers) {
        if (nowMs - rec.updatedAtMs > RECENT_LAN_PEER_TTL_MS) {
          recentLanPeers.delete(key);
        }
      }
    } catch {
      // Cleanup retries on the next interval; the active session remains usable.
    }
  }, 1_000);
  cleanupTimer.unref?.();

  const removeSettledDeviceQueue = (
    deviceId: string,
    tail: Promise<void>,
  ): void => {
    void tail.then(() => {
      if (deviceQueues.get(deviceId) === tail && !activeSockets.has(deviceId)) {
        deviceQueues.delete(deviceId);
      }
    });
  };

  const enqueueDeviceOperation = <T>(
    deviceId: string,
    operation: () => Promise<T>,
  ): Promise<T> => {
    const previous = deviceQueues.get(deviceId) ?? Promise.resolve();
    const result = previous.then(operation, operation);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    deviceQueues.set(deviceId, tail);
    removeSettledDeviceQueue(deviceId, tail);
    return result;
  };

  const cancelTemporaryDeviceCleanup = (deviceId: string): void => {
    const timer = temporaryCleanupTimers.get(deviceId);
    if (timer) clearTimeout(timer);
    temporaryCleanupTimers.delete(deviceId);
  };

  const scheduleTemporaryDeviceCleanup = (deviceId: string): void => {
    if (!isTemporaryCloudDeviceId(deviceId)) return;
    cancelTemporaryDeviceCleanup(deviceId);
    const timer = setTimeout(() => {
      temporaryCleanupTimers.delete(deviceId);
      void enqueueDeviceOperation(deviceId, async () => {
        if (activeSockets.has(deviceId) || notificationsClosed) return;
        const removed = deleteTemporaryCloudDevice(db, deviceId);
        if (removed.removedRelations > 0) {
          io.emit('sync:relations_changed', {
            relations: listAllRealtimeSync(db, now()),
          });
        }
        if (removed.deleted) emitUnifiedChanged('temporary_device_cleanup');
      });
    }, TEMPORARY_DEVICE_DISCONNECT_GRACE_MS);
    timer.unref?.();
    temporaryCleanupTimers.set(deviceId, timer);
  };

  const rememberComparison = (
    key: string,
    acquireColdLease: () => boolean,
    build: () => Promise<MaterializedComparison>,
  ): Promise<MaterializedComparison> | null => {
    const existing = comparisonCache.get(key);
    if (existing && now() <= existing.expiresAt) {
      return existing.pending;
    }
    if (existing) {
      comparisonCache.delete(key);
    }
    if (!acquireColdLease()) {
      return null;
    }
    const pending = build();
    const shared = {
      expiresAt: now() + SHARED_COMPARISON_TTL_SECONDS,
      pending,
    };
    comparisonCache.set(key, shared);
    void pending.catch(() => {
      if (comparisonCache.get(key) === shared) {
        comparisonCache.delete(key);
      }
    });
    while (comparisonCache.size > MAX_SHARED_COMPARISONS) {
      const oldest = comparisonCache.keys().next().value as string | undefined;
      if (oldest === undefined) {
        break;
      }
      comparisonCache.delete(oldest);
    }
    return pending;
  };

  const materializeComparison = async (
    roomId: string,
    requiredDeviceId: string,
  ): Promise<MaterializeComparisonResult> => {
    const coldLease: { release: (() => void) | null } = { release: null };
    const acquireColdLease = (): boolean => {
      if (coldLease.release) {
        return true;
      }
      coldLease.release = rateLimitService.tryAcquireColdComparison(roomId, now());
      return coldLease.release !== null;
    };
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const roomRevision = await roomService.getRoomRevision(db, roomId);
        const generatedAt = now();
        const boundedRoom = await roomService.listRoomMembersBounded(
          db,
          roomId,
          requiredDeviceId,
          MAX_COMPARISON_MEMBERS,
        );
        const roomMembers = boundedRoom.members;
        const boundedMemberIds = new Set(
          roomMembers.map((member) => member.deviceId),
        );
        const snapshots = await snapshotService.getRoomSnapshots(
          db,
          roomId,
          [...boundedMemberIds],
        );
        const dataFingerprint = createHash('sha256')
          .update(JSON.stringify({
            totalMembers: boundedRoom.totalMembers,
            members: roomMembers.map((member) => [
              member.deviceId,
              member.broadcasterName,
            ]),
            snapshots: snapshots.map((row) => [
              row.deviceId,
              row.snapshot.clientRevision,
              row.receivedAt,
            ]),
          }))
          .digest('base64url');
        const cacheKey = `${roomId}:${dataFingerprint}`;
        const cachedComparison = rememberComparison(
          cacheKey,
          acquireColdLease,
          async () => {
            const inputRows = snapshots
              .filter((row) => boundedMemberIds.has(row.deviceId))
              .map((row) => ({
                ...row,
                online: activeSockets.has(row.deviceId),
              }));
            const compared = await comparisonService.compareRoomSnapshots(
              inputRows,
              generatedAt,
            );
            const comparedByDeviceId = new Map(
              compared.members.map((member) => [member.deviceId, member]),
            );
            const members = roomMembers.map((member): Record<string, unknown> => {
              const item = comparedByDeviceId.get(member.deviceId);
              if (!item) {
                return {
                  ...member,
                  online: activeSockets.has(member.deviceId),
                  state: 'no_data' as const,
                };
              }
              return {
                deviceId: item.deviceId,
                broadcasterName: item.broadcasterName,
                deviceSuffix: item.deviceSuffix,
                online: activeSockets.has(item.deviceId),
                state: item.stale ? ('stale' as const) : ('updated' as const),
                clientRevision: item.clientRevision,
                receivedAt: item.receivedAt,
                stale: item.stale,
                excludedFromConsensus: item.excludedFromConsensus,
                sourceRoot: item.sourceRoot,
                swapped: item.swapped,
                identityMatchPercent: item.identityMatchPercent,
                similarity: item.similarity,
              };
            });
            const memberIds = new Set(
              members.map((member) => member.deviceId as string),
            );
            const groups = compared.groups.flatMap((group) => {
              const memberDeviceIds = [...new Set(group.memberDeviceIds)].filter(
                (id) => memberIds.has(id),
              );
              return memberDeviceIds.length > 0
                ? [{ id: group.id, memberDeviceIds }]
                : [];
            });
            return {
              roomId,
              roomRevision,
              comparisonRevision: roomRevision,
              generatedAt,
              consensusDeviceId: compared.consensusDeviceId,
              members,
              groups,
              totalMembers: boundedRoom.totalMembers,
              boundedMembers: members.length,
              truncated: boundedRoom.totalMembers > members.length,
            };
          },
        );
        if (!cachedComparison) {
          return { ok: false, code: 'rate_limited' };
        }
        const sharedComparison = await cachedComparison;
        const revisionAfter = await roomService.getRoomRevision(db, roomId);
        if (revisionAfter === roomRevision) {
          return {
            ok: true,
            comparison: {
              ...sharedComparison,
              roomRevision,
              comparisonRevision: roomRevision,
              members: sharedComparison.members.map((member) => ({
                ...member,
                online: activeSockets.has(member.deviceId as string),
              })),
            },
          };
        }
      }
      return { ok: false, code: 'comparison_changed' };
    } finally {
      coldLease.release?.();
    }
  };

  const announceRoomNotification = (
    roomId: string,
    roomRevision: number,
    emit: () => void,
  ): void => {
    const previousRevision = lastAnnouncedDataRevision.get(roomId);
    if (
      notificationsClosed ||
      previousRevision === undefined ||
      roomRevision <= previousRevision
    ) {
      return;
    }
    lastAnnouncedDataRevision.set(roomId, roomRevision);
    emit();
  };

  const emitRoomChanged = (
    socket: Socket,
    roomId: string,
    roomRevision: number,
  ): void => {
    announceRoomNotification(roomId, roomRevision, () => {
      const namespace = roomNamespace(roomId);
      const payload = {
        roomId,
        roomRevision,
        comparisonRevision: roomRevision,
      };
      io.to(namespace).emit('room:changed', payload);
      if (socket.connected && !socket.rooms.has(namespace)) {
        socket.emit('room:changed', payload);
      }
    });
  };

  const scheduleRoomPresence = (
    roomId: string,
    deviceId: string,
    online: boolean,
  ): void => {
    if (notificationsClosed) return;
    const key = `${roomId}\n${deviceId}`;
    let state = pendingPresence.get(key);
    if (!state) {
      state = {
        deviceId,
        roomId,
        desiredOnline: online,
        lastEmittedOnline: null,
        timer: null,
      };
      pendingPresence.set(key, state);
    }
    state.desiredOnline = online;
    if (state.timer) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state!.timer = null;
      void (async () => {
        if (notificationsClosed || pendingPresence.get(key) !== state) return;
        if (
          state!.lastEmittedOnline === state!.desiredOnline ||
          (state!.lastEmittedOnline === null && !state!.desiredOnline)
        ) {
          if (!state!.desiredOnline) pendingPresence.delete(key);
          return;
        }
        try {
          const presenceRevision = roomService.incrementRoomPresenceRevision(
            db,
            state!.roomId,
          );
          const comparisonRevision = await roomService.getRoomRevision(
            db,
            state!.roomId,
          );
          io.to(roomNamespace(state!.roomId)).emit('room:presence', {
            roomId: state!.roomId,
            roomRevision: comparisonRevision,
            comparisonRevision,
            presenceRevision,
            deviceId: state!.deviceId,
            online: state!.desiredOnline,
          });
          state!.lastEmittedOnline = state!.desiredOnline;
          if (!state!.desiredOnline) pendingPresence.delete(key);
        } catch {
          pendingPresence.delete(key);
        }
      })();
    }, PRESENCE_DEBOUNCE_MS);
  };

  io.use((socket, next) => {
    const auth = socket.handshake.auth as Record<string, unknown>;
    const parsed = socketAuthSchema.safeParse(auth);
    if (!parsed.success) {
      const code =
        typeof auth?.protocolVersion === 'number' && auth.protocolVersion !== 1
          ? 'unsupported_protocol'
          : 'invalid_auth';
      next(createSocketError(code));
      return;
    }

    const ban = getActiveClientBan(db, [
      parsed.data.deviceId,
      parsed.data.licenseDeviceId,
    ], now());
    if (ban) {
      next(createSocketError('account_banned', { bannedUntil: ban.expiresAt }));
      return;
    }

    if (!authenticateDevice(db, parsed.data.deviceId, parsed.data.deviceToken)) {
      next(createSocketError('authentication_failed'));
      return;
    }

    (socket.data as AuthenticatedSocketData).deviceId = parsed.data.deviceId;
    if (parsed.data.licenseDeviceId && parsed.data.licenseSessionToken) {
      try {
        const session = loadSession(db, parsed.data.licenseSessionToken, parsed.data.licenseDeviceId, now());
        if (session) {
          (socket.data as AuthenticatedSocketData).licenseSession = {
            deviceId: session.deviceId, token: parsed.data.licenseSessionToken,
          };
          (socket.data as AuthenticatedSocketData).licenseDeviceId = session.deviceId;
        }
      } catch {
        // Optional attribution must not block a valid legacy broadcaster connection.
      }
    }
    delete socket.handshake.auth.licenseSessionToken;
    next();
  });

  io.on('connection', (socket) => {
    const deviceId = (socket.data as AuthenticatedSocketData).deviceId;
    const socketIpAddress = resolveClientIp(socket.handshake.address || 'unknown');
    (socket.data as AuthenticatedSocketData).clientIp = socketIpAddress;
    let clientInfoEvents = 0;
    // 客户端连接后上报软件版本（无 ack）。旧客户端不会发送；旧服务端会忽略该事件。
    socket.on('client:info', (payload: unknown) => {
      clientInfoEvents += 1;
      if (clientInfoEvents > MAX_CLIENT_INFO_EVENTS_PER_CONNECTION) return;
      const parsed = clientInfoSchema.safeParse(payload);
      if (!parsed.success) return;
      const data = socket.data as AuthenticatedSocketData;
      const clientVersion = parsed.data.clientVersion;
      if (data.clientVersion === clientVersion) return;
      data.clientVersion = clientVersion;
      try {
        if (recordDeviceClientVersion(db, deviceId, clientVersion)) emitUnifiedChanged('client_info');
      } catch {
        // Version reporting is diagnostic and must never affect the connection.
      }
    });
    let lanPeerWindowStart = Date.now();
    let lanPeerWindowCount = 0;
    // 客户端上报局域网双机协同对端信息（无 ack，旧客户端不发，旧服务端自动忽略）。
    socket.on('client:lan_peer', (payload: unknown) => {
      const nowMs = Date.now();
      if (nowMs - lanPeerWindowStart >= LAN_PEER_WINDOW_MS) {
        lanPeerWindowStart = nowMs;
        lanPeerWindowCount = 0;
      }
      lanPeerWindowCount += 1;
      if (lanPeerWindowCount > MAX_LAN_PEER_EVENTS_PER_WINDOW) return;
      const parsed = lanPeerSchema.safeParse(payload);
      if (!parsed.success) return;
      const data = socket.data as AuthenticatedSocketData;
      const peerName = (parsed.data.peerName || '').trim().slice(0, 64);
      const rawPeerId = (parsed.data.peerDeviceId || '').trim();
      const peerDeviceId = rawPeerId && rawPeerId !== deviceId ? rawPeerId : null;
      const peerVersion = (parsed.data.peerVersion || '').trim() || null;
      const nextPeer: LanPeerInfo | null = parsed.data.connected && peerName
        ? {
            connected: true,
            role: parsed.data.role === 'client' ? 'client' : 'server',
            peerName,
            peerDeviceId,
            peerVersion,
          }
        : null;
      const prevPeer = data.lanPeer ?? null;
      const prevKey = JSON.stringify(prevPeer);
      const nextKey = JSON.stringify(nextPeer);
      if (prevKey === nextKey) return;
      data.lanPeer = nextPeer;
      if (nextPeer) {
        recentLanPeers.set(deviceId, {
          peerDeviceId: nextPeer.peerDeviceId ?? null,
          peerName: nextPeer.peerName,
          updatedAtMs: nowMs,
        });
        if (nextPeer.peerDeviceId) {
          const selfEntry = listUnifiedBroadcasters(db, new Set(activeSockets.keys()), now())
            .find((item) => item.deviceId === deviceId);
          recentLanPeers.set(nextPeer.peerDeviceId, {
            peerDeviceId: deviceId,
            peerName: selfEntry?.broadcasterName ?? '',
            updatedAtMs: nowMs,
          });
        }
      } else if (prevPeer?.connected) {
        // 局域网断开常比云端断线早几十毫秒：保留短时记忆，确保对端随后退出时能无缝转移实时跟随者。
        recentLanPeers.set(deviceId, {
          peerDeviceId: prevPeer.peerDeviceId ?? null,
          peerName: prevPeer.peerName,
          updatedAtMs: nowMs,
        });
        if (prevPeer.peerDeviceId) {
          const existingRev = recentLanPeers.get(prevPeer.peerDeviceId);
          recentLanPeers.set(prevPeer.peerDeviceId, {
            peerDeviceId: deviceId,
            peerName: existingRev?.peerName ?? '',
            updatedAtMs: nowMs,
          });
        }
      }
      if (activeSockets.get(deviceId) === socket) {
        emitUnifiedChanged('lan_peer');
      }
    });
    let restoredRoomId: string | null = null;
    let pendingSerializedOperations = 0;
    let comparisonSession: ComparisonSession | null = null;
    const connectAttribution = (broadcasterName: string): void => {
      if (!attribution) return;
      const observedAt = now();
      attribution.connectBroadcaster({ deviceId, broadcasterName, ipAddress: socketIpAddress, observedAt });
      const credentials = (socket.data as AuthenticatedSocketData).licenseSession;
      if (!credentials) return;
      try {
        // Revalidate on join, which may occur after the handshake session has expired or been revoked.
        const session = loadSession(db, credentials.token, credentials.deviceId, observedAt);
        if (session) attribution.linkAuthenticatedBroadcaster({
          broadcasterDeviceId: deviceId, broadcasterName, licenseId: session.license.id,
          licenseDeviceId: session.deviceId, nowSec: observedAt,
        });
      } catch {
        // Attribution cannot prevent room membership.
      }
    };

    const initialization = enqueueDeviceOperation(deviceId, async () => {
      if (!socket.connected) {
        return;
      }

      const membership = await roomService.getMembership(db, deviceId);
      restoredRoomId = membership?.room.id ?? null;
      if (restoredRoomId) {
        await socketRoomAdapter.join(socket, roomNamespace(restoredRoomId));
      }
      touchLastSeen(db, deviceId, now());

      if (!socket.connected) {
        return;
      }
      cancelTemporaryDeviceCleanup(deviceId);
      const previousSocket = activeSockets.get(deviceId);
      activeSockets.set(deviceId, socket);
      if (previousSocket && previousSocket.id !== socket.id) {
        previousSocket.emit('connection:replaced', {
          code: 'replaced_by_new_connection',
        });
        previousSocket.disconnect(true);
      }
      if (membership) {
        connectAttribution(membership.broadcasterName);
      }
      if (restoredRoomId) {
        scheduleRoomPresence(restoredRoomId, deviceId, true);
      }
    });
    void initialization.catch(async () => {
      if (activeSockets.get(deviceId) === socket) {
        activeSockets.delete(deviceId);
        attribution?.disconnectBroadcaster(deviceId);
      }
      if (restoredRoomId && socket.rooms.has(roomNamespace(restoredRoomId))) {
        try {
          await socketRoomAdapter.leave(socket, roomNamespace(restoredRoomId));
        } catch {
          // Disconnecting below removes any adapter state rollback could not clear.
        }
      }
      socket.emit('session:error', { code: 'internal_error' });
      socket.disconnect(true);
    });

    const bindAckEvent = (
      event: string,
      handler: (payload: unknown) => MaybePromise<unknown>,
      serializeForDevice = false,
    ): void => {
      socket.on(event, (...args: unknown[]) => {
        const acknowledge = args.at(-1);
        if (typeof acknowledge !== 'function') {
          return;
        }
        const payload = args.length > 1 ? args[0] : undefined;
        const run = async (): Promise<void> => {
          let response: unknown;
          if (serializeForDevice && activeSockets.get(deviceId) !== socket) {
            response = { ok: false, code: 'internal_error' };
          } else {
            try {
              response = await handler(payload);
            } catch {
              response = { ok: false, code: 'internal_error' };
            }
          }
          safeAcknowledge(acknowledge as Acknowledge, response);
        };

        if (serializeForDevice) {
          if (pendingSerializedOperations >= MAX_DEVICE_PENDING_OPERATIONS) {
            const requestId = safeRequestId(payload);
            const clientRevision = event === 'snapshot:upload'
              ? safeSnapshotClientRevision(payload)
              : undefined;
            safeAcknowledge(acknowledge as Acknowledge, {
              ok: false,
              code: 'rate_limited',
              retryAfterMs: 250,
              ...(requestId ? { requestId } : {}),
              ...(clientRevision !== undefined ? { clientRevision } : {}),
            });
            return;
          }
          pendingSerializedOperations += 1;
          void enqueueDeviceOperation(deviceId, run).finally(() => {
            pendingSerializedOperations -= 1;
          });
        } else {
          void run();
        }
      });
    };

    bindAckEvent('room:list', async () => ({
      ok: true,
      rooms: await roomService.listRooms(db),
    }));

    bindAckEvent(
      'room:join',
      async (payload) => {
        const requestId = safeRequestId(payload);
        const parsed = socketRoomJoinSchema.safeParse(payload);
        if (!parsed.success) {
          return {
            ok: false,
            code: invalidBroadcasterName(parsed.error)
              ? 'invalid_broadcaster_name'
              : 'invalid_request',
            ...(requestId ? { requestId } : {}),
          };
        }

        const mutation = rateLimitService.allowMembershipMutation(
          deviceId,
          socketIpAddress,
          now(),
        );
        if (!mutation.allowed) {
          return {
            ok: false,
            code: 'rate_limited',
            retryAfterMs: mutation.retryAfterMs,
            ...(requestId ? { requestId } : {}),
          };
        }

        const rooms = await roomService.listRooms(db);
        if (!rooms.some((room) => room.id === parsed.data.roomId)) {
          return {
            ok: false,
            code: 'room_not_found',
            ...(requestId ? { requestId } : {}),
          };
        }
        const previousMembership = await roomService.getMembership(db, deviceId);
        const previousRoomId = previousMembership?.room.id ?? null;
        let persisted = false;
        try {
          await setAdapterMembership(
            socketRoomAdapter,
            socket,
            previousRoomId,
            parsed.data.roomId,
          );
          const membership = await roomService.joinRoom(
            db,
            deviceId,
            parsed.data.roomId,
            parsed.data.broadcasterName,
            now(),
          );
          if (!membership || membership.room.id !== parsed.data.roomId) {
            throw new Error('Membership persistence did not match the requested room');
          }
          persisted = true;
          connectAttribution(membership.broadcasterName);

          const roomChanged =
            previousRoomId !== membership.room.id ||
            previousMembership?.broadcasterName !== membership.broadcasterName;
          if (roomChanged) {
            if (previousRoomId && previousRoomId !== membership.room.id) {
              emitRoomChanged(
                socket,
                previousRoomId,
                await roomService.getRoomRevision(db, previousRoomId),
              );
              scheduleRoomPresence(previousRoomId, deviceId, false);
            }
            emitRoomChanged(
              socket,
              membership.room.id,
              await roomService.getRoomRevision(db, membership.room.id),
            );
          }
          scheduleRoomPresence(membership.room.id, deviceId, true);
          return {
            ok: true,
            ...membership,
            ...(requestId ? { requestId } : {}),
          };
        } catch (error) {
          if (!persisted) {
            await restoreAdapterMembership(
              socketRoomAdapter,
              socket,
              previousRoomId,
              parsed.data.roomId,
            );
          }
          throw error;
        }
      },
      true,
    );

    bindAckEvent(
      'room:rename',
      async (payload) => {
        const requestId = safeRequestId(payload);
        const parsed = socketRoomRenameSchema.safeParse(payload);
        if (!parsed.success) {
          return {
            ok: false,
            code: invalidBroadcasterName(parsed.error)
              ? 'invalid_broadcaster_name'
              : 'invalid_request',
            ...(requestId ? { requestId } : {}),
          };
        }
        const mutation = rateLimitService.allowMembershipMutation(
          deviceId,
          socketIpAddress,
          now(),
        );
        if (!mutation.allowed) {
          return {
            ok: false,
            code: 'rate_limited',
            retryAfterMs: mutation.retryAfterMs,
            ...(requestId ? { requestId } : {}),
          };
        }
        const previousMembership = await roomService.getMembership(db, deviceId);
        const membership = await roomService.renameBroadcaster(
          db,
          deviceId,
          parsed.data.broadcasterName,
          now(),
        );
        if (!membership) {
          return {
            ok: false,
            code: 'not_in_room',
            ...(requestId ? { requestId } : {}),
          };
        }
        if (previousMembership?.broadcasterName !== membership.broadcasterName) {
          attribution?.renameBroadcaster(deviceId, membership.broadcasterName, now());
          emitRoomChanged(
            socket,
            membership.room.id,
            await roomService.getRoomRevision(db, membership.room.id),
          );
        }
        return {
          ok: true,
          ...membership,
          ...(requestId ? { requestId } : {}),
        };
      },
      true,
    );

    bindAckEvent(
      'room:leave',
      async (payload) => {
        const requestId = safeRequestId(payload);
        const parsed = emptyPayloadSchema.safeParse(payload ?? {});
        if (!parsed.success) {
          return {
            ok: false,
            code: 'invalid_request',
            ...(requestId ? { requestId } : {}),
          };
        }
        const mutation = rateLimitService.allowMembershipMutation(
          deviceId,
          socketIpAddress,
          now(),
        );
        if (!mutation.allowed) {
          return {
            ok: false,
            code: 'rate_limited',
            retryAfterMs: mutation.retryAfterMs,
            ...(requestId ? { requestId } : {}),
          };
        }
        const previousMembership = await roomService.getMembership(db, deviceId);
        const previousRoomId = previousMembership?.room.id ?? null;
        let persisted = false;
        try {
          await setAdapterMembership(socketRoomAdapter, socket, previousRoomId, null);
          await roomService.leaveRoom(db, deviceId);
          persisted = true;
          attribution?.disconnectBroadcaster(deviceId);
          if (previousRoomId) {
            emitRoomChanged(
              socket,
              previousRoomId,
              await roomService.getRoomRevision(db, previousRoomId),
            );
            scheduleRoomPresence(previousRoomId, deviceId, false);
          }
          return {
            ok: true,
            ...(requestId ? { requestId } : {}),
          };
        } catch (error) {
          if (!persisted) {
            await restoreAdapterMembership(
              socketRoomAdapter,
              socket,
              previousRoomId,
              null,
            );
          }
          throw error;
        }
      },
      true,
    );

    bindAckEvent(
      'room:status',
      async () => ({
        ok: true,
        membership: await roomService.getMembership(db, deviceId),
        online: activeSockets.get(deviceId) === socket,
      }),
      true,
    );

    // New clients use the unified broadcaster pool. The old room handlers above remain
    // available only for protocol compatibility with older desktop builds.
    bindAckEvent(
      'broadcaster:join',
      async (payload) => {
        const parsed = unifiedNameSchema.safeParse(payload);
        const requestId = safeRequestId(payload);
        if (!parsed.success) {
          return { ok: false, code: 'invalid_broadcaster_name', ...(requestId ? { requestId } : {}) };
        }
        const mutation = rateLimitService.allowMembershipMutation(
          deviceId,
          socketIpAddress,
          now(),
        );
        if (!mutation.allowed) {
          return {
            ok: false,
            code: 'rate_limited',
            retryAfterMs: mutation.retryAfterMs,
            ...(requestId ? { requestId } : {}),
          };
        }
        if (isUnifiedBroadcasterNameTaken(
          db,
          parsed.data.broadcasterName,
          new Set(activeSockets.keys()),
          deviceId,
        )) {
          return { ok: false, code: 'broadcaster_name_taken', ...(requestId ? { requestId } : {}) };
        }
        const membership = joinUnifiedPool(
          db,
          deviceId,
          parsed.data.broadcasterName,
          now(),
        );
        if (!membership) {
          return { ok: false, code: 'invalid_broadcaster_name', ...(requestId ? { requestId } : {}) };
        }
        await socketRoomAdapter.join(socket, UNIFIED_POOL_NAMESPACE);
        connectAttribution(membership.broadcasterName);
        emitUnifiedChanged('joined');
        return {
          ok: true,
          pool: 'unified',
          broadcasterName: membership.broadcasterName,
          ...(requestId ? { requestId } : {}),
        };
      },
      true,
    );

    bindAckEvent(
      'broadcaster:rename',
      async (payload) => {
        const parsed = unifiedNameSchema.safeParse(payload);
        const requestId = safeRequestId(payload);
        if (!parsed.success) {
          return { ok: false, code: 'invalid_broadcaster_name', ...(requestId ? { requestId } : {}) };
        }
        const mutation = rateLimitService.allowMembershipMutation(
          deviceId,
          socketIpAddress,
          now(),
        );
        if (!mutation.allowed) {
          return { ok: false, code: 'rate_limited', retryAfterMs: mutation.retryAfterMs, ...(requestId ? { requestId } : {}) };
        }
        if (isUnifiedBroadcasterNameTaken(
          db,
          parsed.data.broadcasterName,
          new Set(activeSockets.keys()),
          deviceId,
        )) {
          return { ok: false, code: 'broadcaster_name_taken', ...(requestId ? { requestId } : {}) };
        }
        const membership = renameUnifiedBroadcaster(db, deviceId, parsed.data.broadcasterName, now());
        if (!membership) return { ok: false, code: 'not_registered', ...(requestId ? { requestId } : {}) };
        attribution?.renameBroadcaster(deviceId, membership.broadcasterName, now());
        const renameNow = now();
        const licenseDeviceId = (socket.data as AuthenticatedSocketData).licenseDeviceId
          ?? (socket.data as AuthenticatedSocketData).licenseSession?.deviceId;
        if (licenseDeviceId) {
          try {
            const licenseId = getActiveLicenseIdForDevice(db, licenseDeviceId, renameNow);
            if (licenseId !== null) setLicenseCardName(db, licenseId, membership.broadcasterName, renameNow);
          } catch {
            // Card naming is best-effort; a successful cloud rename must not fail because of it.
          }
        }
        emitUnifiedChanged('renamed');
        return { ok: true, ...membership, ...(requestId ? { requestId } : {}) };
      },
      true,
    );

    bindAckEvent(
      'broadcasters:list',
      async () => {
        const directory = buildUnifiedDirectory(deviceId);
        return { ok: true, ...directory, generatedAt: now() };
      },
      true,
    );

    bindAckEvent(
      'broadcaster:snapshot',
      async (payload) => {
        const parsed = broadcasterSnapshotSchema.safeParse(payload);
        const requestId = safeRequestId(payload);
        if (!parsed.success) return { ok: false, code: 'invalid_request', ...(requestId ? { requestId } : {}) };
        const target = listUnifiedBroadcasters(db, new Set(activeSockets.keys()), now())
          .find((item) => item.deviceId === parsed.data.targetDeviceId);
        if (!target) return { ok: false, code: 'target_not_found', ...(requestId ? { requestId } : {}) };
        const stored = await snapshotService.getSnapshot(db, target.deviceId);
        if (!stored || stored.roomId !== ALL_BROADCASTERS_ROOM_ID) {
          return { ok: false, code: 'target_has_no_snapshot', ...(requestId ? { requestId } : {}) };
        }
        return boundedResponse({
          ok: true,
          targetDeviceId: target.deviceId,
          broadcasterName: target.broadcasterName,
          online: target.online,
          receivedAt: stored.receivedAt,
          snapshotRevision: stored.snapshot.clientRevision,
          snapshot: stored.snapshot,
          ...(requestId ? { requestId } : {}),
        }, MAX_PROTOCOL_ACK_BYTES);
      },
      true,
    );

    bindAckEvent(
      'sync:history',
      async () => ({ ok: true, ...listSyncHistory(db, deviceId, now()) }),
      true,
    );

    bindAckEvent(
      'sync:relations',
      async () => {
        const relations = listRealtimeSyncForDevice(db, deviceId, now());
        return {
          ok: true,
          ...relations,
          relations: [...relations.incoming, ...relations.outgoing],
        };
      },
      true,
    );

    bindAckEvent(
      'sync:record',
      async (payload) => {
        const parsed = syncRecordSchema.safeParse(payload);
        const requestId = safeRequestId(payload);
        if (!parsed.success) return { ok: false, code: 'invalid_request', ...(requestId ? { requestId } : {}) };
        const entries = listUnifiedBroadcasters(db, new Set(activeSockets.keys()), now());
        // The requesting client is the target that receives the selected broadcaster's
        // data. Keep history semantics consistent with the UI: source = data owner,
        // target = local broadcaster.
        const source = entries.find((item) => item.deviceId === parsed.data.targetDeviceId);
        const target = entries.find((item) => item.deviceId === deviceId);
        if (!source || !target || source.deviceId === target.deviceId) {
          return { ok: false, code: 'target_not_found', ...(requestId ? { requestId } : {}) };
        }
        if (source.snapshotRevision !== parsed.data.snapshotRevision) {
          return { ok: false, code: 'snapshot_revision_changed', ...(requestId ? { requestId } : {}) };
        }
        const record = recordSuccessfulSync(db, {
          sourceDeviceId: source.deviceId,
          sourceName: source.broadcasterName,
          targetDeviceId: target.deviceId,
          targetName: target.broadcasterName,
          syncType: parsed.data.syncType,
          snapshotRevision: parsed.data.snapshotRevision,
          merged: parsed.data.merged,
          createdAt: now(),
        });
        emitUnifiedChanged('sync_recorded');
        return { ok: true, record, ...(requestId ? { requestId } : {}) };
      },
      true,
    );

    bindAckEvent(
      'sync:realtime:start',
      async (payload) => {
        const parsed = realtimeStartSchema.safeParse(payload);
        const requestId = safeRequestId(payload);
        if (!parsed.success) return { ok: false, code: 'invalid_request', ...(requestId ? { requestId } : {}) };
        const entries = listUnifiedBroadcasters(db, new Set(activeSockets.keys()), now());
        const source = entries.find((item) => item.deviceId === deviceId);
        const target = entries.find((item) => item.deviceId === parsed.data.targetDeviceId);
        if (!source || !target) return { ok: false, code: 'target_not_found', ...(requestId ? { requestId } : {}) };
        if (!target.online) return { ok: false, code: 'target_offline', ...(requestId ? { requestId } : {}) };
        if (isReverseRealtimeSyncBlocked(db, deviceId, target.deviceId, now())) {
          return {
            ok: false,
            code: 'reverse_sync_conflict',
            ...(requestId ? { requestId } : {}),
          };
        }
        const relation = startRealtimeSync(db, {
          viewerDeviceId: deviceId,
          viewerName: source.broadcasterName,
          targetDeviceId: target.deviceId,
          targetName: target.broadcasterName,
          startedAt: now(),
        });
        io.emit('sync:relations_changed', { relations: listAllRealtimeSync(db, now()) });
        const stored = await snapshotService.getSnapshot(db, target.deviceId);
        if (stored) {
          socket.emit('sync:realtime_snapshot', {
            sourceDeviceId: target.deviceId,
            sourceName: target.broadcasterName,
            snapshotRevision: stored.snapshot.clientRevision,
            snapshot: stored.snapshot,
          });
          try {
            recordSuccessfulSync(db, {
              sourceDeviceId: target.deviceId,
              sourceName: target.broadcasterName,
              targetDeviceId: source.deviceId,
              targetName: source.broadcasterName,
              syncType: 'realtime',
              snapshotRevision: stored.snapshot.clientRevision,
              merged: true,
              createdAt: now(),
            });
          } catch {
            // 同步记录仅用于后台展示，不能影响已经建立的实时同步。
          }
        }
        return { ok: true, relation, ...(requestId ? { requestId } : {}) };
      },
      true,
    );

    bindAckEvent(
      'sync:realtime:heartbeat',
      async (payload) => {
        const parsed = realtimeHeartbeatSchema.safeParse(payload ?? {});
        const requestId = safeRequestId(payload);
        if (!parsed.success) return { ok: false, code: 'invalid_request', ...(requestId ? { requestId } : {}) };
        const updated = heartbeatRealtimeSync(db, deviceId, now());
        return { ok: updated, ...(updated ? {} : { code: 'not_following' }), ...(requestId ? { requestId } : {}) };
      },
      true,
    );

    bindAckEvent(
      'sync:realtime:stop',
      async (payload) => {
        const requestId = safeRequestId(payload);
        const stopped = stopRealtimeSync(db, deviceId);
        if (stopped) io.emit('sync:relations_changed', { relations: listAllRealtimeSync(db, now()) });
        return { ok: true, stopped, ...(requestId ? { requestId } : {}) };
      },
      true,
    );

    bindAckEvent(
      'snapshot:upload',
      async (payload) => {
        const requestId = safeRequestId(payload);
        const clientRevision = safeSnapshotClientRevision(payload);
        const mutation = rateLimitService.allowSnapshotMutation(
          deviceId,
          socketIpAddress,
          now(),
        );
        if (!mutation.allowed) {
          return {
            ok: false,
            code: 'rate_limited',
            retryAfterMs: mutation.retryAfterMs,
            ...(requestId ? { requestId } : {}),
            ...(clientRevision !== undefined ? { clientRevision } : {}),
          };
        }
        const parsed = snapshotUploadSchema.safeParse(payload);
        if (!parsed.success) {
          return {
            ok: false,
            code: 'invalid_request',
            ...(requestId ? { requestId } : {}),
            ...(clientRevision !== undefined ? { clientRevision } : {}),
          };
        }
        const snapshotBytes = serializedByteLength(parsed.data.snapshot);
        if (snapshotBytes === null) {
          return {
            ok: false,
            code: 'invalid_snapshot',
            ...(requestId ? { requestId } : {}),
            ...(clientRevision !== undefined ? { clientRevision } : {}),
          };
        }
        if (snapshotBytes > MAX_SNAPSHOT_BYTES) {
          return {
            ok: false,
            code: 'snapshot_too_large',
            ...(requestId ? { requestId } : {}),
            ...(clientRevision !== undefined ? { clientRevision } : {}),
          };
        }

        const membership = await roomService.getMembership(db, deviceId);
        if (!membership) {
          return {
            ok: false,
            code: 'no_membership',
            ...(requestId ? { requestId } : {}),
            ...(clientRevision !== undefined ? { clientRevision } : {}),
          };
        }
        const roomId = membership.room.id;
        const accept = db.transaction(() => {
          const saved = snapshotService.saveSnapshot(db, {
            deviceId,
            roomId,
            snapshot: parsed.data.snapshot,
            receivedAt: now(),
          });
          if (!saved.ok) {
            return {
              ...saved,
              ...(requestId ? { requestId } : {}),
              ...(clientRevision !== undefined ? { clientRevision } : {}),
            };
          }
          const comparisonRevision = roomService.incrementRoomRevision(db, roomId);
          return {
            ok: true as const,
            acceptedRevision: saved.acceptedRevision,
            roomRevision: comparisonRevision,
            comparisonRevision,
            ...(requestId ? { requestId } : {}),
            ...(clientRevision !== undefined ? { clientRevision } : {}),
          };
        });
        const result = accept();
        if (result.ok) {
          emitRoomChanged(socket, roomId, result.roomRevision);
          if (roomId === ALL_BROADCASTERS_ROOM_ID) {
            emitUnifiedChanged('snapshot_changed');
            const stored = await snapshotService.getSnapshot(db, deviceId);
            if (stored) {
              for (const relation of listAllRealtimeSync(db, now())) {
                if (relation.targetDeviceId !== deviceId) continue;
                const viewer = activeSockets.get(relation.viewerDeviceId);
                if (viewer?.connected) {
                  viewer.emit('sync:realtime_snapshot', {
                    sourceDeviceId: deviceId,
                    sourceName: relation.targetName,
                    snapshotRevision: stored.snapshot.clientRevision,
                    snapshot: stored.snapshot,
                  });
                }
              }
            }
          }
        }
        return result;
      },
      true,
    );

    bindAckEvent(
      'room:comparison',
      async (payload) => {
        const parsed = comparisonRequestSchema.safeParse(payload);
        if (!parsed.success) {
          return { ok: false, code: 'invalid_request' };
        }
        const membership = await roomService.getMembership(db, deviceId);
        if (!membership) {
          return { ok: false, code: 'not_in_room' };
        }
        const roomId = membership.room.id;
        const requestedToken = parsed.data.comparisonToken;
        const requestedCursor = parsed.data.cursor ?? null;
        if (requestedToken) {
          if (!comparisonSession || comparisonSession.token !== requestedToken) {
            return { ok: false, code: 'invalid_comparison_token' };
          }
          if (comparisonSession.roomId !== roomId) {
            comparisonSession = null;
            return { ok: false, code: 'comparison_changed' };
          }
          if (now() > comparisonSession.expiresAt) {
            comparisonSession = null;
            return { ok: false, code: 'comparison_expired' };
          }
          if (
            (await roomService.getRoomRevision(db, roomId)) !==
            comparisonSession.comparisonRevision
          ) {
            comparisonSession = null;
            return { ok: false, code: 'comparison_changed' };
          }
          if (requestedCursor !== comparisonSession.expectedCursor) {
            return { ok: false, code: 'invalid_comparison_cursor' };
          }
        } else {
          if (!rateLimitService.allowComparison(deviceId, socketIpAddress, now())) {
            return { ok: false, code: 'rate_limited' };
          }
          comparisonSession = null;
          const materialized = await materializeComparison(roomId, deviceId);
          if (!materialized.ok) {
            return materialized;
          }
          comparisonSession = {
            ...materialized.comparison,
            token: randomBytes(32).toString('base64url'),
            expiresAt: now() + COMPARISON_SESSION_TTL_SECONDS,
            expectedCursor: null,
          };
        }

        const session = comparisonSession;
        if (!session) {
          return { ok: false, code: 'invalid_comparison_token' };
        }
        const startIndex = requestedCursor
          ? session.members.findIndex(
              (member) => (member.deviceId as string) > requestedCursor,
            )
          : 0;
        const pageStart = startIndex < 0 ? session.members.length : startIndex;
        const requestedLimit = parsed.data.limit ?? MAX_COMPARISON_PAGE_SIZE;
        const pageSize = Math.min(requestedLimit, MAX_COMPARISON_PAGE_SIZE);
        const pageMembers = session.members.slice(pageStart, pageStart + pageSize);
        const hasMore = pageStart + pageMembers.length < session.members.length;
        const nextCursor = hasMore && pageMembers.length > 0
          ? pageMembers.at(-1)!.deviceId as string
          : null;
        const pageMemberIds = new Set(pageMembers.map((member) => member.deviceId));
        const groups = session.groups
          .map((group) => ({
            id: group.id,
            memberDeviceIds: [...new Set(group.memberDeviceIds)].filter((id) =>
              pageMemberIds.has(id),
            ),
          }))
          .filter((group) => group.memberDeviceIds.length > 0);

        const response = {
          ok: true,
          comparisonToken: session.token,
          cursor: requestedCursor,
          generatedAt: session.generatedAt,
          roomRevision: session.roomRevision,
          comparisonRevision: session.comparisonRevision,
          consensusDeviceId: session.consensusDeviceId,
          members: pageMembers,
          groups,
          totalMembers: session.totalMembers,
          boundedMembers: session.boundedMembers,
          truncated: session.truncated,
          hasMore,
          nextCursor,
        };
        const bounded = boundedResponse(response, MAX_COMPARISON_ACK_BYTES);
        if ((bounded as { ok?: boolean }).ok === true) {
          session.expectedCursor = nextCursor;
        }
        return bounded;
      },
      true,
    );

    bindAckEvent(
      'snapshot:get',
      async (payload) => {
        const parsed = snapshotGetSchema.safeParse(payload);
        if (!parsed.success) {
          return { ok: false, code: 'invalid_request' };
        }
        const callerMembership = await roomService.getMembership(db, deviceId);
        if (!callerMembership) {
          return { ok: false, code: 'not_in_room' };
        }
        const targetMembership = await roomService.getMembership(
          db,
          parsed.data.targetDeviceId,
        );
        if (
          !targetMembership ||
          targetMembership.room.id !== callerMembership.room.id
        ) {
          return { ok: false, code: 'target_not_found' };
        }
        const stored = await snapshotService.getSnapshot(
          db,
          parsed.data.targetDeviceId,
        );
        if (!stored || stored.roomId !== callerMembership.room.id) {
          return { ok: false, code: 'target_has_no_snapshot' };
        }
        if (stored.snapshot.clientRevision !== parsed.data.clientRevision) {
          return { ok: false, code: 'snapshot_revision_changed' };
        }
        return boundedResponse({
          ok: true,
          targetDeviceId: parsed.data.targetDeviceId,
          broadcasterName: targetMembership.broadcasterName,
          deviceSuffix: targetMembership.deviceSuffix,
          receivedAt: stored.receivedAt,
          clientRevision: stored.snapshot.clientRevision,
          snapshot: stored.snapshot,
        }, MAX_PROTOCOL_ACK_BYTES);
      },
      true,
    );

    const findOnlineFailoverLanPeer = (
      departingDeviceId: string,
      departingLanPeer: LanPeerInfo | null,
    ): { deviceId: string; broadcasterName: string } | null => {
      const onlineIds = new Set(activeSockets.keys());
      if (onlineIds.size === 0) return null;
      const entries = listUnifiedBroadcasters(db, onlineIds, now());
      const onlineById = new Map(
        entries.filter((item) => item.online && item.deviceId !== departingDeviceId)
          .map((item) => [item.deviceId, item]),
      );
      if (onlineById.size === 0) return null;

      const tryCandidateId = (candidateId: string | null | undefined) => {
        if (!candidateId || candidateId === departingDeviceId) return null;
        const found = onlineById.get(candidateId);
        return found ? { deviceId: found.deviceId, broadcasterName: found.broadcasterName } : null;
      };

      // 1. 优先使用断开方当前上报的局域网对端 deviceId
      const direct = tryCandidateId(departingLanPeer?.connected ? departingLanPeer.peerDeviceId : null);
      if (direct) return direct;

      // 2. 反向查找：当前在线设备中，谁正在把断开方记作局域网对端
      for (const [otherId, otherSocket] of activeSockets) {
        if (otherId === departingDeviceId || !otherSocket.connected) continue;
        const otherLan = (otherSocket.data as AuthenticatedSocketData).lanPeer;
        if (otherLan?.connected && otherLan.peerDeviceId === departingDeviceId) {
          const rev = tryCandidateId(otherId);
          if (rev) return rev;
        }
      }

      // 3. 竞态兜底：局域网先断了几十毫秒~2分钟内的近期双机配对记忆
      const nowMs = Date.now();
      const recent = recentLanPeers.get(departingDeviceId);
      if (recent && nowMs - recent.updatedAtMs <= RECENT_LAN_PEER_TTL_MS) {
        const fromRecent = tryCandidateId(recent.peerDeviceId);
        if (fromRecent) return fromRecent;
      }
      for (const [otherId, rec] of recentLanPeers) {
        if (otherId === departingDeviceId) continue;
        if (nowMs - rec.updatedAtMs <= RECENT_LAN_PEER_TTL_MS && rec.peerDeviceId === departingDeviceId) {
          const fromRecentRev = tryCandidateId(otherId);
          if (fromRecentRev) return fromRecentRev;
        }
      }

      // 4. 旧版本对端未上报 peerDeviceId 时，按唯一在线主播名兜底
      const candidateName = (
        (departingLanPeer?.connected ? departingLanPeer.peerName : '') ||
        (recent && nowMs - recent.updatedAtMs <= RECENT_LAN_PEER_TTL_MS ? recent.peerName : '')
      ).trim();
      if (candidateName) {
        const nameMatches = [...onlineById.values()].filter(
          (item) => item.broadcasterName.trim() === candidateName,
        );
        if (nameMatches.length === 1) {
          return {
            deviceId: nameMatches[0].deviceId,
            broadcasterName: nameMatches[0].broadcasterName,
          };
        }
      }
      return null;
    };

    socket.on('disconnect', () => {
      const departingLanPeer = (socket.data as AuthenticatedSocketData).lanPeer ?? null;
      if (departingLanPeer?.connected) {
        const nowMs = Date.now();
        recentLanPeers.set(deviceId, {
          peerDeviceId: departingLanPeer.peerDeviceId ?? null,
          peerName: departingLanPeer.peerName,
          updatedAtMs: nowMs,
        });
        if (departingLanPeer.peerDeviceId) {
          const existingRev = recentLanPeers.get(departingLanPeer.peerDeviceId);
          recentLanPeers.set(departingLanPeer.peerDeviceId, {
            peerDeviceId: deviceId,
            peerName: existingRev?.peerName ?? '',
            updatedAtMs: nowMs,
          });
        }
      }
      delete (socket.data as AuthenticatedSocketData).licenseSession;
      comparisonSession = null;
      const wasActive = activeSockets.get(deviceId) === socket;
      if (wasActive) {
        activeSockets.delete(deviceId);
        attribution?.disconnectBroadcaster(deviceId);
      }
      void enqueueDeviceOperation(deviceId, async () => {
        try {
          touchLastSeen(db, deviceId, now());
          if (wasActive) {
            const membership = await roomService.getMembership(db, deviceId);
            if (membership) {
              scheduleRoomPresence(membership.room.id, deviceId, false);
              if (membership.room.id === ALL_BROADCASTERS_ROOM_ID) {
                const removedViewer = stopRealtimeSync(db, deviceId);
                const failoverPeer = findOnlineFailoverLanPeer(deviceId, departingLanPeer);
                let relationsChanged = removedViewer;
                let transferredViewers: ReturnType<typeof transferRealtimeSyncTarget>['transferred'] = [];

                if (failoverPeer) {
                  const handover = transferRealtimeSyncTarget(
                    db,
                    deviceId,
                    failoverPeer.deviceId,
                    failoverPeer.broadcasterName,
                    now(),
                  );
                  transferredViewers = handover.transferred;
                  if (handover.transferred.length > 0 || handover.stopped.length > 0) {
                    relationsChanged = true;
                  }
                } else {
                  const removedTarget = stopRealtimeSyncForTarget(db, deviceId);
                  if (removedTarget > 0) relationsChanged = true;
                }

                if (relationsChanged) {
                  io.emit('sync:relations_changed', {
                    relations: listAllRealtimeSync(db, now()),
                  });
                }

                if (failoverPeer && transferredViewers.length > 0) {
                  const [peerSnapshot, departingSnapshot] = await Promise.all([
                    snapshotService.getSnapshot(db, failoverPeer.deviceId),
                    snapshotService.getSnapshot(db, deviceId),
                  ]);
                  const peerSnapshotIsFresh = Boolean(
                    peerSnapshot &&
                      (!departingSnapshot || peerSnapshot.receivedAt >= departingSnapshot.receivedAt),
                  );
                  for (const rel of transferredViewers) {
                    const viewer = activeSockets.get(rel.viewerDeviceId);
                    if (peerSnapshotIsFresh && peerSnapshot && viewer?.connected) {
                      viewer.emit('sync:realtime_snapshot', {
                        sourceDeviceId: failoverPeer.deviceId,
                        sourceName: failoverPeer.broadcasterName,
                        snapshotRevision: peerSnapshot.snapshot.clientRevision,
                        snapshot: peerSnapshot.snapshot,
                      });
                    }
                    if (peerSnapshot) {
                      try {
                        recordSuccessfulSync(db, {
                          sourceDeviceId: failoverPeer.deviceId,
                          sourceName: failoverPeer.broadcasterName,
                          targetDeviceId: rel.viewerDeviceId,
                          targetName: rel.viewerName,
                          syncType: 'realtime',
                          snapshotRevision: peerSnapshot.snapshot.clientRevision,
                          merged: true,
                          createdAt: now(),
                        });
                      } catch {
                        // 同步记录仅用于后台展示，不能影响已经完成的平滑转移。
                      }
                    }
                  }
                }
                emitUnifiedChanged('disconnected');
              }
            }
            scheduleTemporaryDeviceCleanup(deviceId);
          }
        } catch {
          // Shutdown may close the database while disconnect notifications drain.
        }
      });
    });
  });

  return {
    getActiveDeviceIds(): ReadonlySet<string> {
      return new Set(activeSockets.keys());
    },
    getActiveClientInfo(): ReadonlyMap<string, ActiveClientInfo> {
      const result = new Map<string, ActiveClientInfo>();
      for (const [activeDeviceId, activeSocket] of activeSockets) {
        const data = activeSocket.data as AuthenticatedSocketData;
        result.set(activeDeviceId, {
          clientVersion: data.clientVersion ?? null,
          ipAddress: data.clientIp ?? null,
          licenseDeviceId: data.licenseDeviceId ?? null,
        });
      }
      return result;
    },
    disconnectDevice(
      deviceId: string,
      error?: { code: string; bannedUntil?: number | null },
    ): boolean {
      const activeSocket = activeSockets.get(deviceId);
      if (!activeSocket?.connected) return false;
      if (error) activeSocket.emit('session:error', error);
      activeSocket.disconnect(true);
      return true;
    },
    stopRealtimeViewer(viewerDeviceId: string): boolean {
      const stopped = stopRealtimeSync(db, viewerDeviceId);
      if (stopped) {
        io.emit('sync:relations_changed', {
          relations: listAllRealtimeSync(db, now()),
        });
      }
      return stopped;
    },
    notifyDirectoryChanged(reason: string): void {
      emitUnifiedChanged(reason);
    },
    close(): void {
      notificationsClosed = true;
      clearInterval(cleanupTimer);
      for (const state of pendingPresence.values()) {
        if (state.timer) clearTimeout(state.timer);
      }
      pendingPresence.clear();
      for (const timer of temporaryCleanupTimers.values()) clearTimeout(timer);
      temporaryCleanupTimers.clear();
      lastAnnouncedDataRevision.clear();
      comparisonCache.clear();
    },
  };
}
