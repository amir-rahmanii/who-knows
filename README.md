# WhoKnows

Private-room anime and series quiz. Next.js, Supabase.

## Setup

WhoKnows uses Node `24.13.1` and pnpm `11.6.0`. Run `pnpm install --frozen-lockfile` after cloning.

Copy `.env.example` to `.env.local` when connecting a Supabase project. The public configuration is parsed by `readPublicEnvironment` at the Supabase adapter seam, so the app shell can build without credentials while integration code fails clearly when configuration is missing.

Run `pnpm format` to format the code. Available checks are:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```

### Local Supabase

The Supabase CLI is pinned as a development dependency. With Docker Desktop or a compatible Docker daemon running, use:

```bash
pnpm supabase:start
pnpm supabase:reset
pnpm supabase:stop
```

The local stack requires the Docker engine to be healthy. If Docker cannot create container leases, the CLI cannot start the stack even though the migration files remain valid and can be applied to a connected project.
