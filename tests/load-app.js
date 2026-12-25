// טוען את app.js כמו שהוא (בלי לשנות אותו) בתוך דפדפן מדומה, עם תאריך קבוע.
// אין כאן רשת ואין Firebase אמיתי: כל קריאה אליהם מגיעה לאובייקט ריק.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

// אובייקט שמקבל כל פעולה ולא עושה כלום
function blank() {
  const target = function () {};
  const self = new Proxy(target, {
    get(_t, key) {
      if (key === Symbol.toPrimitive) return () => "";
      if (key === Symbol.iterator) return function* () {};
      if (key === "then") return undefined; // לא Promise
      if (key === "length") return 0;
      return self;
    },
    set: () => true,
    apply: () => self,
    construct: () => self
  });
  return self;
}

// today: תאריך "היום" של הבדיקה, לפי השעון המקומי (YYYY-MM-DD)
function loadApp(today = "2026-11-15") {
  const [y, m, d] = today.split("-").map(Number);
  const fixed = new Date(y, m - 1, d, 9, 0, 0).getTime();
  class FixedDate extends Date {
    constructor(...args) {
      if (args.length) super(...args); else super(fixed);
    }
    static now() { return fixed; }
  }
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const location = { href: "https://example.test/", search: "", hash: "", origin: "https://example.test", pathname: "/" };
  const sandbox = {
    console, URL, URLSearchParams, TextEncoder, TextDecoder, Intl, atob, btoa,
    Date: FixedDate,
    document: blank(), firebase: blank(), navigator: blank(),
    localStorage: storage, sessionStorage: storage, location,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, addEventListener() {}, removeEventListener() {},
    matchMedia: () => blank(), alert() {}, confirm: () => false,
    fetch: () => { throw new Error("הבדיקות לא ניגשות לרשת"); }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SOURCE, sandbox, { filename: "app.js" });
  // run: מריץ ביטוי בתוך app.js (גישה גם ל-const/let). הערכים מועברים דרך args
  const run = (code, args = {}) => {
    sandbox.__args = args;
    return vm.runInContext(`(() => { const args = __args; ${code} })()`, sandbox);
  };
  const call = (name, ...list) => run(`return ${name}(...args.list);`, { list });
  return { run, call };
}

module.exports = { loadApp };
