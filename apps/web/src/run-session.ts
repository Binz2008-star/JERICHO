import { createSseClient, type SseConnector } from "./sse-client";
import type { MessageKey } from "@jericho/i18n";
import type { RunState } from "@jericho/shared";

export type RunNotice =
  | { kind: "state"; state: RunState }
  | { kind: "error"; key: MessageKey };

const STATE_KEYS: Record<RunState, MessageKey> = {
  created: "run.state.created",
  understanding: "run.state.understanding",
  planning: "run.state.planning",
  generating: "run.state.generating",
  preparing: "run.state.preparing",
  running: "run.state.running",
  testing: "run.state.testing",
  preview_ready: "run.state.preview_ready",
  needs_approval: "run.state.needs_approval",
  retrying: "run.state.retrying",
  failed: "run.state.failed",
  cancelled: "run.state.cancelled",
};

export function stateKey(state: RunState): MessageKey {
  return STATE_KEYS[state];
}

export interface StartRunInput {
  readonly prompt: string;
  readonly locale: "ar" | "en";
  readonly projectId?: string;
  readonly fetchImpl?: typeof fetch;
  readonly connect?: SseConnector;
  readonly onNotice: (notice: RunNotice) => void;
}

function parseSse(text: string): unknown[] {
  const events: unknown[] = [];
  for (const block of text.split("\n\n")) {
    const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
    if (!data) continue;
    try { events.push(JSON.parse(data)); } catch { events.push(data); }
  }
  return events;
}

export const browserConnect: SseConnector = async (url, lastId, signal) => {
  const headers: Record<string, string> = {};
  if (lastId) headers["last-event-id"] = lastId;
  const res = await fetch(url, { headers, signal });
  if (!res.ok) return { status: res.status, events: [], closed: true };
  const text = await res.text();
  return { status: res.status, events: parseSse(text), closed: true };
};

/** Client never sends user_id; the server derives ownership from the session. */
export async function startRun(input: StartRunInput): Promise<{ ok: true; runId: string } | { ok: false; key: MessageKey }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl("/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
        prompt: input.prompt,
        locale: input.locale,
      }),
    });
  } catch {
    return { ok: false, key: "run.error.unavailable" };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, key: "run.error.auth" };
  if (res.status === 404) return { ok: false, key: "run.error.not_found" };
  if (!res.ok) return { ok: false, key: "run.error.unavailable" };
  const body = await res.json() as { run?: { id?: string } };
  const runId = body.run?.id;
  if (!runId) return { ok: false, key: "run.error.unavailable" };

  const connect = input.connect ?? (typeof fetch !== "undefined" ? browserConnect : undefined);
  if (connect && input.connect) {
    const client = createSseClient({
      url: `/runs/${runId}/events`,
      connect,
      onEvent: (event) => input.onNotice({ kind: "state", state: event.state }),
      onStop: (reason) => {
        if (reason === "auth") input.onNotice({ kind: "error", key: "run.error.auth" });
        else if (reason === "not_found") input.onNotice({ kind: "error", key: "run.error.not_found" });
        else if (reason === "gap") input.onNotice({ kind: "error", key: "run.error.gap" });
      },
    });
    void client.start();
  } else if (!input.connect && typeof window !== "undefined") {
    const client = createSseClient({
      url: `/runs/${runId}/events`,
      connect: browserConnect,
      onEvent: (event) => input.onNotice({ kind: "state", state: event.state }),
      onStop: (reason) => {
        if (reason === "auth") input.onNotice({ kind: "error", key: "run.error.auth" });
        else if (reason === "not_found") input.onNotice({ kind: "error", key: "run.error.not_found" });
        else if (reason === "gap") input.onNotice({ kind: "error", key: "run.error.gap" });
      },
    });
    void client.start();
  }
  return { ok: true, runId };
}
