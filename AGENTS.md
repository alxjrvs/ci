# AGENTS.md

Shared CI for JRVS.works projects (part of the `jrvs-works` org, the owner's personal software factory), organised around Tests/linting, Audit and Review: reusable workflows (`.github/workflows/`), composite actions (`review/`, `audit/`, `setup-bun/`, `op-env/`, `worker-secrets/`, `nightly-report/`), the baseline Biome and TypeScript config (`config/`) and the zero-dependency scripts they run (`bin/`).

- Generic tooling only: anything any Bun repo could use. Kith.town-specific pieces belong in kith-town/kith-town.
- The scripts run under Node >= 20 and Bun, with no dependencies. Keep it that way: they run from other repos' runners and from `node_modules`.
- Callers pin `@v1`. A compatible change moves the `v1` tag after it merges. Anything that changes a check's name, inputs or verdict for unchanged code is a breaking change, so it goes to `v2`.
- Never add a model call or a secret to Review. The review runs on the author's machine, and CI only verifies the stamp.
- `bun test` runs the stamp tests against throwaway git repos.
- Squash-merge only, conventional-commit titles.
