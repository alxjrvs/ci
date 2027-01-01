# alxjrvs/ci

Shared CI for JRVS.works projects and friends (RANDSUM included), part of the `jrvs-works` software factory: generic dev tooling any Bun repo can use, organised around three best practices. Anything specific to Kith.town sites lives in kith-town/kith-town instead.

| Practice | Check | What it proves | Where it runs |
| --- | --- | --- | --- |
| **Tests and linting** | **Test** | `bun install --frozen-lockfile`, then the repo's own check command (default `bun run check`) | `test.yml` |
| | Workflow lint (optional) | actionlint and zizmor find nothing in `.github/` | `workflow-lint.yml` |
| | PR title | The PR title is a conventional commit, so the squash commit is one | `pr-title.yml` |
| | Nightly | A slow suite (end-to-end tests) passes on main once a day; one issue stays open while it fails | `nightly.yml`, `nightly-report/` action |
| **Audit** | **Audit** | `bun audit` finds no high or critical advisory that this change adds. Advisories already on main never block an unrelated PR; a weekly run reports everything as "Audit (full)" | `audit.yml`, `audit/` action |
| | CodeQL | GitHub's security analysis finds nothing on the code (public repos) | `codeql.yml` |
| **Review** | **Review** | Every new commit carries a passing Claude review stamp for its exact diff | `review.yml`, `review/` action |

Every repo runs the same set: the three required checks, plus [PR title](#pr-title), [CodeQL](#codeql), a [red-main alert](#red-main-alert) and, where it has a slow suite, a [nightly run](#nightly). Around them: one [deploy](#deploy), a [Bun setup action](#bun-setup), a [Playwright preset](#playwright) and a [shared baseline config](#baseline-config).

## Adopt it

1. Copy [`examples/required.yml`](examples/required.yml) to `.github/workflows/required.yml`.
2. Add the stamp command: `bun add -d github:alxjrvs/ci#v1`.
3. In the branch ruleset for `main`, require `test / Test`, `audit / Audit` and `review / Review`.

## Deploy

Every site deploys the same way, and only after CI is green: [`deploy.yml`](.github/workflows/deploy.yml), called from a workflow on `workflow_run` (copy [`examples/deploy.yml`](examples/deploy.yml)).

- **Production:** CI passed on a push to main and the commit is still main's head. One deploy at a time per site, and a run overtaken while it queued cancels itself. With `paths`, a site in a monorepo deploys only when something since its last successful deploy touches it.
- **Staging:** with `staging-environment` set, a green main deploys there instead, and production deploys only by hand: Actions > the site's Deploy workflow > Run workflow, on main. It ships the commit staging last deployed successfully, so nothing reaches production that staging hasn't run. The `staging-*` inputs give staging its own URL, health check, keys and Worker secrets.
- **Previews:** off unless the caller sets `previews: true`, and then only for a same-repo PR with the `preview` label, once CI is green on its head.
- **Credentials:** loaded from the caller's 1Password Environment (`op-env/`), never stored in GitHub except the service account token. `worker-secrets` re-applies a Worker's runtime secrets from the same Environment, with cf where the repo has it (`worker-secrets/`). jrvs-works repos use the `jrvs-works-ci` Environment; kith-town's repos use `kith-town-ci`.
- **After the deploy:** an optional `health-url` must answer, and an optional `release` prefix tags the commit `<prefix>YYYY.MM.DD` with a GitHub release.

With `paths`, give each site its own `environment` and `staging-environment`: the last deploy is looked up per environment. Re-running a Deploy run deploys whatever changed.

The workflow uses its own actions at `@v1`, so move the `v1` tag right after a change to them merges.

The build and deploy commands get `TARGET` (`production`, `staging` or `preview`), `SHA`, `BRANCH` (main, or a preview's PR branch) and, for a preview, `PR`.

## Bun setup

`alxjrvs/ci/setup-bun@v1` sets up the repo's Bun (`.bun-version`, else `packageManager` in package.json), optionally Node, restores Bun's cache and runs `bun install --frozen-lockfile`. Inputs: `bun-version` (the fallback, default `latest`), `node-version`, `cache: 'false'`, `install: 'false'`, `working-directory`; output `bun-version`. Use it in a repo's own workflows instead of a local copy. Every repo keeps a `.bun-version`.

## Red-main alert

[`notify-red.yml`](.github/workflows/notify-red.yml) posts one message to Discord when a watched workflow goes red on main, and nothing when it passes. Copy [`examples/notify-red.yml`](examples/notify-red.yml) and list the workflows to watch. The webhook is `SLACK_ALERTS_WEBHOOK_URL` in the repo's 1Password Environment: a Discord webhook's URL with `/slack` at the end, as the message is in Slack's format (a Slack webhook works too); without it the job warns and stays green.

## PR title

[`pr-title.yml`](.github/workflows/pr-title.yml) fails a PR whose title is not a conventional commit (`type(scope): description`, `!` for a breaking change). Copy [`examples/pr-title.yml`](examples/pr-title.yml): it runs in a workflow of its own on `edited` too, so fixing the title in the UI turns it green. Inputs: `types` (space-separated) and `scope` (`optional`, `required` or `none`). Require `pr-title / PR title` on main.

## CodeQL

[`codeql.yml`](.github/workflows/codeql.yml) runs GitHub's CodeQL security queries (`security-extended`) over one language, `javascript-typescript` by default, and uploads the results to code scanning. Copy [`examples/codeql.yml`](examples/codeql.yml); call it once per language (`language: actions` covers the workflows). `config` takes a CodeQL config, such as a `paths-ignore` list. Code scanning is free on public repos only. To gate merges on findings, add a `code_scanning` rule for CodeQL to the main ruleset; then keep the `pull_request` trigger unfiltered, or PRs wait for results that never come.

## Nightly

[`nightly.yml`](.github/workflows/nightly.yml) runs one command, such as `bun run e2e`, on a schedule (copy [`examples/nightly.yml`](examples/nightly.yml)). `playwright: true` installs Chromium first; `artifact-path` uploads a report when it fails. While main fails, one issue labelled `nightly-failure` stays open and gets a comment each night; the next green run closes it. A repo whose nightly has several jobs of its own reports them with the action instead:

```yaml
  report:
    needs: [e2e, smoke]
    if: always() && !cancelled() && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      issues: write
    steps:
      - uses: alxjrvs/ci/nightly-report@v1
        with:
          results: ${{ toJSON(needs) }}
```

## Workflow lint

[`workflow-lint.yml`](.github/workflows/workflow-lint.yml) runs actionlint and zizmor over `.github/`. zizmor reads the repo's `.github/zizmor.yml`; the usual one pins every action by commit except this repo's, which follow `v1`:

```yaml
rules:
  unpinned-uses:
    config:
      policies:
        'alxjrvs/*': ref-pin
        '*': hash-pin
```

Copy [`examples/workflow-lint.yml`](examples/workflow-lint.yml): it runs in a workflow of its own, so a finding never turns CI red and holds back a deploy. It is optional: require it only once the repo is clean.

## Playwright

One preset for every site's browser tests, plus the screenshot and accessibility tools around it. `@playwright/test` and `axe-core` stay the repo's own (optional peers), so their versions are the repo's choice.

- **Config:** `sitePreset` from `jrvs-works-ci/playwright` sets what the suites share: specs are `e2e/*.e2e.ts`, a desktop and a Pixel 7 project, a flake fails CI (`failOnFlakyTests`), service workers blocked, CSP bypassed, the built site in CI and the dev server locally, `E2E_BASE_URL` for a deployed origin. `overrides` replaces any of it.

  ```ts
  import { defineConfig } from '@playwright/test'
  import { sitePreset } from 'jrvs-works-ci/playwright'
  export default defineConfig(sitePreset({ port: 4399, dev: 'bunx astro dev --port 4399', ci: 'bunx wrangler dev --port 4399' }))
  ```

- **Accessibility:** `jrvs-works-ci/playwright/axe` runs axe-core with WCAG 2.2 AA and best practice. `axeScan(page)` returns one line per violation; `scanPages({ browser, baseURL, pages })` opens each page at a desktop and as a Pixel 7 and returns `violations`, which a spec holds to `[]`. A scan that throws counts as a violation. `settled` waits for a site's own loading states.
- **`shot`:** `bunx shot /path --width phone|column|page` prints the path of a full-page PNG (in `.shots/`), for an agent with no browser preview. A site names its server once: `"shot": "shot --base http://localhost:4399 --serve 'bunx astro dev --port 4399'"`; shot reuses a server that answers, or starts that one and stops it after.
- **`gallery`:** `bunx gallery --pages gallery.json` shoots every listed page at 1440×900 and 390×844 and writes `index.html` beside them (`.gallery/`). Failed pages are listed first and the run exits 1.
- **Browser:** `jrvs-works-ci/playwright/browser` launches Playwright's Chromium, or the cloud sandbox's `/opt/pw-browsers/chromium` when that is not installed (`SHOT_CHROME_PATH` overrides both).
- **CI:** `alxjrvs/ci/playwright@v1` restores or installs the Chromium (`browser: shell` for specs, `full` for shot and gallery), cached per lockfile.

Keep `.shots/` and `.gallery/` in `.gitignore`.

## Baseline config

The package also ships the formatter and compiler settings every repo shares. A repo extends them and keeps its own choices (semicolons, trailing commas, extra strictness) on top:

```jsonc
// biome.json
{ "extends": ["jrvs-works-ci/biome"] }
// tsconfig.json
{ "extends": "jrvs-works-ci/tsconfig" }
```

The Biome base sets two-space indents, a 100-column line, LF endings and single quotes. The TypeScript base sets `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, bundler resolution and `noEmit`.

## The review stamp

The review runs on your own machine, never in CI with a token:

```bash
# in Claude Code, after committing
/code-review                  # fix findings until it passes
bun review-stamp stamp pass   # adds an Agent-Reviewed trailer to each new commit
git push
```

The stamp hashes each commit's changed lines, so editing a commit after its review breaks the stamp. Review it again and stamp again. A pure `git revert` needs no stamp. For a commit that reached main without a stamp, review it and then run `bun review-stamp vouch <sha>`.

The stamp proves that a passing review was recorded for that exact change. It can't prove the review was any good, and anyone with push rights can forge one. What it catches is "I forgot" and "it failed".

## Audit exceptions

To accept an advisory, list its ID in `.github/audit-allow.txt` with a `# reason`, and land that through a PR.

## Versions

Callers pin `@v1`. That tag moves forward for compatible changes, and a breaking change gets `v2`.

MIT. The scripts come from Kith's review and audit gates (alxjrvs/kith-town).
