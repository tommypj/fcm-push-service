/**
 * Wire the push service to real Firebase Cloud Messaging.
 *
 *   npm install firebase-admin
 *   export GOOGLE_APPLICATION_CREDENTIALS=/path/to/serviceAccountKey.json
 *   npx tsx examples/firebase-wiring.ts
 *
 * The service-account key is loaded by YOUR app and handed to FirebaseSender — this
 * package never reads credentials and never imports firebase-admin directly, so it
 * stays credential-free and testable. NEVER commit the key file (.gitignore blocks it).
 */

import admin from "firebase-admin";

import { FirebaseSender } from "../src/sender.js";
import { PushService } from "../src/pushService.js";

// 1. Initialize Firebase in your app (reads GOOGLE_APPLICATION_CREDENTIALS).
admin.initializeApp({ credential: admin.credential.applicationDefault() });

// 2. Adapt admin.messaging() to the FcmSender interface and build the service.
const service = new PushService(new FirebaseSender(admin.messaging()));

// 3. Register device tokens as your clients report them, then send.
service.registerToken("<device-fcm-token>", "user-42", "ios", ["orders"]);

const report = await service.sendToUser("user-42", {
  title: "Order shipped",
  body: "Your order #1001 is on its way.",
  kind: "order.status_changed",
  deepLink: "app://orders/1001",
});

console.log(report);
// Invalid tokens are pruned automatically; transient failures are retried with backoff;
// every outcome is recorded in service.deliveries.
