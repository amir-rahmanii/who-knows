import { describe, expect, it } from "vitest";
import { createRateLimiter } from "@/lib/media/rate-limit";

describe("rate limiter", () => {
  it("blocks past the limit and recovers after the window", () => {
    let time = 0;
    const limiter = createRateLimiter(2, 60_000, () => time);
    expect([limiter.hit("a"), limiter.hit("a"), limiter.hit("a")]).toEqual([0, 0, 60]);
    expect(limiter.hit("b")).toBe(0);
    time = 60_000;
    expect(limiter.hit("a")).toBe(0);
  });

  it("forgets the oldest key instead of growing without bound", () => {
    const limiter = createRateLimiter(1, 60_000, () => 0, 2);
    for (const key of ["a", "b", "c"]) limiter.hit(key);
    expect(limiter.hit("a")).toBe(0);
    expect(limiter.hit("c")).toBeGreaterThan(0);
  });
});
