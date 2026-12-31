# Content operations

## Rights ledger

Every question references a rights entry in the pack (`rights[]`), imported into `private.rights_ledger`.
Lint and import both reject a question whose grant is missing, withdrawn or past `reviewExpiresAt`.
Original writing records `provenance: "original"` with evidence.

## Authoring and publishing

1. Edit `content/packs/*.json`.
2. `pnpm content:lint` (offline; exit 1 on any issue).
3. `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... pnpm content:publish content/packs/<pack>.json` (dry run).
4. Add `--apply` for draft import, or `--apply --review "<name>"` to publish. Import is one transaction; a bad row rolls back the batch.
5. Re-import of identical content is a no-op. Changed content needs a new `packVersion`.
6. Retire a version: `pnpm content:publish --retire <version> --apply`.

The service-role key stays in the operator shell. `import_pack` and `retire_pack_version` are granted to `service_role` only.

## Takedown runbook

1. Complaint arrives at the published report address. Record date, reporter, item key.
2. Set `rights_ledger.withdrawn_at = now()` for the grant, or retire the version. Retired or withdrawn items are excluded from new draws.
3. Void any live round using the item (game engine phase) and keep `answers`/`awards` rows as audit evidence.
4. Restoring needs a second operator to approve: clear `withdrawn_at`, extend the review date, re-run lint.

## Launch pack target

30 reviewed items (pilot has 10). Playtest answer distribution, difficulty and spoilers; log reviewer per item.

## Suspension switch (CONTENT-006)

Operator-only RPCs (service role): `suspend_content(rights_id, pack_key, reason, actor)` and
`restore_content(rights_id, pack_key, actor, approver)`.

- Suspend marks matching versions `suspended`, withdraws the grant, voids unsettled live matches using them, and writes `takedown_log`. Answers and awards stay as audit evidence.
- Draws must select only `status = 'published'`, so suspended items leave play.
- Restore requires an approver different from the actor, a non-withdrawn grant and an unexpired review. It is logged.
- Report address: set a monitored mailbox before launch and publish it on the site (open item for the owner).
- Rehearsal: run `suspend_content('own-001', null, 'rehearsal', 'op1')`, check no published rows remain, then `restore_content('own-001', null, 'op1', 'op2')`.

## AnimeThemes openings and endings

1. `node scripts/import-animethemes.mts --verify` writes `content/packs/animethemes.json` from the official GraphQL API. `--verify` decodes each clip with ffmpeg and checks the video URL.
2. Import and publish with `pnpm content:publish` as above.
3. `media[]` maps `mediaKey` to the hotlinked audio and video URL. Re-import updates URLs without a new `packVersion`.

Limits:

- No license is held. Rights use `provenance: "third-party-stream"`. The review expires after 90 days.
- AnimeThemes forbids commercial use beyond hosting costs, can deny access at any time, and asks high-traffic projects to self-host ([guidelines](https://api-docs.animethemes.moe/graphql/intro/guidelines/)). Self-hosting would copy copyrighted files and needs permission.
- Each audio round plays a random 15s clip that the server picks and stores on the round. A track needs `durationSeconds` of at least 16.
- `app/api/rooms/[roomId]/clip` cuts the clip and streams it as it downloads, so the browser downloads about 600 KB, not the whole track. Audio passes through the app server.
- One audio element is unlocked by the lobby buttons and reused every round, so phones can play without another tap. Track headers are cached after the first clip.
- The clip route shares one download between players, answers `Range` requests, and allows each player 40 requests a minute. These limits live in server memory, so they apply per server process.
- The room snapshot still contains the track URL, so a player with developer tools can hear the whole song.
- The media URL contains the anime name. A player can read it in browser developer tools.
- Clips are Ogg Opus. Safari needs version 18.4 or later.
- Takedown: `suspend_content('animethemes-stream', null, reason, actor)`.
