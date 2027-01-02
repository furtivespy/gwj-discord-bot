import { describe, expect, test } from "bun:test";
import { Collection, ComponentType, MessageFlags } from "discord.js";
import permLevels from "../src/config.permissionLevels.js";
import {
  BUTTON_ERROR,
  COMMAND_ERROR,
  MODAL_ERROR,
  SELECT_ERROR,
  buildErrorReplyPayload,
  commandNameFromCustomId,
  findCommandByCustomId,
  routeInteraction,
} from "../src/handlers/interactionRouter.js";
import {
  MAX_V2_COMPONENTS,
  MAX_V2_TEXT_CHARS,
  countV2Components,
  countV2TextDisplayChars,
  hasComponentsV2Flag,
  toPlainComponent,
  walkV2Components,
} from "../src/util/discordV2.js";
import { buildLevelCache, permlevel } from "../src/util/permissions.js";
import { DEFAULT_SETTINGS } from "../src/util/settings.js";

function extractV2Text(payload) {
  const parts = [];
  walkV2Components(payload?.components, (comp) => {
    if (comp.type === ComponentType.TextDisplay && typeof comp.content === "string") {
      parts.push(comp.content);
    }
  });
  return parts.join("\n");
}

function expectV2ErrorContainer(payload, { ephemeral = true } = {}) {
  expect(payload.content).toBeUndefined();
  expect(payload.embeds).toBeUndefined();
  expect(hasComponentsV2Flag(payload)).toBe(true);
  expect(payload.flags).toBe(
    ephemeral
      ? MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      : MessageFlags.IsComponentsV2
  );
  expect(Array.isArray(payload.components)).toBe(true);
  expect(payload.components).toHaveLength(1);
  expect(toPlainComponent(payload.components[0]).type).toBe(ComponentType.Container);
  expect(countV2Components(payload.components)).toBeLessThanOrEqual(MAX_V2_COMPONENTS);
  expect(countV2TextDisplayChars(payload.components)).toBeLessThanOrEqual(
    MAX_V2_TEXT_CHARS
  );
  return extractV2Text(payload);
}

function silentLogger() {
  const timing = [];
  const errors = [];
  return {
    timing,
    errors,
    info() {},
    warn() {},
    debug() {},
    cmd() {},
    ready() {},
    time(line) {
      timing.push(line);
    },
    error(err) {
      errors.push(err);
    },
  };
}

function baseInteraction(overrides = {}) {
  return {
    isCommand: () => false,
    isChatInputCommand: () => false,
    isAutocomplete: () => false,
    isButton: () => false,
    isAnySelectMenu: () => false,
    isModalSubmit: () => false,
    deferred: false,
    replied: false,
    createdTimestamp: Date.now() - 12,
    commandName: undefined,
    customId: undefined,
    options: { getSubcommand: () => null },
    user: { id: "user-1" },
    guildId: "guild-1",
    reply: async () => {},
    deferReply: async () => {},
    editReply: async () => {},
    ...overrides,
  };
}

function clientWithCommands(commands, logger = silentLogger(), extras = {}) {
  const collection = new Collection();
  for (const [name, command] of Object.entries(commands)) {
    collection.set(name, command);
  }
  return { slash_commands: collection, logger, ...extras };
}

function permissionClient(commands, logger = silentLogger(), guildStore = {}) {
  const levelCache = buildLevelCache(permLevels);
  return clientWithCommands(commands, logger, {
    permLevels,
    levelCache,
    permlevel(context) {
      return permlevel(permLevels, context);
    },
    getSettings(guild) {
      const id = guild?.id ?? guild;
      return { ...DEFAULT_SETTINGS, ...(guildStore[id] || {}) };
    },
  });
}

function memberWithRoles(roleIds = []) {
  return {
    roles: {
      cache: { has: (id) => roleIds.includes(id) },
      has: (id) => roleIds.includes(id),
    },
  };
}

function guildWithRoles(roles = [{ id: "role-mod", name: "Moderator" }]) {
  return {
    id: "guild-1",
    ownerId: "owner-1",
    roles: {
      cache: {
        find: (predicate) => roles.find(predicate),
      },
    },
  };
}

describe("customId prefix routing", () => {
  test("uses the segment before the first colon as the command name", () => {
    expect(commandNameFromCustomId("ping:again")).toBe("ping");
    expect(commandNameFromCustomId("drop:in:123")).toBe("drop");
    expect(commandNameFromCustomId("voice-create")).toBe("voice-create");
  });

  test("finds the owning command by customId prefix", () => {
    const commands = new Collection();
    const ping = { name: "ping" };
    const drop = { name: "drop" };
    commands.set("ping", ping);
    commands.set("drop", drop);

    expect(findCommandByCustomId(commands, "ping:again")).toBe(ping);
    expect(findCommandByCustomId(commands, "drop:in")).toBe(drop);
    expect(findCommandByCustomId(commands, "unknown:x")).toBeNull();
  });
});

describe("interaction router", () => {
  test("routes slash commands and logs handler timing", async () => {
    const executed = [];
    const logger = silentLogger();
    const client = clientWithCommands(
      {
        ping: {
          async execute(interaction) {
            executed.push(interaction.commandName);
          },
        },
      },
      logger
    );

    const result = await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "ping",
      })
    );

    expect(result.handled).toBe(true);
    expect(executed).toEqual(["ping"]);
    expect(logger.timing[0]).toMatch(/^Slash \/ping \| inbound \d+ms \| handler \d+ms$/);
  });

  test("routes autocomplete to the command", async () => {
    const seen = [];
    const client = clientWithCommands({
      ping: {
        async autocomplete(interaction) {
          seen.push(interaction.commandName);
        },
      },
    });

    await routeInteraction(
      client,
      baseInteraction({
        isAutocomplete: () => true,
        commandName: "ping",
      })
    );

    expect(seen).toEqual(["ping"]);
  });

  test("routes buttons, select menus, and modals by customId prefix", async () => {
    const seen = [];
    const client = clientWithCommands({
      ping: {
        async button(interaction) {
          seen.push(`button:${interaction.customId}`);
        },
        async selectMenu(interaction) {
          seen.push(`select:${interaction.customId}`);
        },
        async modal(interaction) {
          seen.push(`modal:${interaction.customId}`);
        },
      },
    });

    await routeInteraction(
      client,
      baseInteraction({
        isButton: () => true,
        customId: "ping:again",
      })
    );
    await routeInteraction(
      client,
      baseInteraction({
        isAnySelectMenu: () => true,
        customId: "ping:choice",
      })
    );
    await routeInteraction(
      client,
      baseInteraction({
        isModalSubmit: () => true,
        customId: "ping:modal",
      })
    );

    expect(seen).toEqual([
      "button:ping:again",
      "select:ping:choice",
      "modal:ping:modal",
    ]);
  });

  test("ignores unknown commands and customIds", async () => {
    const client = clientWithCommands({});
    const missed = await routeInteraction(
      client,
      baseInteraction({ isCommand: () => true, commandName: "nope" })
    );
    const unknownButton = await routeInteraction(
      client,
      baseInteraction({ isButton: () => true, customId: "nope:x" })
    );

    expect(missed.handled).toBe(false);
    expect(unknownButton.handled).toBe(false);
  });

  test("replies with a private V2 container when a slash command throws", async () => {
    const replies = [];
    const client = clientWithCommands({
      ping: {
        async execute() {
          throw new Error("boom");
        },
      },
    });

    const result = await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "ping",
        reply: async (payload) => {
          replies.push(payload);
        },
      })
    );

    expect(result.handled).toBe(true);
    expect(result.error.message).toBe("boom");
    expect(replies).toHaveLength(1);
    const text = expectV2ErrorContainer(replies[0], { ephemeral: true });
    expect(text).toContain(COMMAND_ERROR);
  });

  test("uses editReply with a V2 container when a button error happens after defer", async () => {
    const edits = [];
    const client = clientWithCommands({
      ping: {
        async button() {
          throw new Error("click failed");
        },
      },
    });

    await routeInteraction(
      client,
      baseInteraction({
        isButton: () => true,
        customId: "ping:again",
        deferred: true,
        editReply: async (payload) => {
          edits.push(payload);
        },
      })
    );

    expect(edits).toHaveLength(1);
    const text = expectV2ErrorContainer(edits[0], { ephemeral: false });
    expect(text).toContain(BUTTON_ERROR);
  });

  test("edits an existing V2 response with a V2 error container when already replied", async () => {
    const edits = [];
    const replies = [];
    const client = clientWithCommands({
      ping: {
        async execute(interaction) {
          await interaction.reply({
            components: [
              {
                type: ComponentType.Container,
                components: [
                  { type: ComponentType.TextDisplay, content: "Initial V2" },
                ],
              },
            ],
            flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
          });
          interaction.replied = true;
          throw new Error("post-reply failure");
        },
      },
    });

    const result = await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "ping",
        reply: async (payload) => replies.push(payload),
        editReply: async (payload) => edits.push(payload),
      })
    );

    expect(result.error.message).toBe("post-reply failure");
    expect(replies).toHaveLength(1);
    expect(edits).toHaveLength(1);
    const text = expectV2ErrorContainer(edits[0], { ephemeral: false });
    expect(text).toContain(COMMAND_ERROR);
  });

  test("uses the matching private V2 error container for selects and modals", async () => {
    const replies = [];
    const client = clientWithCommands({
      ping: {
        async selectMenu() {
          throw new Error("select failed");
        },
        async modal() {
          throw new Error("modal failed");
        },
      },
    });

    await routeInteraction(
      client,
      baseInteraction({
        isAnySelectMenu: () => true,
        customId: "ping:choice",
        reply: async (payload) => replies.push(payload),
      })
    );
    await routeInteraction(
      client,
      baseInteraction({
        isModalSubmit: () => true,
        customId: "ping:modal",
        reply: async (payload) => replies.push(payload),
      })
    );

    expect(replies).toHaveLength(2);
    expect(expectV2ErrorContainer(replies[0], { ephemeral: true })).toContain(
      SELECT_ERROR
    );
    expect(expectV2ErrorContainer(replies[1], { ephemeral: true })).toContain(
      MODAL_ERROR
    );
  });

  test("clamps oversized V2 error payloads within Discord text and component limits", () => {
    const payload = buildErrorReplyPayload("x".repeat(MAX_V2_TEXT_CHARS + 500), {
      heading: "Something went wrong",
      ephemeral: true,
    });
    const text = expectV2ErrorContainer(payload, { ephemeral: true });
    expect(text.length).toBe(MAX_V2_TEXT_CHARS);
    expect(text.endsWith("...")).toBe(true);
  });

  test("denies a non-mod running a Moderator command with a private V2 container", async () => {
    const executed = [];
    const replies = [];
    const client = permissionClient({
      lock: {
        conf: { permLevel: "Moderator" },
        async execute() {
          executed.push("ran");
        },
      },
    });

    const result = await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "lock",
        guild: guildWithRoles(),
        member: memberWithRoles(),
        user: { id: "user-1" },
        reply: async (payload) => replies.push(payload),
      })
    );

    expect(result.denied).toBe(true);
    expect(executed).toEqual([]);
    expect(replies).toHaveLength(1);
    const text = expectV2ErrorContainer(replies[0], { ephemeral: true });
    expect(text).toContain("permission");
    expect(text).toContain("Moderator");
  });

  test("denies unauthorized button, select, and modal interactions with private V2 containers", async () => {
    const replies = [];
    const client = permissionClient({
      lock: {
        conf: { permLevel: "Moderator" },
        async button() {},
        async selectMenu() {},
        async modal() {},
      },
    });

    for (const overrides of [
      { isButton: () => true, customId: "lock:btn" },
      { isAnySelectMenu: () => true, customId: "lock:sel" },
      { isModalSubmit: () => true, customId: "lock:mod" },
    ]) {
      const result = await routeInteraction(
        client,
        baseInteraction({
          ...overrides,
          guild: guildWithRoles(),
          member: memberWithRoles(),
          user: { id: "user-1" },
          reply: async (payload) => replies.push(payload),
        })
      );
      expect(result.denied).toBe(true);
    }

    expect(replies).toHaveLength(3);
    for (const payload of replies) {
      const text = expectV2ErrorContainer(payload, { ephemeral: true });
      expect(text).toContain("permission");
      expect(text).toContain("Moderator");
    }
  });

  test("keeps autocomplete permission denials silent", async () => {
    const responses = [];
    const replies = [];
    const defers = [];
    const client = permissionClient({
      lock: {
        conf: { permLevel: "Moderator" },
        async autocomplete() {},
      },
    });

    const result = await routeInteraction(
      client,
      baseInteraction({
        isAutocomplete: () => true,
        commandName: "lock",
        guild: guildWithRoles(),
        member: memberWithRoles(),
        respond: async (choices) => responses.push(choices),
        reply: async (payload) => replies.push(payload),
        deferReply: async (payload) => defers.push(payload),
      })
    );

    expect(result.denied).toBe(true);
    expect(responses).toEqual([[]]);
    expect(replies).toEqual([]);
    expect(defers).toEqual([]);
  });

  test("allows a mod to run a Moderator command", async () => {
    const executed = [];
    const client = permissionClient({
      lock: {
        conf: { permLevel: "Moderator" },
        async execute() {
          executed.push("ran");
        },
      },
    });

    const result = await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "lock",
        guild: guildWithRoles(),
        member: memberWithRoles(["role-mod"]),
        user: { id: "user-1" },
      })
    );

    expect(result.denied).toBeUndefined();
    expect(result.handled).toBe(true);
    expect(executed).toEqual(["ran"]);
  });

  test("acks denied slash interactions when systemNotice is false", async () => {
    const replies = [];
    const defers = [];
    const deletes = [];
    const client = permissionClient({
      lock: {
        conf: { permLevel: "Moderator" },
        async execute() {},
      },
    });
    client.getSettings = () => ({ ...DEFAULT_SETTINGS, systemNotice: false });

    const result = await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "lock",
        guild: guildWithRoles(),
        member: memberWithRoles(),
        reply: async (payload) => replies.push(payload),
        deferReply: async (payload) => defers.push(payload),
        deleteReply: async () => {
          deletes.push("deleted");
        },
      })
    );

    expect(result.denied).toBe(true);
    expect(replies).toEqual([]);
    expect(defers).toEqual([{ flags: MessageFlags.Ephemeral }]);
    expect(deletes).toEqual(["deleted"]);
  });

  test("loads guild settings from guildId when interaction.guild is missing", async () => {
    const seen = [];
    const client = permissionClient(
      {
        ping: {
          conf: { permLevel: "User" },
          async execute(interaction) {
            seen.push(interaction.settings.modRole);
          },
        },
      },
      silentLogger(),
      { "guild-1": { modRole: "Night Watch" } }
    );

    await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "ping",
        guild: null,
        guildId: "guild-1",
      })
    );

    expect(seen).toEqual(["Night Watch"]);
  });

  test("allows a mod whose roles arrived as a snowflake array", async () => {
    const executed = [];
    const client = permissionClient({
      lock: {
        conf: { permLevel: "Moderator" },
        async execute() {
          executed.push("ran");
        },
      },
    });

    const result = await routeInteraction(
      client,
      baseInteraction({
        isCommand: () => true,
        commandName: "lock",
        guild: guildWithRoles(),
        member: { roles: ["role-mod"] },
        user: { id: "user-1" },
      })
    );

    expect(result.denied).toBeUndefined();
    expect(executed).toEqual(["ran"]);
  });
});
