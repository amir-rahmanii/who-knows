import { expect, test } from "@playwright/test";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
test.skip(
  process.env.WHO_KNOWS_LOCAL_REALTIME !== "1" || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url),
  "requires isolated local Supabase",
);

test("real private channel rejects outsiders, delivers database hints and merges tabs", async () => {
  test.setTimeout(45000);
  const clients = Array.from({ length: 3 }, () =>
    createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }),
  );
  const [host, guest, outsider] = clients;
  const subscribe = (channel: RealtimeChannel) =>
    new Promise<string>((resolve) => channel.subscribe((status) => resolve(status)));
  try {
    await Promise.all(
      clients.map(async (client) => {
        const { error } = await client.auth.signInAnonymously();
        expect(error).toBeNull();
        await client.realtime.setAuth();
      }),
    );
    const { data: room, error } = await host.rpc("create_room", {
      p_request_id: crypto.randomUUID(),
      p_nickname: "Host",
    });
    expect(error).toBeNull();
    const topic = "room:" + room.roomId;
    const channel = (client: typeof host) =>
      client.channel(topic, { config: { private: true, presence: { enabled: true }, broadcast: { ack: true } } });
    const intruder = channel(outsider);
    expect(await subscribe(intruder)).toBe("CHANNEL_ERROR");
    await outsider.removeChannel(intruder);
    const hints: unknown[] = [];
    const a = channel(host)
      .on("broadcast", { event: "revision" }, (m) => hints.push(m.payload))
      .on("presence", { event: "sync" }, () => {});
    expect(await subscribe(a)).toBe("SUBSCRIBED");
    expect(await a.track({ seatId: room.seatId })).toBe("ok");
    const { data: joined, error: joinError } = await guest.rpc("join_room", {
      p_request_id: crypto.randomUUID(),
      p_nickname: "Guest",
      p_code: room.code,
    });
    expect(joinError).toBeNull();
    await expect.poll(() => hints.length).toBe(1);
    expect(hints[0]).toMatchObject({
      roomId: room.roomId,
      revision: 1,
      eventType: "revision",
      eventId: room.roomId + ":1",
    });
    const b = channel(guest);
    expect(await subscribe(b)).toBe("SUBSCRIBED");
    expect(await b.track({ seatId: joined.seatId })).toBe("ok");
    const count = () => Object.values(a.presenceState()).flat().length;
    await expect.poll(count).toBe(2);
    // A client cannot publish a room revision, even with a valid seat.
    await b.send({ type: "broadcast", event: "revision", payload: { revision: 999 } });
    await b.untrack();
    await expect.poll(count).toBe(1);
    expect(hints).toHaveLength(1);
    const tab = createClient(url, key, {
      accessToken: async () => (await guest.auth.getSession()).data.session?.access_token ?? null,
    });
    clients.push(tab);
    await tab.realtime.setAuth();
    const duplicate = channel(tab);
    expect(await subscribe(duplicate)).toBe("SUBSCRIBED");
    expect(await duplicate.track({ seatId: joined.seatId })).toBe("ok");
    await expect.poll(count).toBe(2);
    const { error: refreshError } = await guest.auth.refreshSession();
    expect(refreshError).toBeNull();
    await guest.realtime.setAuth();
    expect(await b.track({ seatId: joined.seatId })).toBe("ok");
    await expect.poll(count).toBe(3);
    await tab.removeChannel(duplicate);
    await expect.poll(count).toBe(2);
  } finally {
    await Promise.all(clients.map((c) => c.removeAllChannels()));
  }
});

test("two browsers keep a live round and receipt through refresh and offline recovery", async ({
  page: host,
  browser,
}) => {
  test.setTimeout(60000);
  const guest = await browser.newPage();
  for (const page of [host, guest]) {
    await page.route("**/*", (route) =>
      [url, "http://127.0.0.1:3197"].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
    );
    await page.routeWebSocket(/.*/, (socket) => {
      if (new URL(socket.url()).origin === url.replace("http:", "ws:")) socket.connectToServer();
      else void socket.close();
    });
  }
  try {
    await host.goto("/");
    await host.getByText("Create room").click();
    await host.getByLabel("Nickname").fill("Alex");
    await host.getByRole("dialog").getByRole("button", { name: "Create room" }).click();
    await expect(host.getByText("Live", { exact: true })).toBeVisible({ timeout: 12000 });
    const code = await host.locator("code").innerText();
    await guest.goto("/");
    await guest.getByText("Join room").click();
    await guest.getByLabel("Nickname").fill("Sam");
    await guest.getByLabel("Room code").fill(code);
    await guest.getByRole("dialog").getByRole("button", { name: "Join room" }).click();
    await expect(guest.getByText("Live", { exact: true })).toBeVisible();
    await expect(host.getByText("Sam", { exact: true })).toBeVisible();
    await guest.reload();
    await expect(guest.getByText("Live", { exact: true })).toBeVisible();
    await expect(host.getByRole("listitem").filter({ hasText: "Sam" })).toContainText("Not ready");
    await Promise.all([host, guest].map((p) => p.getByText("I’m ready").click()));
    await host.getByRole("button", { name: "Start game" }).click();
    const choices = (p: typeof host) => p.getByRole("group", { name: "Answer choices" });
    await expect(choices(host)).toBeVisible({ timeout: 10000 });
    await expect.poll(async () => choices(guest).allTextContents()).toEqual(await choices(host).allTextContents());
    const timers = await Promise.all(
      [guest, host].map(async (p) => parseFloat(await p.getByRole("timer").innerText())),
    );
    expect(Math.abs(timers[0] - timers[1])).toBeLessThan(1);
    await choices(guest).getByRole("button").first().click();
    await expect(guest.getByText("Answer locked")).toBeVisible();
    await guest.reload();
    await expect(guest.getByText("Answer locked")).toBeVisible();
    await expect(choices(guest).getByRole("button").first()).toBeDisabled();
    await host.context().setOffline(true);
    await expect(host.getByText("Reconnecting…").first()).toBeVisible();
    await expect(guest.getByText("Next round in")).toBeVisible({ timeout: 19000 });
    await host.context().setOffline(false);
    await expect(host.getByText("Next round in")).toBeVisible({ timeout: 4000 });
    const standings = async (p: typeof host) =>
      (await p.getByRole("list", { name: "Standings" }).textContent())?.replace(" (you)", "");
    await expect.poll(async () => (await standings(host)) === (await standings(guest))).toBe(true);
    await expect(host.getByText("Round 2 / 10")).toBeVisible({ timeout: 8000 });
    await expect(guest.getByText("Round 2 / 10")).toBeVisible();
  } finally {
    await guest.close();
  }
});
