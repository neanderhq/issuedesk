# Development

Neander Project & Issue Tracking launches on Neander with managed Neon and native Google Identity Platform
authentication and managed SES email. `.neander/compose.yaml` is authoritative; app-owned profiles, roles,
invitations and sessions stay in PostgreSQL. No user-supplied Firebase project or
independent hosting/provider path is supported.

Use Node24.22.3 and pnpm11.18.0 from `mise.toml`. Install with
`pnpm install --frozen-lockfile`; Python3 and PyYAML6.0.3 are needed for contract checks.
Read the relevant installed Next.js guide before route, auth or rendering changes.

| Command | Purpose |
| --- | --- |
| `pnpm check` | TypeScript |
| `pnpm test` | Unit and recipe regressions |
| `pnpm test:policy` | Repository/workflow/runtime-pin contract |
| `pnpm build` | Production build without cloud credentials |
| `pnpm verify` | Required source checks and build |
| `pnpm test:production` | Built Docker runtime, native identity emulator, empty/seeded/upgrade regressions |

For local verification, provide an **owned disposable PostgreSQL** database in both
`DATABASE_URL` and `NEANDER_TEMPLATE_TEST_DATABASE_URL` and a free loopback origin in
`ISSUEDESK_APP_URL`. Do not reuse a customer database. Apply committed migrations,
build, then run:

```sh
ISSUEDESK_TEST_RUNTIME=native node --env-file=.env.local scripts/verify-template.mjs
```

This starts the official Auth emulator with a unique project/tenant and free ports,
then the real standalone build. It consumes fictional verification/reset action
codes through the emulator, exercises company first use, existing profile migration,
roles, seeded workflows and controlled GitHub behavior, and restarts the actual
server. The Docker default requires `NEANDER_TEMPLATE_IMAGE` and runs the same flows
inside that image. The verifier prepares the previous schema through migration0007 with a
populated fictional company in an owned ephemeral PostgreSQL before applying current
migrations. The separate
`prepare-upgrade-test.mjs` requires a completely empty disposable database.

The verifier stops its own server/emulator/provider. Test data remains in the
caller-owned disposable database; delete only that owned database/volume afterward.
Use unique Compose projects/container names and ports on a shared workstation.
Set `ISSUEDESK_FEATURE_EVIDENCE` to an ignored directory for captures and raw video.
Never commit environment files, provider action codes, keys or profiles.

To iterate on the normal Neander preview, use its managed project tools. Missing
preview bindings are platform errors to report, not a reason to copy published
credentials into a preview. Native auth configuration must be present; absence gives
a visible Unconfigured response. Emulator flags require a loopback app, explicit
disposable database and a `demo-issuedesk-` project; production has no emulator
requirements. The existing `.neander/blocks/better-auth/` files are unused historical
foundation-generator examples, not this application’s auth or setup instructions.

Scheduled work: `.neander/compose.yaml` declares the `scheduling` service and the function in
`lambda/jobs.mjs`. It calls `/api/jobs` every five minutes, which does the work in
`server/jobs.ts`. The app creates the schedule itself the first time something needs it.
Without the platform's scheduling settings, as in a local copy, nothing runs on its own.

Emails about work: `server/notices.ts` writes one notice per person for each action and marks it
when that person wants an email. The job in `server/notice-mail.ts` sends what has waited for two
minutes, one email per person. It needs the included email service and the schedule. Without
either, nothing is marked and the Inbox has everything.

Generate new product schema changes with `pnpm exec drizzle-kit generate`, inspect
and commit SQL/history, then apply `.neander/migrate.mjs`. Preserve historical auth
tables needed for existing-data upgrades; do not regenerate them from a retired
password provider. Use the existing UI foundation, migrations and publisher contract.
Keep `.neander/template.yaml` metadata truthful; vendor assets never enter app source.

Open PRs with behavior and validation. Preserve required source, runtime/security,
dependency and review gates. Publication and merges require separate authorization.

## Native account email

`server/account-links.ts` requests verification and reset codes. Published apps
use `NEANDER_AUTH_CREDENTIAL_MODE=app-pass` and read the mounted starting key at
`NEANDER_STARTING_KEY_FILE`. The provisioned account-link endpoint must match
the configured HTTPS runtime origin. Shared Preview uses the mounted
`NEANDER_PREVIEW_ACCOUNT_LINK_HELPER` when the published endpoint is absent.
Browser credentials and explicit code redemption stay in the Firebase SDK.

`server/account-mail-template.ts` owns branded HTML and matching plain text.
`server/account-mail.ts` sends it through the maintained SESv2 SDK, using native
temporary runtime credentials, `AWS_REGION`, `AWS_SES_CONFIGURATION_SET` and
`NEANDER_EMAIL_FROM`. Compose declares auth/email and generated
`ISSUEDESK_MAIL_SECRET`; company users supply no cloud resources or credentials.
Each UUID request binds one tenant/purpose/recipient/origin. The database fences
concurrent sends and stores immutable AES-GCM-encrypted retry payloads. Acceptance,
definitive rejection and uncertain issuance/submission are separate states. Only
definitive throttling permits a bounded retry of the same payload; no uncertain
write is automatically replayed. Retry is driven by an explicit request, without
a new worker/scheduler. Completed or uncertain attempts clear private bodies.

`scripts/testing/account-mail-fixture.mjs` exercises the native account-code and
SES protocols only within the existing official Auth emulator/disposable database
guard. It is not an application fallback or evidence of hosted delivery. Keep raw
payloads/action codes private; commit only reviewed, redacted fictional captures.

## User interface

- **Design path:** existing design. Neander Project & Issue Tracking keeps its recorded framework,
  Attio data workspace framework `attio@2.0.0` (`reference-pilot`), on the
  shadcn foundation `1.0.0`. The pack is vendored at
  `src/neander-design-pack/attio/2.0.0/` and recorded in `.neander/design-packs/`.
- **Main job:** plan and track a team's issues, projects and cycles.
- **Shell:** `app/(workspace)/layout.tsx` keeps the side menu and header
  mounted while pages change. `components/app-shell.tsx`, `app/standard.css`,
  `app/motion.css`, `components/motion.tsx` and `components/theme.ts` are shared
  between templates: change them only to add something they lack.
- **Menu and breadcrumbs:** both come from `components/navigation.ts`. Add a new
  page there. A page for one record names itself with `useRecordPlace`.
- **Tokens:** Attio's `--at-*` tokens alias the shared project tokens and set
  no fonts, colors or radius of their own. `app/standard.css` gives the colors
  for light and dark, the typeface and the radius; it loads last.
  `app/globals.css` adds the few the app needs on top, such as `--product-mark`.
- **Overrides:** page titles are 24px and no text is under 12px. On phones,
  every control has a 44px touch area. These live in `app/globals.css`; the
  pack's own files stay unchanged.
