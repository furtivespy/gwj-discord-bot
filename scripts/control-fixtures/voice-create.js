// Replay /voice-create and assert that the room name and creator are persisted.
import { listVoiceRoomRecords } from "../../src/util/onDemandVoice.js";

export default async (ctx) => {
  const session = await ctx.session();
  await session.run("voice-create", {
    userId: "user-42",
    strings: { name: "Friday Game Night" },
  });

  const records = listVoiceRoomRecords(session.client);
  if (records.length !== 1) {
    throw new Error(`Expected 1 voice room record, got ${records.length}`);
  }
  const [record] = records;
  if (record.roomName !== "Friday Game Night" || record.creatorId !== "user-42") {
    throw new Error(`Unexpected voice room record: ${JSON.stringify(record)}`);
  }
  return record;
};
