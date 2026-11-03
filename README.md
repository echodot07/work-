# Folio

**Your work, in perspective.** Folio brings email, calendar, chat and tasks into one prioritized view. It ranks what needs you with readable rules, explains in plain language why each item matters, and never sends or changes anything until you approve the exact action.

Built with Next.js 16 (App Router), TypeScript, Tailwind CSS 4, PostgreSQL with pgvector (via Drizzle), and Claude for optional AI enrichment.

## What's in the app

| Area | What it does |
| --- | --- |
| **Attention** | Priorities grouped into **Now**, **Later today**, **Handled**, plus a collapsed **Filtered out** list for automated mail. Each card shows its client, linked sources, due time, effort, and *why it matters*. |
| **Dossier** | Opens from any card (`?d=<id>`, so it can be linked). It shows the explanation, a factor-by-factor ranking breakdown, a summary, suggested next steps, the linked messages, events and tasks, and related records found by search. |
| **Inbox / Calendar / Daily briefing** | A unified message list with filters, a 7-day agenda that marks meetings needing prep, and a written morning briefing. |
| **Ask Folio** | Contextual chat grounded in retrieved records, with numbered source citations. It respects the selected client workspace. |
| **Command palette** | <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>. Search people, threads and clients, jump to pages, switch client, toggle theme. |
| **Review queue** | Staged replies, calendar events and task updates. Each one shows the exact payload and runs only after you approve that exact version. Includes retries, outcome-unknown handling and duplicate prevention. |
| **Client workspaces** | Domains and keywords map every record to at most one client. Selecting a client scopes every view and the AI. |
| **Connected apps** | Gmail and Google Calendar work today. Outlook, Slack and Jira are defined (scopes and behaviour) and marked *Planned*. |
| **Access codes** | Admin-only. Issue, track and revoke invite codes when sign-up is invite-only. |
| **Data & privacy / Audit history** | What's stored, what's sent to AI providers, and an append-only log of every approval, action, connection change and AI request. |

## Modes

Folio never presents fake integrations as connected.

- **Demo mode** needs no configuration. *Open the demo workspace* starts a private session with a sample week for a consultant with three clients. Every sample item is labelled **Sample**, a banner stays visible, and approving an action is recorded but never executed. Demo state is kept in server memory for up to 12 hours.
- **Live mode** turns on when a database and secrets are configured. Users sign in with Google (or a dev-only email form). Their data is persisted with tenant isolation, and they can connect Gmail and Calendar. A signed-in user can also *Load sample data* (still labelled) to try things before connecting.

## Quick start (demo only)

```bash
npm install
npm run dev            # http://localhost:3000 → "Open the demo workspace"
```

## Full setup (persistence, sign-in, Google)

Requirements: Node 20+, Docker (or any PostgreSQL 15+ with the `vector` extension).

```bash
npm install
npm run db:up          # PostgreSQL 17 + pgvector on localhost:5433 (docker compose)
cp .env.example .env.local
npm run secrets        # paste ENCRYPTION_KEY, SESSION_SECRET, CRON_SECRET into .env.local
npm run db:migrate     # creates tables, indexes, row-level security policies
npm run dev            # web app
npm run worker         # background jobs: sync, embeddings, AI summaries, action retries
```

Set `ALLOW_DEV_LOGIN=true` in `.env.local` to sign in with just an email locally. It is ignored when `NODE_ENV=production`.

### Google OAuth (Gmail + Calendar)

1. In Google Cloud Console, create an OAuth client of type **Web application**.
2. Add the authorized redirect URI `{APP_URL}/api/auth/google/callback`.
3. Enable the **Gmail API** and **Google Calendar API**.
4. Configure the OAuth consent screen with these scopes: `openid`, `email`, `profile`, `gmail.readonly`, `calendar.readonly`, plus `gmail.send` and `calendar.events` if you want approved actions to execute. Gmail scopes are *restricted*, so publishing beyond test users requires Google's verification.
5. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `APP_URL`.

Folio requests permissions incrementally:
- **Sign-in** asks for identity only.
- **Connecting** asks for read-only scopes.
- **Allow sending / creating events** asks for the corresponding write scope, only for that app, only when the user turns it on.

### Invite-only access

To restrict who can create an account:

```
ADMIN_EMAILS=you@example.com        # can sign in without a code and manage codes
REQUIRE_ACCESS_CODE=true            # new accounts need a code
DEMO_ENABLED=false                  # optional: hide the public demo
```

Admins get **Settings → Access codes**. Each code has a label, a number of uses, and an optional expiry. It's shown once when created (only a hash is stored) and can be revoked. New users enter the code on the welcome page, then continue with Google. The code is checked and consumed in the same transaction that creates their account. People who already have an account sign in without one. Revoking a code stops new sign-ups with it but doesn't remove accounts already created.

### AI and embeddings (optional)

- `ANTHROPIC_API_KEY` enables Claude (`claude-opus-5-5` by default, override with `FOLIO_AI_MODEL`) for dossier summaries, reply drafts and cited chat answers. Without it, Folio uses extractive summaries quoted from the records, template drafts, and chat that lists matching records. The UI always labels which engine produced the content.
- `VOYAGE_API_KEY` enables Voyage embeddings for semantic search. Without it, a local feature-hashing embedder is used, so nothing leaves the server.

### Background jobs in production

Run `npm run worker` as a long-lived process. On platforms without one, call `POST /api/jobs/run` every minute with `Authorization: Bearer $CRON_SECRET`.

## Scripts

| Command | |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run worker` | Background job worker |
| `npm run db:up` / `db:migrate` | Local database, migrations |
| `npm run secrets` | Generate secrets |
| `npm test` | Unit + database integration tests (Vitest). DB tests skip if `DATABASE_URL` is unset. |
| `npm run test:e2e` | Playwright journeys (desktop + mobile + axe accessibility). The live-mode test skips unless dev sign-in is enabled. |
| `npm run lint` / `typecheck` | ESLint, TypeScript |

## Project layout

```
src/app/(app)/…            authenticated pages (attention, inbox, calendar, briefing, assistant, approvals, clients, settings/*)
src/app/api/…              demo start, dossier, search, chat, Google OAuth, dev sign-in, cron job runner
src/app/actions.ts         server actions (all tenant-resolved and zod-validated)
src/lib/domain/types.ts    normalized data model
src/lib/ranking/           linking, signals, deterministic ranking + explanations
src/lib/ai/                engine interface, Claude engine, extractive fallback, embeddings, untrusted-content policy
src/lib/actions/           staged action lifecycle and executors (Gmail send, Calendar insert)
src/lib/connectors/        registry, client assignment, Google OAuth / sync / normalization
src/lib/data/              Repository interface; demo (in-memory) and Postgres implementations
src/lib/db/                Drizzle schema, pool, withTenant() RLS helper
src/lib/jobs/              Postgres job queue and handlers
drizzle/0001_init.sql      schema, pgvector, full-text search, RLS policies
scripts/                   worker, migrate, secrets
tests/                     unit, integration (Postgres), e2e (Playwright)
legacy-prototype/          the earlier static HTML prototype, kept for reference
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for design details.
