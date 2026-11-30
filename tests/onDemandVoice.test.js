import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ChannelType } from "discord.js";
import { VOICE_UTIL, tryLoad } from "./helpers/voiceFeature.js";

const voiceHelpers = await tryLoad(VOICE_UTIL);
const FALLBACK_PARENT_ID = voiceHelpers?.FALLBACK_PARENT_ID;
const ON_DEMAND_CATEGORY_NAME = voiceHelpers?.ON_DEMAND_CATEGORY_NAME;
const VOICE_ROOMS_STORE_NAME = voiceHelpers?.VOICE_ROOMS_STORE_NAME;
const findOnDemandCategory = voiceHelpers?.findOnDemandCategory;
const resolveOnDemandParent = voiceHelpers?.resolveOnDemandParent;
const shouldDeleteEmptyOnDemandChannel =
  voiceHelpers?.shouldDeleteEmptyOnDemandChannel;
const getVoiceRoomStore = voiceHelpers?.getVoiceRoomStore;
const recordVoiceRoomCreation = voiceHelpers?.recordVoiceRoomCreation;
const recordVoiceRoomDeletion = voiceHelpers?.recordVoiceRoomDeletion;
const listVoiceRoomRecords = voiceHelpers?.listVoiceRoomRecords;

function cacheOf(channels) {
  return { find: (predicate) => channels.find(predicate) };
}

describe.skipIf(!voiceHelpers)("on-demand voice helpers", () => {
  test("finds the on-demand category case-insensitively", () => {
    const category = {
      id: "cat-1",
      name: "On-Demand Voice",
      type: ChannelType.GuildCategory,
    };
    const other = {
      id: "voice-1",
      name: "On-Demand Voice",
      type: ChannelType.GuildVoice,
    };

    expect(findOnDemandCategory(cacheOf([other, category]))).toBe(category);
    expect(ON_DEMAND_CATEGORY_NAME).toBe("on-demand voice");
  });

  test("resolveOnDemandParent uses the category or the exact fallback snowflake string", () => {
    const category = {
      id: "cat-1",
      name: "on-demand voice",
      type: ChannelType.GuildCategory,
    };

    expect(resolveOnDemandParent(cacheOf([category]))).toBe(category);
    expect(FALLBACK_PARENT_ID).toBe("454471197510598666");
    expect(resolveOnDemandParent(cacheOf([]))).toBe("454471197510598666");
  });

  test("deletes an empty on-demand channel after the last member leaves", () => {
    const channel = {
      parent: { name: "On-Demand Voice" },
      members: { size: 0 },
    };

    expect(
      shouldDeleteEmptyOnDemandChannel(
        { channelId: "voice-1", channel },
        { channelId: "lobby" }
      )
    ).toBe(true);
  });

  test("does not delete when the user stays, the channel still has members, or it is not on-demand", () => {
    const occupied = {
      parent: { name: "on-demand voice" },
      members: { size: 1 },
    };
    const otherCategory = {
      parent: { name: "permanent voice" },
      members: { size: 0 },
    };

    expect(
      shouldDeleteEmptyOnDemandChannel(
        { channelId: "voice-1", channel: occupied },
        { channelId: "voice-1" }
      )
    ).toBe(false);

    expect(
      shouldDeleteEmptyOnDemandChannel(
        { channelId: "voice-1", channel: occupied },
        { channelId: "lobby" }
      )
    ).toBe(false);

    expect(
      shouldDeleteEmptyOnDemandChannel(
        { channelId: "voice-1", channel: otherCategory },
        { channelId: "lobby" }
      )
    ).toBe(false);

    expect(
      shouldDeleteEmptyOnDemandChannel(
        { channelId: "voice-1", channel: null },
        { channelId: "lobby" }
      )
    ).toBe(false);

    expect(
      shouldDeleteEmptyOnDemandChannel(
        { channelId: "voice-1", channel: { parent: null, members: { size: 0 } } },
        { channelId: "lobby" }
      )
    ).toBe(false);
  });

  test("lazily opens a SQLite voice-rooms store, persists room name and creator, and survives reopen", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stancy-voice-rooms-"));
    try {
      const client = { dataDir: dir, dataStores: [] };
      const created = recordVoiceRoomCreation(client, {
        channel: { id: "voice-100", name: "Co-op Night" },
        guildId: "guild-1",
        roomName: "Co-op Night",
        user: { id: "user-7", username: "alice", tag: "alice#0001" },
        createdAt: "2026-11-30T15:00:00.000Z",
      });

      expect(VOICE_ROOMS_STORE_NAME).toBe("voice-rooms");
      expect(client.voiceRooms).toBeDefined();
      expect(client.dataStores).toContain(client.voiceRooms);
      expect(created).toEqual({
        channelId: "voice-100",
        guildId: "guild-1",
        roomName: "Co-op Night",
        creatorId: "user-7",
        creatorUsername: "alice",
        creatorTag: "alice#0001",
        createdAt: "2026-11-30T15:00:00.000Z",
        deletedAt: null,
      });

      client.voiceRooms.close();

      // Reopen in a fresh client (simulating bot restart) and mark deletion.
      const reopened = { dataDir: dir, dataStores: [] };
      const deleted = recordVoiceRoomDeletion(
        reopened,
        "voice-100",
        "2026-11-30T16:30:00.000Z"
      );

      expect(deleted).toEqual({
        channelId: "voice-100",
        guildId: "guild-1",
        roomName: "Co-op Night",
        creatorId: "user-7",
        creatorUsername: "alice",
        creatorTag: "alice#0001",
        createdAt: "2026-11-30T15:00:00.000Z",
        deletedAt: "2026-11-30T16:30:00.000Z",
      });
      expect(listVoiceRoomRecords(reopened, { guildId: "guild-1" })).toEqual([
        deleted,
      ]);
      expect(listVoiceRoomRecords(reopened, { guildId: "guild-other" })).toEqual(
        []
      );
      reopened.voiceRooms.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("returns null store and skips persistence when client has no store or dataStores", () => {
    const client = {};
    expect(getVoiceRoomStore(client)).toBeNull();
    const record = recordVoiceRoomCreation(client, {
      channel: { id: "voice-200" },
      roomName: "Temp Room",
      user: { id: "user-9", username: "bob" },
    });
    expect(record.roomName).toBe("Temp Room");
    expect(record.creatorId).toBe("user-9");
    expect(record.creatorTag).toBe("bob");
    expect(recordVoiceRoomDeletion(client, "voice-200")).toBeNull();
    expect(listVoiceRoomRecords(client)).toEqual([]);
  });
});
