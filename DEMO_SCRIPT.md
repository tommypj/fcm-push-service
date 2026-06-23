# DEMO_SCRIPT.md — 90-second Loom walkthrough

A tight, speakable script to read while screen-recording a terminal running `npm run
demo` and the README's "Production handling" section. Times are cues, not limits.

---

**(0:00 — what it is)**

> "This is `fcm-push-service` — a production push-notification pipeline over Firebase
> Cloud Messaging. Sending a push is one line. Running push as a _service_ — valid
> tokens, dead-token cleanup, smart retries, turning data changes into the right
> notification — is everything around that line. That's what this handles."

**(0:15 — offline, no Firebase needed)**

> "The whole thing runs offline with a fake sender, so I can demo it with no Firebase
> project and no credentials. One command."
>
> _Type:_ `npm run demo`

**(0:30 — registry + diff → notifications)**

> "First I register four devices for a user. Then — the nice part — I diff the old and
> new state of some orders. The engine emits typed change events: one order shipped,
> one was created, one deleted. Each becomes a notification with a deep link, like
> `app://orders/1001`. A data change turns into a push with no glue code."

**(0:55 — fan-out with retry and pruning)**

> "Now I fan the 'order shipped' notification out to all four of the user's devices.
> Watch the result: three delivered. One device was flaky — a transient FCM error — so
> it retried with backoff and succeeded on the second attempt. And one token was dead:
> FCM says it's unregistered, so the service _prunes it from the registry_ right there.
> Partial success — one bad token never fails the batch."

**(1:20 — observability)**

> "Afterwards the user has three devices instead of four — the dead one cleaned itself
> up — and the delivery stats show exactly what happened: total, sent, dropped, and the
> delivery rate. Every outcome is recorded."

**(1:35 — wiring to real FCM)**

> "Going live is three lines: `npm install firebase-admin`, hand `admin.messaging()` to
> the Firebase sender, done. The library never touches your credentials."

**(1:50 — close)**

> "Token registry, smart retries, automatic pruning, delivery tracking, and data-diff
> notifications. This is the bar I build every integration to."
