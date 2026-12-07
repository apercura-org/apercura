# AGENTS.md

The guide for a coding agent, or anyone new, before working in this repository. It is short on
purpose and links to the documents that hold the detail: read them rather than guess.

## What this is

Apercura is a free, open-source (AGPL-3.0) directory of health practitioners and establishments
across European markets, each under its own path segment on one domain (`/fr`, `/de`, `/gb`, … 25
markets with an import today; [ADR 0002](./docs/adr/0002-multi-country.md)). Every page is built
from public sources whose licence allows it, with their attribution.

| Path                             | What it holds                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `apps/web`                       | Next.js app (App Router, next-intl, tRPC); messages in `apps/web/messages/`     |
| `packages/etl/src/sources/<cc>`  | One import per market (`etl:<cc>` in `package.json`), plus places and postcodes |
| `packages/etl/src/release-tasks` | The data operations a deploy needs (below)                                      |
| `packages/db`                    | Drizzle schema and SQL migrations (`packages/db/drizzle`), PostgreSQL + PostGIS |
| `packages/core`                  | Pure domain logic, unit-tested                                                  |
| `packages/ui`                    | Design system on Astryx: tokens, components ([DESIGN.md](./DESIGN.md))          |
| `packages/monitoring`            | Error reporting and its scrubber ([docs/monitoring.md](./docs/monitoring.md))   |

Setup is in the [README](./README.md#development) (Bun, Node.js, Docker Compose for PostGIS,
Mailpit and MinIO). The commands CI runs ([`ci.yml`](./.github/workflows/ci.yml)):

```sh
bun install --frozen-lockfile
bun run check            # Biome lint and format (check:write applies fixes); no Prettier, no ESLint
bun run typecheck
bun run test             # Vitest unit tests
bun run build
# ETL integration tests: destructive, on a throwaway database only
ETL_TEST_DATABASE_URL=postgres://…/apercura_test bun run --cwd packages/etl test
# End-to-end and accessibility (Playwright + axe) on a production build with the synthetic
# fixtures of every market imported; CI splits it in 6 shards (--shard=i/6)
bun run test:e2e
bun run --cwd apps/web lhci   # Lighthouse CI (Core Web Vitals, SEO, accessibility)
```

CI also applies the migrations twice to a fresh PostGIS (the second must be a no-op), dry-runs every
market's import on its fixtures, and builds and smoke-tests the Docker image. Fixtures are
synthetic: never commit real registry or patient data.

## Rules of the house

From [CONTRIBUTING.md](./CONTRIBUTING.md) and practice:

- **One issue, one branch, one PR.** Open or pick an issue first; branch `issue-<n>-<slug>`; the PR
  closes it (`Closes #<n>`). Keep PRs small.
- **English everywhere in the repository**: code, comments, docs, commits, branches, issues, PRs.
- **No hard-coded user-facing text.** It goes through next-intl, in every catalog of
  `apps/web/messages/` (`en.json` is the source; every other locale gets its translation).
- **Signed commits.** `main` accepts verified signatures only. Check with
  `git log --format='%h %G? %GS' -1` (`G` is a good signature); never disable signing.
- **No attribution to an AI assistant or tool** in commits, PRs, issues or docs, and no session
  links.
- **Never commit `.impeccable/`** (local review artefacts).
- **Accessibility: WCAG 2.2 AA** in both themes. axe must stay green on every page type, targets
  are at least 44 px ([DESIGN.md, Accessibility](./DESIGN.md#accessibility)).
- **Performance budgets.** First-load JavaScript per page is capped in
  [`apps/web/e2e/performance.spec.ts`](./apps/web/e2e/performance.spec.ts); Lighthouse CI checks
  the Core Web Vitals.
- **UI follows [DESIGN.md](./DESIGN.md)**; tokens come from the theme, never copied.
- **e2e locators by role.** `getByRole("combobox", { name: "Où ?" })`, not by label or text: the
  "Où ?" combobox and its listbox share the name.
- **Database changes**: a migration in `packages/db/drizzle` (`bun run db:generate` from the
  schema, or hand-written SQL), numbered after `origin/main`'s latest; rebase and renumber if
  another PR took the number. A new directory table is invisible to `apercura_etl` until a
  migration grants it ([Database roles](./docs/data-import.md#database-roles)).

## Data and production: the things that bite

**Nobody has a shell on production**, nor can read its database or logs. It runs `migrate` once per
deploy, then the scheduler.

### Release tasks

Data changes reach production only through **release tasks**: one file each in
[`packages/etl/src/release-tasks/`](./packages/etl/src/release-tasks/README.md), run in file order
by the scheduler every 15 minutes
([docs/data-import.md, "Release tasks"](./docs/data-import.md#release-tasks)).

- File `<issue on 4 digits>-<id>.ts` (`0386-386-es-reimport.ts` for `386-es-reimport`). **Append
  only**: never rename, renumber, edit or remove a task; to run something again, add a new id.
- `markets` is for **re-imports only**; a skip is final, so a market's first import never has it.
- `--force` when the change is in the code, not the files (an unchanged file is skipped).
- `approve: { maxModified }` (or `maxUnpublished`) **only for a block measured in a real dry run**,
  set at about twice the measure.
- A **blocked** task is never retried: add a new task id with a bound that fits. Three failures
  give a task up. `after` skips a task whose prerequisite was blocked or given up.

### Circuit breakers

An import rolls back and is `blocked` when more than **10% of pages would be modified** or more
than **1% unpublished** (plus per-list guards). Measure before you ship:

- a **real dry run as the restricted import role** (`apercura_etl`, `?role=apercura_etl` in the
  database URL), on **production-like data**;
- a fresh local baseline can hide churn: Catalonia's re-import measured 0.07% locally and 12.18% in
  production, which carried a day of other changes on top (#386);
- a source changing its format can trip it: the UK CQC's phones without their leading zero changed
  42% of pages (#364).

### The import role

`apercura_etl` may not update protected columns (`practitioners.slug`, `claim_status`, …) nor
maintain the tables it writes. Use the `SECURITY DEFINER` helpers
`directory.follow_renamed_slugs` and `directory.analyze_import_tables` (#343, #345). Production runs
every import as this role; the integration tests run as superuser, so test a new write as
`apercura_etl` ([Database roles](./docs/data-import.md#database-roles)).

### Production's import state is public

`GET /api/status/imports` (#385) lists every attempted release task (state, attempts, exit code,
the blocking guard and its measure) and each market's last run (failed guards, lists left out).
**Read it before guessing**
([Reading production's state](./docs/data-import.md#reading-productions-state),
[monitoring](./docs/monitoring.md#the-imports-status)):

```sh
curl -s https://apercura.org/api/status/imports | jq '.releaseTasks[] | select(.state != "succeeded" and .state != "skipped")'
```

### Deploys

CI green on a push to `main` triggers [`deploy.yml`](./.github/workflows/deploy.yml), which asks
Coolify to deploy the head of `main` and checks `/api/health`. By hand:
`gh workflow run deploy.yml --ref main` (only if CI passed on that head). Coolify builds the image
on the production server itself (about 20 minutes): a build during a heavy import has caused a short
outage. Details: [docs/deploy-vps.md, "Deploys gated on CI"](./docs/deploy-vps.md#deploys-gated-on-ci).

### Licences and data requests

- Every source's licence and attribution is recorded: on the market's data page, in
  [docs/data-import.md](./docs/data-import.md) and in [ADR 0002](./docs/adr/0002-multi-country.md).
  **Do not import a source without a stated basis for re-use.** Document the public source,
  confirmed re-use basis, attribution, allowed fields and limits in ADR 0002 and the market's
  documentation before writing the import. Keep the original grant and correspondence private.
- Where a licence is not stated (Catalonia's lists: "not stated, under review"), say so honestly on
  the data pages; never call it an open licence.
- **Private intake, public implementation.** Publisher replies, administrative follow-up, drafts,
  deadlines, contact details, request identifiers, written agreements and raw files belong in
  the organisation's **private** repository `apercura-org/apercura-data`, not here or in public
  issues/PRs. Read its `AGENTS.md` and update `requests/replies.md` when the user provides a
  response; record its actual decision and next prerequisite, not assumed permission. Archive
  raw files with provenance; never commit real registry records or personal data here.
- The public [data-requests documentation](./docs/data-requests/README.md) is a historical source
  study and set of generic templates, not the live administrative tracker. Open a public
  implementation issue only when the source is genuinely usable; publish only its technical
  source and re-use facts, not the correspondence. If a permission cannot be safely summarized
  publicly, clarify its conditions before implementation.
- **No correspondence by default:** do not send emails, reminders, letters or forms unless the
  user explicitly authorizes that particular action. Preparing and recording a request is not
  permission to send it. Do not invent legal entity details or licence terms.
- Production cannot read the private data repository yet (it needs a read token configured in
  the hosting platform).

## Where things stand (December 2026)

For the actual coverage of named physicians, distinct from establishment pages, see
[the coverage audit](./docs/doctor-coverage.md).

Open:

- [#388](https://github.com/apercura-org/apercura/issues/388) Switzerland: practitioner pages from
  Refdata's Partner-refdatabase, under its written agreement of 4 December 2026. Credit Refdata and
  do not alter the reference data.
- [#389](https://github.com/apercura-org/apercura/issues/389) Switzerland: hospitals from the
  FOPH's 2024 figures, now that the FOPH allows re-use.
- [#390](https://github.com/apercura-org/apercura/issues/390) Lists left out of production runs:
  Estonian pharmacies, Lombardy and Piedmont, Ireland's HSE layers.
- [#391](https://github.com/apercura-org/apercura/issues/391) Sweden: Stockholm's file, and a
  national source (Inera / 1177).
- [#392](https://github.com/apercura-org/apercura/issues/392) The import date shown is not refreshed
  after a successful re-import.

Recently shipped:

- Postcode search in every market (#367, #379).
- France: practitioners placed at their Ameli practice address (#371).
- Slovenia: doctors at their real practice locations (#373).
- Spain: Catalonia's care homes and phones (#375), its re-import approved within 25% (#386, #387).
- Germany: practices from OpenStreetMap, under the ODbL with an export (#377).
- UK: CQC phones read without their leading zero (#365).
- CI: Chromium installed without apt (#381).
- The public import status route (#385).

Blocked outside the code:

- Geneva's SITG refuses the production server's address. A letter has been sent; meanwhile the three
  Geneva lists are switched off with `ETL_CH_SCHEDULE_ARGS`
  ([how](./docs/data-import.md#genevas-lists-from-the-production-server)).
- Error tracking (Bugsink) is not deployed yet ([docs/monitoring.md](./docs/monitoring.md#error-tracking)).

## Working method

- Small PRs, one issue each.
- For a production problem, read `/api/status/imports` first, then build a faithful local
  reproduction: production-like data, run as `apercura_etl`.
- Never weaken a circuit breaker to get a run through. Measure, then approve within a bound.
- Keep the search working without JavaScript: the plain GET form must still submit.
- Check every page you touch in both themes, light and dark.
