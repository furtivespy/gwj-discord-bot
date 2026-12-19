# Feature Map Notes

Hand-written seed-and-reach notes for every slash command in Stancy Bot. Keep one `## /<name>` section per command in `src/commands/slash/` with `- Seed:` and `- Reach:` lines (`bun run control map --check` enforces sync).

## /ping

- Seed: No persisted state required.
- Reach: Run `/ping` in any channel (or replay via `bun run control execute scripts/control-fixtures/ping.js`).

## /settings

- Seed: Default guild settings are ensured automatically in `{dataDir}/settings.sqlite`.
- Reach: By default Discord shows `/settings` only to members with the Administrator permission (`defaultMemberPermissions`). After it is visible, the bot allows Administrator or higher: the guild `adminRole` (default name `Administrator`), Server Owner, or Bot Owner. `QA_UNLOCK_ADMIN_COMMANDS=1` is QA/dev only: it registers the command without Discord's Administrator gate and skips the runtime Administrator check so a non-admin test account can see and run it.

## /status

- Seed: No persisted state required.
- Reach: Run `/status` in any channel to view version, uptime, and server count.

## /voice-create

- Seed: Isolated sample feature; in a live guild, create an `on-demand voice` category (or configure `FALLBACK_PARENT_ID`).
- Reach: Run `/voice-create` in a guild channel to create a temporary voice channel; empty channels clean up via `src/events/voiceStateUpdate.js`.
