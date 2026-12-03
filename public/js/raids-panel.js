// Boss raids, inside the Events channel: the live boss card (health bar + top fighters), the next raids,
// recent results and, for staff, "Schedule a boss raid". Plain text only: names go in with textContent.
import { h, openDialog, postJson, getJson, field, select } from "/js/dialog.js";

const nf = new Intl.NumberFormat();
const when = (d) => new Date(d).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const toLocalInput = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };

function topList(top, empty) {
  if (!top?.length) return h("p", { class: "text-3 small", style: "margin:0", text: empty });
  return h("ol", { class: "raid-top" }, top.map((t) => h("li", { class: t.you ? "you" : "" },
    h("span", { class: "raid-rank", text: String(t.rank) }), h("span", { class: "raid-name", text: t.name }),
    h("span", { class: "raid-dmg", text: `${nf.format(t.damage)} damage` }))));
}

function liveCard(r) {
  const pct = r.hpMax ? Math.max(0, Math.min(100, Math.round((r.hpLeft / r.hpMax) * 100))) : 100;
  const bar = h("div", { class: "raid-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct), "aria-label": `${r.name} health` },
    h("span", { style: `width:${pct}%` }));
  return h("section", { class: "panel raid-live" },
    h("div", { class: "raid-head" }, h("span", { class: "raid-pill", text: "LIVE NOW" }), h("h3", { class: "sg-title", text: r.name }),
      h("span", { class: "text-3 small", text: `${r.players} fighter${r.players === 1 ? "" : "s"}` })),
    bar, h("p", { class: "raid-hp", text: `${nf.format(r.hpLeft)} / ${nf.format(r.hpMax)} health · ${pct}%` }),
    h("p", { class: "text-2", style: "margin:6px 0 10px", text: "In game, type /raid to join the fight. Everyone who helps earns loot." }),
    h("h4", { class: "raid-sub", text: "Top fighters" }), topList(r.top, "No damage yet. Be the first!"));
}

function resultRow(r) {
  return h("div", { class: "raid-recent" },
    h("div", { class: "raid-recent-main" }, h("b", { text: r.name }), h("span", { class: `sg-status ${r.won ? "done" : "planned"}`, text: r.won ? "Defeated" : "Escaped" }),
      h("span", { class: "text-3 small", text: ` ${when(r.endedAt)}${r.seconds ? ` · ${mmss(r.seconds)}` : ""} · ${r.players} fighter${r.players === 1 ? "" : "s"}` })),
    r.top.length ? h("p", { class: "text-3 small", style: "margin:2px 0 0", text: `Top: ${r.top.map((t) => `${t.name} (${nf.format(t.damage)})`).join(", ")}` }) : null);
}

export function scheduleDialog(bosses, done, toast) {
  const boss = select("raid-boss", bosses.map((b) => [b.key, b.name]), bosses[0]?.key);
  const start = h("input", { class: "input", id: "raid-start", type: "datetime-local", value: toLocalInput(Date.now() + 3600e3) });
  openDialog({
    title: "Schedule a boss raid",
    body: h("div", { class: "form" }, field("Boss", boss, bosses.map((b) => `${b.name}: ${b.blurb}`).join(" ")),
      field("Starts", start, "In your time zone. The server starts it within 5 minutes of this time. It also appears in the calendar.")),
    actions: [{ label: "Cancel" }, { label: "Schedule", kind: "primary", onClick: async () => {
      if (!start.value) throw new Error("Choose when the raid starts.");
      await postJson("/api/raids/schedule", { boss: boss.value, startsAt: new Date(start.value).toISOString() });
      toast("Boss raid scheduled.");
      done();
    } }],
  });
}

// mounts into `el`; returns { reload, bosses() }. It keeps itself fresh (every 5 s while a boss is live, otherwise every 30 s)
export function mountRaids(el, { toast, onData }) {
  let timer = null, first = true;
  async function load() {
    if (!first && !el.isConnected) return;   // the panel was closed: stop polling
    first = false;
    let d;
    try { d = await getJson("/api/raids"); } catch { el.replaceChildren(); return; }
    onData?.(d);
    const kids = [];
    if (d.live) kids.push(liveCard(d.live));
    if (d.upcoming.length) {
      kids.push(h("section", { class: "panel raid-next" }, h("h4", { class: "raid-sub", text: "Boss raids coming up" }),
        d.upcoming.map((u) => h("div", { class: "raid-up" }, h("b", { text: u.name }), h("span", { class: "text-3 small", text: ` · ${when(u.startsAt)}` }),
          d.canManage ? h("span", { class: "raid-up-actions" },
            h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Start now", onclick: async () => {
              try { await postJson(`/api/raids/${u.id}/start`, {}); toast("The boss is on its way."); load(); } catch (e) { toast(e.message); } } }),
            h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: async () => {
              try { await postJson(`/api/raids/${u.id}/cancel`, {}); toast("Raid cancelled."); load(); } catch (e) { toast(e.message); } } })) : null))));
    }
    if (d.live && d.canManage) {
      kids.push(h("div", { class: "cx-row" }, h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "End this raid", onclick: async () => {
        try { await postJson(`/api/raids/${d.live.id}/cancel`, {}); toast("Raid ended."); load(); } catch (e) { toast(e.message); } } })));
    }
    if (d.recent.length) kids.push(h("details", { class: "cx-past" }, h("summary", { text: "Recent boss raids" }), d.recent.map(resultRow)));
    if (d.mine.raids) kids.push(h("p", { class: "text-3 small", style: "margin:0", text: `Your raids: ${d.mine.raids} joined · ${d.mine.wins} won · ${nf.format(d.mine.damage)} total damage` }));
    el.replaceChildren(...kids);
    clearTimeout(timer);
    timer = setTimeout(load, d.live ? 5000 : 30000);
  }
  load();
  return { reload: load, stop: () => clearTimeout(timer) };
}
