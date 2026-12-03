// The lock screen: a countdown to the opening time (if the owner set one) and an automatic
// reload the moment the website is unlocked. Nothing here is needed for the page to read well.
const box = document.querySelector("[data-launch]");
const opensEl = document.querySelector("[data-opens]");

if (box) {
  const end = Date.parse(box.dataset.launch);
  const cell = (u) => box.querySelector(`[data-u="${u}"]`);
  const two = (n) => String(n).padStart(2, "0");
  if (opensEl && Number.isFinite(end)) {
    opensEl.textContent = "Opens " + new Date(end).toLocaleString([], { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  const tick = () => {
    let left = Math.max(0, Math.floor((end - Date.now()) / 1000));
    if (!Number.isFinite(end)) return;
    if (end - Date.now() <= 0) {
      box.replaceChildren();
      box.className = "soon";
      box.textContent = "Opening any moment now…";
      box.hidden = false;
      if (opensEl) opensEl.textContent = "";
      return clearInterval(timer);
    }
    cell("d").textContent = two(Math.floor(left / 86400)); left %= 86400;
    cell("h").textContent = two(Math.floor(left / 3600)); left %= 3600;
    cell("m").textContent = two(Math.floor(left / 60));
    cell("s").textContent = two(left % 60);
    box.hidden = false;
  };
  var timer = setInterval(tick, 1000);
  tick();
}

// When the owner unlocks the website, anyone looking at this screen is let in.
async function check() {
  try {
    const d = await (await fetch("/api/lockdown", { cache: "no-store" })).json();
    if (d && d.ok && d.on === false) location.reload();
  } catch { /* offline: try again later */ }
}
setInterval(() => { if (document.visibilityState === "visible") check(); }, 30000);
