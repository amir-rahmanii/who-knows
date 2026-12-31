import { expect, test } from "@playwright/test";

test("private subscription reconciles missed changes on rejoin and stops on leave", async ({ page }) => {
  const roomId = crypto.randomUUID(),
    hostSeatId = crypto.randomUUID(),
    user = crypto.randomUUID();
  let rev = 1,
    reads = 0,
    joins = 0,
    leaves = 0,
    tracks = 0,
    untracks = 0;
  let hint: (revision: number, room?: string) => void = () => {};
  let disconnect: () => void = () => {};
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({
      json: {
        access_token: "test-session",
        refresh_token: "test-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: { id: user },
      },
    }),
  );
  await page.route("**/rest/v1/rpc/**", (route) => {
    if (route.request().url().endsWith("/heartbeat_room"))
      return route.fulfill({ json: { roomId, seatId: hostSeatId, serverTime: new Date().toISOString() } });
    if (!route.request().url().endsWith("/room_snapshot")) return route.fulfill({ json: { ok: true, roomId } });
    reads++;
    return route.fulfill({
      json: {
        roomId,
        hostSeatId,
        code: "123456",
        revision: rev,
        phase: "lobby",
        serverTime: new Date().toISOString(),
        players: [
          { seatId: hostSeatId, role: "host", isSelf: true, nickname: "Player" + rev, ready: true, connected: true },
        ],
        settings: { mode: "anime-series-quiz", rounds: 10, secondsPerQuestion: 15, choicesPerQuestion: 4 },
      },
    });
  });
  // Phoenix v2 frames over the browser SDK's own WebSocket.
  await page.routeWebSocket(/realtime/, (socket) => {
    socket.onMessage((raw) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(raw.toString());
      if (event === "phx_join") {
        expect(topic).toBe("realtime:room:" + roomId);
        expect(payload.config.private).toBe(true);
        expect(payload.access_token).toBe("test-session");
        joins++;
        expect(payload.config.postgres_changes).toEqual([]);
        expect(payload.config.presence.enabled).toBe(true);
        socket.send(JSON.stringify([joinRef, ref, topic, "phx_reply", { status: "ok", response: {} }]));
        hint = (revision, room = roomId) =>
          socket.send(
            JSON.stringify([
              joinRef,
              null,
              topic,
              "broadcast",
              {
                type: "broadcast",
                event: "revision",
                payload: {
                  roomId: room,
                  gameId: null,
                  revision,
                  eventType: "revision",
                  eventId: room + ":" + revision,
                  timestamp: new Date().toISOString(),
                },
              },
            ]),
          );
        disconnect = () => socket.close({ code: 1012, reason: "restart" });
      } else if (event === "presence") {
        if (payload.event === "track") {
          expect(payload.payload).toEqual({ seatId: hostSeatId });
          tracks++;
        } else if (payload.event === "untrack") untracks++;
        socket.send(JSON.stringify([joinRef, ref, topic, "phx_reply", { status: "ok", response: {} }]));
      } else if (event === "phx_leave") {
        leaves++;
        socket.send(JSON.stringify([joinRef, ref, topic, "phx_reply", { status: "ok", response: {} }]));
      }
    });
  });
  await page.goto("/room/" + roomId);
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect(page.getByText(/Player1/)).toBeVisible();
  rev = 3;
  hint(3);
  await expect(page.getByText(/Player3/)).toBeVisible({ timeout: 1200 });
  const before = reads;
  hint(3);
  hint(2);
  hint(4, crypto.randomUUID());
  await page.waitForTimeout(150);
  expect(reads).toBe(before);
  disconnect();
  rev = 5;
  await expect.poll(() => joins).toBe(2);
  await expect(page.getByText(/Player5/)).toBeVisible();
  await expect.poll(() => tracks).toBe(2);
  const previousLeaves = leaves;
  await page.getByText("Leave room").click();
  await expect(page.getByText("Create room")).toBeVisible();
  await expect.poll(() => leaves).toBe(previousLeaves + 1);
  expect(untracks).toBe(1);
  const end = reads;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.waitForTimeout(200);
  expect(reads).toBe(end);
});
