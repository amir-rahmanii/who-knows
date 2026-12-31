# WhoKnows realtime architecture

## Ownership and transport

Previously, the room listened for private Broadcast hints with no database producer and for updates to the whole room row. An optional unauthenticated WebSocket duplicated the subscription. The rendered snapshot and a global store could disagree. Hints moved the client revision before the fetch succeeded, concurrent wakeups were dropped and a missed deadline could strand a phase.

The browser now reuses the persisted anonymous Auth client in `lib/supabase/client.ts`. Each mounted room owns one private `room:<lowercase UUID>` channel on that client's socket. Separate tabs have separate connections. `RoomShell` owns the snapshot, lease and deadline. `useRoomRealtime` owns the channel, Presence, polling and browser listeners. The old optional `NEXT_PUBLIC_ROOM_SOCKET_URL` is unused.

- **Broadcast** carries a single invalidation event named `revision`. The `room_revision_broadcast` trigger calls `realtime.send` inside the room transaction only on a revision increase. This covers roster, host, readiness, start, phase, answer, settlement and finish. One action can increment the revision more than once. Normal heartbeats and countdown ticks send no hints.
- **Presence** tracks `{seatId}` once per successful subscription with separate connection keys. On sync the client merges all tabs, filters against the roster and marks a previously observed peer as reconnecting if its last tab disappears. A disconnected database lease always wins. Metadata is client-supplied and a peer can misreport it. It cannot grant membership, host controls, scores or an answer. Missing Presence falls back to leases.
- **Postgres Changes** has no new client subscription. The existing publication remains for older clients during rollout. Broadcast avoids processing heartbeat updates for every subscriber and sending row contents. [Supabase recommends Broadcast for database notifications](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes).

### Revision contract

`lib/room/reliability.ts` validates the payload inside the Broadcast envelope.

| Field     | Meaning                                              |
| --------- | ---------------------------------------------------- |
| eventType | Literal `revision`                                   |
| eventId   | Room UUID, a colon and the decimal room revision     |
| roomId    | Subscribed room UUID                                 |
| gameId    | Match UUID or null before a match                    |
| revision  | Monotonic, nonnegative room version                  |
| timestamp | Database timestamp with offset, for diagnostics only |

No code, nickname, token, prompt, option, answer or score travels in this hint. The client checks the topic's room and any already known match, suppresses stale and pending revisions, and reads a complete snapshot for every newer version, including gaps. Only accepted snapshots advance the committed version. A read in progress coalesces additional wakeups into a trailing read. [Broadcast acknowledgements](https://supabase.com/docs/guides/realtime/broadcast) can confirm server receipt of a client send. They cannot establish that peers applied state. The game depends on neither acknowledgements nor replay.

## Authority and flow

Public RPCs delegate to private functions. `auth.uid()` selects the actor. `public.rooms` and `public.room_seats` hold the roster, host, leases and room revision. `private.matches`, `match_players` and `match_rounds` freeze the roster, draw and deadlines. `answers` and `awards` enforce one selection and settlement per seat and round. Room locks serialize game writes. Match revision guards phase transitions independently of room activity. Request locks and `request_receipts` serialize retries and reject conflicting payload reuse. `quota_hits` bounds attempts per actor. The room code is a rate-limited invitation to request a seat.

### Join

```mermaid
sequenceDiagram
  participant C as Browser
  participant DB as Supabase RPC
  participant RT as Private channel
  C->>DB: Sign in or restore session
  C->>DB: create_room or join_room with request ID
  DB-->>C: Room and seat receipt
  C->>DB: room_snapshot
  DB-->>C: Roster with isSelf and server time
  C->>RT: setAuth and subscribe
  RT->>DB: Check topic membership
  RT-->>C: SUBSCRIBED
  C->>RT: Track this seat
  C->>DB: Reconcile changes during join
```

`set_ready` sets only the caller's flag. `start_match` checks the current host, expected revision, fresh leases, 2–8 ready players and eligible pool. It freezes ten questions once. The existing settings RPC accepts only the supported configuration.

### Start a question

```mermaid
sequenceDiagram
  participant H as Host
  participant DB as PostgreSQL
  participant RT as Realtime
  participant C as All clients
  H->>DB: start_match with expected room revision
  DB->>RT: Commit countdown and revision
  RT-->>C: revision
  C->>DB: room_snapshot
  C->>DB: advance_match at estimated deadline
  DB->>DB: Lock and check match revision and database time
  DB->>RT: Commit answering window
  RT-->>C: revision
  C->>DB: Fetch same prompt, options and timestamps
```

`pick_round_clip` selects a start once on round insertion. The snapshot supplies the same startTime and endTime 15 seconds apart while the track still fits. The native clip route verifies the session, matching room, match and round, answering phase and unexpired database deadline before serving even cached bytes. A retry or reload uses the same segment. Network and autoplay delays can shift audible playback. The UI derives remaining time from the deadline and a monotonic clock aligned with the lowest round-trip sample of the last three reads. A client may wake the engine early. Only the database can advance it. Unchanged phases retry after 0.5–4 seconds.

### Answer and settlement

```mermaid
sequenceDiagram
  participant P as Player
  participant DB as PostgreSQL
  participant RT as Realtime
  participant C as Room clients
  P->>DB: submit_answer with round, option and request ID
  DB->>DB: Check frozen seat, round, option and deadline
  DB-->>P: Receipt without correctness
  DB->>RT: Committed revision
  RT-->>C: Refresh including each caller's own selection
  C->>DB: advance_match when due
  DB->>DB: Settle awards and totals once
  DB->>RT: Reveal revision
  RT-->>C: Fetch key, own award and standings
```

The last reveal advances to finished. Voided games and finished games stop the phase timer, heartbeat and subscription. A fresh snapshot can still restore final results.

### Recovery

```mermaid
sequenceDiagram
  participant C as Browser
  participant RT as Realtime
  participant DB as PostgreSQL
  C--xRT: Network interruption
  RT-->>RT: Reconcile Presence for remaining clients
  C->>DB: Retry snapshot on visibility, online or poll
  C->>RT: SDK reconnects with refreshed auth and rejoins
  RT-->>C: SUBSCRIBED
  C->>RT: Track seat again
  C->>DB: Renew lease and read current state
  DB-->>C: Current round, receipt, deadline or results
```

- The SDK handles socket heartbeats, token refresh and rejoin. Closed channels and failed setup retry with jitter capped at 30 seconds. A stalled error recovery gets a fresh channel after 15 seconds. Cleanup invalidates callbacks, cancels timers, unregisters listeners, untracks and removes the channel. A rapid remount waits for removal.
- A visible tab polls every 5 seconds while healthy or roughly every 2 seconds during setup and failure. Focus, visibility, online and successful subscription also trigger reads. A 10-second lease heartbeat runs separately. A seat goes disconnected after 20 seconds of silence on the next lease check. A further 30 seconds permits lobby release and host transfer. Active game seats survive. Explicit leave relinquishes the lobby seat or releases the playing lease.
- The gateway bounds session waits and RPC calls separately at 10 seconds, validates responses and maps errors to safe UI messages. Failed session reads propagate. Losing anonymous credentials permanently requires a new identity and cannot restore a frozen seat. Realtime failures degrade to RPC reads. Inspect sanitized channel warnings and database notification warnings.

## Authorization and rollout

1. Enable anonymous sign-ins and Realtime. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` at build time. Keep `private` outside exposed API schemas. No privileged key belongs in a browser.
2. Stage pending migrations in order. `20261231000100_room_recovery.sql` patches known function definitions, checks receipts, adds quotas, restores host and lease behavior, and narrows direct reads to room ID and revision. Direct seat and full room queries must migrate to snapshots. Check hosted function drift before deployment. `20261231000200_private_room_channels.sql` installs the guarded trigger and topic policies. Neither deletes game records. Deploy the migrations before the browser. Roll back the browser first if needed. The earlier publication remains available. Disable the new trigger only after clients have reverted or if deliberately relying on polling.
3. In Dashboard Realtime Settings disable **Allow public access** after checking other applications sharing the project. Verify private database Broadcast and Presence. Review existing policies for additional grants, including anonymous access. The exact topic predicate requires an active or disconnected seat in a live room. Authenticated members can read Broadcast and Presence and write only Presence. [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization) is cached until rejoin or JWT refresh. A former member may briefly see hints. Each snapshot independently checks membership.
4. Exercise a real socket before verifying database sends. Monitor send warnings, join denials, quota responses and [project limits](https://supabase.com/docs/guides/realtime/limits). One event fans out to every connected tab. Eight simultaneous answers can produce 64 deliveries before duplicate reads coalesce. No per-second timer traffic is needed. Snapshot and heartbeat limits are 90 and 30 per actor per 10 seconds respectively. Action limits are 30 per 10 seconds per operation, with separate create and invite quotas.

## Testing and limits

- `npm test` covers contracts, auth, clocks and media. `npm run test:e2e` runs the browser tests with intercepted transport. The local integration tests are opt-in.
- `bash supabase/tests/run.sh` requires PostgreSQL tools on PATH. It creates a temporary cluster, stubs Auth and Realtime objects, applies migrations, races separate RPC sessions, checks RLS, shared audio windows and ten rounds, and restarts PostgreSQL. It does not exercise a WebSocket.
- For real transport use a fresh local Supabase CLI project with these migrations, anonymous Auth and Realtime. Load `tests/fixtures/pack.json` using the local operator's `private.import_pack(pack, true, 'localtest')` in the disposable database. Export the local HTTP URL on 127.0.0.1 and its publishable key as above. Run `WHO_KNOWS_LOCAL_REALTIME=1 npm run test:e2e -- local-realtime.spec.ts`. This builds the app and runs a dedicated production server on port 3197. It creates test users and rooms. Rebuild with the intended environment before deployment.
- The real tests use synthetic text questions. External media delivery, global latency, hosted settings, prolonged mobile suspension, provider outages and peak throughput require staging checks. Existing media URLs or identifiers may hint at content. A dedicated server-only media resolver would reduce this exposure. Presence metadata remains advisory.
- If every client sleeps, a due phase waits for a member to wake it. Deploy a scheduled, revision-checked server worker if uninterrupted progression is required. Schedule the existing operator cleanup RPC for abandoned matches and receipts. Administrative voids may first surface on the safety read.

### Reference

Checked against installed Supabase JS 2.121.0 and the official [overview](https://supabase.com/docs/guides/realtime), [Presence](https://supabase.com/docs/guides/realtime/presence), [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes), [initialization](https://supabase.com/docs/reference/javascript/initializing), [subscribe](https://supabase.com/docs/reference/javascript/subscribe), [cleanup](https://supabase.com/docs/reference/javascript/removechannel) and [heartbeat](https://supabase.com/kb/troubleshooting/realtime-heartbeat-messages) references.
