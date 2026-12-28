# Primitives

Building blocks and code roots in Stancy Bot (`discord-bot-gwj`). Open this catalog before adding or changing code: reuse an existing primitive instead of creating a parallel one, and read every listed ADR before modifying a primitive.

When a PR adds or reshapes a primitive, or adds/supersedes an ADR, update this table in the same PR.

| Primitive | Code root(s) | Role | ADRs |
| --- | --- | --- | --- |
| Bot bootstrap & lifecycle | `src/bot.js`, `src/util/gracefulShutdown.js` | Client setup, config load, SQLite/handler wiring, clean SIGTERM/SIGINT shutdown | [0003](adr/0003-agent-defaults-to-no.md) |
| Slash command base & auto-discovery | `src/base/SlashCommand.js`, `src/handlers/discover.js`, `src/handlers/slashcommands.js` | Auto-discovers and registers `src/commands/slash/*.js` commands | [0002](adr/0002-pr-scope-and-approved-design.md), [0003](adr/0003-agent-defaults-to-no.md) |
| Event base & binder | `src/base/Event.js`, `src/base/EventTypes.js`, `src/handlers/events.js` | Auto-discovers and binds `src/events/*.js` listeners | [] |
| Interaction router | `src/handlers/interactionRouter.js` | Routes slash commands, autocomplete, buttons, select menus, and modals (`customId` prefix before `:`) | [0002](adr/0002-pr-scope-and-approved-design.md) |
| Permission ladder & QA unlock | `src/config.permissionLevels.js`, `src/util/permissions.js`, `src/util/qaUnlock.js` | Evaluates User → Bot Owner levels and temporary QA unlock state | [0003](adr/0003-agent-defaults-to-no.md) |
| SQLite key-value store & guild settings | `src/db/BunEnmap.js`, `src/db/dataDir.js`, `src/util/settings.js` | Persistent guild settings in `{dataDir}/settings.sqlite` | [0001](adr/0001-data-scope-changes-need-migration.md), [0003](adr/0003-agent-defaults-to-no.md) |
| On-demand voice (isolated sample feature) | `src/commands/slash/voiceCreate.js`, `src/events/voiceStateUpdate.js`, `src/util/onDemandVoice.js` | Self-contained voice channel creation, room record tracking (`voice-rooms.sqlite`), and cleanup; must not be imported by core `src/` | [0002](adr/0002-pr-scope-and-approved-design.md) |
| Logging & tracing | `src/util/logger.js`, `src/util/tracing.js` | Console/Bugsnag logging and optional OTLP tracing | [0003](adr/0003-agent-defaults-to-no.md) |
| Components V2 helpers | `src/util/discordV2.js` | Shared Discord Components V2 limits, safe text/line truncation, component counting, and `IsComponentsV2` flag detection | [] |
| Local verification & control CLI | `scripts/control-stancy.js`, `scripts/control/`, `scripts/control-fixtures/`, `scripts/verify.js` | Offline command replay, Feature Map sync, and single verify gate | [] |
