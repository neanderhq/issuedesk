# Verification

Run `pnpm verify`. CI retains policy, source/build, built-runtime security,
dependency audit/review and CodeQL gates. Production verification uses the real
Docker image and a caller-owned disposable PostgreSQL database. Local native
standalone verification exercises the same suite; it is reported separately.

`DATABASE_URL` must equal an explicit `NEANDER_TEMPLATE_TEST_DATABASE_URL`.
The app origin must be loopback HTTP. Never use a customer database. The verifier
starts a uniquely named official Firebase Auth emulator and isolated tenant, and
consumes fictional verification/password-reset action codes through its official
API. It never sends real mail or provisions a cloud account. There is no application
mock-identity route or legacy password fallback.

## Fresh, upgraded and seeded app states

1. The verifier creates its own ephemeral PostgreSQL, applies migrations through0007,
   inserts a fictional company, then applies current migrations and retries them.
   Native identity
   checks against the built runtime retain profile IDs, roles, authors and issue data. They cover verified
   email binding once, changed/recreated provider subjects, foreign tenants,
   invalid/unverified tokens, origin/body limits, hash-only cookies, provider
   reset/replay, disabled/revoked users and process restart.
2. After cleaning only that owned company, concurrent first-admin claims must
   produce exactly one workspace/profile/membership. The normal company seed
   does not claim the workspace or create fictional data.
3. The built browser starts at `/`, creates/verifies a real fictional native
   identity, names an empty company/team, creates a project/issue at375px, invites
   a contributor and records that contributor’s first saved action. Both actors
   reopen it. Tests cover copied-link truthfulness, wrong/used/expired/revoked
   invitations, removed-member recovery, role/capacity boundaries and keyboard.
4. The core API smoke runs in that new company without seeded active cycles, so
   cycle closure/snapshots/carry-over are exercised rather than skipped. Existing
   attachment bytes/access, CSV, notifications, relations, filters, saved views,
   conflict and atomic issue-number assertions remain. The seeded fixture then
   exercises volume, issue dialogs, all core phone layouts and existing features.

The Product Launch sample is explicitly test-only. Its retry must preserve edits,
archival, template defaults, project update revisions and session/identity binding.
Actual server/container restarts establish persistence, independently of screenshots.

## Selected features and provider boundaries

Existing template and project-update API/browser tests retain invalid input,
conflicts, author/Admin/tenant boundaries, replacement/cancel, focused errors,
keyboard completion and measured375px layouts. GitHub uses the maintained Octokit
SDK and signature-checked/idempotent event handler. Its controlled HTTP fixture
validates signed App/installation authority, immutable repository binding,
replay/order, opt-in/once-only completion, stale/revoked/unlink and restart behavior.
Unconfigured is tested before configured fixture success.

These checks do not establish real GitHub installation/webhook delivery, a real
mailbox, Neander managed preview provisioning, a running deployment or catalog
publication. Each requires separate evidence; green app tests do not imply them.

## Evidence and commands

`pnpm test:production` runs `scripts/verify-template.mjs` with
`NEANDER_TEMPLATE_IMAGE`. For local iteration use `ISSUEDESK_TEST_RUNTIME=native`
after `pnpm build`, with the same explicit disposable database/origin. The verifier
owns its emulator, app process/container and controlled provider and stops them on
completion. It leaves caller-owned data and failure logs for inspection.
`ISSUEDESK_FEATURE_EVIDENCE` selects an ignored directory for original fictional
screenshots and raw browser recordings. Any shared walkthrough must be reviewed,
identify automation/test providers and show normal entry plus reopened persistence.

`scripts/smoke-auth.mjs` runs the complete managed-identity verification entry point;
it no longer authenticates through retired password APIs. For a running seeded
fixture, focused `test:features`, `test:feature-ui`, `test:github-runtime` and issue
experience commands use the official emulator’s native token/session exchange.
Historical foundation-generator examples under `.neander/blocks/better-auth/` are
unused and do not define the current runtime or acceptance.
