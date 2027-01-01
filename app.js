// אבטחה: האתר לא נטען בתוך מסגרת של אתר אחר (הגנה מהונאת לחיצות)
if (window.top !== window.self) window.top.location = window.self.location.href;

const firebaseConfig = {
  apiKey: "AIzaSyBKQfbitijJHfIGAKg9N2aNvT6BCHEYsCU",
  authDomain: "atm-distributors-pro.firebaseapp.com",
  projectId: "atm-distributors-pro",
  storageBucket: "atm-distributors-pro.firebasestorage.app",
  messagingSenderId: "431026876840",
  appId: "1:431026876840:web:619e1e27a24d3d69e92d9d"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
const auth = firebase.auth();
auth.languageCode = "he"; // מיילים של איפוס סיסמה / אימות - בעברית
const db = firebase.firestore();
// עבודה בלי קליטה: הנתונים נשמרים במכשיר והשינויים נשלחים כשהחיבור חוזר
db.enablePersistence({ synchronizeTabs: true }).catch((err) => console.warn("offline persistence unavailable:", err && err.code));

const ADMIN_UID = "TblW8UHDSBTh91BCJcqo3YKEqQJ3";
const TERMS_VERSION = "2026-11-26";

// ---------- מחירון לפי מספר מסופים (לא כולל מע"מ; שנתי = 11 חודשים) ----------
const PRICE_TIERS = [
  { max: 20, name: "בסיס", monthly: 29, yearly: 319 },
  { max: 50, name: "מקצועי", monthly: 49, yearly: 539 },
  { max: 100, name: "מתקדם", monthly: 79, yearly: 869 },
  { max: 200, name: "עסקי", monthly: 119, yearly: 1309 },
  { max: Infinity, name: "ללא הגבלה", monthly: 179, yearly: 1969 }
];
function tierFor(count) {
  return PRICE_TIERS.find((t) => Number(count || 0) <= t.max) || PRICE_TIERS[PRICE_TIERS.length - 1];
}

// ---------- חבר מביא חבר: שומרים את הקוד מהקישור עד ההרשמה ----------
const SITE_URL = "https://erezc1981.github.io/atm-distributors-pro/";
(function captureReferral() {
  const ref = new URLSearchParams(location.search).get("ref");
  if (ref && /^[A-Za-z0-9]{10,40}$/.test(ref)) {
    try { localStorage.setItem("atm_ref", ref); } catch (e) { /* ignore */ }
  }
})();
let dataUid = null;      // של מי הנתונים שמוצגים: המפיץ עצמו, או המפיץ שהזמין את העובד
let userRole = "owner";  // "owner" (מפיץ) או "driver" (עובד)
let workerName = "";     // שם המחובר שנרשם בהטענות ובקריאות לטכנאי (עובד: מההזמנה; מפיץ: שם Google או תחילת האימייל)

const AUTH_ERRORS_HE = {
  "auth/invalid-email": "כתובת האימייל לא תקינה.",
  "auth/missing-email": "יש להזין אימייל.",
  "auth/missing-password": "יש להזין סיסמה.",
  "auth/user-not-found": "האימייל או הסיסמה שגויים.",
  "auth/wrong-password": "האימייל או הסיסמה שגויים.",
  "auth/invalid-credential": "האימייל או הסיסמה שגויים.",
  "auth/invalid-login-credentials": "האימייל או הסיסמה שגויים.",
  "auth/email-already-in-use": "כבר קיים חשבון עם האימייל הזה. נסה להתחבר או לאפס סיסמה.",
  "auth/weak-password": "הסיסמה חלשה מדי - לפחות 6 תווים.",
  "auth/too-many-requests": "יותר מדי ניסיונות. נסה שוב בעוד כמה דקות.",
  "auth/network-request-failed": "אין חיבור לאינטרנט. בדוק את החיבור ונסה שוב.",
  "auth/user-disabled": "החשבון הזה הושבת. פנה לתמיכה.",
  "auth/requires-recent-login": "מטעמי אבטחה יש להתחבר מחדש ולנסות שוב.",
  "auth/operation-not-allowed": "ההתחברות עם Google עדיין לא הופעלה במערכת. פנה למנהל האתר.",
  "auth/unauthorized-domain": "ההתחברות עם Google לא מאושרת מהכתובת הזו. פנה למנהל האתר.",
  "auth/popup-blocked": "הדפדפן חסם את חלון Google. אשר חלונות קופצים ונסה שוב.",
  "auth/account-exists-with-different-credential": "כבר קיים חשבון עם האימייל הזה. התחבר עם אימייל וסיסמה.",
  "permission-denied": "אין הרשאה לפעולה הזו.",
  "unavailable": "אין חיבור לשרת כרגע. נסה שוב בעוד רגע."
};
function errorHe(err, fallback) {
  const code = err && err.code ? String(err.code) : "";
  return AUTH_ERRORS_HE[code] || fallback || "אירעה שגיאה. נסה שוב.";
}

const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
const TRIAL_DAYS_DEFAULT = 30;

const ADJUSTMENTS = {
  refillDay: { midweek: 0, thursday: 25 },
  monthPeriod: { regular: 0, salaries: 15, allowances: 15 },
  // אחוזי החגים לפי דוחות הפעילות של 2026 (יום חג מול יום רגיל באותו יום בשבוע, ±6 שבועות), עם מרווח ביטחון
  jewishMode: { regular: 0, eve_holiday: 10, holiday: -30, yom_kippur: -75 },
  arabMode: { regular: 0, pre_eid: 20, eve_eid: 45, eid: -30, ramadan: 10 },
  // מסופים במגזר הערבי בחגים יהודיים: המשיכות עולות (נמדד +19% בערב חג, +32% בחג)
  arabOnJewish: { regular: 0, eve_holiday: 30, holiday: 30, yom_kippur: 0 },
  // מגזר משולב (יהודי + ערבי): בחירה נפרדת, שנבחרת לבד לפי תאריך הביקור. תוספת כמו במגזר שחוגג,
  // והורדה בחצי - כי הלקוחות מהמגזר השני ממשיכים למשוך כרגיל באותו יום
  mixedMode: { regular: 0, eve_holiday: 10, holiday: -15, yom_kippur: -38, pre_eid: 20, eve_eid: 45, eid: -15, ramadan: 10 }
};

let currentUser = null;
let currentTerminals = [];
let searchQuery = "";
let sortMode = "route"; // סידור רשימת המסופים (ראה sortTerminals)
try { sortMode = localStorage.getItem("atm_sort") || "route"; } catch (e) { /* ignore */ }
if (!["route", "load", "balance", "faults"].includes(sortMode)) sortMode = "route";
let unsubscribeTerminals = null;
let unsubscribeCas = null;
let unsubscribeProfile = null;
let selectedPlan = { id: "monthly", label: "חודשי (₪29 / חודש)" };
let subscriptionValid = true;
let registering = false; // בזמן הרשמה באימייל הפרופיל עוד לא נוצר - לא מציגים את שלב פתיחת החשבון
let termsAcceptedAtLogin = false; // סימן "קראתי" במסך הכניסה לפני ההמשך עם Google
let onbState = { needsProfile: false, routeExists: null, casExists: null, step: null }; // מדריך הכניסה הראשונה

// מפתח ציבורי להצפנת סיסמת כספונט (RSA-OAEP SHA-256). המפתח הפרטי נמצא רק ב-GitHub Secret של הסנכרון.
const CAS_PUBLIC_KEY_B64 = "MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA0JPcLc3Y/GaNa1vh3gI4vi0hAUWaBe8SgLPWXcPDHghJ10PId5XaV6XNDPvwqb3r7BHmZOpS2hphfYNBmq3HE2od3SnUT92lnZTDHW0dFHQ7AOJQqt6bL9OCzvUDZiViQy3dsKPIFoZ5j8Jk4A28yQ6vPikNymqrS0BS6dtGYNNpWkVSK6jOfzHBx1d3cHzdeSAdwJkSNpCaVELReKxbyZxsYcNV2xHIosQPc2C4uNfKsjuaeftZaajByXCZcNpt4Jk1GElyuysq7kawU+wP2tQEpFmWAe6XL7zP2BV8ddPxccbaUt9slUcrujCpGSmmns3nHvISrq1tH7O8VLJr9m205Rtx6YsJ0RWmB6arWWfIn9cN/CK4vAjk9ywVNA7GZAT22wcbyJq1ATVw1t9JlrC9O8i6NjK1sFsQDxISOxV9KlVFD0aoGc7Ydo0k8aVEalSAGibrKz7y+PxkifIxAj7jP6L6O+1Si8nFY9klvj2IH/E1bvvui5Ra7dj1hhRXAgMBAAE=";

async function encryptCasPassword(plain) {
  const der = Uint8Array.from(atob(CAS_PUBLIC_KEY_B64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("spki", der, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const enc = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, new TextEncoder().encode(plain));
  let bin = "";
  new Uint8Array(enc).forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
const SAFE_TERMINAL_ID = /^[A-Za-z0-9_-]{1,40}$/;

// חוסם עריכה כשהמנוי/הניסיון הסתיים (האכיפה האמיתית נמצאת ב-firestore.rules)
// פעולות ניהול (סף, יעד, מגזר, סדר, הסתרה) - למפיץ בלבד, לא לעובד
function guardManage() {
  if (userRole === "driver") {
    alert("פעולה זו זמינה רק למפיץ.");
    return false;
  }
  return guardWrite();
}

function guardWrite() {
  if (!currentUser || !dataUid) return false;
  if (!subscriptionValid && userRole === "driver") {
    alert("המנוי של המפיץ הסתיים - לא ניתן לעדכן כרגע.");
    return false;
  }
  if (!subscriptionValid) {
    openPaymentModal("תקופת הניסיון הסתיימה - יש לשדרג כדי להמשיך לערוך.");
    return false;
  }
  return true;
}

// פתיחת חלון התשלום תמיד עם המחיר המעודכן לפי מספר המסופים
function openPaymentModal(message) {
  if (typeof closeSheets === "function") closeSheets();
  renderPriceTier();
  document.getElementById("paymentFeedback").textContent = message || "";
  const phoneInput = document.getElementById("payerPhoneInput");
  if (!phoneInput.value) phoneInput.value = document.getElementById("alertPhoneInput").value || "";
  document.getElementById("paymentModal").classList.remove("hidden");
}
function closePaymentModal() {
  document.getElementById("paymentModal").classList.add("hidden");
}

function setLockedState(locked) {
  subscriptionValid = !locked;
  const banner = document.getElementById("lockBanner");
  banner.classList.toggle("hidden", !locked);
  if (locked && userRole === "driver") {
    banner.textContent = "🔒 המנוי של המפיץ הסתיים - הגישה של העובדים נחסמה עד שהמפיץ יחדש את המנוי.";
  }
  document.body.classList.toggle("sub-locked", locked);
}

// אחרי סוף הניסיון/המנוי: צפייה ביתרות בלבד. הפיצ'רים האלה נעולים עד שדרוג.
const PAID_FEATURES = {
  toggleReportsBtn: "הדוחות והמגמות",
  toggleAlertsBtn: "התראות הוואטסאפ",
  toggleDriversBtn: "ניהול העובדים",
  toggleAiBtn: "עוזר ה-AI"
};
document.addEventListener("click", (e) => {
  if (subscriptionValid) return;
  const btn = e.target.closest && e.target.closest("button[id]");
  const feature = btn && PAID_FEATURES[btn.id];
  if (!feature) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (userRole === "driver") {
    alert("המנוי של המפיץ הסתיים - לא ניתן להשתמש באפשרות הזו כרגע.");
    return;
  }
  openPaymentModal(`🔒 ${feature} - האפשרות זמינה במנוי פעיל בלבד. תקופת הניסיון הסתיימה - שדרג כדי לפתוח את כל האפשרויות.`);
}, true);

let activeRules = {
  refillDay: String(new Date().getDay()),
  monthPeriod: "regular",
  jewishMode: "regular",
  arabMode: "regular",
  mixedMode: "regular",
  extraPct: "0"
};

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatAmountILS(val) {
  const num = Number(val ?? 0);
  return Number.isFinite(num) ? num.toLocaleString("he-IL") : "0";
}

function formatAmountK(val) {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num) || num <= 0) return "0K";
  const kVal = num / 1000;
  const formattedK = Number.isInteger(kVal) ? String(kVal) : kVal.toFixed(1).replace(/\.0$/, "");
  return `${formattedK}K`;
}

function getTerminalTxMidnight(t) {
  const n = Number(t?.txSinceMidnight ?? 0);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
}

function updateTrialPill(profile = {}) {
  const pill = document.getElementById("trialDaysPill");
  const summary = document.getElementById("payTrialSummary");
  const status = profile.subscriptionStatus || "trial";
  const now = Date.now();

  const periodEnd = Number(profile.currentPeriodEnd) || 0;
  if (profile.plan === "owner_free" || (status === "active" && (!periodEnd || now <= periodEnd))) {
    pill.className = "trial-pill active-plan";
    pill.textContent = "מנוי פעיל";
    summary.textContent = "המנוי שלך פעיל.";
    setLockedState(false);
    return;
  }
  if (status === "active") {
    pill.className = "trial-pill expired";
    pill.textContent = "המנוי פג";
    summary.textContent = "תקופת המנוי הסתיימה. בחר מסלול כדי להמשיך.";
    setLockedState(true);
    return;
  }
  if (status !== "trial") {
    pill.className = "trial-pill expired";
    pill.textContent = "המנוי בוטל";
    summary.textContent = "המנוי בוטל. בחר מסלול כדי לחדש.";
    setLockedState(true);
    return;
  }

  const authCreatedMs = currentUser?.metadata?.creationTime
    ? Date.parse(currentUser.metadata.creationTime)
    : NaN;
  const createdAtMs = Number(profile.createdAt) || (Number.isFinite(authCreatedMs) ? authCreatedMs : now);
  const fallbackTrialEnd = createdAtMs + TRIAL_DAYS_DEFAULT * 24 * 60 * 60 * 1000;
  const trialEndMs = Number(profile.trialEndsAt) || fallbackTrialEnd;
  const diffMs = trialEndMs - now;
  const daysLeft = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));

  if (daysLeft > 0) {
    pill.className = "trial-pill";
    pill.textContent = `ניסיון: ${daysLeft} ${daysLeft === 1 ? "יום נותר" : "ימים נותרו"}`;
    summary.textContent = `נותרו לך ${daysLeft} ימים לתקופת הניסיון. ניתן לשדרג למנוי מלא בכל עת.`;
    setLockedState(false);
  } else {
    pill.className = "trial-pill expired";
    pill.textContent = "ניסיון: 0 ימים (הסתיים)";
    summary.textContent = "תקופת הניסיון הסתיימה. בחר מסלול כדי להמשיך להשתמש במערכת.";
    setLockedState(true);
  }
}

function getTerminalThreshold(t) {
  const parsed = Number(t.threshold);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 3000;
}

// ימי ביקור במסוף: מה שנקבע לו בתפריט ⋯, ואם לא נקבע - ימי הקו הרגילים
function hasOwnVisitDays(t) {
  return Boolean(t && Array.isArray(t.visitDays) && t.visitDays.length);
}
function terminalDays(t) {
  const own = hasOwnVisitDays(t) ? t.visitDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  return [...new Set(own.length ? own : routeDays)].sort((a, b) => a - b);
}
function isOnRouteToday(t) {
  return terminalDays(t).includes(Number(activeRules.refillDay));
}
function nextVisitDayFor(t) {
  const days = terminalDays(t);
  const from = Number(activeRules.refillDay);
  for (let i = 1; i <= 7; i++) if (days.includes((from + i) % 7)) return (from + i) % 7;
  return from;
}

function getTerminalSector(t) {
  if (t.sector === "arab") return "arab";
  if (t.sector === "haredi") return "haredi";
  if (t.sector === "none") return "none";
  if (t.sector === "mixed") return "mixed";
  return "jewish";
}

// יעד לפי יום ביקור (נקבע מתוך "כמה למלא בכל יום קו"); אם אין - היעד הכללי
function dayTargetK(t, dayIdx) {
  const map = t && t.targetByDay;
  if (!map || typeof map !== "object") return null;
  let raw = map[String(dayIdx)];
  if (raw && typeof raw === "object") raw = raw.k; // { k, capSal } מהתכנון
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

// תקרה לימי משכורות (באלפים): השיא שנמשך בפועל בביקור כזה בחצי השנה האחרונה + 10%
function dayCapSalK(t, dayIdx) {
  const raw = t && t.targetByDay && t.targetByDay[String(dayIdx)];
  const cap = raw && typeof raw === "object" ? Number(raw.capSal) : NaN;
  return Number.isFinite(cap) && cap > 0 ? cap : null;
}

function hasConfiguredTargetK(t) {
  if (!t) return false;
  if (dayTargetK(t, activeRules.refillDay) !== null) return true;
  const raw = t.baseTargetK;
  if (raw === null || raw === undefined || raw === "") return false;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0;
}

function getEffectiveTargetK(t) {
  if (!hasConfiguredTargetK(t)) return null;
  const perDay = dayTargetK(t, activeRules.refillDay);
  const baseK = perDay !== null ? perDay : Number(t.baseTargetK);
  const dayPct = manualExtraPct();
  if (manualOnly) return Math.max(0, Math.round(baseK * (1 + dayPct / 100)));
  // תוספת משכורות/קצבאות: לפי ההיסטוריה של המסוף עצמו; אם אין לו מספיק נתונים - לפי כל הקו
  const ownPeriodPct = t.periodPct && typeof t.periodPct === "object" ? Number(t.periodPct[activeRules.monthPeriod]) : NaN;
  const fullPeriodPct = activeRules.monthPeriod !== "regular" && Number.isFinite(ownPeriodPct)
    ? ownPeriodPct
    : Number(ADJUSTMENTS.monthPeriod?.[activeRules.monthPeriod] ?? 0);
  // התוספת חלה רק על הימים מהביקור ועד הביקור הבא שנופלים בתקופה (ביקור ב-12 לחודש: רק יום אחד מתוך 3)
  const periodPct = fullPeriodPct * periodShareOfSpan(activeRules.monthPeriod, Number(activeRules.refillDay), terminalDays(t));
  const sector = getTerminalSector(t);
  const sectorPct = sector === "arab"
    ? Number(ADJUSTMENTS.arabMode?.[activeRules.arabMode] ?? 0)
    : sector === "jewish" || sector === "haredi"
      ? Number(ADJUSTMENTS.jewishMode?.[activeRules.jewishMode] ?? 0)
      : 0;
  // חג יהודי שנבחר משפיע גם על מסופים במגזר הערבי (שם המשיכות עולות)
  const crossPct = sector === "arab" ? Number(ADJUSTMENTS.arabOnJewish?.[activeRules.jewishMode] ?? 0) : 0;
  const mixedFactor = sector === "mixed" ? 1 + Number(ADJUSTMENTS.mixedMode?.[activeRules.mixedMode] ?? 0) / 100 : 1;

  const totalFactor = (1 + dayPct / 100) * (1 + periodPct / 100) * (1 + sectorPct / 100) * (1 + crossPct / 100) * mixedFactor;
  let result = Math.max(0, Math.round(baseK * totalFactor));
  // ימי משכורות בלי חג: לא יותר מהשיא שהיה בפועל + 10%, ולא פחות מהיעד הרגיל של אותו יום
  const noHoliday = [activeRules.jewishMode, activeRules.arabMode, activeRules.mixedMode].every((m) => !m || m === "regular");
  const cap = perDay !== null && !t.manualTarget && activeRules.monthPeriod === "salaries" && noHoliday ? dayCapSalK(t, activeRules.refillDay) : null;
  if (cap !== null) {
    const regular = Math.round(baseK * (1 + dayPct / 100));
    result = Math.max(regular, Math.min(result, cap));
  }
  return result;
}

// ימי משכורות (8–12) וקצבאות (26–29) בכל חודש. כשמקדימים/דוחים תשלום (למשל ביטוח לאומי) -
// מוסיפים כאן את החודש: [יום ראשון, יום אחרון] של התקופה באותו חודש
const PERIOD_OVERRIDES = {
  allowances: { "2026-12": [23, 26] } // ביטוח לאומי הקדים את הקצבאות ל-23.12 (במקום 28.12)
};
function monthPeriodOfIso(iso) {
  const dom = Number(iso.slice(8, 10));
  const ym = iso.slice(0, 7);
  const sal = PERIOD_OVERRIDES.salaries && PERIOD_OVERRIDES.salaries[ym];
  if (sal ? dom >= sal[0] && dom <= sal[1] : dom >= 8 && dom <= 12) return "salaries";
  const alw = PERIOD_OVERRIDES.allowances && PERIOD_OVERRIDES.allowances[ym];
  if (alw ? dom >= alw[0] && dom <= alw[1] : dom >= 26 && dom <= 29) return "allowances";
  return "regular";
}

// איזה חלק מהימים שהביקור מכסה (עד הביקור הבא) נופל בימי המשכורות (8–12) או הקצבאות (26–29)
function periodShareOfSpan(period, dayIdx, daysList) {
  if (period !== "salaries" && period !== "allowances") return 0;
  if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx > 6) return 1;
  const rd = [...new Set(daysList && daysList.length ? daysList : routeDays)];
  const cover = rd.length ? nextRouteGap(dayIdx, rd) : 1;
  const start = visitDateFor(dayIdx);
  const inPeriod = (d) => monthPeriodOfIso(localIsoDate(d)) === period;
  let n = 0;
  let hasPayday = false;
  for (let k = 0; k < cover; k++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + k, 12);
    if (inPeriod(d)) n += 1;
    if (d.getDate() === 10) hasPayday = true;
  }
  // נבחר ידנית בתאריך שאין בו אף יום מהתקופה (למשל לבדיקה): מחשבים כמו ביקור מלא בתקופה -
  // משכורות כמו סופ"ש שכולל את ה-10 לחודש, קצבאות כמו כל הימים בתקופה
  if (n === 0) return 1;
  // משכורות: התוספת המלאה רק כשה-10 לחודש נופל בימים שהביקור מכסה (למשל ביקור בחמישי וה-10 בסופ"ש).
  // אחרת - כמו יום משכורות אחד בלבד
  if (period === "salaries") return hasPayday ? 1 : 1 / cover;
  return n / cover;
}

// חוסר מותר מתחת ליעד: 5% מהיעד, לא פחות מ-2,000 ₪ (20 שטרות) ולא יותר מ-5,000 ₪ (חבילה)
const SHORTFALL_PCT = 0.05;
const SHORTFALL_MIN_ILS = 2000;
const SHORTFALL_MAX_ILS = 5000;
function allowedShortfallILS(targetAmount) {
  return Math.min(SHORTFALL_MAX_ILS, Math.max(SHORTFALL_MIN_ILS, Math.round(targetAmount * SHORTFALL_PCT)));
}
function calcLoadAmountILS(balance, targetK) {
  if (targetK === null || targetK === undefined) return 0;
  const targetAmount = Number(targetK) * 1000;
  const currentBal = Number(balance ?? 0);
  const rawDiff = Math.max(0, targetAmount - currentBal);
  // המפיץ מגיע עם חבילות של 5K ו-10K מהבנק ולא סופר שטרות. חוסר קטן מתחת ליעד מותר (ראה allowedShortfallILS):
  // מטעינים את מספר החבילות הקטן ביותר שאחריו החוסר לא עובר את המותר. אם חסר יותר - חבילה נוספת (כלפי מעלה)
  const allowed = allowedShortfallILS(targetAmount);
  if (rawDiff <= allowed) return 0;
  const roundedTo5k = Math.ceil((rawDiff - allowed) / 5000) * 5000;
  return roundedTo5k > 0 ? roundedTo5k : 5000;
}

// חבילת 5K מהבנק נדרשת רק להטענה שמסתיימת ב-5 אלף (5K, 15K, 25K...) - את השאר משלימים בחבילות של 10K
function countPacks5k(amounts) {
  return amounts.filter((v) => Math.round(Number(v || 0) / 5000) % 2 === 1).length;
}


function renderDaysSelector(selectedDays = []) {
  const wrap = document.getElementById("daysContainer");
  wrap.innerHTML = DAYS.map((day, idx) => {
    const checked = selectedDays.includes(idx) ? "checked" : "";
    return `<label class="day-chip"><input type="checkbox" value="${idx}" ${checked} /> ${escapeHtml(day)}</label>`;
  }).join("");
}

function syncRuleChipButtons() {
  const active = [];
  document.querySelectorAll(".chip-btn").forEach((btn) => {
    const grp = btn.getAttribute("data-rule-group");
    const v = btn.getAttribute("data-rule-val");
    const on = activeRules[grp] === v;
    btn.classList.toggle("active", on);
    if (on && grp !== "refillDay" && grp !== "extraPct" && v !== "regular") active.push(btn.textContent.trim());
  });
  const pct = manualExtraPct();
  const pctInput = document.getElementById("extraPctInput");
  if (pctInput && document.activeElement !== pctInput) {
    pctInput.value = ["0", "25", "50"].includes(String(activeRules.extraPct ?? "0")) ? "" : String(pct);
  }
  if (pct) active.unshift(`תוספת ${pct > 0 ? "+" : ""}${pct}%`);
  const dayIdx = Number(activeRules.refillDay);
  if (Number.isInteger(dayIdx) && dayIdx >= 0 && dayIdx <= 6) active.unshift(`ביקור ${DAYS[dayIdx]}`);
  if (manualOnly) {
    // במצב ידני משכורות וחגים לא נכנסים לחישוב - לא מציגים אותם בתקציר
    for (let i = active.length - 1; i >= 0; i--) if (!active[i].startsWith("ביקור ") && !active[i].startsWith("תוספת ")) active.splice(i, 1);
    active.unshift("✋ ידני");
  }
  document.querySelectorAll("[data-calc-mode]").forEach((b) => {
    const on = (b.getAttribute("data-calc-mode") === "manual") === manualOnly;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", on ? "true" : "false");
  });
  const now = document.getElementById("calcModeNow");
  if (now) now.textContent = manualOnly ? "המצב עכשיו: ✋ ידני" : "המצב עכשיו: 🤖 אוטומטי";
  if (!manualOnly) active.unshift("🤖 אוטומטי");
  const bar = document.querySelector(".rules-bar");
  if (bar) bar.classList.toggle("manual-on", manualOnly);
  const cmNote = document.getElementById("calcModeNote");
  if (cmNote) cmNote.textContent = manualOnly
    ? "ההטענה לפי היעד שקבעת לכל מסוף (ותוספת באחוזים אם בחרת), בלי תוספות של משכורות, קצבאות או חגים. נשאר כך עד שתחזור לאוטומטי."
    : "היעד של כל מסוף, ועליו תוספות לפי התאריך: משכורות, קצבאות וחגים לפי מגזר.";
  // תקציר ההתאמות הפעילות בכותרת המקופלת
  const sum = document.getElementById("rulesSummary");
  if (sum) {
    sum.textContent = active.join(" · ");
    sum.classList.toggle("rules-active", active.some((a) => a !== "🤖 אוטומטי" && (!a.startsWith("ביקור ") || a.includes("%"))));
  }
}

// ---------- התאמות חישוב אוטומטיות לפי תאריך הביקור ----------
// לוח חגים (תאריך -> מצב). תאריכי חגים מוסלמיים תלויים בראיית הירח (±יום) - אפשר לשנות ידנית.
const HOLIDAY_CALENDAR = {
  jewish: {
    // 2026
    "2026-04-01": "eve_holiday", "2026-04-02": "holiday", "2026-04-07": "eve_holiday", "2026-04-08": "holiday",
    "2026-05-21": "eve_holiday", "2026-05-22": "holiday",
    "2026-09-11": "eve_holiday", "2026-09-12": "holiday", "2026-09-13": "holiday",
    "2026-09-20": "eve_holiday", "2026-09-21": "holiday",
    "2026-09-25": "eve_holiday", "2026-09-26": "holiday", "2026-10-02": "eve_holiday", "2026-10-03": "holiday",
    // 2027
    "2027-04-21": "eve_holiday", "2027-04-22": "holiday", "2027-04-27": "eve_holiday", "2027-04-28": "holiday",
    "2027-06-10": "eve_holiday", "2027-06-11": "holiday",
    "2027-10-01": "eve_holiday", "2027-10-02": "holiday", "2027-10-03": "holiday",
    "2027-10-10": "eve_holiday", "2027-10-11": "holiday",
    "2027-10-15": "eve_holiday", "2027-10-16": "holiday", "2027-10-22": "eve_holiday", "2027-10-23": "holiday",
    // 2028
    "2028-04-10": "eve_holiday", "2028-04-11": "holiday", "2028-04-16": "eve_holiday", "2028-04-17": "holiday",
    "2028-05-30": "eve_holiday", "2028-05-31": "holiday",
    "2028-09-20": "eve_holiday", "2028-09-21": "holiday", "2028-09-22": "holiday",
    "2028-09-29": "eve_holiday", "2028-09-30": "holiday",
    "2028-10-04": "eve_holiday", "2028-10-05": "holiday", "2028-10-11": "eve_holiday", "2028-10-12": "holiday"
  },
  // יום הזיכרון ויום העצמאות: לא נכנסים לממוצע של יום רגיל, ומוצג רמז בלבד (אינם יום מנוחה במגזר החרדי)
  national: {
    "2026-04-21": "יום הזיכרון", "2026-04-22": "יום העצמאות", "2027-05-11": "יום הזיכרון", "2027-05-12": "יום העצמאות",
    "2028-05-01": "יום הזיכרון", "2028-05-02": "יום העצמאות"
  },
  yomKippur: ["2026-09-21", "2027-10-11", "2028-09-30"],
  arabEves: ["2026-03-19", "2026-05-26", "2027-03-09", "2027-05-15", "2028-02-25", "2028-05-04"], // ערב עיד אל-פיטר / עיד אל-אדחא
  ramadan: [["2026-02-18", "2026-03-19"], ["2027-02-08", "2027-03-08"], ["2028-01-28", "2028-02-24"]] // טווחי רמדאן
};

// מגזר חרדי: אין פעילות בשבת ובחג (מערב שבת/חג 14:00 ועד חצות של מוצאי השבת/החג)
const HAREDI_REST_FROM_HOUR = 14;
function isRestDate(d) {
  return d.getDay() === 6 || HOLIDAY_CALENDAR.jewish[localIsoDate(d)] === "holiday";
}
function isHarediRestNow(now = new Date()) {
  if (isRestDate(now)) return true;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return now.getHours() >= HAREDI_REST_FROM_HOUR && isRestDate(tomorrow);
}
// זמן התקשורת האחרונה לפי כספונט: היום - רק שעה; אחרת - תאריך ושעה
function commTimeLabel(ms) {
  const d = new Date(ms);
  const time = d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return time;
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `אתמול ${time}`;
  return `${d.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit" })} ${time}`;
}

// חצות שבה הסתיימה השבת/החג האחרונים (כדי לא לספור את זמן המנוחה כ"אין תקשורת")
function lastRestEndMs(now = new Date()) {
  for (let i = 1; i <= 10; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    if (isRestDate(d)) return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  }
  return 0;
}

// תוספת באחוזים נקבעת רק ידנית (לא עולה אוטומטית בחמישי או בחגים)
function manualExtraPct() {
  const n = Math.round(Number(activeRules.extraPct));
  return Number.isFinite(n) ? Math.min(300, Math.max(-90, n)) : 0;
}

// רמז בלבד: איזה חג/מועד יוצא בתאריך הביקור (הבחירה עצמה ידנית)
function holidayHintFor(iso) {
  const j = HOLIDAY_CALENDAR.jewish[iso];
  if (HOLIDAY_CALENDAR.yomKippur.includes(iso)) return "יום כיפור";
  if (HOLIDAY_CALENDAR.national[iso]) return HOLIDAY_CALENDAR.national[iso];
  if (j === "eve_holiday") return "ערב חג";
  if (j === "holiday") return "חג";
  if (HOLIDAY_CALENDAR.arabEves.includes(iso)) return "ערב עיד";
  const daysFromEve = HOLIDAY_CALENDAR.arabEves.map((eve) => (Date.parse(iso) - Date.parse(eve)) / 864e5);
  if (daysFromEve.some((d) => d >= 1 && d <= 4)) return "עיד";
  if (daysFromEve.some((d) => d >= -7 && d <= -1)) return "שבוע לפני עיד";
  if (HOLIDAY_CALENDAR.ramadan.some(([a, b]) => iso >= a && iso <= b)) return "רמדאן";
  return "";
}

// התאריך הקרוב (כולל היום) שבו יוצא יום השבוע הזה
function visitDateFor(dayIdx) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  for (let i = 0; i < 7; i++) {
    if (d.getDay() === dayIdx) return d;
    d.setDate(d.getDate() + 1);
  }
  return d;
}

// המועד בתאריך מסוים, לבחירה של המגזר המשולב (יהודי + ערבי)
function mixedModeFor(iso) {
  if (HOLIDAY_CALENDAR.yomKippur.includes(iso)) return "yom_kippur";
  const j = HOLIDAY_CALENDAR.jewish[iso];
  if (j === "eve_holiday" || j === "holiday") return j;
  if (HOLIDAY_CALENDAR.arabEves.includes(iso)) return "eve_eid";
  const fromEve = HOLIDAY_CALENDAR.arabEves.map((eve) => (Date.parse(iso) - Date.parse(eve)) / 864e5);
  if (fromEve.some((d) => d >= 1 && d <= 4)) return "eid";
  if (fromEve.some((d) => d >= -7 && d <= -1)) return "pre_eid";
  if (HOLIDAY_CALENDAR.ramadan.some(([a, b]) => iso >= a && iso <= b)) return "ramadan";
  return "regular";
}

function autoRulesFor(dayIdx) {
  const date = visitDateFor(dayIdx);
  const iso = date.toLocaleDateString("en-CA");
  const dom = date.getDate();
  // חגים ותוספת באחוזים - לא אוטומטיים; רק התקופה בחודש נבחרת לפי התאריך
  return {
    refillDay: String(dayIdx),
    monthPeriod: monthPeriodOfIso(iso),
    jewishMode: "regular",
    arabMode: "regular",
    mixedMode: mixedModeFor(iso),
    extraPct: "0"
  };
}

// יום הביקור הבא: היום אם הוא יום קו, אחרת יום הקו הבא
function nextVisitDay() {
  const today = new Date().getDay();
  for (let i = 0; i < 7; i++) if (routeDays.includes((today + i) % 7)) return (today + i) % 7;
  return today;
}

// מצב ידני: היעד שהמפיץ קבע (ותוספת באחוזים שבחר) - בלי תוספות משכורות/קצבאות, חגים ומגזרים. נשמר עד שמשנים
let manualOnly = false;

function setManualOnly(on, save) {
  manualOnly = !!on;
  try { localStorage.setItem(`atm_manual_${dataUid}`, manualOnly ? "1" : "0"); } catch (e) { /* ignore */ }
  if (save && userRole === "owner" && dataUid && subscriptionValid) {
    db.collection("distributors").doc(dataUid).collection("settings").doc("route")
      .set({ calcModes: { manualOnly } }, { merge: true })
      .catch((err) => console.warn("save manual mode failed:", err && err.code));
  }
  applyAutoRules();
  if (!manualOnly) { autoFillTried.clear(); fillMissingTargets(); }
}

let rulesOverride = null; // { date, refillDay, monthPeriod, jewishMode, arabMode }
let routeDays = [0, 2, 4];

function applyAutoRules() {
  const day = nextVisitDay();
  const auto = autoRulesFor(day);
  const iso = visitDateFor(day).toLocaleDateString("en-CA");
  const ov = rulesOverride && rulesOverride.date >= new Date().toLocaleDateString("en-CA") ? rulesOverride : null;
  if (ov) {
    activeRules = {
      refillDay: String(ov.refillDay ?? auto.refillDay),
      monthPeriod: ov.monthPeriod || auto.monthPeriod,
      jewishMode: ov.jewishMode || auto.jewishMode,
      arabMode: ov.arabMode || auto.arabMode,
      mixedMode: ov.mixedMode || auto.mixedMode,
      extraPct: String(ov.extraPct ?? auto.extraPct)
    };
  } else {
    activeRules = auto;
  }
  const note = document.getElementById("rulesAutoNote");
  if (note) {
    const visit = visitDateFor(Number(activeRules.refillDay));
    const shownIso = visit.toLocaleDateString("he-IL");
    const hint = holidayHintFor(visit.toLocaleDateString("en-CA"));
    note.textContent = (ov
      ? `נבחר ידנית לביקור ב-${shownIso}. בתאריך הבא החישוב יחזור לברירת המחדל.`
      : `ביקור ב-${shownIso}: יום ותקופה בחודש נבחרו לפי התאריך. חגים ותוספת באחוזים - בחירה ידנית.`)
      + (hint && !manualOnly ? ` 💡 בתאריך הזה: ${hint} - אפשר לבחור ידנית למטה.` : "");
  }
  syncRuleChipButtons();
  updateStatsAndList(currentTerminals);
}

function renderRefillDayChips() {
  const wrap = document.getElementById("refillDayChips");
  if (!wrap) return;
  const days = [...new Set(routeDays)].sort((a, b) => a - b);
  wrap.innerHTML = days.map((d) =>
    `<button type="button" class="chip-btn" data-rule-group="refillDay" data-rule-val="${d}">${DAYS[d]}</button>`
  ).join("") || `<span class="status-note">לא הוגדרו ימי קו לחלוקה (תפריט ← ימי קו לחלוקה)</span>`;
}

async function saveRulesOverride() {
  const iso = visitDateFor(Number(activeRules.refillDay)).toLocaleDateString("en-CA");
  rulesOverride = { date: iso, ...activeRules };
  try { localStorage.setItem(`atm_rules_${dataUid}`, JSON.stringify(rulesOverride)); } catch (e) { /* ignore */ }
  applyAutoRules();
  // המפיץ שומר גם בשרת, כדי שהבחירה תופיע בכל המכשירים ואצל העובדים
  if (userRole === "owner" && dataUid && subscriptionValid) {
    db.collection("distributors").doc(dataUid).collection("settings").doc("route")
      .set({ calcModes: rulesOverride }, { merge: true })
      .catch((err) => console.warn("save calc modes failed:", err && err.code));
  }
}

// ---------- ממשק: חלוניות, הודעות, זמן סנכרון ----------
let lastSyncedAtMs = 0;
let lastSyncHasError = false;

function relativeTimeHe(ms) {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (min < 1) return "עכשיו";
  if (min < 60) return `לפני ${min} דק'`;
  const h = Math.floor(min / 60);
  if (h < 24) return h === 1 ? "לפני שעה" : `לפני ${h} שעות`;
  return `ב-${new Date(ms).toLocaleDateString("he-IL")}`;
}

function updateSyncPill() {
  const pill = document.getElementById("lastSyncPill");
  if (!pill || userRole === "driver") return;
  pill.classList.toggle("sync-error", lastSyncHasError);
  pill.classList.toggle("sync-stale", !lastSyncHasError && lastSyncedAtMs > 0 && Date.now() - lastSyncedAtMs > 90 * 60000);
  if (lastSyncHasError) pill.textContent = "⚠️ שגיאת סנכרון - ראה תפריט ← חיבור לכספונט";
  else if (lastSyncedAtMs) pill.textContent = `עודכן ${relativeTimeHe(lastSyncedAtMs)}`;
  else pill.textContent = "ממתין לסנכרון ראשון...";
}
setInterval(updateSyncPill, 60000);

// כשכרטיס הסיכום יוצא מהמסך בגלילה - הסרגל העליון מציג תקציר שלו
(function watchSummaryCard() {
  const card = document.querySelector(".summary-card");
  const bar = document.querySelector(".appbar");
  if (!card || !bar || !("IntersectionObserver" in window)) return;
  new IntersectionObserver(([entry]) => {
    bar.classList.toggle("scrolled", !entry.isIntersecting && entry.boundingClientRect.top < 0);
  }, { rootMargin: "-60px 0px 0px 0px", threshold: 0 }).observe(card);
})();

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 4500);
}

let sheetReturnFocus = null;
function closeSheets() {
  const wasOpen = document.querySelector(".sheet:not(.hidden)");
  // סגירת המדריך הראשוני = לא להציג אותו שוב (חוץ משלב פתיחת החשבון, שבלעדיו אי אפשר לעבוד)
  if (wasOpen && wasOpen.id === "onboardPanel" && onbState.step) {
    if (onbState.step !== "terms") onbMarkDone();
    onbState.step = null;
  }
  document.querySelectorAll(".sheet").forEach((s) => s.classList.add("hidden"));
  if (wasOpen && sheetReturnFocus && document.contains(sheetReturnFocus)) sheetReturnFocus.focus();
  document.getElementById("sheetBackdrop").classList.add("hidden");
  document.body.classList.remove("sheet-open");
}

function openSheet(id) {
  document.querySelectorAll(".sheet").forEach((s) => s.classList.add("hidden"));
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("hidden");
  el.scrollTop = 0;
  document.getElementById("sheetBackdrop").classList.remove("hidden");
  document.body.classList.add("sheet-open");
  // נגישות: מעבירים את המיקוד לחלון שנפתח, ו-Esc סוגר
  if (!el.contains(document.activeElement)) sheetReturnFocus = document.activeElement;
  if (!el.hasAttribute("aria-label")) {
    const head = el.querySelector(".sheet-head strong");
    if (head) el.setAttribute("aria-label", head.textContent.replace(/^[^\p{L}]+/u, "").trim());
  }
  el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.querySelector(".sheet:not(.hidden)")) closeSheets();
});

function toggleSheet(id) {
  const el = document.getElementById(id);
  if (el && el.classList.contains("hidden")) openSheet(id); else closeSheets();
}

document.addEventListener("click", (e) => {
  const opener = e.target.closest("[data-open-sheet]");
  if (opener) { openSheet(opener.getAttribute("data-open-sheet")); return; }
  if (e.target.closest("[data-close-sheet]") || e.target.id === "sheetBackdrop") { closeSheets(); return; }
  const proxy = e.target.closest("[data-proxy]");
  if (proxy) { document.getElementById(proxy.getAttribute("data-proxy"))?.click(); return; }
  if (e.target.closest("[data-scroll-top]")) { closeSheets(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheets(); });

// האם היתרה צפויה להיגמר לפני הביקור הבא. avgByDay (ממוצע לכל יום בשבוע) מחושב כל לילה במנוע הסנכרון.
// מחזיר { iso, visitIso } או null. זו הערכה לפי הממוצע, בלי מקדם ביטחון
function runOutBeforeVisit(t, now = new Date()) {
  const avg = t && t.avgByDay;
  if (!Array.isArray(avg) || avg.length !== 7 || !avg.every((v) => Number.isFinite(Number(v)))) return null;
  // הוטען ועוד לא הגיעה מכספונט יתרה מעודכנת - אין על מה לחשב
  const refilledAt = Number(t.lastRefilledAt) || 0;
  if (refilledAt && (Number(t.syncedAt) || 0) < refilledAt + 60 * 60 * 1000) return null;
  const visitDays = terminalDays(t);
  if (!visitDays.length) return null;
  const hour = now.getHours() + now.getMinutes() / 60;
  if (visitDays.includes(now.getDay()) && !t.refilled && hour < 20) return null; // הביקור עוד היום
  const dateAt = (k) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + k, 12);
  let gap = 1;
  while (gap < 7 && !visitDays.includes(dateAt(gap).getDay())) gap += 1;
  let left = Number(t.balance) || 0;
  for (let k = 0; k <= gap; k++) {
    const d = dateAt(k);
    const iso = localIsoDate(d);
    const period = monthPeriodOfIso(iso);
    const own = t.periodPct && typeof t.periodPct === "object" ? Number(t.periodPct[period]) : NaN;
    const pct = period === "regular" ? 0 : Number.isFinite(own) ? own : Number(ADJUSTMENTS.monthPeriod[period]) || 0;
    // היום: רק מה שנשאר מהיום (06:00-22:00). יום הביקור: רק הבוקר, עד שמגיעים
    const part = k === 0 ? Math.min(1, Math.max(0, (22 - hour) / 16)) : k === gap ? 0.25 : 1;
    left -= Number(avg[d.getDay()]) * (1 + pct / 100) * part;
    if (left < 0) return { iso, visitIso: localIsoDate(dateAt(gap)) };
  }
  return null;
}
function runOutDayLabel(iso, now = new Date()) {
  return iso === localIsoDate(now) ? "היום" : `ביום ${DAYS[new Date(iso + "T12:00:00").getDay()]}`;
}

function renderTerminalCard(t, index) {
  const id = String(t.id ?? "");
  const safeIdAttr = escapeHtml(id);
  const safeIdText = escapeHtml(id);
  const safeName = escapeHtml(t.name ?? `מסוף ${id}`);
  const thresholdNum = getTerminalThreshold(t);
  const threshold = formatAmountILS(thresholdNum);
  const targetK = getEffectiveTargetK(t);
  const hasTarget = targetK !== null;
  const rawBalance = Number(t.balance ?? 0);
  const balanceFormatted = formatAmountILS(rawBalance);
  const txMidnight = getTerminalTxMidnight(t);
  const onRoute = isOnRouteToday(t); // מסוף שלא מתוכנן ביום הקו הזה - לא נספר ולא מוצג לו סכום
  const loadAmount = hasTarget && onRoute ? calcLoadAmountILS(rawBalance, targetK) : 0;
  const isAlert = rawBalance <= thresholdNum;
  const isDone = Boolean(t.refilled);
  const runOut = runOutBeforeVisit(t);
  const sector = getTerminalSector(t);
  const sectorLabel = { arab: "מגזר ערבי", jewish: "מגזר יהודי", haredi: "מגזר חרדי", mixed: "יהודי + ערבי" }[sector] || "ללא מגזר";
  const sectorClass = "sector-" + sector;

  const paperNeeded = Boolean(t.paperRollNeeded);
  const batteryNeeded = Boolean(t.batteryNeeded);
  const doneAt = Number(t.lastRefilledAt) || 0;
  // תקינות מסוף: תקשורת אחרונה מעל 5 שעות (רק 06:00-24:00), אין עסקאות עד 12:00 (כמו בהתראות הוואטסאפ)
  // במגזר חרדי: בשבת ובחג אין התראות תקינות, ואחריהם סופרים מסוף השבת/החג
  const lastComm = Number(t.lastCommAt) || 0;
  const harediRest = sector === "haredi" && isHarediRestNow();
  // כמו בשרת: בין 00:00 ל-06:00 לא מסמנים "אין תקשורת"; ביום סופרים 5 שעות, אבל לא לפני 06:00 של היום
  const nowD = new Date();
  const dayStart = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), 6, 0, 0).getTime();
  const commFrom = Math.max(sector === "haredi" ? Math.max(lastComm, lastRestEndMs()) : lastComm, dayStart);
  const noComm = !harediRest && nowD.getHours() >= 6 && lastComm > 0 && Date.now() - commFrom > 5 * 3600 * 1000;
  const noActivity = !harediRest && new Date().getHours() >= 12 && txMidnight === 0;
  const hhmm = (ms) => new Date(ms).toLocaleString("he-IL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const noteText = String(t.notes ?? "").trim();
  const safeNoteText = escapeHtml(noteText);
  const targetDisplayText = hasTarget ? `${targetK}K` : "—";

  let fillDisplayHtml;
  if (!hasTarget) {
    fillDisplayHtml = `<span class="fill-display empty-target">יעד לא הוגדר</span>`;
  } else if (loadAmount > 0) {
    fillDisplayHtml = `<span class="fill-display">למלא ${formatAmountK(loadAmount)}</span>`;
  } else {
    fillDisplayHtml = `<span class="fill-display ok-badge">תקין (0)</span>`;
  }

  const isHidden = false; // הסתרת מסופים בוטלה - כל המסופים מוצגים
  const cardClasses = [
    "terminal-card",
    isAlert && !isHidden ? "" : "ok",
    isDone || isHidden ? "done" : ""
  ].filter(Boolean).join(" ");

  const fillClass = !onRoute ? "fill-none" : !hasTarget ? "fill-none" : loadAmount > 0 ? "fill-need" : "fill-ok";
  const fillText = !onRoute ? "לא בקו היום" : !hasTarget ? "יעד לא הוגדר" : loadAmount > 0 ? `למלא ${formatAmountK(loadAmount)}` : "תקין ✓";
  const moreOpen = openMoreIds.has(id);
  // תקלה: יתרה מתחת לסף ההתראה = אדום מהבהב; אין תקשורת = צהוב מהבהב (שניהם - צהוב עם מסגרת אדומה).
  // ההבהוב נעצר כשנפתחת קריאה לטכנאי (הצבע נשאר)
  const isFault = noComm || isAlert;
  const techAt = Number(t.techCallAt) || 0;
  const techOpen = techAt > 0;
  const cls = [cardClasses, isAlert && !isHidden ? "alert" : "", isAlert ? "fault" : "", noComm ? "fault-comm" : "",
    isFault && !techOpen ? "fault-blink" : "",
    !onRoute && !isFault ? "off-route" : "",
    moreOpen ? "show-more" : ""].filter(Boolean).join(" ");
  const faultWhy = [noComm ? '<span class="why-comm">📡 אין תקשורת</span>' : "", isAlert ? '<span class="why-low">💸 יתרה מתחת לסף</span>' : ""].filter(Boolean).join(" · ");

  return `
    <article class="${cls}" data-terminal-id="${safeIdAttr}">
      ${isDone ? `<div class="tc-done">✅ הוטען${doneAt ? ` <span>· ${new Date(doneAt).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}</span>` : ""}</div>` : ""}
      <div class="tc-top">
        <span class="row-index">${index + 1}</span>
        <div class="tc-name">
          <div class="title-row">
            <button type="button" class="nav-btn${hasLocation(t) ? "" : " no-loc"}" data-act="navTerminal" data-id="${safeIdAttr}" aria-label="${hasLocation(t) ? "ניווט למסוף" : "הוספת מיקום למסוף"}" title="${hasLocation(t) ? "ניווט (Waze / Google Maps)" : "הוסף מיקום לניווט"}"><svg class="nav-ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="#33ccff" stroke="#0b2a3a" stroke-width="1.4" d="M12 3.2c4.9 0 8.6 3.4 8.6 7.7 0 3.1-1.9 5.6-4.7 6.9l-.6 2.1c-.2.6-.9.8-1.4.4l-1.5-1.3c-.1 0-.3.1-.4.1-4.9 0-8.6-3.4-8.6-7.7S7.1 3.2 12 3.2z"/><circle cx="9.3" cy="10" r="1.1" fill="#0b2a3a"/><circle cx="14.7" cy="10" r="1.1" fill="#0b2a3a"/><path d="M9 13.1c.8.9 1.8 1.3 3 1.3s2.2-.4 3-1.3" fill="none" stroke="#0b2a3a" stroke-width="1.3" stroke-linecap="round"/></svg></button>
            <div class="terminal-title">${safeName}</div>
          </div>
          <div class="tc-sub">מזהה ${safeIdText} · סף ₪${threshold}</div>
          <div class="tc-mini">${[
            `<span>🧾 ${formatAmountILS(txMidnight)} עסקאות</span>`,
            noComm ? '<span class="m-bad">📡 אין תקשורת</span>' : "",
            isAlert ? '<span class="m-bad">💸 מתחת לסף</span>' : "",
            runOut ? '<span class="m-warn">⏳ לא יספיק</span>' : "",
            techOpen ? '<span class="m-warn">🔧 טכנאי</span>' : "",
            paperNeeded ? '<span class="m-warn">🧻 נייר</span>' : "",
            batteryNeeded ? '<span class="m-warn">🔋 סוללה</span>' : "",
            noteText ? "<span>📝 הערה</span>" : ""
          ].join("")}</div>
        </div>
        <div class="tc-balance${isAlert && !isHidden ? " low" : ""}">
          <div class="tc-balance-val">₪${balanceFormatted}</div>
          <div class="tc-balance-lbl">במחסנית</div>
        </div>
      </div>
      <div class="tc-chips">
        <span class="chip sector-badge ${sectorClass}">${sectorLabel}</span>
        ${paperNeeded ? `<button type="button" class="chip chip-warn" title="לחץ לביטול" data-act="togglePaperRoll" data-id="${safeIdAttr}">🧻 נייר להחלפה</button>` : ""}
        ${batteryNeeded ? `<button type="button" class="chip chip-warn" title="לחץ לביטול" data-act="toggleBattery" data-id="${safeIdAttr}">🔋 סוללה להחלפה</button>` : ""}
        ${isHidden ? `<span class="chip chip-muted">מוסתר</span>` : ""}
        ${noComm && !isHidden ? `<span class="chip chip-offline" title="תקשורת אחרונה: ${hhmm(lastComm)}">📡 אין תקשורת מ-${hhmm(lastComm)}</span>` : ""}
        ${runOut ? `<span class="chip chip-warn" title="הערכה לפי הממוצע של המסוף">⏳ צפוי להיגמר ${runOutDayLabel(runOut.iso)}, ${runOut.iso === runOut.visitIso ? "לפני שתגיע" : `לפני הביקור ${runOutDayLabel(runOut.visitIso)}`}</span>` : ""}
        ${noActivity && !isHidden ? `<span class="chip chip-warn">💤 אין פעילות היום</span>` : ""}
        ${techOpen ? `<button type="button" class="chip chip-tech" title="לחץ לסגירת הקריאה" data-act="toggleTechCall" data-id="${safeIdAttr}">🔧 קריאה לטכנאי פתוחה מ-${hhmm(techAt)}${t.techCallBy ? " · " + escapeHtml(t.techCallBy) : ""}</button>` : ""}
        ${!onRoute ? `<span class="chip chip-route-off">📅 לא בקו היום · ביקור הבא: ${DAYS[nextVisitDayFor(t)]}</span>` : hasOwnVisitDays(t) ? `<span class="chip chip-muted">📅 ביקור: ${terminalDays(t).map((d) => DAYS[d]).join(", ")}</span>` : ""}
        <span class="chip chip-tx">🧾 ${formatAmountILS(txMidnight)} עסקאות מחצות</span>
        ${lastComm > 0 && !noComm && !isHidden ? `<span class="chip chip-comm" title="תקשורת אחרונה לפי כספונט">📡 תקשורת ${commTimeLabel(lastComm)}</span>` : ""}
      </div>
      ${isFault && !techOpen ? `<div class="tc-fault"><span>⚠️ ${faultWhy}</span></div>` : ""}
      ${noteText ? `<div class="tc-note-row"><button type="button" class="tc-note" title="ערוך הערה" data-act="editTerminalNote" data-id="${safeIdAttr}">📝 ${safeNoteText}</button></div>` : ""}
      <div class="tc-actions">
        <div class="tc-fill ${fillClass}">
          <span class="tc-fill-main">${fillText}</span>
          <span class="tc-fill-sub">יעד ${targetDisplayText}</span>
        </div>
        <button type="button" class="check-btn ${isDone ? "checked" : ""}" data-act="toggleCompleted" data-id="${safeIdAttr}">${isDone ? "✓ הוטען" : "סמן הטענה"}</button>
        <button type="button" class="more-btn" aria-label="פעולות נוספות" aria-expanded="${moreOpen}" data-act="toggleMore" data-id="${safeIdAttr}">⋯</button>
      </div>
      <div class="tc-more">
        ${isDone ? `<button type="button" data-act="addRefill" data-id="${safeIdAttr}">➕ הטענה נוספת היום</button>` : ""}
        <button type="button" class="owner-only" data-act="openSectorPicker" data-id="${safeIdAttr}">🏷️ מגזר: ${sectorLabel}</button>
        <button type="button" class="owner-only" data-act="openVisitDaysPicker" data-id="${safeIdAttr}">📅 ימי ביקור: ${hasOwnVisitDays(t) ? terminalDays(t).map((d) => DAYS[d]).join(", ") : "כמו הקו"}</button>
        <button type="button" data-act="togglePaperRoll" data-id="${safeIdAttr}">🧻 ${paperNeeded ? "בטל סימון נייר" : "נגמר נייר"}</button>
        <button type="button" data-act="toggleBattery" data-id="${safeIdAttr}">🔋 ${batteryNeeded ? "בטל סימון סוללה" : "החלפת סוללה"}</button>
        <button type="button"${techOpen ? "" : ' class="tech-btn"'} data-act="toggleTechCall" data-id="${safeIdAttr}">🔧 ${techOpen ? "הטכנאי טיפל - סגור קריאה" : "נפתחה קריאה לטכנאי"}</button>
        <button type="button" data-act="editTerminalNote" data-id="${safeIdAttr}">📝 ${noteText ? "ערוך הערה" : "הוסף הערה"}</button>
        <button type="button" data-act="editLocation" data-id="${safeIdAttr}">📍 ${hasLocation(t) ? "עדכן מיקום" : "הוסף מיקום"}${t.photoAt ? " · 📷" : " / תמונה"}</button>
        <button type="button" class="owner-only" data-act="openEditTargetModal" data-id="${safeIdAttr}">🎯 יעד מילוי</button>
        <button type="button" class="owner-only" data-act="editTerminalThreshold" data-id="${safeIdAttr}">🔔 סף התראה</button>
        ${sortMode === "route" ? `<button type="button" class="owner-only" data-act="moveTerminal" data-id="${safeIdAttr}" data-arg="-1">▲ הזז למעלה</button>
        <button type="button" class="owner-only" data-act="moveTerminal" data-id="${safeIdAttr}" data-arg="1">▼ הזז למטה</button>` : ""}
      </div>
    </article>`;
}

// פתיחת "⋯" נשמרת גם כשהרשימה מתרעננת מהסנכרון
const openMoreIds = new Set();
window.toggleMore = function (terminalId) {
  const id = String(terminalId);
  if (openMoreIds.has(id)) openMoreIds.delete(id); else openMoreIds.add(id);
  const card = document.querySelector(`.terminal-card[data-terminal-id="${CSS.escape(id)}"]`);
  if (card) {
    card.classList.toggle("show-more", openMoreIds.has(id));
    const btn = card.querySelector(".more-btn");
    if (btn) btn.setAttribute("aria-expanded", String(openMoreIds.has(id)));
  }
};

function updateStatsAndList(allTerminals) {
  const terminals = allTerminals;
  const listSource = allTerminals;
  const harediTotal = terminals.filter((t) => getTerminalSector(t) === "haredi").length;
  const mixedTotal = terminals.filter((t) => getTerminalSector(t) === "mixed").length;
  const jewishTotal = terminals.filter((t) => getTerminalSector(t) === "jewish").length + harediTotal;
  const arabTotal = terminals.filter((t) => getTerminalSector(t) === "arab").length;
  document.getElementById("mixedCountLabel").textContent = `יהודי + ערבי (${mixedTotal}):`;
  document.getElementById("mixedRuleRow").classList.toggle("hidden", !mixedTotal);
  document.getElementById("jewishCountLabel").textContent = harediTotal ? `מגזר יהודי + חרדי (${jewishTotal}):` : `מגזר יהודי (${jewishTotal}):`;
  document.getElementById("arabCountLabel").textContent = `מגזר ערבי (${arabTotal}):`;

  const q = searchQuery.trim().toLowerCase();
  const matches = (t) =>
    !q ||
    String(t.name || "").toLowerCase().includes(q) ||
    String(t.id || "").toLowerCase().includes(q) ||
    String(t.notes || "").toLowerCase().includes(q);
  const listed = sortTerminals(listSource.filter(matches));
  const filtered = q
    ? terminals.filter(
        (t) =>
          String(t.name || "").toLowerCase().includes(q) ||
          String(t.id || "").toLowerCase().includes(q) ||
          String(t.notes || "").toLowerCase().includes(q)
      )
    : terminals;

  const listEl = document.getElementById("terminalsList");
  if (!listed.length) {
    const emptyText = q && listSource.length
      ? "לא נמצאו מסופים שמתאימים לחיפוש."
      : userRole === "driver"
        ? "אין מסופים להצגה. לחץ \"רענן\" כדי לטעון את הנתונים."
        : "אין מסופים להצגה. אם עוד לא חיברת את כספונט - פתח את התפריט (☰) ← \"חיבור לכספונט\". אם כבר חיברת - לחץ \"רענן\".";
    listEl.innerHTML = `<div class="panel status-note">${escapeHtml(emptyText)}</div>`;
  } else {
    listEl.innerHTML = listed.map((t, idx) => renderTerminalCard(t, idx)).join("");
    setTimeout(loadWeather, 0); // אחרי שכל הקוד נטען
  }

  const totalBalance = filtered.reduce((acc, t) => acc + Number(t.balance ?? 0), 0);
  const totalTxMidnight = filtered.reduce((acc, t) => acc + getTerminalTxMidnight(t), 0);
  const loads = filtered.map((t) => (t.refilled || !isOnRouteToday(t) ? 0 : calcLoadAmountILS(t.balance, getEffectiveTargetK(t))));
  const totalToLoad = loads.reduce((acc, v) => acc + v, 0);
  const stationsToFill = loads.filter((v) => v > 0).length;
  const totalPacks5k = countPacks5k(loads);
  const alertTerminals = filtered.filter((t) => Number(t.balance ?? 0) <= getTerminalThreshold(t));

  const bannerEl = document.getElementById("alertBanner");
  if (alertTerminals.length > 0) {
    const itemsText = alertTerminals
      .map((t) => `${String(t.name ?? "")} (₪${formatAmountILS(t.balance)})`)
      .join(", ");
    bannerEl.textContent = `🚨 התראת יתרה נמוכה ב-${alertTerminals.length} מסופים: ${itemsText}`;
    bannerEl.classList.remove("hidden");
  } else {
    bannerEl.classList.add("hidden");
  }

  // מסופים שעוד לא מתחת לסף, אבל לא צפויים להחזיק עד הביקור הבא
  const runOuts = filtered.filter((t) => !alertTerminals.includes(t)).map((t) => ({ t, r: runOutBeforeVisit(t) })).filter((x) => x.r)
    .sort((a, b) => a.r.iso.localeCompare(b.r.iso));
  const runOutEl = document.getElementById("runOutBanner");
  runOutEl.textContent = runOuts.length
    ? `⏳ לא צפויים להספיק עד הביקור הבא (${runOuts.length}): ${runOuts.map((x) => `${String(x.t.name ?? x.t.id)} (${runOutDayLabel(x.r.iso)})`).join(", ")}`
    : "";
  runOutEl.classList.toggle("hidden", !runOuts.length);

  document.getElementById("statCount").textContent = String(filtered.length);
  document.getElementById("statBalance").textContent = `₪${formatAmountILS(totalBalance)}`;
  document.getElementById("statTxMidnight").textContent = formatAmountILS(totalTxMidnight);
  document.getElementById("statToLoad").textContent = `₪${formatAmountILS(totalToLoad)}`;
  document.getElementById("statStationsToFill").textContent = `${stationsToFill} תחנות למילוי`;
  document.getElementById("statPacks5k").textContent = String(totalPacks5k);
  document.getElementById("statAlerts").textContent = String(alertTerminals.length);
  document.getElementById("appbarMini").innerHTML =
    `להטעין <b>₪${formatAmountILS(totalToLoad)}</b> · ${stationsToFill} תחנות${alertTerminals.length ? ` · 🚨 ${alertTerminals.length}` : ""}`;
}

// ימי ביקור למסוף מסוים (למשל פעם בשבוע). ריק / זהה לימי הקו = כמו הקו
let visitPickerId = null;
window.openVisitDaysPicker = function (terminalId) {
  if (!guardManage()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;
  visitPickerId = String(terminalId);
  document.getElementById("visitPickerName").textContent = t.name || terminalId;
  const sel = terminalDays(t);
  document.getElementById("visitDaysBox").innerHTML = DAYS.map((day, i) =>
    `<label class="day-chip"><input type="checkbox" value="${i}" ${sel.includes(i) ? "checked" : ""} /> ${escapeHtml(day)}</label>`).join("");
  document.getElementById("visitRouteNote").textContent = `ימי הקו הרגילים: ${[...new Set(routeDays)].sort((a, b) => a - b).map((d) => DAYS[d]).join(", ")}`;
  openSheet("visitDaysPanel");
};
async function saveVisitDays(days) {
  if (!visitPickerId || !guardManage()) return;
  const route = [...new Set(routeDays)].sort((a, b) => a - b);
  const same = days.length === route.length && days.every((d, i) => d === route[i]);
  const ref = db.collection("distributors").doc(dataUid).collection("terminals").doc(visitPickerId);
  closeSheets();
  try {
    await ref.set({ visitDays: !days.length || same ? firebase.firestore.FieldValue.delete() : days }, { merge: true });
    showToast(!days.length || same
      ? "המסוף חזר לימי הקו הרגילים"
      : `נקבעו ימי ביקור: ${days.map((d) => DAYS[d]).join(", ")}. כדי לעדכן את היעד - "החל יעדים לפי יום ביקור" בדוחות`);
  } catch (err) {
    alert(errorHe(err, "השמירה נכשלה"));
  }
}
document.getElementById("visitDaysSaveBtn").addEventListener("click", () => {
  const days = [...document.querySelectorAll("#visitDaysBox input:checked")].map((el) => Number(el.value)).sort((a, b) => a - b);
  if (!days.length) { alert("יש לסמן לפחות יום אחד, או ללחוץ \"כמו ימי הקו\""); return; }
  saveVisitDays(days);
});
document.getElementById("visitDaysResetBtn").addEventListener("click", () => saveVisitDays([]));

// בחירת מגזר מתפריט ⋯ של המסוף (התגית בכרטיס - לתצוגה בלבד)
let sectorPickerId = null;
window.openSectorPicker = function (terminalId) {
  if (!guardManage()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;
  sectorPickerId = String(terminalId);
  document.getElementById("sectorPickerName").textContent = t.name || terminalId;
  const cur = getTerminalSector(t);
  document.querySelectorAll("#sectorPanel [data-sector]").forEach((b) => {
    const on = b.getAttribute("data-sector") === cur;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", String(on));
  });
  openSheet("sectorPanel");
};
document.getElementById("sectorPanel").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-sector]");
  if (!b || !sectorPickerId || !guardManage()) return;
  const sector = b.getAttribute("data-sector");
  const id = sectorPickerId;
  closeSheets();
  try {
    await db.collection("distributors").doc(dataUid).collection("terminals").doc(id).set({ sector }, { merge: true });
    showToast(`המגזר עודכן: ${b.textContent.trim()}`);
  } catch (err) {
    alert(errorHe(err, "השמירה נכשלה"));
  }
});

window.toggleTerminalSector = async function (terminalId) {
  if (!guardManage()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;
  const currentSector = getTerminalSector(t);
  // סבב: יהודי -> חרדי -> ערבי -> יהודי + ערבי -> ללא מגזר -> יהודי
  const nextSector = { jewish: "haredi", haredi: "arab", arab: "mixed", mixed: "none" }[currentSector] || "jewish";
  await db
    .collection("distributors")
    .doc(dataUid)
    .collection("terminals")
    .doc(String(terminalId))
    .set({ sector: nextSector }, { merge: true });
};

// קריאה לטכנאי: מסמנים שנפתחה (מתי ומי), וסוגרים כשהטכנאי טיפל
window.toggleTechCall = async function (terminalId) {
  if (!guardWrite()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;
  const ref = db.collection("distributors").doc(dataUid).collection("terminals").doc(String(terminalId));
  const open = Number(t.techCallAt) > 0;
  if (open && !confirm(`לסגור את הקריאה לטכנאי של ${t.name || terminalId}? (הטכנאי טיפל)`)) return;
  try {
    await ref.set(open
      ? { techCallAt: null, techCallBy: null }
      : { techCallAt: Date.now(), techCallBy: String(workerName || "").slice(0, 60) }, { merge: true });
    showToast(open ? "הקריאה לטכנאי נסגרה" : "🔧 נפתחה קריאה לטכנאי");
  } catch (err) {
    alert(errorHe(err, "השמירה נכשלה"));
  }
};

window.togglePaperRoll = async function (terminalId) {
  if (!guardWrite()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;
  const nextState = !Boolean(t.paperRollNeeded);
  await db
    .collection("distributors")
    .doc(dataUid)
    .collection("terminals")
    .doc(String(terminalId))
    .set({ paperRollNeeded: nextState }, { merge: true });
};

window.toggleBattery = async function (terminalId) {
  if (!guardWrite()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;
  try {
    await db.collection("distributors").doc(dataUid).collection("terminals").doc(String(terminalId))
      .set({ batteryNeeded: !Boolean(t.batteryNeeded) }, { merge: true });
  } catch (err) {
    alert(errorHe(err, "השמירה נכשלה"));
  }
};

// ✕ ליד ההערה: מוחק את כל ההערה בלחיצה אחת
// הסתרת מסופים בוטלה: מסופים שהוסתרו בעבר חוזרים לרשימה (גם בהתראות שהשרת שולח)
let unhideTried = false;
function unhideLegacyTerminals() {
  if (unhideTried || userRole !== "owner" || !subscriptionValid || !dataUid) return;
  const hidden = currentTerminals.filter((t) => t.hidden);
  if (!hidden.length) return;
  unhideTried = true;
  const batch = db.batch();
  const col = db.collection("distributors").doc(dataUid).collection("terminals");
  hidden.forEach((t) => batch.set(col.doc(String(t.id)), { hidden: false }, { merge: true }));
  batch.commit().catch((err) => console.warn("unhide terminals:", err && err.code));
}

// שינוי סדר המסלול: מחליף מקום עם המסוף הסמוך ושומר סדר רציף 1..N
window.moveTerminal = async function (terminalId, dir) {
  if (!guardManage()) return;
  const list = [...currentTerminals];
  const idx = list.findIndex((x) => String(x.id) === String(terminalId));
  if (idx < 0) return;
  const target = idx + dir;
  if (target < 0 || target >= list.length) return;
  [list[idx], list[target]] = [list[target], list[idx]];
  const batch = db.batch();
  const col = db.collection("distributors").doc(dataUid).collection("terminals");
  list.forEach((t, i) => {
    if (Number(t.order) !== i + 1) batch.set(col.doc(String(t.id)), { order: i + 1 }, { merge: true });
  });
  try {
    await batch.commit();
  } catch (err) {
    alert("שינוי הסדר נכשל: " + (err && err.message ? err.message : String(err)));
  }
};

window.editTerminalThreshold = async function (terminalId) {
  if (!guardManage()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  const currentThresh = getTerminalThreshold(t || {});
  const input = prompt(`הזן סף התראה בשקלים (₪) למסוף ${t?.name || terminalId} (${terminalId}):`, String(currentThresh));
  if (input === null) return;
  const cleaned = input.replace(/,/g, "").replace(/₪/g, "").trim();
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    alert("יש להזין סכום תקין בשקלים");
    return;
  }
  await db
    .collection("distributors")
    .doc(dataUid)
    .collection("terminals")
    .doc(String(terminalId))
    .set({ threshold: Math.round(parsed) }, { merge: true });
};

// ---------- הערה למסוף: עריכה ומחיקה בחלון אחד ----------
let noteTerminalId = null;
window.editTerminalNote = function (terminalId) {
  if (!guardWrite()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;
  noteTerminalId = String(terminalId);
  const note = String(t.notes ?? "");
  document.getElementById("noteTerminalName").textContent = `${t.name || terminalId} (מזהה ${terminalId})`;
  document.getElementById("noteInput").value = note;
  document.getElementById("noteDeleteBtn").classList.toggle("hidden", !note.trim());
  openSheet("notePanel");
  document.getElementById("noteInput").focus();
};
function saveNote(notes, doneText) {
  if (!noteTerminalId || !guardWrite()) return;
  // בלי קליטה הכתיבה ממתינה לחיבור, אבל המסך מתעדכן מיד - לכן לא מחכים לה
  db.collection("distributors").doc(dataUid).collection("terminals").doc(noteTerminalId)
    .set({ notes }, { merge: true })
    .catch((err) => alert("ההערה לא נשמרה: " + errorHe(err, err && err.message)));
  closeSheets();
  showToast(doneText);
}
document.getElementById("noteSaveBtn").addEventListener("click", () => {
  const notes = document.getElementById("noteInput").value.trim().replace(/\s*\n\s*/g, " · "); // שורה אחת, גם בדוח לוואטסאפ
  saveNote(notes, notes ? "ההערה נשמרה ✓" : "ההערה נמחקה");
});
document.getElementById("noteDeleteBtn").addEventListener("click", () => {
  if (confirm("למחוק את כל ההערה?")) saveNote("", "ההערה נמחקה");
});

window.openEditTargetModal = async function (terminalId) {
  if (!guardManage()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  const ref = db.collection("distributors").doc(dataUid).collection("terminals").doc(String(terminalId));
  const perDay = dayTargetK(t, activeRules.refillDay);
  const initialVal = perDay !== null ? String(perDay) : hasConfiguredTargetK(t) ? String(Number(t.baseTargetK)) : "";
  const input = prompt(
    `יעד מילוי באלפים (K) למסוף ${t && t.name ? t.name : terminalId}.\n`
    + `יעד שתזין כאן הוא ידני: יחול על כל ימי הקו, והעדכון האוטומטי לא ישנה אותו.\n`
    + `השאר ריק כדי לחזור ליעד המחושב לפי הנתונים.`,
    initialVal
  );
  if (input === null) return;
  const trimmed = input.trim();
  try {
    if (trimmed === "") {
      // חזרה לחישוב: מבטלים את הנעילה; היעד לפי יום יחושב מחדש בעדכון הבא או בלחיצה על "החל"
      await ref.set({ baseTargetK: null, manualTarget: false, targetByDay: firebase.firestore.FieldValue.delete() }, { merge: true });
      autoFillTried.delete(String(terminalId));
      showToast(manualOnly ? "היעד נמחק. במצב ✋ ידני לא יחושב יעד למסוף הזה." : "היעד נמחק. מחשב יעד אוטומטי לפי הנתונים...");
      return;
    }
    const parsedK = Number(trimmed);
    if (!Number.isFinite(parsedK) || parsedK < 0 || parsedK > 1000) {
      alert("יש להזין מספר תקין באלפים");
      return;
    }
    const map = {};
    terminalDays(t).forEach((d) => { map[String(d)] = parsedK; });
    await ref.set({ baseTargetK: parsedK, targetByDay: map, manualTarget: true }, { merge: true });
    showToast(`🔒 נקבע יעד ידני ${parsedK}K. העדכון האוטומטי לא ישנה אותו.`);
  } catch (err) {
    alert(errorHe(err, "השמירה נכשלה"));
  }
};

// עוד כסף למסוף שכבר סומן היום: רישום נפרד בהיסטוריה, בלי לגעת בראשון
window.addRefill = (terminalId) => window.toggleCompleted(terminalId, true);

// ההטענה הקודמת של היום באותו מסוף (כשמבטלים את האחרונה מבין כמה)
async function earlierRefillToday(terminalId, exceptId) {
  const snap = await db.collection("distributors").doc(dataUid).collection("refills")
    .where("at", ">=", new Date().setHours(0, 0, 0, 0)).orderBy("at").get();
  return snap.docs.filter((d) => d.id !== exceptId && String(d.data().terminalId) === String(terminalId)).pop() || null;
}

window.toggleCompleted = async function (terminalId, again = false) {
  if (!guardWrite()) return;
  const t = currentTerminals.find((x) => String(x.id) === String(terminalId));
  if (!t) return;

  const nextDone = again === true || !Boolean(t.refilled);
  const distRef = db.collection("distributors").doc(dataUid);
  const termRef = distRef.collection("terminals").doc(String(terminalId));
  const batch = db.batch();

  if (nextDone) {
    // רישום הטענה בהיסטוריה - עם הסכום שהוטען בפועל (ברירת מחדל: הסכום המחושב)
    const suggested = again === true ? 0 : calcLoadAmountILS(t.balance, getEffectiveTargetK(t));
    // מקלידים באלפים: 15 = 15,000 ₪ (אפשר גם 7.5). מספר מ-1,000 ומעלה נשמר כשקלים, כמו פעם
    const input = prompt(`${again === true ? "כמה הוספת עכשיו, בלי ההטענה הקודמת," : "כמה הוטען"} במסוף ${t.name || terminalId}? (באלפים: 15 = 15,000 ₪)`, suggested ? String(suggested / 1000) : "");
    if (input === null) return;
    const typed = Number(String(input).replace(/[,₪kK\s]/g, ""));
    const amount = typed > 0 && typed < 1000 ? typed * 1000 : typed;
    if (!Number.isFinite(amount) || amount < 0 || amount > 1000000 || (again === true && !amount)) {
      alert("יש להזין סכום תקין באלפים, למשל 15 עבור 15,000 ₪");
      return;
    }
    const refillRef = distRef.collection("refills").doc();
    const now = Date.now();
    batch.set(refillRef, {
      terminalId: String(terminalId),
      terminalName: String(t.name || terminalId).slice(0, 80),
      amount: Math.round(amount),
      balanceBefore: Math.round(Number(t.balance) || 0),
      at: now,
      byUid: currentUser.uid,
      byEmail: currentUser.email || "",
      byName: String(workerName || "").slice(0, 60)
    });
    batch.set(termRef, { refilled: true, lastRefilledAt: now, lastRefillId: refillRef.id }, { merge: true });
  } else {
    let prev = null;
    if (t.lastRefillId) {
      try { prev = await earlierRefillToday(terminalId, String(t.lastRefillId)); }
      catch (err) { alert("הביטול לא בוצע: " + errorHe(err, err && err.message)); return; }
    }
    if (!confirm(prev
      ? `לבטל רק את ההטענה האחרונה של ${t.name || terminalId}? ההטענה הקודמת מהיום (${formatAmountILS(prev.data().amount)} ₪) תישאר רשומה.`
      : `לבטל את סימון ההטענה של ${t.name || terminalId}? גם הרישום בהיסטוריה יימחק.`)) return;
    if (t.lastRefillId) batch.delete(distRef.collection("refills").doc(String(t.lastRefillId)));
    batch.set(termRef, prev
      ? { refilled: true, lastRefilledAt: prev.data().at, lastRefillId: prev.id }
      : { refilled: false, lastRefilledAt: null, lastRefillId: null }, { merge: true });
  }

  // בלי קליטה ה-commit ממתין לחיבור, אבל המסך מתעדכן מיד מהנתונים המקומיים
  batch.commit().catch((err) => {
    console.error("toggleCompleted failed:", err);
    alert("שגיאה בעדכון הטענה: " + errorHe(err, err && err.message));
  });
};

// לחיצה על התאמת חישוב: נשמרת לתאריך הביקור (ומתאפסת לבד בתאריך הבא)
document.querySelector(".rules-bar").addEventListener("click", (e) => {
  const btn = e.target.closest(".chip-btn, [data-calc-mode]");
  if (!btn) return;
  if (btn.hasAttribute("data-calc-mode")) {
    if (userRole === "driver") return;
    setManualOnly(btn.getAttribute("data-calc-mode") === "manual", true);
    return;
  }
  const grp = btn.getAttribute("data-rule-group");
  const val = btn.getAttribute("data-rule-val");
  if (grp === "refillDay") {
    // יום ביקור אחר = תאריך אחר: מחשבים מחדש תקופה וחגים לתאריך הזה
    activeRules = autoRulesFor(Number(val));
  } else {
    activeRules[grp] = val;
  }
  syncRuleChipButtons();
  updateStatsAndList(currentTerminals);
  saveRulesOverride();
});

// אחוז ידני חופשי (שדה "אחר")
document.getElementById("extraPctInput").addEventListener("change", (e) => {
  const raw = String(e.target.value || "").trim();
  const n = raw === "" ? 0 : Math.round(Number(raw));
  if (!Number.isFinite(n)) return;
  activeRules.extraPct = String(Math.min(300, Math.max(-90, n)));
  syncRuleChipButtons();
  updateStatsAndList(currentTerminals);
  saveRulesOverride();
});

async function triggerCasSync(uid) {
  if (!uid || !subscriptionValid) return;
  const casDocRef = db.collection("distributors").doc(uid).collection("settings").doc("cas_sync");
  const snap = await casDocRef.get();
  const statusEl = document.getElementById("casSyncStatus");

  if (!snap.exists || !(snap.data() || {}).username) {
    statusEl.textContent = "טרם הוגדרו פרטי כספונט. פתח את 'כספונט' להזנת פרטים.";
    return;
  }

  await casDocRef.set({
    syncRequested: false,
    syncRequestedAt: Date.now(),
  }, { merge: true });

  statusEl.textContent = "הבקשה נרשמה. מסנכרן מול כספונט...";
  requestLiveSync(true);
}

function bindUserListeners(uid) {
  if (unsubscribeTerminals) unsubscribeTerminals();
  if (unsubscribeCas) unsubscribeCas();
  if (unsubscribeProfile) unsubscribeProfile();

  const userRef = db.collection("distributors").doc(uid);

  unsubscribeProfile = userRef.onSnapshot((snap) => {
    const data = snap.exists ? (snap.data() || {}) : {};
    updateTrialPill(data);
    updateReferralStats(data);
  }, (err) => console.warn("profile listener:", err && err.code));

  // ימי קו + בחירת התאמות חישוב שנשמרה (גם לעובדים - לקריאה בלבד)
  userRef.collection("settings").doc("route").get().then((snap) => {
    const data = snap.exists ? (snap.data() || {}) : {};
    const days = Array.isArray(data.days) && data.days.length ? data.days : [0, 2, 4];
    routeDays = days.map(Number).filter((d) => d >= 0 && d <= 6);
    applyPeriodPct(data.periodPct && typeof data.periodPct === "object" ? data.periodPct : null, "learned");
    onbState.routeExists = snap.exists;
    maybeStartOnboarding();
    planAuto = data.planAuto && typeof data.planAuto === "object" ? data.planAuto : null;
    routeLoaded = true;
    planAutoTried = false;
    setTimeout(maybeAutoApplyPlan, 0);
    setTimeout(fillMissingTargets, 0);
    renderDaysSelector(routeDays);
    let local = null;
    try { local = JSON.parse(localStorage.getItem(`atm_rules_${uid}`) || "null"); } catch (e) { /* ignore */ }
    const remote = data.calcModes && data.calcModes.date ? data.calcModes : null;
    let localManual = null;
    try { localManual = localStorage.getItem(`atm_manual_${uid}`); } catch (e) { /* ignore */ }
    manualOnly = data.calcModes && typeof data.calcModes.manualOnly === "boolean" ? data.calcModes.manualOnly : localManual === "1";
    rulesOverride = [remote, local].filter(Boolean).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
    renderRefillDayChips();
    applyAutoRules();
  }).catch((err) => console.warn("route load:", err && err.code));

  const isDriver = userRole === "driver";
  if (isDriver) {
    document.getElementById("lastSyncPill").textContent = "עובד";
  } else {

  userRef.collection("settings").doc("alerts").get().then((snap) => {
    const data = snap.exists ? (snap.data() || {}) : {};
    document.getElementById("alertPhoneInput").value = data.phone || "";
    document.getElementById("alertEnabledInput").checked = data.enabled !== false;
  }).catch(() => {});

  unsubscribeCas = userRef.collection("settings").doc("cas_sync").onSnapshot((snap) => {
    onbState.casExists = snap.exists;
    maybeStartOnboarding();
    const statusEl = document.getElementById("casSyncStatus");
    const pillEl = document.getElementById("lastSyncPill");
    if (!snap.exists) {
      statusEl.textContent = "טרם הוגדרו פרטי כספונט.";
      pillEl.textContent = "לא סונכרן";
      return;
    }
    const data = snap.data() || {};
    if (data.username && !document.getElementById("casUserInput").value) {
      document.getElementById("casUserInput").value = data.username;
    }
    document.getElementById("casPassState").textContent = data.passwordEnc
      ? "🔒 סיסמה שמורה (מוצפנת). להחלפה - הזן סיסמה חדשה ושמור."
      : "🔒 הסיסמה מוצפנת בדפדפן לפני השמירה, ורק שרת הסנכרון יכול לפענח אותה.";
    lastSyncedAtMs = Number(data.lastSyncedAt) || 0;
    lastSyncHasError = Boolean(data.lastSyncError);
    if (data.lastSyncError) {
      statusEl.textContent = `שגיאת סנכרון: ${String(data.lastSyncError)}`;
    } else if (data.lastSyncedAt) {
      const dt = new Date(Number(data.lastSyncedAt)).toLocaleString("he-IL");
      statusEl.textContent = `סונכרן לאחרונה מכספונט: ${dt} (${data.lastSyncCount ?? 0} מסופים)`;
    }
    updateSyncPill();
  });

  } // סוף הגדרות מפיץ

  unsubscribeTerminals = userRef.collection("terminals").onSnapshot((snap) => {
    currentTerminals = snap.docs
      .filter((d) => SAFE_TERMINAL_ID.test(d.id))
      .map((d) => ({ ...d.data(), id: d.id }))
      .sort((a, b) => Number(a.order ?? 9999) - Number(b.order ?? 9999));
    updateStatsAndList(currentTerminals);
    unhideLegacyTerminals();
    maybeAutoApplyPlan();
    setTimeout(fillMissingTargets, 0);
  }, (err) => {
    if (err && err.code === "permission-denied" && userRole === "driver") {
      document.getElementById("terminalsList").innerHTML =
        '<div class="status-note" style="padding:16px;text-align:center;">🔒 המנוי של המפיץ הסתיים.<br>הגישה תחזור אוטומטית אחרי שהמפיץ יחדש את המנוי (רענן את הדף).</div>';
    }
  });
}

function renderPriceTier() {
  const tier = tierFor(currentTerminals.length);
  const m = `₪${tier.monthly} / חודש`;
  const y = `₪${tier.yearly.toLocaleString("he-IL")} / שנה`;
  document.getElementById("priceMonthly").textContent = m;
  document.getElementById("priceYearly").textContent = y;
  document.querySelector('.plan-option[data-plan="monthly"]').setAttribute("data-price", m);
  document.querySelector('.plan-option[data-plan="yearly"]').setAttribute("data-price", y);
  const sel = document.querySelector(".plan-option.selected") || document.querySelector(".plan-option");
  selectedPlan = { id: sel.getAttribute("data-plan"), label: `${sel.children[0].textContent} - ${tier.name} (${sel.getAttribute("data-price")})` };
  const range = tier.max === Infinity ? "" : `, עד ${tier.max}`;
  document.getElementById("tierNote").textContent =
    `יש לך ${currentTerminals.length} מסופים - המסלול שלך: ${tier.name}${range ? ` (${range.slice(2)} מסופים)` : ""}. המחירים לא כוללים מע"מ.`;
  // כל המסלולים, והמסלול של המפיץ מודגש
  let from = 1;
  document.getElementById("tierTable").innerHTML = `<tr><th>מסלול</th><th>מסופים</th><th>חודשי</th><th>שנתי</th></tr>`
    + PRICE_TIERS.map((t) => {
      const mine = t === tier;
      const span = t.max === Infinity ? `${from}+` : `${from}–${t.max}`;
      from = t.max + 1;
      return `<tr class="${mine ? "tier-mine" : ""}"${mine ? ' aria-current="true"' : ""}><td>${escapeHtml(t.name)}${mine ? '<span class="tier-badge">שלך</span>' : ""}</td><td><span dir="ltr">${span}</span></td><td>₪${t.monthly}</td><td>₪${t.yearly.toLocaleString("he-IL")}</td></tr>`;
    }).join("");
}

document.getElementById("openPayModalBtn").addEventListener("click", () => openPaymentModal(""));

document.getElementById("closePayModalBtn").addEventListener("click", closePaymentModal);
// סגירה בלחיצה מחוץ לחלון או במקש Esc
document.getElementById("paymentModal").addEventListener("click", (e) => {
  if (e.target.id === "paymentModal") closePaymentModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !document.getElementById("paymentModal").classList.contains("hidden")) closePaymentModal();
});

document.querySelectorAll(".plan-option").forEach((el) => {
  el.addEventListener("click", () => {
    document.querySelectorAll(".plan-option").forEach((o) => o.classList.remove("selected"));
    el.classList.add("selected");
    renderPriceTier();
  });
});

document.getElementById("confirmPaymentBtn").addEventListener("click", async () => {
  if (!currentUser || !dataUid || userRole !== "owner") return;
  const btn = document.getElementById("confirmPaymentBtn");
  const phone = document.getElementById("payerPhoneInput").value.replace(/[^\d+]/g, "");
  const feedback = document.getElementById("paymentFeedback");
  if (phone.replace(/\D/g, "").length < 9) {
    feedback.textContent = "יש להזין מספר טלפון תקין, כדי שנוכל ליצור איתך קשר להשלמת התשלום.";
    document.getElementById("payerPhoneInput").focus();
    return;
  }
  renderPriceTier();
  const write = db.collection("distributors").doc(dataUid).set({
    upgradeRequest: {
      planId: selectedPlan.id,
      planLabel: selectedPlan.label,
      phone,
      requestedAt: Date.now()
    }
  }, { merge: true });
  const doneText = `✓ בקשת השדרוג למסלול ${selectedPlan.label} נשלחה. ניצור איתך קשר בטלפון ${phone} להשלמת התשלום, והמנוי יופעל מיד אחריו.`;
  // בלי קליטה השמירה ממתינה לחיבור - לא משאירים את הכפתור "תקוע"
  if (navigator.onLine === false) {
    write.catch((err) => console.warn("upgrade request:", err && err.code));
    feedback.textContent = "📴 אין חיבור כרגע. הבקשה נשמרה ותישלח אוטומטית כשהחיבור יחזור.";
    return;
  }
  btn.disabled = true;
  feedback.textContent = "שולח בקשה...";
  try {
    await write;
    feedback.textContent = doneText;
  } catch (err) {
    feedback.textContent = "שליחת הבקשה נכשלה: " + errorHe(err, "נסה שוב בעוד רגע.");
  } finally {
    btn.disabled = false;
  }
});

// ---------- סידור הרשימה ----------
// מסלול = הסדר שקבעת (▲/▼); להטענה = הכי הרבה כסף קודם; יתרה נמוכה קודם; תקלות קודם, אחריהן מה שצריך הטענה

function terminalIsFault(t) {
  const balance = Number(t.balance ?? 0);
  if (balance <= getTerminalThreshold(t)) return true;
  const lastComm = Number(t.lastCommAt) || 0;
  const now = new Date();
  if (now.getHours() < 6 || !lastComm) return false;
  if (getTerminalSector(t) === "haredi" && isHarediRestNow()) return false;
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 6).getTime();
  const from = Math.max(getTerminalSector(t) === "haredi" ? Math.max(lastComm, lastRestEndMs()) : lastComm, dayStart);
  return Date.now() - from > 5 * 3600 * 1000;
}
function terminalLoadAmount(t) {
  if (t.refilled || !isOnRouteToday(t)) return 0;
  const k = getEffectiveTargetK(t);
  return k === null ? 0 : calcLoadAmountILS(t.balance, k);
}
function sortTerminals(list) {
  // מסופים שלא בקו היום - תמיד בסוף הרשימה
  const on = list.filter((t) => isOnRouteToday(t));
  const off = list.filter((t) => !isOnRouteToday(t));
  return [...sortOnRoute(on), ...off];
}
function sortOnRoute(list) {
  if (sortMode === "route") return list;
  const order = (t) => Number(t.order ?? 9999);
  const key = {
    load: (t) => [-terminalLoadAmount(t)],
    balance: (t) => [Number(t.balance ?? 0)],
    faults: (t) => [terminalIsFault(t) ? 0 : terminalLoadAmount(t) > 0 ? 1 : 2, -terminalLoadAmount(t)]
  }[sortMode];
  return [...list].sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return order(a) - order(b);
  });
}
function syncSortButtons() {
  document.getElementById("sortSelect").value = sortMode;
}
document.getElementById("sortSelect").addEventListener("change", (e) => {
  sortMode = e.target.value;
  try { localStorage.setItem("atm_sort", sortMode); } catch (err) { /* ignore */ }
  syncSortButtons();
  updateStatsAndList(currentTerminals);
});
syncSortButtons();

document.getElementById("searchInput").addEventListener("input", (e) => {
  searchQuery = e.target.value || "";
  updateStatsAndList(currentTerminals);
});

// ---------- סנכרון מול כספונט: בכל כניסה לאתר/לאפליקציה ובלחיצה על "רענן" ----------
// הבקשה נשלחת לשרת ממסר קטן (Cloudflare Worker) שמאמת את המשתמש ומפעיל את ריצת הסנכרון.
const SYNC_RELAY_URL = "https://atm-sync.erezc1981.workers.dev";
const AUTO_SYNC_MIN_GAP_MS = 5 * 60 * 1000; // בכניסה: לא מסנכרנים שוב אם עודכן ב-5 הדקות האחרונות
let lastSyncRequestMs = 0;

async function requestLiveSync(manual) {
  if (!currentUser || !dataUid) return;
  const now = Date.now();
  if (!manual && (now - lastSyncedAtMs < AUTO_SYNC_MIN_GAP_MS || now - lastSyncRequestMs < AUTO_SYNC_MIN_GAP_MS)) return;
  if (now - lastSyncRequestMs < 60 * 1000) {
    if (manual) showToast("הסנכרון כבר בדרך - הנתונים יתעדכנו תוך כדקה.");
    return;
  }
  if (!SYNC_RELAY_URL) {
    if (manual) showToast("הנתונים נטענו מחדש. סנכרון מיידי מול כספונט יופעל אחרי הקמת השרת הממסר.");
    return;
  }
  lastSyncRequestMs = now;
  try {
    const token = await currentUser.getIdToken();
    const res = await fetch(SYNC_RELAY_URL, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    if (manual || out.started) showToast(out.started ? "🔄 מסנכרן מול כספונט... הנתונים יתעדכנו תוך כדקה." : "הסנכרון כבר רץ - הנתונים יתעדכנו תוך כדקה.");
  } catch (err) {
    lastSyncRequestMs = 0;
    if (manual) showToast("הפעלת הסנכרון נכשלה. נסה שוב בעוד רגע.");
    console.warn("sync relay:", err && err.message);
  }
}

// חזרה לאפליקציה מהרקע = כניסה מחדש
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") requestLiveSync(false);
});

document.getElementById("refreshBtn").addEventListener("click", async () => {
  const btn = document.getElementById("refreshBtn");
  btn.disabled = true;
  try {
    if (currentUser && dataUid) {
      bindUserListeners(dataUid);
      await requestLiveSync(true);
    }
  } finally {
    setTimeout(() => { btn.disabled = false; }, 800);
  }
});

document.getElementById("loginBtn").addEventListener("click", async () => {
  const errEl = document.getElementById("authError");
  errEl.textContent = "";
  const email = document.getElementById("emailInput").value.trim();
  const pass = document.getElementById("passwordInput").value;
  try {
    await auth.signInWithEmailAndPassword(email, pass);
  } catch (err) {
    errEl.textContent = errorHe(err, "שגיאה בהתחברות");
  }
});

// Enter בשדה האימייל או הסיסמה = התחברות
for (const id of ["emailInput", "passwordInput"]) {
  document.getElementById(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); document.getElementById("loginBtn").click(); }
  });
}

document.getElementById("forgotBtn").addEventListener("click", async () => {
  const errEl = document.getElementById("authError");
  const infoEl = document.getElementById("authInfo");
  errEl.textContent = "";
  infoEl.textContent = "";
  const email = document.getElementById("emailInput").value.trim();
  if (!email) {
    errEl.textContent = "הזן את האימייל שלך ואז לחץ שוב על \"שכחתי סיסמה\".";
    return;
  }
  try {
    await auth.sendPasswordResetEmail(email);
  } catch (err) {
    if (err && err.code === "auth/invalid-email") { errEl.textContent = errorHe(err); return; }
    // לא חושפים אם קיים חשבון עם האימייל
  }
  infoEl.textContent = "אם קיים חשבון עם האימייל הזה, נשלח אליו קישור לאיפוס סיסמה. בדוק גם בספאם.";
});

// ---------- התחברות עם Google ----------
async function googleSignIn() {
  const errEl = document.getElementById("authError");
  errEl.textContent = "";
  // Google חוסם התחברות מדפדפנים פנימיים של אפליקציות (וואטסאפ, פייסבוק, אינסטגרם...)
  const ua = navigator.userAgent || "";
  if (/FBAN|FBAV|Instagram|WhatsApp|Line\/|Telegram|; wv\)/i.test(ua)) {
    errEl.textContent = "התחברות עם Google לא עובדת בתוך אפליקציה (למשל קישור שנפתח מוואטסאפ). פתח את האתר בדפדפן Chrome או Safari ונסה שוב.";
    return;
  }
  const terms = document.getElementById("termsCheckbox");
  const termsLabel = document.getElementById("termsLabel");
  if (!terms.checked) {
    errEl.textContent = "יש לסמן \"קראתי ואני מסכים/ה לתנאי השימוש ולמדיניות הפרטיות\" לפני ההמשך עם Google.";
    termsLabel.classList.add("need");
    terms.focus();
    return;
  }
  termsLabel.classList.remove("need");
  termsAcceptedAtLogin = true;
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" }); // תמיד מאפשר לבחור חשבון Google
  try {
    // חלון קופץ בלבד: מעבר מלא לדף של Google (redirect) לא חוזר עם המשתמש באתר שלא מתארח ב-Firebase,
    // כי דפדפנים חוסמים את האחסון המשותף בין הדומיינים
    await auth.signInWithPopup(provider);
  } catch (err) {
    const code = (err && err.code) || "";
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return;
    if (code === "auth/popup-blocked") {
      errEl.textContent = "הדפדפן חסם את חלון ההתחברות של Google. אשר חלונות קופצים לאתר הזה ונסה שוב.";
      return;
    }
    if (code === "auth/operation-not-supported-in-this-environment" || code === "auth/web-storage-unsupported") {
      errEl.textContent = "הדפדפן הזה לא מאפשר התחברות עם Google. פתח את האתר ב-Chrome או ב-Safari (לא במצב גלישה פרטית) ונסה שוב.";
      return;
    }
    errEl.textContent = errorHe(err, "ההתחברות עם Google נכשלה") + (code && !AUTH_ERRORS_HE[code] ? ` (${code})` : "");
  }
}
document.getElementById("googleBtn").addEventListener("click", googleSignIn);
document.getElementById("termsCheckbox").addEventListener("change", (e) => {
  if (e.target.checked) document.getElementById("termsLabel").classList.remove("need");
});
auth.getRedirectResult().catch((err) => {
  const el = document.getElementById("authError");
  if (el) el.textContent = errorHe(err, "ההתחברות עם Google נכשלה");
});

// ---------- הכוונה בכניסה הראשונה ----------
// מוצג רק למפיץ שעוד לא הגדיר ימי קו או כספונט, ורק עד שסיים או סגר את המדריך (נשמר במכשיר).
// משתמש Google חדש עובר קודם שלב של אישור תנאים ופתיחת חשבון ניסיון.

function onbDoneKey() { return `atm_onboard_done_${currentUser ? currentUser.uid : ""}`; }
function onbIsDone() {
  try { return localStorage.getItem(onbDoneKey()) === "1"; } catch (e) { return false; }
}
function onbMarkDone() {
  try { localStorage.setItem(onbDoneKey(), "1"); } catch (e) { /* ignore */ }
}
function onbSteps() {
  return [...(onbState.needsProfile ? ["terms"] : []), "route", "cas", "done"];
}

function showOnbStep(step) {
  onbState.step = step;
  const steps = onbSteps();
  const idx = Math.max(0, steps.indexOf(step));
  document.querySelectorAll("#onboardPanel [data-onb]").forEach((el) => {
    el.classList.toggle("hidden", el.getAttribute("data-onb") !== step);
  });
  document.getElementById("onbDots").innerHTML = steps.map((s, i) => `<span class="onb-dot${i <= idx ? " on" : ""}"></span>`).join("");
  document.getElementById("onbStepLabel").textContent = step === "done" ? "" : `שלב ${idx + 1} מתוך ${steps.length - 1}`;
  if (step === "route") {
    const sel = onbState.routeExists ? routeDays : [0, 2, 4];
    document.getElementById("onbDays").innerHTML = DAYS.map((day, i) =>
      `<label class="day-chip"><input type="checkbox" value="${i}" ${sel.includes(i) ? "checked" : ""} /> ${escapeHtml(day)}</label>`).join("");
  }
  if (step === "cas") document.getElementById("onbCasMsg").textContent = "";
  const panel = document.getElementById("onboardPanel");
  if (panel.classList.contains("hidden")) openSheet("onboardPanel");
  panel.scrollTop = 0;
}

function maybeStartOnboarding() {
  if (userRole !== "owner" || !currentUser || onbState.step) return;
  if (onbState.needsProfile) {
    if (termsAcceptedAtLogin) {
      // התנאים אושרו כבר במסך הכניסה - פותחים את החשבון ישר וממשיכים לימי הקו
      termsAcceptedAtLogin = false;
      onbState.step = "creating";
      createTrialProfile().catch((err) => {
        onbState.step = null;
        showOnbStep("terms");
        alert(errorHe(err, "פתיחת החשבון נכשלה. נסה שוב."));
      });
      return;
    }
    showOnbStep("terms");
    return;
  }
  if (onbIsDone() || onbState.routeExists === null || onbState.casExists === null) return;
  if (onbState.routeExists && onbState.casExists) return; // כבר מוגדר - לא מציגים
  showOnbStep(onbState.routeExists ? "cas" : "route");
}

function finishOnboarding() {
  onbMarkDone();
  onbState.step = null;
  closeSheets();
}

async function createTrialProfile() {
  const now = Date.now();
  await db.collection("distributors").doc(currentUser.uid).set({
    email: currentUser.email || "",
    subscriptionStatus: "trial",
    createdAt: now,
    trialEndsAt: now + TRIAL_DAYS_DEFAULT * 24 * 60 * 60 * 1000,
    termsAcceptedAt: now,
    termsVersion: TERMS_VERSION,
    ...referralField(currentUser.uid)
  });
  try { localStorage.removeItem("atm_ref"); } catch (err) { /* ignore */ }
  onbState.needsProfile = false;
  showOnbStep("route");
  await startSession(currentUser); // טוען מחדש את החשבון החדש (המדריך נשאר פתוח)
}

document.getElementById("onbCreateBtn").addEventListener("click", async (e) => {
  if (!document.getElementById("onbTermsCheckbox").checked) {
    alert("יש לאשר את תנאי השימוש ומדיניות הפרטיות כדי להמשיך.");
    return;
  }
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    await createTrialProfile();
  } catch (err) {
    alert(errorHe(err, "פתיחת החשבון נכשלה. נסה שוב."));
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("onbRouteBtn").addEventListener("click", async () => {
  const days = [...document.querySelectorAll("#onbDays input:checked")].map((el) => Number(el.value));
  if (await saveRouteDays(days)) showOnbStep(onbState.casExists ? "done" : "cas");
});

document.getElementById("onbCasBtn").addEventListener("click", async (e) => {
  const msg = document.getElementById("onbCasMsg");
  const btn = e.currentTarget;
  btn.disabled = true;
  msg.textContent = "שומר...";
  const pass = document.getElementById("onbCasPass");
  const problem = await saveCasCredentials(document.getElementById("onbCasUser").value.trim(), pass.value);
  btn.disabled = false;
  if (problem) { msg.textContent = "⚠️ " + problem; return; }
  pass.value = "";
  msg.textContent = "";
  showOnbStep("done");
  requestLiveSync(true).catch(() => {});
});
document.getElementById("onbCasSkip").addEventListener("click", () => showOnbStep("done"));
document.getElementById("onbFinishBtn").addEventListener("click", finishOnboarding);
document.getElementById("onbReportsBtn").addEventListener("click", () => {
  finishOnboarding();
  setTimeout(() => document.getElementById("toggleReportsBtn").click(), 50);
});

function referralField(uid) {
  let ref = "";
  try { ref = localStorage.getItem("atm_ref") || ""; } catch (e) { /* ignore */ }
  return /^[A-Za-z0-9]{10,40}$/.test(ref) && ref !== uid ? { referredBy: ref } : {};
}

document.getElementById("registerBtn").addEventListener("click", async () => {
  const errEl = document.getElementById("authError");
  errEl.textContent = "";
  const email = document.getElementById("emailInput").value.trim();
  const pass = document.getElementById("passwordInput").value;
  if (!document.getElementById("termsCheckbox").checked) {
    errEl.textContent = "יש לאשר את תנאי השימוש ומדיניות הפרטיות כדי להירשם.";
    return;
  }
  registering = true;
  try {
    const cred = await auth.createUserWithEmailAndPassword(email, pass);
    cred.user.sendEmailVerification().catch(() => {});
    // מי שהוזמן כעובד בוחר: להצטרף כעובד (אחרי אימות האימייל) או לפתוח חשבון מפיץ משלו
    const invite = await findInviteFor(cred.user);
    if (invite) {
      const joinAsDriver = confirm(
        `הוזמנת להצטרף כעובד ע"י ${invite.distributorEmail || "מפיץ"}.\n\n`
        + `אישור = הצטרפות כעובד (אחרי אימות האימייל).\nביטול = פתיחת חשבון מפיץ עצמאי עם חודש ניסיון.`
      );
      if (joinAsDriver) return;
      await db.collection("invites").doc(invite.id).delete();
    }
    const now = Date.now();
    await db.collection("distributors").doc(cred.user.uid).set({
      email,
      subscriptionStatus: "trial",
      createdAt: now,
      trialEndsAt: now + TRIAL_DAYS_DEFAULT * 24 * 60 * 60 * 1000,
      termsAcceptedAt: now,
      termsVersion: TERMS_VERSION,
      ...referralField(cred.user.uid)
    });
    try { localStorage.removeItem("atm_ref"); } catch (e) { /* ignore */ }
    // הפרופיל נוצר אחרי ש-onAuthStateChanged כבר רץ - טוענים מחדש את התפקיד
    registering = false;
    await startSession(cred.user);
  } catch (err) {
    errEl.textContent = errorHe(err, "שגיאה בהרשמה");
  } finally {
    registering = false;
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  // מי שייכנס אחר כך מהמכשיר הזה לא יקבל התראות של החשבון הקודם
  await Promise.race([disablePush().catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
  auth.signOut();
});

// ---------- התראות לטלפון (Web Push דרך Firebase Cloud Messaging) ----------
// נשלחות ממנוע הסנכרון (CAS-ATM-Script/push.py) רק למכשירים שהמפיץ הפעיל בהם.
// false (ו-PUSH_TO_DISTRIBUTORS=0 במאגר המנוע) מחזיר את האפשרות לחשבון הראשי בלבד
const PUSH_FOR_ALL = true;
const PUSH_LIB = "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js";
const PUSH_DEFAULT_PREFS = { low: true, health: true, runout: true, morning: true, private: false };
let pushPrefs = { ...PUSH_DEFAULT_PREFS };
let pushBusy = false;
let pushTrace = "";   // מה החזיר הטלפון בניסיון האחרון (לצילום מסך)
let pushProblem = ""; // למה ההפעלה האחרונה לא הצליחה - מוצג במסך עצמו

// הסבר ברור לכל סוג כישלון, עם הקוד הטכני בסוף (לבדיקה)
function pushProblemText(err) {
  const code = String((err && (err.code || err.message)) || "");
  if (code === "push/dismissed") return "לא התקבל אישור להתראות. לחץ שוב על הכפתור, ובחלון שנפתח בחר \"אישור\". אם לא נפתח חלון: הגדרות הטלפון ← אפליקציות ← כרום (או ATM Pro) ← התראות ← הפעל.";
  if (code === "permission-denied" && currentUser && currentUser.uid !== ADMIN_UID) return "השמירה נחסמה. שלח צילום של המסך הזה למנהל המערכת.";
  if (code === "permission-denied") return "Firebase חסם את השמירה. צריך להדביק את קובץ החוקים המעודכן ב-Firebase (Firestore ← Rules ← Publish) ולנסות שוב.";
  if (code === "push/timeout") return "ההרשמה לא הסתיימה בזמן. בדוק שיש אינטרנט, סגור ופתח את האפליקציה ונסה שוב.";
  if (code === "push/no-show") return "המכשיר נרשם, אבל הטלפון לא הציג את התראת הניסיון. שלח צילום של המסך הזה.";
  if (code === "push/denied" || code.includes("permission-blocked")) return pushBlockedText();
  return `ההפעלה נכשלה. נסה שוב, ואם זה חוזר שלח צילום של המסך הזה. (${code.slice(0, 120) || "לא ידוע"})`;
}

function pushAllowed() {
  return Boolean(currentUser) && userRole === "owner" && dataUid === currentUser.uid && (PUSH_FOR_ALL || currentUser.uid === ADMIN_UID);
}
function pushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
const pushKey = () => `atm_push_${currentUser.uid}`; // מזהה המכשיר הזה בחשבון הזה (כשההתראות פעילות)
function pushDeviceId() {
  try { return localStorage.getItem(pushKey()) || ""; } catch (e) { return ""; }
}
function setPushDeviceId(id) {
  try { if (id) localStorage.setItem(pushKey(), id); else localStorage.removeItem(pushKey()); } catch (e) { /* ignore */ }
}
const pushDoc = (id) => db.collection("distributors").doc(currentUser.uid).collection("pushTokens").doc(id);

// הספרייה נטענת רק למי שמפעיל התראות
let pushLibPromise = null;
function loadPushLib() {
  if (!pushLibPromise) {
    pushLibPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = PUSH_LIB;
      s.onload = () => resolve(firebase.messaging());
      s.onerror = () => { pushLibPromise = null; reject(new Error("טעינת ספריית ההתראות נכשלה")); };
      document.head.appendChild(s);
    });
  }
  return pushLibPromise;
}
async function pushTokenId(token) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}
const PUSH_VAPID = "BDOU99-h67HcA6JeFXHbSNMu7e2yNNu3RzoMj8TM4W88jITfq7ZmPvIM1Iv-4_l2LxQcYwhqby2xGpWwzjfAnG4"; // המפתח הציבורי הקבוע של FCM
const pushError = (code) => Object.assign(new Error(code), { code });
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// הרשמה לשירות ההתראות של גוגל בלי הספרייה. הספרייה מסרבת כש-Notification.permission אינו "granted",
// ויש טלפונים שבהם הערך הזה נשאר "default" גם אחרי שההרשאה ניתנה והטלפון נרשם בהצלחה
async function pushTokenDirect(sub) {
  const post = async (url, body, headers) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": firebaseConfig.apiKey, ...headers }, body: JSON.stringify(body) });
    if (!res.ok) throw pushError(`push/google-${res.status}`);
    return res.json();
  };
  const base = `projects/${firebaseConfig.projectId}`;
  const fid = crypto.getRandomValues(new Uint8Array(17));
  fid[0] = 0x70 | (fid[0] & 0x0f);
  const inst = await post(`https://firebaseinstallations.googleapis.com/v1/${base}/installations`,
    { fid: b64url(fid).slice(0, 22), authVersion: "FIS_v2", appId: firebaseConfig.appId, sdkVersion: "w:0.6.7" });
  const reg = await post(`https://fcmregistrations.googleapis.com/v1/${base}/registrations`,
    { web: { endpoint: sub.endpoint, auth: b64url(sub.getKey("auth")), p256dh: b64url(sub.getKey("p256dh")) } },
    { "x-goog-firebase-installations-auth": `FIS ${inst.authToken.token}` });
  return reg.token;
}

async function registerPushDevice(fresh) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (fresh && sub) {
    if (Notification.permission === "granted") await loadPushLib().then((m) => m.deleteToken()).catch(() => {});
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  if (!sub) {
    try {
      const key = Uint8Array.from(atob(PUSH_VAPID.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch (err) {
      pushTrace += ` · הרשמה: ${err && err.name}`;
      throw err && err.name === "NotAllowedError" ? pushError("push/denied") : err;
    }
  }
  pushTrace += " · הרשמה: תקינה";
  const token = Notification.permission === "granted"
    ? await (await loadPushLib()).getToken({ serviceWorkerRegistration: reg })
    : await pushTokenDirect(sub);
  if (!token) throw pushError("push/no-token");
  const id = await pushTokenId(token);
  const label = /iphone|ipad/i.test(navigator.userAgent) ? "iPhone" : /android/i.test(navigator.userAgent) ? "Android" : "מחשב";
  const old = pushDeviceId();
  await pushDoc(id).set({ token, prefs: pushPrefs, label, updatedAt: Date.now() });
  setPushDeviceId(id);
  if (old && old !== id) await pushDoc(old).delete().catch(() => {});
}

async function enablePush() {
  const timeout = (ms, code) => new Promise((_, no) => setTimeout(() => no(pushError(code)), ms));
  const before = Notification.permission;
  // יש מכשירים שבהם חלון האישור לא נפתח והבקשה נשארת תלויה
  const answer = await Promise.race([Notification.requestPermission(), timeout(45000, "push/dismissed")]);
  pushTrace = `אישור: ${before}→${answer}→${Notification.permission}`;
  // גם כשהתשובה אינה "granted" מנסים להירשם: ההרשמה עצמה היא הבדיקה האמיתית אם הטלפון מרשה
  try {
    await Promise.race([registerPushDevice(false), timeout(30000, "push/timeout")]);
  } catch (err) {
    throw answer === "default" && err && err.code === "push/denied" ? pushError("push/dismissed") : err;
  }
  // התראת ניסיון מיידית מהמכשיר עצמו; אחריה המנוע שולח הודעת אישור דרך גוגל
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification("🔔 התראת ניסיון", { body: "כך ייראו ההתראות. בקרוב תגיע גם הודעת אישור מהשרת.", icon: "icon-192.png", badge: "badge-96.png", dir: "rtl", lang: "he" });
    pushTrace += " · הצגה: תקינה";
  } catch (err) {
    pushTrace += ` · הצגה: ${err && err.name}`;
    pushProblem = pushProblemText(pushError("push/no-show"));
  }
  lastSyncRequestMs = 0;
  requestLiveSync(true);
}
async function disablePush() {
  if (!currentUser) return;
  const id = pushDeviceId();
  if (!id) return;
  await pushDoc(id).delete();
  setPushDeviceId("");
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) await sub.unsubscribe().catch(() => {});
  if (Notification.permission === "granted") await loadPushLib().then((m) => m.deleteToken()).catch(() => {});
}

// בכניסה לאתר: הטוקן מתחלף מדי פעם - מעדכנים. אם המנוע מחק את המכשיר (כתובת שפגה) - נרשמים מחדש
async function refreshPush() {
  if (!pushAllowed() || !pushSupported() || !pushDeviceId() || Notification.permission === "denied") return;
  try {
    const snap = await pushDoc(pushDeviceId()).get({ source: "server" });
    if (snap.exists) pushPrefs = { ...PUSH_DEFAULT_PREFS, ...((snap.data() || {}).prefs || {}) };
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (snap.exists && sub && Date.now() - Number(snap.data().updatedAt || 0) < 7 * 864e5) return; // מרעננים פעם בשבוע
    await registerPushDevice(!snap.exists);
  } catch (err) {
    console.warn("push refresh:", err && (err.code || err.message));
  }
}

// ההתראות חסומות: איך פותחים, לפי הדרך שבה האתר פתוח (מותקן כאפליקציה / בתוך הדפדפן)
function pushBlockedText() {
  if (!/android/i.test(navigator.userAgent)) return "ההתראות חסומות. אפשר אותן לאתר הזה בהגדרות הדפדפן או המכשיר, ופתח את האתר מחדש.";
  if (/SamsungBrowser/i.test(navigator.userAgent)) return "ההתראות חסומות. לחץ על הסמל שליד כתובת האתר ← הרשאות ← התראות ← אפשר, ואז לחץ שוב על הכפתור.";
  const steps = matchMedia("(display-mode: standalone)").matches
    ? ["פתח את כרום הרגיל ← ⋮ ← הגדרות ← הגדרות אתרים ← כל האתרים ← erezc1981.github.io", "התראות ← אפשר", "סגור את האפליקציה, פתח אותה שוב ולחץ על הכפתור"]
    : ["הגדרות הטלפון ← אפליקציות ← כרום ← התראות ← הפעל", "בכרום: ⋮ ← הגדרות ← הגדרות אתרים ← התראות ← האתר הזה ← אפשר", "חזור לכאן ולחץ שוב על הכפתור"];
  // יש טלפונים שבהם כרום דוחה את הבקשה בלי לשאול, גם כשהכול פתוח. ההרשאות של דפדפן אחר נפרדות
  return `ההתראות חסומות בטלפון, ולכן אי אפשר להפעיל אותן. כך פותחים:\n${steps.map((x, i) => `${i + 1}. ${x}`).join("\n")}\nעדיין חסום? פתח את האתר בדפדפן Samsung Internet (חינם ב-Play), התחבר והפעל שם. ההתראות יגיעו גם כשהוא סגור.`;
}

function renderPushPanel() {
  const status = document.getElementById("pushStatus");
  const btn = document.getElementById("pushToggleBtn");
  const supported = pushSupported();
  const perm = supported ? Notification.permission : "none";
  const on = supported && perm !== "denied" && Boolean(pushDeviceId());
  document.getElementById("pushPrefs").classList.toggle("hidden", !on);
  document.querySelectorAll("[data-push-pref]").forEach((el) => { el.checked = Boolean(pushPrefs[el.getAttribute("data-push-pref")]); });
  btn.disabled = pushBusy; // לא מכבים במצבים אחרים: כל לחיצה חייבת לקבל תשובה
  btn.textContent = pushBusy ? "רגע..." : on ? "🔕 הפסק התראות במכשיר הזה" : "🔔 הפעל התראות במכשיר הזה";
  const problem = pushProblem || (!supported
    ? /iphone|ipad/i.test(navigator.userAgent)
      ? matchMedia("(display-mode: standalone)").matches || navigator.standalone
        ? "כדי לקבל התראות באייפון צריך iOS 16.4 ומעלה. עדכן: הגדרות ← כללי ← עדכון תוכנה."
        : "באייפון (iOS 16.4 ומעלה): פתח את האתר ב-Safari, לחץ על כפתור השיתוף ← \"הוסף למסך הבית\", פתח את האפליקציה מהמסך הראשי וחזור לכאן."
      : "הדפדפן הזה לא תומך בהתראות. פתח את האתר בכרום."
    : perm === "denied" ? pushBlockedText() : "");
  status.classList.toggle("push-bad", Boolean(problem) && !pushBusy);
  status.textContent = pushBusy
    ? "ממתין... אם נפתח חלון של הטלפון, בחר \"אישור\"."
    : problem ? `⚠️ ${problem}`
      : on ? "✅ ההתראות פעילות במכשיר הזה."
        : "ההתראות מגיעות ישר לטלפון, גם כשהאפליקציה סגורה. בלי וואטסאפ ובלי מספר טלפון.";
  // פרטים טכניים קצרים לצילום מסך (בלי מזהים)
  document.getElementById("pushDiag").textContent = `לבדיקה: הרשאה ${perm} · רשום ${on ? "כן" : "לא"} · ${matchMedia("(display-mode: standalone)").matches ? "אפליקציה" : "דפדפן"} · ${supported && navigator.serviceWorker.controller ? "SW פעיל" : "SW לא פעיל"}${pushTrace ? ` · ${pushTrace}` : ""}`;
}
// חזרו מהגדרות הטלפון: מציגים את המצב החדש
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || pushBusy || document.getElementById("pushPanel").classList.contains("hidden")) return;
  pushProblem = "";
  renderPushPanel();
});

// ---------- שעות קבלת ההתראות: לכל החשבון (settings/push), המנוע בודק אותן לפני שליחה ----------
const PUSH_HOURS_ALL = { fromHour: 6, toHour: 23 };
let pushHours = { ...PUSH_HOURS_ALL };
const pushHoursRef = () => db.collection("distributors").doc(currentUser.uid).collection("settings").doc("push");
const validPushHours = (h) => Number.isInteger(h.fromHour) && Number.isInteger(h.toHour) && h.fromHour >= 6 && h.fromHour <= h.toHour && h.toHour <= 23;
const hourLabel = (h) => `${String(h).padStart(2, "0")}:00`;
const pushHoursText = (h) => `התראות יישלחו מ-${hourLabel(h.fromHour)} עד ${hourLabel(h.toHour)}. תקלה שקרתה מחוץ לשעות האלה תישלח בבדיקה הראשונה בתוכן, אם היא עדיין קיימת.`
  + (h.fromHour >= 12 ? " סיכום הבוקר לא יישלח." : "") + " הבחירה חלה על כל המכשירים שלך, ולא על וואטסאפ.";
function renderPushHours(note, locked = false) {
  for (const [id, key] of [["pushFromHour", "fromHour"], ["pushToHour", "toHour"]]) {
    const el = document.getElementById(id);
    if (!el.options.length) for (let h = 6; h <= 23; h++) el.add(new Option(hourLabel(h), String(h)));
    el.value = String(pushHours[key]);
    el.disabled = locked; // לא ידוע מה שמור - לא נותנים לדרוס
  }
  document.getElementById("pushHoursNote").textContent = note || pushHoursText(pushHours);
}
async function loadPushHours() {
  const uid = currentUser.uid;
  pushHours = { ...PUSH_HOURS_ALL };
  renderPushHours("טוען...", true);
  try {
    const snap = await pushHoursRef().get();
    if (!currentUser || currentUser.uid !== uid) return;
    const d = snap.exists ? snap.data() || {} : {};
    if (validPushHours(d)) pushHours = { fromHour: d.fromHour, toHour: d.toHour };
    renderPushHours();
  } catch (err) {
    renderPushHours("⚠️ השעות השמורות לא נטענו. בדוק את האינטרנט ופתח את המסך שוב.", true);
  }
}
async function savePushHours() {
  const next = { fromHour: Number(document.getElementById("pushFromHour").value), toHour: Number(document.getElementById("pushToHour").value) };
  if (!guardWrite()) { renderPushHours(); return; }
  if (!validPushHours(next)) { renderPushHours("⚠️ שעת הסיום צריכה להיות אחרי שעת ההתחלה. השעות לא השתנו."); return; }
  const before = pushHours;
  pushHours = next;
  renderPushHours("שומר...");
  try {
    await pushHoursRef().set({ ...next, updatedAt: Date.now() });
    if (pushHours === next) renderPushHours("✅ נשמר. " + pushHoursText(next));
  } catch (err) {
    if (pushHours === next) pushHours = before;
    renderPushHours("⚠️ השעות לא נשמרו. " + (err && err.code === "permission-denied" ? pushProblemText(err) : errorHe(err, "נסה שוב.")));
  }
}
document.getElementById("pushFromHour").addEventListener("change", savePushHours);
document.getElementById("pushToHour").addEventListener("change", savePushHours);

document.getElementById("togglePushBtn").addEventListener("click", () => {
  if (!pushAllowed()) { showToast("החשבון עוד נטען. נסה שוב בעוד רגע. אם זה נמשך, סגור לשוניות אחרות של האתר ורענן."); return; }
  pushProblem = "";
  loadPushHours();
  renderPushPanel();
  toggleSheet("pushPanel");
});
document.getElementById("pushToggleBtn").addEventListener("click", async () => {
  if (pushBusy) return;
  if (!pushAllowed()) { showToast("החשבון עוד נטען. נסה שוב בעוד רגע."); return; }
  if (!pushSupported()) { renderPushPanel(); showToast("⚠️ המכשיר או הדפדפן הזה לא תומך בהתראות"); return; }
  const turnOff = Notification.permission !== "denied" && Boolean(pushDeviceId());
  if (!turnOff && !guardWrite()) return;
  pushBusy = true;
  pushProblem = "";
  renderPushPanel();
  try {
    if (turnOff) {
      await disablePush();
      showToast("ההתראות הופסקו במכשיר הזה");
    } else {
      await enablePush();
      if (pushDeviceId() && !pushProblem) showToast("✅ נרשם. הודעת אישור תגיע תוך כמה דקות.");
    }
  } catch (err) {
    console.warn("push toggle:", err && (err.code || err.message));
    pushProblem = pushProblemText(err);
    showToast("⚠️ ההתראות לא הופעלו. ההסבר מופיע מעל הכפתור.");
  } finally {
    pushBusy = false;
    renderPushPanel();
  }
});
document.getElementById("pushPrefs").addEventListener("change", async (e) => {
  const key = e.target.getAttribute("data-push-pref");
  const id = pushDeviceId();
  if (!key || !id) return;
  const before = pushPrefs;
  pushPrefs = { ...pushPrefs, [key]: e.target.checked };
  try {
    await pushDoc(id).set({ prefs: pushPrefs, updatedAt: Date.now() }, { merge: true });
  } catch (err) {
    pushPrefs = before;
    renderPushPanel();
    alert(errorHe(err, "השמירה נכשלה"));
  }
});

document.getElementById("toggleRouteBtn").addEventListener("click", () => {
  toggleSheet("routePanel");
});

document.getElementById("toggleCasBtn").addEventListener("click", () => {
  toggleSheet("casPanel");
});

// כל עוד ההתראות נשלחות מהוואטסאפ של בעל המערכת, הן מושהות לשאר המפיצים (ראה CAS-ATM-Script: WA_SEND_TO_DISTRIBUTORS)
const WA_ALERTS_FOR_ALL = false;
document.getElementById("toggleAlertsBtn").addEventListener("click", () => {
  document.getElementById("waPausedNote").classList.toggle("hidden", WA_ALERTS_FOR_ALL || dataUid === ADMIN_UID);
  toggleSheet("alertsPanel");
});

document.getElementById("saveAlertsBtn").addEventListener("click", async () => {
  if (!guardWrite()) return;
  const phone = document.getElementById("alertPhoneInput").value.replace(/[^\d+]/g, "");
  if (phone && phone.replace(/\D/g, "").length < 9) {
    alert("מספר הטלפון לא תקין");
    return;
  }
  try {
    await db.collection("distributors").doc(dataUid).collection("settings").doc("alerts").set({
      phone,
      enabled: document.getElementById("alertEnabledInput").checked,
      updatedAt: Date.now()
    });
    document.getElementById("alertsSavedMsg").textContent = "נשמר";
    setTimeout(() => { document.getElementById("alertsSavedMsg").textContent = ""; }, 2000);
  } catch (err) {
    alert("השמירה נכשלה: " + (err && err.message ? err.message : String(err)));
  }
});

async function saveRouteDays(days) {
  if (!guardWrite()) return false;
  if (!days.length) {
    alert("יש לסמן לפחות יום קו אחד");
    return false;
  }
  try {
    await db.collection("distributors").doc(dataUid).collection("settings").doc("route").set({
      days,
      updatedAt: Date.now()
    }, { merge: true });
  } catch (err) {
    alert("שמירת ימי הקו לחלוקה נכשלה: " + errorHe(err, err && err.message));
    return false;
  }
  routeDays = days;
  onbState.routeExists = true;
  renderDaysSelector(routeDays);
  renderRefillDayChips();
  applyAutoRules();
  return true;
}

document.getElementById("saveRouteBtn").addEventListener("click", async () => {
  const days = [...document.querySelectorAll("#daysContainer input:checked")].map((el) => Number(el.value));
  if (!(await saveRouteDays(days))) return;
  const msg = document.getElementById("routeSavedMsg");
  msg.textContent = "✓ נשמר";
  setTimeout(() => { msg.textContent = ""; }, 2500);
});

// שומר את פרטי כספונט; מחזיר הודעת שגיאה, או "" אם נשמר
async function saveCasCredentials(username, plainPass) {
  if (!guardWrite()) return "אין אפשרות לשמור כרגע.";
  if (!username) return "יש להזין שם משתמש של כספונט";
  if (!currentUser.emailVerified && currentUser.uid !== ADMIN_UID) {
    return "לפני חיבור כספונט יש לאמת את כתובת האימייל שלך: לחץ על הקישור שנשלח אליך, ואז על \"כבר אימתתי\" בפס הכחול בראש המסך.";
  }
  const payload = {
    username,
    syncRequested: false,
    syncRequestedAt: Date.now(),
    updatedAt: Date.now(),
    lastSyncError: "" // שמירה מחדש מאפסת את שגיאת הסנכרון הקודמת
  };
  if (plainPass) {
    try {
      payload.passwordEnc = await encryptCasPassword(plainPass);
    } catch (err) {
      return "הצפנת הסיסמה נכשלה. נסה שוב מדפדפן מעודכן.";
    }
  }
  try {
    await db.collection("distributors").doc(dataUid).collection("settings").doc("cas_sync").set(payload, { merge: true });
  } catch (err) {
    return "השמירה נכשלה: " + errorHe(err, "נסה שוב בעוד רגע.");
  }
  onbState.casExists = true;
  return "";
}

document.getElementById("saveAndSyncCasBtn").addEventListener("click", async () => {
  if (!guardWrite()) return;
  const username = document.getElementById("casUserInput").value.trim();
  const passInput = document.getElementById("casPassInput");
  const plainPass = passInput.value;
  const problem = await saveCasCredentials(username, plainPass);
  if (problem) {
    alert(problem);
    return;
  }
  passInput.value = "";

  document.getElementById("casSyncStatus").textContent = plainPass
    ? "הפרטים נשמרו (הסיסמה מוצפנת). המסופים יסונכרנו מכספונט בכניסה הבאה או בלחיצה על רענן."
    : "שם המשתמש נשמר. המסופים יסונכרנו מכספונט בכניסה הבאה או בלחיצה על רענן.";
});

document.getElementById("whatsappBtn").addEventListener("click", () => {
  const visibleTerminals = currentTerminals;
  const totalToLoad = visibleTerminals.reduce(
    (acc, t) => acc + terminalLoadAmount(t),
    0
  );
  const totalTxMidnight = visibleTerminals.reduce(
    (acc, t) => acc + getTerminalTxMidnight(t),
    0
  );
  const totalPacks5k = countPacks5k(visibleTerminals.map((t) => terminalLoadAmount(t)));
  const lines = [
    "*דוח מצב מסופים*",
    `סה"כ להטענה: ₪${formatAmountILS(totalToLoad)} | חבילות 5K מהבנק: ${totalPacks5k} | עסקאות מחצות: ${formatAmountILS(totalTxMidnight)}`,
    ""
  ];
  visibleTerminals.forEach((t, idx) => {
    const targetK = getEffectiveTargetK(t);
    const loadAmt = terminalLoadAmount(t);
    const targetLabel = targetK !== null ? `${targetK}K` : "לא הוגדר";
    const statusText = !isOnRouteToday(t)
      ? `לא בקו היום (ביקור הבא: ${DAYS[nextVisitDayFor(t)]})`
      : t.refilled
      ? "הוטען ✓"
      : (targetK === null
        ? "יעד לא הוגדר"
        : (loadAmt > 0 ? `למלא ${formatAmountK(loadAmt)}` : "תקין (0)"));
    const paperPart = (t.paperRollNeeded ? " | 🧻 נייר להחלפה" : "") + (t.batteryNeeded ? " | 🔋 סוללה להחלפה" : "");
    const notePart = t.notes ? ` | הערות: ${t.notes}` : "";
    lines.push(`${idx + 1}. ${t.name} (${t.id}): במחסנית ₪${formatAmountILS(t.balance)} | עסקאות מחצות: ${formatAmountILS(getTerminalTxMidnight(t))} | יעד ${targetLabel} | ${statusText}${paperPart}${notePart}`);
  });
  const url = `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
  window.open(url, "_blank", "noopener");
});

// רשימת הערות + נייר לכל המסופים (לפי סדר הקו), להכנת ציוד לפני יציאה לקו
document.getElementById("sendNotesBtn").addEventListener("click", () => {
  const visible = currentTerminals;
  const items = [];
  let paperCount = 0;
  visible.forEach((t, idx) => {
    const note = String(t.notes ?? "").trim();
    const paper = Boolean(t.paperRollNeeded);
    const battery = Boolean(t.batteryNeeded);
    if (!note && !paper && !battery) return;
    if (paper) paperCount += 1;
    const lines = [`*${idx + 1}. ${t.name || t.id}* (${t.id})`];
    if (paper) lines.push("   🧻 נייר להחלפה");
    if (battery) lines.push("   🔋 סוללה להחלפה");
    if (note) note.split(/\r?\n/).filter((l) => l.trim()).forEach((l) => lines.push(`   📝 ${l.trim()}`));
    items.push(lines.join("\n"));
  });
  if (!items.length) {
    closeSheets();
    showToast("אין הערות או סימוני נייר במסופים כרגע.");
    return;
  }
  const now = new Date();
  const text = [
    "*הערות למסופים - הכנת ציוד לקו*",
    `${now.toLocaleDateString("he-IL")} · יום ${DAYS[now.getDay()]}`,
    `${items.length} מסופים עם הערות${paperCount ? ` · 🧻 ${paperCount} צריכים נייר` : ""}`,
    "",
    items.join("\n\n")
  ].join("\n");
  closeSheets();
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
});

renderDaysSelector([0, 2, 4]);
renderRefillDayChips();
applyAutoRules();

// ---------- תפקיד המשתמש: מפיץ / עובד ----------

function escapeAttr(v) { return escapeHtml(v); }

async function findInviteFor(user) {
  const email = String(user && user.email || "").trim().toLowerCase();
  if (!email) return null;
  try {
    const snap = await db.collection("invites").doc(email).get();
    return snap.exists ? { id: email, ...snap.data() } : null;
  } catch (err) {
    return null;
  }
}

function cachedRole(user) {
  try { return (JSON.parse(localStorage.getItem(`atm_role_${user.uid}`)) || {}).role || ""; } catch (e) { return ""; }
}

async function resolveRole(user) {
  const cacheKey = `atm_role_${user.uid}`;
  try {
    const mem = await db.collection("memberships").doc(user.uid).get();
    if (mem.exists) {
      const m = mem.data() || {};
      const r = { role: "driver", dataUid: m.distributorUid, distributorEmail: m.distributorEmail || "", name: m.name || "" };
      localStorage.setItem(cacheKey, JSON.stringify(r));
      return r;
    }
    const prof = await db.collection("distributors").doc(user.uid).get();
    if (prof.exists) {
      const r = { role: "owner", dataUid: user.uid };
      localStorage.setItem(cacheKey, JSON.stringify(r));
      return r;
    }
    const invite = await findInviteFor(user);
    if (invite) {
      if (!user.emailVerified) return { role: "pending-driver", invite };
      // הצטרפות: יצירת שיוך לעובד ומחיקת ההזמנה
      const batch = db.batch();
      batch.set(db.collection("memberships").doc(user.uid), {
        distributorUid: invite.distributorUid,
        distributorEmail: invite.distributorEmail || "",
        email: user.email,
        name: String(invite.name || "").slice(0, 60),
        role: "driver",
        joinedAt: Date.now()
      });
      batch.delete(db.collection("invites").doc(invite.id));
      await batch.commit();
      const r = { role: "driver", dataUid: invite.distributorUid, distributorEmail: invite.distributorEmail || "", name: invite.name || "" };
      localStorage.setItem(cacheKey, JSON.stringify(r));
      return r;
    }
    return { role: "owner", dataUid: user.uid, needsProfile: true };
  } catch (err) {
    // בלי קליטה - משתמשים בתפקיד האחרון שנשמר במכשיר
    const cached = localStorage.getItem(cacheKey);
    if (cached) return JSON.parse(cached);
    return { role: "owner", dataUid: user.uid };
  }
}

async function startSession(user) {
  currentUser = user;
  document.getElementById("authSection").classList.add("hidden");
  document.getElementById("appSection").classList.remove("hidden");
  document.getElementById("userEmailBadge").textContent = user.email || "";
  // קישור לניהול מנויים - רק למנהל (ההרשאה עצמה נאכפת ב-firestore.rules)
  document.getElementById("adminLink").classList.toggle("hidden", user.uid !== ADMIN_UID);
  // התראות וואטסאפ אוטומטיות - רק בחשבון הראשי. אצל שאר המפיצים הוואטסאפ רק בלחיצה
  // (שליחת דוח החלוקה ורשימת ההערות מהטלפון שלהם), בלי מסך התראות
  document.getElementById("toggleAlertsBtn").classList.toggle("hidden", !WA_ALERTS_FOR_ALL && user.uid !== ADMIN_UID);

  // מוצג מיד לפי הכניסה הקודמת במכשיר הזה, ולא רק אחרי שהחשבון נטען מהרשת
  document.getElementById("togglePushBtn").classList.toggle("hidden", !(user.uid === ADMIN_UID || (PUSH_FOR_ALL && cachedRole(user) === "owner")));

  const r = await resolveRole(user);
  if (auth.currentUser !== user) return; // המשתמש התנתק בינתיים
  const driverBanner = document.getElementById("driverBanner");

  if (r.role === "pending-driver") {
    userRole = "driver";
    dataUid = null;
    document.body.classList.add("role-driver");
    driverBanner.textContent = `הוזמנת כעובד ע"י ${r.invite.distributorEmail || "מפיץ"}. אמת את האימייל (נשלח אליך קישור) ולחץ "כבר אימתתי" כדי להצטרף.`;
    driverBanner.classList.remove("hidden");
    document.getElementById("verifyBanner").classList.remove("hidden");
    document.getElementById("terminalsList").innerHTML = "";
    return;
  }

  userRole = r.role;
  dataUid = r.dataUid;
  document.getElementById("togglePushBtn").classList.toggle("hidden", !pushAllowed());
  refreshPush();
  // שם שנרשם בהטענות ובקריאות לטכנאי: לעובד - השם שהמפיץ נתן לו בהזמנה; למפיץ - השם בחשבון Google, או החלק הראשון של האימייל
  const ownerName = String(user.displayName || "").trim() || String(user.email || "").split("@")[0] || "המפיץ";
  workerName = userRole === "driver" ? (r.name || user.email || "") : ownerName;
  document.body.classList.toggle("role-driver", userRole === "driver");
  if (userRole === "driver") {
    driverBanner.textContent = `👷 ${r.name ? r.name + " - " : ""}מחובר כעובד של ${r.distributorEmail || "המפיץ"}. אפשר לסמן הטענות, נייר והערות.`;
    driverBanner.classList.remove("hidden");
  } else {
    driverBanner.classList.add("hidden");
  }
  const needVerify = !user.emailVerified && user.uid !== ADMIN_UID && userRole === "owner";
  document.getElementById("verifyBanner").classList.toggle("hidden", !needVerify);
  if (userRole === "owner") {
    onbState = { needsProfile: Boolean(r.needsProfile) && !registering, routeExists: null, casExists: null, step: onbState.step };
  }
  bindUserListeners(dataUid);
  if (userRole === "owner") loadDrivers().catch(() => {});
  if (userRole === "owner") maybeStartOnboarding();
  // כניסה לאתר/לאפליקציה: מסנכרנים (אחרי שזמן הסנכרון האחרון נטען, כדי לא לסנכרן סתם)
  setTimeout(() => requestLiveSync(false), 2500);
}

document.getElementById("resendVerifyBtn").addEventListener("click", async () => {
  if (!currentUser) return;
  try {
    await currentUser.sendEmailVerification();
    alert("נשלח קישור אימות לאימייל שלך. בדוק גם בספאם.");
  } catch (err) {
    alert(errorHe(err, "השליחה נכשלה, נסה שוב בעוד כמה דקות."));
  }
});

document.getElementById("checkVerifyBtn").addEventListener("click", async () => {
  if (!currentUser) return;
  await currentUser.reload();
  if (!auth.currentUser.emailVerified) {
    alert("האימייל עדיין לא אומת. לחץ על הקישור שנשלח אליך ונסה שוב.");
    return;
  }
  await auth.currentUser.getIdToken(true); // רענון ההרשאות אחרי האימות
  await startSession(auth.currentUser);
});

// ---------- עובדים ----------

async function loadDrivers() {
  const el = document.getElementById("driversList");
  if (!dataUid || userRole !== "owner") return;
  const [mems, invs] = await Promise.all([
    db.collection("memberships").where("distributorUid", "==", dataUid).get(),
    db.collection("invites").where("distributorUid", "==", dataUid).get()
  ]);
  const items = [];
  mems.forEach((d) => {
    const m = d.data() || {};
    items.push(`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0;">👷 <b>${escapeHtml(m.name || "ללא שם")}</b> <span>${escapeHtml(m.email || "")}</span> <span>· עובד פעיל</span>
      <button type="button" data-rename-member="${escapeAttr(d.id)}" data-current-name="${escapeAttr(m.name || "")}">✏️ שנה שם</button>
      <button type="button" data-remove-member="${escapeAttr(d.id)}">הסר</button></div>`);
  });
  invs.forEach((d) => {
    const inv = d.data() || {};
    items.push(`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0;">✉️ <b>${escapeHtml(inv.name || "")}</b> ${escapeHtml(d.id)} <span>· ממתין להרשמה</span>
      <button type="button" data-cancel-invite="${escapeAttr(d.id)}">בטל הזמנה</button></div>`);
  });
  el.innerHTML = items.length ? items.join("") : "אין עובדים עדיין.";
}

document.getElementById("driversList").addEventListener("click", async (e) => {
  const rm = e.target.closest("[data-remove-member]");
  const ci = e.target.closest("[data-cancel-invite]");
  const rn = e.target.closest("[data-rename-member]");
  try {
    if (rn) {
      const input = prompt("שם העובד:", rn.getAttribute("data-current-name") || "");
      if (input === null) return;
      const name = input.trim().slice(0, 60);
      if (!name) { alert("יש להזין שם"); return; }
      await db.collection("memberships").doc(rn.getAttribute("data-rename-member")).update({ name });
    } else if (rm && confirm("להסיר את העובד? הוא יאבד גישה מיד.")) {
      await db.collection("memberships").doc(rm.getAttribute("data-remove-member")).delete();
    } else if (ci) {
      await db.collection("invites").doc(ci.getAttribute("data-cancel-invite")).delete();
    } else {
      return;
    }
    await loadDrivers();
  } catch (err) {
    alert(errorHe(err, "הפעולה נכשלה"));
  }
});

document.getElementById("inviteDriverBtn").addEventListener("click", async () => {
  if (!guardManage()) return;
  if (!currentUser.emailVerified && currentUser.uid !== ADMIN_UID) {
    alert("יש לאמת קודם את האימייל שלך (ראה ההודעה בראש המסך).");
    return;
  }
  const name = document.getElementById("driverNameInput").value.trim().slice(0, 60);
  if (!name) {
    alert("יש להזין את שם העובד");
    return;
  }
  const email = document.getElementById("driverEmailInput").value.trim().toLowerCase();
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email) || email.length > 120) {
    alert("כתובת אימייל לא תקינה");
    return;
  }
  if (email === String(currentUser.email || "").toLowerCase()) {
    alert("לא ניתן להזמין את עצמך");
    return;
  }
  try {
    await db.collection("invites").doc(email).set({
      distributorUid: dataUid,
      distributorEmail: currentUser.email || "",
      name,
      createdAt: Date.now()
    });
    document.getElementById("driverEmailInput").value = "";
    document.getElementById("driverNameInput").value = "";
    await loadDrivers();
    const appUrl = location.origin + location.pathname;
    const text = `היי ${name}, הוזמנת להצטרף כעובד לאפליקציית ניהול הכספומטים. הירשם עם האימייל ${email} כאן: ${appUrl}`;
    if (confirm("ההזמנה נשמרה. לשלוח לעובד את הקישור בוואטסאפ?")) {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    }
  } catch (err) {
    alert(errorHe(err, "ההזמנה נכשלה (ייתכן שהאימייל כבר הוזמן ע\"י מפיץ אחר)"));
  }
});

// ---------- קודי תקלות ----------
const FAULT_CODES = [
  [11, "מספר מסוף לא הוגדר"],
  [12, "סוג תקשורת לא הוגדר"],
  [13, "כתובת שרת / טלפון לא הוגדר"],
  [14, "ערך שטר לא הוגדר"],
  [15, "לא בוצעה תקשורת ראשונה / התקנה"],
  [20, "מסוף ללא תחילת יום"],
  [21, "לא קיים מפתח הצפנה"],
  [31, "מחסנית לא מחוברת"],
  [32, "דלת פתוחה"],
  [41, "תקלת מחסנית (שטר תקוע וכו')"],
  [43, "שלוש עסקאות חלקיות ברצף (חובה להעביר שטר למגירת הדחויים)"],
  [51, "תקלת תקשורת"],
  [61, "הצפנה (נפילת תקשורת במהלך עסקה)"]
];
function renderFaults() {
  const q = document.getElementById("faultSearchInput").value.trim();
  const rows = FAULT_CODES.filter(([code, text]) => !q || String(code).startsWith(q) || text.includes(q));
  document.getElementById("faultRows").innerHTML = rows
    .map(([code, text]) => `<tr><td class="fault-code">${code}</td><td>${escapeHtml(text)}</td></tr>`).join("");
  document.getElementById("faultEmpty").classList.toggle("hidden", rows.length > 0);
}
document.getElementById("toggleFaultsBtn").addEventListener("click", () => {
  document.getElementById("faultSearchInput").value = "";
  renderFaults();
  toggleSheet("faultsPanel");
});
document.getElementById("faultSearchInput").addEventListener("input", renderFaults);

// ---------- עוזר AI ----------
const AI_URL = SYNC_RELAY_URL + "/ask";
const AI_ENABLED = false; // להפעיל אחרי חיבור מפתח ה-API בשרת (ANTHROPIC_API_KEY ב-Cloudflare)
(function setupAiMode() {
  document.querySelectorAll(".ai-soon-only").forEach((el) => el.classList.toggle("hidden", AI_ENABLED));
  document.getElementById("aiSoon").classList.toggle("hidden", AI_ENABLED);
  document.getElementById("aiExamples").classList.toggle("soon", !AI_ENABLED);
  if (!AI_ENABLED) {
    document.getElementById("aiForm").classList.add("hidden");
    document.getElementById("aiClearBtn").classList.add("hidden");
    document.querySelector("#aiPanel > p.status-note").classList.add("hidden");
  }
})();
let aiHistory = []; // [{role, content}]
let aiBusy = false;
let aiDailyCache = { at: 0, uid: null, days: [], refills: [] };

async function loadAiHistoryData() {
  if (aiDailyCache.uid === dataUid && Date.now() - aiDailyCache.at < 10 * 60 * 1000) return aiDailyCache;
  const distRef = db.collection("distributors").doc(dataUid);
  const since = new Date();
  since.setDate(since.getDate() - 28);
  const [daily, refills] = await Promise.all([
    distRef.collection("daily").where("date", ">=", localIsoDate(since)).orderBy("date").get()
      .then((s) => s.docs.map((d) => d.data())).catch(() => []),
    distRef.collection("refills").orderBy("at", "desc").limit(25).get()
      .then((s) => s.docs.map((d) => d.data())).catch(() => [])
  ]);
  aiDailyCache = { at: Date.now(), uid: dataUid, days: daily, refills };
  return aiDailyCache;
}

// שם המסוף מופיע בשאלה? (התאמה גסה, בלי ה' / אל בהתחלה)
function aiMentions(question, name) {
  const norm = (x) => String(x || "").toLowerCase().replace(/["'׳״\-]/g, " ");
  const q = norm(question);
  return norm(name).split(/\s+/).filter((w) => w.length >= 3).some((w) => {
    const core = w.replace(/^(אל|ה)/, "");
    return q.includes(w) || (core.length >= 3 && q.includes(core));
  });
}

function aiNextVisits() {
  const days = [...new Set(routeDays)].sort((a, b) => a - b);
  const out = [];
  const d = new Date();
  for (let i = 0; i <= 14 && out.length < 3; i++) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
    if (days.includes(x.getDay())) out.push(`${localIsoDate(x)} (${DAYS[x.getDay()]})`);
  }
  return out;
}

async function buildAiContext(question) {
  const { days, refills } = await loadAiHistoryData();
  const today = localIsoDate(new Date());
  const full = days.filter((d) => d.date < today);
  const visible = currentTerminals;
  const val = (d, tid, f) => Number(((d.terminals || {})[tid] || {})[f] || 0);
  const avg = (arr, tid, f) => arr.length ? Math.round(arr.reduce((s, d) => s + val(d, tid, f), 0) / arr.length) : null;
  const mentioned = visible.filter((t) => aiMentions(question, t.name));
  const rawFor = new Set((visible.length <= 30 ? visible : mentioned).map((t) => String(t.id)));

  const stats = {};
  const daily = {};
  for (const t of visible) {
    const tid = String(t.id);
    const last7 = full.slice(-7);
    const byWeekday = {};
    for (let w = 0; w < 7; w++) {
      const same = full.filter((d) => new Date(d.date + "T12:00:00").getDay() === w);
      if (same.length) byWeekday[DAYS[w]] = { avgWithdrawn: avg(same, tid, "withdrawn"), avgTx: avg(same, tid, "tx"), n: same.length };
    }
    stats[tid] = {
      days: full.length,
      avgTx7: avg(last7, tid, "tx"), avgWithdrawn7: avg(last7, tid, "withdrawn"),
      avgTx28: avg(full, tid, "tx"), avgWithdrawn28: avg(full, tid, "withdrawn"),
      byWeekday
    };
  }
  for (const d of days) {
    const row = {};
    for (const tid of rawFor) {
      const e = (d.terminals || {})[tid];
      if (e) row[tid] = { tx: e.tx || 0, withdrawn: e.withdrawn || 0, loadedEst: e.loadedEst || 0, lastBalance: e.lastBalance ?? null };
    }
    if (Object.keys(row).length) daily[d.date + (d.date === today ? " (היום, חלקי)" : "")] = row;
  }
  const iso = (ms) => (Number(ms) ? new Date(Number(ms)).toLocaleString("he-IL") : null);
  const now = new Date();
  return {
    now: `${now.toLocaleString("he-IL")} יום ${DAYS[now.getDay()]}`,
    terminals: visible.map((t) => ({
      id: String(t.id), name: t.name || "", balance: Number(t.balance) || 0,
      txToday: Number(t.txSinceMidnight) || 0,
      lastTxAt: iso(t.lastTxAt), lastCommAt: iso(t.lastCommAt),
      targetK: hasConfiguredTargetK(t) ? Number(t.baseTargetK) : null,
      sector: t.sector || null, address: t.address || null,
      note: String(t.notes || "").slice(0, 200) || null
    })),
    stats,
    daily,
    dailyNote: rawFor.size < visible.length ? "daily כולל רק מסופים שהוזכרו בשאלה; לשאר יש stats" : undefined,
    routeDays: [...new Set(routeDays)].sort().map((d) => `${d} (${DAYS[d]})`),
    nextVisits: aiNextVisits(),
    rules: activeRules,
    refills: refills.map((r) => ({ terminal: r.terminalName, amount: r.amount, balanceBefore: r.balanceBefore, at: iso(r.at), by: r.byName || undefined })),
    faultCodes: FAULT_CODES.map(([code, text]) => ({ code, text }))
  };
}

function aiAppend(role, text, isErr) {
  const log = document.getElementById("aiLog");
  const div = document.createElement("div");
  div.className = "ai-msg " + (role === "user" ? "ai-user" : "ai-bot") + (isErr ? " ai-err" : "");
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  return div;
}

async function askAi(question) {
  question = String(question || "").trim().slice(0, 600);
  if (!AI_ENABLED) { showToast("העוזר החכם יופעל בקרוב ✨"); return; }
  if (!question || aiBusy || !currentUser || !dataUid) return;
  aiBusy = true;
  const sendBtn = document.getElementById("aiSendBtn");
  sendBtn.disabled = true;
  document.getElementById("aiExamples").classList.add("hidden");
  aiAppend("user", question);
  const pending = aiAppend("assistant", "חושב... 🤔");
  try {
    const context = await buildAiContext(question);
    const token = await currentUser.getIdToken();
    const res = await fetch(AI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ question, distUid: dataUid, history: aiHistory.slice(-8), context })
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || "העוזר לא זמין כרגע, נסה שוב.");
    pending.textContent = out.answer;
    aiHistory.push({ role: "user", content: question }, { role: "assistant", content: out.answer });
  } catch (err) {
    pending.classList.add("ai-err");
    pending.textContent = navigator.onLine === false ? "אין חיבור לאינטרנט." : (err && err.message) || "העוזר לא זמין כרגע.";
  } finally {
    aiBusy = false;
    sendBtn.disabled = false;
  }
}

document.getElementById("toggleAiBtn").addEventListener("click", () => {
  toggleSheet("aiPanel");
  if (AI_ENABLED) setTimeout(() => document.getElementById("aiInput").focus(), 50);
});
document.getElementById("aiForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = document.getElementById("aiInput");
  const q = input.value;
  input.value = "";
  askAi(q);
});
document.getElementById("aiInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    document.getElementById("aiForm").requestSubmit();
  }
});
document.getElementById("aiExamples").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const text = b.textContent;
  if (!AI_ENABLED) { showToast("העוזר החכם יופעל בקרוב ✨"); return; }
  if (text.endsWith(" ")) { // שאלה שצריך להשלים (שם מסוף)
    const input = document.getElementById("aiInput");
    input.value = text;
    input.focus();
    return;
  }
  askAi(text);
});
document.getElementById("aiClearBtn").addEventListener("click", () => {
  aiHistory = [];
  document.getElementById("aiLog").innerHTML = "";
  document.getElementById("aiExamples").classList.remove("hidden");
});

// ---------- מיקום וניווט למסוף ----------
function hasLocation(t) {
  return Boolean(t && ((Number.isFinite(t.lat) && Number.isFinite(t.lng)) || String(t.address || "").trim()));
}
function navDestination(t) {
  if (Number.isFinite(t.lat) && Number.isFinite(t.lng)) return { ll: `${t.lat},${t.lng}` };
  return { q: String(t.address || "").trim() };
}
let navTerminalId = null;
let locDraft = null; // { address, lat, lng, accuracy }

window.navTerminal = function (id) {
  const t = currentTerminals.find((x) => x.id === id);
  if (!t) return;
  if (!hasLocation(t)) { window.editLocation(id); return; }
  navTerminalId = id;
  const where = Number.isFinite(t.lat) ? "מיקום מדויק" : String(t.address);
  document.getElementById("navTarget").textContent = `${t.name || id} · ${where}`;
  showPlacePhoto(id, "navPhoto");
  openSheet("navPanel");
};
function openNav(app) {
  const t = currentTerminals.find((x) => x.id === navTerminalId);
  if (!t) return;
  const d = navDestination(t);
  const url = app === "waze"
    ? (d.ll ? `https://waze.com/ul?ll=${d.ll}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(d.q)}&navigate=yes`)
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(d.ll || d.q)}`;
  closeSheets();
  window.open(url, "_blank", "noopener");
}
document.getElementById("navWazeBtn").addEventListener("click", () => openNav("waze"));
document.getElementById("navGoogleBtn").addEventListener("click", () => openNav("google"));
document.getElementById("navEditBtn").addEventListener("click", () => window.editLocation(navTerminalId));

function renderLocCoords() {
  const el = document.getElementById("locCoords");
  el.textContent = locDraft && Number.isFinite(locDraft.lat)
    ? `📍 מיקום מדויק נשמר: ${locDraft.lat.toFixed(5)}, ${locDraft.lng.toFixed(5)}${locDraft.accuracy ? ` (דיוק כ-${Math.round(locDraft.accuracy)} מ')` : ""}`
    : "אין מיקום מדויק שמור.";
}
window.editLocation = function (id) {
  const t = currentTerminals.find((x) => x.id === id);
  if (!t) return;
  navTerminalId = id;
  locDraft = { address: String(t.address || ""), lat: Number.isFinite(t.lat) ? t.lat : null, lng: Number.isFinite(t.lng) ? t.lng : null, accuracy: null };
  document.getElementById("locTerminalName").textContent = `${t.name || id} (מזהה ${id})`;
  document.getElementById("locAddressInput").value = locDraft.address;
  resetLocBtn();
  renderLocCoords();
  showPlacePhoto(id, "locPhoto");
  openSheet("locationPanel");
};
const LOC_BTN_TEXT = "📡 שמור את המיקום המדויק שלי עכשיו";
function resetLocBtn() {
  const btn = document.getElementById("locHereBtn");
  btn.disabled = false;
  btn.textContent = LOC_BTN_TEXT;
}
// האיתור נשמר מיד ולמסוף שעליו לחצו, גם אם בינתיים סגרו את החלון או פתחו מסוף אחר
document.getElementById("locHereBtn").addEventListener("click", () => {
  if (!navTerminalId || !guardWrite()) return;
  if (!navigator.geolocation) { alert("הדפדפן לא תומך באיתור מיקום."); return; }
  const id = navTerminalId;
  const draft = locDraft;
  const btn = document.getElementById("locHereBtn");
  btn.disabled = true;
  btn.textContent = "מאתר ושומר...";
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const lat = Number(pos.coords.latitude.toFixed(6));
    const lng = Number(pos.coords.longitude.toFixed(6));
    const data = { lat, lng, locationAt: Date.now() };
    const typed = locDraft === draft ? document.getElementById("locAddressInput").value.trim().slice(0, 200) : "";
    if (typed) data.address = typed;
    const ok = await saveLocation(id, data);
    if (ok) Object.assign(draft, { lat, lng, accuracy: pos.coords.accuracy });
    if (locDraft !== draft) return; // נפתח מסוף אחר בינתיים
    resetLocBtn();
    renderLocCoords();
  }, (err) => {
    if (locDraft === draft) resetLocBtn();
    const t = currentTerminals.find((x) => x.id === id);
    alert(`המיקום של ${(t && t.name) || id} לא נשמר. ` + (err && err.code === 1
      ? "אין הרשאת מיקום. אפשר אותה בהגדרות הדפדפן/הטלפון לאתר הזה ונסה שוב."
      : "לא הצלחנו לאתר מיקום. נסה שוב במקום פתוח."));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});
async function saveLocation(id, data) {
  if (!id || !guardWrite()) return false;
  const t = currentTerminals.find((x) => x.id === id);
  const name = (t && t.name) || id;
  const write = db.collection("distributors").doc(dataUid).collection("terminals").doc(id).update(data).then(() => "saved");
  try {
    // בלי קליטה הכתיבה נשמרת בטלפון וממתינה לחיבור, ולכן לא מחכים לה בלי סוף
    const res = await Promise.race([write, new Promise((ok) => setTimeout(() => ok("waiting"), 4000))]);
    showToast(res === "saved" ? `המיקום של ${name} נשמר ✓` : `אין קליטה. המיקום של ${name} שמור בטלפון ויישלח כשתחזור הקליטה.`);
    if (res === "waiting") write.catch((err) => alert(`שמירת המיקום של ${name} נכשלה: ` + errorHe(err, err && err.message)));
    return true;
  } catch (err) {
    alert(`שמירת המיקום של ${name} נכשלה: ` + errorHe(err, err && err.message));
    return false;
  }
}
document.getElementById("locSaveBtn").addEventListener("click", async () => {
  const address = document.getElementById("locAddressInput").value.trim().slice(0, 200);
  if (!address && !Number.isFinite(locDraft.lat)) { alert("הזן כתובת, או לחץ על 📡 כדי לשמור מיקום מדויק."); return; }
  const draft = locDraft;
  if (await saveLocation(navTerminalId, { address: address || null, locationAt: Date.now() }) && locDraft === draft) closeSheets();
});
document.getElementById("locClearBtn").addEventListener("click", async () => {
  if (!confirm("למחוק את המיקום של המסוף?")) return;
  const draft = locDraft;
  if (await saveLocation(navTerminalId, { address: null, lat: null, lng: null, locationAt: Date.now() }) && locDraft === draft) closeSheets();
});

// ---------- תמונה של מקום המסוף ----------
// נשמרת דחוסה (JPEG ~1024px) במסמך נפרד, כדי שרשימת המסופים לא תיטען כבדה
const PHOTO_MAX_SIDE = 1024;
const PHOTO_MAX_CHARS = 300000;
const photoCache = new Map(); // tid -> dataUrl | null

function photoRef(tid) {
  return db.collection("distributors").doc(dataUid).collection("photos").doc(String(tid));
}
async function loadPlacePhoto(tid) {
  if (photoCache.has(tid)) return photoCache.get(tid);
  const t = currentTerminals.find((x) => x.id === tid);
  if (!t || !t.photoAt) return null;
  try {
    const snap = await photoRef(tid).get();
    const data = snap.exists ? String(snap.data().data || "") : "";
    const url = data.startsWith("data:image/jpeg;base64,") ? data : null;
    photoCache.set(tid, url);
    return url;
  } catch (err) {
    console.warn("photo load:", err && err.message);
    return null;
  }
}
async function showPlacePhoto(tid, imgId) {
  const img = document.getElementById(imgId);
  img.classList.add("hidden");
  img.classList.remove("zoomed");
  img.removeAttribute("src");
  if (imgId === "locPhoto") renderPhotoControls(false);
  const url = await loadPlacePhoto(tid);
  if (navTerminalId !== tid) return; // נפתח מסוף אחר בינתיים
  if (url) {
    img.src = url;
    img.classList.remove("hidden");
  }
  if (imgId === "locPhoto") renderPhotoControls(Boolean(url));
}
function renderPhotoControls(hasPhoto) {
  document.getElementById("locPhotoBtnText").textContent = hasPhoto ? "החלף תמונה" : "צלם תמונה";
  document.getElementById("locPhotoDeleteBtn").classList.toggle("hidden", !hasPhoto);
  document.getElementById("locPhotoStatus").textContent = "";
}
for (const id of ["locPhoto", "navPhoto"]) {
  document.getElementById(id).addEventListener("click", (e) => e.currentTarget.classList.toggle("zoomed"));
}

function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); // data: מותר ב-CSP (blob: לא)
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      let quality = 0.72;
      let data = canvas.toDataURL("image/jpeg", quality);
      while (data.length > PHOTO_MAX_CHARS && quality > 0.3) {
        quality -= 0.12;
        data = canvas.toDataURL("image/jpeg", quality);
      }
      if (data.length > PHOTO_MAX_CHARS) reject(new Error("התמונה גדולה מדי"));
      else resolve(data);
    };
    img.onerror = () => reject(new Error("לא ניתן לקרוא את התמונה"));
    reader.onload = () => { img.src = reader.result; };
    reader.onerror = () => reject(new Error("לא ניתן לקרוא את הקובץ"));
    reader.readAsDataURL(file);
  });
}

async function onPlacePhotoPicked(e) {
  const input = e.currentTarget;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file || !navTerminalId || !guardWrite()) return;
  const tid = navTerminalId;
  const status = document.getElementById("locPhotoStatus");
  status.textContent = "מכין ושומר את התמונה...";
  try {
    const data = await compressPhoto(file);
    const now = Date.now();
    const batch = db.batch();
    batch.set(photoRef(tid), { data, updatedAt: now, byUid: currentUser.uid });
    batch.update(db.collection("distributors").doc(dataUid).collection("terminals").doc(tid), { photoAt: now });
    await batch.commit();
    photoCache.set(tid, data);
    const img = document.getElementById("locPhoto");
    img.src = data;
    img.classList.remove("hidden");
    renderPhotoControls(true);
    showToast("התמונה נשמרה ✓");
  } catch (err) {
    status.textContent = "שמירת התמונה נכשלה: " + errorHe(err, err && err.message);
  }
}
// צילום במצלמה או בחירה מהגלריה - אותו טיפול
document.getElementById("locPhotoInput").addEventListener("change", onPlacePhotoPicked);
document.getElementById("locPhotoGalleryInput").addEventListener("change", onPlacePhotoPicked);
document.getElementById("locPhotoDeleteBtn").addEventListener("click", async () => {
  if (!navTerminalId || !guardWrite() || !confirm("למחוק את התמונה של המסוף?")) return;
  const tid = navTerminalId;
  try {
    const batch = db.batch();
    batch.delete(photoRef(tid));
    batch.update(db.collection("distributors").doc(dataUid).collection("terminals").doc(tid), { photoAt: null });
    await batch.commit();
    photoCache.set(tid, null);
    document.getElementById("locPhoto").classList.add("hidden");
    renderPhotoControls(false);
    showToast("התמונה נמחקה");
  } catch (err) {
    document.getElementById("locPhotoStatus").textContent = "המחיקה נכשלה: " + errorHe(err, err && err.message);
  }
});

// ---------- חבר מביא חבר ----------
function referralLink() {
  return dataUid ? `${SITE_URL}?ref=${encodeURIComponent(dataUid)}` : "";
}
function updateReferralStats(profile = {}) {
  const el = document.getElementById("referralStats");
  if (!el) return;
  const n = Number(profile.referralCount) || 0;
  el.textContent = n
    ? `🎉 ${n} חברים הצטרפו ושילמו דרך הקישור שלך - קיבלת ${n} חודשי מתנה.`
    : "עדיין לא הצטרף אף חבר דרך הקישור שלך.";
}
document.getElementById("toggleReferralBtn").addEventListener("click", () => {
  document.getElementById("referralLinkInput").value = referralLink();
  toggleSheet("referralPanel");
});
document.getElementById("copyReferralBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(referralLink());
    showToast("הקישור הועתק ✓");
  } catch (e) {
    document.getElementById("referralLinkInput").select();
    showToast("סמן והעתק את הקישור");
  }
});
document.getElementById("shareReferralBtn").addEventListener("click", () => {
  const text = "היי, אני עובד עם מערכת לניהול קו כספומטים שמתחברת לכספונט: מחשבת כמה להטעין בכל מסוף ושולחת התראות בוואטסאפ. "
    + "נרשמים דרך הקישור שלי ומקבלים חודש ניסיון חינם, ועוד חודש מתנה אחרי התשלום הראשון:\n" + referralLink();
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
});

document.getElementById("toggleDriversBtn").addEventListener("click", () => {
  toggleSheet("driversPanel");
  loadDrivers().catch(() => {});
});

// ---------- תשלומים לבעלי העסקים (המפיץ בלבד) ----------
// settings/owner_pay.fees: { tid: { kind: "fixed"|"perTx", rate, owner, phone } } - ההסכם עם בעל העסק
// ownerPayments/{YYYY-MM_tid}: תשלום לחודש; ownerReceipts/{id}: קבלה (תמונה דחוסה או PDF כ-data URL)
const OWNER_PAY_METHODS = { cash: "מזומן", transfer: "העברה בנקאית", check: "צ'ק", bit: "ביט", paybox: "פייבוקס", other: "אחר" };
const RECEIPT_MAX_CHARS = 900000;
let ownerFees = {};
let ownerPayMonth = ""; // החודש שנערך כרגע
let ownerPayFrom = "";
let ownerPayTo = "";
let ownerPayRows = [];
let ownerPayEdit = null; // { tid, receipt: { data, name, type } | null, receiptChanged }

function ownerPayRef() {
  return db.collection("distributors").doc(dataUid);
}
function monthLabelHe(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("he-IL", { month: "long", year: "numeric" });
}
// תדירות התשלום לכל מסוף (בחודשים): כל מסוף והתקופה שלו
const OWNER_PAY_FREQ = { 1: "חודשי", 2: "כל חודשיים", 3: "רבעוני", 6: "חצי שנתי", 12: "שנתי" };
const OWNER_PAY_PER = { 1: "לחודש", 2: "לחודשיים", 3: "לרבעון", 6: "לחצי שנה", 12: "לשנה" };
function feeFreq(f) {
  const n = Number(f && f.freq);
  return OWNER_PAY_FREQ[n] ? n : 1;
}
const ymIdx = (ym) => { const [y, m] = ym.split("-").map(Number); return y * 12 + (m - 1); };
const idxYm = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
function shortMonthHe(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("he-IL", { month: "short", year: "numeric" });
}
function periodLabel(start, n) {
  return n === 1 ? monthLabelHe(start) : `${shortMonthHe(start)} – ${shortMonthHe(idxYm(ymIdx(start) + n - 1))}`;
}
// תחילת התקופה שחודש ym נופל בה, לפי תחילת ההסכם ותדירות התשלום
function periodStartOf(start, n, ym) {
  const s0 = ymIdx(start);
  return idxYm(s0 + Math.floor((ymIdx(ym) - s0) / n) * n);
}
function feeText(f, tx) {
  if (!f || !(Number(f.rate) > 0)) return "לא הוגדר הסכם";
  const n = feeFreq(f);
  return (f.kind === "perTx"
    ? `₪${formatAmountILS(Number(f.rate))} לעסקה × ${formatAmountILS(tx)}${n > 1 ? ` · ${OWNER_PAY_FREQ[n]}` : ""}`
    : `₪${formatAmountILS(Number(f.rate))} ${OWNER_PAY_PER[n]}`)
    + (feeVatType(f) === "licensed" ? ` + מע"מ ${OWNER_VAT_PCT}%` : "");
}
// מע"מ: בעל עסק "עוסק מורשה" מוציא חשבונית מס - משלמים לו את הסכום + מע"מ, והמפיץ (עוסק מורשה) מקזז אותו
const OWNER_VAT_PCT = 18;
const OWNER_VAT_TYPES = { licensed: "עוסק מורשה", exempt: "עוסק פטור", none: "ללא קבלה" };
function feeVatType(f) {
  return f && OWNER_VAT_TYPES[f.vat] ? f.vat : "exempt";
}
function vatOf(f, base) {
  return feeVatType(f) === "licensed" ? Math.round(base * OWNER_VAT_PCT / 100) : 0;
}
// המע"מ שבתוך תשלום ששולם לעוסק מורשה
function vatInPaid(f, amount) {
  return feeVatType(f) === "licensed" ? Math.round(amount * OWNER_VAT_PCT / (100 + OWNER_VAT_PCT)) : 0;
}
function feeDue(f, tx) {
  if (!f || !(Number(f.rate) > 0)) return 0;
  return Math.round(f.kind === "perTx" ? Number(f.rate) * tx : Number(f.rate));
}

function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while ((y < ty || (y === ty && m <= tm)) && out.length < 36) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

async function loadOwnerPayments() {
  const out = document.getElementById("ownerPayOutput");
  const fromInput = document.getElementById("ownerPayFrom");
  const toInput = document.getElementById("ownerPayMonth");
  const curMonth = localIsoDate(new Date()).slice(0, 7);
  if (!toInput.value) toInput.value = curMonth;
  if (!fromInput.value || fromInput.value > toInput.value) fromInput.value = toInput.value;
  ownerPayFrom = fromInput.value;
  ownerPayTo = toInput.value;
  const months = monthsBetween(ownerPayFrom, ownerPayTo);
  out.innerHTML = '<p class="status-note">טוען...</p>';
  try {
    const ref = ownerPayRef();
    const [feesSnap, paySnap, days] = await Promise.all([
      ref.collection("settings").doc("owner_pay").get(),
      ref.collection("ownerPayments").where("month", ">=", idxYm(ymIdx(ownerPayFrom) - 12)).where("month", "<=", ownerPayTo).get(),
      loadHistoryDays(false).catch(() => new Map())
    ]);
    ownerFees = (feesSnap.exists && feesSnap.data().fees) || {};
    const paid = {}; // tid -> תחילת תקופה -> תשלום
    paySnap.docs.forEach((d) => { const v = d.data(); (paid[String(v.tid)] = paid[String(v.tid)] || {})[v.month] = v; });
    // עסקאות לפי מסוף וחודש, והחודש הראשון שיש עליו נתונים (מהדוחות שהועלו + מה שהסנכרון אוסף)
    const tx = {};
    const firstMonth = {};
    [...days.keys()].sort().forEach((date) => {
      const mo = date.slice(0, 7);
      Object.entries(days.get(date) || {}).forEach(([tid, v]) => {
        if (!firstMonth[tid]) firstMonth[tid] = mo;
        const key = `${tid}|${mo}`;
        tx[key] = (tx[key] || 0) + (Number(v && v.tx) || 0);
      });
    });
    const A = ymIdx(ownerPayFrom);
    const Bw = ymIdx(ownerPayTo);
    const cur = ymIdx(curMonth);
    ownerPayRows = currentTerminals.map((t) => {
      const tid = String(t.id);
      const f = ownerFees[tid] || null;
      const n = feeFreq(f);
      const arrears = Boolean(f && f.timing === "arrears");
      // תחילת ההסכם: מה שנקבע במסוף; אחרת החודש הראשון שהמסוף מופיע בנתונים
      const defStart = firstMonth[tid] || curMonth;
      const start = f && /^\d{4}-\d{2}$/.test(f.start || "") ? f.start : defStart;
      const s0 = ymIdx(start);
      // מועד התשלום של תקופה: מראש = בחודש הראשון שלה; בדיעבד = בחודש שאחרי סוף התקופה
      const dueIdx = (p) => (arrears ? p + n : p);
      const mkPeriod = (p) => {
        let n2 = 0;
        for (let i = p; i < p + n && i <= cur; i++) n2 += tx[`${tid}|${idxYm(i)}`] || 0;
        const mo = idxYm(p);
        const d = dueIdx(p);
        return { month: mo, n, label: periodLabel(mo, n), dueMonth: idxYm(d), future: d > cur, tx: n2, base: feeDue(f, n2), vat: vatOf(f, feeDue(f, n2)), due: feeDue(f, n2) + vatOf(f, feeDue(f, n2)),
          pay: (paid[tid] || {})[mo] || null, noData: n2 === 0, current: cur >= p && cur < p + n };
      };
      // התקופות שמועד התשלום שלהן נופל בחודשים שנבחרו
      const ms = [];
      let p = s0 + Math.max(0, Math.ceil((A - dueIdx(s0)) / n)) * n;
      for (; dueIdx(p) <= Bw; p += n) if (dueIdx(p) >= A) ms.push(mkPeriod(p));
      const next = mkPeriod(p); // התשלום הבא אחרי החודשים שנבחרו
      return {
        t, tid, f, defStart, start, arrears, months: ms, next,
        tx: ms.reduce((a2, x) => a2 + x.tx, 0),
        due: ms.reduce((a2, x) => a2 + x.due, 0),
        paid: ms.reduce((a2, x) => a2 + (x.pay ? Number(x.pay.amount) || 0 : 0), 0),
        pay: ms.length === 1 ? ms[0].pay : null
      };
    });
    renderOwnerPayments();
  } catch (err) {
    out.textContent = errorHe(err, "טעינת התשלומים נכשלה");
  }
}

function ownerPayStatus(p, due) {
  return p
    ? `<span class="op-paid">✓ שולם ₪${formatAmountILS(Number(p.amount) || 0)}</span><br><span class="plan-sub">${new Date(Number(p.paidAt)).toLocaleDateString("he-IL")} · ${escapeHtml(OWNER_PAY_METHODS[p.method] || "")}${p.receiptId ? " · 📎" : ""}</span>`
    : due > 0 ? '<span class="op-open">לא שולם</span>' : '<span class="plan-sub">—</span>';
}

function renderOwnerPayments() {
  const out = document.getElementById("ownerPayOutput");
  const single = ownerPayFrom === ownerPayTo;
  const total = ownerPayRows.reduce((s, r) => s + r.due, 0);
  const paidSum = ownerPayRows.reduce((s, r) => s + r.paid, 0);
  const open = ownerPayRows.filter((r) => r.due - r.paid > 0).length;
  const curMonth = localIsoDate(new Date()).slice(0, 7);
  const period = single ? `ב${monthLabelHe(ownerPayFrom)}` : `${monthLabelHe(ownerPayFrom)} – ${monthLabelHe(ownerPayTo)}`;
  let table;
  if (single) {
    const body = ownerPayRows.map((r) => `<tr class="op-row" data-tid="${escapeAttr(r.tid)}" data-month="${escapeAttr(r.months[0] ? r.months[0].month : r.next.month)}" role="button" tabindex="0">
      <td><b>${escapeHtml(r.t.name || r.tid)}</b><br><span class="plan-sub">${escapeHtml(OWNER_PAY_FREQ[feeFreq(r.f)])}${r.arrears ? " · בדיעבד" : " · מראש"}${r.f && r.f.owner ? " · " + escapeHtml(r.f.owner) : ""}</span></td>
      <td><span class="plan-sub">${escapeHtml(feeText(r.f, r.tx))}</span>${r.months[0] && (r.months[0].n > 1 || r.arrears) ? `<br><span class="plan-sub">תקופה: ${escapeHtml(r.months[0].label)}</span>` : ""}<br><b>${r.due ? "₪" + formatAmountILS(r.due) : "—"}</b></td>
      <td>${r.months.length ? ownerPayStatus(r.pay, r.due) : r.f && Number(r.f.rate) > 0 ? `<span class="plan-sub">התשלום הבא: ${escapeHtml(shortMonthHe(r.next.dueMonth))}<br>(${escapeHtml(r.next.label)})</span>` : '<span class="plan-sub">—</span>'}</td>
    </tr>`).join("");
    table = `<tr><th>מסוף</th><th>לתשלום</th><th>סטטוס</th></tr>${body}`;
  } else {
    const body = ownerPayRows.map((r) => {
      const rem = Math.max(0, r.due - r.paid);
      const lines = r.months.map((x) => `<button type="button" class="op-month" data-tid="${escapeAttr(r.tid)}" data-month="${x.month}">
          <span>${escapeHtml(x.label)}<br><span class="plan-sub">לתשלום ב${escapeHtml(shortMonthHe(x.dueMonth))}${x.future ? " (עתידי)" : ""}${r.f && r.f.kind === "perTx" ? ` · ${formatAmountILS(x.tx)} עסקאות` : ""}</span></span>
          <span>${x.due ? "₪" + formatAmountILS(x.due) : "—"}</span>
          <span>${x.pay ? `<span class="op-paid">✓ ₪${formatAmountILS(Number(x.pay.amount) || 0)}${x.pay.receiptId ? " 📎" : ""}</span>` : x.due > 0 ? '<span class="op-open">לא שולם</span>' : ""}</span>
        </button>`).join("");
      return `<tr><td colspan="4" class="op-cell">
        <details class="op-details">
          <summary class="op-sum">
            <span><b>${escapeHtml(r.t.name || r.tid)}</b><br><span class="plan-sub">${escapeHtml(OWNER_PAY_FREQ[feeFreq(r.f)])}${r.arrears ? " · בדיעבד" : " · מראש"}${r.f && r.f.owner ? " · " + escapeHtml(r.f.owner) : ""}</span></span>
            <span>₪${formatAmountILS(r.due)}</span>
            <span>₪${formatAmountILS(r.paid)}</span>
            <span class="${rem > 0 ? "op-open" : "op-paid"}">${rem > 0 ? "₪" + formatAmountILS(rem) : "✓"}</span>
          </summary>
          <div class="op-months">${lines}</div>
        </details>
      </td></tr>`;
    }).join("");
    table = `<tr><th colspan="4" class="op-cell"><div class="op-sum op-sum-head"><span>מסוף</span><span>לתשלום</span><span>שולם</span><span>יתרה</span></div></th></tr>${body}`;
  }
  const perTx = ownerPayRows.filter((r) => r.f && r.f.kind === "perTx");
  const vatDue = ownerPayRows.reduce((a, r) => a + r.months.reduce((b, x) => b + (x.vat || 0), 0), 0);
  const vatPaid = ownerPayRows.reduce((a, r) => a + r.months.reduce((b, x) => b + (x.pay ? vatInPaid(r.f, Number(x.pay.amount) || 0) : 0), 0), 0);
  out.innerHTML = `
    <div class="det-kpis">
      <div><span>לתשלום ${escapeHtml(period)}</span><b>₪${formatAmountILS(total)}</b></div>
      <div><span>שולם</span><b>₪${formatAmountILS(paidSum)}</b></div>
      <div><span>נשאר לשלם</span><b>₪${formatAmountILS(Math.max(0, total - paidSum))}</b></div>
      <div><span>מסופים עם יתרה</span><b>${open}</b></div>
      ${vatDue || vatPaid ? `<div><span>מע"מ בתשלומים (עוסקים מורשים)</span><b>₪${formatAmountILS(vatDue)}</b></div>
      <div><span>מע"מ לקיזוז - ממה ששולם</span><b>₪${formatAmountILS(vatPaid)}</b></div>` : ""}
    </div>
    ${ownerPayTo >= curMonth && perTx.length ? '<p class="rep-hint">⚠️ התקופה הנוכחית עוד לא נגמרה - הסכום לפי עסקאות יגדל עד סוף התקופה.</p>' : ""}
    <p class="rep-hint">לכל מסוף התדירות שלו (חודשי / רבעוני / חצי שנתי / שנתי). מוצגים התשלומים שמועד התשלום שלהם נופל בחודשים שנבחרו: מראש = בתחילת התקופה, בדיעבד = בחודש שאחרי סוף התקופה.</p>
    ${perTx.some((r) => r.months.some((x) => x.noData && x.month < curMonth)) ? '<p class="rep-hint">💡 בחודש שאין עליו נתוני עסקאות הסכום לפי עסקאות יוצא 0. אפשר להעלות את דוח החודש בדוחות ← העלאת דוחות עבר.</p>' : ""}
    <div class="plan-wrap"><table class="report-table op-table">${table}</table></div>
    <p class="rep-hint">${single ? "לחץ על מסוף כדי להגדיר את ההסכם עם בעל העסק ולרשום תשלום עם קבלה." : "לחץ על מסוף לפירוט לפי תקופה, ועל תקופה כדי לרשום עליה תשלום."}</p>`;
}

function openOwnerPayEdit(tid, month) {
  const row = ownerPayRows.find((x) => x.tid === String(tid));
  if (!row) return;
  // גם מסוף שאין לו תשלום בחודשים שנבחרו (למשל הסכם שמתחיל בעתיד) נפתח - לתשלום הבא שלו
  const m = row.months.find((x) => x.month === month) || (row.next.month === month ? row.next : null)
    || row.months[row.months.length - 1] || row.next;
  ownerPayMonth = m.month;
  const r = { ...row, tx: m.tx, due: m.due, pay: m.pay };
  const f = r.f || {};
  const p = r.pay || {};
  document.getElementById("opEditTitle").textContent = `💰 ${r.t.name || r.tid} · ${m.label}`;
  ownerPayEdit = { tid: r.tid, receipt: null, receiptChanged: false, receiptId: p.receiptId || null, defStart: row.defStart };
  document.getElementById("opFreq").value = String(feeFreq(f));
  document.getElementById("opStart").value = row.start;
  document.getElementById("opTiming").value = row.arrears ? "arrears" : "advance";
  document.getElementById("opVat").value = feeVatType(f);
  document.getElementById("opOwner").value = f.owner || "";
  document.getElementById("opPhone").value = f.phone || "";
  document.getElementById("opKind").value = f.kind === "perTx" ? "perTx" : "fixed";
  document.getElementById("opRate").value = Number(f.rate) > 0 ? String(f.rate) : "";
  document.getElementById("opTxNote").textContent = `תקופה ${m.label} · מועד תשלום: ${shortMonthHe(m.dueMonth)} · עסקאות לפי הנתונים: ${formatAmountILS(r.tx)}`;
  document.getElementById("opPaid").checked = Boolean(r.pay);
  document.getElementById("opAmount").value = r.pay ? String(p.amount) : r.due ? String(r.due) : "";
  document.getElementById("opMethod").value = p.method || f.method || "cash";
  document.getElementById("opDate").value = r.pay ? localIsoDate(new Date(Number(p.paidAt))) : localIsoDate(new Date());
  document.getElementById("opRefNo").value = p.ref || "";
  document.getElementById("opNote").value = p.note || "";
  document.getElementById("opStatus").textContent = "";
  syncOwnerPayFields();
  renderReceiptBox(p.receiptId ? { pending: true, name: p.receiptName || "קבלה", type: p.receiptType || "" } : null);
  if (p.receiptId) {
    ownerPayRef().collection("ownerReceipts").doc(p.receiptId).get().then((snap) => {
      if (ownerPayEdit && ownerPayEdit.tid === r.tid && snap.exists && !ownerPayEdit.receiptChanged) {
        const d = snap.data();
        ownerPayEdit.receipt = { data: d.data, name: d.name, type: d.type };
        renderReceiptBox(ownerPayEdit.receipt);
      }
    }).catch(() => renderReceiptBox(null));
  }
  openSheet("ownerPayEditPanel");
}

function syncOwnerPayFields() {
  document.getElementById("opPayFields").classList.toggle("hidden", !document.getElementById("opPaid").checked);
  const kind = document.getElementById("opKind").value;
  const n = Number(document.getElementById("opFreq").value) || 1;
  document.getElementById("opRateLabel").textContent = (kind === "perTx" ? "₪ לכל עסקה" : `₪ ${OWNER_PAY_PER[n] || "לחודש"}`)
    + (document.getElementById("opVat").value === "licensed" ? ' (לפני מע"מ)' : "");
}

function renderReceiptBox(rc) {
  const box = document.getElementById("opReceiptBox");
  if (!rc) { box.innerHTML = '<span class="plan-sub">אין קבלה</span>'; return; }
  if (rc.pending) { box.innerHTML = `<span class="plan-sub">📎 טוען ${escapeHtml(rc.name)}...</span>`; return; }
  const isPdf = rc.type === "application/pdf";
  box.innerHTML = `${isPdf ? `<span>📄 ${escapeHtml(rc.name)}</span>` : `<img class="op-receipt-img" src="${escapeAttr(rc.data)}" alt="קבלה" />`}
    <div class="rep-row" style="margin-top:6px;">
      <a class="link-btn" href="${escapeAttr(rc.data)}" download="${escapeAttr(rc.name || "receipt")}">⬇️ הורד</a>
      <button type="button" class="link-btn" id="opReceiptDel">🗑️ הסר קבלה</button>
    </div>`;
  const img = box.querySelector(".op-receipt-img");
  if (img) img.addEventListener("click", () => img.classList.toggle("zoomed"));
  document.getElementById("opReceiptDel").addEventListener("click", () => {
    ownerPayEdit.receipt = null;
    ownerPayEdit.receiptChanged = true;
    renderReceiptBox(null);
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("לא ניתן לקרוא את הקובץ"));
    reader.readAsDataURL(file);
  });
}

function compressReceipt(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let quality = 0.8;
      let data = canvas.toDataURL("image/jpeg", quality);
      while (data.length > RECEIPT_MAX_CHARS && quality > 0.3) {
        quality -= 0.1;
        data = canvas.toDataURL("image/jpeg", quality);
      }
      if (data.length > RECEIPT_MAX_CHARS) reject(new Error("התמונה גדולה מדי"));
      else resolve(data);
    };
    img.onerror = () => reject(new Error("לא ניתן לקרוא את התמונה"));
    readFileAsDataUrl(file).then((d) => { img.src = d; }, reject);
  });
}

async function onReceiptPicked(e) {
  const input = e.currentTarget;
  const file = input.files && input.files[0];
  input.value = "";
  if (!file || !ownerPayEdit) return;
  const status = document.getElementById("opStatus");
  try {
    let rc;
    if (file.type === "application/pdf") {
      const data = await readFileAsDataUrl(file);
      if (data.length > RECEIPT_MAX_CHARS) throw new Error("קובץ ה-PDF גדול מדי (עד כ-650KB). אפשר לצלם את הקבלה במקום.");
      rc = { data, name: file.name.slice(0, 80), type: "application/pdf" };
    } else if (file.type.startsWith("image/")) {
      rc = { data: await compressReceipt(file), name: (file.name || "receipt").replace(/\.[^.]+$/, "").slice(0, 70) + ".jpg", type: "image/jpeg" };
    } else {
      throw new Error("אפשר להעלות תמונה או PDF");
    }
    ownerPayEdit.receipt = rc;
    ownerPayEdit.receiptChanged = true;
    renderReceiptBox(rc);
    if (!document.getElementById("opPaid").checked) {
      document.getElementById("opPaid").checked = true;
      syncOwnerPayFields();
    }
    status.textContent = "";
  } catch (err) {
    status.textContent = err.message || "הקובץ לא נטען";
  }
}

async function saveOwnerPayment() {
  if (!ownerPayEdit || !guardManage()) return;
  const status = document.getElementById("opStatus");
  const tid = ownerPayEdit.tid;
  const rate = Number(document.getElementById("opRate").value);
  const fee = {
    kind: document.getElementById("opKind").value === "perTx" ? "perTx" : "fixed",
    rate: Number.isFinite(rate) && rate > 0 ? Math.round(rate * 100) / 100 : 0,
    owner: document.getElementById("opOwner").value.trim().slice(0, 60),
    phone: document.getElementById("opPhone").value.trim().slice(0, 20),
    freq: Number(document.getElementById("opFreq").value) || 1,
    timing: document.getElementById("opTiming").value === "arrears" ? "arrears" : "advance",
    vat: OWNER_VAT_TYPES[document.getElementById("opVat").value] ? document.getElementById("opVat").value : "exempt",
    start: /^\d{4}-\d{2}$/.test(document.getElementById("opStart").value) ? document.getElementById("opStart").value : ownerPayEdit.defStart
  };
  // אם שונו התדירות או תחילת ההסכם - התשלום נרשם לתקופה החדשה שהחודש הזה נופל בה
  ownerPayMonth = ymIdx(ownerPayMonth) < ymIdx(fee.start) ? fee.start : periodStartOf(fee.start, fee.freq, ownerPayMonth);
  const isPaid = document.getElementById("opPaid").checked;
  const amount = Number(document.getElementById("opAmount").value);
  if (isPaid && (!Number.isFinite(amount) || amount <= 0)) { status.textContent = "יש להזין סכום ששולם"; return; }
  status.textContent = "שומר...";
  const ref = ownerPayRef();
  const payRef = ref.collection("ownerPayments").doc(`${ownerPayMonth}_${tid}`);
  try {
    ownerFees[tid] = fee;
    await ref.collection("settings").doc("owner_pay").set({ fees: { [tid]: fee }, updatedAt: Date.now() }, { merge: true });
    let receiptId = ownerPayEdit.receiptId;
    const oldReceipt = receiptId;
    if (ownerPayEdit.receiptChanged || !isPaid) {
      receiptId = null;
      if (isPaid && ownerPayEdit.receipt) {
        const doc = await ref.collection("ownerReceipts").add({ ...ownerPayEdit.receipt, createdAt: Date.now() });
        receiptId = doc.id;
      }
    }
    if (isPaid) {
      const data = {
        month: ownerPayMonth, tid, amount: Math.round(amount * 100) / 100,
        method: document.getElementById("opMethod").value,
        paidAt: new Date(document.getElementById("opDate").value + "T12:00:00").getTime() || Date.now(),
        ref: document.getElementById("opRefNo").value.trim().slice(0, 40),
        note: document.getElementById("opNote").value.trim().slice(0, 200),
        updatedAt: Date.now()
      };
      if (receiptId) Object.assign(data, { receiptId, receiptName: ownerPayEdit.receipt.name, receiptType: ownerPayEdit.receipt.type });
      await payRef.set(data);
    } else {
      await payRef.delete();
    }
    if (oldReceipt && oldReceipt !== receiptId) ref.collection("ownerReceipts").doc(oldReceipt).delete().catch(() => {});
    showToast(isPaid ? "✓ התשלום נשמר" : "✓ ההסכם נשמר");
    await loadOwnerPayments();
    openSheet("ownerPayPanel");
  } catch (err) {
    status.textContent = errorHe(err, "השמירה נכשלה");
  }
}

function exportOwnerPayments() {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [["תקופה", "מסוף", "מזהה", "בעל העסק", "טלפון", "סוג עוסק", "הסכם", "לפני מע\"מ", "מע\"מ", "לתשלום", "שולם", "מע\"מ לקיזוז", "תאריך תשלום", "סוג תשלום", "אסמכתא", "קבלה", "הערה"].map(q).join(",")];
  ownerPayRows.forEach((r) => {
    r.months.forEach((x) => {
      const p = x.pay;
      lines.push([x.label, r.t.name || r.tid, r.tid, r.f && r.f.owner, r.f && r.f.phone, OWNER_VAT_TYPES[feeVatType(r.f)], feeText(r.f, x.tx),
        x.base || "", x.vat || "", x.due || "",
        p ? p.amount : "", p ? vatInPaid(r.f, Number(p.amount) || 0) || "" : "", p ? new Date(Number(p.paidAt)).toLocaleDateString("he-IL") : "", p ? OWNER_PAY_METHODS[p.method] || "" : "",
        p ? p.ref : "", p && p.receiptId ? "יש" : "", p ? p.note : ""].map(q).join(","));
    });
  });
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `תשלומים-לבעלי-עסק-${ownerPayFrom === ownerPayTo ? ownerPayFrom : ownerPayFrom + "-עד-" + ownerPayTo}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.getElementById("toggleOwnerPayBtn").addEventListener("click", () => {
  if (!guardManage()) return;
  openSheet("ownerPayPanel");
  loadOwnerPayments();
});
document.getElementById("ownerPayMonth").addEventListener("change", () => {
  const from = document.getElementById("ownerPayFrom");
  const to = document.getElementById("ownerPayMonth");
  if (from.value > to.value) from.value = to.value;
  loadOwnerPayments();
});
document.getElementById("ownerPayFrom").addEventListener("change", () => {
  const from = document.getElementById("ownerPayFrom");
  const to = document.getElementById("ownerPayMonth");
  if (from.value > to.value) to.value = from.value;
  loadOwnerPayments();
});
document.querySelectorAll("[data-op-range]").forEach((b) => b.addEventListener("click", () => {
  const n = Number(b.getAttribute("data-op-range"));
  const d = new Date();
  const f = new Date(d.getFullYear(), d.getMonth() - (n - 1), 1);
  document.getElementById("ownerPayMonth").value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  document.getElementById("ownerPayFrom").value = `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}`;
  loadOwnerPayments();
}));

document.getElementById("ownerPayExportBtn").addEventListener("click", exportOwnerPayments);
document.getElementById("ownerPayOutput").addEventListener("click", (e) => {
  const row = e.target.closest(".op-row[data-tid], .op-month[data-tid]");
  if (row) openOwnerPayEdit(row.getAttribute("data-tid"), row.getAttribute("data-month"));
});
document.getElementById("ownerPayOutput").addEventListener("keydown", (e) => {
  const row = e.target.closest(".op-row[data-tid]");
  if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openOwnerPayEdit(row.getAttribute("data-tid"), row.getAttribute("data-month")); }
});
document.getElementById("opPaid").addEventListener("change", syncOwnerPayFields);
document.getElementById("opKind").addEventListener("change", syncOwnerPayFields);
document.getElementById("opFreq").addEventListener("change", syncOwnerPayFields);
document.getElementById("opVat").addEventListener("change", syncOwnerPayFields);
document.getElementById("opReceiptInput").addEventListener("change", onReceiptPicked);
document.getElementById("opSaveBtn").addEventListener("click", saveOwnerPayment);
document.getElementById("opBackBtn").addEventListener("click", () => openSheet("ownerPayPanel"));

// ---------- דוחות הטענה ----------

let lastReportRows = [];

// ---------- מגמות ותחזית (מההיסטוריה היומית שהמנוע אוסף) ----------

function localIsoDate(d) {
  return d.toLocaleDateString("en-CA"); // YYYY-MM-DD לפי שעון המכשיר
}

// כמה ימים צריכה להספיק הטענה בביקור הבא (עד הביקור שאחריו), לפי ימי הקו
function coverDaysForNextVisit() {
  const days = [...new Set(routeDays)].sort((a, b) => a - b);
  if (!days.length) return 2;
  const today = new Date().getDay();
  const after = (from) => {
    for (let i = 1; i <= 7; i++) if (days.includes((from + i) % 7)) return (from + i) % 7;
    return from;
  };
  const next = after(today);
  const following = after(next);
  return ((following - next + 7) % 7) || 7;
}

function trendOf(cur, prev) {
  if (!prev || prev <= 0) return { key: "new", label: "—", pct: null };
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct >= 15) return { key: "up", label: `▲ +${pct}%`, pct };
  if (pct <= -15) return { key: "down", label: `▼ ${pct}%`, pct };
  return { key: "flat", label: `● ${pct > 0 ? "+" : ""}${pct}%`, pct };
}

let lastTrends = [];

async function loadTrends() {
  const out = document.getElementById("trendsOutput");
  if (!dataUid) return;
  out.textContent = "טוען...";
  // מגמה: החודש האחרון מול 3 החודשים שלפניו (היסטוריה שהועלתה + מה שהסנכרון אוסף).
  // ימים בלי משיכות בכלל ביום שבו המסוף בדרך כלל עובד (תקלה / אין תקשורת) לא נכנסים לממוצע,
  // כדי שיומיים של תקלה לא יראו כמו ירידה
  let daysMap;
  try {
    daysMap = await loadHistoryDays(false);
  } catch (err) {
    out.textContent = errorHe(err, "טעינת המגמות נכשלה");
    return;
  }
  const today = localIsoDate(new Date());
  const dates = [...daysMap.keys()].filter((d) => d < today).sort();
  if (dates.length < 3) {
    out.innerHTML = `⏳ נאספים נתונים (${dates.length} ${dates.length === 1 ? "יום" : "ימים"} שלמים עד עכשיו).
      תחזית צריכה ויעד מומלץ יופיעו אחרי 3 ימים, והשוואת מגמה (עלייה/ירידה) אחרי שיהיו גם החודש האחרון וגם חודשים קודמים.`;
    lastTrends = [];
    return;
  }
  const lastDate = dates[dates.length - 1];
  const back = (n) => localIsoDate(new Date(Date.parse(lastDate + "T12:00:00") - n * 864e5));
  const recentFrom = back(29);   // 30 הימים האחרונים
  const baseFrom = back(119);    // 90 הימים שלפניהם
  const shortFrom = back(13);    // לצפי "יספיק לעוד" - שבועיים אחרונים
  const weekdayOf = (iso) => new Date(iso + "T12:00:00").getDay();
  const val = (d, tid, f) => Number(((daysMap.get(d) || {})[tid] || {})[f] || 0);
  let anyCompare = false;
  // היעד המומלץ: אותו חישוב כמו היעדים עצמם (צפי + מקדם ביטחון אישי), לא חישוב נפרד
  const plan = computePlan(daysMap, currentTerminals);
  const planRows = new Map((plan ? plan.rows : []).filter((r) => r.enough).map((r) => [String(r.t.id), r]));

  lastTrends = currentTerminals.map((t) => {
    const tid = String(t.id);
    const mine = dates.filter((d) => d >= baseFrom && (daysMap.get(d) || {})[tid]);
    const first = mine[0];
    const span = first ? dates.filter((d) => d >= first && d >= baseFrom && !((daysMap.get(d) || {})[tid] || {}).unreliable) : [];
    // יום תקלה: 0 משיכות ביום בשבוע שבו המסוף בדרך כלל עובד
    const byW = Array.from({ length: 7 }, () => []);
    span.forEach((d) => byW[weekdayOf(d)].push(val(d, tid, "withdrawn")));
    const med = byW.map((a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; });
    const good = span.filter((d) => !(val(d, tid, "withdrawn") === 0 && med[weekdayOf(d)] > 0));
    const avgOf = (arr, f) => (arr.length ? arr.reduce((s, d) => s + val(d, tid, f), 0) / arr.length : 0);
    const recent = good.filter((d) => d >= recentFrom);
    const base = good.filter((d) => d < recentFrom);
    const short = good.filter((d) => d >= shortFrom);
    const compare = recent.length >= 10 && base.length >= 20;
    if (compare) anyCompare = true;
    const curW = avgOf(short.length ? short : recent, "withdrawn");
    const curTx = avgOf(short.length ? short : recent, "tx");
    const trend = trendOf(avgOf(recent, "withdrawn"), compare ? avgOf(base, "withdrawn") : 0);
    const txTrend = trendOf(avgOf(recent, "tx"), compare ? avgOf(base, "tx") : 0);
    const outage = span.length - good.length;
    const balance = Number(t.balance || 0);
    const daysLeft = curW > 0 ? balance / curW : null;
    const visitDay = isOnRouteToday(t) ? Number(activeRules.refillDay) : nextVisitDayFor(t);
    const pr = planRows.get(tid);
    const rec = pr && pr.byDay[visitDay] ? { k: pr.byDay[visitDay].k, cover: pr.byDay[visitDay].cover, safety: pr.safety } : null;
    return { t, curW, curTx, trend, txTrend, daysLeft, rec, visitDay, outage, compare };
  }).sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999));

  const up = lastTrends.filter((x) => x.trend.key === "up").length;
  const down = lastTrends.filter((x) => x.trend.key === "down").length;
  const flat = lastTrends.filter((x) => x.trend.key === "flat").length;
  const rows = lastTrends.map((x) => {
    const dk = dayTargetK(x.t, x.visitDay);
    const current = dk !== null ? `${dk}K` : hasConfiguredTargetK(x.t) ? `${Number(x.t.baseTargetK)}K` : "לא הוגדר";
    const left = x.daysLeft === null ? "אין משיכות" : x.daysLeft < 1 ? "⚠️ לא יספיק ליום שלם" : `יספיק לעוד ~${x.daysLeft.toFixed(1)} ימים`;
    return `<div class="trend-row trend-${x.trend.key}" data-tid="${escapeAttr(x.t.id)}" role="button" tabindex="0" aria-label="פירוט ${escapeAttr(x.t.name || x.t.id)}">
      <div class="trend-top"><b>${escapeHtml(x.t.name || x.t.id)} <span class="det-more">פירוט ›</span></b>${x.compare ? `<span class="trend-badge">${x.trend.label}</span>` : `<span class="trend-badge">חדש - אין עדיין השוואה</span>`}</div>
      <div class="trend-meta">משיכות ₪${formatAmountILS(Math.round(x.curW))} ליום · ${Math.round(x.curTx)} עסקאות ליום${x.compare && x.txTrend.pct !== null ? ` (${x.txTrend.label})` : ""} · ${left}${x.outage ? ` · ${x.outage} ימי תקלה לא נספרו` : ""}</div>
      ${x.rec ? `<div class="trend-rec">🎯 יעד מומלץ ליום ${DAYS[x.visitDay]}: <b>${x.rec.k}K</b> <span>(מוגדר: ${current}${x.t.manualTarget ? " 🔒" : ""} · ל-${x.rec.cover} ${x.rec.cover === 1 ? "יום" : "ימים"} + מקדם ביטחון אישי ${Math.round(x.rec.safety * 100)}%)</span></div>` : ""}
    </div>`;
  }).join("");
  out.innerHTML = `
    <div class="trend-summary">${anyCompare
      ? `<span class="chip trend-up-chip">▲ ${up} בעלייה</span><span class="chip trend-down-chip">▼ ${down} בירידה</span><span class="chip">● ${flat} יציבים</span>`
      : `<span class="chip">השוואת מגמה תופיע כשיהיו נתונים גם על החודש האחרון וגם על 3 החודשים שלפניו</span>`}</div>
    ${rows}`;
}

// ---------- פירוט מסוף מתוך המגמות: נתונים, עליות/ירידות ומסקנות ----------
async function openTerminalDetail(tid) {
  const t = currentTerminals.find((x) => String(x.id) === String(tid));
  if (!t) return;
  const body = document.getElementById("terminalDetailBody");
  document.getElementById("terminalDetailTitle").textContent = `📈 ${t.name || tid}`;
  body.innerHTML = '<p class="status-note">טוען...</p>';
  openSheet("terminalDetailPanel");
  let daysMap;
  try {
    daysMap = await loadHistoryDays(false);
  } catch (err) {
    body.textContent = errorHe(err, "טעינת הנתונים נכשלה");
    return;
  }
  const id = String(tid);
  const today = localIsoDate(new Date());
  const dates = [...daysMap.keys()].filter((d) => d < today).sort();
  const first = dates.find((d) => (daysMap.get(d) || {})[id]);
  if (!first) {
    body.innerHTML = '<p class="status-note">אין עדיין נתונים על המסוף הזה. אפשר להעלות דוחות עבר בדוחות.</p>';
    return;
  }
  const mine = dates.filter((d) => d >= first);
  const lastDate = mine[mine.length - 1];
  const back = (n) => localIsoDate(new Date(Date.parse(lastDate + "T12:00:00") - n * 864e5));
  const val = (d, f) => Number(((daysMap.get(d) || {})[id] || {})[f] || 0);
  const wd = (d) => new Date(d + "T12:00:00").getDay();
  // יום תקלה: 0 משיכות ביום בשבוע שבו המסוף בדרך כלל עובד (חציון של אותו יום > 0)
  const byW = Array.from({ length: 7 }, () => []);
  mine.filter((d) => d >= back(119)).forEach((d) => byW[wd(d)].push(val(d, "withdrawn")));
  const med = byW.map((a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; });
  const isFaultDay = (d) => val(d, "withdrawn") === 0 && med[wd(d)] > 0;
  const avg = (arr, f) => (arr.length ? arr.reduce((s, d) => s + val(d, f), 0) / arr.length : 0);
  const ils = (n) => `₪${formatAmountILS(Math.round(n))}`;
  const pct = (v) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`;

  const recentAll = mine.filter((d) => d >= back(29));
  const baseAll = mine.filter((d) => d >= back(119) && d < back(29));
  const recent = recentAll.filter((d) => !isFaultDay(d));
  const base = baseAll.filter((d) => !isFaultDay(d));
  const rAvg = avg(recent, "withdrawn");
  const bAvg = avg(base, "withdrawn");
  const change = recent.length >= 10 && base.length >= 20 && bAvg > 0 ? rAvg / bAvg - 1 : null;
  const rTx = avg(recent, "tx");
  const bTx = avg(base, "tx");
  const perTx = rTx > 0 ? rAvg / rTx : 0;
  const perTxBase = bTx > 0 ? bAvg / bTx : 0;
  const faults30 = recentAll.length - recent.length;
  const faults90 = baseAll.length - base.length;

  // לפי חודש (6 אחרונים)
  const months = {};
  mine.filter((d) => d >= back(185)).forEach((d) => {
    const m = d.slice(0, 7);
    const o = months[m] = months[m] || { w: 0, tx: 0, n: 0, faults: 0 };
    if (isFaultDay(d)) { o.faults += 1; return; }
    o.w += val(d, "withdrawn"); o.tx += val(d, "tx"); o.n += 1;
  });
  const monthNames = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
  const mKeys = Object.keys(months).sort();
  const maxM = Math.max(1, ...mKeys.map((m) => (months[m].n ? months[m].w / months[m].n : 0)));
  const monthRows = mKeys.map((m) => {
    const o = months[m];
    const a = o.n ? o.w / o.n : 0;
    return `<tr><td>${monthNames[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}</td><td>${ils(a)}<div class="bar"><span style="width:${Math.round((a / maxM) * 100)}%"></span></div></td><td>${o.n ? Math.round(o.tx / o.n) : 0}</td><td>${o.faults || "—"}</td></tr>`;
  }).join("");

  // לפי יום בשבוע (13 שבועות)
  const wk = Array.from({ length: 7 }, (_, w) => {
    const ds = mine.filter((d) => d >= back(90) && wd(d) === w && !isFaultDay(d) && !isPlanSpecialDate(d));
    return { w, a: avg(ds, "withdrawn"), n: ds.length };
  });
  const maxW = Math.max(1, ...wk.map((x) => x.a));
  const weekTotal = wk.reduce((s, x) => s + x.a, 0) || 1;
  const strong = [...wk].sort((a, b) => b.a - a.a)[0];
  const weekRows = wk.map((x) => `<div class="dw-row"><span>${DAYS[x.w]}</span><div class="bar"><span style="width:${Math.round((x.a / maxW) * 100)}%"></span></div><b>${ils(x.a)}</b></div>`).join("");
  const weekendShare = (wk[5].a + wk[6].a) / weekTotal;

  // מתוך התכנון (אם חושב)
  const pr = lastPlan && lastPlan.rows ? lastPlan.rows.find((r) => String(r.t.id) === id && r.enough) : null;
  const tr = lastTrends.find((x) => String(x.t.id) === id);

  // מסקנות
  const tips = [];
  if (change !== null && change <= -0.15) {
    tips.push(`📉 המשיכות ירדו ב-${Math.round(-change * 100)}% בחודש האחרון לעומת 3 החודשים שלפניו (בלי ימי תקלה). כדאי לבדוק אם השתנה משהו בעסק או בסביבה: שעות פתיחה, שיפוץ, כספומט מתחרה קרוב, או בעיה במסוף (נייר, כרטיסים שנדחים). היעד לא יורד לבד - אם הירידה נמשכת אפשר לשקול יעד נמוך יותר.`);
  } else if (change !== null && change >= 0.15) {
    tips.push(`📈 המשיכות עלו ב-${Math.round(change * 100)}% בחודש האחרון. ${pr && (pr.trend > 1 || pr.floored) ? "היעד כבר הוגדל לפי הקצב החדש." : "כדאי לוודא שהיעד מספיק."}`);
  } else if (change !== null) {
    tips.push(Math.abs(change) < 0.05
      ? `● המשיכות יציבות (${pct(change)}) לעומת 3 החודשים הקודמים.`
      : `● ${change < 0 ? "ירידה קלה" : "עלייה קלה"} (${pct(change)}) לעומת 3 החודשים הקודמים - בטווח הרגיל, אין צורך לשנות יעד.`);
  }
  if (faults30 >= 3) tips.push(`🔧 ${faults30} ימים בחודש האחרון בלי אף משיכה, בימים שבהם המסוף בדרך כלל עובד. זה נראה כמו תקלות או ניתוקי תקשורת - כדאי לבדוק עם טכנאי. בימים האלה הכסף לא נמשך, כלומר הכנסה שהלכה לאיבוד.`);
  if (perTxBase > 0 && perTx > 0 && Math.abs(perTx / perTxBase - 1) >= 0.15) {
    tips.push(`💳 הסכום הממוצע לעסקה ${perTx > perTxBase ? "עלה" : "ירד"} מ-${ils(perTxBase)} ל-${ils(perTx)}. ${perTx < perTxBase ? "יותר עסקאות קטנות - אולי שווה לבדוק אם חסרים שטרות גדולים במחסנית." : ""}`);
  }
  if (weekendShare >= 0.35) tips.push(`📅 ${Math.round(weekendShare * 100)}% מהמשיכות השבועיות הן בשישי ובשבת. חשוב שהטעינה בחמישי תספיק לכל סוף השבוע.`);
  if (strong && strong.a > 0) tips.push(`📊 היום החזק בשבוע: ${DAYS[strong.w]} (בממוצע ${ils(strong.a)}).`);
  if (pr && pr.periodPct && pr.periodPct.salaries >= 30) tips.push(`💰 בימי משכורות (8–12) המשיכות עולות ב-${pr.periodPct.salaries}% - האתר מוסיף את זה לבד, עד התקרה שנקבעה.`);
  if (pr && pr.safety >= 0.5) tips.push(`〰️ הצריכה במסוף הזה קופצת הרבה מיום ליום (מקדם ביטחון ${Math.round(pr.safety * 100)}%), ולכן היעד שלו גבוה יחסית לממוצע.`);
  if (rAvg > 0 && rAvg < 1000 && !hasOwnVisitDays(t)) tips.push(`🗓️ שימוש נמוך (${ils(rAvg)} ביום). אפשר לשקול לבקר בו פחות - בתפריט ⋯ של המסוף ← "📅 ימי ביקור".`);
  if (tr && tr.daysLeft !== null && tr.daysLeft < coverDaysForNextVisit()) tips.push(`⚠️ לפי הקצב של השבועיים האחרונים, היתרה הנוכחית תספיק לכ-${tr.daysLeft.toFixed(1)} ימים - פחות מהזמן עד הביקור הבא.`);

  body.innerHTML = `
    <div class="det-kpis">
      <div><span>ממוצע ליום (30 יום)</span><b>${ils(rAvg)}</b>${change !== null ? `<em class="${change >= 0.15 ? "up" : change <= -0.15 ? "down" : ""}">${pct(change)}</em>` : ""}</div>
      <div><span>עסקאות ליום</span><b>${Math.round(rTx)}</b></div>
      <div><span>ממוצע לעסקה</span><b>${perTx ? ils(perTx) : "—"}</b></div>
      <div><span>ימי תקלה (30 / 90 יום)</span><b>${faults30} / ${faults90}</b></div>
    </div>
    <h4 class="det-h">💡 מסקנות</h4>
    <ul class="det-tips">${tips.map((x) => `<li>${escapeHtml(x)}</li>`).join("") || "<li>אין מספיק נתונים למסקנות.</li>"}</ul>
    <h4 class="det-h">לפי חודש <span class="status-note">ממוצע ליום בלי ימי תקלה</span></h4>
    <div class="plan-wrap"><table class="report-table det-table"><tr><th>חודש</th><th>ממוצע ליום</th><th>עסקאות ליום</th><th>ימי תקלה</th></tr>${monthRows}</table></div>
    <h4 class="det-h">לפי יום בשבוע <span class="status-note">13 שבועות, ימים רגילים</span></h4>
    <div class="det-week">${weekRows}</div>
    <p class="status-note" style="margin-top:10px;">הנתונים: דוחות העבר שהועלו והנתונים שהסנכרון אוסף, עד ${new Date(lastDate + "T12:00:00").toLocaleDateString("he-IL")}. ימי תקלה = ימים בלי אף משיכה ביום שבו המסוף בדרך כלל עובד.</p>`;
}

document.getElementById("trendsOutput").addEventListener("click", (e) => {
  const row = e.target.closest(".trend-row[data-tid]");
  if (row) openTerminalDetail(row.getAttribute("data-tid"));
});
document.getElementById("trendsOutput").addEventListener("keydown", (e) => {
  const row = e.target.closest(".trend-row[data-tid]");
  if (row && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openTerminalDetail(row.getAttribute("data-tid")); }
});


// ---------- היסטוריה ותכנון מילוי לפי ימי הקו ----------
// היסטוריה שהמפיץ העלה מדוחות עבר (distributors/{uid}/history/{YYYY-MM}) + מה שהמנוע אוסף (daily).
// כל מפיץ מעלה את הדוחות שלו ומקבל המלצה לפי הנתונים האישיים שלו. עובדים רואים את הטבלה בלבד.
const PLAN_WINDOW_DAYS = 91; // התכנון לפי 13 השבועות האחרונים שיש עליהם נתונים
// מקדם ביטחון לכל מסוף: כמה הצריכה בפועל עד הביקור הבא חרגה מהממוצע (אחוזון 90), בין 10% ל-60%
const SAFETY_QUANTILE = 0.9;
const SAFETY_MIN = 0.10;
const SAFETY_MAX = 0.60;
const SAFETY_FALLBACK = 0.25; // כשיש פחות מ-6 ביקורים להשוואה
const PLAN_MIN_DAYS = 21;     // מינימום ימים רגילים למסוף כדי לתת המלצה
// מסוף חדש (הנתון הראשון לפני פחות מ-60 יום): מקבל המלצה כבר אחרי שבוע, במצב "לומד" -
// מקדם ביטחון מקסימלי ולא פחות מהשיא שנמשך בפועל. ההמלצה מתעדכנת כל לילה עד שיש 21 ימים
const PLAN_LEARN_DAYS = 7;
const PLAN_NEW_TERMINAL_DAYS = 60;
let historyCache = null;      // { uid, at, days: Map(date -> { tid: { tx, withdrawn } }) }
let lastPlan = null;

function planEnabled() {
  return Boolean(dataUid);
}
function canImportHistory() {
  return Boolean(currentUser && userRole === "owner" && dataUid === currentUser.uid);
}

// חג, ערב חג, רמדאן וימי העיד - לא נכנסים לממוצע של יום רגיל
function isHolidayish(iso) {
  if (HOLIDAY_CALENDAR.jewish[iso] || HOLIDAY_CALENDAR.national[iso]) return true;
  if (HOLIDAY_CALENDAR.ramadan.some(([a, b]) => iso >= a && iso <= b)) return true;
  return HOLIDAY_CALENDAR.arabEves.some((eve) => {
    const diff = (Date.parse(iso) - Date.parse(eve)) / 864e5;
    return diff >= 0 && diff <= 4;
  });
}
// גם ימי משכורות (8-12) וקצבאות (26-29) לא נכנסים לבסיס, כי יש להם התאמה נפרדת בחישוב
function isPlanSpecialDate(iso) {
  if (monthPeriodOfIso(iso) !== "regular") return true;
  return isHolidayish(iso);
}

// המנוע מחשב משיכות מהירידה ביתרה בין סנכרונים. כשמטעינים, העלייה ביתרה מסתירה את המשיכות שהיו באותו זמן.
// marked = הסכום שסומן באתר כהוטען: סומן 15,000 והיתרה עלתה רק ב-14,200 -> נמשכו עוד 800.
// בלי סימון, או כשהסכומים לא מסתדרים - היום לא אמין ולא נכנס לחישוב. (העתק ב-plan.py: engine_day)
const MARKED_MAX_HIDDEN = 0.3;
function engineDay(v) {
  const n = (x) => { const f = Number(x); return Number.isFinite(f) ? f : 0; };
  const entry = { tx: n(v && v.tx), withdrawn: n(v && v.withdrawn) };
  const loaded = n(v && v.loadedEst);
  if (loaded <= 0) return entry;
  const marked = n(v && v.marked);
  const hidden = marked - loaded;
  if (marked > 0 && hidden >= 0 && hidden <= marked * MARKED_MAX_HIDDEN) entry.withdrawn += hidden;
  else entry.unreliable = true;
  return entry;
}

async function loadHistoryDays(force) {
  if (!dataUid) return new Map();
  if (!force && historyCache && historyCache.uid === dataUid && Date.now() - historyCache.at < 10 * 60 * 1000) {
    return historyCache.days;
  }
  const ref = db.collection("distributors").doc(dataUid);
  const since = new Date();
  since.setDate(since.getDate() - 400);
  const [hist, daily] = await Promise.all([
    ref.collection("history").get(),
    ref.collection("daily").where("date", ">=", localIsoDate(since)).orderBy("date").get().catch(() => null)
  ]);
  const days = new Map();
  const fromFile = new Set(); // "date|tid" שהגיעו מדוחות שהועלו (נתוני החברה - מדויקים)
  const put = (date, terms, engine) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !terms || typeof terms !== "object") return;
    const row = days.get(date) || {};
    Object.entries(terms).forEach(([tid, v]) => {
      if (engine && fromFile.has(`${date}|${tid}`)) return; // הדוח שהועלה גובר על מה שהמנוע אסף
      const entry = engine ? engineDay(v) : { tx: Number(v && v.tx) || 0, withdrawn: Number(v && v.withdrawn) || 0 };
      if (!engine) fromFile.add(`${date}|${tid}`);
      row[tid] = entry;
    });
    days.set(date, row);
  };
  hist.docs.forEach((doc) => Object.entries((doc.data() || {}).days || {}).forEach(([date, terms]) => put(date, terms, false)));
  const today = localIsoDate(new Date());
  if (daily) {
    daily.docs.forEach((doc) => {
      const d = doc.data() || {};
      if (d.date && d.date < today) put(d.date, d.terminals, true); // רק ימים שהסתיימו
    });
  }
  historyCache = { uid: dataUid, at: Date.now(), days };
  return days;
}

function nextRouteGap(dayIdx, rd) {
  for (let i = 1; i <= 7; i++) if (rd.includes((dayIdx + i) % 7)) return i;
  return 7;
}

// ⚠️ יש עותק של החישוב הזה ב-Python במנוע הסנכרון (CAS-ATM-Script/plan.py) שמעדכן את היעדים כל לילה.
// שינוי כאן (או ב-HOLIDAY_CALENDAR) - צריך לעשות גם שם.
function computePlan(days, terminals) {
  const dates = [...days.keys()].sort();
  if (!dates.length) return null;
  const lastDate = dates[dates.length - 1];
  const fromMs = Date.parse(lastDate) - (PLAN_WINDOW_DAYS - 1) * 864e5;
  const windowDates = dates.filter((d) => Date.parse(d) >= fromMs);
  const rd = [...new Set(routeDays)].sort((a, b) => a - b);
  const weekdayOf = (iso) => new Date(iso + "T12:00:00").getDay();

  const rows = terminals.map((t) => {
    const tid = String(t.id);
    const rd = terminalDays(t); // ימי הביקור של המסוף הזה
    const first = dates.find((d) => days.get(d)[tid]);
    if (!first) return { t, enough: false, n: 0 };
    // יום תקלה: 0 משיכות ביום בשבוע שבו המסוף בדרך כלל עובד (חציון > 0). מסוף שלא עבד לא מוריד את הממוצע
    const wdVals = Array.from({ length: 7 }, () => []);
    windowDates.forEach((d) => {
      if (d < first || isPlanSpecialDate(d) || (days.get(d)[tid] || {}).unreliable) return;
      wdVals[weekdayOf(d)].push((days.get(d)[tid] || {}).withdrawn || 0);
    });
    const wdMed = wdVals.map((a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; });
    const isOutage = (d) => !((days.get(d)[tid] || {}).withdrawn > 0) && wdMed[weekdayOf(d)] > 0;
    const sums = Array(7).fill(0);
    const counts = Array(7).fill(0);
    let allSum = 0;
    let allN = 0;
    windowDates.forEach((d) => {
      if (d < first || isPlanSpecialDate(d)) return;
      if ((days.get(d)[tid] || {}).unreliable) return; // יום הטענה שנמדד רק מהיתרה - לא אמין
      if (isOutage(d)) return; // תקלה / בלי תקשורת
      const v = (days.get(d)[tid] || {}).withdrawn || 0; // יום בלי שורה = בלי משיכות
      const w = weekdayOf(d);
      sums[w] += v; counts[w] += 1; allSum += v; allN += 1;
    });
    const ageDays = (Date.parse(lastDate) - Date.parse(first)) / 864e5;
    const learning = allN < PLAN_MIN_DAYS && ageDays < PLAN_NEW_TERMINAL_DAYS;
    if (allN < (learning ? PLAN_LEARN_DAYS : PLAN_MIN_DAYS)) return { t, enough: false, n: allN, learning };
    const overall = allSum / allN;
    const baseAvg = sums.map((s, i) => (counts[i] >= 3 ? s / counts[i] : overall));
    // מסוף בעלייה: אם ב-4 השבועות האחרונים הממוצע גבוה ב-10% ומעלה מ-13 השבועות - הצפי עולה לרמה החדשה (רק כלפי מעלה)
    const recentFrom = localIsoDate(new Date(Date.parse(lastDate + "T12:00:00") - 27 * 864e5));
    // ימי תקלה (0 משיכות ביום שבו המסוף בדרך כלל עובד) לא נכנסים - אחרת יומיים בלי תקשורת נראים כמו ירידה
    const goodDay = (d) => d >= first && !isPlanSpecialDate(d) && !(days.get(d)[tid] || {}).unreliable;
    const valW = (d) => ({ v: (days.get(d)[tid] || {}).withdrawn || 0, w: weekdayOf(d) });
    const notOutage = (x) => !(x.v === 0 && baseAvg[x.w] >= overall * 0.3);
    const recent = windowDates.filter((d) => d >= recentFrom && goodDay(d)).map(valW).filter(notOutage).map((x) => x.v);
    const before = windowDates.filter((d) => d < recentFrom && goodDay(d)).map(valW).filter(notOutage).map((x) => x.v);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    let trend = 1;
    let level = null; // לתצוגה: החודש האחרון מול החודשים שלפניו (בלי ימי תקלה)
    if (recent.length >= 10 && overall > 0) {
      const rAvg = mean(recent);
      level = before.length >= 20 && mean(before) > 0 ? rAvg / mean(before) : rAvg / overall;
      if (rAvg / overall >= 1.1) trend = rAvg / overall; // הגדלת היעד - מול הממוצע שעליו הוא מחושב
    }
    const wAvg = baseAvg.map((v) => v * trend);
    const spanExpected = (r) => {
      let e = 0;
      for (let k = 0; k < nextRouteGap(r, rd); k++) e += baseAvg[(r + k) % 7];
      return e;
    };
    // כמה נמשך בפועל מכל יום קו בחלון ועד הביקור הבא, ביחס לצפוי (בלי תקופות שיש בהן חג או משכורות)
    const ratios = [];
    windowDates.forEach((d) => {
      const r = weekdayOf(d);
      if (d < first || !rd.includes(r)) return;
      const span = Array.from({ length: nextRouteGap(r, rd) }, (_, k) => localIsoDate(new Date(Date.parse(d + "T12:00:00") + k * 864e5)));
      if (span.some((x) => x > lastDate || !days.has(x) || isPlanSpecialDate(x) || (days.get(x)[tid] || {}).unreliable || isOutage(x))) return;
      const e = spanExpected(r);
      if (e > 0) ratios.push(span.reduce((s, x) => s + ((days.get(x)[tid] || {}).withdrawn || 0), 0) / e);
    });
    // מקדם ביטחון אישי: מכסה 9 מתוך 10 ביקורים קודמים של המסוף, בין 10% ל-60%
    let safety = learning ? SAFETY_MAX : SAFETY_FALLBACK;
    if (!learning && ratios.length >= 6) {
      ratios.sort((a, b) => a - b);
      const q = ratios[Math.min(ratios.length - 1, Math.ceil(SAFETY_QUANTILE * ratios.length) - 1)] - 1;
      safety = Math.min(SAFETY_MAX, Math.max(SAFETY_MIN, q));
    }
    const byDay = {};
    rd.forEach((r) => {
      const cover = nextRouteGap(r, rd);
      let expected = 0;
      for (let k = 0; k < cover; k++) expected += wAvg[(r + k) % 7];
      byDay[r] = { cover, expected, k: Math.max(5, Math.ceil((expected * (1 + safety)) / 5000) * 5) };
    });
    // תקרה לימי משכורות: השיא בפועל בביקור מאותו יום שנגע בימי 8-12 (בלי חגים), חצי שנה אחורה, + 10%
    const capFrom = localIsoDate(new Date(Date.parse(lastDate + "T12:00:00") - 181 * 864e5));
    rd.forEach((r) => {
      const cover = byDay[r].cover;
      const sal = [];
      dates.filter((d) => d >= capFrom && d >= first && weekdayOf(d) === r).forEach((d) => {
        const span = Array.from({ length: cover }, (_, k) => localIsoDate(new Date(Date.parse(d + "T12:00:00") + k * 864e5)));
        if (span[cover - 1] > lastDate || span.some((x) => !days.has(x) || isHolidayish(x))) return;
        if (!span.some((x) => { const n = Number(x.slice(8, 10)); return n >= 8 && n <= 12; })) return;
        sal.push(span.reduce((s, x) => s + ((days.get(x)[tid] || {}).withdrawn || 0), 0));
      });
      if (sal.length >= 3) byDay[r].capSal = Math.max(5, Math.ceil((Math.max(...sal) * 1.1) / 5000) * 5);
    });
    // מסוף חדש (פחות מ-120 יום) או בעלייה: היעד לא נמוך מהשיא שנמשך בפועל ב-4 השבועות האחרונים
    // בביקור מאותו יום, כי הממוצע עוד לא הדביק את הקצב החדש
    let floored = false;
    if (trend > 1 || ageDays < 120) {
      rd.forEach((r) => {
        const cover = byDay[r].cover;
        const sums = [];
        // רק רצפים שמתחילים ביום הקו עצמו, ובלי ימי משכורות/קצבאות/חגים - אחרת התוספת שלהם נספרת פעמיים
        windowDates.filter((d) => d >= recentFrom && d >= first && weekdayOf(d) === r).forEach((d) => {
          const span = Array.from({ length: cover }, (_, k) => localIsoDate(new Date(Date.parse(d + "T12:00:00") + k * 864e5)));
          if (span[cover - 1] > lastDate || span.some((x) => !days.has(x) || isPlanSpecialDate(x))) return;
          sums.push(span.reduce((s, x) => s + ((days.get(x)[tid] || {}).withdrawn || 0), 0));
        });
        if (sums.length < 2) return;
        const k = Math.ceil(Math.max(...sums) / 5000) * 5;
        if (k > byDay[r].k) { byDay[r].k = k; floored = true; }
      });
    }
    // מסוף שלומד: אין עדיין 2 ביקורים מאותו יום, אז לא פחות מהשיא בכל רצף ימים באותו אורך מאז שהותקן
    if (learning) {
      rd.forEach((r) => {
        const cover = byDay[r].cover;
        const sums = [];
        windowDates.filter((d) => d >= first).forEach((d) => {
          const span = Array.from({ length: cover }, (_, k) => localIsoDate(new Date(Date.parse(d + "T12:00:00") + k * 864e5)));
          if (span[cover - 1] > lastDate || span.some((x) => !days.has(x) || isPlanSpecialDate(x) || (days.get(x)[tid] || {}).unreliable)) return;
          sums.push(span.reduce((s, x) => s + ((days.get(x)[tid] || {}).withdrawn || 0), 0));
        });
        if (!sums.length) return;
        const k = Math.ceil(Math.max(...sums) / 5000) * 5;
        if (k > byDay[r].k) { byDay[r].k = k; floored = true; }
      });
    }
    // משכורות/קצבאות של המסוף עצמו: בכל חודש (6 אחרונים) הממוצע בימים 8–12 / 26–29 מול הימים הרגילים של אותו חודש
    const sinceMsT = Date.parse(lastDate) - 179 * 864e5;
    const tm = {};
    dates.filter((d) => Date.parse(d) >= sinceMsT && d >= first && !isHolidayish(d)).forEach((d) => {
      const kind = { salaries: "sal", allowances: "alw" }[monthPeriodOfIso(d)] || "reg";
      const b = tm[d.slice(0, 7)] = tm[d.slice(0, 7)] || { reg: [], sal: [], alw: [] };
      b[kind].push((days.get(d)[tid] || {}).withdrawn || 0);
    });
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const pr = { sal: [], alw: [] };
    Object.values(tm).forEach((b) => {
      if (b.reg.length < 8) return;
      const reg = avg(b.reg);
      if (!(reg > 0)) return;
      ["sal", "alw"].forEach((k) => { if (b[k].length >= 2) pr[k].push(avg(b[k]) / reg - 1); });
    });
    const periodPct = pr.sal.length >= 2 && pr.alw.length >= 2
      ? { salaries: periodPctFromRatio(avg(pr.sal)), allowances: periodPctFromRatio(avg(pr.alw)) }
      : null;
    return { t, enough: true, n: allN, wAvg, overall: overall * trend, byDay, safety, samples: ratios.length, trend, level, floored, isNew: ageDays < 120, learning, periodPct, rd };
  });

  // מה שנלמד לכל הקו: משכורות, קצבאות, ימי השבוע
  const total = (d) => terminals.reduce((s, t) => s + (((days.get(d) || {})[String(t.id)] || {}).withdrawn || 0), 0);
  const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const regularDates = windowDates.filter((d) => !isPlanSpecialDate(d));
  const regular = mean(regularDates.map(total));
  // משכורות/קצבאות: בכל חודש משווים לימים הרגילים של אותו חודש (כך שינוי במספר המסופים לא מטה), 6 חודשים אחרונים
  const sinceMs = Date.parse(lastDate) - 179 * 864e5;
  const byMonth = {};
  dates.filter((d) => Date.parse(d) >= sinceMs && !isHolidayish(d)).forEach((d) => {
    const kind = { salaries: "sal", allowances: "alw" }[monthPeriodOfIso(d)] || "reg";
    const b = byMonth[d.slice(0, 7)] = byMonth[d.slice(0, 7)] || { reg: [], sal: [], alw: [] };
    b[kind].push(total(d));
  });
  const ratios = { sal: [], alw: [] };
  Object.values(byMonth).forEach((b) => {
    const r = mean(b.reg);
    if (!r || b.reg.length < 8) return;
    ["sal", "alw"].forEach((k) => { if (b[k].length >= 2) ratios[k].push(mean(b[k]) / r - 1); });
  });
  const wk = Array.from({ length: 7 }, (_, w) => mean(regularDates.filter((d) => weekdayOf(d) === w).map(total)));
  const learned = regular ? {
    salaries: ratios.sal.length >= 2 ? mean(ratios.sal) : null,
    allowances: ratios.alw.length >= 2 ? mean(ratios.alw) : null,
    months: Math.min(ratios.sal.length, ratios.alw.length),
    strongDay: wk.indexOf(Math.max(...wk.filter((x) => x !== null))),
    weakDay: wk.indexOf(Math.min(...wk.filter((x) => x !== null)))
  } : null;

  const rdAll = [...new Set([...rd, ...rows.flatMap((r) => r.rd || [])])].sort((a, b) => a - b);
  return { rows, rd: rdAll, from: windowDates[0], to: lastDate, learned };
}

function renderPlan(plan) {
  const out = document.getElementById("planOutput");
  const ok = plan ? plan.rows.filter((r) => r.enough) : [];
  if (!plan || !ok.length) {
    out.innerHTML = canImportHistory()
      ? "⏳ אין עדיין מספיק היסטוריה (צריך לפחות 3 שבועות של ימים רגילים למסוף). יש לך דוחות פעילות יומית מהעבר? העלה אותם בכרטיס \"העלאת דוחות עבר\" ותקבל המלצה כבר עכשיו."
      : "⏳ אין עדיין מספיק היסטוריה (צריך לפחות 3 שבועות של ימים רגילים למסוף).";
    renderPlanActions(plan);
    return;
  }
  if (!plan.rd.length) {
    out.textContent = "לא הוגדרו ימי קו. אפשר לקבוע אותם בתפריט ← ימי קו לחלוקה.";
    renderPlanActions(plan);
    return;
  }
  const fmtD = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("he-IL");
  const pct = (v) => (v === null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`);
  const covers = plan.rd.map((d) => nextRouteGap(d, plan.rd));
  const totals = plan.rd.map(() => 0);
  const head = plan.rd.map((d, i) => `<th>${DAYS[d]}<br><span class="plan-sub">ל-${covers[i]} ${covers[i] === 1 ? "יום" : "ימים"}</span></th>`).join("");
  const body = plan.rows.map((r) => {
    const name = escapeHtml(r.t.name || r.t.id);
    if (!r.enough) return `<tr><td>${name}</td><td colspan="${plan.rd.length + 1}" class="plan-sub">${r.learning ? `🌱 מסוף חדש - לומד: ${r.n} מתוך ${PLAN_LEARN_DAYS} ימים עד ההמלצה הראשונה` : `אין מספיק נתונים (${r.n} ימים)`}</td></tr>`;
    const cells = plan.rd.map((d, i) => {
      if (!r.rd.includes(d)) return `<td class="plan-sub">—</td>`;
      const cur = dayTargetK(r.t, d);
      const ownCover = hasOwnVisitDays(r.t) ? `<br><span class="plan-sub">📅 ל-${r.byDay[d].cover} ימים</span>` : "";
      if (r.t.manualTarget && cur !== null) {
        totals[i] += cur;
        return `<td><b>${cur}K</b> <span class="plan-sub">🔒 ידני</span><br><span class="plan-sub">מומלץ ${r.byDay[d].k}K</span></td>`;
      }
      totals[i] += r.byDay[d].k;
      const note = cur === null ? "" : cur === r.byDay[d].k ? ' <span class="plan-sub">✓</span>' : `<br><span class="plan-sub">מוגדר ${cur}K</span>`;
      return `<td><b>${r.byDay[d].k}K</b>${note}${r.byDay[d].capSal ? `<br><span class="plan-sub">במשכורות עד ${r.byDay[d].capSal}K</span>` : ""}${ownCover}</td>`;
    }).join("");
    const base = r.t.baseTargetK !== null && r.t.baseTargetK !== undefined && r.t.baseTargetK !== "" ? `${Number(r.t.baseTargetK)}K` : "—";
    return `<tr><td>${name}<br><span class="plan-sub">₪${formatAmountILS(Math.round(r.overall))} ביום רגיל · ${r.learning ? `🌱 לומד (${r.n} מתוך ${PLAN_MIN_DAYS} ימים) · ` : ""}ביטחון ${Math.round(r.safety * 100)}%${r.periodPct ? ` · משכורות +${r.periodPct.salaries}% · קצבאות +${r.periodPct.allowances}%` : ""}</span></td>${cells}<td>${base}</td></tr>`;
  }).join("");
  const foot = `<tr class="plan-total"><td>סה"כ לקו</td>${totals.map((v) => `<td>${v}K</td>`).join("")}<td></td></tr>`;
  const L = plan.learned;
  const learnedHtml = L ? `<div class="plan-learned">💡 מה עולה מהנתונים (${fmtD(plan.from)}–${fmtD(plan.to)}):
      ב-8–12 בחודש (משכורות) נמשך ${pct(L.salaries)} לעומת יום רגיל, וב-26–29 (קצבאות) ${pct(L.allowances)}${L.months ? ` (ממוצע של ${L.months} חודשים)` : ""}.
      התוספת בחישוב: משכורות +${ADJUSTMENTS.monthPeriod.salaries}%, קצבאות +${ADJUSTMENTS.monthPeriod.allowances}%${periodPctSource === "learned" ? " - ממוצע הקו לפי הנתונים שלך. מסוף שיש לו מספיק היסטוריה מקבל את האחוז שלו (מופיע בטבלה)." : " (ברירת מחדל)."}
      היום החזק בשבוע: ${DAYS[L.strongDay]}, החלש: ${DAYS[L.weakDay]}.</div>` : "";
  out.innerHTML = `
    <p class="rep-hint">היעד = כמה כסף צריך להיות במסוף אחרי הביקור, עד הביקור הבא. ✓ = כבר מוגדר באתר.</p>
    <div class="plan-wrap"><table class="report-table plan-table">
      <tr><th>מסוף</th>${head}<th>יעד כללי</th></tr>${body}${foot}
    </table></div>
    <details class="plan-learned-box">
      <summary>איך זה מחושב, ומה עולה מהנתונים</summary>
      <p class="rep-hint" style="margin-top:6px;">לכל מסוף: הממוצע שלו בכל יום בשבוע ב-13 השבועות האחרונים, מהביקור ועד הביקור הבא, ועוד מקדם ביטחון אישי (10%–60%, לפי כמה הצריכה בו קופצת), מעוגל למעלה ל-5K. מסוף שב-4 השבועות האחרונים נמשך בו 10% ומעלה יותר מהממוצע מקבל צפי לפי הרמה החדשה (העליות והירידות מופיעות ב"מגמות ותחזית"). על זה מתווספות בחישוב ההתאמות של משכורות וקצבאות (לפי המסוף עצמו) וחגים.</p>
      ${learnedHtml}
    </details>`;
  renderPlanActions(plan);
}

// הכרטיס העליון: מצב היעדים, כפתור ההחלה והעדכון האוטומטי
function renderPlanActions(plan) {
  const card = document.getElementById("planActionsCard");
  if (!card) return;
  card.classList.toggle("hidden", !canImportHistory());
  if (!canImportHistory()) return;
  const ok = plan && plan.rd && plan.rd.length ? plan.rows.filter((r) => r.enough) : [];
  const applyBtn = document.getElementById("applyPlanBtn");
  const status = document.getElementById("planStatusLine");
  applyBtn.disabled = !ok.length;
  if (!ok.length) {
    status.textContent = "אין עדיין מספיק נתונים להמלצה. העלה דוחות עבר בכרטיס שמתחת.";
  } else {
    const okAuto = ok.filter((r) => !r.t.manualTarget);
    const same = okAuto.filter((r) => r.rd.every((d) => dayTargetK(r.t, d) === r.byDay[d].k && dayCapSalK(r.t, d) === (r.byDay[d].capSal || null))).length + (ok.length - okAuto.length);
    const any = ok.some((r) => r.rd.some((d) => dayTargetK(r.t, d) !== null));
    status.textContent = same === ok.length
      ? `✓ היעדים באתר מעודכנים לפי החישוב (${ok.length} מסופים).`
      : any
        ? `⚠️ ב-${ok.length - same} מסופים היעד שמוגדר שונה מההמלצה העדכנית. לחץ כדי לעדכן.`
        : "עדיין לא הוגדרו יעדים לפי יום. לחץ כדי לקבוע אותם לפי הנתונים.";
  }
  const auto = document.getElementById("planAutoInput");
  auto.checked = Boolean(planAuto && planAuto.enabled);
  document.getElementById("planAutoNote").textContent = planAuto && planAuto.enabled && planAuto.at
    ? `היעדים מתעדכנים לבד כל לילה לפי הנתונים האחרונים, גם בלי שתיכנס. עודכן לאחרונה: ${new Date(Number(planAuto.at)).toLocaleDateString("he-IL")}.`
    : "כשמסומן, היעדים יתעדכנו לבד כל לילה לפי הנתונים האחרונים, גם בלי שתיכנס.";
}

document.getElementById("applyPlanBtn").addEventListener("click", applyPlanTargets);
document.getElementById("clearPlanBtn").addEventListener("click", clearPlanTargets);
document.getElementById("clearAllTargetsBtn").addEventListener("click", clearAllTargets);
document.getElementById("planAutoInput").addEventListener("change", async (e) => {
  if (!guardManage()) { e.target.checked = !e.target.checked; return; }
  const enable = e.target.checked;
  planAuto = { enabled: enable, at: planAuto && planAuto.at ? planAuto.at : Date.now() };
  try {
    await db.collection("distributors").doc(dataUid).collection("settings").doc("route")
      .set({ days: routeDays, planAuto }, { merge: true });
    showToast(enable ? "העדכון השבועי הופעל" : "העדכון השבועי הופסק");
  } catch (err) {
    e.target.checked = !enable;
    alert(errorHe(err, "השמירה נכשלה"));
  }
  renderPlanActions(lastPlan);
});

async function loadPlan(force) {
  const box = document.getElementById("planSection");
  if (!box) return;
  box.classList.toggle("hidden", !planEnabled());
  if (!planEnabled()) return;
  document.getElementById("historyImportBox").classList.toggle("hidden", !canImportHistory());
  document.getElementById("planActionsCard").classList.toggle("hidden", !canImportHistory());
  document.getElementById("planStatusLine").textContent = "טוען...";
  const out = document.getElementById("planOutput");
  out.textContent = "טוען...";
  let days;
  try {
    days = await loadHistoryDays(force);
  } catch (err) {
    out.textContent = errorHe(err, "טעינת ההיסטוריה נכשלה");
    return;
  }
  lastPlan = computePlan(days, currentTerminals);
  await syncPeriodPct(lastPlan && lastPlan.learned);
  renderPlan(lastPlan);
}

// ---------- תוספת משכורות/קצבאות לפי הנתונים של המפיץ ----------
const DEFAULT_PERIOD_PCT = { salaries: 15, allowances: 15 };
let periodPctSource = "default";

// מה שנמדד, מעוגל ל-5% הקרובים, בין 0% ל-100% (בלי ביטחון נוסף - ביעד הבסיס כבר יש מקדם ביטחון)
function periodPctFromRatio(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  return Math.min(100, Math.max(0, Math.round((v * 100) / 5) * 5));
}
function learnedPct(v) {
  return periodPctFromRatio(v);
}

function applyPeriodPct(p, source) {
  const ok = (n) => Number.isFinite(Number(n)) && Number(n) >= 0 && Number(n) <= 100;
  ADJUSTMENTS.monthPeriod.salaries = p && ok(p.salaries) ? Number(p.salaries) : DEFAULT_PERIOD_PCT.salaries;
  ADJUSTMENTS.monthPeriod.allowances = p && ok(p.allowances) ? Number(p.allowances) : DEFAULT_PERIOD_PCT.allowances;
  periodPctSource = p ? source : "default";
  const label = { salaries: "משכורות (8–12)", allowances: "קצבאות (26–29)" };
  document.querySelectorAll('.chip-btn[data-rule-group="monthPeriod"]').forEach((btn) => {
    const v = btn.getAttribute("data-rule-val");
    if (label[v]) btn.textContent = `${label[v]} +${ADJUSTMENTS.monthPeriod[v]}%`;
  });
  syncRuleChipButtons();
  updateStatsAndList(currentTerminals);
}

// נשמר אצל המפיץ (settings/route) כדי שגם העובדים והמסך הראשי יחשבו לפיו
async function syncPeriodPct(learned) {
  if (!canImportHistory() || !learned) return;
  const sal = learnedPct(learned.salaries);
  const alw = learnedPct(learned.allowances);
  if (sal === null || alw === null) return;
  if (periodPctSource === "learned" && sal === ADJUSTMENTS.monthPeriod.salaries && alw === ADJUSTMENTS.monthPeriod.allowances) return;
  try {
    await db.collection("distributors").doc(dataUid).collection("settings").doc("route")
      .set({ days: routeDays, periodPct: { salaries: sal, allowances: alw, at: Date.now() } }, { merge: true });
    applyPeriodPct({ salaries: sal, allowances: alw }, "learned");
  } catch (err) {
    console.warn("period pct save:", err && err.code);
  }
}

// ---------- עדכון אוטומטי של היעדים לפי יום ----------
// העדכון העיקרי רץ כל לילה במנוע הסנכרון (CAS-ATM-Script/plan.py). כאן - גיבוי בכניסה לאתר, פעם בשבוע
const PLAN_AUTO_EVERY_MS = 7 * 864e5;
const PLAN_CALC_VERSION = 10; // כשהחישוב משתנה - מחשבים מחדש מיד בכניסה הבאה, בלי לחכות שבוע
let planAuto = null;       // { enabled, at } מתוך settings/route
let routeLoaded = false;
let planAutoTried = false; // פעם אחת לכל כניסה

async function savePlanAuto(enabled) {
  planAuto = { enabled: Boolean(enabled), at: Date.now() };
  try {
    await db.collection("distributors").doc(dataUid).collection("settings").doc("route")
      .set({ days: routeDays, planAuto }, { merge: true });
  } catch (err) {
    console.warn("plan auto save:", err && err.code);
  }
}

// בכניסה לאתר: אם המפיץ החיל יעדים לפי יום והעדכון האחרון היה לפני שבוע ומעלה - מחשבים מחדש ושומרים
async function maybeAutoApplyPlan(force) {
  if ((planAutoTried && !force) || !routeLoaded || !currentTerminals.length) return;
  if (!canImportHistory() || !subscriptionValid || !planAuto || !planAuto.enabled) return;
  let calcV = 0;
  try { calcV = Number(localStorage.getItem("planCalcV:" + dataUid)) || 0; } catch (e) { /* בלי אחסון - לפי הזמן בלבד */ }
  if (!force && calcV === PLAN_CALC_VERSION && Date.now() - Number(planAuto.at || 0) < PLAN_AUTO_EVERY_MS) return;
  planAutoTried = true;
  try {
    const days = await loadHistoryDays(true);
    const plan = computePlan(days, currentTerminals);
    if (!plan || !plan.rd.length || !plan.rows.some((r) => r.enough)) return;
    lastPlan = plan;
    await syncPeriodPct(plan.learned);
    const done = await writeDayTargets((r) => {
      const map = {};
      r.rd.forEach((d) => { map[String(d)] = r.byDay[d].capSal ? { k: r.byDay[d].k, capSal: r.byDay[d].capSal } : r.byDay[d].k; });
      return map;
    }, (n) => `🔄 היעדים לפי יום עודכנו אוטומטית לפי הנתונים האחרונים (${n} מסופים)`, true);
    if (done) {
      await savePlanAuto(true);
      try { localStorage.setItem("planCalcV:" + dataUid, String(PLAN_CALC_VERSION)); } catch (e) { /* לא חובה */ }
    }
  } catch (err) {
    console.warn("plan auto apply:", err && err.code);
  }
}

// מסוף בלי שום יעד (לא כללי, לא לפי יום ולא ידני)
function hasNoTarget(t) {
  if (!t || t.manualTarget) return false;
  const raw = t.baseTargetK;
  if (raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw))) return false;
  return !(t.targetByDay && typeof t.targetByDay === "object" && Object.keys(t.targetByDay).length);
}

// מסוף שנמחק לו היעד (או מסוף חדש) מקבל לבד את היעד המחושב - במצב אוטומטי בלבד
const autoFillTried = new Set();
let autoFillBusy = false;
async function fillMissingTargets() {
  if (autoFillBusy || manualOnly || !routeLoaded || !currentTerminals.length) return;
  if (!canImportHistory() || !subscriptionValid || userRole !== "owner") return;
  const missing = currentTerminals.filter((t) => hasNoTarget(t) && !autoFillTried.has(String(t.id)));
  if (!missing.length) return;
  autoFillBusy = true;
  missing.forEach((t) => autoFillTried.add(String(t.id)));
  try {
    const days = await loadHistoryDays(false);
    const plan = computePlan(days, currentTerminals);
    if (!plan || !plan.rd.length) return;
    lastPlan = plan;
    const ids = new Set(missing.map((t) => String(t.id)));
    await writeDayTargets((r) => {
      const map = {};
      r.rd.forEach((d) => { map[String(d)] = r.byDay[d].capSal ? { k: r.byDay[d].k, capSal: r.byDay[d].capSal } : r.byDay[d].k; });
      return map;
    }, (n) => `🤖 חושב יעד אוטומטי ל-${n} מסופים שלא היה להם יעד`, true, ids);
  } catch (err) {
    console.warn("auto fill targets:", err && err.code);
  } finally {
    autoFillBusy = false;
  }
}

// מחיקת כל היעדים בכל המסופים (כללי, לפי יום וידני)
async function clearAllTargets() {
  if (!guardManage() || !currentTerminals.length) return;
  const msg = manualOnly
    ? "למחוק את היעדים של כל המסופים?\nאתה במצב ✋ ידני - אחרי המחיקה לא יחושב יעד עד שתקבע יעד לכל מסוף או תעבור לאוטומטי."
    : "למחוק את היעדים של כל המסופים (גם ידניים)?\nמיד אחרי המחיקה האתר יחשב לכל מסוף יעד חדש לפי הנתונים.";
  if (!confirm(msg)) return;
  const del = firebase.firestore.FieldValue.delete();
  const commit = (withPct) => {
    const batch = db.batch();
    currentTerminals.forEach((t) => {
      const data = { baseTargetK: null, manualTarget: false, targetByDay: del };
      if (withPct) data.periodPct = del;
      batch.update(db.collection("distributors").doc(dataUid).collection("terminals").doc(String(t.id)), data);
    });
    return batch.commit();
  };
  try {
    try {
      await commit(true);
    } catch (err) {
      if (!err || err.code !== "permission-denied") throw err;
      await commit(false);
    }
    autoFillTried.clear();
    showToast(manualOnly ? `🗑️ נמחקו היעדים ב-${currentTerminals.length} מסופים` : `🗑️ נמחקו היעדים ב-${currentTerminals.length} מסופים. מחשב יעדים חדשים...`);
  } catch (err) {
    alert(errorHe(err, "המחיקה נכשלה"));
  }
}

async function writeDayTargets(build, doneMsg, quiet, onlyIds) {
  // מסוף עם יעד ידני (🔒) לא משתנה בהחלה ובעדכון האוטומטי
  const ok = lastPlan ? lastPlan.rows.filter((r) => r.enough && !r.t.manualTarget && (!onlyIds || onlyIds.has(String(r.t.id)))) : [];
  if (!ok.length) return false;
  // יחד עם היעדים נשמרת גם תוספת המשכורות/קצבאות של המסוף עצמו. אם חוקי Firestore עוד לא מאפשרים
  // את השדה הזה - שומרים רק את היעדים, והחישוב משתמש בינתיים באחוז של כל הקו
  const commit = (withPct) => {
    const batch = db.batch();
    ok.forEach((r) => {
      const map = build(r);
      const data = { targetByDay: map };
      if (withPct) {
        const clearing = Boolean(map && typeof map.isEqual === "function"); // ביטול היעדים (FieldValue.delete)
        data.periodPct = !clearing && r.periodPct ? r.periodPct : firebase.firestore.FieldValue.delete();
      }
      batch.update(db.collection("distributors").doc(dataUid).collection("terminals").doc(String(r.t.id)), data);
    });
    return batch.commit();
  };
  try {
    try {
      await commit(true);
    } catch (err) {
      if (!err || err.code !== "permission-denied") throw err;
      await commit(false);
    }
    showToast(doneMsg(ok.length));
    return true;
  } catch (err) {
    if (quiet) console.warn("targets update:", err && err.code);
    else alert(errorHe(err, "העדכון נכשל"));
    return false;
  }
}

async function applyPlanTargets() {
  if (!canImportHistory() || !guardManage() || !lastPlan) return;
  if (!confirm("לקבוע לכל מסוף יעד מילוי לפי יום הביקור, לפי הנתונים? היעד הכללי נשאר לימים שאין להם יעד.")) return;
  const done = await writeDayTargets((r) => {
    const map = {};
    r.rd.forEach((d) => { map[String(d)] = r.byDay[d].capSal ? { k: r.byDay[d].k, capSal: r.byDay[d].capSal } : r.byDay[d].k; });
    return map;
  }, (n) => `נקבעו יעדים לפי יום ל-${n} מסופים. מעכשיו הם יתעדכנו אוטומטית כל לילה.`);
  if (done) await savePlanAuto(true);
  loadPlan(false);
}

async function clearPlanTargets() {
  if (!canImportHistory() || !guardManage() || !lastPlan) return;
  if (!confirm("לבטל את היעדים לפי יום ולחזור ליעד הכללי של כל מסוף?")) return;
  const done = await writeDayTargets(() => firebase.firestore.FieldValue.delete(), (n) => `בוטלו היעדים לפי יום ב-${n} מסופים`);
  if (done) await savePlanAuto(false);
  loadPlan(false);
}

// קובץ CSV -> שורות של תאים
function csvToRows(text) {
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const parseLine = (l) => {
    const out = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) {
        if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
      } else if (c === '"') q = true;
      else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  return lines.map(parseLine);
}

// קובץ Excel ‏(xlsx) -> שורות של הגיליון הראשון. בלי ספריות: פותחים את ה-zip עם DecompressionStream של הדפדפן.
async function xlsxToRows(buf) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("הדפדפן הזה לא פותח קובצי Excel. שמור את הקובץ כ-CSV ונסה שוב, או עדכן את הדפדפן.");
  }
  const bytes = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("הקובץ לא נראה כמו קובץ Excel תקין.");
  const entries = {};
  let p = dv.getUint32(eocd + 16, true);
  const count = dv.getUint16(eocd + 10, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries[name] = { method, size, local };
    p += 46 + nameLen + extraLen + commentLen;
  }
  const read = async (name) => {
    const e = entries[name];
    if (!e) return null;
    const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
    const data = bytes.subarray(start, start + e.size);
    if (e.method === 0) return dec.decode(data);
    if (e.method !== 8) throw new Error("פורמט דחיסה לא נתמך בקובץ.");
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
  const xml = (s) => new DOMParser().parseFromString(s, "application/xml");
  const textOf = (el) => Array.from(el.getElementsByTagName("t")).map((t) => t.textContent).join("");
  const sharedXml = await read("xl/sharedStrings.xml");
  const shared = sharedXml ? Array.from(xml(sharedXml).getElementsByTagName("si")).map(textOf) : [];
  const sheetName = Object.keys(entries).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))[0];
  if (!sheetName) throw new Error("לא נמצא גיליון בקובץ.");
  const doc = xml(await read(sheetName));
  const colIdx = (ref) => {
    const letters = String(ref || "").replace(/[0-9]/g, "");
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  return Array.from(doc.getElementsByTagName("row")).map((row) => {
    const out = [];
    Array.from(row.getElementsByTagName("c")).forEach((c, i) => {
      const idx = c.getAttribute("r") ? colIdx(c.getAttribute("r")) : i;
      const t = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0];
      let val = "";
      if (t === "s") val = shared[Number(v && v.textContent)] ?? "";
      else if (t === "inlineStr") val = textOf(c);
      else val = v ? v.textContent : "";
      out[idx] = String(val).trim();
    });
    for (let i = 0; i < out.length; i++) if (out[i] === undefined) out[i] = "";
    return out;
  }).filter((r) => r.some((x) => x));
}

// דוח "פעילות יומית לפי מסוף" (terminal,name,date,transactions,amount) או ייצוא "יעילות" (מסוף,שם,ת. ערך,עסקאות,...,סכום)
function parseHistoryRows(table) {
  const hi = table.findIndex((r) => r.some((x) => /^(terminal|מסוף|מספר מסוף)$/.test(x)));
  if (hi < 0) throw new Error("לא נמצאה בקובץ שורת כותרות (מסוף, תאריך, עסקאות, סכום).");
  const h = table[hi];
  const col = (...names) => h.findIndex((x) => names.includes(x));
  const cT = col("terminal", "מסוף", "מספר מסוף");
  const cN = col("name", "שם", "שם מסוף");
  const cD = col("date", "ת. ערך", "תאריך", "ת.ערך");
  const cX = col("transactions", "עסקאות");
  const cA = col("amount", "סכום");
  if ([cT, cD, cX, cA].some((i) => i < 0)) throw new Error("חסרות בקובץ עמודות: מסוף, תאריך, עסקאות, סכום.");
  const num = (s) => Number(String(s || "0").replace(/,/g, ""));
  const rows = [];
  table.slice(hi + 1).forEach((v) => {
    const tid = String(v[cT] || "").replace(/\.0+$/, "");
    if (!/^\d{3,12}$/.test(tid || "")) return;
    let date = String(v[cD] || "");
    if (/^\d{5}(\.\d+)?$/.test(date)) { // תאריך של Excel כמספר סידורי
      date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(date)) * 864e5).toISOString().slice(0, 10);
    }
    const m = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (m) date = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const tx = Math.round(num(v[cX]));
    const withdrawn = Math.round(num(v[cA]));
    if (!Number.isFinite(tx) || !Number.isFinite(withdrawn)) return;
    rows.push({ tid, name: cN >= 0 ? (v[cN] || "").replace(/\s+/g, " ").trim() : "", date, tx, withdrawn });
  });
  return rows;
}

async function importHistoryFile(file) {
  const status = document.getElementById("historyImportStatus");
  if (!file || !canImportHistory() || !guardManage()) return;
  let rows;
  try {
    const isXlsx = /\.xlsx$/i.test(file.name || "");
    rows = parseHistoryRows(isXlsx ? await xlsxToRows(await file.arrayBuffer()) : csvToRows(await file.text()));
  } catch (e) {
    status.textContent = "⚠️ " + e.message;
    return;
  }
  const today = localIsoDate(new Date());
  rows = rows.filter((r) => r.date < today); // היום עוד לא נגמר - הסכום בו חלקי
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const byId = new Map(currentTerminals.map((t) => [String(t.id), t]));
  const byName = new Map(currentTerminals.map((t) => [norm(t.name), t]));
  const skipped = new Set();
  const months = {};
  rows.forEach((r) => {
    const t = byId.get(r.tid) || (r.name && byName.get(norm(r.name)));
    if (!t) { skipped.add(r.name ? `${r.name} (${r.tid})` : r.tid); return; } // מסוף שלא ברשימה שלך - לא נכלל
    const mk = r.date.slice(0, 7);
    months[mk] = months[mk] || {};
    months[mk][r.date] = months[mk][r.date] || {};
    const prev = months[mk][r.date][String(t.id)];
    if (!prev || r.withdrawn > prev.withdrawn) months[mk][r.date][String(t.id)] = { tx: r.tx, withdrawn: r.withdrawn };
  });
  const keys = Object.keys(months).sort();
  if (!keys.length) {
    status.textContent = "⚠️ לא נמצאו בקובץ שורות של המסופים שלך.";
    return;
  }
  status.textContent = "שומר...";
  const ref = db.collection("distributors").doc(dataUid).collection("history");
  let count = 0;
  try {
    for (const mk of keys) {
      const snap = await ref.doc(mk).get();
      const merged = { ...(snap.exists ? ((snap.data() || {}).days || {}) : {}) };
      Object.entries(months[mk]).forEach(([date, terms]) => {
        merged[date] = { ...(merged[date] || {}) };
        Object.entries(terms).forEach(([tid, v]) => {
          const p = merged[date][tid];
          // יום שמופיע פעמיים (למשל היום האחרון החלקי בייצוא) - נשאר הסכום המלא
          if (!p || v.withdrawn >= Number(p.withdrawn || 0)) merged[date][tid] = v;
          count++;
        });
      });
      await ref.doc(mk).set({ month: mk, days: merged, source: "import", importedAt: Date.now() });
    }
  } catch (err) {
    status.textContent = errorHe(err, "השמירה נכשלה");
    return;
  }
  const list = [...skipped];
  status.textContent = `✅ נשמרו ${count} שורות, ${keys[0]} עד ${keys[keys.length - 1]}.`
    + (list.length ? ` לא נכללו (לא ברשימת המסופים שלך): ${list.slice(0, 8).join(", ")}${list.length > 8 ? "..." : ""}` : "");
  historyCache = null;
  loadPlan(true);
}

document.getElementById("historyFileInput").addEventListener("change", async (e) => {
  const files = Array.from(e.target.files || []);
  const status = document.getElementById("historyImportStatus");
  const results = [];
  for (const f of files) {
    await importHistoryFile(f);
    results.push(`${f.name}: ${status.textContent}`);
  }
  if (files.length > 1) status.textContent = results.join("\n");
  e.target.value = "";
});

function monthRange(value) {
  const [y, m] = String(value).split("-").map(Number);
  return { start: new Date(y, m - 1, 1).getTime(), end: new Date(y, m, 1).getTime() };
}

async function loadReport() {
  const out = document.getElementById("reportOutput");
  const month = document.getElementById("reportMonthInput").value;
  if (!month || !dataUid) return;
  out.textContent = "טוען...";
  const { start, end } = monthRange(month);
  try {
    const snap = await db.collection("distributors").doc(dataUid).collection("refills")
      .where("at", ">=", start).where("at", "<", end).orderBy("at").get();
    lastReportRows = snap.docs.map((d) => d.data());
  } catch (err) {
    out.textContent = errorHe(err, "טעינת הדוח נכשלה");
    return;
  }
  if (!lastReportRows.length) {
    out.textContent = "אין הטענות רשומות בחודש הזה. (ההיסטוריה נרשמת מרגע העדכון הזה ואילך.)";
    return;
  }
  const total = lastReportRows.reduce((a, r) => a + Number(r.amount || 0), 0);
  const byTerm = {};
  const byDay = {};
  const byDriver = {};
  const packsByDay = {};
  lastReportRows.forEach((r) => {
    const k = r.terminalId;
    byTerm[k] = byTerm[k] || { name: r.terminalName || k, count: 0, sum: 0 };
    byTerm[k].count += 1;
    byTerm[k].sum += Number(r.amount || 0);
    const day = new Date(r.at).toLocaleDateString("he-IL");
    byDay[day] = (byDay[day] || 0) + Number(r.amount || 0);
    packsByDay[day] = (packsByDay[day] || 0) + countPacks5k([r.amount]);
    const who = r.byName || r.byEmail || "—";
    byDriver[who] = (byDriver[who] || 0) + Number(r.amount || 0);
  });
  const termRows = Object.entries(byTerm).sort((a, b) => b[1].sum - a[1].sum)
    .map(([id, v]) => `<tr><td>${escapeHtml(v.name)}</td><td>${escapeHtml(id)}</td><td>${v.count}</td><td>₪${formatAmountILS(v.sum)}</td><td>₪${formatAmountILS(Math.round(v.sum / v.count))}</td></tr>`).join("");
  const dayRows = Object.entries(byDay).map(([d, s]) => `<tr><td>${escapeHtml(d)}</td><td>₪${formatAmountILS(s)}</td><td>${packsByDay[d] || 0}</td></tr>`).join("");
  const driverRows = Object.entries(byDriver).map(([w, s]) => `<tr><td>${escapeHtml(w)}</td><td>₪${formatAmountILS(s)}</td></tr>`).join("");
  out.innerHTML = `
    <div style="color:#111827;font-weight:800;margin:6px 0;">סה"כ הוטען: ₪${formatAmountILS(total)} · ${lastReportRows.length} הטענות · ${countPacks5k(lastReportRows.map((r) => r.amount))} חבילות 5K</div>
    <table class="report-table"><tr><th>מסוף</th><th>מזהה</th><th>הטענות</th><th>סה"כ</th><th>ממוצע להטענה</th></tr>${termRows}</table>
    <table class="report-table"><tr><th>יום</th><th>סה"כ</th><th>חבילות 5K</th></tr>${dayRows}</table>
    <table class="report-table"><tr><th>עובד</th><th>סה"כ</th></tr>${driverRows}</table>`;
}

// ---------- האם היעדים עובדים: כמה כסף נשאר במסוף כשהגיעו להטעין ----------
const COVERAGE_DAYS = 56;       // 8 שבועות אחרונים
const COVERAGE_MIN_VISITS = 4;  // פחות מזה - אין מסקנה
// refills: רישומי הטענה (terminalId, amount, balanceBefore, at). בכל ביקור: היתרה שנשארה מול מה שהיה אחרי ההטענה הקודמת
function computeCoverage(refills) {
  const by = new Map();
  refills.forEach((r) => {
    const id = String(r.terminalId || "");
    if (!id || !Number.isFinite(Number(r.at)) || !Number.isFinite(Number(r.balanceBefore)) || !Number.isFinite(Number(r.amount))) return;
    if (!by.has(id)) by.set(id, []);
    by.get(id).push({ at: Number(r.at), before: Number(r.balanceBefore), amount: Number(r.amount) });
  });
  const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  return [...by.entries()].map(([id, all]) => {
    // הטענה נוספת באותו ביקור (עד 12 שעות) = ביקור אחד: היתרה לפני הראשונה ועוד כל מה שהוטען
    const list = [];
    all.sort((a, b) => a.at - b.at).forEach((r) => {
      const last = list[list.length - 1];
      if (last && r.at - last.at < 0.5 * 864e5) last.amount += r.amount;
      else list.push(r);
    });
    const visits = [];
    let skipped = 0;
    for (let i = 1; i < list.length; i++) {
      const level = list[i - 1].before + list[i - 1].amount;
      const days = (list[i].at - list[i - 1].at) / 864e5;
      // הפסקה ארוכה, או יתרה שכבר כוללת את ההטענה החדשה (סומן אחרי הסנכרון) - לא מלמד כלום
      if (level <= 0 || days > 14 || list[i].before >= level * 0.97) { skipped += 1; continue; }
      visits.push({ level, left: list[i].before, pct: list[i].before / level, near: list[i].before <= Math.max(1000, level * 0.1) });
    }
    const n = visits.length;
    const near = visits.filter((v) => v.near).length;
    const leftAvg = n ? visits.reduce((s, v) => s + v.left, 0) / n : 0;
    const leftPct = n ? median(visits.map((v) => v.pct)) : 0;
    const level = n ? median(visits.map((v) => v.level)) : 0;
    const verdict = n < COVERAGE_MIN_VISITS ? "few" : near / n >= 0.15 ? "up" : leftPct >= 0.6 && level > 7000 ? "down" : "ok";
    return { id, n, near, leftAvg, leftPct, level, verdict, skipped };
  });
}

async function loadCoverage() {
  const out = document.getElementById("coverageOutput");
  if (!dataUid) return;
  out.textContent = "טוען...";
  let refills;
  try {
    const snap = await db.collection("distributors").doc(dataUid).collection("refills")
      .where("at", ">=", Date.now() - COVERAGE_DAYS * 864e5).orderBy("at").get();
    refills = snap.docs.map((d) => d.data());
  } catch (err) {
    out.textContent = errorHe(err, "טעינת הדוח נכשלה");
    return;
  }
  const names = new Map(currentTerminals.map((t) => [String(t.id), t.name || t.id]));
  const order = { up: 0, down: 1, ok: 2, few: 3 };
  const rows = computeCoverage(refills).filter((r) => names.has(r.id))
    .sort((a, b) => order[a.verdict] - order[b.verdict] || a.leftPct - b.leftPct);
  if (!rows.some((r) => r.n)) {
    out.textContent = "עוד אין מספיק הטענות מסומנות. הדוח יתמלא אחרי שתסמן \"סמן הטענה\" בשני ביקורים ומעלה באותו מסוף.";
    return;
  }
  const LABEL = { up: "🔴 כמעט נגמר - כדאי להעלות", down: "🟡 נשאר הרבה - אפשר להוריד", ok: "🟢 היעד מתאים", few: "⚪ עוד מעט נתונים" };
  const count = (v) => rows.filter((r) => r.verdict === v).length;
  const visits = rows.reduce((s, r) => s + r.n, 0);
  const near = rows.reduce((s, r) => s + r.near, 0);
  out.innerHTML = `
    <div class="trend-summary"><span class="chip">🔴 ${count("up")} להעלות</span><span class="chip">🟡 ${count("down")} להוריד</span><span class="chip">🟢 ${count("ok")} מתאימים</span></div>
    <p class="rep-hint">ב-${near} מתוך ${visits} ביקורים הכסף כמעט נגמר (נשארו עד ₪1,000 או עד 10%).</p>
    ${rows.map((r) => `<div class="trend-row">
      <div class="trend-top"><b>${escapeHtml(names.get(r.id))}</b><span class="trend-badge">${LABEL[r.verdict]}</span></div>
      <div class="trend-meta">${r.n
        ? `${r.n} ביקורים · נשאר בממוצע ₪${formatAmountILS(Math.round(r.leftAvg))} (${Math.round(r.leftPct * 100)}%) · כמעט נגמר: ${r.near}`
        : "אין עדיין שני ביקורים להשוואה"}</div>
    </div>`).join("")}
    <p class="rep-hint">מבוסס על "סמן הטענה" והסכום שהוקלד. כדאי לסמן כשמגיעים למסוף, לפני שהיתרה החדשה מתעדכנת. הדוח לא משנה יעדים.</p>`;
}

document.getElementById("loadReportBtn").addEventListener("click", loadReport);
document.getElementById("toggleReportsBtn").addEventListener("click", () => {
  const panel = document.getElementById("reportsPanel");
  toggleSheet("reportsPanel");
  const input = document.getElementById("reportMonthInput");
  if (!input.value) {
    const d = new Date();
    input.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }
  if (!panel.classList.contains("hidden")) {
    loadReport();
    loadCoverage();
    loadTrends();
    loadPlan();
  }
});

document.getElementById("exportReportBtn").addEventListener("click", () => {
  if (!lastReportRows.length) { alert("אין נתונים לייצוא - הצג קודם חודש עם הטענות."); return; }
  const csvCell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@]/.test(s)) s = "'" + s; // מניעת הזרקת נוסחאות באקסל
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = [["תאריך", "שעה", "מסוף", "מזהה", "סכום", "יתרה לפני", "עובד", "אימייל"].map(csvCell).join(",")];
  lastReportRows.forEach((r) => {
    const d = new Date(r.at);
    lines.push([d.toLocaleDateString("he-IL"), d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" }),
      r.terminalName, r.terminalId, r.amount, r.balanceBefore ?? "", r.byName || "", r.byEmail || ""].map(csvCell).join(","));
  });
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `הטענות-${document.getElementById("reportMonthInput").value}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---------- בלי קליטה ----------
function updateOnlineBanner() {
  document.getElementById("offlineBanner").classList.toggle("hidden", navigator.onLine);
}
window.addEventListener("online", updateOnlineBanner);
window.addEventListener("offline", updateOnlineBanner);
updateOnlineBanner();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

auth.onAuthStateChanged((user) => {
  currentUser = user;
  if (user) {
    startSession(user);
  } else {
    if (unsubscribeTerminals) unsubscribeTerminals();
    if (unsubscribeCas) unsubscribeCas();
    if (unsubscribeProfile) unsubscribeProfile();
    dataUid = null;
    userRole = "owner";
    document.body.classList.remove("role-driver");
    closeSheets();
    document.getElementById("appSection").classList.add("hidden");
    document.getElementById("authSection").classList.remove("hidden");
  }
});
  
// לחיצות בכרטיסי המסופים (במקום onclick בתוך ה-HTML - מאפשר מדיניות אבטחת תוכן קשיחה)
const CARD_ACTIONS = ["openVisitDaysPicker", "openSectorPicker", "toggleTechCall", "navTerminal", "editLocation", "toggleTerminalSector","togglePaperRoll","toggleBattery","editTerminalNote","toggleCompleted","addRefill","toggleMore","openEditTargetModal","editTerminalThreshold","moveTerminal"];
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn || !CARD_ACTIONS.includes(btn.dataset.act)) return;
  const fn = window[btn.dataset.act];
  if (typeof fn !== "function") return;
  if (btn.dataset.arg !== undefined) fn(btn.dataset.id, Number(btn.dataset.arg)); else fn(btn.dataset.id);
});


// ===== מצב יום / לילה (theme.js קובע לפני הטעינה) =====
function syncThemeBtn() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  const b = document.getElementById("themeBtn");
  if (b) { b.textContent = dark ? "☀️" : "🌙"; b.setAttribute("aria-label", dark ? "מצב יום" : "מצב לילה"); }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#020617" : "#0f172a");
}
document.getElementById("themeBtn").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem("atm_theme", next); } catch (e) { /* בלי אחסון */ }
  syncThemeBtn();
});
syncThemeBtn();

// ===== תצוגה: פרטני / רשימה (נשמר במכשיר) =====
let viewMode = "cards";
try { viewMode = localStorage.getItem("atm_view") === "list" ? "list" : "cards"; } catch (e) { /* בלי אחסון */ }
function applyViewMode() {
  document.getElementById("terminalsList").classList.toggle("list-view", viewMode === "list");
  document.querySelectorAll("[data-view-mode]").forEach((b) => {
    const on = b.getAttribute("data-view-mode") === viewMode;
    b.classList.toggle("active", on);
    b.setAttribute("aria-checked", on ? "true" : "false");
  });
}
document.querySelectorAll("[data-view-mode]").forEach((b) => b.addEventListener("click", () => {
  viewMode = b.getAttribute("data-view-mode");
  try { localStorage.setItem("atm_view", viewMode); } catch (e) { /* בלי אחסון */ }
  applyViewMode();
}));
applyViewMode();

// ===== מזג אוויר לשבוע (Open-Meteo, בלי מפתח). לפי המקום שבו המפיץ נמצא (מיקום הטלפון), ואם אין אישור - ירושלים =====
const WEATHER_TTL_MS = 3 * 3600 * 1000;
let weatherLoading = false;
let weatherShownAt = 0;
function weatherPlace() {
  const fallback = { lat: 31.77, lng: 35.21, label: "ירושלים" };
  if (!navigator.geolocation) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: Math.round(pos.coords.latitude * 10) / 10, lng: Math.round(pos.coords.longitude * 10) / 10, label: "לפי המיקום שלך" }),
      () => resolve(fallback),
      { maximumAge: 6 * 3600 * 1000, timeout: 8000 }
    );
  });
}
function weatherIcon(code) {
  if (code === 0) return "☀️";
  if (code <= 2) return "🌤️";
  if (code === 3) return "☁️";
  if (code === 45 || code === 48) return "🌫️";
  if (code >= 95) return "⛈️";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "❄️";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return code >= 63 && code !== 80 ? "🌧️" : "🌦️";
  return "🌥️";
}
function renderWeather(data) {
  const box = document.getElementById("weatherCard");
  const d = data && data.daily;
  if (!box || !d || !Array.isArray(d.time) || !d.time.length) return;
  const today = localIsoDate(new Date());
  const days = d.time.map((iso, i) => {
    const wd = new Date(iso + "T12:00:00").getDay();
    const rain = Number(d.precipitation_probability_max && d.precipitation_probability_max[i]);
    return `<div class="w-day${iso === today ? " today" : ""}">
      <div class="w-name">${iso === today ? "היום" : DAYS[wd]}</div>
      <div class="w-ico" aria-hidden="true">${weatherIcon(Number(d.weathercode[i]))}</div>
      <div class="w-temp">${Math.round(d.temperature_2m_max[i])}° <small>${Math.round(d.temperature_2m_min[i])}°</small></div>
      <div class="w-rain">${Number.isFinite(rain) && rain >= 20 ? `💧${rain}%` : ""}</div>
    </div>`;
  }).join("");
  box.innerHTML = `<div class="weather-head"><span>🌤️ מזג אוויר לשבוע</span><span>${escapeHtml(data.placeLabel || "")}</span></div><div class="weather-days">${days}</div>`;
  box.classList.remove("hidden");
  weatherShownAt = Date.now();
}
async function loadWeather() {
  if (weatherLoading || Date.now() - weatherShownAt < WEATHER_TTL_MS) return;
  weatherLoading = true;
  const place = await weatherPlace();
  weatherLoading = false;
  const key = `atm_weather_${place.lat}_${place.lng}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || "null");
    if (cached && Date.now() - cached.at < WEATHER_TTL_MS && cached.data) { renderWeather(cached.data); return; }
  } catch (e) { /* בלי אחסון */ }
  weatherLoading = true;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lng}` +
      "&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FJerusalem&forecast_days=7";
    const res = await fetch(url);
    if (!res.ok) throw new Error("weather " + res.status);
    const data = await res.json();
    data.placeLabel = place.label;
    renderWeather(data);
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch (e) { /* לא חובה */ }
  } catch (err) {
    console.warn("weather:", err && err.message);
  } finally {
    weatherLoading = false;
  }
}
