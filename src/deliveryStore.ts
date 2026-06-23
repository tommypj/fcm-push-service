/**
 * Delivery tracking — an append-only log of every send's final outcome, plus
 * aggregate counters for observability (sent / failed / dropped, delivery rate).
 */

import type { DeliveryRecord, DeliveryStatus } from "./types.js";

export interface DeliveryStats {
  total: number;
  sent: number;
  failed: number;
  dropped: number;
  deliveryRate: number;
}

export class DeliveryStore {
  private readonly records: DeliveryRecord[] = [];

  /** Append a delivery record. */
  record(record: DeliveryRecord): void {
    this.records.push(record);
  }

  /** Recent records (newest first), optionally filtered by status. */
  recent(limit = 100, status?: DeliveryStatus): DeliveryRecord[] {
    const filtered = status ? this.records.filter((r) => r.status === status) : this.records;
    return filtered.slice(-limit).reverse();
  }

  /** All records for one user. */
  forUser(userId: string): DeliveryRecord[] {
    return this.records.filter((r) => r.userId === userId);
  }

  stats(): DeliveryStats {
    let sent = 0;
    let failed = 0;
    let dropped = 0;
    for (const r of this.records) {
      if (r.status === "sent") sent++;
      else if (r.status === "failed") failed++;
      else dropped++;
    }
    const total = this.records.length;
    return { total, sent, failed, dropped, deliveryRate: total ? sent / total : 0 };
  }
}
