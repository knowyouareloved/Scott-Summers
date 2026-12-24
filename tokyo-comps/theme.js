// Runs before the first paint so a dark page never flashes white. A file of its
// own because the page's security policy allows no inline scripts.
(function () {
  var saved = null;
  try { saved = localStorage.getItem("tc-theme"); } catch (e) { /* private window */ }
  var dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.js = "1"; // the buttons at the top do nothing without it
})();
