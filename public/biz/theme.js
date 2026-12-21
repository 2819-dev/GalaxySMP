// Runs before the page paints, so there is no flash of the wrong colours.
// The app follows the device's light or dark setting unless you picked Light or Dark in the account menu (biz_appearance; the old biz_theme key was saved for everyone, so it is ignored).
(function () {
  var pick = "auto";
  try { pick = localStorage.getItem("biz_appearance") || "auto"; } catch (e) { /* private mode */ }
  var dark = pick === "dark" || (pick !== "light" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.themeOwner = "biz";   // tells /js/site.js not to apply the website's own theme here
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", dark ? "#0b0e1a" : "#f5f6fb");
})();
