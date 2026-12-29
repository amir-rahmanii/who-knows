This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Foundation setup

WhoKnows uses Node `24.13.1` and pnpm `11.6.0`. Run `pnpm install --frozen-lockfile` after cloning.

Copy `.env.example` to `.env.local` when connecting a Supabase project. The public configuration is parsed by `readPublicEnvironment` at the Supabase adapter seam, so the app shell can build without credentials while integration code fails clearly when configuration is missing.

Available checks are:

```bash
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
