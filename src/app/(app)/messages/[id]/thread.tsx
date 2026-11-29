"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import { sendMessageAction } from "@/app/actions";
import { cx } from "@/components/ui";

export interface ThreadMessage {
  id: string;
  mine: boolean;
  senderName: string;
  content: string;
  simulated: boolean;
  /** ISO time, used to order messages and to ask for newer ones. */
  at: string;
  time: string;
}

/** Messages from the page plus any that arrived live, once each, oldest first. */
function merge(a: ThreadMessage[], b: ThreadMessage[]): ThreadMessage[] {
  const byId = new Map<string, ThreadMessage>();
  for (const m of [...a, ...b]) if (!byId.has(m.id)) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => x.at.localeCompare(y.at));
}

export function MessageThread({ conversationId, messages, group, starters, pollMs }: { conversationId: string; messages: ThreadMessage[]; group: boolean; starters: string[]; pollMs: number }) {
  const [state, formAction, pending] = useActionState(sendMessageAction, {});
  const [draft, setDraft] = useState("");
  const [live, setLive] = useState<ThreadMessage[]>([]);
  const all = useMemo(() => merge(messages, live), [messages, live]);
  const endRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const latest = useRef(new Date(0).toISOString());

  useEffect(() => {
    if (all.length) latest.current = all[all.length - 1].at;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [all]);

  // Live updates: while the conversation is open and the tab is visible, ask for anything new.
  useEffect(() => {
    let stopped = false;
    let busy = false;
    const check = async () => {
      if (stopped || busy || document.hidden) return;
      busy = true;
      try {
        const res = await fetch(`/api/conversations/${encodeURIComponent(conversationId)}/messages?after=${encodeURIComponent(latest.current)}`, { cache: "no-store" });
        if (res.status === 401 || res.status === 404) {
          stopped = true; // signed out, blocked or the connection ended: stop asking
          return;
        }
        if (!res.ok) return;
        const { messages: fresh } = (await res.json()) as { messages: ThreadMessage[] };
        if (fresh.length && !stopped) setLive((cur) => merge(cur, fresh));
      } catch {
        /* offline for a moment — try again next time */
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(check, pollMs);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [conversationId, pollMs]);

  return (
    <div className="flex h-[calc(100dvh-17rem)] min-h-[24rem] flex-col rounded-3xl border border-sand/70 bg-paper shadow-soft lg:h-[calc(100dvh-14rem)]">
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6" role="log" tabIndex={0} aria-live="polite" aria-label="Messages">
        {all.length === 0 && <p className="py-10 text-center text-sm text-ink-500">This is the very beginning of your conversation. A simple hello is a great start.</p>}
        {all.map((m) => (
          <div key={m.id} className={cx("flex flex-col", m.mine ? "items-end" : "items-start")}>
            {group && !m.mine && <span className="mb-0.5 ml-1 text-xs font-medium text-ink-500">{m.senderName}</span>}
            <div className={cx("max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-[0.97rem] leading-relaxed sm:max-w-[72%]", m.mine ? "rounded-br-sm bg-charcoal text-ivory" : "rounded-bl-sm bg-cream text-charcoal")}>{m.content}</div>
            <span className="mx-1 mt-1 text-[0.7rem] text-ink-500">
              {m.time}
              {m.simulated && " · simulated reply from a fictional demo member"}
            </span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="border-t border-sand/70 p-3 sm:p-4">
        {all.length < 3 && starters.length > 0 && (
          <div className="mb-2.5 flex gap-2 overflow-x-auto pb-1" aria-label="Conversation starters">
            {starters.slice(0, 3).map((s) => (
              <button key={s} type="button" onClick={() => setDraft(s)} className="shrink-0 rounded-full border border-lavender-200 bg-lavender-50 px-3.5 py-1.5 text-sm text-lavender-700 hover:bg-lavender-100">
                {s}
              </button>
            ))}
          </div>
        )}
        {state.error && (
          <p role="alert" className="mb-2 text-sm text-rose-700">
            {state.error}
          </p>
        )}
        <form
          ref={formRef}
          action={(fd) => {
            setDraft("");
            formAction(fd);
          }}
          className="flex items-end gap-2"
        >
          <input type="hidden" name="conversationId" value={conversationId} />
          <label htmlFor="message-input" className="sr-only">
            Write a message
          </label>
          <textarea
            id="message-input"
            name="content"
            rows={1}
            maxLength={2000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                formRef.current?.requestSubmit();
              }
            }}
            placeholder="Write a message…"
            className="field max-h-32 min-h-[2.9rem] flex-1 resize-none"
          />
          <button type="submit" disabled={pending || !draft.trim()} aria-label="Send message" className="flex h-[2.9rem] w-[2.9rem] shrink-0 items-center justify-center rounded-full bg-lavender-600 text-white transition hover:bg-lavender-700 disabled:opacity-40">
            <SendHorizontal size={19} />
          </button>
        </form>
      </div>
    </div>
  );
}
