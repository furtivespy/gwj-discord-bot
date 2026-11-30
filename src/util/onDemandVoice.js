import { ChannelType } from "discord.js";
import BunEnmap from "../db/BunEnmap.js";

// Helpers for the sample voice command + event only. Safe to delete with
// src/commands/slash/voiceCreate.js and src/events/voiceStateUpdate.js.

const ON_DEMAND_CATEGORY_NAME = "on-demand voice";
const FALLBACK_PARENT_ID = "454471197510598666";
const VOICE_ROOMS_STORE_NAME = "voice-rooms";

function findOnDemandCategory(channelCache) {
  return channelCache.find(
    (c) =>
      c?.name?.toLowerCase() === ON_DEMAND_CATEGORY_NAME &&
      c.type === ChannelType.GuildCategory
  );
}

function resolveOnDemandParent(channelCache) {
  return findOnDemandCategory(channelCache) || FALLBACK_PARENT_ID;
}

function shouldDeleteEmptyOnDemandChannel(oldState, newState) {
  if (oldState.channelId === newState.channelId) return false;
  if (!oldState.channel) return false;
  const parentName = oldState.channel.parent?.name;
  if (!parentName || parentName.toLowerCase() !== ON_DEMAND_CATEGORY_NAME) {
    return false;
  }
  return oldState.channel.members.size === 0;
}

function getVoiceRoomStore(client) {
  if (!client) return null;
  if (client.voiceRooms) return client.voiceRooms;
  if (!Array.isArray(client.dataStores)) return null;

  const store = new BunEnmap({
    name: VOICE_ROOMS_STORE_NAME,
    cloneLevel: "deep",
    dataDir: client.dataDir,
  });
  client.voiceRooms = store;
  if (!client.dataStores.includes(store)) {
    client.dataStores.push(store);
  }
  return store;
}

function buildVoiceRoomRecord({ channel, guildId, roomName, user, createdAt } = {}) {
  return {
    channelId: channel?.id ?? null,
    guildId: guildId ?? channel?.guildId ?? channel?.guild?.id ?? null,
    roomName: channel?.name ?? roomName ?? null,
    creatorId: user?.id ?? null,
    creatorUsername: user?.username ?? null,
    creatorTag: user?.tag ?? user?.username ?? null,
    createdAt: createdAt ?? new Date().toISOString(),
    deletedAt: null,
  };
}

function recordVoiceRoomCreation(client, details = {}) {
  const record = buildVoiceRoomRecord(details);
  const store = getVoiceRoomStore(client);
  if (store) {
    const key =
      record.channelId ||
      `room-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    store.set(key, record);
  }
  return record;
}

function recordVoiceRoomDeletion(
  client,
  channelId,
  deletedAt = new Date().toISOString()
) {
  if (!channelId) return null;
  const store = getVoiceRoomStore(client);
  if (!store || !store.has(channelId)) return null;
  const existing = store.get(channelId);
  if (!existing || typeof existing !== "object") return null;
  const updated = { ...existing, deletedAt };
  store.set(channelId, updated);
  return updated;
}

function listVoiceRoomRecords(client, { guildId } = {}) {
  const store = getVoiceRoomStore(client);
  if (!store) return [];
  const raw =
    typeof store.values === "function"
      ? [...store.values()]
      : [...(store.data?.values?.() ?? [])];
  const filtered = guildId
    ? raw.filter((record) => record?.guildId === guildId)
    : raw;
  return filtered.sort((a, b) =>
    String(a?.createdAt ?? "").localeCompare(String(b?.createdAt ?? ""))
  );
}

export {
  ON_DEMAND_CATEGORY_NAME,
  FALLBACK_PARENT_ID,
  VOICE_ROOMS_STORE_NAME,
  findOnDemandCategory,
  resolveOnDemandParent,
  shouldDeleteEmptyOnDemandChannel,
  getVoiceRoomStore,
  buildVoiceRoomRecord,
  recordVoiceRoomCreation,
  recordVoiceRoomDeletion,
  listVoiceRoomRecords,
};
