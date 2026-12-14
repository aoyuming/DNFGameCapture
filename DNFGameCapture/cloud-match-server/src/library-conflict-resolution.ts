import { createHash } from 'node:crypto';
import type { PlayerEntity } from './player-library.js';

export type ConflictResolutionKind = 'unique_name_target' | 'new_name_target' | 'public_merge' | 'ambiguous';

export interface ResolutionConflict {
  kind: 'names' | 'gameIds';
  value: string;
  entityIds: string[];
}

export interface ResolutionSubmission {
  id: number;
  submissionRevision: string;
  entities: PlayerEntity[];
}

export interface ConflictResolutionSource extends PlayerEntity {
  submissionId: number;
  submissionRevision: string;
}

export interface ConflictResolutionGroup {
  token: string;
  kind: ConflictResolutionKind;
  conflictNames: string[];
  publicEntityIds: string[];
  sources: ConflictResolutionSource[];
  suggestedTargetEntityId?: string;
}

const compareStrings = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const compareSources = (left: ConflictResolutionSource, right: ConflictResolutionSource): number =>
  left.submissionId - right.submissionId ||
  compareStrings(left.entityId, right.entityId) ||
  compareStrings(left.submissionRevision, right.submissionRevision) ||
  compareStrings(JSON.stringify(left.names), JSON.stringify(right.names)) ||
  compareStrings(JSON.stringify(left.gameIds), JSON.stringify(right.gameIds));

export function buildConflictResolutionGroups(input: {
  revision: number;
  publicEntities: PlayerEntity[];
  submissions: ResolutionSubmission[];
  conflicts: ResolutionConflict[];
}): ConflictResolutionGroup[] {
  const publicIds = new Set(input.publicEntities.map(entity => entity.entityId));
  const sourcesByEntityId = new Map<string, ConflictResolutionSource[]>();
  for (const submission of input.submissions) {
    for (const entity of submission.entities) {
      const sources = sourcesByEntityId.get(entity.entityId) ?? [];
      sources.push({
        entityId: entity.entityId,
        names: [...entity.names],
        gameIds: [...entity.gameIds],
        submissionId: submission.id,
        submissionRevision: submission.submissionRevision,
      });
      sourcesByEntityId.set(entity.entityId, sources);
    }
  }

  const conflicts = input.conflicts
    .map(conflict => ({ ...conflict, entityIds: [...new Set(conflict.entityIds)].sort(compareStrings) }))
    .filter(conflict => conflict.entityIds.length >= 2);
  const neighbors = new Map<string, Set<string>>();
  const connect = (graph: Map<string, Set<string>>, left: string, right: string): void => {
    const connected = graph.get(left) ?? new Set<string>();
    connected.add(right);
    graph.set(left, connected);
  };
  for (const conflict of conflicts) {
    const first = conflict.entityIds[0];
    for (const entityId of conflict.entityIds.slice(1)) {
      connect(neighbors, first, entityId);
      connect(neighbors, entityId, first);
    }
  }

  const seen = new Set<string>();
  const components: string[][] = [];
  const componentByEntityId = new Map<string, number>();
  for (const start of [...neighbors.keys()].sort(compareStrings)) {
    if (seen.has(start)) continue;
    seen.add(start);
    const pending = [start];
    const component: string[] = [];
    while (pending.length > 0) {
      const entityId = pending.pop()!;
      component.push(entityId);
      for (const neighbor of [...(neighbors.get(entityId) ?? [])].sort(compareStrings)) {
        if (seen.has(neighbor)) continue;
        seen.add(neighbor);
        pending.push(neighbor);
      }
    }

    component.sort(compareStrings);
    const componentIndex = components.length;
    components.push(component);
    for (const entityId of component) componentByEntityId.set(entityId, componentIndex);
  }

  const conflictsByComponent = components.map((): ResolutionConflict[] => []);
  for (const conflict of conflicts) {
    const componentIndex = componentByEntityId.get(conflict.entityIds[0]);
    if (componentIndex !== undefined) conflictsByComponent[componentIndex].push(conflict);
  }

  const groups: ConflictResolutionGroup[] = [];
  for (const [componentIndex, component] of components.entries()) {
    const componentConflicts = conflictsByComponent[componentIndex];
    const conflictNames = [...new Set(componentConflicts
      .filter(conflict => conflict.kind === 'names')
      .map(conflict => conflict.value))].sort(compareStrings);
    const publicEntityIds = component.filter(entityId => publicIds.has(entityId));
    const sources = component
      .flatMap(entityId => sourcesByEntityId.get(entityId) ?? [])
      .sort(compareSources);
    const hasNonTargetSource = publicEntityIds.length === 1 &&
      sources.some(source => source.entityId !== publicEntityIds[0]);
    const nameNeighbors = new Map<string, Set<string>>();
    for (const conflict of componentConflicts.filter(conflict => conflict.kind === 'names')) {
      const first = conflict.entityIds[0];
      for (const entityId of conflict.entityIds.slice(1)) {
        connect(nameNeighbors, first, entityId);
        connect(nameNeighbors, entityId, first);
      }
    }
    const nameReachableIds = new Set<string>();
    const nameSeed = publicEntityIds.length === 1
      ? publicEntityIds[0]
      : publicEntityIds.length === 0 && component.length >= 2
        ? component[0]
        : undefined;
    const namePending = nameSeed ? [nameSeed] : [];
    while (namePending.length > 0) {
      const entityId = namePending.pop()!;
      if (nameReachableIds.has(entityId)) continue;
      nameReachableIds.add(entityId);
      namePending.push(...(nameNeighbors.get(entityId) ?? []));
    }
    const isFullyNameConnected = component.every(entityId => nameReachableIds.has(entityId));
    const kind: ConflictResolutionKind = publicEntityIds.length >= 2
      ? 'public_merge'
      : hasNonTargetSource && isFullyNameConnected
        ? 'unique_name_target'
        : publicEntityIds.length === 0 && component.length >= 2 && sources.length >= 2 && isFullyNameConnected
          ? 'new_name_target'
          : 'ambiguous';
    const suggestedTargetEntityId = kind === 'unique_name_target'
      ? publicEntityIds[0]
      : kind === 'new_name_target'
        ? component[0]
        : undefined;
    const signed = {
      revision: input.revision,
      kind,
      entityIds: component,
      publicEntityIds,
      conflictNames,
      sources: sources.map(source => ({
        submissionId: source.submissionId,
        submissionRevision: source.submissionRevision,
        entityId: source.entityId,
      })),
    };
    groups.push({
      token: createHash('sha256').update(JSON.stringify(signed)).digest('hex'),
      kind,
      conflictNames,
      publicEntityIds,
      sources,
      ...(suggestedTargetEntityId ? { suggestedTargetEntityId } : {}),
    });
  }

  return groups.sort((left, right) => compareStrings(left.token, right.token));
}
