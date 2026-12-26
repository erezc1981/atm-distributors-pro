// מצב יום/לילה: נטען לפני הדף כדי שלא יהבהב לבן. הבחירה נשמרת במכשיר
(function () {
  var t = null;
  try { t = localStorage.getItem("atm_theme"); } catch (e) { /* בלי אחסון */ }
  if (t !== "dark" && t !== "light") t = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
})();
