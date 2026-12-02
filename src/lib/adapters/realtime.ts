/**
 * Live updates for open conversations.
 *
 * Default ("poll"): the open conversation asks the server for anything new every
 * few seconds while the tab is visible, through an endpoint that applies the same
 * access check as every other read. It needs no external service and works on
 * any host, including serverless platforms where a long-lived connection or an
 * in-memory pub/sub would not reach other instances.
 *
 * To use a hosted push service later (e.g. Supabase Realtime, Pusher, Ably),
 * add a provider here and subscribe in `src/app/(app)/messages/[id]/thread.tsx`.
 * Push channels must be authorised per conversation on the server: never let the
 * browser subscribe to a conversation it couldn't read. See INTEGRATION_CHECKLIST.md.
 */
export interface RealtimeConfig {
  provider: "poll";
  /** How often an open, visible conversation checks for new messages. */
  intervalMs: number;
  /** How often the member area checks its unread counts (navigation badges). */
  countsIntervalMs: number;
}

const seconds = (name: string, fallback: number, min: number, max: number) => {
  const n = Number(process.env[name] ?? fallback);
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : fallback)) * 1000;
};

export function getRealtimeConfig(): RealtimeConfig {
  return {
    provider: "poll",
    intervalMs: seconds("BELONG_MESSAGE_POLL_SECONDS", 3, 1, 60),
    countsIntervalMs: seconds("BELONG_COUNTS_POLL_SECONDS", 20, 5, 300),
  };
}
