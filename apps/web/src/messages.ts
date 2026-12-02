import type { MessageKey } from "@jericho/i18n";

/** User text is stored as entered. System replies store a translation key so language switch re-renders correctly. */
export type ChatMessage =
  | { role: "user"; text: string }
  | { role: "assistant"; key: MessageKey };

export function messageText(m: ChatMessage, translate: (k: MessageKey) => string): string {
  return m.role === "user" ? m.text : translate(m.key);
}
