# Development

IssueDesk launches on Neander with managed Neon and native Google Identity Platform
authentication. `.neander/compose.yaml` is authoritative; app-owned profiles, roles,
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

Generate new product schema changes with `pnpm exec drizzle-kit generate`, inspect
and commit SQL/history, then apply `.neander/migrate.mjs`. Preserve historical auth
tables needed for existing-data upgrades; do not regenerate them from a retired
password provider. Use the existing UI foundation, migrations and publisher contract.
Keep `.neander/template.yaml` metadata truthful; vendor assets never enter app source.

Open PRs with behavior and validation. Preserve required source, runtime/security,
dependency and review gates. Publication and merges require separate authorization.
