// Per-IP limits behind a reverse proxy: only the entries the trusted proxies added
// to X-Forwarded-For count, so a client cannot dodge a limit by forging the header.

import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { after, describe, it } from "node:test";
import WebSocket from "ws";
import { upgradeClientIp } from "../src/app.ts";
import { config } from "../src/config.ts";
import { newVisitor, startKobe } from "./helpers.ts";

const fakeReq = (xff: string | undefined, peer = "::ffff:10.0.0.1") =>
  ({ headers: xff === undefined ? {} : { "x-forwarded-for": xff }, socket: { remoteAddress: peer } }) as unknown as IncomingMessage;

/** Opens a /sim socket with these headers; resolves to the HTTP status of the upgrade (101 when it opened). */
function upgrade(url: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    ws.once("open", () => {
      ws.close();
      resolve(101);
    });
    ws.once("unexpected-response", (_req, res) => {
      resolve(res.statusCode ?? 0);
      ws.terminate();
    });
    ws.once("error", (err) => reject(err));
  });
}

describe("which address a per-IP limit counts", () => {
  it("on a WebSocket upgrade: the entry `hops` places from the right of X-Forwarded-For", () => {
    const xff = "6.6.6.6, 7.7.7.7, 203.0.113.5:54321";
    assert.equal(upgradeClientIp(fakeReq(xff), 1), "203.0.113.5"); // Azure / Render: one proxy, port dropped
    assert.equal(upgradeClientIp(fakeReq(xff), 2), "7.7.7.7"); // e.g. Cloudflare in front as well
    assert.equal(upgradeClientIp(fakeReq(xff), 0), "10.0.0.1"); // no proxy: the socket's peer, header ignored
    assert.equal(upgradeClientIp(fakeReq(xff), 9), "6.6.6.6"); // more hops than entries: the leftmost
    assert.equal(upgradeClientIp(fakeReq(undefined), 1), "10.0.0.1"); // no header: the socket's peer
    assert.equal(upgradeClientIp(fakeReq("[2001:db8::1]:443"), 1), "2001:db8::1");
  });

  const savedSimLimit = config.limits.simPerIpPerHour;
  after(() => {
    config.limits.simPerIpPerHour = savedSimLimit;
  });

  it("a forged leftmost X-Forwarded-For does not dodge the simulator's per-IP limit", async () => {
    config.limits.simPerIpPerHour = 2;
    const k = await startKobe({ trustProxyHops: 1 });
    config.limits.simPerIpPerHour = savedSimLimit;
    try {
      // The same client behind the proxy (rightmost entry), claiming a new address each time.
      assert.equal(await upgrade(k.ws, { "x-forwarded-for": "1.1.1.1, 198.51.100.7:40001" }), 101);
      assert.equal(await upgrade(k.ws, { "x-forwarded-for": "2.2.2.2, 198.51.100.7:40002" }), 101);
      assert.equal(await upgrade(k.ws, { "x-forwarded-for": "3.3.3.3, 198.51.100.7:40003" }), 429);
      // A different client is still let in.
      assert.equal(await upgrade(k.ws, { "x-forwarded-for": "3.3.3.3, 198.51.100.8:40004" }), 101);
    } finally {
      await k.close();
    }
  });

  it("with no proxy trusted (TRUST_PROXY_HOPS=0), X-Forwarded-For is ignored altogether", async () => {
    config.limits.simPerIpPerHour = 2;
    const k = await startKobe({ trustProxyHops: 0 });
    config.limits.simPerIpPerHour = savedSimLimit;
    try {
      assert.equal(await upgrade(k.ws, { "x-forwarded-for": "198.51.100.1" }), 101);
      assert.equal(await upgrade(k.ws, { "x-forwarded-for": "198.51.100.2" }), 101);
      assert.equal(await upgrade(k.ws, { "x-forwarded-for": "198.51.100.3" }), 429); // all from 127.0.0.1
    } finally {
      await k.close();
    }
  });

  it("HTTP routes use req.ip with one trusted proxy: forged entries on the left share the real client's limit", async () => {
    const k = await startKobe({ trustProxyHops: 1 });
    try {
      const v = newVisitor();
      const post = (xff: string) =>
        fetch(`${k.base}/api/stream`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": xff }, body: JSON.stringify({ visitorId: v }) });
      for (let i = 0; i < 120; i++) assert.equal((await post(`10.9.${i >> 8}.${i & 255}, 198.51.100.9:${5000 + i}`)).status, 200);
      assert.equal((await post("8.8.8.8, 198.51.100.9:6000")).status, 429);
      assert.equal((await post("8.8.8.8, 198.51.100.10:6000")).status, 200);
    } finally {
      await k.close();
    }
  });
});
