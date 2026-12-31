import { describe, expect, it } from "vitest";
import { serverClip } from "@/lib/content/preview";

describe("server clip", () => {
  it("accepts a 15 second window anywhere in a track", () => {
    expect(serverClip(0, 15)).toEqual({ start: 0, end: 15 });
    expect(serverClip(73.981, 88.981)).toEqual({ start: 73.981, end: 88.981 });
  });

  it("rejects missing, negative, shorter or longer windows", () => {
    expect(serverClip(undefined, undefined)).toBeNull();
    expect(serverClip(-1, 14)).toBeNull();
    expect(serverClip(10, 19)).toBeNull();
    expect(serverClip(0, 90)).toBeNull();
  });
});
