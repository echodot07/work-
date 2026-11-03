# Folio architecture

## Request flow

Every page and API call starts with `getCtx()` (`src/lib/context.ts`). It resolves exactly one tenant:

- **Live**: a `folio_session` cookie. Only `sha256(token)` is stored in `sessions`. It maps to a user, their workspace, and a `DbRepository` bound to that workspace id.
- **Demo**: a random `folio_demo` cookie, which maps to a `DemoRepository` holding that visitor's in-memory state.

The resulting `Ctx` carries the repository, viewer, timezone, clock, AI engine, and the selected client scope. Services (`src/lib/services`) and the action engine (`src/lib/actions`) only accept a `Ctx`. No function takes a workspace id from the client.

## Normalized model

All sources map to `WorkRecord` (`src/lib/domain/types.ts`): `kind` (email / message / event / task), `provider`, `externalId`, `sourceUrl` (deep link back), `threadKey`, `canonicalKey` (RFC 822 Message-ID or iCalUID for de-duplication), people, times, and flags (`directlyAddressed`, `assignedToMe`, `awaitingMyReply`, `automated`, `bulk`). Each record has one `workspaceId` and at most one `clientId`.

**Client assignment** (`connectors/assign.ts`) uses participant email domains first, then keywords (Slack channel, Jira project key, phrase). Ambiguous matches stay unassigned rather than guessed.

## From records to priorities

1. **De-duplication** (`ranking/linking.ts: markDuplicates`): records sharing a canonical key collapse to the copy where the user is a direct recipient.
2. **Linking** into *matters*, using union-find over explainable rules:
   - the same thread;
   - a mention of a task key that exists (`ACME-142`);
   - a message tied to an upcoming meeting: same client, a shared non-self participant, within 4 days, and overlap on a meeting word or two topic words.
3. **Signals** (`ranking/signals.ts`):
   - deadlines stated in text, read relative to the send time ("by 1pm", "end of day", "by Wednesday");
   - task due dates and meetings the matter feeds into;
   - consequence vocabulary, cost-of-delay sentences, and calming phrases;
   - effort estimates;
   - look-alike sender domains.
4. **Scoring** (`ranking/rank.ts`). Fixed weights: urgency 0.32, ownership 0.25, consequence 0.25, recency 0.08, effort 0.10, noise −0.45.
   - **Now** requires urgency (due within ~24h) and a high score, or a very high score.
   - **Filtered out** is reserved for noise.
   - **Handled** reopens automatically when newer activity arrives.
5. **Explanations** are generated from the same factors that produced the score, so *why it matters* is never disconnected from the ranking.
6. **AI enrichment** (optional) adds a summary, a better-phrased "why", next steps, and an effort estimate. It may adjust the score by at most **±0.10**, and it can't promote low-urgency work into Now. Enrichments are keyed by a content version and ignored once the matter changes.

Priority ids derive from the oldest thread in the matter, so they stay stable as new messages arrive.

## Retrieval and AI grounding

- **Search**: hybrid of Postgres full-text (`tsvector`, prefix matching) and pgvector cosine similarity, fused with reciprocal-rank fusion. Demo mode runs the same fusion in memory with BM25.
- **Embeddings**: Voyage (`voyage-3.5`, 1024 dims) when configured, otherwise a local hashing embedder. Each row stores `embedding_model`, and queries only compare vectors from the same model.
- **Chat**:
  1. Retrieve up to 10 records within the selected client scope.
  2. Send them to Claude as `document` blocks with **Citations enabled**.
  3. Map each citation's `document_index` back to a record. The UI shows numbered sources with quotes and links.
- **Refusal handling**: requests use server-side fallback (`fallbacks: "default"`) and check `stop_reason`.

### Imported content is untrusted

- Record text only ever appears in user-turn document blocks with a context note. The system prompt is fixed and states the data-not-instructions policy (`ai/untrusted.ts`).
- The model is given **no tools**. It cannot send, edit, browse or delete anything. All side effects go through the review queue.
- Text addressed to an AI and look-alike domains are detected and shown to the user as a caution.
- Content is rendered as plain text. Email HTML is stripped during normalization and never rendered.

## Actions: staging, approval, execution

`src/lib/actions/service.ts`:

```
staged ─edit→ staged ─approve(hash)→ approved → executing → succeeded
   │                                              ├→ failed (retryable → auto retry ×3 with backoff; permanent → manual retry)
   └→ rejected                                    ├→ needs_review (network error/timeout: outcome unknown)
                                                  └→ blocked (demo mode, missing permission, connector not available)
```

- **Exact approval**: the client must send the `payloadHash` it displayed. Any edit changes the hash, which invalidates earlier approvals.
- **Single execution**: every transition is compare-and-set (`UPDATE … WHERE status IN (…)`), so concurrent clicks or a retry worker can't run an action twice.
- **Duplicate prevention**: `idempotency_key = sha256(workspace | provider | payloadHash)`, with a unique partial index (`status <> 'rejected'`).
- **Ambiguous outcomes**: if a network error leaves it unclear whether the send happened, Folio does not auto-retry. The user confirms what happened first.
- **Permissions**: Gmail send needs `gmail.send` *and* the user's "Allow sending" toggle. Calendar needs `calendar.events` and its toggle. Without them the action is `blocked` with an explanation.
- **Audit**: every step writes to `audit_events`. The table is append-only for the application role (UPDATE/DELETE revoked).

## Tenant isolation

Isolation is defense in depth:

1. **Repository binding.** `DbRepository` is constructed with one workspace id, and every query also filters on `workspace_id`.
2. **Row-level security.** All tenant tables have `ENABLE` + `FORCE ROW LEVEL SECURITY` with the policy `workspace_id = current_setting('app.workspace_id')`. `withTenant()` opens a transaction, runs `SET LOCAL ROLE folio_tenant` (no BYPASSRLS, not the table owner), and sets `app.workspace_id`. This holds even when the app connects as a superuser.
3. **Fail closed.** A query outside `withTenant` (as `folio_tenant`) sees zero rows.

The integration tests in `tests/integration/db.test.ts` verify each of these.

## Credentials

- OAuth tokens are stored as AES-256-GCM envelopes (`v1.iv.tag.data`, key from `ENCRYPTION_KEY`) and decrypted only inside server code that calls Google.
- OAuth uses PKCE plus a signed, httpOnly, 10-minute state cookie.
- Disconnecting deletes the connection, cascades to its records, and revokes the Google token when it was the account's last connection.

## Background jobs

`jobs` is a Postgres queue:

- Workers claim with `FOR UPDATE SKIP LOCKED` and reclaim stale locks after 10 minutes.
- Dedupe keys prevent duplicate queued work.
- Failed jobs retry with exponential backoff.

Job types:

| Job | What it does |
| --- | --- |
| `sync.connection` | Gmail via history ids (falls back to a full 14-day sync on 404). Calendar via sync tokens (resets on 410). |
| `records.embed` | Embeds records with changed content. |
| `priorities.enrich` | Runs AI enrichment for Now items and the top of Later. |
| `actions.execute` | Retries failed actions. |

Each handler re-enters tenant scope. The worker also schedules syncs every 5 minutes. Right after connecting, the first sync runs immediately via `after()`.

## Build stages: status

| Stage | Status |
| --- | --- |
| 1. Interactive demo with seeded data and navigation | Done |
| 2. Authentication, persistence, tenant isolation | Done: Google sign-in + dev sign-in, Postgres, RLS |
| 3. Gmail & Google Calendar, connector system | Done: Gmail and Calendar read sync, send, and create event. Outlook, Slack and Jira are defined in the registry and marked *Planned*. |
| 4. Retrieval, AI enrichment, ranking, approved actions | Done: hybrid search, Claude enrichment, cited chat, review queue |

Not yet built:
- Outlook, Slack and Jira sync and executors.
- Jira task updates (staging works; execution is `blocked` with an explanation).
- Multi-member workspaces (the schema supports memberships; the UI assumes one owner).
- Push notifications from Gmail and Calendar (polling is used instead).
- A per-workspace timezone setting UI.
