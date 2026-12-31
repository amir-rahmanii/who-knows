import { expect, test, type Page } from "@playwright/test";

/** A lobby whose server revision, Realtime health and answers to RPCs the test controls. */
async function room(page: Page, { live }: { live: boolean }) {
  const roomId = crypto.randomUUID(),
    seatId = crypto.randomUUID();
  const state = { revision: 1, reads: 0, beats: 0 };
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({
      json: {
        access_token: "test-session",
        refresh_token: "test-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: { id: crypto.randomUUID() },
      },
    }),
  );
  // Phoenix v2 frames. A silent socket leaves the channel unsubscribed (degraded).
  await page.routeWebSocket(/realtime/, (socket) => {
    socket.onMessage((raw) => {
      const [joinRef, ref, topic] = JSON.parse(raw.toString());
      if (live) socket.send(JSON.stringify([joinRef, ref, topic, "phx_reply", { status: "ok", response: {} }]));
    });
  });
  await page.route("**/rest/v1/rpc/**", (route) => {
    const url = route.request().url();
    if (url.endsWith("/heartbeat_room")) {
      state.beats++;
      return route.fulfill({
        json: { roomId, seatId, serverTime: new Date().toISOString(), revision: state.revision },
      });
    }
    state.reads++;
    return route.fulfill({
      json: {
        roomId,
        hostSeatId: seatId,
        code: "123456",
        revision: state.revision,
        phase: "lobby",
        serverTime: new Date().toISOString(),
        players: [
          { seatId, role: "host", isSelf: true, nickname: "Rev" + state.revision, ready: true, connected: true },
        ],
        settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
      },
    });
  });
  await page.clock.install();
  await page.goto("/room/" + roomId);
  await expect(page.getByText(/Rev1/)).toBeVisible();
  if (live) await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect.poll(() => state.beats).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  return state;
}

/** Advances page time in steps so that each response lands before the next timer. */
async function run(page: Page, ms: number) {
  for (let done = 0; done < ms; done += 1000) {
    await page.clock.runFor(1000);
    await page.waitForTimeout(30);
  }
}

test("a quiet healthy room reads once per 30 seconds", async ({ page }) => {
  const state = await room(page, { live: true });
  const reads = state.reads,
    beats = state.beats;
  await run(page, 25_000);
  expect(state.beats).toBeGreaterThanOrEqual(beats + 2);
  expect(state.reads).toBe(reads);
  await run(page, 8_000);
  expect(state.reads).toBe(reads + 1);
});

test("the heartbeat recovers a missed Broadcast and postpones the poll", async ({ page }) => {
  const state = await room(page, { live: true });
  const reads = state.reads;
  state.revision = 2;
  await run(page, 11_000);
  await expect(page.getByText(/Rev2/)).toBeVisible();
  expect(state.reads).toBe(reads + 1);
  // The original poll was due at 30s; the recovery read moved it to about 40s.
  await run(page, 25_000);
  expect(state.reads).toBe(reads + 1);
});

test("an unsubscribed room keeps the fast recovery poll", async ({ page }) => {
  const state = await room(page, { live: false });
  const reads = state.reads;
  await run(page, 8_000);
  expect(state.reads - reads).toBeGreaterThanOrEqual(3);
});

test("focus, visibility and same-tick triggers share one read; a reload reads again", async ({ page }) => {
  const state = await room(page, { live: true });
  await page.clock.runFor(1000);
  let reads = state.reads;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(300);
  expect(state.reads).toBe(reads + 1);
  await page.clock.runFor(1000);
  reads = state.reads;
  // "online" also wakes the heartbeat, which sees the newer revision.
  state.revision = 2;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(/Rev2/)).toBeVisible();
  await page.waitForTimeout(300);
  expect(state.reads - reads).toBeLessThanOrEqual(2);
  reads = state.reads;
  await page.reload();
  await expect(page.getByText(/Rev2/)).toBeVisible();
  expect(state.reads).toBeGreaterThan(reads);
});
