import { describe, expect, test } from "bun:test";
import { memoryStore } from "./helpers/memoryStore.js";
import { VOICE_EVENT, tryLoad } from "./helpers/voiceFeature.js";

const VoiceStateUpdate = await tryLoad(VOICE_EVENT);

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

describe.skipIf(!VoiceStateUpdate)("voiceStateUpdate auto-cleanup", () => {
  test("deletes an empty on-demand voice channel", async () => {
    const deleted = [];
    const event = new VoiceStateUpdate({ logger: silentLogger() });
    const oldState = {
      channelId: "voice-1",
      channel: {
        parent: { name: "on-demand voice" },
        members: { size: 0 },
        delete() {
          deleted.push("voice-1");
        },
      },
    };

    await event.run(oldState, { channelId: "lobby" });

    expect(deleted).toEqual(["voice-1"]);
  });

  test("leaves occupied or non-on-demand channels alone", async () => {
    const deleted = [];
    const event = new VoiceStateUpdate({ logger: silentLogger() });
    const occupied = {
      channelId: "voice-1",
      channel: {
        parent: { name: "on-demand voice" },
        members: { size: 2 },
        delete() {
          deleted.push("occupied");
        },
      },
    };

    await event.run(occupied, { channelId: "lobby" });
    await event.run(
      {
        channelId: "perm-1",
        channel: {
          parent: { name: "General" },
          members: { size: 0 },
          delete() {
            deleted.push("permanent");
          },
        },
      },
      { channelId: "lobby" }
    );

    expect(deleted).toEqual([]);
  });

  test("logs when channel.delete() rejects", async () => {
    const logged = [];
    const logger = {
      ...silentLogger(),
      error(error, source) {
        logged.push({ error, source });
      },
    };
    const event = new VoiceStateUpdate({ logger });
    const failure = new Error("Missing Permissions");
    const oldState = {
      channelId: "voice-1",
      channel: {
        parent: { name: "on-demand voice" },
        members: { size: 0 },
        delete() {
          return Promise.reject(failure);
        },
      },
    };

    await event.run(oldState, { channelId: "lobby" });

    expect(logged).toEqual([{ error: failure, source: "voiceStateUpdate.js" }]);
  });

  test("marks deletedAt while preserving room name and creator after channel deletion", async () => {
    const voiceRooms = memoryStore({
      "voice-1": {
        channelId: "voice-1",
        guildId: "guild-1",
        roomName: "Late Night Hangout",
        creatorId: "user-42",
        creatorUsername: "will",
        creatorTag: "will#0001",
        createdAt: "2026-11-30T15:00:00.000Z",
        deletedAt: null,
      },
    });
    const event = new VoiceStateUpdate({ logger: silentLogger(), voiceRooms });
    const oldState = {
      channelId: "voice-1",
      channel: {
        parent: { name: "on-demand voice" },
        members: { size: 0 },
        async delete() {},
      },
    };

    await event.run(oldState, { channelId: "lobby" });

    const record = voiceRooms.get("voice-1");
    expect(record.roomName).toBe("Late Night Hangout");
    expect(record.creatorId).toBe("user-42");
    expect(record.creatorTag).toBe("will#0001");
    expect(typeof record.deletedAt).toBe("string");
  });

  test("does not mark deletedAt when channel.delete() rejects", async () => {
    const voiceRooms = memoryStore({
      "voice-1": {
        channelId: "voice-1",
        guildId: "guild-1",
        roomName: "Still Open",
        creatorId: "user-42",
        creatorUsername: "will",
        creatorTag: "will#0001",
        createdAt: "2026-11-30T15:00:00.000Z",
        deletedAt: null,
      },
    });
    const event = new VoiceStateUpdate({ logger: silentLogger(), voiceRooms });
    const oldState = {
      channelId: "voice-1",
      channel: {
        parent: { name: "on-demand voice" },
        members: { size: 0 },
        delete() {
          return Promise.reject(new Error("Missing Permissions"));
        },
      },
    };

    await event.run(oldState, { channelId: "lobby" });

    expect(voiceRooms.get("voice-1").deletedAt).toBeNull();
  });
});
