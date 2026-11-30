---
name: control-stancy
description:
  Verify Stancy Bot changes locally without a Discord token. Use to check
  environment readiness, inspect or regenerate the slash-command Feature Map,
  and replay slash command / button fixtures through the real router and SQLite
  settings store.
---

# control-stancy

Entry point: `bun run control <command> [options] [--json]` (runs with `--no-env-file` so local `.env` cannot leak into verification).

## Commands

- `bun run control doctor` — check Bun version pin, `node_modules`, git hooks, Node 20+, and `.env` isolation.
- `bun run control map [command]` — list slash commands or show one command's source, permissions, tests, and seed/reach notes.
- `bun run control map --check` — fail if `docs/feature-map/INDEX.md` or `docs/feature-map/notes.md` drifted from `src/commands/slash/`.
- `bun run control map --write` — regenerate `docs/feature-map/INDEX.md` from `src/commands/slash/`.
- `bun run control execute <fixture.js> [--contains <text>]` — replay a fixture in `scripts/control-fixtures/` through the real interaction router, permission checks, and a temporary SQLite `settings.sqlite` store.

## When to use

- Run `bun run control doctor` at the start of a session if tests or lint behave unexpectedly.
- Run `bun run control execute scripts/control-fixtures/ping.js` (or a fixture covering your change) whenever you change slash commands, interaction routing, or guild settings.
- Run `bun run control map --write` and update `docs/feature-map/notes.md` whenever you add, rename, or remove a slash command or subcommand.
