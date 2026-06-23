# fcm-push-service

**A production push-notification pipeline over Firebase Cloud Messaging: device-token registry, deep-link routing, delivery tracking with automatic invalid-token pruning, retry/backoff, and state-diff event generation.**

Sending a push is one line. Running push _as a service_ is everything around that line: which of a user's devices are still valid, what happens when FCM says a token is dead, retrying the transient failures without hammering the ones that won't recover, turning a change in your data into the right notification with the right deep link, and knowing afterwards what actually got delivered. `fcm-push-service` is that layer — a small, dependency-free TypeScript core (Firebase is an optional peer) you can test entirely offline and wire to real FCM in three lines.

![Node](https://img.shields.io/badge/node-%E2%89%A520-green)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue)
![License](https://img.shields.io/badge/license-MIT-green)
![FCM](https://img.shields.io/badge/transport-FCM-orange)

---

## Features

- **Device-token registry** — register/unregister tokens per user and platform; re-registering is an idempotent upsert (clients can re-register every launch), and tokens can move between users on re-login.
- **Automatic invalid-token pruning** — when FCM reports a token unregistered/invalid, it's removed from the registry as part of the send, so dead devices clean themselves up.
- **Retry with backoff** — only _transient_ FCM errors (`unavailable`, `internal-error`, `quota-exceeded`…) are retried with exponential backoff; invalid and permanent errors resolve immediately. No wasted retries.
- **Delivery tracking** — every send's final outcome (`sent` / `failed` / `dropped`) is recorded with the attempt count and error code, plus aggregate stats (delivery rate).
- **Deep-link routing** — turn an `(entityType, entityId, action?)` into the link the client opens, with a configurable prefix (`myapp:/`, `/app`, per-tenant) and pluralization.
- **State-diff event generation** — diff a previous vs current snapshot of a collection and emit typed `created` / `deleted` / `status_changed` / `updated` events, which map straight to notifications — a data change becomes a push with no bespoke wiring.
- **Pluggable transport** — the pipeline depends on an `FcmSender` interface. `FakeSender` runs everything offline (no Firebase project, no creds); `FirebaseSender` wraps a real `admin.messaging()` instance. The package never imports `firebase-admin`.
- **Partial success + structured logs** — one dead token never fails the fan-out; one JSON log line per event, tokens masked, no credentials.

---

## Architecture

```
   data change                         client reports token
        │                                      │
        ▼                                      ▼
 ┌───────────────┐  events   ┌──────────────────────────────┐
 │ diffSnapshots │──────────▶│   notificationsFromEvents     │
 │ (created /    │           │   + DeepLinkRouter            │
 │  status_… )   │           └───────────────┬──────────────┘
 └───────────────┘                           │ Notification
                                             ▼
 register/unregister ─▶ ┌──────────────────────────────────────┐
                        │            PushService                │
   sendToUser(u, note) │   resolve target → device tokens      │
 ──────────────────────▶│   build messages                      │
                        │   deliver: retry transient w/ backoff │──▶ FcmSender
                        │   prune invalid tokens                │   (Fake | Firebase)
                        │   record every outcome                │
                        └───────────┬───────────────┬──────────┘
                                    ▼               ▼
                              TokenStore       DeliveryStore
                                                (stats, history)
```

---

## Install

```bash
npm install        # dev install of this repo
npm run demo       # offline end-to-end demo — no Firebase needed
```

For real delivery, add Firebase (an optional peer dependency):

```bash
npm install firebase-admin
```

---

## Quickstart

```ts
import { PushService } from "fcm-push-service";
import { FirebaseSender } from "fcm-push-service";
import admin from "firebase-admin";

admin.initializeApp(); // your app owns the credentials
const push = new PushService(new FirebaseSender(admin.messaging()));

// Register tokens as clients report them
push.registerToken("<fcm-token>", "user-42", "ios", ["orders"]);

// Fan out to every device the user has
const report = await push.sendToUser("user-42", {
  title: "Order shipped",
  body: "Your order #1001 is on its way.",
  kind: "order.status_changed",
  deepLink: "app://orders/1001",
});
// report -> { requested, delivered, failed, pruned, results }
```

Full wiring (credential loading, etc.) is in [`examples/firebase-wiring.ts`](examples/firebase-wiring.ts).

---

## Production handling, not a demo

### 1. Retry only what's worth retrying; prune what's dead

FCM errors fall into families. Transient ones retry with backoff; an unregistered token is removed from the registry; a permanent error is recorded and dropped. Retrying a dead token forever (or pruning a token that just had a blip) are both bugs this avoids.

```ts
// sender.ts
export function classifyError(errorCode: string | undefined): ErrorClass {
  if (!errorCode) return "ok";
  if (INVALID_TOKEN_CODES.has(errorCode)) return "invalid_token"; // -> prune
  if (RETRYABLE_CODES.has(errorCode)) return "retryable"; // -> backoff + retry
  return "permanent"; // -> record, drop
}
```

### 2. Retry loop — backoff, bounded, per-token

```ts
// pushService.ts — only retryable failures are re-sent
while (pending.length > 0 && attempt < this.config.maxAttempts) {
  attempt++;
  const results = await this.sender.send(pending);
  const retry = [];
  for (const result of results) {
    const cls = classifyError(result.ok ? undefined : result.errorCode);
    if (result.ok || cls !== "retryable" || attempt >= this.config.maxAttempts)
      finals.set(result.token, result);
    else retry.push(byToken.get(result.token)!);
  }
  pending = retry;
  if (pending.length) await this.sleep(this.config.retryBaseDelayMs * 2 ** (attempt - 1));
}
```

### 3. Invalid-token pruning happens during the send

```ts
// pushService.ts
} else if (cls === "invalid_token") {
  this.tokens.remove(result.token);   // dead device cleans itself up
  status = "dropped";
  pruned++;
}
```

### 4. A data change becomes a notification — no glue code

```ts
const events = diffSnapshots(before, after, { entityType: "order" });
// -> [{ type: "status_changed", entityId: "1001", from: "processing", to: "shipped" }, ...]
const notifications = notificationsFromEvents(events, router);
// -> [{ kind: "order.status_changed", body: 'Order 1001 moved from "processing" to "shipped".',
//      deepLink: "app://orders/1001" }, ...]
```

---

## Configuration

Environment variables prefixed `PUSH_` (see [`.env.example`](.env.example)). **No Firebase credentials live here** — your app loads the service account and passes `admin.messaging()` to `FirebaseSender`.

| Variable                   | Default | Description                                          |
| -------------------------- | ------- | ---------------------------------------------------- |
| `PUSH_MAX_ATTEMPTS`        | `3`     | Delivery attempts per message (1 = no retries)       |
| `PUSH_RETRY_BASE_DELAY_MS` | `200`   | Base delay for exponential retry backoff             |
| `PUSH_STALE_TOKEN_DAYS`    | `60`    | `pruneStaleTokens()` removes tokens unseen this long |
| `PUSH_DEEP_LINK_PREFIX`    | `app:/` | Deep-link scheme/prefix                              |
| `PUSH_LOG_LEVEL`           | `info`  | `debug` / `info` / `warn` / `error`                  |

---

## API

| Export                                            | What it does                                                                                                                                             |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`PushService`**                                 | `registerToken()`, `unregisterToken()`, `send(notification, target)`, `sendToUser()`, `pruneStaleTokens()`, `stats()`. Owns the registry + delivery log. |
| **`TokenStore`**                                  | Device-token registry: `register` (upsert), `byUser`, `byTopic`, `pruneStale`.                                                                           |
| **`DeliveryStore`**                               | Append-only delivery log + `stats()` (sent/failed/dropped, delivery rate).                                                                               |
| **`DeepLinkRouter`**                              | `link(type, id, action?)` and `list(type)` with configurable prefix + plurals.                                                                           |
| **`diffSnapshots` / `notificationsFromEvents`**   | Turn state changes into typed events, then into notifications.                                                                                           |
| **`FcmSender` / `FakeSender` / `FirebaseSender`** | The transport seam; `classifyError` for the FCM error families.                                                                                          |

`Target` is `{ type: "user", userId }`, `{ type: "token", token }`, or `{ type: "topic", topic }`.

---

## Testing

```bash
npm test            # 30 tests (vitest), fully offline via FakeSender
npm run lint        # eslint + prettier --check
```

Coverage: the diff engine (created/deleted/status/updated, precedence, ordering), the deep-link router (prefixes, plurals, encoding), the token registry (upsert, reassignment, topic lookup, stale pruning), the FCM error classifier and both senders (incl. `FirebaseSender` against a fake `messaging`), and the orchestrator end-to-end — fan-out, invalid-token pruning, transient-then-success retry, permanent-error handling, `maxAttempts`, partial success, empty targets, and delivery stats.

---

## Design decisions

- **Firebase is an optional peer, never an import.** `FirebaseSender` takes a structurally-typed `admin.messaging()` instance, so the package has zero hard Firebase coupling, installs without it, and tests run with no project or credentials. Your app owns the service account; this library never touches it.
- **Prune on the same pass that sends.** Invalid-token cleanup isn't a separate sweep — it happens as deliveries are processed, so the registry self-heals every send. A periodic `pruneStaleTokens()` handles devices that simply went quiet.
- **Classify, then act.** Every FCM error is sorted into `retryable` / `invalid_token` / `permanent` once, and the retry/prune/record logic keys off that — no scattered string matching on error codes.
- **Diff → events → notifications is one direction.** Generating notifications from a state diff keeps "what changed" and "what we send" in one place; call sites just hand over two snapshots.
- **Topics are registry-side here.** This models topic fan-out via per-device subscriptions in the registry (simple, inspectable). FCM's native server-side topics are a drop-in alternative at the `FirebaseSender` layer if you prefer them.

---

## License

MIT © Dan Tomescu. See [LICENSE](LICENSE).
