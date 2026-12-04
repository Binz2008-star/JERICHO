/** Restricted, dependency-free intent parser. No prompt content becomes code or an app title. */
export type Theme = "default" | "luxury";
function normalize(input: string): string {
  return input.normalize("NFKC").toLowerCase()
    .replace(/[أإآٱ]/g, "ا").replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[’]/g, "'").replace(/\s+/g, " ").trim().replace(/[.!؟?]$/, "").trim();
}
const EN_LUX = "(?:luxury|luxurious|premium|elegant)";
const EN_SIMPLE = "(?:default|simple|plain|light)";
const AR_LUX = "(?:فخم|فخمة|فاخر|فاخرا|فاخرة|افخم|راقي|راقية|انيق|انيقة)";
const AR_SIMPLE = "(?:عادي|عادية|بسيط|بسيطة)";
const EN_THEME = "(?:(?:not |non-|no |without )" + EN_LUX + "|" + EN_LUX + "|" + EN_SIMPLE + ")";
const AR_THEME = "(?:(?:غير|مش|مو|ليس|ليست|بدون|لا) " + AR_LUX + "|" + AR_LUX + "|" + AR_SIMPLE + ")";
const THEME = "(?:" + EN_THEME + "|" + AR_THEME + ")";
function themeOf(value: string): Theme {
  return new RegExp("^(?:" + EN_LUX + "|" + AR_LUX + ")$").test(value) ? "luxury" : "default";
}
// Context terms describe a venue only; they do not request venue-specific features.
const EN_VENUE = "(?:for (?:my |a |the )?(?:gym|restaurant|spa|(?:dental |medical )?clinic|(?:beauty |hair )?salon|studio|barbershop))";
const AR_VENUE = "(?:ل(?:صالون(?: تجميل)?|عيادة(?: اسنان)?|مطعم(?:ي)?|نادي(?: رياضي)?|مركز تجميل|استوديو)|لصالوني|لعيادتي|عيادة(?: اسنان)?|صالون(?: تجميل)?)";
const EN_APP = "(?:(?:(?:table )?(?:booking|bookings|reservation|reservations|appointment|appointments)(?: management)? (?:app|application|system|scheduler)|(?:app|application|system) for (?:booking|bookings|reservations|appointments)))";
const AR_APP = "(?:(?:تطبيق|نظام|برنامج) (?:ادارة )?(?:للحجوزات|للحجز|حجز(?: طاولات)?|حجوزات|للمواعيد|مواعيد|موعد)|(?:حجوزات|حجز|مواعيد))";
const CREATE = new RegExp(
  "^(?:(?:please )?(?:create|build|make|develop|design)(?: me)? |i (?:want|need) |(?:من فضلك )?(?:انشئ|اصنع|ابن|ابني|صمم|اعمل|طور|اريد|بدي|بدنا|سوي)(?: لي)? )?(?:a |an )?" +
  "(?:(?<before>" + THEME + ") )?" + "(?:" + EN_APP + "|" + AR_APP + ")" +
  "(?: (?:for customers|with customers(?: and (?:a )?dashboard)?|with (?:a )?dashboard|with customer names|with date and time|للعملاء(?: مع لوحة تحكم)?|مع العملاء(?: ولوحة تحكم)?|مع لوحة تحكم|مع اسم العميل|مع التاريخ والوقت|" + EN_VENUE + "|" + AR_VENUE + "))?" +
  "(?: (?:with (?:a )?|ب(?:تصميم|مظهر|ستايل) |بشكل |مع (?:تصميم|مظهر) )?(?<after>" + THEME + ")(?: (?:theme|design|style|look))?)?$"
);
// Explicit, complete theme alternatives: do not strip negations or arbitrary trailing requirements.
const SIMPLE_SUFFIX = /(?:, but keep it simple and not luxurious| بدون اي فخامة، بسيط| وليس فاخرا)$/;
const MIXED_SUFFIX = new RegExp(", make it (?<theme>" + THEME + ")$");
export function bookingTheme(prompt: string): Theme | null {
  let input = normalize(prompt);
  let suffix: Theme | undefined;
  const simple = SIMPLE_SUFFIX.exec(input);
  if (simple) { suffix = "default"; input = input.slice(0, simple.index); }
  else {
    const mixed = MIXED_SUFFIX.exec(input);
    if (mixed?.groups?.theme) { suffix = themeOf(mixed.groups.theme); input = input.slice(0, mixed.index); }
  }
  const match = CREATE.exec(input);
  if (!match) return null;
  const themes = [match.groups?.before, match.groups?.after].filter((v): v is string => !!v).map(themeOf);
  if (suffix !== undefined) themes.push(suffix);
  if (themes.some(v => v !== themes[0])) return null;
  return themes[0] ?? "default";
}
const CHANGE = new RegExp("^(?:(?:please )?(?:make it|make the app|make the theme|change it to|change the theme to|use|switch to|set the theme to) |(?:خليه|خليها|اجعله|اجعلها|غير التصميم الى|غير المظهر الى|خلي التطبيق) )?(?:a |an )?(?:more )?(?<theme>" + THEME + ")(?: (?:theme|design|style|look))?$");
export function changeTheme(instruction: string): Theme | null {
  const value = CHANGE.exec(normalize(instruction))?.groups?.theme;
  return value ? themeOf(value) : null;
}
