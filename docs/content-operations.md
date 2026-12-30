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

## Private media (CONTENT-007/008)
- Bucket `round-media` is private with no anon or authenticated policies. Only the service role writes.
- `lib/media/grant.ts` issues a 20s signed URL only for the current live round asset after a membership check. Absent, future, other-room and suspended assets return the same 404.
- Withdrawal: suspension makes `suspended: true`, so new grants stop. Already issued URLs live at most 20s; clients must not persist them. Set `Cache-Control: private, no-store` on the grant response.
- `lib/content/media.ts` lints the manifest: credit, size (5 MB), opaque paths, stripped metadata, audio 30s max with transcript and -23..-14 LUFS, image max 1600px.
- Decoding on target devices is not automated here; verify real fixtures manually before enabling media (media tasks are Optional scope).

## AnimeThemes openings and endings
1. `node scripts/import-animethemes.mts --verify` writes `content/packs/animethemes.json` from the official GraphQL API. `--verify` decodes each clip with ffmpeg and checks the video URL.
2. Import and publish with `pnpm content:publish` as above.
3. `media[]` maps `mediaKey` to the hotlinked audio and video URL. Re-import updates URLs without a new `packVersion`.

Limits:
- No license is held. Rights use `provenance: "third-party-stream"`. The review expires after 90 days.
- AnimeThemes forbids commercial use beyond hosting costs, can deny access at any time, and asks high-traffic projects to self-host ([guidelines](https://api-docs.animethemes.moe/graphql/intro/guidelines/)). Self-hosting would copy copyrighted files and needs permission.
- The media URL contains the anime name. A player can read it in browser developer tools.
- Clips are Ogg Opus. Safari needs version 18.4 or later.
- Takedown: `suspend_content('animethemes-stream', null, reason, actor)`.
