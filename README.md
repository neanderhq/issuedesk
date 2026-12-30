# Neander Project & Issue Tracking

A team issue tracker for planning work across boards, projects and cycles.
Linear-inspired workflows with original Neander Project & Issue Tracking branding and fictional gallery data.

![Neander Project & Issue Tracking with fictional verification data](.neander/screenshots/board.png)

## Company first use

Neander Project & Issue Tracking targets **Neander**. Its Compose recipe declares managed PostgreSQL and
native authentication. Neander provides the database, environment-specific identity
tenant, public configuration and runtime identity. Company users do not create cloud
resources or supply Firebase keys.

Open the app’s normal URL. The first admin creates and verifies a managed account,
names the company workspace and chooses an issue prefix. The workspace starts empty:
create a project and issue, then invite a contributor from Members. Each deployment
has one shared company team, with Admin/Member roles and up to ten active members and
pending invitations combined. Everyone in that team can see its issues.

An invitation creates a seven-day, exact-email link. Neander Project & Issue Tracking emails it with the same
service as its account mail, shows whether the email was sent, and lets an Admin copy
the link or send it again. Where email is not set up, the Admin shares the link directly.
The recipient sees the intended workspace and role,
verifies the invited address, joins once and can work on issues. After confirming the address in another browser, an
ordinary sign-in offers the waiting invitation. Admins manage access and can request a private password reset email for a member;
removed members must be restored explicitly. Password recovery belongs to the managed
identity provider and does not restore workspace membership.

GitHub is optional and separately configured. Basic setup never requires it.

Neander Project & Issue Tracking renders its own verification and reset emails with matching HTML/plain
text. Neander supplies scoped native account codes and managed SES delivery;
the app never needs permission to change Firebase tenant settings. Email links
open an Neander Project & Issue Tracking confirmation page and require an explicit action. Sending is
reported as requested/accepted, not delivered. A lost provider acknowledgement
is not silently retried. Invitations remain manually shared links.

## Workflows

- Backlog, Board, List, My Issues, priorities, estimates and saved filters.
- Projects, milestones, cycles, sub-issues and blocking dependencies.
- Comments, notifications (Inbox and email), bounded attachments and CSV import/export.
- One formatted editor for descriptions, comments, templates and project updates, with
  checklists, tables and pictures ([how it works](docs/text-formatting.md)).
- Reusable issue templates with safe draft replacement.
- Project health notes with dated updates and retained revision history.
- GitHub PR links, signed/replay-safe events and explicit opt-in completion on merge.
  See [the integration contract](docs/github-integration.md). An unset connection
  stays visibly Unconfigured; controlled-provider tests do not establish live delivery.

Attachments remain in managed PostgreSQL (5 MiB/file, ten/issue); live updates use
polling. This release does not add billing, multiple/private teams or public guests.

## Neander project and template

Choose Neander Project & Issue Tracking in Neander’s starter templates. Template setup prepares source;
Publish is a separate owner action. A project starts from a pinned source version;
later library updates do not overwrite it. The existing central Neander publisher
verifies source, metadata and original fictional gallery assets. This repository adds
no independent publisher or hosting path.

The production seed is empty and preserves existing data. The Product Launch sample
(20 issues, labels, milestones and cycles) is an explicit disposable verification
fixture, never a preclaimed company account. Gallery captures use those fictional
fixtures. Provider/reference screenshots are not included in the application.

## Existing company upgrade

Migrations preserve app profile IDs, roles, issue authors and business data. Local
passwords and old cookies stop authenticating. An existing member creates/verifies a
managed account using the same email, then signs in. A verified email may bind an
unbound legacy profile once; subsequent access requires that exact tenant and provider
subject. Recreating a deleted provider identity does not automatically transfer a
bound profile. Admins cannot read or replace another person’s credentials.

## Development and verification

Stack: Next.js, React, TypeScript, Drizzle/PostgreSQL, Firebase browser/Admin SDKs,
dnd-kit and the delivered shadcn foundation with compatible Attio components.
Use Node **24.22.3**, pnpm **11.18.0**, and Python3 with PyYAML6.0.3.

```sh
pnpm install --frozen-lockfile
pnpm verify
```

[Development](docs/development.md) describes isolated verification fixtures.
[Testing](docs/testing.md) covers empty first use, historical migrations, provider
emulation, roles, real persistence and the built image. Local PostgreSQL and the
**official Firebase Auth emulator** are test infrastructure, not a supported
alternative launch or identity provider. No real cloud credentials are needed for
these checks. Never run them against a customer database.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `app/`, `components/` | Company entry, workspace pages and existing UI primitives |
| `server/` | Native identity validation, app sessions/roles and business logic |
| `drizzle/` | Versioned migrations, including legacy data preservation |
| `.neander/compose.yaml` | Native managed-service and migration declarations |
| `.neander/template.yaml` | Stable `linear` template ID, metadata and declared assets |
| `scripts/verify-template.mjs` | Real built-image qualification using disposable fixtures |

Use feature branches and PRs. Preserve required checks and maintainer review.
See [SECURITY.md](SECURITY.md) and [MIT license](LICENSE). Third-party components
retain their attribution. Originally built by Ibrahim on Neander.
