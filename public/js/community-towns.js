// #Town Chat: every player town, its chat, its people, its shared plots and its mayor elections.
// Anyone can browse towns and read their chats; only a town's citizens, officials and mayor can post.
// All text goes in with textContent, never as HTML.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";
import { iconEl } from "/js/site.js";
import { faceSvg } from "/js/face.js";
const moneyExact = (c) => `$${(Number(c) / 100).toLocaleString("en-US", { minimumFractionDigits: Number(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

const ROLE = { mayor: "Mayor", official: "Official", citizen: "Citizen" };

function ago(at) {
  const m = Math.round((Date.now() - new Date(at)) / 6e4);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}
function left(at) {
  const ms = new Date(at) - Date.now();
  if (ms <= 0) return "any minute now";
  const hrs = Math.floor(ms / 36e5);
  if (hrs >= 48) return `${Math.round(hrs / 24)} days`;
  if (hrs >= 1) return `${hrs} h ${Math.floor((ms % 36e5) / 6e4)} min`;
  return `${Math.max(1, Math.round(ms / 6e4))} min`;
}
function face(name, head, size = 28) {
  const img = h("img", { class: "tw-face", alt: "", width: size, height: size, src: head || faceSvg(name) });
  img.onerror = () => { img.onerror = null; img.src = faceSvg(name); };
  return img;
}
const roleChip = (role) => (role && role !== "citizen" ? h("span", { class: `tw-role tw-role-${role}`, text: ROLE[role] }) : null);

export function renderTowns(root, { toast, setCleanup, sub }) {
  const wrap = h("div", { class: "cp-wrap tw-wrap" });
  root.append(wrap);
  const fromHash = () => { const [, id, tab] = location.hash.slice(1).split("/"); return { id: Number(id) || null, tab: tab || null }; };
  const start = fromHash();
  if (!start.id && /^\d+$/.test(String(sub || ""))) start.id = Number(sub);
  const st = { list: null, town: null, id: start.id, tab: start.tab || "chat", q: "", last: 0 };
  let chatTimer = null;
  let townTimer = null;

  const act = async (body, after) => {
    try {
      const r = await postJson("/api/towns", body);
      if (r.message) toast(r.message);
      if (r.townId) st.id = r.townId;
      after?.(r);
      await loadList();
      if (st.id) await loadTown(); else draw();
    } catch (e) { toast(e.message); }
  };
  const confirmAct = (title, text, label, body, kind = "danger") =>
    openDialog({ title, body: h("p", { class: "text-2", style: "margin:0", text }), actions: [{ label: "Cancel" }, { label, kind, onClick: () => act(body) }] });

  // ---------- the town list ----------
  const listBox = h("aside", { class: "tw-side" });
  const mainBox = h("section", { class: "tw-main" });
  const hero = h("div", { class: "tw-hero" });

  function drawList() {
    const d = st.list;
    const search = h("input", { class: "input", type: "search", id: "tw-search", placeholder: "Find a town", "aria-label": "Find a town", value: st.q, maxlength: 40 });
    const items = h("div", { class: "tw-items", role: "list" });
    const fill = () => {
      const q = st.q.toLowerCase();
      const shown = d.towns.filter((t) => !q || t.name.toLowerCase().includes(q) || (t.mayor?.name || "").toLowerCase().includes(q));
      items.replaceChildren(...(shown.length ? shown.map((t) => h("button", {
        type: "button", role: "listitem", class: `tw-item${t.id === st.id ? " on" : ""}`, "aria-current": t.id === st.id ? "true" : null,
        onclick: () => openTown(t.id),
      },
      h("span", { class: "tw-dot", style: `background:${t.color}` }),
      h("span", { class: "tw-item-main" },
        h("b", { text: t.name }),
        h("small", { class: "text-3", text: `${t.people} ${t.people === 1 ? "person" : "people"} · Mayor ${t.mayor?.name || "none"}` })),
      t.permitsWaiting ? h("span", { class: "tw-badge vote", title: "Building permits waiting for staff", text: `${t.permitsWaiting} permit${t.permitsWaiting === 1 ? "" : "s"}` })
        : t.id === d.me.townId ? h("span", { class: "tw-badge", text: "Yours" }) : t.election ? h("span", { class: "tw-badge vote", text: t.election === "voting" ? "Voting" : "Election" })
        : t.capital ? h("span", { class: "tw-badge cap", text: "Capital" }) : null))
        : [h("p", { class: "text-3 small", style: "margin:8px 4px", text: d.towns.length ? "No towns match." : "No towns yet. Found the first one!" })]));
    };
    search.addEventListener("input", () => { st.q = search.value; fill(); });
    fill();
    listBox.replaceChildren(search, items);
  }

  function drawHero() {
    const d = st.list;
    let btn = null;
    if (!d.me.linked) btn = h("p", { class: "text-3 small", style: "margin:0", text: "Type /link in game to found or join a town." });
    else if (!d.me.townId) btn = h("button", { class: "btn btn-primary", type: "button", onclick: foundDialog }, iconEl("castle"), "Found a town");
    hero.replaceChildren(
      h("div", {}, h("h2", { class: "tw-h", text: "Town Chat" }),
        h("p", { class: "text-2", text: "Player towns with a mayor, citizens and government officials, shared plots and elections. Anyone can read a town's chat; only its citizens and officials can post." })),
      ...(btn ? [btn] : []));
  }

  function foundDialog() {
    const name = h("input", { class: "input", id: "tw-name", maxlength: 28, placeholder: "e.g. Maple Harbor" });
    const motto = h("input", { class: "input", id: "tw-motto", maxlength: 80, placeholder: "e.g. Build together, trade fair" });
    let color = st.list.colors[0];
    const swatches = h("div", { class: "tw-colors", role: "radiogroup", "aria-label": "Town colour" });
    const drawSw = () => swatches.replaceChildren(...st.list.colors.map((c) => h("button", { type: "button", role: "radio", class: "tw-sw", "aria-checked": String(c === color), "aria-label": c, style: `background:${c}`, onclick: () => { color = c; drawSw(); } })));
    drawSw();
    openDialog({
      title: "Found a town",
      body: h("div", { class: "form" }, field("Town name", name), field("Motto (optional)", motto), field("Colour", swatches),
        h("p", { class: "text-3 small", style: "margin:0", text: "You become the mayor. You add citizens and government officials, and the town holds an election for mayor every 30 days (or sooner if a third of the town asks). You can only be in one town." })),
      actions: [{ label: "Cancel" }, { label: "Found town", kind: "primary", onClick: () => act({ action: "create", name: name.value, motto: motto.value, color }) }],
    });
    setTimeout(() => name.focus(), 50);
  }

  // ---------- one town ----------
  function openTown(id) {
    st.id = id; st.town = null; st.last = 0; st.tab = "chat";
    history.replaceState(history.state, "", `#town-chat/${id}`);
    drawList();
    loadTown();
  }

  function setTab(tab) {
    st.tab = tab;
    history.replaceState(history.state, "", `#town-chat/${st.id}${tab === "chat" ? "" : `/${tab}`}`);
    draw();
  }

  function drawTown() {
    const d = st.town;
    const t = d.town;
    const me = st.list.me;
    const mayor = d.people.find((p) => p.role === "mayor");
    const actions = [];
    if (d.me.inTown) {
      if (d.me.isMayor) actions.push(h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: editDialog }, iconEl("pencil"), "Edit town"));
      actions.push(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Leave town", onclick: () => confirmAct(`Leave ${t.name}?`,
        d.me.isMayor ? "You're the mayor: the longest-serving official (or citizen) becomes acting mayor and an election starts. If nobody else is in the town, it closes." : "You can ask to join again later.",
        "Leave", { action: "leave", townId: t.id }) }));
    } else if (me.linked && !me.townId) {
      if (me.invited.includes(t.id)) {
        actions.push(h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Accept invite", onclick: () => act({ action: "ask", townId: t.id }) }),
          h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Decline", onclick: () => act({ action: "decline-invite", townId: t.id }) }));
      } else if (me.asked.includes(t.id)) {
        actions.push(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel request", onclick: () => act({ action: "cancel-ask", townId: t.id }) }));
      } else actions.push(h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => askDialog(t) }, iconEl("userPlus"), "Ask to join"));
    }
    if (me.staff && !d.me.isMayor) actions.push(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Close town (staff)", onclick: () => confirmAct(`Close ${t.name}?`, "The town, its chat and its elections are deleted for good. Shared plots go back to their owners.", "Close town", { action: "close", townId: t.id }) }));

    const g = d.gov;
    const lawVotes = g.laws.votes.filter((v) => v.status === "open").length;
    const permitHot = g.permits.filter((x) => x.status === "pending" && ((g.can.mayor && x.mayorOk === null) || (g.can.staff && x.staffOk === null))).length;
    const tabs = [["chat", "Chat"], ["people", `People · ${d.people.length}`], ["plots", `Plots · ${d.plots.length}`], ["election", d.election ? (d.election.status === "voting" ? "Election · voting" : "Election · open") : "Election"],
      ["laws", "Laws"], ["permits", "Permits"], ["treasury", "Treasury"]];
    const hot = d.requests.filter((r) => r.kind === "ask").length;
    const badge = { people: hot, laws: lawVotes, permits: permitHot, treasury: g.utilities.cut || g.utilities.debt ? 1 : 0 };
    const seg = h("div", { class: "seg tw-tabs", role: "tablist" }, ...tabs.map(([k, label]) => h("button", { type: "button", role: "tab", "aria-pressed": String(st.tab === k), onclick: () => setTab(k) },
      label, badge[k] ? h("span", { class: "jb-count hot", text: k === "treasury" ? "!" : String(badge[k]) }) : null)));
    const body = h("div", { class: "tw-body" });
    mainBox.replaceChildren(
      h("button", { class: "btn btn-ghost btn-sm tw-back", type: "button", onclick: () => { st.id = null; history.replaceState(history.state, "", "#town-chat"); draw(); } }, "← All towns"),
      h("header", { class: "tw-head", style: `--tw:${t.color}` },
        h("div", { class: "tw-head-main" },
          h("h3", { class: "tw-name", text: t.name }),
          t.motto ? h("p", { class: "tw-motto", text: t.motto }) : null,
          h("div", { class: "tw-meta" },
            mayor ? h("span", { class: "jb-chip" }, face(mayor.name, mayor.head, 16), `Mayor ${mayor.name}`) : null,
            h("span", { class: `jb-chip${g.capital ? " tw-cap" : ""}`, text: g.capital ? "Capital · level 5" : `Level ${g.level}` }),
            g.utilities.cut ? h("span", { class: "jb-chip tw-warn", text: "Power and water cut off" }) : null,
            h("span", { class: "jb-chip", text: `${d.people.length} ${d.people.length === 1 ? "person" : "people"}` }),
            d.me.inTown ? h("span", { class: "jb-chip", text: `You: ${d.me.isMayor ? "Mayor" : d.me.role === "official" ? "Government official" : "Citizen"}` }) : null,
            h("span", { class: "jb-chip", text: `Founded ${new Date(t.createdAt).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}` }))),
        actions.length ? h("div", { class: "tw-actions" }, ...actions) : null),
      ...(t.about ? [h("p", { class: "tw-about text-2", text: t.about })] : []),
      seg, body);
    ({ chat: drawChat, people: drawPeople, plots: drawPlots, election: drawElection, laws: drawLaws, permits: drawPermits, treasury: drawTreasury })[st.tab]?.(body);
  }

  function askDialog(t) {
    const note = h("input", { class: "input", id: "tw-note", maxlength: 160, placeholder: "e.g. I build farms and I'm online most evenings" });
    openDialog({ title: `Ask to join ${t.name}`, body: h("div", { class: "form" }, field("Message to the mayor (optional)", note),
      h("p", { class: "text-3 small", style: "margin:0", text: "The mayor decides. You can ask up to 3 towns at a time." })),
    actions: [{ label: "Cancel" }, { label: "Ask", kind: "primary", onClick: () => act({ action: "ask", townId: t.id, note: note.value }) }] });
  }

  function editDialog() {
    const t = st.town.town;
    const name = h("input", { class: "input", id: "tw-ed-name", maxlength: 28 }); name.value = t.name;
    const motto = h("input", { class: "input", id: "tw-ed-motto", maxlength: 80 }); motto.value = t.motto;
    const about = h("textarea", { class: "input", id: "tw-ed-about", rows: 4, maxlength: 600, placeholder: "What the town is about, where it is, its rules" }); about.value = t.about;
    let color = t.color;
    const swatches = h("div", { class: "tw-colors", role: "radiogroup", "aria-label": "Town colour" });
    const drawSw = () => swatches.replaceChildren(...st.list.colors.map((c) => h("button", { type: "button", role: "radio", class: "tw-sw", "aria-checked": String(c === color), "aria-label": c, style: `background:${c}`, onclick: () => { color = c; drawSw(); } })));
    drawSw();
    openDialog({
      title: "Edit town",
      body: h("div", { class: "form" }, field("Town name", name), field("Motto", motto), field("About", about), field("Colour", swatches)),
      actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", onClick: () => act({ action: "edit", townId: t.id, name: name.value, motto: motto.value, about: about.value, color }) }],
    });
  }

  // Chat
  function drawChat(body) {
    const d = st.town;
    const list = h("div", { class: "tm-chat-list tw-chat", "aria-live": "polite" }, h("p", { class: "text-3 small", style: "margin:0", text: "Loading…" }));
    body.append(list);
    st.last = 0;
    const line = (m) => {
      if (m.system) return h("div", { class: "tm-msg sys", "data-id": m.id, text: m.text });
      const del = (m.mine || d.me.canModerate)
        ? h("button", { class: "icon-btn tw-del", type: "button", "aria-label": "Delete message", onclick: () => act({ action: "delete-message", townId: d.town.id, id: m.id }) }, iconEl("trash"))
        : null;
      return h("div", { class: `tm-msg${m.mine ? " mine" : ""}`, "data-id": m.id },
        h("b", { text: m.name }), roleChip(m.role), m.fromGame ? h("span", { class: "tm-game", text: "in game" }) : null,
        h("span", { class: "tm-text", text: m.text }),
        h("time", { class: "text-3", title: new Date(m.at).toLocaleString(), text: new Date(m.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) }), del);
    };
    const poll = async () => {
      if (st.tab !== "chat" || !list.isConnected) return;
      try {
        const r = await getJson(`/api/towns/${d.town.id}/chat${st.last ? `?after=${st.last}` : ""}`);
        for (const id of r.deleted || []) list.querySelector(`[data-id="${id}"]`)?.remove();
        if (!st.last) {
          list.replaceChildren(...(r.messages.length ? r.messages.map(line) : [h("p", { class: "text-3 small", style: "margin:0", text: d.me.canPost ? "No messages yet. Say hi! In game, type /town and a message." : "No messages yet." })]));
          list.scrollTop = list.scrollHeight;
        } else if (r.messages.length) {
          list.querySelector("p.text-3")?.remove();
          const near = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
          list.append(...r.messages.map(line));
          if (near || r.messages.some((m) => m.mine)) list.scrollTop = list.scrollHeight;
        }
        if (r.messages.length) st.last = r.messages.at(-1).id;
        else if (!st.last) st.last = -1;
      } catch { /* try again */ }
    };
    if (d.me.canPost) {
      const input = h("input", { class: "input", id: "tw-chat-input", maxlength: 400, placeholder: `Message ${d.town.name}`, autocomplete: "off" });
      const form = h("form", { class: "tm-chat-form" }, input, h("button", { class: "btn btn-primary", type: "submit", "aria-label": "Send" }, iconEl("send")));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        input.value = "";
        try { await postJson(`/api/towns/${d.town.id}/chat`, { text }); poll(); } catch (err) { toast(err.message); input.value = text; }
      });
      body.append(form, h("p", { class: "text-3 small", style: "margin:6px 0 0", text: "Everyone can read this chat. In game, /town <message> posts here too." }));
    } else {
      const me = st.list.me;
      body.append(h("div", { class: "tw-locked" }, iconEl("lock"),
        h("span", { text: me.townId ? `Only citizens and officials of ${d.town.name} can post here.` : `Only citizens and officials of ${d.town.name} can post here. Ask to join, and the mayor can add you.` })));
    }
    clearInterval(chatTimer);
    poll();
    chatTimer = setInterval(() => { if (!document.hidden) poll(); }, 4000);
  }

  // People: requests and invites (mayor), everyone with their role
  function drawPeople(body) {
    const d = st.town;
    const tid = d.town.id;
    if (d.me.isMayor || st.list.me.staff) {
      const asks = d.requests.filter((r) => r.kind === "ask");
      const invites = d.requests.filter((r) => r.kind === "invite");
      if (asks.length) {
        body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Asking to join" }),
          ...asks.map((r) => h("div", { class: "fr-row" }, face(r.name, r.head, 32),
            h("span", { class: "fr-name" }, h("b", { text: r.name }), h("small", { class: "text-3", text: r.note ? `“${r.note}” · ${ago(r.at)}` : ago(r.at) })),
            h("span", { class: "fr-btns" },
              h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Make citizen", onclick: () => act({ action: "accept", townId: tid, xuid: r.xuid }) }),
              h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Decline", onclick: () => act({ action: "decline", townId: tid, xuid: r.xuid }) }))))));
      }
      if (d.me.isMayor) {
        const who = h("input", { class: "input", id: "tw-invite", maxlength: 32, placeholder: "Minecraft name" });
        const form = h("form", { class: "fr-add" }, who, h("button", { class: "btn btn-primary", type: "submit" }, iconEl("userPlus"), "Invite"));
        form.addEventListener("submit", (e) => { e.preventDefault(); if (who.value.trim()) act({ action: "invite", townId: tid, name: who.value }); });
        body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Invite a player" }),
          h("p", { class: "text-3 small", style: "margin:0 0 6px", text: "They become a citizen when they accept. Then you can make them a government official." }), form,
          ...invites.map((r) => h("div", { class: "fr-row" }, face(r.name, r.head, 32), h("span", { class: "fr-name" }, h("b", { text: r.name }), h("small", { class: "text-3", text: `Invited ${ago(r.at)}` })),
            h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Cancel", onclick: () => act({ action: "cancel-invite", townId: tid, xuid: r.xuid }) })))));
      }
    }
    body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "People" }),
      h("p", { class: "text-3 small", style: "margin:0 0 6px", text: "Citizens and officials can post in the town chat, build on the town's shared plots and vote. The mayor marks people as citizens or government officials." }),
      ...d.people.map((p) => {
        const btns = [];
        if (d.me.isMayor && p.role !== "mayor") {
          btns.push(p.role === "official"
            ? h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Make citizen", onclick: () => act({ action: "role", townId: tid, xuid: p.xuid, role: "citizen" }) })
            : h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Make official", onclick: () => act({ action: "role", townId: tid, xuid: p.xuid, role: "official" }) }),
          h("button", { class: "icon-btn", type: "button", "aria-label": `Remove ${p.name}`, onclick: () => confirmAct(`Remove ${p.name}?`, "Their plots stop being shared with the town. They can ask to join again.", "Remove", { action: "remove", townId: tid, xuid: p.xuid }) }, iconEl("trash")));
        }
        return h("div", { class: "fr-row" },
          h("a", { class: "fr-who", href: `/player/${encodeURIComponent(p.name)}` },
            h("span", { class: "fr-face-wrap" }, face(p.name, p.head, 36), p.online ? h("span", { class: "fr-dot", title: "In game now" }) : null),
            h("span", { class: "fr-name" }, h("b", {}, p.name, roleChip(p.role)), h("small", { class: p.online ? "fr-on" : "text-3", text: p.online ? "In game now" : p.roleName }))),
          btns.length ? h("span", { class: "fr-btns" }, ...btns) : null);
      })));
  }

  // Plots shared with the town (sharing is done in game from the Plot Manager)
  function drawPlots(body) {
    const d = st.town;
    body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Shared plots" }),
      h("p", { class: "text-3 small", style: "margin:0 0 6px", text: "Plots their owners share with the town. Every citizen, official and the mayor can build there. To share one of your plots, open your Plot Manager in game, pick the plot and choose Share with my town." }),
      ...(d.plots.length ? d.plots.map((p) => h("div", { class: "fr-row" }, iconEl("homes"),
        h("span", { class: "fr-name" }, h("b", { text: p.label }), h("small", { class: "text-3", text: `${p.owner}'s plot · ${p.size} · near ${p.x}, ${p.z}` }))))
        : [h("p", { class: "text-3", style: "margin:4px 0 0", text: "No plots are shared with this town yet." })])));
  }

  // Election
  function drawElection(body) {
    const d = st.town;
    const tid = d.town.id;
    const e = d.election;
    if (!e) {
      const box = h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Mayor elections" }),
        h("p", { class: "text-2", style: "margin:0", text: `The town elects its mayor. An election starts when the mayor calls one, when a third of the town asks for one, when the mayor leaves, or by itself after ${d.town.termDays} days in office (in towns of 3 or more). Candidates sign up for a day, then everyone votes for two days.` }),
        h("p", { class: "text-3 small", style: "margin:6px 0 0", text: `Current mayor since ${new Date(d.town.mayorSince).toLocaleDateString([], { month: "short", day: "numeric" })}.` }));
      const btns = [];
      if (d.me.isMayor || st.list.me.staff) btns.push(h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Call an election", onclick: () => confirmAct("Call an election now?", "Citizens and officials can sign up as candidates for 24 hours, then everyone votes for 2 days. You can run again too.", "Start election", { action: "call-election", townId: tid }, "primary") }));
      if (d.me.inTown && !d.me.isMayor) {
        btns.push(d.petition.signed
          ? h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Take my name off", onclick: () => act({ action: "petition", townId: tid, undo: true }) })
          : h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Ask for an election", onclick: () => act({ action: "petition", townId: tid }) }));
        btns.push(h("span", { class: "text-3 small", text: `${d.petition.count} of ${d.petition.needed} needed` }));
      }
      if (btns.length) box.append(h("div", { class: "tw-row" }, ...btns));
      body.append(box);
    } else {
      const phase = e.status === "nominating"
        ? `Candidates can sign up for ${left(e.nominateUntil)} more. Then voting starts.`
        : `Voting closes in ${left(e.voteUntil)}. Vote counts are shown when the polls close.`;
      const box = h("section", { class: "panel fr-box" },
        h("h4", { class: "fr-h", text: e.status === "nominating" ? "Election: candidates are signing up" : "Election: voting is open" }),
        h("p", { class: "text-2", style: "margin:0", text: `${phase} Started because ${e.reason}.` }));
      const mineRunning = e.candidates.some((c) => c.mine);
      if (e.candidates.length) {
        box.append(...e.candidates.map((c) => {
          const p = d.people.find((x) => x.xuid === c.xuid);
          const voted = e.myVote === c.xuid;
          return h("div", { class: `fr-row tw-cand${voted ? " voted" : ""}` }, face(c.name, p?.head, 36),
            h("span", { class: "fr-name" }, h("b", {}, c.name, c.incumbent ? h("span", { class: "tw-role tw-role-mayor", text: "Mayor now" }) : null),
              c.pitch ? h("small", { class: "text-2", text: c.pitch }) : h("small", { class: "text-3", text: "No pitch yet." })),
            e.status === "voting" && e.canVote
              ? h("button", { class: `btn btn-sm ${voted ? "btn-primary" : "btn-secondary"}`, type: "button", "aria-pressed": String(voted), onclick: () => act({ action: "vote", townId: tid, candidate: c.xuid }) }, voted ? iconEl("check") : null, voted ? "Your vote" : "Vote")
              : null);
        }));
      } else box.append(h("p", { class: "text-3", style: "margin:6px 0 0", text: "Nobody has signed up yet." }));
      if (e.status === "voting" && d.me.inTown && !e.canVote) box.append(h("p", { class: "text-3 small", style: "margin:6px 0 0", text: "You joined after this election started, so you can vote in the next one." }));
      if (e.status === "voting" && !d.me.inTown) box.append(h("p", { class: "text-3 small", style: "margin:6px 0 0", text: "Only this town's citizens and officials vote." }));
      if (e.canRun) {
        box.append(h("div", { class: "tw-row" },
          h("button", { class: "btn btn-primary btn-sm", type: "button", text: mineRunning ? "Edit my pitch" : "Run for mayor", onclick: () => runDialog(e) }),
          mineRunning ? h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Drop out", onclick: () => act({ action: "withdraw", townId: tid }) }) : null));
      }
      body.append(box);
    }
    const last = d.lastElection;
    if (last && last.results.length) {
      const total = last.results.reduce((a, r) => a + r.votes, 0) || 1;
      body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: `Last election · ${new Date(last.decidedAt).toLocaleDateString([], { month: "short", day: "numeric" })}` }),
        ...last.results.map((r) => h("div", { class: "tw-bar-row" },
          h("span", { class: "tw-bar-name" }, h("b", { text: r.name }), r.xuid === last.winner ? h("span", { class: "tw-role tw-role-mayor", text: "Won" }) : null),
          h("span", { class: "tw-bar" }, h("span", { style: `width:${Math.round((r.votes / total) * 100)}%` })),
          h("span", { class: "text-3 small", text: `${r.votes} vote${r.votes === 1 ? "" : "s"}` })))));
    }
  }

  // Treasury: balance, putting money in, upgrades (levels and perks), utilities and the history
  function drawTreasury(body) {
    const d = st.town;
    const g = d.gov;
    const tid = d.town.id;
    const u = g.utilities;
    const top = h("section", { class: "panel fr-box" },
      h("div", { class: "tw-money" },
        h("div", {}, h("span", { class: "jb-reward-k", text: "Treasury" }), h("b", { class: "tw-big", text: moneyExact(g.treasury) })),
        g.can.deposit ? h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: depositDialog }, iconEl("plus"), "Put money in") : null),
      h("p", { class: "text-3 small", style: "margin:0", text: "Citizens put money in from their bank checking account. The treasury only pays for town upgrades and utility bills, and nobody can take money out. If the town closes, what's left goes to the mayor." }));
    body.append(top);

    // utilities
    const svc = (key, label, on) => h("div", { class: "fr-row" }, iconEl(key === "power" ? "bolt" : "cloud"),
      h("span", { class: "fr-name" }, h("b", {}, label, h("span", { class: `tw-role ${on && !u.cut ? "tw-role-official" : ""}`, text: u.cut && on ? "Cut off" : on ? "On" : "Off" })),
        h("small", { class: "text-3", text: key === "power" ? `${moneyExact(u.rates.power)} a day per shared plot. Off: furnaces, hoppers, redstone and other machines don't work on the town's plots.` : `${moneyExact(u.rates.water)} a day per shared plot. Off: no water buckets or cauldrons on the town's plots.` })),
      g.can.mayor ? h("button", { class: "btn btn-ghost btn-sm", type: "button", text: on ? "Switch off" : "Switch on", onclick: () => act({ action: "utility", townId: tid, service: key, on: !on }) }) : null);
    const util = h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Utilities" }),
      h("p", { class: "text-2", style: "margin:0 0 4px", text: `Today's bill: ${moneyExact(u.daily)} for ${u.plots || 0} shared plot${u.plots === 1 ? "" : "s"}${u.plots ? "" : " (billed as 1)"}. It's paid from the treasury every day.` }),
      svc("power", "Power", u.power), svc("water", "Water", u.water));
    if (u.debt) {
      util.append(h("div", { class: "tw-locked tw-warn-box" }, iconEl("alert"),
        h("span", { text: u.cut ? `Power and water are cut off: the town owes ${moneyExact(u.debt)}. Put money in the treasury to turn them back on.` : `The town owes ${moneyExact(u.debt)}. If it isn't paid within ${u.cutAfterDays} days, power and water are cut off.` }),
        g.can.deposit && g.treasury >= u.debt ? h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Pay now", onclick: () => act({ action: "pay-bill", townId: tid }) }) : null));
    }
    body.append(util);

    // levels
    const lv = h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: `Town level ${g.level}${g.capital ? " · Capital" : ""}` }),
      h("ol", { class: "tw-levels" }, ...g.levels.map((l) => h("li", { class: l.level <= g.level ? "done" : l.level === g.level + 1 ? "next" : "" },
        h("span", { class: "tw-lv", text: String(l.level) }),
        h("span", { class: "fr-name" }, h("b", { text: l.level === 1 ? "Founded" : `Level ${l.level} · ${moneyExact(l.cost)}` }),
          h("small", { class: "text-3", text: `Up to ${l.people} people · ${l.perks.join(" · ")}` })),
        l.level <= g.level ? iconEl("check") : null))));
    if (g.next && g.can.mayor) {
      lv.append(h("div", { class: "tw-row" }, h("button", { class: "btn btn-primary btn-sm", type: "button", disabled: g.treasury < g.next.cost ? "" : null,
        text: `Upgrade to level ${g.next.level} (${moneyExact(g.next.cost)})`, onclick: () => confirmAct(`Upgrade to level ${g.next.level}?`, `${moneyExact(g.next.cost)} comes out of the treasury. New: ${g.next.perks.join("; ")}.`, "Upgrade", { action: "upgrade", townId: tid }, "primary") }),
        g.treasury < g.next.cost ? h("span", { class: "text-3 small", text: `${moneyExact(g.next.cost - g.treasury)} more needed` }) : null));
    }
    if (g.level >= 2) lv.append(h("p", { class: "text-3 small", style: "margin:6px 0 0", text: g.warp ? `Town warp: ${Math.round(g.warp.x)}, ${Math.round(g.warp.y)}, ${Math.round(g.warp.z)}. Everyone in the town can use /town warp.` : "The mayor can set the town warp in game: stand in a shared plot and type /town setwarp." }));
    body.append(lv);

    if (g.history.length) {
      body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "History" }),
        ...g.history.map((x) => h("div", { class: "tw-ledger" }, h("span", { text: x.memo }), h("span", { class: "text-3 small", text: ago(x.at) }),
          h("b", { class: x.cents < 0 ? "neg" : "pos", text: `${x.cents < 0 ? "−" : "+"}${moneyExact(Math.abs(x.cents))}` })))));
    }

    function depositDialog() {
      const amt = h("input", { class: "input", id: "tw-amt", type: "number", min: 1, step: "0.01", inputmode: "decimal", placeholder: "1000" });
      openDialog({ title: `Put money in ${d.town.name}'s treasury`, body: h("div", { class: "form" }, field("Amount (from your bank checking)", amt),
        h("p", { class: "text-3 small", style: "margin:0", text: "This can't be taken back out. It pays for upgrades and utility bills." })),
      actions: [{ label: "Cancel" }, { label: "Put it in", kind: "primary", onClick: () => act({ action: "deposit", townId: tid, cents: Math.round(Number(amt.value) * 100) }) }] });
      setTimeout(() => amt.focus(), 50);
    }
  }

  // Building permits: a citizen asks, the mayor and staff (the government) both approve
  function drawPermits(body) {
    const d = st.town;
    const g = d.gov;
    const tid = d.town.id;
    const STATUS = { pending: "Waiting", approved: "Approved", declined: "Declined", cancelled: "Withdrawn", revoked: "Revoked" };
    const head = h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Building permits" }),
      h("p", { class: "text-2", style: "margin:0", text: "Big builds need a permit. The mayor and staff (the government) both have to approve it." }),
      h("p", { class: "text-3 small", style: "margin:4px 0 0", text: g.permitsRequired
        ? "Permits are required in this town: on its shared plots, only the plot's owner, its members and people with an approved permit for that plot can build."
        : "Permits aren't required on the town's shared plots right now." }));
    const btns = [];
    if (g.can.apply) btns.push(h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: applyDialog }, iconEl("plus"), "Ask for a permit"));
    if (g.can.mayor) btns.push(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: g.permitsRequired ? "Stop requiring permits" : "Require permits", onclick: () => act({ action: "permits-required", townId: tid, on: !g.permitsRequired }) }));
    if (btns.length) head.append(h("div", { class: "tw-row" }, ...btns));
    body.append(head);
    const card = (x) => {
      const who = (ok) => (ok === true ? "✓ approved" : ok === false ? "✗ declined" : "waiting");
      const el = h("article", { class: `jb-card ${x.status === "approved" ? "done" : x.status === "pending" ? "open" : "cancelled"}` },
        h("div", { class: "jb-top" }, h("div", { class: "jb-main" }, h("h3", { class: "jb-title", text: `#${x.id} ${x.title}` }),
          h("div", { class: "jb-by", text: `${x.mine ? "You" : x.by} · ${ago(x.at)}` })), h("span", { class: `jb-status ${x.status === "approved" ? "done" : x.status === "pending" ? "open" : ""}`, text: STATUS[x.status] })),
        x.details ? h("p", { class: "jb-details", text: x.details }) : null,
        h("div", { class: "jb-chips" },
          x.plot ? h("span", { class: "jb-chip", text: `Plot: ${x.plot}` }) : null,
          x.x || x.z ? h("span", { class: "jb-chip", text: `Near ${x.x}, ${x.z}` }) : null,
          x.size ? h("span", { class: "jb-chip", text: `Size ${x.size}` }) : null,
          h("span", { class: "jb-chip", text: `Mayor: ${who(x.mayorOk)}` }), h("span", { class: "jb-chip", text: `Staff: ${who(x.staffOk)}` })),
        x.note ? h("p", { class: "text-3 small", style: "margin:0", text: `Note: ${x.note}` }) : null);
      const acts = [];
      const decide = (as) => {
        const note = h("input", { class: "input", id: "tw-pnote", maxlength: 200, placeholder: "Optional note, e.g. keep it under 40 blocks tall" });
        openDialog({ title: `Permit #${x.id}: ${x.title}`, body: h("div", { class: "form" }, field("Note to the builder (optional)", note)),
          actions: [{ label: "Cancel" }, { label: "Decline", kind: "danger", onClick: () => act({ action: "permit-decide", townId: tid, id: x.id, as, ok: false, note: note.value }) },
            { label: as === "staff" ? "Approve (staff)" : "Approve", kind: "primary", onClick: () => act({ action: "permit-decide", townId: tid, id: x.id, as, ok: true, note: note.value }) }] });
      };
      if (x.status === "pending" && g.can.mayor && x.mayorOk === null) acts.push(h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Answer as mayor", onclick: () => decide("mayor") }));
      if (x.status === "pending" && g.can.staff && x.staffOk === null) acts.push(h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Answer as staff", onclick: () => decide("staff") }));
      if ((x.status === "pending" && x.mine) || (x.status === "approved" && (x.mine || g.can.manage))) {
        acts.push(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: x.status === "approved" ? (x.mine && !g.can.manage ? "Give it up" : "Revoke") : "Withdraw", onclick: () => act({ action: "permit-cancel", townId: tid, id: x.id }) }));
      }
      if (acts.length) el.append(h("div", { class: "jb-actions" }, ...acts));
      return el;
    };
    body.append(g.permits.length ? h("div", { class: "jb-list" }, ...g.permits.map(card)) : h("p", { class: "text-3", text: "No permits yet." }));

    function applyDialog() {
      const title = h("input", { class: "input", id: "tw-ptitle", maxlength: 80, placeholder: "e.g. A 40-block clock tower" });
      const details = h("textarea", { class: "input", id: "tw-pdetails", rows: 3, maxlength: 600, placeholder: "What it looks like, how tall, materials" });
      const plot = h("select", { class: "input", id: "tw-pplot" }, h("option", { value: "", text: "Somewhere else in town" }), ...d.plots.map((p) => h("option", { value: p.id, text: `${p.label} (${p.owner})` })));
      const x = h("input", { class: "input", id: "tw-px", type: "number", placeholder: "X" });
      const z = h("input", { class: "input", id: "tw-pz", type: "number", placeholder: "Z" });
      const size = h("input", { class: "input", id: "tw-psize", maxlength: 20, placeholder: "e.g. 20x20" });
      openDialog({ title: "Ask for a building permit", body: h("div", { class: "form" }, field("What are you building?", title), field("Details", details), field("Where", plot),
        h("div", { class: "tw-row", style: "margin:0" }, field("X (optional)", x), field("Z (optional)", z), field("Size (optional)", size)),
        h("p", { class: "text-3 small", style: "margin:0", text: "A permit for one of the town's shared plots lets you build there even when the town requires permits." })),
      actions: [{ label: "Cancel" }, { label: "Ask", kind: "primary", onClick: () => act({ action: "permit-apply", townId: tid, title: title.value, details: details.value, plotId: plot.value || null, x: x.value, z: z.value, size: size.value }) }] });
      setTimeout(() => title.focus(), 50);
    }
  }

  // Laws: the town votes to bring in or end local rules for its shared plots
  function drawLaws(body) {
    const d = st.town;
    const L = d.gov.laws;
    const tid = d.town.id;
    body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Town laws" }),
      h("p", { class: "text-3 small", style: "margin:0 0 6px", text: `Laws apply on the town's shared plots in game. Anyone in the town can start a vote to bring a law in or end it. Voting lasts ${L.hours / 24} days; a law passes with more yes than no votes and at least 2 yes votes.` }),
      ...L.all.map((l) => h("div", { class: "fr-row" }, iconEl(l.key === "no_pvp" ? "shield" : l.key === "curfew" ? "moon" : "flame"),
        h("span", { class: "fr-name" }, h("b", {}, l.name, h("span", { class: `tw-role ${l.active ? "tw-role-official" : ""}`, text: l.active ? "In force" : "Not a law" })), h("small", { class: "text-3", text: l.text })),
        d.me.inTown && !l.voting ? h("button", { class: "btn btn-ghost btn-sm", type: "button", text: l.active ? "Vote to end it" : "Vote to bring it in",
          onclick: () => confirmAct(l.active ? `Start a vote to end ${l.name}?` : `Start a vote on ${l.name}?`, `Everyone in the town can vote for ${L.hours / 24} days. Your vote counts as yes.`, "Start the vote", { action: "law-propose", townId: tid, law: l.key }, "primary") })
          : l.voting ? h("span", { class: "tw-badge vote", text: "Voting" }) : null))));
    const open = L.votes.filter((v) => v.status === "open");
    const past = L.votes.filter((v) => v.status !== "open");
    if (open.length) {
      body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Votes now" }),
        ...open.map((v) => h("div", { class: "fr-row" },
          h("span", { class: "fr-name" }, h("b", { text: `${v.enact ? "Bring in" : "End"} ${v.name}` }), h("small", { class: "text-3", text: `Asked by ${v.by} · ${v.yes} yes, ${v.no} no · ends in ${left(v.endsAt)}` })),
          d.me.inTown ? h("span", { class: "fr-btns" },
            h("button", { class: `btn btn-sm ${v.mine === true ? "btn-primary" : "btn-ghost"}`, type: "button", "aria-pressed": String(v.mine === true), text: "Yes", onclick: () => act({ action: "law-vote", townId: tid, id: v.id, yes: true }) }),
            h("button", { class: `btn btn-sm ${v.mine === false ? "btn-primary" : "btn-ghost"}`, type: "button", "aria-pressed": String(v.mine === false), text: "No", onclick: () => act({ action: "law-vote", townId: tid, id: v.id, yes: false }) })) : null))));
    }
    if (past.length) {
      body.append(h("section", { class: "panel fr-box" }, h("h4", { class: "fr-h", text: "Recent results" }),
        ...past.map((v) => h("div", { class: "fr-row" }, h("span", { class: "fr-name" }, h("b", { text: `${v.enact ? "Bring in" : "End"} ${v.name}: ${v.status === "passed" ? "passed" : "didn't pass"}` }),
          h("small", { class: "text-3", text: `${v.yes} yes, ${v.no} no · ${ago(v.at)}` }))))));
    }
  }

  function runDialog(e) {
    const mine = e.candidates.find((c) => c.mine);
    const pitch = h("textarea", { class: "input", id: "tw-pitch", rows: 4, maxlength: 300, placeholder: "Why should the town pick you? What will you do as mayor?" });
    pitch.value = mine?.pitch || "";
    openDialog({ title: mine ? "Your pitch" : "Run for mayor", body: h("div", { class: "form" }, field("Your pitch (optional)", pitch)),
      actions: [{ label: "Cancel" }, { label: mine ? "Save" : "Run for mayor", kind: "primary", onClick: () => act({ action: "run", townId: st.id, pitch: pitch.value }) }] });
  }

  // ---------- loading ----------
  function draw() {
    if (!st.list) return;
    drawHero();
    drawList();
    wrap.classList.toggle("tw-has-town", Boolean(st.id && st.town));
    if (st.id && st.town) drawTown();
    else {
      clearInterval(chatTimer);
      const d = st.list;
      const mineTown = d.towns.find((t) => t.id === d.me.townId);
      mainBox.replaceChildren(h("div", { class: "tw-empty" }, iconEl("castle"),
        h("h3", { text: mineTown ? `Welcome back to ${mineTown.name}` : "Pick a town" }),
        h("p", { class: "text-3", text: mineTown ? "Open your town on the left to chat with your citizens." : d.towns.length ? "Choose a town on the left to read its chat, see its people and follow its elections." : "There are no towns yet. Found the first one and become its mayor!" }),
        mineTown ? h("button", { class: "btn btn-primary btn-sm", type: "button", text: `Open ${mineTown.name}`, onclick: () => openTown(mineTown.id) }) : null));
    }
  }

  async function loadList() {
    try { st.list = await getJson("/api/towns"); } catch (e) { wrap.replaceChildren(h("p", { class: "text-3", text: e.message })); throw e; }
  }
  async function loadTown() {
    if (!st.id) return draw();
    try { st.town = await getJson(`/api/towns/${st.id}`); }
    catch (e) { toast(e.message); st.id = null; st.town = null; }
    draw();
  }

  wrap.append(hero, h("div", { class: "tw-grid" }, listBox, mainBox));
  loadList().then(loadTown).catch(() => {});
  // Refresh the town (people, elections) every 30 seconds while nothing is being typed.
  townTimer = setInterval(async () => {
    if (document.hidden || document.querySelector("dialog[open]") || !st.id) return;
    if (document.activeElement?.id === "tw-chat-input" && document.activeElement.value) return;
    try {
      const [l, t] = await Promise.all([getJson("/api/towns"), getJson(`/api/towns/${st.id}`)]);
      st.list = l;
      const tabChanged = st.tab !== "chat";
      st.town = t;
      if (tabChanged) draw(); else { drawHero(); drawList(); }
    } catch { /* try again */ }
  }, 30000);
  setCleanup?.(() => { clearInterval(chatTimer); clearInterval(townTimer); });
}
