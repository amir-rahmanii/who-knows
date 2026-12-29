import { describe, expect, it } from "vitest";
import {
  createRoomCommandSchema,
  joinRoomCommandSchema,
  protocolVersion,
  roomSettingsSchema,
} from "@/lib/contracts/protocol";

const settings = {
  mode: "anime-series-quiz" as const,
  rounds: 10 as const,
  secondsPerQuestion: 15 as const,
  choicesPerQuestion: 4 as const,
};

describe("foundation protocol contracts", () => {
  it("accepts the MVP room settings", () => {
    expect(roomSettingsSchema.parse(settings)).toEqual(settings);
  });

  it("preserves leading zero room codes through the join contract", () => {
    const result = joinRoomCommandSchema.parse({
      protocolVersion,
      requestId: "00000000-0000-4000-8000-000000000001",
      code: "004207",
      nickname: "Mina",
    });

    expect(result.code).toBe("004207");
  });

  it("rejects malformed or out-of-scope commands", () => {
    expect(() =>
      createRoomCommandSchema.parse({
        protocolVersion,
        requestId: "not-a-uuid",
        nickname: "A",
        settings,
      }),
    ).toThrow();
  });
});
