# Content operations

## Rights ledger
Every question references a rights entry in the pack (`rights[]`), imported into `private.rights_ledger`.
Lint and import both reject a question whose grant is missing, withdrawn or past `reviewExpiresAt`.
Original writing records `provenance: "original"` with evidence.

## Authoring and publishing
1. Edit `content/packs/*.json`.
2. `pnpm content:lint` (offline; exit 1 on any issue).
3. `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... pnpm content:publish content/packs/pilot.json` (dry run).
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
