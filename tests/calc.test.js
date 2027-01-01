// בדיקות לחישובי הכסף של האתר. הרצה: node --test tests/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadApp } = require("./load-app.js");

const app = loadApp();
const load = (balance, targetK) => app.call("calcLoadAmountILS", balance, targetK);
// מערכים ואובייקטים שנוצרו בתוך app.js שייכים להקשר אחר - משווים כערכים פשוטים
const plain = (v) => JSON.parse(JSON.stringify(v));

// ---------- סכום ההטענה ----------
test("הטענה: דוגמאות בחבילות של 5K", () => {
  const cases = [
    // [יתרה, יעד באלפים, הטענה צפויה]
    [8900, 15, 5000],    // חסר 6,100; אחרי 5K חסר 1,100 - מותר
    [13000, 15, 0],      // חסר בדיוק 2,000 - לא מטעינים
    [12900, 15, 5000],   // חסר 2,100 - מטעינים
    [8000, 15, 5000],    // חסר 7,000; אחרי 5K חסר בדיוק 2,000 - מותר
    [7900, 15, 10000],   // אחרי 5K היה חסר 2,100 - חבילה נוספת
    [0, 15, 15000],
    [0, 60, 60000],      // חוסר מותר 3,000 (5% מ-60K)
    [57000, 60, 0],
    [56900, 60, 5000],
    [195000, 200, 0],    // החוסר המותר נעצר ב-5,000
    [194900, 200, 5000]
  ];
  for (const [balance, target, expected] of cases) {
    assert.equal(load(balance, target), expected, `יתרה ${balance}, יעד ${target}K`);
  }
});

test("הטענה: בלי יעד, או כשהיתרה מעל היעד - אפס", () => {
  assert.equal(load(5000, null), 0);
  assert.equal(load(5000, undefined), 0);
  assert.equal(load(20000, 15), 0);
  assert.equal(load(15000, 15), 0);
});

test("הטענה: תמיד מספר החבילות הקטן ביותר שמספיק", () => {
  for (let target = 5; target <= 200; target += 5) {
    const allowed = Math.min(5000, Math.max(2000, target * 1000 * 0.05));
    for (let balance = 0; balance <= target * 1000; balance += 700) {
      const amount = load(balance, target);
      const missing = target * 1000 - balance;
      const where = `יתרה ${balance}, יעד ${target}K, הטענה ${amount}`;
      assert.equal(amount % 5000, 0, where);
      assert.ok(missing - amount <= allowed, `חסר יותר מדי: ${where}`);
      if (amount > 0) assert.ok(missing - (amount - 5000) > allowed, `חבילה מיותרת: ${where}`);
    }
  }
});

test("ספירת חבילות 5K: רק סכומים שנגמרים ב-5 אלף", () => {
  assert.equal(app.call("countPacks5k", [5000, 10000, 15000, 20000, 0, null]), 2);
});

// ---------- תקופות בחודש ----------
test("תקופות: משכורות 8-12, קצבאות 26-29, השאר רגיל", () => {
  const period = (iso) => app.call("monthPeriodOfIso", iso);
  for (const [day, expected] of [["07", "regular"], ["08", "salaries"], ["12", "salaries"], ["13", "regular"],
    ["25", "regular"], ["26", "allowances"], ["29", "allowances"], ["30", "regular"]]) {
    assert.equal(period(`2026-11-${day}`), expected, day);
  }
});

test("תקופות: בדצמבר 2026 הקצבאות הוקדמו ל-23-26", () => {
  const period = (iso) => app.call("monthPeriodOfIso", iso);
  assert.equal(period("2026-12-22"), "regular");
  assert.equal(period("2026-12-23"), "allowances");
  assert.equal(period("2026-12-26"), "allowances");
  assert.equal(period("2026-12-28"), "regular");
});

// ---------- היעד בפועל ----------
// "היום" בבדיקות האלה: יום ראשון. ימי קו: ראשון, שלישי, חמישי
function targetFor(terminal, { rules = {}, manual = false, today = "2026-11-15" } = {}) {
  return loadApp(today).run(`
    routeDays = [0, 2, 4];
    manualOnly = args.manual;
    activeRules = { refillDay: "0", monthPeriod: "regular", jewishMode: "regular", arabMode: "regular", mixedMode: "regular", extraPct: "0", ...args.rules };
    return getEffectiveTargetK(args.terminal);`, { terminal, rules, manual });
}

test("יעד: אין יעד, יעד כללי ויעד לפי יום", () => {
  assert.equal(targetFor({}), null);
  assert.equal(targetFor({ baseTargetK: 20 }), 20);
  assert.equal(targetFor({ baseTargetK: 20, targetByDay: { 0: { k: 35 } } }), 35);
  assert.equal(targetFor({ baseTargetK: 20, targetByDay: { 2: { k: 35 } } }), 20);
});

test("יעד: חג משפיע לפי המגזר", () => {
  const rules = { jewishMode: "holiday", mixedMode: "holiday" };
  assert.equal(targetFor({ baseTargetK: 100, sector: "jewish" }, { rules }), 70);
  assert.equal(targetFor({ baseTargetK: 100, sector: "haredi" }, { rules }), 70);
  assert.equal(targetFor({ baseTargetK: 100, sector: "arab" }, { rules }), 130);
  assert.equal(targetFor({ baseTargetK: 100, sector: "mixed" }, { rules }), 85);
  assert.equal(targetFor({ baseTargetK: 100, sector: "none" }, { rules }), 100);
});

test("יעד: מצב ידני מתעלם מחגים ומשכורות, ומשאיר תוספת ידנית", () => {
  const rules = { jewishMode: "holiday", monthPeriod: "salaries", extraPct: "25" };
  assert.equal(targetFor({ baseTargetK: 100 }, { rules, manual: true }), 125);
});

test("יעד: תוספת משכורות מלאה רק כשהביקור מכסה את ה-10 לחודש", () => {
  const rules = { monthPeriod: "salaries" };
  // ראשון 8.11.2026, עד שלישי ה-10: שני ימים (8, 9) - חצי מהתוספת של 15%
  assert.equal(targetFor({ baseTargetK: 100 }, { rules, today: "2026-11-08" }), 108);
  // ראשון 10.1.2027 - ה-10 בתוך הביקור
  assert.equal(targetFor({ baseTargetK: 100 }, { rules, today: "2027-01-10" }), 115);
  // האחוז של המסוף עצמו קודם לאחוז של הקו
  assert.equal(targetFor({ baseTargetK: 100, periodPct: { salaries: 40 } }, { rules, today: "2027-01-10" }), 140);
});

test("יעד: תקרת משכורות לא מורידה מתחת ליעד הרגיל", () => {
  const opts = { rules: { monthPeriod: "salaries" }, today: "2027-01-10" };
  assert.equal(targetFor({ targetByDay: { 0: { k: 100, capSal: 105 } } }, opts), 105);
  assert.equal(targetFor({ targetByDay: { 0: { k: 100, capSal: 80 } } }, opts), 100);
});

// ---------- תכנון היעדים מההיסטוריה ----------
// 9 שבועות, 1,000 ש"ח ביום, בתקופה בלי חגים. badDays: ימים בלי אף משיכה; amounts: סכום אחר ליום מסוים
function planFor(badDays = [], daysCount = 63, amounts = () => 1000) {
  const list = [];
  for (let i = 0; i < daysCount; i++) {
    const iso = new Date(Date.UTC(2026, 9, 11 + i)).toISOString().slice(0, 10);
    list.push([iso, { 101: { tx: 5, withdrawn: badDays.includes(iso) ? 0 : amounts(iso, i) } }]);
  }
  return plain(app.run(`
    routeDays = [0, 2, 4];
    return computePlan(new Map(args.list), [{ id: "101" }]).rows[0];`, { list }));
}

test("תכנון: צפי עד הביקור הבא, מקדם ביטחון ועיגול ל-5K", () => {
  const row = planFor();
  assert.equal(row.enough, true);
  assert.deepEqual([row.byDay[0].cover, row.byDay[2].cover, row.byDay[4].cover], [2, 2, 3]);
  assert.deepEqual([row.byDay[0].expected, row.byDay[4].expected], [2000, 3000]);
  assert.deepEqual([row.byDay[0].k, row.byDay[4].k], [5, 5]);
});

test("תכנון: מקדם ביטחון אישי - קטן במסוף יציב, גדול במסוף קופצני, ולא יותר מ-60%", () => {
  assert.equal(planFor().safety, 0.1);
  const jumpy = planFor([], 63, (_iso, i) => (Math.floor(i / 7) % 3 === 0 ? 1400 : 800)); // שבוע חזק כל 3 שבועות
  assert.ok(jumpy.safety > 0.3 && jumpy.safety <= 0.6, `מקדם ${jumpy.safety}`);
  assert.equal(planFor([], 63, (_iso, i) => (Math.floor(i / 7) % 3 === 0 ? 5000 : 200)).safety, 0.6);
});

test("תכנון: היעד מעוגל תמיד כלפי מעלה ל-5K", () => {
  // חמישי-שבת: 3 ימים של 1,520 ועוד 10% = 5,016
  assert.equal(planFor([], 63, () => 1520).byDay[4].k, 10);
});

test("תכנון: מסוף חדש לא יורד מהשיא של 4 השבועות האחרונים", () => {
  const row = planFor([], 63, (iso) => (iso === "2026-12-03" ? 12000 : 1000)); // יום חמישי חריג
  assert.equal(row.floored, true);
  assert.equal(row.byDay[4].k, 15); // נמשכו 14,000 בחמישי-שבת
});

test("תכנון: ימי תקלה לא מורידים את הממוצע", () => {
  assert.equal(planFor(["2026-11-16", "2026-11-17", "2026-11-18"]).overall, 1000);
});

test("תכנון: בלי מספיק היסטוריה אין המלצה", () => {
  // מסוף חדש עם פחות משבוע - עדיין לומד
  const r = planFor([], 5);
  assert.equal(r.enough, false);
  assert.equal(r.learning, true);
  // מסוף ותיק עם מעט ימים (למשל חסרים דוחות) - לא מקבל המלצה עד 21 ימים
  const list = [["2026-06-01", { 101: { tx: 1, withdrawn: 1000 } }]];
  for (let i = 0; i < 10; i++) list.push([new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10), { 101: { tx: 5, withdrawn: 1000 } }]);
  const old = plain(app.run(`routeDays = [0, 2, 4]; return computePlan(new Map(args.list), [{ id: "101" }]).rows[0];`, { list }));
  assert.equal(old.enough, false);
});

test("תכנון: מסוף חדש מקבל המלצה אחרי שבוע, עם ביטחון מקסימלי ולא פחות מהשיא", () => {
  const r = planFor([], 10, (iso, i) => (i === 3 ? 6000 : 1000));
  assert.equal(r.enough, true);
  assert.equal(r.learning, true);
  assert.equal(r.safety, 0.6);
  // רצף של יומיים שכולל את ה-6,000 = 7,000 -> לפחות 10K
  assert.ok(r.rd.every((d) => r.byDay[d].k >= 10));
  // אחרי 21 ימים - חישוב רגיל
  assert.equal(planFor([], 30).learning, false);
});

// ---------- ימי הטענה, תחזית ודוח היעדים ----------
test("יום הטענה: המשיכות מושלמות לפי הסכום שסומן, ואם לא מסתדר - היום לא אמין", () => {
  const day = (v) => plain(app.call("engineDay", v));
  assert.deepEqual(day({ tx: 9, withdrawn: 1500 }), { tx: 9, withdrawn: 1500 });
  assert.deepEqual(day({ tx: 9, withdrawn: 1500, loadedEst: 14200, marked: 15000 }), { tx: 9, withdrawn: 2300 });
  for (const v of [{ loadedEst: 14200 }, { loadedEst: 14200, marked: 10000 }, { loadedEst: 5000, marked: 15000 }]) {
    assert.equal(day({ tx: 9, withdrawn: 1500, ...v }).unreliable, true);
  }
});

test("תחזית: צפוי להיגמר לפני הביקור הבא", () => {
  // שישי 13.11.2026 בשעה 09:00, הביקור הבא ביום ראשון
  const at = loadApp("2026-11-13");
  const runOut = (t) => plain(at.run("routeDays = [0, 2, 4]; return runOutBeforeVisit(args.t);", { t: { avgByDay: Array(7).fill(1000), ...t } }));
  assert.deepEqual(runOut({ balance: 1500 }), { iso: "2026-11-14", visitIso: "2026-11-15" });
  assert.equal(runOut({ balance: 5000 }), null);
  assert.equal(runOut({ balance: 0, avgByDay: undefined }), null);
  const now = new Date(2026, 10, 13, 9).getTime();
  assert.equal(runOut({ balance: 0, refilled: true, lastRefilledAt: now, syncedAt: now - 1000 }), null); // היתרה עוד לא התעדכנה
  // ביום קו לפני הביקור אין אזהרה
  assert.equal(loadApp("2026-11-15").run("routeDays = [0, 2, 4]; return runOutBeforeVisit(args.t);", { t: { balance: 0, avgByDay: Array(7).fill(1000) } }), null);
});

test("דוח היעדים: להעלות, להוריד, מתאים ומעט נתונים", () => {
  const visits = (id, level, left, n = 6) => Array.from({ length: n }, (_, i) => ({ terminalId: id, at: i * 2 * 864e5, balanceBefore: left, amount: level - left }));
  const res = plain(app.call("computeCoverage", [...visits("1", 20000, 500), ...visits("2", 20000, 15000), ...visits("3", 20000, 6000), ...visits("4", 20000, 6000, 3), ...visits("5", 5000, 4000)]));
  assert.deepEqual(res.map((r) => r.verdict), ["up", "down", "ok", "few", "ok"]);
  assert.equal(res[0].near, 5);
  // סומן אחרי שהיתרה כבר התעדכנה - לא נספר
  assert.equal(app.call("computeCoverage", [{ terminalId: "1", at: 0, balanceBefore: 0, amount: 20000 }, { terminalId: "1", at: 2 * 864e5, balanceBefore: 20000, amount: 15000 }])[0].skipped, 1);
});

test("כיסוי יעדים: הטענה נוספת באותו ביקור נחשבת לביקור אחד", () => {
  const H = 36e5;
  const r = app.call("computeCoverage", [
    { terminalId: "1", at: 0, balanceBefore: 2000, amount: 10000 }, { terminalId: "1", at: 3 * H, balanceBefore: 2000, amount: 5000 },
    { terminalId: "1", at: 48 * H, balanceBefore: 3400, amount: 10000 }])[0];
  assert.equal(r.n, 1);
  assert.equal(r.level, 17000);
  assert.equal(r.skipped, 0);
});

test("יום העצמאות: רמז, מחוץ לממוצע, ולא יום מנוחה חרדי", () => {
  assert.equal(app.call("holidayHintFor", "2027-05-12"), "יום העצמאות");
  assert.equal(app.call("isPlanSpecialDate", "2027-05-12"), true);
  assert.equal(app.run("return isRestDate(new Date(2027, 4, 12));"), false);
});

// ---------- קריאת דוחות ----------
test("דוחות: קריאת ייצוא מכספונט עם תאריך ישראלי וסכומים עם פסיקים", () => {
  const table = app.call("csvToRows", '\uFEFFמסוף,שם,ת. ערך,עסקאות,סכום\n12345,"חנות, מרכז",05/11/2026,12,"4,300"\nסה"כ,,,12,"4,300"\n');
  assert.deepEqual(plain(app.call("parseHistoryRows", table)),
    [{ tid: "12345", name: "חנות, מרכז", date: "2026-11-05", tx: 12, withdrawn: 4300 }]);
});

test("דוחות: תאריך של Excel כמספר סידורי", () => {
  const rows = app.call("parseHistoryRows", [["terminal", "name", "date", "transactions", "amount"], ["12345.0", "א", "46331", "3", "900"]]);
  assert.equal(rows[0].date, "2026-11-05");
  assert.equal(rows[0].tid, "12345");
});

test("דוחות: קובץ בלי הכותרות הנדרשות נדחה", () => {
  assert.throws(() => app.call("parseHistoryRows", [["a", "b"], ["1", "2"]]), /כותרות/);
});

// ---------- מחירון ואבטחת תצוגה ----------
test("מחירון: גבולות המסלולים לפי מספר מסופים", () => {
  const price = (n) => app.call("tierFor", n).monthly;
  assert.deepEqual([1, 20, 21, 50, 51, 100, 101, 200, 201].map(price), [29, 29, 49, 49, 79, 79, 119, 119, 179]);
});

test("escapeHtml מנטרל קוד בשמות ובהערות", () => {
  assert.equal(app.call("escapeHtml", `<img src=x onerror="a('b')">&`), "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;");
});

// ---------- התאמה בין האתר לכללי Firestore ----------
test("כללים: כל שדה שהאתר שומר ב-settings/route מותר ב-firestore.rules", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const saved = new Set();
  for (const m of read("app.js").matchAll(/\.doc\("route"\)\s*\.set\(\{([\s\S]*?)\}, \{ merge: true \}\)/g)) {
    let body = m[1];
    while (/\{[^{}]*\}/.test(body)) body = body.replace(/\{[^{}]*\}/g, "0"); // רק השדות העליונים
    body.split(",").map((x) => x.split(":")[0].trim()).filter(Boolean).forEach((k) => saved.add(k));
  }
  assert.ok(saved.has("days") && saved.has("planAuto"), "לא נמצאו השמירות ב-app.js");
  const block = read("firestore.rules").split("match /settings/route {")[1].split("match /")[0];
  const lists = [...block.matchAll(/hasOnly\(\[([^\]]*)\]\)/g)].map((m) => m[1].match(/\w+/g));
  assert.equal(lists.length, 2); // יצירה ועדכון
  for (const list of lists) for (const key of saved) assert.ok(list.includes(key), `השדה ${key} חסר בכללים`);
});

// ---------- סמל האפליקציה ----------
test("סמלים: כל קובץ במניפסט קיים, במידה הנכונה, ולא תמונה ריקה", () => {
  const zlib = require("node:zlib");
  const root = path.join(__dirname, "..");
  const { icons } = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.ok(icons.length);
  for (const icon of icons) {
    const png = fs.readFileSync(path.join(root, icon.src));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
    const parts = [];
    for (let i = 8; i < png.length; i += 12 + png.readUInt32BE(i)) {
      if (png.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(png.subarray(i + 8, i + 8 + png.readUInt32BE(i)));
    }
    // פענוח השורות (מסנני PNG) וספירת הפיקסלים הצבועים: אטומים ולא לבנים
    const raw = zlib.inflateSync(Buffer.concat(parts));
    const size = png.readUInt32BE(16);
    const bpp = png[25] === 6 ? 4 : 3; // RGBA או RGB
    const stride = size * bpp;
    assert.equal(raw.length, (stride + 1) * size, `${icon.src}: צריך להיות RGB או RGBA`);
    let prev = Buffer.alloc(stride);
    let painted = 0;
    for (let y = 0; y < size; y++) {
      const type = raw[y * (stride + 1)];
      const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
      for (let x = 0; x < stride; x++) {
        const l = x >= bpp ? row[x - bpp] : 0, u = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
        const p = l + u - c, pl = Math.abs(p - l), pu = Math.abs(p - u), pc = Math.abs(p - c);
        row[x] += [0, l, u, (l + u) >> 1, pl <= pu && pl <= pc ? l : pu <= pc ? u : c][type];
      }
      for (let x = 0; x < stride; x += bpp) if (row[x] < 200 && (bpp === 3 || row[x + 3] > 200)) painted += 1;
      prev = row;
    }
    assert.ok(painted / size ** 2 > 0.7, `${icon.src} נראה ריק`);
  }
});
