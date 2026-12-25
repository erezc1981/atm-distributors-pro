// רץ אחרי כל עריכה של Claude: בדיקת תחביר לקובצי JS, ובדיקות החישובים כש-app.js או הבדיקות משתנים.
// יציאה עם קוד 2 מחזירה ל-Claude את השגיאה כדי שיתקן.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
let file = "";
try {
  file = JSON.parse(fs.readFileSync(0, "utf8")).tool_input.file_path || "";
} catch (e) { process.exit(0); }

const rel = path.relative(root, path.resolve(root, file)).split(path.sep).join("/");
if (!rel.endsWith(".js") || rel.startsWith("..") || !fs.existsSync(path.join(root, rel))) process.exit(0);

function check(args, title) {
  const res = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  if (res.status === 0) return;
  process.stderr.write(`${title}\n${(res.stdout || "") + (res.stderr || "")}`.slice(0, 6000));
  process.exit(2);
}

check(["--check", rel], `שגיאת תחביר ב-${rel}:`);
if (rel === "app.js" || rel.startsWith("tests/")) {
  check(["--test", "--test-reporter=dot", "tests/calc.test.js"], "בדיקות החישובים נכשלו:");
}
