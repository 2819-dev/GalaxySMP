// ServerConsole: one Durable Object between the console page (galaxymc.us/console, owner only) and the small helper on the
// game server's machine (public/console-agent/agent.py). The helper connects out to here, so the server opens no port, and
// it works while the game server is stopped. Everything here only passes messages on; the log isn't stored.
import { DurableObject } from "cloudflare:workers";
import { randomToken, sha256, safeEqual, linkCode, normalizeCode } from "../lib/crypto.js";

const CODE_MINUTES = 15;
const VIEW_HOURS = 1;            // the page reconnects by itself, so a signed-out browser doesn't keep watching
const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

export class ServerConsole extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.waiting = new Map();    // action id -> resolve
  }

  agent() { return this.ctx.getWebSockets("agent").find((ws) => ws.readyState === WebSocket.OPEN && !ws.deserializeAttachment()?.gone) || null; }
  viewers() { return this.ctx.getWebSockets("viewer").filter((ws) => ws.readyState === WebSocket.OPEN); }
  send(ws, data) { try { ws.send(typeof data === "string" ? data : JSON.stringify(data)); } catch { /* gone */ } }
  toViewers(data) {
    const text = JSON.stringify(data);
    for (const ws of this.viewers()) {
      if (Date.now() - (ws.deserializeAttachment()?.at || 0) > VIEW_HOURS * 3600e3) { try { ws.close(4000, "Sign in again"); } catch { /* gone */ } continue; }
      this.send(ws, text);
    }
  }
  watching(leaving) {
    const agent = this.agent();
    if (agent) this.send(agent, { type: "watch", n: this.viewers().filter((ws) => ws !== leaving).length });
  }
  async state() {
    const s = await this.ctx.storage.get(["token", "linkedAt", "lastSeen"]);
    return { type: "link", linked: s.has("token"), online: Boolean(this.agent()), linkedAt: s.get("linkedAt") || null, lastSeen: s.get("lastSeen") || null };
  }
  async validToken(token) {
    const saved = await this.ctx.storage.get("token");
    return Boolean(saved && token && await safeEqual(await sha256(token), saved));
  }
  dropAgents(why) {
    for (const ws of this.ctx.getWebSockets("agent")) {
      ws.serializeAttachment({ gone: true });
      try { ws.close(4001, why); } catch { /* gone */ }
    }
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    const bearer = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
    if (path === "/watch") {
      const { 0: client, 1: server } = new WebSocketPair();
      const id = randomToken(9);
      this.ctx.acceptWebSocket(server, ["viewer"]);
      server.serializeAttachment({ id, at: Date.now() });
      this.send(server, await this.state());
      const agent = this.agent();
      if (agent) this.send(agent, { type: "snapshot", to: id });
      this.watching();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (path === "/agent") {
      if (!await this.validToken(bearer)) return reply({ ok: false, error: "This server isn't linked." }, 401);
      this.dropAgents("Connected again");
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server, ["agent"]);
      server.serializeAttachment({ at: Date.now() });
      await this.ctx.storage.put("lastSeen", Date.now());
      this.toViewers(await this.state());
      for (const ws of this.viewers()) this.send(server, { type: "snapshot", to: ws.deserializeAttachment()?.id });
      this.watching();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (path === "/token") return reply({ ok: await this.validToken(bearer) });
    if (path === "/link") {      // a new one-time code; the old link keeps working until it's used
      const code = linkCode(12), until = Date.now() + CODE_MINUTES * 60e3;
      await this.ctx.storage.put("code", { hash: await sha256(code), until });
      return reply({ ok: true, code, until });
    }
    if (path === "/pair") {
      const { code } = await request.json();
      const saved = await this.ctx.storage.get("code");
      if (!saved || saved.until < Date.now() || !await safeEqual(await sha256(normalizeCode(code)), saved.hash)) {
        return reply({ ok: false, error: "That code is wrong, used or too old. Get a new command on the console page." }, 403);
      }
      await this.ctx.storage.delete("code");
      const token = randomToken(32);
      await this.ctx.storage.put({ token: await sha256(token), linkedAt: Date.now() });
      this.dropAgents("Linked again");
      return reply({ ok: true, token });
    }
    if (path === "/unlink") {
      await this.ctx.storage.delete(["token", "code", "linkedAt", "lastSeen"]);
      this.dropAgents("Unlinked");
      this.toViewers(await this.state());
      return reply({ ok: true });
    }
    if (path === "/report") {      // a read-only look for the private server report (src/lib/serverreport.js)
      const agent = this.agent(), id = `report-${randomToken(9)}`;
      const snap = agent && await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 10_000);
        this.waiting.set(id, (m) => { clearTimeout(timer); resolve(m); });
        this.send(agent, { type: "snapshot", to: id });
      });
      this.waiting.delete(id);
      return reply({ ok: true, link: await this.state(), snap: snap || null });
    }
    if (path === "/do") {
      const agent = this.agent();
      if (!agent) return reply({ ok: false, error: "The server isn't connected to the website right now." }, 409);
      const { action, args } = await request.json();
      const id = randomToken(9);
      const answer = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 15_000);
        this.waiting.set(id, (m) => { clearTimeout(timer); resolve(m); });
        this.send(agent, { type: "do", id, action, args });
      });
      this.waiting.delete(id);
      if (!answer) return reply({ ok: false, error: "The server didn't answer. It may still be doing it, so check the log before you try again." }, 504);
      return answer.ok ? reply({ ok: true, job: answer.job || null, data: answer.data || null }) : reply({ ok: false, error: answer.message || "That didn't work." }, 409);
    }
    return reply({ ok: false, error: "Not found." }, 404);
  }

  async webSocketMessage(ws, raw) {
    if (!this.ctx.getTags(ws).includes("agent") || ws.deserializeAttachment()?.gone) return;   // the page only listens here
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.type === "reply") this.waiting.get(m.id)?.(m);
    else if (m.type === "snapshot" && this.waiting.has(m.to)) this.waiting.get(m.to)(m);
    else if (m.type === "snapshot") {
      const viewer = this.viewers().find((v) => v.deserializeAttachment()?.id === m.to);
      if (viewer) this.send(viewer, m);
    } else if (["log", "status", "job"].includes(m.type)) this.toViewers(m);
  }

  async webSocketClose(ws) { await this.left(ws); }
  async webSocketError(ws) { await this.left(ws); }
  async left(ws) {
    if (this.ctx.getTags(ws).includes("viewer")) return this.watching(ws);
    if (ws.deserializeAttachment()?.gone) return;      // replaced by a newer connection
    ws.serializeAttachment({ gone: true });
    if (await this.ctx.storage.get("token")) await this.ctx.storage.put("lastSeen", Date.now());
    this.toViewers(await this.state());
  }
}
