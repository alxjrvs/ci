# jrvs-works/ci

Shared CI from JRVS.works, the dev suite of a personal software factory, for its repos and friends (RANDSUM included): generic dev tooling any Bun repo can use, organised around three best practices. Anything specific to SRD.town sites lives in SRD-town/srdtown instead.

| Practice | Check | What it proves | Where it runs |
| --- | --- | --- | --- |
| **Tests and linting** | **Test** | `bun install --frozen-lockfile`, then the repo's own check command (default `bun run check`) | `test.yml` |
| | Workflow lint (optional) | actionlint and zizmor find nothing in `.github/` | `workflow-lint.yml` |
| **Audit** | **Audit** | `bun audit` finds no high or critical advisory that this change adds. Advisories already on main never block an unrelated PR; a weekly run reports everything as "Audit (full)" | `audit.yml`, `audit/` action |
| **Review** | **Review** | Every new commit carries a passing Claude review stamp for its exact diff | `review.yml`, `review/` action |

Around them: one [deploy](#deploy), a [red-main alert](#red-main-alert), a [Bun setup action](#bun-setup) and a [shared baseline config](#baseline-config).

## Adopt it

1. Copy [`examples/required.yml`](examples/required.yml) to `.github/workflows/required.yml`.
2. Add the stamp command: `bun add -d github:jrvs-works/ci#v1`.
3. In the branch ruleset for `main`, require `test / Test`, `audit / Audit` and `review / Review`.

## Deploy

Every site deploys the same way, and only after CI is green: [`deploy.yml`](.github/workflows/deploy.yml), called from a workflow on `workflow_run` (copy [`examples/deploy.yml`](examples/deploy.yml)).

- **Production:** CI passed on a push to main and the commit is still main's head. One deploy at a time per site, and a run overtaken while it queued cancels itself. With `paths`, a site in a monorepo deploys only when something since its last successful deploy touches it.
- **Previews:** off unless the caller sets `previews: true`, and then only for a same-repo PR with the `preview` label, once CI is green on its head.
- **Credentials:** loaded from the caller's 1Password Environment (`op-env/`), never stored in GitHub except the service account token. `worker-secrets` re-applies a Worker's runtime secrets from the same Environment (`worker-secrets/`). jrvs-works repos use the `jrvs-works-ci` Environment; SRD-town's repos use `srd-town-ci`.
- **After the deploy:** an optional `health-url` must answer, and an optional `release` prefix tags the commit `<prefix>YYYY.MM.DD` with a GitHub release.

With `paths`, give each site its own `environment`: the last deploy is looked up per environment. Re-running a Deploy run deploys whatever changed.

The workflow uses its own actions at `@v1`, so move the `v1` tag right after a change to them merges.

The build and deploy commands get `TARGET` (`production` or `preview`), `SHA`, `BRANCH` (main, or a preview's PR branch) and, for a preview, `PR`.

## Bun setup

`jrvs-works/ci/setup-bun@v1` sets up the repo's Bun (`.bun-version`, else `packageManager` in package.json), optionally Node, restores Bun's cache and runs `bun install --frozen-lockfile`. Inputs: `bun-version` (the fallback, default `latest`), `node-version`, `cache: 'false'`, `install: 'false'`, `working-directory`; output `bun-version`. Use it in a repo's own workflows instead of a local copy. Every repo keeps a `.bun-version`.

## Red-main alert

[`notify-red.yml`](.github/workflows/notify-red.yml) posts one Slack message when a watched workflow goes red on main, and nothing when it passes. Copy [`examples/notify-red.yml`](examples/notify-red.yml) and list the workflows to watch. The webhook is `SLACK_ALERTS_WEBHOOK_URL` in the repo's 1Password Environment; without it the job warns and stays green.

## Workflow lint

[`workflow-lint.yml`](.github/workflows/workflow-lint.yml) runs actionlint and zizmor over `.github/`. zizmor reads the repo's `.github/zizmor.yml`; the usual one pins every action by commit except this repo's, which follow `v1`:

```yaml
rules:
  unpinned-uses:
    config:
      policies:
        'jrvs-works/*': ref-pin
        '*': hash-pin
```

Copy [`examples/workflow-lint.yml`](examples/workflow-lint.yml): it runs in a workflow of its own, so a finding never turns CI red and holds back a deploy. It is optional: require it only once the repo is clean.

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

MIT. The scripts come from Kith's review and audit gates (jrvs-works/kith-town).
