import {
  decideSseAction,
  parseRunEvent,
  type RunEvent,
  type SseClientAction,
} from "@jericho/shared";

export interface SseConnectResult {
  readonly status: number;
  readonly events: readonly unknown[];
  /** true if the stream closed without a terminal state */
  readonly closed: boolean;
}

export interface SseConnector {
  (url: string, lastEventId: string | null, signal: AbortSignal): Promise<SseConnectResult>;
}

export interface SseClientOptions {
  readonly url: string;
  readonly maxAttempts?: number;
  readonly connect: SseConnector;
  readonly onEvent: (event: RunEvent) => void;
  readonly onStop: (reason: Extract<SseClientAction, { kind: "stop" }>["reason"]) => void;
  readonly onInvalid?: (raw: unknown) => void;
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("aborted", "AbortError"));
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("aborted", "AbortError")); }, { once: true });
  });

export interface SseClient {
  start(): Promise<void>;
  cancel(): void;
  readonly lastEvent: RunEvent | null;
}

export function createSseClient(opts: SseClientOptions): SseClient {
  const maxAttempts = opts.maxAttempts ?? 8;
  const sleep = opts.sleep ?? defaultSleep;
  let lastEvent: RunEvent | null = null;
  const seen = new Set<string>();
  let cancelled = false;
  let attempt = 0;
  const abort = new AbortController();

  const client: SseClient = {
    get lastEvent() { return lastEvent; },
    cancel() {
      cancelled = true;
      abort.abort();
    },
    async start() {
      while (!cancelled) {
        attempt += 1;
        let result: SseConnectResult;
        try {
          result = await opts.connect(opts.url, lastEvent?.id ?? null, abort.signal);
        } catch {
          result = { status: 0, events: [], closed: true };
        }
        if (cancelled) {
          opts.onStop("cancelled");
          return;
        }
        for (const raw of result.events) {
          const parsed = parseRunEvent(raw);
          if (!parsed.ok) {
            opts.onInvalid?.(raw);
            continue;
          }
          if (seen.has(parsed.event.id)) continue;
          seen.add(parsed.event.id);
          lastEvent = parsed.event;
          opts.onEvent(parsed.event);
          if (parsed.event.state === "preview_ready" || parsed.event.state === "failed" || parsed.event.state === "cancelled") {
            opts.onStop("terminal");
            return;
          }
        }
        const decision = decideSseAction({
          ...(result.status ? { status: result.status } : {}),
          lastEvent,
          attempt,
          maxAttempts,
          userCancelled: cancelled,
        });
        if (decision.kind === "stop") {
          opts.onStop(decision.reason);
          return;
        }
        if (decision.kind === "reconnect") {
          try {
            await sleep(decision.delayMs, abort.signal);
          } catch {
            opts.onStop("cancelled");
            return;
          }
          if (cancelled) {
            opts.onStop("cancelled");
            return;
          }
          continue;
        }
        opts.onStop("invalid");
        return;
      }
    },
  };
  return client;
}
