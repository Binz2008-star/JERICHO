import type { Locale } from "@jericho/shared";
import { AppSpecSchema, type AppSpec } from "./spec.ts";

/** DETERMINISTIC DEV ADAPTER. Restricted grammar, NOT an AI model. */
export const DEV_ADAPTER_LABEL = "dev-deterministic" as const;
type Theme = AppSpec["theme"];

// Normalize spelling and whitespace, not meaning. Do not strip arbitrary punctuation
// or tokenize away unknown requirements. Unsupported wording fails closed.
function normalize(input: string): string {
  return input.normalize("NFKC").toLowerCase()
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ").trim().replace(/[.!؟?]$/, "").trim();
}

const EN_LUX = "(?:luxury|luxurious|premium|elegant)";
const EN_SIMPLE = "(?:default|simple|plain|light)";
const AR_LUX = "(?:فخم|فخمة|فاخر|فاخرة|افخم|راقي|راقية|انيق|انيقة)";
const AR_SIMPLE = "(?:عادي|عادية|بسيط|بسيطة)";
const EN_THEME = "(?:(?:not |non-|no |without )" + EN_LUX + "|" + EN_LUX + "|" + EN_SIMPLE + ")";
const AR_THEME = "(?:(?:غير|مش|مو|ليس|ليست|بدون|لا) " + AR_LUX + "|" + AR_LUX + "|" + AR_SIMPLE + ")";

// Only these complete expressions are supported. No substring or broad keyword fallback.
// The basic template has booking creation/list, customer names and a total-count dashboard,
// not separate customer management, billing, scheduling rules or arbitrary CRUD.
const EN_CREATE = new RegExp(
  "^(?:(?:please )?(?:create|build|make|develop|design)(?: me)? (?:a |an )?|i (?:want|need) (?:a |an )?)?" +
  "(?:(?<before>" + EN_THEME + ") )?" +
  "(?:(?:booking|bookings|reservation|reservations|appointment|appointments)(?: management)? (?:app|application|system)|" +
  "(?:app|application|system) for (?:booking|bookings|reservations|appointments))" +
  "(?: (?:for customers|with customers(?: and (?:a )?dashboard)?|with (?:a )?dashboard|with customer names|with date and time))?" +
  "(?: (?:with (?:a )?)?(?<after>" + EN_THEME + ")(?: (?:theme|design|style|look))?)?$"
);
const AR_CREATE = new RegExp(
  "^(?:(?:من فضلك )?(?:انشئ|اصنع|ابن|ابني|صمم|اعمل|طور|اريد|بدي|بدنا) )?" +
  "(?:(?<before>" + AR_THEME + ") )?" +
  "(?:(?:تطبيق|نظام|برنامج) (?:ادارة )?(?:للحجوزات|للحجز|حجز|حجوزات|للمواعيد|مواعيد|موعد)|(?:حجوزات|حجز|مواعيد))" +
  "(?: (?:للعملاء(?: مع لوحة تحكم)?|مع العملاء(?: ولوحة تحكم)?|مع لوحة تحكم|مع اسم العميل|مع التاريخ والوقت))?" +
  "(?: (?:ب(?:تصميم|مظهر|ستايل) |مع (?:تصميم|مظهر) )?(?<after>" + AR_THEME + "))?$"
);

function themeOf(value: string): Theme {
  return new RegExp("^(?:" + EN_LUX + "|" + AR_LUX + ")$").test(value) ? "luxury" : "default";
}

const EN_CHANGE = new RegExp(
  "^(?:(?:please )?(?:make it|make the app|make the theme|change it to|change the theme to|use|switch to|set the theme to) )?" +
  "(?:more )?(?<theme>" + EN_THEME + ")(?: (?:theme|design|style|look))?$"
);
const AR_CHANGE = new RegExp(
  "^(?:(?:خليه|خليها|اجعله|اجعلها|غير التصميم الى|غير المظهر الى|خلي التطبيق) )?" +
  "(?<theme>" + AR_THEME + ")$"
);

export type InterpretResult =
  | { readonly ok: true; readonly source: typeof DEV_ADAPTER_LABEL; readonly spec: AppSpec }
  | { readonly ok: false; readonly source: typeof DEV_ADAPTER_LABEL; readonly reason: "unsupported" };

export function interpretDev(prompt: string, locale: Locale): InterpretResult {
  const input = normalize(prompt);
  const match = EN_CREATE.exec(input) ?? AR_CREATE.exec(input);
  const before = match?.groups?.["before"];
  const after = match?.groups?.["after"];
  if (!match || (before && after && themeOf(before) !== themeOf(after))) {
    return { ok: false, source: DEV_ADAPTER_LABEL, reason: "unsupported" };
  }
  const spec = AppSpecSchema.parse({
    kind: "booking",
    locale,
    appName: locale === "ar" ? "نظام الحجوزات" : "Booking Manager",
    theme: themeOf(after ?? before ?? ""),
  });
  return { ok: true, source: DEV_ADAPTER_LABEL, spec };
}

export type ChangeResult =
  | { readonly ok: true; readonly spec: AppSpec }
  | { readonly ok: false; readonly reason: "unsupported" };

export function applyChangeDev(spec: AppSpec, instruction: string): ChangeResult {
  const input = normalize(instruction);
  const match = EN_CHANGE.exec(input) ?? AR_CHANGE.exec(input);
  const theme = match?.groups?.["theme"];
  if (!theme) return { ok: false, reason: "unsupported" };
  return { ok: true, spec: { ...spec, theme: themeOf(theme) } };
}
