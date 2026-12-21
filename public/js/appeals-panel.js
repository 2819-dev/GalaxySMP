// Control Panel > Moderation > Appeals: read ban appeals, accept (lifts the ban) or decline, with an answer.
import { h, openDialog, postJson, getJson, field } from "/js/dialog.js";

const WHICH = { game: "Minecraft server", website: "Community", both: "Server and community" };
const fmt = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function setupAppeals({ loaders, toast, setBadge }) {
  let status = "open";
  const list = document.getElementById("appeal-list");
  document.querySelectorAll("#appeal-filter button").forEach((b) => b.addEventListener("click", () => {
    status = b.dataset.status;
    document.querySelectorAll("#appeal-filter button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    loaders.appeals();
  }));
  loaders.appeals = async () => {
    let d;
    try { d = await getJson(`/api/mod/appeals?status=${status}`); } catch (e) { list.replaceChildren(h("p", { class: "text-3", text: e.message })); return; }
    setBadge("appeals", d.open);
    if (!d.appeals.length) { list.replaceChildren(h("div", { class: "panel empty", text: status === "open" ? "No appeals waiting." : "None yet." })); return; }
    list.replaceChildren(...d.appeals.map((a) => {
      const foot = h("div", { class: "sg-foot" }, h("span", { text: `${WHICH[a.which]} ban · ${fmt(a.createdAt)}` }));
      if (a.status === "open") foot.append(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Message the player", onclick: () => message(a) }));
      if (a.status === "open" && a.newFromPlayer) foot.append(h("button", { class: "btn btn-ghost btn-sm", type: "button", text: "Mark read",
        onclick: async () => { try { await postJson(`/api/mod/appeals/${a.id}/seen`, {}); loaders.appeals(); } catch (e) { toast(e.message); } } }));
      if (a.status === "open" && d.canDecide) {
        foot.append(
          h("button", { class: "btn btn-primary btn-sm", type: "button", text: "Accept", onclick: () => decide(a, "accepted") }),
          h("button", { class: "btn btn-secondary btn-sm", type: "button", text: "Decline", onclick: () => decide(a, "declined") }));
      } else if (a.status === "open") {
        foot.append(h("span", { class: "text-3", text: "An Admin decides appeals." }));
      }
      return h("article", { class: "panel", style: "padding:16px" },
        h("div", { class: "ap-head" }, a.xuid ? h("a", { href: `/staff#players/${a.xuid}`, text: a.gamertag }) : h("b", { text: a.gamertag }),
          a.newFromPlayer ? h("span", { class: "ap-new", text: "New from the player" }) : null,
          h("span", { class: `sg-status ${{ open: "planned", accepted: "done", declined: "declined" }[a.status]}`, text: { open: "Waiting", accepted: "Accepted", declined: "Declined" }[a.status] })),
        a.gameBan ? h("p", { class: "text-3 small", style: "margin:6px 0 0", text: `Game ban by ${a.gameBan.by || "staff"}${a.gameBan.reason ? `: ${a.gameBan.reason}` : ""}` }) : null,
        h("p", { class: "ap-msg", style: "margin:10px 0", text: a.message }),
        a.messages?.length ? h("div", { class: "ap-thread" }, a.messages.map((m) => h("div", { class: `ap-note${m.fromStaff ? " staff" : ""}` },
          h("div", { class: "ap-note-head", text: `${m.fromStaff ? m.author : a.gamertag} · ${fmt(m.at)}` }), h("p", { text: m.body })))) : null,
        a.reply ? h("div", { class: `sg-reply ${a.status === "accepted" ? "done" : "declined"}` }, h("div", { class: "sg-reply-head", text: `Answer from ${a.handledBy || "staff"}` }), h("p", { text: a.reply })) : null,
        foot);
    }));
  };
  // Ask the player something before deciding. They see it on their appeal page (shown as "Staff") and can answer there.
  function message(a) {
    const text = h("textarea", { class: "input", rows: 4, maxlength: 1000, placeholder: "e.g. Which day did this happen, and who else was there?" });
    openDialog({
      title: `Message ${a.gamertag}`,
      body: h("div", { class: "form" }, field("Your message (the player sees it on their appeal page, signed \"Staff\")", text)),
      actions: [{ label: "Cancel" }, { label: "Send", kind: "primary", onClick: async () => {
        const r = await postJson(`/api/mod/appeals/${a.id}/message`, { body: text.value });
        toast(r.message || "Sent.");
        loaders.appeals();
      } }],
    });
  }
  function decide(a, st) {
    const reply = h("textarea", { class: "input", id: "ap-reply", rows: 4, maxlength: 1000,
      placeholder: st === "accepted" ? "e.g. Thanks for explaining. Your ban is lifted; please follow the rules." : "e.g. The ban stays because…" });
    const unban = h("input", { type: "checkbox", id: "ap-unban", checked: true });
    openDialog({
      title: `${st === "accepted" ? "Accept" : "Decline"} ${a.gamertag}'s appeal`,
      body: h("div", { class: "form" }, field("Answer (the player sees this on their appeal page)", reply),
        st === "accepted" ? h("label", { class: "check" }, unban, "Lift the ban now") : null),
      actions: [{ label: "Cancel" }, { label: st === "accepted" ? "Accept" : "Decline", kind: st === "accepted" ? "primary" : "danger", onClick: async () => {
        const r = await postJson(`/api/mod/appeals/${a.id}`, { status: st, reply: reply.value, unban: unban.checked });
        toast(r.message || "Saved.");
        loaders.appeals();
      } }],
    });
  }
  getJson("/api/mod/appeals?status=open").then((d) => setBadge("appeals", d.open)).catch(() => {});
}
