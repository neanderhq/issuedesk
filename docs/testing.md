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

5. `scripts/test-lists-and-windows.mjs` covers what the pages share: the icon, one
   row of filters, selecting all rows, changing a value where it stands (with the
   keyboard, on a phone, and put back when it could not be saved), the drawers with
   Back and direct links, pages seen before without a loader, motion and settings.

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

Account-mail unit tests cover both message kinds, text/HTML parity, long/Unicode
escaping and authenticated encryption boundaries. The built runtime captures the
actual SES payload through a controlled native-service fixture, with official
Firebase code redemption. CI also starts the built app with a mounted Preview
helper and checks that both actions submit the expected mail through the public
account-mail route. The full suite tests initial/resend and Admin/self-service triggers,
origin/identity/body validation, one-send concurrent/replay fencing, immutable
throttle retry after restart, uncertain code/send acknowledgements without replay,
definitive rejection, generic missing-account responses and explicit one-time
browser verification/reset actions. It captures images-free640/375px sender HTML.
These are controlled-provider checks. Managed hosted inbox receipt, safe redemption,
independent actors and restart still require a separate exact-source running-app
assessment; no test fixture is called real hosted delivery.

Phone controls share a44px minimum below the existing640px breakpoint, without
changing desktop density. Native pickers, compound labels and disclosures keep
their existing browser behavior. Template and project-update browser regressions
measure effective reachable, non-overlapping targets at375x812 and375x600,
including the dialog close action and label-delegated checkbox targets. They
retain keyboard, invalid-input, cancel/focus and persistence checks. Original fictional PNGs and geometry summaries remain in the ignored test
evidence directory for review; raw mail, credentials, traces and videos stay
private. Required CI runs the same production regressions.

## Labels and deleted issues

`scripts/test-labels.mjs` and `scripts/test-deleted-issues.mjs` run in a browser against the
seeded fixture and share `scripts/testing/browser-checks.mjs`. `CHECKS_ONLY=<part of a name>`
runs one check. The second one calls `/api/jobs` the way the platform's schedule does.
`tests/jobs.test.ts` checks how the schedule is created and kept, against a local stand-in.
Neither shows that the hosted schedule runs; that needs a published app.

## Company logo

`scripts/test-company-logo.mjs` uploads, replaces and removes the logo in a browser, and checks roles, refused
files, the menu and the invitation page. `scripts/test-invitation-mail.mjs` checks that the email shows it.
The logo has a public address, because an email or an invitation is read before anyone signs in.

## Your account

`scripts/test-own-account.mjs` changes a person's own name and picture in a browser, and checks refused files, that
only the workspace sees the picture, that the other places show both, and where Admins read the sending address.

## Text formatting

`tests/formatted-text.test.ts` opens and changes 90 old texts and checks that nothing else is
rewritten. `scripts/test-markdown-security.tsx` checks reading, opening in the editor and
pasting of unsafe content. `scripts/test-text-formatting.mjs` covers writing, the toolbar, old
texts, pasting, ticking by two people, pictures, clean words, both themes and phones in a browser.

## An issue, changed in place

`scripts/test-issue-drawer.mjs` changes every value of an issue by mouse, by keyboard and by
touch, measures that nothing moves between reading, pointing and changing, and covers files,
sub-issues, links, two people at once, archived issues, both themes and three widths.

## Search from anywhere

`scripts/test-inbox.mjs` checks the Inbox panel: beside the menu on any page, a press outside that still does its work, an issue on top of it, read and unread, every
way out, the address from emails and a phone.
`scripts/test-search.mjs` checks what the search finds, its order, the keyboard, waiting,
failure and phones, and times five searches over 2,000 issues with 6,000 comments.

## Notices and emails about work

`scripts/test-notice-mail.mjs` runs inside `verify-template.mjs`, with the controlled mail
service and schedule of `scripts/testing/account-mail-fixture.mjs`. It ages waiting notices in
the database instead of waiting, and calls the job itself. Hosted delivery stays a separate check.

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

`.neander/certify.mjs` runs without installed packages in the trusted certifier's
bare Node image. It uses the runner's scoped Mail.tm inbox and the public native
configuration to sign up through the official Identity Toolkit REST API, request
one app-owned verification email, receive its HTML/plain alternatives and redeem
its code. It then claims an empty company through the normal app endpoint, saves
and reads back an issue, signs out/in and checks the same Admin and saved result.
It emits database, auth and email receipts. No owner setup inputs, seeded account,
Admin API or provider-settings permission are required; `.neander/certify-inputs.json`
is empty. The runner owns removal of the fresh disposable project and native
bindings. Never run against a customer company or treat the focused probe as the
full two-person qualification. Tokens, passwords and received links stay private.

`scripts/test-certification-browser.mjs` runs the browser part of the probe
(`.neander/certify-browser.mjs`) against the built app inside `verify-template.mjs`,
in an empty workspace, so that a changed page cannot leave the probe behind.

`node --test scripts/test-certification-probe.mjs` executes the real probe with
controlled HTTP responses to check the complete request/receipt contract,
unverified denial, recipient matching, provider failure without send replay,
required HTML/plain alternatives and cleanup after a persistence failure. These
are probe regressions, not actual hosted certification. The ordinary pipeline
must certify and promote the exact new source before publication is claimed.
