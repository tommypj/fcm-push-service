/**
 * State-diff event generation.
 *
 * Many push notifications are reactions to *state changing* — an order shipped, a task
 * was assigned, an item's status flipped. Rather than scatter "did X change?" checks
 * across the codebase, this diffs a previous and current snapshot of a collection and
 * emits a typed change event per difference. Those events feed directly into
 * notifications (see `notificationsFromEvents`).
 */

export interface Entity {
  id: string;
  status?: string;
  [key: string]: unknown;
}

export type ChangeType = "created" | "deleted" | "status_changed" | "updated";

export interface ChangeEvent {
  type: ChangeType;
  entityType: string;
  entityId: string;
  /** Populated for `status_changed`. */
  from?: string;
  to?: string;
  /** For `updated`: the tracked field names that differ. */
  changedFields?: string[];
}

export interface DiffOptions {
  entityType: string;
  /** Fields (besides `status`) whose change should emit an `updated` event. */
  trackFields?: string[];
}

function index(entities: Entity[]): Map<string, Entity> {
  const map = new Map<string, Entity>();
  for (const e of entities) map.set(e.id, e);
  return map;
}

/**
 * Diff two snapshots of the same collection (keyed by `id`) and return change events,
 * deterministically ordered by entity id. A status change takes precedence over a
 * plain field update for the same entity.
 */
export function diffSnapshots(
  previous: Entity[],
  current: Entity[],
  options: DiffOptions,
): ChangeEvent[] {
  const { entityType, trackFields = [] } = options;
  const prev = index(previous);
  const curr = index(current);
  const events: ChangeEvent[] = [];

  for (const [id, entity] of curr) {
    const before = prev.get(id);
    if (!before) {
      events.push({ type: "created", entityType, entityId: id });
      continue;
    }
    if (before.status !== entity.status) {
      events.push({
        type: "status_changed",
        entityType,
        entityId: id,
        from: before.status,
        to: entity.status,
      });
      continue;
    }
    const changed = trackFields.filter((f) => before[f] !== entity[f]);
    if (changed.length > 0) {
      events.push({ type: "updated", entityType, entityId: id, changedFields: changed });
    }
  }

  for (const [id] of prev) {
    if (!curr.has(id)) {
      events.push({ type: "deleted", entityType, entityId: id });
    }
  }

  return events.sort((a, b) => a.entityId.localeCompare(b.entityId));
}
