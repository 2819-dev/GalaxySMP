import { flooding, closeFlooder } from "../lib/flood.js";
// StreamRoom: one Durable Object per live Stage (like Discord Stages: speakers talk, share their screen or
// camera; the audience listens, chats, reacts and can raise their hand to speak).
//
// Video and audio never pass through here. People on the stream ("on stage") send their mic, camera or
// screen to Cloudflare Realtime, and viewers receive them from there (the same relay voice chat uses).
// This object only coordinates: who is on stage, who may pull which tracks, the live chat, reactions,
// bringing a viewer on stage, and ending the stream. The stream itself is a row in Postgres (streams).
import { DurableObject } from "cloudflare:workers";
import { getDb } from "../lib/db.js";
import { checkMessage, compileWordList, findProfanity } from "../lib/filter.js";
import { refreshGameAddresses } from "../lib/gameaddresses.js";

const RTC_BASE = "https://rtc.live.cloudflare.com/v1/apps";
const CHAT_KEEP = 80;
const MAX_STAGE = 8;
const MAX_VIEWERS = 150;                 // keeps relay usage (and cost) in check
const IDLE_END_MS = 10 * 60 * 1000;      // nobody on stage for 10 minutes: the stream ends by itself
export const REACTIONS = ["❤️", "😂", "🔥", "👏", "😮", "🎉"];

export class StreamRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.info = (await ctx.storage.get("info")) || null;   // { id, title, kind, status }
      this.chat = (await ctx.storage.get("chat")) || [];
      this.idleSince = (await ctx.storage.get("idleSince")) || null;
      this.poll = (await ctx.storage.get("poll")) || null;      // { id, q, options, votes: { userId: i }, open }
    });
  }

  // ---------- helpers ----------
  sockets() { return this.ctx.getWebSockets("viewer").filter((ws) => !ws.deserializeAttachment()?.gone); }
  people() {
    const byId = new Map();  // one entry per member (newest tab wins)
    for (const ws of this.sockets()) { const a = ws.deserializeAttachment(); if (a) byId.set(a.id, { ws, a }); }
    return byId;
  }
  send(ws, data) { try { ws.send(JSON.stringify(data)); } catch { /* gone */ } }
  broadcast(data) { const t = JSON.stringify(data); for (const ws of this.sockets()) { try { ws.send(t); } catch { /* gone */ } } }
  update(ws, patch) { const a = { ...ws.deserializeAttachment(), ...patch }; ws.serializeAttachment(a); return a; }

  async rtc(method, path, body) {
    const res = await fetch(`${RTC_BASE}/${this.env.REALTIME_APP_ID}${path}`, {
      method, headers: { Authorization: `Bearer ${this.env.REALTIME_APP_SECRET}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.errorCode) throw new Error(data.errorDescription || `stream relay error ${res.status}`);
    return data;
  }

  stageEntry(a) {
    return { id: a.id, username: a.username, head: a.head, mic: Boolean(a.mic), cam: Boolean(a.cam), screen: Boolean(a.screen),
      guest: Boolean(a.guest), tracks: (a.tracks || []).map((t) => t.kind), pub: (a.tracks || []).map((t) => t.name).join(",") };
  }
  state() {
    const all = [...this.people().values()].map(({ a }) => a);
    return {
      type: "state", info: this.info,
      stage: all.filter((a) => a.onStage).map((a) => this.stageEntry(a)),
      viewers: all.length,
      invited: all.filter((a) => a.invited).map((a) => a.id),
      hands: all.filter((a) => a.hand && !a.onStage).map((a) => ({ id: a.id, username: a.username, head: a.head })),
      recording: all.filter((a) => a.recording).map((a) => a.username),   // everyone sees a "Recording" sign
      poll: this.pollOut(),
    };
  }
  pollOut() {
    const p = this.poll;
    if (!p) return null;
    const counts = p.options.map(() => 0);
    for (const i of Object.values(p.votes || {})) if (counts[i] !== undefined) counts[i] += 1;
    return { id: p.id, q: p.q, options: p.options, counts, total: Object.keys(p.votes || {}).length, open: p.open };
  }
  sendState() { this.broadcast(this.state()); this.ctx.waitUntil(this.trackIdle()); }

  // Remember when the stage went empty; the alarm ends the stream after a while.
  async trackIdle() {
    if (this.info?.status !== "live") return;
    const anyone = [...this.people().values()].some(({ a }) => a.onStage);
    if (anyone && this.idleSince) { this.idleSince = null; await this.ctx.storage.delete("idleSince"); }
    if (!anyone && !this.idleSince) { this.idleSince = Date.now(); await this.ctx.storage.put("idleSince", this.idleSince); }
    await this.ensureAlarm();
  }
  async ensureAlarm() {
    if (this.info?.status === "live" && !(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 60_000);
  }
  async alarm() {
    if (this.info?.status !== "live") return;
    const anyone = [...this.people().values()].some(({ a }) => a.onStage);
    if (!anyone && this.idleSince && Date.now() - this.idleSince > IDLE_END_MS) return this.end("Nobody spoke for 10 minutes, so the stage closed.", "auto");
    // keep the peak viewer count up to date
    const n = this.people().size;
    if (n) await getDb(this.env)`UPDATE streams SET peak_viewers = greatest(peak_viewers, ${n}) WHERE id = ${this.info.id}`.catch(() => {});
    await this.ctx.storage.setAlarm(Date.now() + 60_000);
  }

  async end(reason, by) {
    if (!this.info || this.info.status === "ended") return;
    this.info = { ...this.info, status: "ended" };
    await this.ctx.storage.put("info", this.info);
    await this.ctx.storage.delete("chat");
    await this.ctx.storage.delete("poll");
    await this.ctx.storage.delete("kicked");
    this.chat = []; this.poll = null; this.kicked = new Set();
    const n = this.people().size;
    await getDb(this.env)`UPDATE streams SET status = 'ended', ended_at = now(), ended_by = ${String(by || "").slice(0, 40)},
                           peak_viewers = greatest(peak_viewers, ${n}) WHERE id = ${this.info.id} AND status <> 'ended'`.catch((e) => console.error("stream end", e));
    this.broadcast({ type: "ended", reason });
    for (const ws of this.sockets()) { try { ws.close(1000, "ended"); } catch { /* gone */ } }
  }

  async captionWords() {   // bad words in captions are shown as •••
    if (this.capWords && Date.now() - this.capWordsAt < 60_000) return this.capWords;
    await refreshGameAddresses(getDb(this.env));   // game addresses may be shared (lib/filter.js)
    this.capWords = compileWordList(await getDb(this.env)`SELECT word, match FROM filter_words WHERE NOT EXISTS (SELECT 1 FROM economy_config WHERE key = 'chatfilter_off')`);
    this.capWordsAt = Date.now();
    return this.capWords;
  }

  // ---------- connections ----------
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/start") {          // the stream went live (or its details changed)
      const info = await request.json();
      const wasBackstage = this.info?.status === "backstage";
      this.info = { id: info.id, title: info.title, kind: info.kind === "podcast" ? "podcast" : "live", status: info.status, speakMode: info.speakMode || "hand", chatOn: info.chatOn !== false };
      if (wasBackstage && info.status === "live") this.broadcast({ type: "golive" });
      await this.ctx.storage.put("info", this.info);
      if (info.status === "live") {
        this.idleSince = this.idleSince || Date.now();   // until someone goes on stage
        await this.ctx.storage.put("idleSince", this.idleSince);
        await this.ensureAlarm();
      }
      this.sendState();
      return Response.json({ ok: true });
    }
    if (url.pathname === "/internal/end") {
      const b = await request.json();
      await this.end(b.reason || "The stage ended.", b.by);
      return Response.json({ ok: true });
    }
    if (url.pathname === "/internal/count") {
      return Response.json({ viewers: this.people().size, stage: [...this.people().values()].filter(({ a }) => a.onStage).map(({ a }) => a.username) });
    }
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const user = JSON.parse(request.headers.get("X-GSMP-User"));
    if (!this.info || (this.info.status !== "live" && this.info.status !== "backstage")) return new Response("This stage isn't live.", { status: 409 });
    this.kicked ||= new Set((await this.ctx.storage.get("kicked")) || []);
    if (this.kicked.has(Number(user.id)) && !user.manage && !user.mod) return new Response("A host removed you from this stage.", { status: 403 });
    if (this.info.status === "backstage" && !user.manage && !user.stage && !user.mod) return new Response("This stage hasn't started yet.", { status: 409 });
    const people = this.people();
    if (!people.has(user.id) && people.size >= MAX_VIEWERS && !user.manage && !user.stage && !user.mod) {
      return new Response("This stage is full right now.", { status: 409 });
    }
    for (const old of this.ctx.getWebSockets(`user:${user.id}`)) {
      this.send(old, { type: "closed", reason: "You opened this stage in another tab." });
      try { old.serializeAttachment({ ...(old.deserializeAttachment() || {}), gone: true }); old.close(4003, "replaced"); } catch { /* gone */ }
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, ["viewer", `user:${user.id}`]);
    server.serializeAttachment({ ...user, onStage: false, invited: false, guest: false, sessionId: null, tracks: [], mic: false, cam: false, screen: false, lastChat: 0 });
    this.send(server, { type: "hello", you: user.id, rights: { manage: user.manage, stage: user.stage, mod: user.mod, record: Boolean(user.manage || user.owner) }, chat: this.chat, reactions: REACTIONS, myVote: this.poll?.votes?.[user.id] ?? null });
    this.sendState();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketClose(ws) { await this.leave(ws); }
  async webSocketError(ws) { await this.leave(ws); }
  async leave(ws) {
    const a = ws.deserializeAttachment();
    if (a) ws.serializeAttachment({ ...a, gone: true });
    try { ws.close(1000, "bye"); } catch { /* gone */ }
    this.sendState();
  }

  // ---------- messages ----------
  async webSocketMessage(ws, raw) {
    let msg;
    try { msg = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); } catch { return; }
    const a = ws.deserializeAttachment();
    if (!a || a.gone) return;
    if (flooding(ws)) return closeFlooder(ws);
    const reply = (data) => this.send(ws, { type: "reply", req: msg.req, ...data });
    if (msg.type === "rtc.session" && flooding(ws, "rtc", 0.4, 4)) return reply({ error: "Slow down a little." });
    try {
      await this.onMessage(ws, a, msg, reply);
    } catch (e) {
      console.error("stream error", e);
      if (msg.req) reply({ error: e.message || "Something went wrong." });
    }
  }

  async onMessage(ws, a, msg, reply) {
    const people = this.people();
    const target = (id) => people.get(Number(id));
    switch (msg.type) {
      // --- media relay ---
      case "rtc.session": {   // "sub": receiving (everyone), "pub": sending (people on stage). One connection each.
        // a receive-only connection sends a first offer (a data channel) so the session is connected before pulling
        const data = await this.rtc("POST", "/sessions/new", msg.sdp ? { sessionDescription: { type: "offer", sdp: String(msg.sdp) } } : undefined);
        if (msg.role === "pub") {
          if (!a.onStage) throw new Error("You're not a speaker.");
          this.update(ws, { pubSessionId: data.sessionId, tracks: [] });
        } else this.update(ws, { sessionId: data.sessionId });
        return reply({ ok: true, answer: data.sessionDescription || null });
      }
      case "rtc.push": {   // go on stage: send mic (+ camera/screen for video streams)
        if (!a.onStage) throw new Error("You're not a speaker.");
        if (!a.pubSessionId) throw new Error("No stage connection.");
        const want = (Array.isArray(msg.tracks) ? msg.tracks : []).slice(0, 2)
          .map((t) => ({ mid: String(t.mid), kind: t.kind === "video" ? "video" : "audio" }))
          .filter((t) => t.kind === "audio" || this.info?.kind !== "podcast");   // podcasts are voice only
        if (!want.length) throw new Error("Nothing to send.");
        const tracks = want.map((t) => ({ ...t, name: `${t.kind[0]}${a.id}-${Date.now().toString(36)}` }));
        const data = await this.rtc("POST", `/sessions/${a.pubSessionId}/tracks/new`, {
          sessionDescription: { type: "offer", sdp: String(msg.sdp) },
          tracks: tracks.map((t) => ({ location: "local", mid: t.mid, trackName: t.name })),
        });
        this.update(ws, { tracks: tracks.map((t) => ({ kind: t.kind, name: t.name })), mic: true, cam: Boolean(msg.cam), screen: Boolean(msg.screen) });
        this.sendState();
        return reply({ ok: true, answer: data.sessionDescription });
      }
      case "rtc.pull": {   // receive the tracks of people on stage
        if (!a.sessionId) throw new Error("No stage connection.");
        const wanted = (Array.isArray(msg.owners) ? msg.owners : []).slice(0, MAX_STAGE);
        const list = [];
        for (const id of wanted) {
          const p = target(id);
          if (!p || !p.a.onStage || p.a.id === a.id || !p.a.pubSessionId) continue;
          for (const t of p.a.tracks || []) list.push({ owner: p.a.id, kind: t.kind, sessionId: p.a.pubSessionId, trackName: t.name });
        }
        if (!list.length) return reply({ ok: true, tracks: [] });
        const data = await this.rtc("POST", `/sessions/${a.sessionId}/tracks/new`, {
          tracks: list.map((t) => ({ location: "remote", sessionId: t.sessionId, trackName: t.trackName })),
        });
        const tracks = (data.tracks || []).filter((t) => !t.errorCode && t.mid).map((t) => {
          const src = list.find((s) => s.trackName === t.trackName && s.sessionId === t.sessionId);
          return src ? { mid: t.mid, owner: src.owner, kind: src.kind } : null;
        }).filter(Boolean);
        return reply({ ok: true, tracks, offer: data.requiresImmediateRenegotiation ? data.sessionDescription : null });
      }
      case "rtc.renegotiate": {
        await this.rtc("PUT", `/sessions/${a.sessionId}/renegotiate`, { sessionDescription: { type: "answer", sdp: String(msg.sdp) } });
        return reply({ ok: true });
      }
      case "rtc.close": {
        const mids = (Array.isArray(msg.mids) ? msg.mids : []).map(String).slice(0, 20);
        if (!mids.length || !a.sessionId) return reply({ ok: true });
        const data = await this.rtc("PUT", `/sessions/${a.sessionId}/tracks/close`, {
          tracks: mids.map((mid) => ({ mid })), sessionDescription: msg.sdp ? { type: "offer", sdp: String(msg.sdp) } : undefined, force: !msg.sdp,
        });
        return reply({ ok: true, answer: data.sessionDescription || null });
      }
      case "media": {      // mic / camera / screen switched on or off (for the tiles everyone sees)
        if (!a.onStage) return reply({ ok: true });
        this.update(ws, { mic: Boolean(msg.mic), cam: Boolean(msg.cam), screen: Boolean(msg.screen) });
        this.sendState();
        return reply({ ok: true });
      }

      // --- the stage ---
      case "stage.join": {
        if (!a.stage && !a.invited) throw new Error("Only the stage's hosts can speak. Raise your hand to ask.");
        const onStage = [...people.values()].filter(({ a: x }) => x.onStage).length;
        if (onStage >= MAX_STAGE) throw new Error(`Up to ${MAX_STAGE} people can speak at once.`);
        this.update(ws, { onStage: true, guest: !a.stage, invited: false, hand: false });
        this.sendState();
        return reply({ ok: true });
      }
      case "stage.leave": {
        this.update(ws, { onStage: false, guest: false, tracks: [], pubSessionId: null, mic: false, cam: false, screen: false });
        this.sendState();
        return reply({ ok: true });
      }
      case "stage.invite": {   // bring a viewer on stage (a call-in)
        if (!a.manage) throw new Error("Only the stage's hosts can do that.");
        const p = target(msg.id);
        if (!p) throw new Error("They're not watching any more.");
        if (p.a.onStage) return reply({ ok: true });
        this.update(p.ws, { invited: true });
        this.send(p.ws, { type: "invited", by: a.username });
        this.sendState();
        return reply({ ok: true });
      }
      case "stage.decline": {
        this.update(ws, { invited: false, hand: false });
        this.sendState();
        return reply({ ok: true });
      }
      case "hand": {   // raise / lower your hand to ask to speak
        if (a.onStage) return reply({ ok: true });
        if (msg.up && this.info?.speakMode === "invite") throw new Error("On this stage, the hosts invite people to speak.");
        this.update(ws, { hand: Boolean(msg.up) });
        this.sendState();
        if (msg.up) for (const { ws: w, a: x } of people.values()) if (x.manage) this.send(w, { type: "hand", username: a.username });
        return reply({ ok: true });
      }
      case "hand.dismiss": {
        if (!a.manage && !a.mod) throw new Error("Only the stage's hosts can do that.");
        const p = target(msg.id);
        if (p) { this.update(p.ws, { hand: false }); this.send(p.ws, { type: "hand.lowered" }); }
        this.sendState();
        return reply({ ok: true });
      }
      case "stage.remove": {
        if (!a.manage && !a.mod) throw new Error("Only the stage's hosts can do that.");
        const p = target(msg.id);
        if (p) {
          this.update(p.ws, { onStage: false, guest: false, invited: false, tracks: [], pubSessionId: null, mic: false, cam: false, screen: false });
          this.send(p.ws, { type: "removed" });
        }
        this.sendState();
        return reply({ ok: true });
      }

      // --- chat and reactions ---
      case "chat": {
        if (this.info?.chatOn === false && !a.manage && !a.mod) throw new Error("The hosts turned the chat off.");
        const now = Date.now();
        if (now - (a.lastChat || 0) < 1200) throw new Error("Slow down a little.");
        const words = await this.captionWords();
        const check = checkMessage(String(msg.text || ""), words, { allowLinks: false, maxLength: 200 });
        if (!check.ok) throw new Error(check.message || "That message isn't allowed.");
        if (!check.text.trim()) return reply({ ok: true });
        this.update(ws, { lastChat: now });
        const m = { id: crypto.randomUUID().slice(0, 8), userId: a.id, username: a.username, head: a.head, text: check.text, at: now,
          host: Boolean(a.manage || a.stage), staff: Boolean(a.mod) };
        this.chat = [...this.chat, m].slice(-CHAT_KEEP);
        await this.ctx.storage.put("chat", this.chat);
        this.broadcast({ type: "chat", message: m });
        return reply({ ok: true });
      }
      case "chat.delete": {
        if (!a.manage && !a.mod) throw new Error("Only the stage's hosts and staff can do that.");
        this.chat = this.chat.filter((m) => m.id !== String(msg.id));
        await this.ctx.storage.put("chat", this.chat);
        this.broadcast({ type: "chat.deleted", id: String(msg.id) });
        return reply({ ok: true });
      }
      case "kick": {   // remove a viewer from this stream
        if (!a.manage && !a.mod) throw new Error("Only the stage's hosts and staff can do that.");
        const p = target(msg.id);
        if (p && !p.a.manage) {
          this.kicked ||= new Set((await this.ctx.storage.get("kicked")) || []);
          this.kicked.add(Number(p.a.id));
          await this.ctx.storage.put("kicked", [...this.kicked].slice(-500));
          this.send(p.ws, { type: "closed", reason: "A host removed you from this stage." });
          this.update(p.ws, { gone: true });
          try { p.ws.close(4004, "removed"); } catch { /* gone */ }
        }
        this.sendState();
        return reply({ ok: true });
      }
      case "react": {
        if (!REACTIONS.includes(msg.emoji)) return;
        const now = Date.now();
        if (now - (a.lastReact || 0) < 300) return;
        this.update(ws, { lastReact: now });
        this.broadcast({ type: "react", emoji: msg.emoji });
        return;
      }
      case "countdown": {   // backstage: everyone backstage sees 3, 2, 1 before the stage goes live
        if (!a.manage) throw new Error("Only the stage's hosts can do that.");
        this.broadcast({ type: "countdown", by: a.username });
        return reply({ ok: true });
      }
      case "poll.start": {   // { q, options: [2..4] }
        if (!a.manage) throw new Error("Only the stage's hosts can ask a poll.");
        const words = await this.captionWords();
        const tidy = (t, max) => {
          const c = checkMessage(String(t || ""), words, { allowLinks: false, maxLength: max });
          if (!c.ok) throw new Error(c.message || "That isn't allowed.");
          return c.text.replace(/\s+/g, " ").trim();
        };
        const q = tidy(msg.q, 120);
        const options = (Array.isArray(msg.options) ? msg.options : []).map((o) => tidy(o, 40)).filter(Boolean).slice(0, 4);
        if (!q || options.length < 2) throw new Error("Add a question and at least 2 answers.");
        this.poll = { id: crypto.randomUUID().slice(0, 8), q, options, votes: {}, open: true };
        await this.ctx.storage.put("poll", this.poll);
        this.sendState();
        return reply({ ok: true });
      }
      case "poll.vote": {
        const p = this.poll;
        if (!p || !p.open || String(msg.id) !== p.id) throw new Error("This poll is closed.");
        const i = Number(msg.i);
        if (!Number.isInteger(i) || i < 0 || i >= p.options.length) return reply({ ok: true });
        p.votes[a.id] = i;
        await this.ctx.storage.put("poll", p);
        this.sendState();
        return reply({ ok: true });
      }
      case "poll.end": {   // close it (results stay up) or remove it
        if (!a.manage && !a.mod) throw new Error("Only the stage's hosts can do that.");
        if (msg.remove || !this.poll) { this.poll = null; await this.ctx.storage.delete("poll"); }
        else { this.poll.open = false; await this.ctx.storage.put("poll", this.poll); }
        this.sendState();
        return reply({ ok: true });
      }
      case "end": {
        if (!a.manage && !a.mod) throw new Error("Only the stage's hosts and staff can end it.");
        await this.end(a.manage ? "The host ended the stage." : "Staff ended this stage.", a.username);
        return;
      }
      case "record": {   // hosts and the site Owner record the stage on their own device; everyone is told
        if (!a.manage && !a.owner) throw new Error("Only the stage's hosts can record it.");
        this.update(ws, { recording: Boolean(msg.on) });
        this.sendState();
        return reply({ ok: true });
      }
      case "caption": {  // live captions: a speaker's browser turns their voice into text and sends it here
        if (!a.onStage) return;
        const now = Date.now();
        if (!msg.final && now - (a.lastCap || 0) < 250) return;
        this.update(ws, { lastCap: now });
        const words = await this.captionWords();
        const text = String(msg.text || "").slice(-220).split(/(\s+)/).map((w) => (w.trim() && findProfanity(w, words) ? "•".repeat(Math.min(w.length, 5)) : w)).join("");
        this.broadcast({ type: "caption", id: a.id, username: a.username, text, final: Boolean(msg.final) });
        return;
      }
      case "viewers": {   // the list of people watching (for hosts: bring on stage, remove)
        if (!a.manage && !a.mod) throw new Error("Only the stage's hosts can see that.");
        return reply({ ok: true, viewers: [...people.values()].map(({ a: x }) => ({ id: x.id, username: x.username, head: x.head, onStage: Boolean(x.onStage), host: Boolean(x.stage || x.manage) })) });
      }
    }
  }
}
