// Live updates for the demo page over Server-Sent Events. Every event belongs
// to one memory key (one caller), and only pages opened by that caller's
// visitor id receive it. Phone callers have no page, so their events go to
// in-process listeners (tests, logs) only.

import type { Response } from "express";
import { randomBytes } from "node:crypto";
import type { PageEvent } from "./view.ts";

type Listener = (key: string, e: PageEvent) => void;

interface Client {
  res: Response;
  key: string;
}

export class Bus {
  private clients = new Set<Client>();
  private listeners = new Set<Listener>();
  /** Short-lived stream ids, so a visitor id never has to appear in a URL. */
  private streams = new Map<string, { key: string; expires: number }>();

  issueStream(key: string): string {
    const id = randomBytes(18).toString("base64url");
    const now = Date.now();
    for (const [k, v] of this.streams) if (v.expires < now) this.streams.delete(k);
    this.streams.set(id, { key, expires: now + 120_000 });
    return id;
  }

  /** Attaches an SSE response for a stream id. Returns false if the id is unknown or expired. */
  attach(res: Response, streamId: string, hello: (key: string) => Promise<PageEvent>): boolean {
    const s = this.streams.get(streamId);
    if (!s || s.expires < Date.now()) return false;
    this.streams.delete(streamId);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const client: Client = { res, key: s.key };
    this.clients.add(client);
    void hello(s.key).then((e) => this.write(client, e)).catch(() => undefined);
    const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
    res.on("close", () => {
      clearInterval(ping);
      this.clients.delete(client);
    });
    return true;
  }

  on(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(key: string, e: PageEvent) {
    for (const fn of this.listeners) fn(key, e);
    for (const c of this.clients) if (c.key === key) this.write(c, e);
  }

  hasPage(key: string): boolean {
    for (const c of this.clients) if (c.key === key) return true;
    return false;
  }

  closeAll() {
    for (const c of this.clients) c.res.end();
    this.clients.clear();
  }

  private write(c: Client, e: PageEvent) {
    c.res.write(`data: ${JSON.stringify(e)}\n\n`);
  }
}
