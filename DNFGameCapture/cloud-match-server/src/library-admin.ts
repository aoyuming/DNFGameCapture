import express, { type NextFunction, type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { listPlayerLibrary, readAutomaticIdentityEvidence } from './library-store.js';
import {
  adminEntitySchema, buildAdminConflictResolutionState, editAdminSubmission, entityIdSchema, gameIdOwnershipConflicts, LIBRARY_ADMIN_MAX_BYTES, LibraryAdminError,
  listAdminSubmissions, listLibrarySnapshots, mergePublicLibrary, mutatePublicLibrary, parseAdminEntities, parseLibraryImport, projectedLibrary,
  readAdminSubmission, rejectAdminAddition, requireLibraryRevision, resolveAdminConflictGroups, reviewAdminSubmissions,
  revisionSchema, revokeAdminRejection, rollbackLibrarySnapshot,
} from './library-admin-data.js';
import { listActiveRejectionRules } from './library-rejection-rules.js';

const guarded = z.object({ revision: revisionSchema }).strict();
const deleteEntityBody = guarded.extend({
  purgeClients: z.boolean().optional(),
  cooldownDays: z.number().int().min(1).max(3650).nullable().optional(),
});
const writeEntity = guarded.extend({
  entity: adminEntitySchema,
  silenceRemoved: z.boolean().optional(),
  clientDeleteRemoved: z.boolean().optional(),
  cooldownDays: z.number().int().min(1).max(3650).nullable().optional(),
});
const importBody = guarded.extend({ text: z.string().min(1) });
const submissionRef = z.object({ id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), submissionRevision: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const mergeBody = guarded.extend({ targetEntityId: entityIdSchema, entityIds: z.array(entityIdSchema).min(2).max(100), confirm: z.literal(true) })
  .refine(body => new Set(body.entityIds).size === body.entityIds.length && body.entityIds.includes(body.targetEntityId));
const reviewBody = guarded.extend({ action: z.enum(['approve', 'reject']), submissions: z.array(submissionRef).min(1).max(100), skipConflicts: z.boolean().optional() })
  .refine(body => new Set(body.submissions.map(ref => ref.id)).size === body.submissions.length);
const editBody = guarded.extend({ submissionRevision: submissionRef.shape.submissionRevision, entities: z.array(adminEntitySchema).min(1).max(10_000),
  confirmReconciliations: z.boolean().optional() });
const conflictDecision = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  targetEntityId: entityIdSchema,
}).strict();
const resolveConflictsBody = guarded.extend({
  groups: z.array(conflictDecision).min(1).max(100),
  confirm: z.literal(true),
}).strict().refine(body => new Set(body.groups.map(group => group.token)).size === body.groups.length);
const rejectAdditionBody = z.object({
  kind: z.enum(['game_id', 'alias', 'player']),
  entityId: entityIdSchema.nullable().optional(),
  targetName: z.string().trim().min(1).max(128),
  value: z.string().trim().max(128).optional(),
  cooldownDays: z.number().int().min(1).max(3650).nullable().default(30),
  clientDelete: z.boolean().default(false),
}).strict().refine(body => body.kind === 'player' || (typeof body.value === 'string' && body.value.trim().length > 0));
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new LibraryAdminError(400, 'invalid_request');
  return parsed.data;
}
const queryText = (value: unknown) => typeof value === 'string' ? value.slice(0, 128).normalize('NFC').trim().toLocaleLowerCase() : '';
const matches = (entity: { entityId: string; names: string[]; gameIds: string[] }, query: string) =>
  [entity.entityId, ...entity.names, ...entity.gameIds].some(value => value.toLocaleLowerCase().includes(query));
function submissionId(value: unknown): number {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value))) throw new LibraryAdminError(400, 'invalid_request');
  return Number(value);
}
export function createLibraryAdminApi(db: Database.Database, now: () => number) {
  const router = express.Router();
  router.use(express.json({ limit: `${LIBRARY_ADMIN_MAX_BYTES + 32768}b` }));
  router.get('/state', (request, response) => {
    const result = db.transaction(() => {
      const nowSec = now();
      const library = listPlayerLibrary(db);
      const submissions = listAdminSubmissions(db, library.entities, nowSec);
      const conflictResolutionGroups = buildAdminConflictResolutionState(db, library, submissions).groups;
      const rejectionRules = listActiveRejectionRules(db, nowSec);
      const publicGameIdDuplicates = gameIdOwnershipConflicts(library.entities);
      const snapshots = listLibrarySnapshots(db);
      const conflictResolutionStats = {
        uniqueNameTargets: conflictResolutionGroups.filter(group => group.kind === 'unique_name_target').length,
        newNameTargets: conflictResolutionGroups.filter(group => group.kind === 'new_name_target').length,
        publicMerges: conflictResolutionGroups.filter(group => group.kind === 'public_merge').length,
        ambiguous: conflictResolutionGroups.filter(group => group.kind === 'ambiguous').length,
      };
      const q = queryText(request.query.q); const pendingQ = queryText(request.query.pendingQ);
      const filter = request.query.filter;
      const matchesFilter = (item: typeof submissions[number]) => {
        if (filter === 'conflict') return !item.valid || item.conflicts.length > 0;
        if (filter === 'clean') return item.valid && !item.conflicts.length;
        if (filter === 'updates_only') return item.valid && !item.conflicts.length && item.addedEntityCount === 0 && item.updatedEntityCount > 0;
        if (filter === 'has_new_player') return item.valid && item.addedEntityCount > 0;
        return true;
      };
      return { revision: library.revision, entityRedirects: library.entityRedirects, entities: library.entities.filter(entity => matches(entity, q)),
        submissions: submissions.filter(item => (!pendingQ || item.deviceId.toLocaleLowerCase().includes(pendingQ) ||
          item.sourceBroadcasterName?.toLocaleLowerCase().includes(pendingQ) || item.entities.some(entity => matches(entity, pendingQ))) &&
          matchesFilter(item)),
        conflictResolutionGroups,
        conflictResolutionStats,
        rejectionRules,
        publicGameIdDuplicates,
        snapshots,
        stats: { pending: submissions.length, conflicts: submissions.filter(item => !item.valid || item.conflicts.length > 0).length,
          pendingGameIds: submissions.reduce((total, item) => total + item.entities.reduce((sum, entity) => sum + entity.gameIds.length, 0), 0),
          entities: library.entities.length, gameIds: library.entities.reduce((sum, entity) => sum + entity.gameIds.length, 0) } };
    })();
    response.json({ ok: true, ...result });
  });
  router.post('/rejections', (request, response) => {
    const body = parse(rejectAdditionBody, request.body);
    response.status(201).json({
      ok: true,
      ...rejectAdminAddition(db, now(), {
        kind: body.kind,
        entityId: body.entityId ?? null,
        targetName: body.targetName,
        value: body.value ?? '',
        cooldownDays: body.cooldownDays === undefined ? 30 : body.cooldownDays,
        clientDelete: body.clientDelete ?? false,
      }),
    });
  });
  router.delete('/rejections/:id', (request, response) => {
    const id = submissionId(request.params.id);
    response.json({ ok: true, ...revokeAdminRejection(db, id, now()) });
  });
  router.post('/snapshots/:id/rollback', (request, response) => {
    const id = submissionId(request.params.id);
    response.json({ ok: true, ...rollbackLibrarySnapshot(db, id, now()) });
  });
  router.post('/conflicts/resolve', (request, response) => {
    const body = parse(resolveConflictsBody, request.body);
    response.json({ ok: true, ...resolveAdminConflictGroups(db, body.revision, now(), body.groups) });
  });
  router.get('/entities/:entityId', (request, response) => {
    const id = parse(entityIdSchema, request.params.entityId);
    const result = db.transaction(() => {
      const library = listPlayerLibrary(db); const entity = library.entities.find(entity => entity.entityId === id);
      if (!entity) throw new LibraryAdminError(404, 'entity_not_found');
      return { revision: library.revision, entity };
    })();
    response.json({ ok: true, ...result });
  });
  router.post('/entities', (request, response) => {
    const body = parse(writeEntity, request.body);
    response.status(201).json({ ok: true, ...mutatePublicLibrary(db, body.revision, now(), 'create', parseAdminEntities({ entities: [body.entity] })) });
  });
  router.post('/entities/merge', (request, response) => {
    const body = parse(mergeBody, request.body);
    response.json({ ok: true, ...mergePublicLibrary(db, body.revision, now(), body.targetEntityId, body.entityIds) });
  });
  router.put('/entities/:entityId', (request, response) => {
    const id = parse(entityIdSchema, request.params.entityId); const body = parse(writeEntity, request.body);
    if (body.entity.entityId && body.entity.entityId !== id) throw new LibraryAdminError(400, 'entity_id_mismatch');
    response.json({
      ok: true,
      ...mutatePublicLibrary(db, body.revision, now(), 'replace', parseAdminEntities({ entities: [{ ...body.entity, entityId: id }] }), id, {
        silenceRemoved: body.silenceRemoved ?? false,
        clientDeleteRemoved: body.clientDeleteRemoved ?? false,
        cooldownDays: body.cooldownDays,
      }),
    });
  });
  router.delete('/entities/:entityId', (request, response) => {
    const id = parse(entityIdSchema, request.params.entityId); const body = parse(deleteEntityBody, request.body);
    response.json({
      ok: true,
      ...mutatePublicLibrary(db, body.revision, now(), 'delete', [], id, {
        purgeClients: body.purgeClients ?? false,
        cooldownDays: body.cooldownDays,
      }),
    });
  });
  router.post('/import/preview', (request, response) => {
    const body = parse(importBody, request.body); const entities = parseLibraryImport(body.text);
    const result = db.transaction(() => {
      const library = requireLibraryRevision(db, body.revision);
      const projection = projectedLibrary(library.entities, entities, readAutomaticIdentityEvidence(db));
      return { revision: library.revision, entities, conflicts: projection.conflicts, automaticGroups: projection.automaticGroups };
    })();
    response.json({ ok: true, ...result });
  });
  router.post('/import', (request, response) => {
    const body = parse(importBody, request.body);
    response.json({ ok: true, ...mutatePublicLibrary(db, body.revision, now(), 'import', parseLibraryImport(body.text)) });
  });
  router.get('/submissions/:submissionId', (request, response) => {
    response.json({ ok: true, ...db.transaction(() => ({ revision: listPlayerLibrary(db).revision, submission: readAdminSubmission(db, submissionId(request.params.submissionId)) }))() });
  });
  router.put('/submissions/:submissionId', (request, response) => {
    const body = parse(editBody, request.body);
    response.json({ ok: true, ...editAdminSubmission(db, body.revision, submissionId(request.params.submissionId), body.submissionRevision,
      parseAdminEntities({ entities: body.entities }), body.confirmReconciliations) });
  });
  router.post('/review', (request, response) => {
    const body = parse(reviewBody, request.body);
    response.json({ ok: true, ...reviewAdminSubmissions(db, body.revision, now(), body.action, body.submissions, body.skipConflicts) });
  });
  router.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof LibraryAdminError) { response.status(error.status).json({ ok: false, code: error.code, conflicts: error.conflicts }); return; }
    const type = (error as { type?: string })?.type;
    if (type === 'entity.too.large') { response.status(413).json({ ok: false, code: 'library_too_large' }); return; }
    if (type === 'entity.parse.failed') { response.status(400).json({ ok: false, code: 'invalid_json' }); return; }
    response.status(500).json({ ok: false, code: 'internal_error' });
  });
  return router;
}
