/**
 * A runnable, offline demo of the push pipeline.
 *
 * Run with `npm run demo`. Uses `FakeSender`, so it needs no Firebase project or
 * credentials, yet exercises the whole flow: token registration, a state diff turning
 * into notifications, fan-out to a user's devices, a transient FCM error that retries,
 * and a dead token that gets pruned.
 */

import { diffSnapshots } from "./diff.js";
import { notificationsFromEvents } from "./notifications.js";
import { PushService } from "./pushService.js";
import { DeepLinkRouter } from "./router.js";
import { FakeSender } from "./sender.js";

function hr(title: string): void {
  console.log(`\n=== ${title} ` + "=".repeat(Math.max(3, 54 - title.length)));
}

async function main(): Promise<void> {
  const router = new DeepLinkRouter("app:/");

  // One device is dead (FCM will report it unregistered); another is briefly flaky.
  const sender = new FakeSender({
    "tok-dead": { errorCode: "messaging/registration-token-not-registered" },
    "tok-flaky": { errorCode: "messaging/unavailable", failTimes: 1 },
  });
  const service = new PushService(sender, {
    config: {
      maxAttempts: 3,
      retryBaseDelayMs: 1, // fast demo
      staleTokenDays: 60,
      deepLinkPrefix: "app:/",
      logLevel: "warn",
    },
  });

  hr("Register devices for user 'u1'");
  service.registerToken("tok-phone", "u1", "ios", ["orders"]);
  service.registerToken("tok-tablet", "u1", "android", ["orders"]);
  service.registerToken("tok-flaky", "u1", "web");
  service.registerToken("tok-dead", "u1", "ios");
  console.log(`u1 has ${service.tokens.byUser("u1").length} registered devices`);

  hr("Diff order state -> change events");
  const before = [
    { id: "1001", status: "processing" },
    { id: "1002", status: "processing" },
  ];
  const after = [
    { id: "1001", status: "shipped" }, // status_changed
    { id: "1003", status: "processing" }, // created (1002 deleted)
  ];
  const events = diffSnapshots(before, after, { entityType: "order" });
  console.log(`events: ${events.map((e) => `${e.entityId}:${e.type}`).join(", ")}`);

  hr("Notifications from events");
  const notifications = notificationsFromEvents(events, router);
  for (const n of notifications) {
    console.log(`- [${n.kind}] ${n.body}  ->  ${n.deepLink}`);
  }

  hr("Fan out the 'order shipped' notification to u1's devices");
  const shipped = notifications.find((n) => n.kind === "order.status_changed")!;
  const report = await service.sendToUser("u1", shipped);
  console.log(
    `requested=${report.requested} delivered=${report.delivered} ` +
      `failed=${report.failed} pruned=${report.pruned}`,
  );
  for (const r of report.results) {
    console.log(
      `  ${r.token.padEnd(10)} ${r.status} (attempts=${r.attempts}` +
        `${r.errorCode ? `, ${r.errorCode}` : ""})`,
    );
  }

  hr("After delivery");
  console.log(`u1 now has ${service.tokens.byUser("u1").length} devices (dead token pruned)`);
  const s = service.stats();
  console.log(`stats: tokens=${s.tokens} delivery=${JSON.stringify(s.delivery)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
