import { describe, expect, test } from "bun:test";
import { ChannelType, InteractionContextType, MessageFlags } from "discord.js";
import Ping from "../src/commands/slash/ping.js";
import Settings from "../src/commands/slash/settings.js";
import Status from "../src/commands/slash/status.js";
import { DEFAULT_SETTINGS, getSettings, writeSettings } from "../src/util/settings.js";
import { memoryStore } from "./helpers/memoryStore.js";
import {
  VOICE_COMMAND,
  VOICE_UTIL,
  tryLoad,
} from "./helpers/voiceFeature.js";

const VoiceCreate = await tryLoad(VOICE_COMMAND);
const FALLBACK_PARENT_ID = (await tryLoad(VOICE_UTIL))?.FALLBACK_PARENT_ID ?? null;

function silentLogger() {
  return {
    info() {},
    error() {},
    warn() {},
    debug() {},
    cmd() {},
    ready() {},
    time() {},
  };
}

function avatarClient() {
  return {
    user: {
      displayAvatarURL: () => "https://cdn.example/bot.png",
      tag: "Stancy#0000",
    },
    logger: silentLogger(),
  };
}

describe("slash command modules", () => {
  test("load without a Discord token and expose slash metadata", () => {
    const ping = new Ping(avatarClient());
    const status = new Status({ logger: silentLogger() });
    const settings = new Settings({ logger: silentLogger() });

    expect(ping.data.name).toBe("ping");
    expect(ping.data.description).toBe("Replies with Pong!");
    expect(ping).toBeInstanceOf(Ping);
    expect(ping.conf.permLevel).toBe("User");

    expect(status.data.name).toBe("status");
    expect(status.data.description).toBe(
      "Shows bot uptime, version, and server count"
    );
    expect(status).toBeInstanceOf(Status);
    expect(status.conf.permLevel).toBe("User");

    expect(settings.data.name).toBe("settings");
    expect(settings.conf.permLevel).toBe("Administrator");
    expect(settings).toBeInstanceOf(Settings);
    const settingsJson = settings.data.toJSON();
    expect(settingsJson.contexts).toEqual([InteractionContextType.Guild]);
    expect(settingsJson.dm_permission).toBeUndefined();

    if (VoiceCreate) {
      const voiceCreate = new VoiceCreate({ logger: silentLogger() });
      expect(voiceCreate.data.name).toBe("voice-create");
      expect(voiceCreate.data.description).toBe("Creates a voice channel");
      expect(voiceCreate).toBeInstanceOf(VoiceCreate);
      expect(voiceCreate.conf.permLevel).toBe("User");

      const json = voiceCreate.data.toJSON();
      const nameOption = json.options.find((option) => option.name === "name");
      expect(nameOption).toBeDefined();
      expect(nameOption.required).toBe(true);
      expect(nameOption.max_length).toBe(VoiceCreate.CHANNEL_NAME_MAX_LENGTH);
      expect(VoiceCreate.CHANNEL_NAME_MAX_LENGTH).toBe(100);
    }
  });
});

describe("/ping", () => {
  test("replies with an Again button routed by customId prefix", async () => {
    const client = avatarClient();
    const ping = new Ping(client);
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };

    await ping.execute({
      user: {
        displayAvatarURL: () => "https://cdn.example/user.jpg",
        tag: "Tester#1234",
      },
      client,
      reply,
    });

    expect(reply.calls[0].content).toBe("Pong!");
    expect(reply.calls[0].flags).toBe(MessageFlags.Ephemeral);
    const row = reply.calls[0].components[0].toJSON();
    expect(row.components[0].custom_id).toBe(Ping.PING_AGAIN_ID);
    expect(Ping.PING_AGAIN_ID.startsWith("ping:")).toBe(true);
  });

  test("button handler replies Pong again", async () => {
    const ping = new Ping(avatarClient());
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };

    await ping.button({ reply });

    expect(reply.calls[0].content).toBe("Pong again!");
    expect(reply.calls[0].flags).toBe(MessageFlags.Ephemeral);
  });
});

describe.skipIf(!VoiceCreate)("/voice-create", () => {
  test("creates a GuildVoice channel under the on-demand category", async () => {
    const voiceCreate = new VoiceCreate({ logger: silentLogger() });
    const created = { id: "voice-1", toString: () => "<#voice-1>" };
    const category = {
      id: "cat-1",
      name: "On-Demand Voice",
      type: ChannelType.GuildCategory,
    };
    const create = async (options) => {
      create.calls = [...(create.calls || []), options];
      return created;
    };
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };

    const interaction = {
      options: { getString: (key) => (key === "name" ? "Raid Night" : null) },
      guild: {
        channels: {
          cache: { find: (predicate) => [category].find(predicate) },
          create,
        },
      },
      client: { logger: silentLogger() },
      reply,
    };

    await voiceCreate.execute(interaction);

    expect(create.calls).toEqual([
      {
        name: "Raid Night",
        type: ChannelType.GuildVoice,
        parent: category,
      },
    ]);
    expect(reply.calls[0].content).toBe("Created <#voice-1> - Click to hop in!");
    expect(reply.calls[0].flags).toBe(MessageFlags.Ephemeral);
  });

  test("falls back to the hardcoded parent when the category is missing", async () => {
    const voiceCreate = new VoiceCreate({ logger: silentLogger() });
    const create = async (options) => {
      create.calls = [...(create.calls || []), options];
      return { toString: () => "<#voice-2>" };
    };

    await voiceCreate.execute({
      options: { getString: () => "Fallback Channel" },
      guild: {
        channels: {
          cache: { find: () => undefined },
          create,
        },
      },
      client: { logger: silentLogger() },
      reply: async () => {},
    });

    expect(create.calls[0].parent).toBe("454471197510598666");
    expect(create.calls[0].parent).toBe(FALLBACK_PARENT_ID);
  });

  test("rejects a 110-character name without calling Discord", async () => {
    const voiceCreate = new VoiceCreate({ logger: silentLogger() });
    const create = async (options) => {
      create.calls = [...(create.calls || []), options];
      return { toString: () => "<#voice-3>" };
    };
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };
    const tooLong = "a".repeat(110);

    await voiceCreate.execute({
      options: { getString: () => tooLong },
      guild: {
        channels: {
          cache: { find: () => undefined },
          create,
        },
      },
      client: { logger: silentLogger() },
      reply,
    });

    expect(create.calls).toBeUndefined();
    expect(reply.calls).toEqual([
      {
        content: VoiceCreate.NAME_TOO_LONG,
        flags: MessageFlags.Ephemeral,
      },
    ]);
  });

  test("creates a channel when the name is exactly 100 characters", async () => {
    const voiceCreate = new VoiceCreate({ logger: silentLogger() });
    const name = "a".repeat(100);
    const create = async (options) => {
      create.calls = [...(create.calls || []), options];
      return { toString: () => "<#voice-4>" };
    };
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };

    await voiceCreate.execute({
      options: { getString: () => name },
      guild: {
        channels: {
          cache: { find: () => undefined },
          create,
        },
      },
      client: { logger: silentLogger() },
      reply,
    });

    expect(create.calls[0].name).toBe(name);
    expect(reply.calls[0].content).toBe("Created <#voice-4> - Click to hop in!");
  });

  test("replies instead of failing silently when channel create throws", async () => {
    const voiceCreate = new VoiceCreate({ logger: silentLogger() });
    const apiError = Object.assign(new Error("Invalid Form Body"), {
      code: 50035,
      name: "DiscordAPIError",
    });
    const create = async () => {
      throw apiError;
    };
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };

    await voiceCreate.execute({
      options: { getString: () => "Raid Night" },
      guild: {
        channels: {
          cache: { find: () => undefined },
          create,
        },
      },
      client: { logger: silentLogger() },
      reply,
    });

    expect(reply.calls).toEqual([
      {
        content: VoiceCreate.CREATE_FAILED,
        flags: MessageFlags.Ephemeral,
      },
    ]);
  });

  test("records the room name and creator when a voice channel is created", async () => {
    const voiceRooms = memoryStore();
    const infoLogs = [];
    const logger = {
      ...silentLogger(),
      info(message, source) {
        infoLogs.push({ message, source });
      },
    };
    const voiceCreate = new VoiceCreate({ logger });
    const created = {
      id: "voice-rec-1",
      name: "Board Games",
      toString: () => "<#voice-rec-1>",
    };
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };

    await voiceCreate.execute({
      guildId: "guild-9",
      user: { id: "user-42", username: "will", tag: "will#0001" },
      options: { getString: () => "Board Games" },
      guild: {
        id: "guild-9",
        channels: {
          cache: { find: () => undefined },
          create: async () => created,
        },
      },
      client: { logger, voiceRooms },
      reply,
    });

    const stored = voiceRooms.get("voice-rec-1");
    expect(stored).toMatchObject({
      channelId: "voice-rec-1",
      guildId: "guild-9",
      roomName: "Board Games",
      creatorId: "user-42",
      creatorUsername: "will",
      creatorTag: "will#0001",
      deletedAt: null,
    });
    expect(typeof stored.createdAt).toBe("string");
    expect(
      infoLogs.some(
        (entry) =>
          entry.message.includes("Board Games") &&
          entry.message.includes("will#0001") &&
          entry.message.includes("user-42")
      )
    ).toBe(true);
    expect(reply.calls[0].content).toBe("Created <#voice-rec-1> - Click to hop in!");
  });

  test("still replies with the created channel when recording fails", async () => {
    const loggedErrors = [];
    const logger = {
      ...silentLogger(),
      error(err, source) {
        loggedErrors.push({ err, source });
      },
    };
    const storageError = new Error("disk full");
    const brokenStore = {
      set() {
        throw storageError;
      },
    };
    const voiceCreate = new VoiceCreate({ logger });
    const reply = async (payload) => {
      reply.calls = [...(reply.calls || []), payload];
    };

    await voiceCreate.execute({
      guildId: "guild-9",
      user: { id: "user-42", username: "will", tag: "will#0001" },
      options: { getString: () => "Raid Night" },
      guild: {
        id: "guild-9",
        channels: {
          cache: { find: () => undefined },
          create: async () => ({
            id: "voice-rec-2",
            name: "Raid Night",
            toString: () => "<#voice-rec-2>",
          }),
        },
      },
      client: { logger, voiceRooms: brokenStore },
      reply,
    });

    expect(loggedErrors).toEqual([{ err: storageError, source: "voiceCreate.js" }]);
    expect(reply.calls[0].content).toBe("Created <#voice-rec-2> - Click to hop in!");
  });
});

function settingsClient() {
  const store = memoryStore({ default: { ...DEFAULT_SETTINGS } });
  return {
    logger: silentLogger(),
    settings: store,
    getSettings(guild) {
      return getSettings(store, DEFAULT_SETTINGS, guild);
    },
    writeSettings(id, next) {
      return writeSettings(store, id, next);
    },
  };
}

describe("/settings", () => {
  test("show lists merged guild settings", async () => {
    const client = settingsClient();
    client.writeSettings("guild-1", { modRole: "Mods" });
    const command = new Settings(client);
    const replies = [];

    await command.execute({
      guildId: "guild-1",
      guild: { id: "guild-1" },
      options: { getSubcommand: () => "show", getString: () => null },
      reply: async (payload) => replies.push(payload),
    });

    expect(replies[0].content).toContain("modRole: `Mods`");
    expect(replies[0].content).toContain("adminRole: `Administrator`");
    expect(replies[0].flags).toBe(MessageFlags.Ephemeral);
  });

  test("set writes an override and get reads it back", async () => {
    const client = settingsClient();
    const command = new Settings(client);
    const replies = [];

    await command.execute({
      guildId: "guild-1",
      guild: { id: "guild-1" },
      options: {
        getSubcommand: () => "set",
        getString: (name) => (name === "key" ? "modRole" : "Cool Mods"),
      },
      reply: async (payload) => replies.push(payload),
    });
    await command.execute({
      guildId: "guild-1",
      guild: { id: "guild-1" },
      options: {
        getSubcommand: () => "get",
        getString: () => "modRole",
      },
      reply: async (payload) => replies.push(payload),
    });

    expect(client.getSettings({ id: "guild-1" }).modRole).toBe("Cool Mods");
    expect(replies[0].content).toBe("modRole set to `Cool Mods`");
    expect(replies[1].content).toBe("modRole is currently `Cool Mods`");
  });

  test("show uses guildId when guild is null", async () => {
    const client = settingsClient();
    client.writeSettings("guild-1", { modRole: "Mods" });
    const command = new Settings(client);
    const replies = [];

    await command.execute({
      guildId: "guild-1",
      guild: null,
      options: { getSubcommand: () => "show", getString: () => null },
      reply: async (payload) => replies.push(payload),
    });

    expect(replies[0].content).toContain("modRole: `Mods`");
  });

  test("set uses guildId when interaction.guild is missing", async () => {
    const client = settingsClient();
    client.writeSettings("guild-1", { modRole: "Night Watch" });
    const command = new Settings(client);
    const replies = [];

    await command.execute({
      guildId: "guild-1",
      guild: null,
      options: {
        getSubcommand: () => "set",
        getString: (name) => (name === "key" ? "modRole" : "Night Watch"),
      },
      reply: async (payload) => replies.push(payload),
    });

    expect(client.getSettings("guild-1").modRole).toBe("Night Watch");
    expect(replies[0].content).toBe("modRole already has that value.");

    await command.execute({
      guildId: "guild-1",
      guild: null,
      options: {
        getSubcommand: () => "set",
        getString: (name) => (name === "key" ? "modRole" : "Staff"),
      },
      reply: async (payload) => replies.push(payload),
    });
    expect(client.getSettings("guild-1").modRole).toBe("Staff");
    expect(replies[1].content).toBe("modRole set to `Staff`");
  });

  test("reset restores the default and drops the override", async () => {
    const client = settingsClient();
    client.writeSettings("guild-1", { adminRole: "Admins" });
    const command = new Settings(client);
    const replies = [];

    await command.execute({
      guildId: "guild-1",
      guild: { id: "guild-1" },
      options: {
        getSubcommand: () => "reset",
        getString: () => "adminRole",
      },
      reply: async (payload) => replies.push(payload),
    });

    expect(client.getSettings({ id: "guild-1" }).adminRole).toBe("Administrator");
    expect(client.settings.get("guild-1").adminRole).toBeUndefined();
    expect(replies[0].content).toContain("reset to default `Administrator`");
  });
});
