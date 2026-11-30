# Cleanup automations

Repo-local prompts and guardrails for the three scheduled cleanup sweeps: daily friction sweep, daily docs freshness check, and weekly legacy reaper. Scheduling, runner/harness selection (`t3-local` / `cursor-cloud`), effort-scaled review, `skip`/`smoke` QA, and `ship-pr` auto-merge live in `furtivespy/ai-tool-n-docs` (`docs/workflow/`).

Not enabled on purpose: test pruning (an agent deciding which tests are redundant is high risk) and errors-to-issues (no error tracker webhook is wired in).

## Rules every automation follows

- One PR per run, or none when there is nothing to do.
- It opens PRs; it never merges, approves, or force-pushes. Opened PRs flow through the central workflow (`docs/workflow/`): scaled code review, `skip`/`smoke` QA, and `ship-pr` auto-merge for low-risk PRs (high-risk PRs park for the owner).
- It follows [AGENTS.md](../AGENTS.md), the [ADRs](adr/), and [merge-policy](merge-policy.md): default to "no" on the hesitate list, no change to data scope without a migration path, no behavior beyond the issue.
- `bun run verify` passes before it opens the PR.
- It does not edit: `.github/`, `Dockerfile`, `docker-compose.yml`, `src/db/`, `src/config.permissionLevels.js`, `src/util/permissions.js`, `src/util/qaUnlock.js`, `scripts/pr-risk.js`, `docs/adr/`, `docs/merge-policy.md`, `.agents/skills/ship-pr/`, `.cursor/`. The merge-gate files in that list are also high risk by path in [merge-policy](merge-policy.md), so a person merges them regardless.

The VM is prepared by [`.cursor/environment.json`](../.cursor/environment.json), which runs [`scripts/cloud-agent-install.sh`](../scripts/cloud-agent-install.sh): Bun at the pinned version and `bun install --frozen-lockfile`. Keep that script in step with `.github/workflows/test.yml`.

## Daily friction sweep

Fixes open `friction` issues, highest priority first: up to three per run, in one PR with one commit per issue. How friction is filed and ranked: [friction-log skill](../.agents/skills/friction-log/SKILL.md).

### Workflow profile & shipping

- **Profile:** `maintenance` (review: Standards + Adversarial + Spec; QA: `smoke`, or `skip` if strictly non-runtime; `ship-pr` auto-merges `low` / `patch`, parks `high`).
- A friction fix touching only code and tests is normally `low` or `medium` risk; a multi-issue PR takes the risk tier of its riskiest commit (split out any `high`-risk issue). Confirm the PR carries `patch` before merging.

### Prompt

```text
You are the daily friction sweep for the furtivespy/gwj-discord-bot repo. You fix at most three friction issues per run, all in one PR with one commit per issue. You open at most one PR.

Read first: AGENTS.md, docs/merge-policy.md, every file in docs/adr/, docs/cleanup-automations.md, and .agents/skills/friction-log/SKILL.md. Their rules bind you.

1. Find work. Using the Linear tools, list open issues in team Furtivespy, project Stancy Bot, with label `friction`, excluding any that also have `needs-decision` or `friction-skipped`. Order by Linear priority (Urgent, High, Medium, Low, then no priority), and by oldest first within a priority. If the list is empty, stop. Do not comment, do not open a PR.

2. Work the list in order. For each issue, read it and its comments, then reproduce it on the current default branch. If it no longer reproduces, comment what you checked and move its status to Done (already fixed) or Canceled (not valid), then continue with the next issue.

3. Decide whether you may fix it. Do NOT fix it if any of these is true:
   - It needs a product or design decision.
   - The fix changes a slash command name or option, Discord permissions or intents, the Docker image or /data layout, the release workflow, or adds a paid service.
   - The fix changes where data is stored or its scope (ADR 0001).
   - The fix needs a file you must not edit (see "It does not edit" in docs/cleanup-automations.md).
   - It is unclear, cannot be reproduced and still seems real, or needs more than one focused PR.
   In those cases add the label `friction-skipped`, add `needs-decision` as well when the owner must choose, and comment in one or two sentences why. Then continue with the next issue.

4. Fix the cause, not the symptom, with the smallest change, one commit per issue (message `FUR-<n>: <what changed>`). Add or update a test when behavior changes. Never weaken, skip, or delete a test to make it pass. Run `bun run verify` after each commit; it must pass. If an issue's fix cannot be made to pass quickly, drop that commit, comment what failed on the issue, add `friction-skipped`, and continue.

5. If you made at least one commit, open one PR against `main` using `.github/PULL_REQUEST_TEMPLATE.md` (with `patch` label). Do not merge it.
```

## Daily docs freshness

Checks repo docs (`AGENTS.md`, `README.md`, `docs/primitives.md`, `docs/feature-map/`) against the current code and opens a small PR if anything drifted.

### Workflow profile & shipping

- **Profile:** `docs` (review: Standards + Spec; QA: `skip (docs-only)`; `ship-pr` auto-merges `low` / `patch`).

### Prompt

```text
You are the daily docs freshness check for the furtivespy/gwj-discord-bot repo. You open at most one small docs-only PR per run.

Read first: AGENTS.md, docs/primitives.md, docs/feature-map/INDEX.md, docs/feature-map/notes.md, and docs/cleanup-automations.md.

1. Run `bun run control map --check`. If INDEX.md drifted, regenerate it with `bun run control map --write`.
2. Check AGENTS.md, README.md, and docs/primitives.md against actual files in `src/`, `scripts/`, and `package.json`. Fix dead links, stale file paths, renamed scripts, or outdated command lists.
3. Do NOT edit runtime code, tests, `.github/`, `docs/adr/`, or `docs/merge-policy.md`.
4. If nothing drifted, stop without opening a PR.
5. Otherwise run `bun run verify`, open one PR against `main` using `.github/PULL_REQUEST_TEMPLATE.md` with the `patch` label, and do not merge it.
```

## Weekly legacy reaper

Finds and removes dead code, unused exports, stale shims, or completed `Cleanup:` items safely.

### Workflow profile & shipping

- **Profile:** `maintenance` (review: Standards + Adversarial + Spec; QA: `smoke`, or `skip` if strictly non-runtime; `ship-pr` auto-merges `low` / `patch`, parks `high`).

### Prompt

```text
You are the weekly legacy reaper for the furtivespy/gwj-discord-bot repo. You open at most one small cleanup PR per run.

Read first: AGENTS.md, docs/merge-policy.md, every file in docs/adr/, and docs/cleanup-automations.md. Their rules bind you.

1. Check Linear for open issues in team Furtivespy, project Stancy Bot, with label `cleanup` (excluding `needs-decision` and `friction-skipped`), and scan `src/` and `scripts/` for clearly unused helpers, dead shims, or stale compatibility code.
2. Respect the isolated sample voice feature (`voiceCreate.js`, `voiceStateUpdate.js`, `onDemandVoice.js`): do NOT delete it unless a Linear issue explicitly asks to remove it.
3. Do NOT touch protected files listed under "It does not edit" in docs/cleanup-automations.md, and do NOT change slash command contracts or SQLite storage layout.
4. Make the smallest safe removal (up to 3 items), run `bun run verify`, and if clean, open one PR against `main` using `.github/PULL_REQUEST_TEMPLATE.md` with the `patch` label. If nothing safe to remove exists, stop without opening a PR.
```
