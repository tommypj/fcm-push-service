/**
 * Deep-link routing.
 *
 * Turns an (entityType, entityId, action?) triple into the deep link the client opens
 * when a notification is tapped — e.g. `app:/orders/123` or `app:/orders/123/review`.
 * The prefix is configurable so the same service drives a mobile scheme (`myapp:/`),
 * a universal-link path (`/app`), or a per-tenant prefix, without touching call sites.
 */

const DEFAULT_PLURALS: Record<string, string> = {
  // Irregulars only; the default rule just appends "s".
  person: "people",
  category: "categories",
  company: "companies",
  activity: "activities",
};

export class DeepLinkRouter {
  private readonly plurals: Record<string, string>;

  constructor(
    private readonly prefix: string,
    plurals: Record<string, string> = {},
  ) {
    this.plurals = { ...DEFAULT_PLURALS, ...plurals };
  }

  private segment(entityType: string): string {
    const key = entityType.toLowerCase();
    return this.plurals[key] ?? `${key}s`;
  }

  /** Build the deep link for an entity, with an optional trailing action. */
  link(entityType: string, entityId: string, action?: string): string {
    const base = `${this.prefix}/${this.segment(entityType)}/${encodeURIComponent(entityId)}`;
    return action ? `${base}/${action}` : base;
  }

  /** Build the deep link for an entity's list/collection view. */
  list(entityType: string): string {
    return `${this.prefix}/${this.segment(entityType)}`;
  }
}
