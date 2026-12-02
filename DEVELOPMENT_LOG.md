# Development log

## 2026-11-11 → 2026-11-13 · Session 1 — initial build

**Environment**
- Started in an empty clone of `agally27/belong` on branch `claude/kind-hamilton-jclph4`. The repository already
  existed, so none was created. The session was only permitted to push to that branch, so `main` was not created.
- The session runs in an ephemeral managed cloud container. It cannot create or name a persistent container, so
  **no container named `belong` exists**; GitHub is the source of truth. The worker restarted once mid-session;
  uncommitted work survived and was committed immediately afterwards.
- Tooling: Node 22, Next.js 16.4, React 19.3, Tailwind 4.3, Vitest 5, Playwright 1.63 (pre-installed), PostgreSQL 16 (local).

**Built**
- Portable schema (`db/migrations/0001_init.sql`, 29 tables); `Db` interface with SQLite and PostgreSQL drivers; migration runner.
- Topic taxonomy (50 topics), semantic matcher interface, pure three-dimension matching engine.
- Services: auth, profile, memory and intentions, signals, agent network and Live Connection Intelligence,
  introductions, messaging and connection assistant, safety, Circles, events, companion, subscriptions,
  account (notifications, graph, export, erasure, support), admin.
- AI layer: provider interface, rule-based simulated companion, Claude adapter (official SDK, structured outputs).
- Adapters: payments (mock + Stripe stub), email/push, embeddings, maps, storage.
- Demo seed: 13 fictional members with memories, intentions and signals; 5 Circles; 6 events; connections,
  a pending introduction, reports and a support ticket.
- UI: design system, public site (7 pages), sign-in/registration, 5-step onboarding, 22 member routes,
  11 admin routes, 4 API routes, error/not-found/loading states.
- Docs: this set, plus README, CONTRIBUTING, `.env.example`, deployment and database guides, CI workflow.

**Tests performed**
- `npm test`: 63 passed, 1 skipped (PostgreSQL, opt-in).
- `npm run test:pg` against local PostgreSQL 16: passed.
- `npm run lint`, `npm run typecheck`, `npm run build`: clean.
- `scripts/e2e.mjs` against a production build with a fresh database: 390 checks, 0 problems.
- Visual review of landing, Discover, companion and Circles screenshots.

**Bugs found and fixed**
- Onboarding: clicking "Continue" on step 4 also submitted the form (React reused the button element). Fixed with keys.
- New members got one notification per match (9 on joining). Now one summary notification per network run.
- Joining a Circle marked its earlier chat as unread. Now marked read at join.
- Build warning: runtime filesystem reads traced the whole project. Scoped with `turbopackIgnore` and `outputFileTracingIncludes`.
- Three `react-hooks/set-state-in-effect` lint errors replaced with derived state / event handlers.
- Single-button actions did not show success messages. They do now.

**Decisions** — D-001 to D-024 in `DECISIONS.md`.

**Commits**
- `4e224c1` Scaffold: schema, service layer, matching engine, AI adapters, demo seed and tests
- Design system, public site, auth, onboarding and core member pages
- Complete member app, admin console, API routes and browser journey test
- Component and PostgreSQL tests, CI, documentation and handover (this commit)

## 2026-11-14 · Session 1 (continued) — local matching, smarter engine, gatherings

**Built**
- `src/lib/geo`: bundled UK postcode-district lookup (2,848 districts, from github.com/academe/UK-Postcodes, derived from
  ONS/OS open data; BS3 cross-checked against postcodes.io), distance and vague distance bands.
- Migration `0002`: district, centre point, travel radius, open-to-online and availability on profiles; `gatherings`,
  `gathering_invites`; gathering conversations.
- Engine: distance filter and proximity boost, rarity weighting, social-style fit, availability overlap, friends-of-friends.
  Personality is no longer counted as a shared interest.
- New consents: `share_availability`, `mutual_connections`, `group_suggestions`. New flag: `gatherings`.
- `services/gatherings.ts` and `/gatherings`: companion-proposed get-togethers with opt-in, minimum size, group chat,
  reminders, lapse, drop-out handling and conversion to a Circle. Demo control for fictional invitees.
- Profile and onboarding: postcode district, travel radius, online option, usual free time.

**Tests** — `tests/local.test.ts` (18 new). Total 81 passed, 1 skipped. Browser run: 411 checks, 0 problems.
PostgreSQL run of the seeded journey re-verified with the new migration.

**Not done** — real calendar sync (needs provider credentials); venue suggestions (needs a places provider);
recurring gatherings other than via a Circle; licence confirmation for the bundled district data (owner to check).

## 2026-11-15 · Session 2 — admin tuning, feedback loop and learning

**Built**
- Admin → Matching: adjustable strengths for distance, rarity, social style, free time, friends of friends,
  learning from responses and after-meeting feedback.
- Admin → Gatherings: counts-only list with cancel (everyone invited is notified).
- Fixes: gathering times in UK local time (were an hour late in summer); gathering → Circle respects allowances.
- Migration `0003_feedback.sql`; `services/feedback.ts`: private "How did it go?" prompts on the dashboard,
  learned preferences from responses and feedback, "What your companion has learned from you" on Memories,
  feedback in data export, aggregate "How meetings went" in Admin → Analytics.

**Bug found and fixed in the browser run** — after answering a feedback question the card disappeared before the
thank-you could show; cards now stay on screen with the acknowledgement.

**Tests** — new `tests/admin-tuning.test.ts` (7) and `tests/feedback.test.ts` (5). Total 93 passed, 1 skipped;
PostgreSQL journey passes with all three migrations; browser run 421 checks, 0 problems.

**Later in session 2**
- Simulated companion negation handling (D-037).
- Host tools: remove a Circle member; edit or cancel an event (migration `0004_host_tools.sql`).
- Bug found and fixed: times picked in a date picker were read as UTC, so summer events were saved an hour late
  (`src/lib/time.ts`, D-040).
- Tests: 98 passed, 1 skipped; PostgreSQL journey passes with all four migrations; browser run 423 checks, 0 problems
  (now includes hosting, editing and cancelling an event, and the after-meeting feedback card).

**Matching ideas (owner asked for these before account/security work)**
- Life stages (migration `0005`): profile and onboarding choices, consent, signals, phrasing, adjustable weight.
- Reciprocity: `likelyYes()` in `services/feedback.ts`, adjustable "Both likely to say yes" factor.
- Bridges: `proposeBridges()` in `services/gatherings.ts`, run with every network run; side-aware confirmation;
  "Two Circles" presentation; seeded "Southville Dog Walkers" so Alex sees a bridge with Sunday Walkers.
- Fixes found by reviewing screenshots: double-booked gatherings (D-044), duplicate titles, pair wording in group titles.
- Tests: `tests/matching-ideas.test.ts` (14). Total 111 passed, 1 skipped; PostgreSQL with five migrations passes;
  browser run 429 checks, 0 problems.

**Account work**
- Email verification and password reset (migration `0006`, `services/verification.ts`), Resend adapter,
  `/forgot-password`, `/reset-password`, `/verify-email`, demo-only `/dev/outbox`, confirmation banner and Settings status.
- Bug found in the browser run: email links used the build-time URL; now `APP_URL` at runtime (D-047).
- Tests: `tests/verification.test.ts` (4). Total 115 passed, 1 skipped; PostgreSQL with six migrations passes;
  browser run 443 checks, 0 problems (now confirms email from the outbox and resets a password end to end).

**Security and scale**
- Strict nonce-based Content-Security-Policy (`src/proxy.ts`, D-048); verified in production and development modes.
- Conversation, Circle and event lists now use a fixed number of queries instead of several per row.
- Admin tables page 50 at a time with totals computed separately; conversations and notifications show the most
  recent first with "show earlier".
- Tests: `tests/paging.test.ts` (5). Total 120 passed, 1 skipped; PostgreSQL test now covers the batched and paged
  queries; browser run 446 checks, 0 problems.

**CI and accessibility**
- First GitHub Actions run with the browser journey passed (run 13: lint, typecheck, tests with PostgreSQL 16, build,
  journey in ~1.5 min).
- axe-core added to the browser test. First run found six serious issues (colour contrast on 40+ pages, an ARIA
  misuse, a colour-only link, graph link naming, nested interactive controls, unfocusable scroll regions); all fixed.
  Browser run: 446 checks, 0 problems, 0 serious/critical accessibility issues.
- Admin → Circles shows removals by hosts with repeat counts. Tests 121 passed, 1 skipped; CI run 16 (with
  accessibility checks) passed on GitHub.

## 2026-11-18 · Session 2 (continued) — Vercel readiness

- `vercel.json` (London region, daily network cron — Vercel's Hobby limit, checked against Vercel's docs).
- Demo mode now defaults off on Vercel production or with `DATABASE_URL` (D-051); clear error if `DATABASE_URL` is
  missing on Vercel; migrations safe under concurrent cold starts (D-052).
- `docs/DEPLOYMENT.md` rewritten as a Vercel + Supabase step-by-step.
- Tests: `tests/deploy-config.test.ts` (2); PostgreSQL test now runs four migrators at once. Total 123 passed, 1 skipped.
- **Not done:** no actual Vercel or Supabase deployment (needs the owner's accounts).

## 2026-11-21 · Optional notification emails

- Migration `0007`, `services/email-notifications.ts`, `/settings/notifications`, `/email/unsubscribe`,
  `POST /api/email/unsubscribe`; queued from `notify()`, sent via `after()` and by the scheduled run (with daily summaries).
- Admin overview shows the email status; data export includes email preferences and sent-email history.
- Tests: `tests/email.test.ts` (7); PostgreSQL test covers queue/claim/send/unsubscribe. Total 130 passed, 1 skipped.
  Browser run 458 checks, 0 problems (opt in, receive "You're connected" in the outbox, unsubscribe from the link).

## 2026-11-29 · Conversation-style signals

- New `conversation` social-style question (profile and onboarding pick it up from `PERSONALITY`); demo members have
  styles except Alex, so the companion's suggestion can be tried in the demo.
- Engine: conversation style as an ordered scale with its own reasons ("You both enjoy deep, meaningful
  conversation"); gatherings prefer a mix of deeper and lighter talkers.
- Companion: `detectConversationStyle()` (explicit statements only) and a `conversationStyle` field in the Claude
  output schema; proposal card in the chat; `approveStyleProposal` / `dismissStyleProposal` scoped to the member (D-056).
- Tests: `tests/conversation-style.test.ts` (6). Total 136 passed, 1 skipped. Browser run 460 checks, 0 problems
  (says "I hate small talk", approves, profile shows the style). No schema change, so no PostgreSQL re-run needed.

## 2026-11-29 · Bridges between informal friend groups

- `src/lib/matching/clusters.ts` (`friendClusters`, pure: triangle percolation); `consentedConnections()` in
  `services/signals.ts`; `proposeFriendBridges()` in `services/gatherings.ts`, run by the agent network after Circle
  bridges. Circle and friend bridges now share `createBridge()` (D-057).
- Gatherings page labels these "Two friend groups"; `GatheringView.bridge` gained a `kind`.
- Tests: `tests/friend-bridges.test.ts` (12). Total 148 passed, 1 skipped. Browser run 460 checks, 0 problems.
  The demo seed has no friend triangles, so the demo doesn't show one; no schema change, so no PostgreSQL re-run.
- Note: `pkill -f "next start"` doesn't stop the server process (it runs as `next-server`); use
  `pkill -f "next-server|next start"`, or the next browser run silently hits the old server.

## 2026-11-29 · Friend-group bridges in the demo

- Seed: three new fictional members (Owen, Lucy, Sam; BS3/BS4) connected to each other; Alex–Priya and
  Eleanor–Priya connections added. Alex now sees "You and your friends meet another group of friends nearby".
- Rule: no friend bridge between groups whose members share a Circle (D-058). Joint meet-ups prefer in-person ideas.
- Browser journey: checks the friend-group invite and that the other group stays unnamed; the feedback step now
  answers the card about Eleanor specifically (Alex is also asked about Priya).
- Tests 149 passed, 1 skipped. Browser run 462 checks, 0 problems.

## 2026-11-29 · Live messages

- `getMessagesSince()` in `services/messaging.ts`; `GET /api/conversations/[id]/messages`; `adapters/realtime.ts`;
  the conversation thread merges live messages with the page's own (D-059). `formatMessageTime()` in `lib/time.ts`.
- Tests: `tests/realtime.test.ts` (4). Total 153 passed, 1 skipped. Browser run 463 checks, 0 problems — Eleanor sends a
  message from a second browser and it appears in Alex's open conversation without a reload.

## 2026-11-29 · Sign-in throttling across instances

- Migration `0008_login_attempts.sql`; `login()` counts failures per hashed email and per network; `pruneLoginAttempts()`
  in the scheduled run; the login action passes the client address (D-060). Timing no longer reveals unknown emails.
- Tests: `tests/login-throttle.test.ts` (5). Total 158 passed, 1 skipped. PostgreSQL suite passed (applies 0008).
  Browser run 463 checks, 0 problems.
- CI run for this change failed in `tests/postgres.test.ts`: the concurrent-migration check assumed one instance
  applies every file, but the lock is per file, so instances may share the work (correct behaviour). The test now
  checks the real guarantee — each migration applied exactly once in total — and reads the list from `db/migrations`.

## 2026-12-02 · Two-step sign-in

- Migration `0009_two_step.sql`; `services/totp.ts` (RFC 6238/4226), `services/two-step.ts`; `login()` returns a challenge
  when two-step is on; `/login/two-step`; `/account/security` (QR code, setup key, recovery codes, switch off);
  linked from Settings and the admin sidebar (D-061).
- Found by the browser run: issuing recovery codes refreshed the page and swapped the form out before the codes were
  seen. Those actions no longer refresh; "I've saved them" reloads the page.
- Tests: `tests/two-step.test.ts` (8, including the RFC test vectors). Total 166 passed, 1 skipped. PostgreSQL suite
  passed. Browser run 471 checks, 0 problems (set up from the setup key, sign out, wrong code refused, sign in with a code).

## 2026-12-02 · Live unread counts

- `services/counts.ts` (`navCounts`, moved out of the member layout); `GET /api/unread`; `components/live-counts.tsx`
  in the member layout (D-062). `getRealtimeConfig()` gained `countsIntervalMs`.
- Browser run: Eleanor writes from a second browser while Alex is on the dashboard — Alex's Messages badge goes up
  without a reload — then in the open conversation. CI starts the server with `BELONG_COUNTS_POLL_SECONDS=5`.
- Tests 167 passed, 1 skipped. Browser run 472 checks, 0 problems.
