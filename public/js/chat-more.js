// The "..." button on a message: Copy text and Copy link to message.
// A message link looks like galaxymc.us/community#chat/m123 and opens the channel at that message.
import { icon, toast, copyText } from "/js/site.js";
import { chatState as state, messageActionHooks, currentChannel } from "/js/chat.js";

let menu = null;
function closeMenu() { menu?.remove(); menu = null; }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

export function messageLink(channel, m) {
  return `${location.origin}/community#${channel.slug}/m${m.id}`;
}

function openMenu(btn, m) {
  closeMenu();
  const ch = currentChannel();
  const items = [];
  if (m.content) items.push(["copy", "Copy text", () => copyText(m.content, "Message copied")]);
  if (ch && ch.kind === "text") items.push(["link", "Copy link to message", () => copyText(messageLink(ch, m), "Link copied. Paste it in a message to share it.")]);
  if (!items.length) { toast("Nothing to copy from this message."); return; }
  const box = document.createElement("div");
  box.className = "msg-menu";
  box.setAttribute("role", "menu");
  for (const [ic, label, run] of items) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "msg-menu-item";
    b.setAttribute("role", "menuitem");
    b.innerHTML = icon(ic);
    b.append(label);
    b.addEventListener("click", (e) => { e.stopPropagation(); closeMenu(); run(); });
    box.append(b);
  }
  document.body.append(box);
  const r = btn.getBoundingClientRect();
  const w = box.offsetWidth, h = box.offsetHeight;
  box.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 8))}px`;
  box.style.top = `${r.bottom + 6 + h > innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
  menu = box;
  box.querySelector("button")?.focus();
  setTimeout(() => document.addEventListener("click", closeMenu, { once: true }), 0);
}

messageActionHooks.push((m, actions, actionBtn) => {
  if (!state.me || m.kind === "presence") return;
  const b = actionBtn("more", "More", (e) => { e.stopPropagation(); openMenu(e.currentTarget, m); });
  b.setAttribute("aria-haspopup", "menu");
  actions.append(b);
});
