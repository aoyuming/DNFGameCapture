import { canonicalizeIdentifiers, type PlayerEntity } from './player-library.js';
import { canonicalEntityRedirects, type EntityRedirect } from './library-store.js';
import { filterEntityByRejectionRules, type RejectionRule } from './library-rejection-rules.js';

const fields = ['names', 'gameIds'] as const;
type Field = typeof fields[number];
type Values = Record<Field, string[]>;
type Keys = Record<Field, Set<string>>;
const key = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase();
const values = (): Values => ({ names: [], gameIds: [] });
const keys = (entity: PlayerEntity): Keys => ({
  names: new Set(entity.names.map(key)), gameIds: new Set(entity.gameIds.map(key)),
});

export interface SubmissionReconciliation {
  submittedEntityId: string;
  entityId: string;
  reason: 'entity_redirect' | 'name_match';
}

/** Resolve durable redirects, unique public name/alias matches, active rejection rules, and skip empty-shell entries without gameIds. */
export function createSubmissionReconciler(
  existing: readonly PlayerEntity[],
  entityRedirects: readonly EntityRedirect[] = [],
  rejectionRules: readonly RejectionRule[] = [],
) {
  const redirects = new Map(canonicalEntityRedirects(existing, entityRedirects).map(item => [item.fromEntityId, item.toEntityId]));
  const byId = new Map(existing.map(entity => [entity.entityId, keys(entity)]));
  const publicOwnersByName = new Map<string, Set<string>>();
  for (const entity of existing) {
    for (const name of entity.names) {
      const normalized = key(name);
      const owners = publicOwnersByName.get(normalized) ?? new Set<string>();
      owners.add(entity.entityId);
      publicOwnersByName.set(normalized, owners);
    }
  }

  return (incoming: readonly PlayerEntity[]) => {
    const reconciliations: SubmissionReconciliation[] = [];
    const entityTargets: string[] = [];
    const merged = new Map<string, PlayerEntity>();
    const mergedKeys = new Map<string, Keys>();
    let ignoredEmptyCount = 0;
    let ignoredRejectedCount = 0;

    for (const source of incoming) {
      let entity: PlayerEntity = { entityId: source.entityId, names: canonicalizeIdentifiers(source.names),
        gameIds: canonicalizeIdentifiers(source.gameIds) };
      const submittedEntityId = entity.entityId;
      const redirected = redirects.get(entity.entityId);
      if (redirected) {
        reconciliations.push({ submittedEntityId, entityId: redirected, reason: 'entity_redirect' });
        entity.entityId = redirected;
      } else if (!byId.has(entity.entityId)) {
        // Small-circle auto-binding: if all matched names/aliases belong to one unique public player,
        // bind directly to that public entityId instead of creating a duplicate-name conflict.
        const matchedPublicIds = new Set<string>();
        for (const name of entity.names) {
          for (const ownerId of publicOwnersByName.get(key(name)) ?? []) {
            matchedPublicIds.add(ownerId);
          }
        }
        if (matchedPublicIds.size === 1) {
          const onlyPublicId = [...matchedPublicIds][0];
          reconciliations.push({ submittedEntityId, entityId: onlyPublicId, reason: 'name_match' });
          entity.entityId = onlyPublicId;
        }
      }

      if (rejectionRules.length > 0) {
        const filtered = filterEntityByRejectionRules(entity, byId, rejectionRules);
        ignoredRejectedCount += filtered.droppedCount;
        if (!filtered.entity) {
          entityTargets.push('');
          continue;
        }
        entity = filtered.entity;
      }

      // Skip 0-gameId empty shells unless they add a brand-new alias to an existing public player.
      if (entity.gameIds.length === 0) {
        const existingPublic = byId.get(entity.entityId);
        const addsNewAliasToPublic = existingPublic !== undefined &&
          entity.names.some(name => !existingPublic.names.has(key(name)));
        if (!addsNewAliasToPublic) {
          entityTargets.push('');
          ignoredEmptyCount++;
          continue;
        }
      }

      const evidence = keys(entity);
      entityTargets.push(entity.entityId);
      const previous = merged.get(entity.entityId);
      if (!previous) {
        merged.set(entity.entityId, entity);
        mergedKeys.set(entity.entityId, evidence);
      } else {
        const seen = mergedKeys.get(entity.entityId)!;
        for (const field of fields) for (const value of entity[field]) {
          const normalized = key(value);
          if (!seen[field].has(normalized)) {
            seen[field].add(normalized);
            previous[field].push(value);
          }
        }
      }
    }
    const entities = [...merged.values()];
    const additions = { names: 0, gameIds: 0 };
    let unchangedCount = 0; let addedEntityCount = 0; let updatedEntityCount = 0;
    const entityChanges = entities.map(entity => {
      const previous = byId.get(entity.entityId);
      const added = values();
      for (const field of fields) {
        added[field] = entity[field].filter(value => !previous?.[field].has(key(value)));
        additions[field] += added[field].length;
      }
      const status = !previous ? 'added' : fields.some(field => added[field].length > 0) ? 'updated' : 'unchanged';
      if (status === 'added') addedEntityCount++;
      else if (status === 'updated') updatedEntityCount++;
      else unchangedCount++;
      return { entityId: entity.entityId, status, additions: added };
    });
    return { entities, entityTargets, entityChanges, reconciliations, rawEntityCount: incoming.length,
      ignoredEmptyCount, ignoredRejectedCount,
      matchedEntityCount: reconciliations.length, unchangedCount, addedEntityCount, updatedEntityCount, additions };
  };
}

export function reconcileLibrarySubmission(
  existing: readonly PlayerEntity[],
  incoming: readonly PlayerEntity[],
  entityRedirects: readonly EntityRedirect[] = [],
  rejectionRules: readonly RejectionRule[] = [],
) {
  return createSubmissionReconciler(existing, entityRedirects, rejectionRules)(incoming);
}
