// Community > #Updates > The Galaxy Gazette: the daily player newspaper (src/routes/newspaper.js).
// Read today's paper or an older one, write an article, see where your articles are, and (staff) review them.
// All user text goes in with textContent (or the safe markdown renderer), never as HTML.
import { h, openDialog, postJson, getJson, field, select } from "/js/dialog.js";
import { iconEl } from "/js/site.js";
import { renderMarkdown } from "/js/markdown.js";

const longDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const shortDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const STATUS = { submitted: ["Waiting for review", "gz-st-wait"], approved: ["Accepted: in the next paper", "gz-st-ok"], rejected: ["Sent back", "gz-st-back"], published: ["In the paper", "gz-st-pub"] };

export function renderPaper(root, { toast }) {
  const wrap = h("div", { class: "cp-wrap gz" });
  root.append(wrap);
  let data = null;
  const fromHash = () => Number(location.hash.split("/")[2]) || null;

  async function load(edition = fromHash()) {
    try { data = await getJson(`/api/newspaper${edition ? `?edition=${edition}` : ""}`); } catch (e) { wrap.replaceChildren(h("p", { class: "text-3", text: e.message })); return; }
    draw();
  }

  function draw() {
    const d = data;
    const ed = d.edition;
    const tools = h("div", { class: "cx-row gz-tools" },
      h("button", { class: "btn btn-primary btn-sm", type: "button", onclick: () => writeDialog(d, null, (id) => load(id || ed?.id), toast) }, iconEl("pencil"), "Write an article"));
    if (d.mine.length) tools.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", onclick: () => mineDialog(d, (id) => load(id || ed?.id), toast) }, `My articles (${d.mine.length})`));
    if (d.staff) {
      tools.append(h("button", { class: "btn btn-secondary btn-sm", type: "button", onclick: () => reviewDialog(d, (id) => load(id || ed?.id), toast) }, `Review${d.queue.length ? ` (${d.queue.length})` : ""}`));
      tools.append(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Print today's paper now", onclick: () => openDialog({
        title: "Print today's paper now?",
        body: h("p", { class: "text-2", text: `It normally comes out by itself at ${d.printHour}:00 AM Eastern. ${d.nextCount} accepted article${d.nextCount === 1 ? "" : "s"} will go in. There's one paper a day.` }),
        actions: [{ label: "Cancel" }, { label: "Print", kind: "primary", onClick: async () => { const r = await postJson("/api/newspaper/print", {}); toast(`No. ${r.number} is out.`); load(r.id); } }],
      }) }));
    }
    if (d.editions.length > 1) {
      const pick = select("gz-edition", d.editions.map((e) => [e.id, `No. ${e.number} · ${shortDay(e.day)}${e.headline ? ` · ${e.headline}` : ""}`]), ed?.id);
      pick.classList.add("gz-pick");
      pick.setAttribute("aria-label", "Edition");
      pick.addEventListener("change", () => { history.replaceState(null, "", `#updates/paper/${pick.value}`); load(Number(pick.value)); });
      tools.append(pick);
    }

    const intro = h("p", { class: "text-3 gz-about", text: `Written by players. Send an article any time: staff read it, and accepted articles come out together in the next morning's paper (${d.printHour}:00 AM Eastern). Read it in game with /paper.` });
    if (!ed) {
      wrap.replaceChildren(masthead(d.paper, null), tools, h("div", { class: "panel empty", text: "The first paper hasn't come out yet. Write the first article!" }), intro);
      return;
    }
    const [lead, ...rest] = ed.articles;
    const main = h("div", { class: "gz-main" });
    if (lead) main.append(story(lead, true));
    if (rest.length) main.append(h("div", { class: "gz-grid" }, ...rest.map((a) => story(a, false))));
    if (!ed.articles.length) main.append(h("p", { class: "text-3", text: "No articles in this paper. Write one for the next!" }));
    const side = digestBox(ed.digest);
    wrap.replaceChildren(masthead(d.paper, ed), tools, h("div", { class: `gz-page${side ? "" : " gz-solo"}` }, main, side), intro);
  }
  load();
}

function masthead(name, ed) {
  return h("header", { class: "gz-mast" },
    h("div", { class: "gz-rule" }),
    h("h2", { class: "gz-name", text: name }),
    h("div", { class: "gz-meta" },
      h("span", { text: ed ? `No. ${ed.number}` : "Coming soon" }),
      h("span", { text: ed ? longDay(ed.day) : "GalaxySMP" }),
      h("span", { text: "Free · Written by players" })));
}

function story(a, lead) {
  const body = h("div", { class: "gz-body md" });
  body.append(renderMarkdown(a.body));
  const long = a.body.length > (lead ? 900 : 360);
  const card = h("article", { class: `gz-story${lead ? " gz-lead" : ""}${long ? " gz-clip" : ""}` },
    h("div", { class: "gz-kicker", text: a.sectionName }),
    h(lead ? "h3" : "h4", { class: "gz-head", text: a.title }),
    h("div", { class: "gz-by", text: `By ${a.author}${a.fromGame ? " · written in game" : ""}` }),
    body);
  if (long) {
    const more = h("button", { class: "btn btn-ghost btn-sm gz-more", type: "button", text: "Read more" });
    more.addEventListener("click", () => { card.classList.toggle("gz-clip"); more.textContent = card.classList.contains("gz-clip") ? "Read more" : "Show less"; });
    card.append(more);
  }
  return card;
}

function digestBox(digest) {
  const sections = digest?.sections || [];
  if (!sections.length) return null;
  return h("aside", { class: "gz-side" },
    h("div", { class: "gz-side-h", text: "Around GalaxySMP" }),
    ...sections.map((s) => h("section", { class: "gz-side-s" }, h("div", { class: "gz-kicker", text: s.title }),
      h("ul", {}, ...s.items.map((t) => h("li", { text: t }))))));
}

function writeDialog(d, a, done, toast) {
  const title = h("input", { class: "input", id: "gz-title", maxlength: d.limits.title, value: a?.title || "", placeholder: "e.g. New bridge opens in Maple Town" });
  const section = select("gz-section", Object.entries(d.sections), a?.section || "news");
  const body = h("textarea", { class: "input", id: "gz-body", rows: 10, maxlength: d.limits.max, placeholder: "Write your article. **bold**, *italic* and lists with - work." });
  body.value = a?.body || "";
  const count = h("p", { class: "hint" });
  const recount = () => { count.textContent = `${body.value.trim().length.toLocaleString()} / ${d.limits.max.toLocaleString()} characters (at least ${d.limits.min})`; };
  body.addEventListener("input", recount);
  recount();
  openDialog({
    title: a ? "Edit article" : "Write an article",
    body: h("div", { class: "form" },
      a?.note ? h("p", { class: "gz-note", text: `Staff note: ${a.note}` }) : null,
      field("Headline", title), field("Section", section), field("Article", body), count,
      h("p", { class: "hint", text: d.staff ? "Staff articles go straight into the next paper." : `Staff read every article before it's printed. Up to ${d.limits.perDay} a day. No links, and keep it kind and true.` })),
    actions: [{ label: "Cancel" }, { label: a ? "Save" : "Send to the paper", kind: "primary", onClick: async () => {
      const r = await postJson("/api/newspaper", { action: a ? "edit" : "write", id: a?.id, title: title.value, section: section.value, body: body.value });
      toast(r.status === "approved" ? "Accepted: it's in the next paper." : "Sent. Staff will read it soon.");
      done();
    } }],
  });
}

function mineDialog(d, done, toast) {
  let close = null;
  const rows = d.mine.map((a) => {
    const [label, cls] = STATUS[a.status] || ["", ""];
    const actions = h("div", { class: "cx-row" });
    if (a.status !== "published") {
      actions.append(
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Edit", onclick: () => { close?.(); writeDialog(d, a, done, toast); } }),
        h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Withdraw", onclick: async () => {
          try { await postJson("/api/newspaper", { action: "withdraw", id: a.id }); toast("Withdrawn."); close?.(); done(); } catch (e) { toast(e.message); }
        } }));
    } else if (a.editionId) {
      actions.append(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Read it", onclick: () => {
        close?.();
        history.replaceState(null, "", `#updates/paper/${a.editionId}`);
        done(a.editionId);
      } }));
    }
    return h("div", { class: "gz-mine" },
      h("div", {}, h("strong", { text: a.title }), h("div", { class: "text-3", text: `${a.sectionName} · ${a.words} words` }),
        h("span", { class: `gz-st ${cls}`, text: label }), a.note ? h("p", { class: "gz-note", text: `Staff note: ${a.note}` }) : null),
      actions);
  });
  const dlg = openDialog({ title: "My articles", body: h("div", { class: "stack", style: "gap:10px" }, ...rows), actions: [{ label: "Close" }] });
  close = dlg.close;
}

function reviewDialog(d, done, toast) {
  if (!d.queue.length) {
    openDialog({ title: "Review articles", body: h("p", { class: "text-2", text: `Nothing to review. ${d.nextCount} accepted article${d.nextCount === 1 ? "" : "s"} will be in the next paper.` }), actions: [{ label: "Close" }] });
    return;
  }
  const a = d.queue[0];
  const body = h("div", { class: "gz-body md gz-review" });
  body.append(renderMarkdown(a.body));
  const front = h("input", { type: "checkbox", id: "gz-front" });
  const note = h("input", { class: "input", id: "gz-note", maxlength: 300, placeholder: "Why it's sent back (the writer sees this)" });
  const next = () => {   // straight on to the next article, if there is one
    d.queue.shift();
    done();
    if (d.queue.length) setTimeout(() => reviewDialog(d, done, toast), 0);
  };
  openDialog({
    title: `Review (${d.queue.length} waiting)`,
    body: h("div", { class: "form" },
      h("div", { class: "gz-kicker", text: a.sectionName }),
      h("h3", { class: "gz-head", text: a.title }),
      h("div", { class: "gz-by", text: `By ${a.author}${a.fromGame ? " · written in game" : ""} · ${a.words} words` }),
      body,
      h("label", { class: "check" }, front, "Front-page story"),
      field("Note if you send it back", note)),
    actions: [
      { label: "Later" },
      { label: "Send back", onClick: async () => { await postJson("/api/newspaper", { action: "reject", id: a.id, note: note.value }); toast("Sent back to the writer."); next(); } },
      { label: "Accept", kind: "primary", onClick: async () => { await postJson("/api/newspaper", { action: "approve", id: a.id, front: front.checked }); toast("Accepted for the next paper."); next(); } },
    ],
  });
}
