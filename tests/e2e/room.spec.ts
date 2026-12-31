import { expect, test } from "@playwright/test";
import type { LobbySnapshot, MatchView } from "../../lib/room/commands";

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket(/realtime/, () => {});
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
});

test("host can ready up, start, lock one answer, see the reveal and finish", async ({ page }) => {
  const roomId = crypto.randomUUID();
  const hostSeatId = crypto.randomUUID();
  const players: LobbySnapshot["players"] = [
    { seatId: hostSeatId, role: "host", nickname: "Alex", isSelf: true, ready: false, connected: true },
    { seatId: crypto.randomUUID(), role: "guest", nickname: "Sam", isSelf: false, ready: true, connected: true },
  ];
  const match: MatchView = {
    id: crypto.randomUUID(),
    round: 1,
    totalRounds: 10,
    revision: 1,
    phase: "countdown",
    phaseStartedAt: "",
    phaseDeadlineAt: "",
    prompt: null,
    options: null,
    mine: null,
    award: null,
    correctOptionId: null,
    standings: players.map(({ seatId, nickname }) => ({ seatId, nickname, rank: 1, score: 0 })),
  };
  let playing = false;
  let answers = 0;
  await page.route("**/rest/v1/rpc/**", async (route) => {
    const rpc = route.request().url().split("/").pop();
    if (rpc === "create_room")
      return route.fulfill({ json: { ok: true, roomId, code: "004207", seatId: hostSeatId, revision: 0 } });
    if (rpc === "set_ready") players[0].ready = true;
    if (rpc === "start_match") {
      playing = true;
      return route.fulfill({ json: { ok: true, matchId: match.id } });
    }
    if (rpc === "submit_answer") {
      answers++;
      match.mine = { optionId: route.request().postDataJSON().p_option_id };
      return route.fulfill({ json: { ok: true, round: match.round, optionId: match.mine.optionId } });
    }
    if (rpc === "heartbeat_room")
      return route.fulfill({ json: { roomId, seatId: hostSeatId, serverTime: new Date().toISOString() } });
    if (rpc === "set_ready") return route.fulfill({ json: { roomId, ready: true, revision: 1 } });
    if (rpc === "room_snapshot") {
      const serverTime = new Date().toISOString();
      return route.fulfill({
        json: {
          roomId,
          code: "004207",
          phase: playing ? "playing" : "lobby",
          hostSeatId,
          players,
          settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
          revision: 1,
          serverTime,
          match: playing
            ? { ...match, phaseStartedAt: serverTime, phaseDeadlineAt: new Date(Date.now() + 15000).toISOString() }
            : null,
        },
      });
    }
    return route.fulfill({ json: { ok: true } });
  });
  async function refresh() {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  }
  async function check(name: string) {
    await expect(page.locator("body")).toContainText(name);
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [1280, 800],
    ]) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  }
  await page.goto("/");
  await page.getByText("Create room").click();
  await page.getByLabel("Nickname").fill("Alex");
  await page.getByRole("dialog").getByText("Create room", { exact: true }).last().click();
  await check("Waiting room");
  const start = page.getByRole("button", { name: "Start game" });
  await expect(start).toBeDisabled();
  await page.getByText("I’m ready").click();
  await start.click();
  await check("Get ready");
  match.phase = "answering";
  match.prompt = { kind: "text", text: "Which show features this character?" };
  match.options = ["First", "Second", "Third", "Fourth"].map((label) => ({ label, id: label }));
  await refresh();
  await check("Which show");
  await page.getByRole("button", { name: "First" }).click();
  await expect(page.getByText("Answer locked")).toBeVisible();
  await expect(page.getByRole("button", { name: "Second" })).toBeDisabled();
  expect(answers).toBe(1);
  match.phase = "reveal";
  match.award = { points: 800, correct: true };
  match.correctOptionId = "First";
  match.standings[0].score = 800;
  match.standings[1].rank = 2;
  await refresh();
  await check("Correct!");
  match.round++;
  match.phase = "answering";
  match.mine = null;
  match.award = null;
  match.correctOptionId = null;
  match.prompt = {
    kind: "image",
    alt: "Name the show",
    mediaUrl: "http://127.0.0.1:3100/night.webp",
    mediaKey: "test",
  };
  await refresh();
  await check("Picture round");
  await expect(page.getByRole("button", { name: "First" })).toBeEnabled();
  await expect(page.locator("figure img")).toBeVisible();
  match.round++;
  match.prompt = { kind: "audio", themeType: "opening", mediaUrl: "https://example.invalid/media", mediaKey: "test" };
  let requests = 0;
  await page.route("**/api/rooms/*/clip**", (route) => {
    if (!requests++) return route.fulfill({ status: 404 });
    // Silent PCM so the browser runs its native playback lifecycle without loading a third-party track.
    const body = Buffer.alloc(8000 * 15 + 44, 128);
    body.write("RIFF");
    body.writeUInt32LE(body.length - 8, 4);
    body.write("WAVEfmt ", 8);
    body.writeUInt32LE(16, 16);
    body.writeUInt16LE(1, 20);
    body.writeUInt16LE(1, 22);
    body.writeUInt32LE(8000, 24);
    body.writeUInt32LE(8000, 28);
    body.writeUInt16LE(1, 32);
    body.writeUInt16LE(8, 34);
    body.write("data", 36);
    body.writeUInt32LE(body.length - 44, 40);
    return route.fulfill({ contentType: "audio/wav", body });
  });
  const gradientErrors: string[] = [];
  page.on("pageerror", (error) => {
    if (error.message.includes("addColorStop")) gradientErrors.push(error.message);
  });
  // Force both missing and malformed tokens during the initial paint and resizes.
  const missingTheme = await page.addStyleTag({
    content:
      "canvas { --color-gold: initial; --color-coral: invalid; --color-orchid: initial; --color-wave: initial; }",
  });
  await refresh();
  await check("Opening theme");
  expect(gradientErrors).toEqual([]);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Listening", { exact: true })).toBeVisible();
  await expect(page.getByText("0:01", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /restart|replay/i })).toHaveCount(0);
  expect(gradientErrors).toEqual([]);
  const ribbons = page.locator("canvas");
  async function hasPaint() {
    return ribbons.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d")!;
      return ctx.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data.some((value) => value > 0);
    });
  }
  await expect.poll(hasPaint).toBe(true);
  await missingTheme.evaluate((node) => node.parentNode?.removeChild(node));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(hasPaint).toBe(true);
  await expect(ribbons).toHaveCSS("--color-gold", "#ffdf49");
  expect(gradientErrors).toEqual([]);
  expect(requests).toBe(2);

  await page.context().setOffline(true);
  match.phase = "finished";
  await page.context().setOffline(false);
  await check("Final results");
  await expect(page.getByText("800", { exact: true })).toBeVisible();
  await expect(page.getByText("Winner · Alex")).toBeVisible();
  await page.getByText("Leave room").click();
  await expect(page.getByText("Create room")).toBeVisible();
});
test("guests can retry a code, join and ready up without host controls", async ({ page }) => {
  const roomId = crypto.randomUUID();
  const hostSeatId = crypto.randomUUID();
  const seatId = crypto.randomUUID();
  let ready = false;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/rest/v1/rpc/**", (route) => {
    const rpc = route.request().url().split("/").pop();
    if (rpc === "join_room")
      return route.fulfill({
        json:
          route.request().postDataJSON().p_code === "004207"
            ? { ok: true, roomId, code: "004207", seatId, revision: 0 }
            : { ok: false, code: "unavailable" },
      });
    if (rpc === "set_ready") ready = true;
    if (rpc === "heartbeat_room")
      return route.fulfill({ json: { roomId, seatId: hostSeatId, serverTime: new Date().toISOString() } });
    if (rpc === "set_ready") return route.fulfill({ json: { roomId, ready: true, revision: 1 } });
    if (rpc === "room_snapshot")
      return route.fulfill({
        json: {
          roomId,
          hostSeatId,
          code: "004207",
          phase: "lobby",
          revision: 1,
          serverTime: new Date().toISOString(),
          settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
          players: [
            { seatId: hostSeatId, role: "host", nickname: "Alex", isSelf: false, ready: false, connected: false },
            { seatId, role: "guest", nickname: "Sam", isSelf: true, ready, connected: true },
          ],
        },
      });
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/");
  await page.getByText("Join room").click();
  const join = page.getByRole("dialog").getByRole("button", { name: "Join room" });
  await page.getByLabel("Nickname").fill("Sam");
  await page.getByLabel("Room code").fill("123456");
  await join.click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("unavailable");
  await page.getByLabel("Room code").fill("004207");
  await join.click();
  await expect(page.getByText("Waiting room")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start game" })).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "Alex" })).toContainText("Reconnecting");
  await page.getByText("I’m ready").click();
  await expect(page.getByText("Waiting for the host to start…")).toBeVisible();
});

test("queues wakeups during reads, rejects stale snapshots and retries a missed deadline", async ({ page }) => {
  const roomId = crypto.randomUUID(),
    hostSeatId = crypto.randomUUID(),
    id = crypto.randomUUID();
  let revision = 1,
    advances = 0,
    reads = 0;
  const blocked = Promise.withResolvers<void>();
  let block = false;
  const deadline = new Date(Date.now() + 60000).toISOString();
  await page.route("**/rest/v1/rpc/**", async (route) => {
    const rpc = route.request().url().split("/").pop();
    if (rpc === "advance_match") {
      advances++;
      if (advances === 1) return route.fulfill({ json: { ok: true, advanced: false, reason: "early" } });
      revision = 4;
      return route.fulfill({ json: { ok: true, advanced: true } });
    }
    if (rpc === "heartbeat_room")
      return route.fulfill({ json: { roomId, seatId: hostSeatId, serverTime: new Date().toISOString() } });
    if (rpc !== "room_snapshot") return route.fulfill({ json: { ok: true } });
    reads++;
    const rev = revision,
      time = new Date().toISOString();
    if (block) {
      block = false;
      await blocked.promise;
    }
    return route.fulfill({
      json: {
        roomId,
        hostSeatId,
        code: "123456",
        revision: rev,
        phase: "playing",
        serverTime: time,
        players: [{ seatId: hostSeatId, role: "host", isSelf: true, nickname: "Alex", ready: true, connected: true }],
        settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
        match: {
          id,
          round: rev,
          totalRounds: 10,
          revision: rev,
          phase: "countdown",
          phaseStartedAt: rev === 3 ? new Date(Date.now() - 3000).toISOString() : time,
          phaseDeadlineAt: rev === 3 ? time : deadline,
          prompt: null,
          options: null,
          mine: null,
          award: null,
          correctOptionId: null,
          standings: [],
        },
      },
    });
  });
  // Wakes closer together than the hook's dedupe window count as one.
  const wake = async () => {
    await page.waitForTimeout(600);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  };
  await page.goto("/room/" + roomId);
  await expect(page.getByText("Round 1 / 10")).toBeVisible();
  block = true;
  const initial = reads;
  await wake();
  await expect.poll(() => reads).toBeGreaterThan(initial);
  revision = 2;
  await wake();
  blocked.resolve();
  await expect(page.getByText("Round 2 / 10")).toBeVisible({ timeout: 1200 });
  revision = 1;
  await Promise.all([page.waitForResponse(/room_snapshot/), wake()]);
  await page.waitForTimeout(100);
  await expect(page.getByText("Round 2 / 10")).toBeVisible({ timeout: 300 });
  revision = 3;
  await wake();
  await expect(page.getByText("Round 4 / 10")).toBeVisible();
  expect(advances).toBe(2);
  await page.reload();
  await expect(page.getByText("Round 4 / 10")).toBeVisible();
});
