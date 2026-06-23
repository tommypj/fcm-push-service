/**
 * Map change events to notifications.
 *
 * Closes the loop: `diffSnapshots` produces typed change events, and this turns each
 * into a tappable notification with a deep link, so a state change becomes a push with
 * no bespoke wiring at the call site.
 */

import type { ChangeEvent } from "./diff.js";
import type { DeepLinkRouter } from "./router.js";
import type { Notification } from "./types.js";

function titleCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Build a notification for a single change event. */
export function notificationFromEvent(event: ChangeEvent, router: DeepLinkRouter): Notification {
  const entity = titleCase(event.entityType);
  const data: Record<string, string> = {
    entityType: event.entityType,
    entityId: event.entityId,
    changeType: event.type,
  };

  switch (event.type) {
    case "created":
      return {
        title: `New ${entity.toLowerCase()}`,
        body: `${entity} ${event.entityId} was created.`,
        kind: `${event.entityType}.created`,
        deepLink: router.link(event.entityType, event.entityId),
        data,
      };
    case "status_changed":
      return {
        title: `${entity} updated`,
        body: `${entity} ${event.entityId} moved from "${event.from ?? "—"}" to "${event.to ?? "—"}".`,
        kind: `${event.entityType}.status_changed`,
        deepLink: router.link(event.entityType, event.entityId),
        data: { ...data, from: event.from ?? "", to: event.to ?? "" },
      };
    case "updated":
      return {
        title: `${entity} updated`,
        body: `${entity} ${event.entityId} changed: ${(event.changedFields ?? []).join(", ")}.`,
        kind: `${event.entityType}.updated`,
        deepLink: router.link(event.entityType, event.entityId),
        data: { ...data, changedFields: (event.changedFields ?? []).join(",") },
      };
    case "deleted":
      return {
        title: `${entity} removed`,
        body: `${entity} ${event.entityId} was removed.`,
        kind: `${event.entityType}.deleted`,
        deepLink: router.list(event.entityType),
        data,
      };
  }
}

/** Build notifications for a batch of change events. */
export function notificationsFromEvents(
  events: ChangeEvent[],
  router: DeepLinkRouter,
): Notification[] {
  return events.map((e) => notificationFromEvent(e, router));
}
