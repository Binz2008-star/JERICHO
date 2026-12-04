import type { Locale } from "@jericho/shared";
import { AppSpecSchema, type AppSpec } from "./spec.ts";
import { bookingTheme, changeTheme } from "./interpret-rules.ts";

/** DETERMINISTIC DEV ADAPTER. Restricted grammar, NOT an AI model. */
export const DEV_ADAPTER_LABEL = "dev-deterministic" as const;
export type InterpretResult =
  | { readonly ok: true; readonly source: typeof DEV_ADAPTER_LABEL; readonly spec: AppSpec }
  | { readonly ok: false; readonly source: typeof DEV_ADAPTER_LABEL; readonly reason: "unsupported" };

export function interpretDev(prompt: string, locale: Locale): InterpretResult {
  const theme = bookingTheme(prompt);
  if (theme === null) return { ok: false, source: DEV_ADAPTER_LABEL, reason: "unsupported" };
  return { ok: true, source: DEV_ADAPTER_LABEL, spec: AppSpecSchema.parse({
    kind: "booking", locale, appName: locale === "ar" ? "نظام الحجوزات" : "Booking Manager", theme,
  }) };
}
export type ChangeResult =
  | { readonly ok: true; readonly spec: AppSpec }
  | { readonly ok: false; readonly reason: "unsupported" };
export function applyChangeDev(spec: AppSpec, instruction: string): ChangeResult {
  const theme = changeTheme(instruction);
  if (theme === null) return { ok: false, reason: "unsupported" };
  return { ok: true, spec: AppSpecSchema.parse({ ...spec, theme }) };
}
