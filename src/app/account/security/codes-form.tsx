"use client";

import { useActionState } from "react";
import type { CodesState } from "@/app/actions";
import { Field, Notice, buttonClass } from "@/components/ui";

/** Submits a code and, on success, shows the new recovery codes once. */
export function CodesForm({ action, submitLabel, intro, doneHref }: { action: (prev: CodesState, f: FormData) => Promise<CodesState>; submitLabel: string; intro?: string; doneHref: string }) {
  const [state, formAction, pending] = useActionState(action, {});
  if (state.ok && state.codes) {
    return (
      <div className="space-y-4">
        <Notice tone="sage">
          <strong>Save these recovery codes now.</strong> Each one works once if you lose your phone. You won&apos;t be able to see them again.
        </Notice>
        <ol className="grid grid-cols-2 gap-2 font-mono text-sm" aria-label="Recovery codes">
          {state.codes.map((c) => (
            <li key={c} className="rounded-lg bg-ivory px-3 py-2 text-center text-charcoal">
              {c}
            </li>
          ))}
        </ol>
        {/* A full reload, so the page shows the new state and the codes disappear for good. */}
        <button type="button" onClick={() => window.location.assign(doneHref)} className={buttonClass("primary", "md")}>
          I&apos;ve saved them
        </button>
      </div>
    );
  }
  return (
    <form action={formAction} className="space-y-4">
      {intro && <p className="text-sm text-ink-700">{intro}</p>}
      <Field label="6-digit code from your app">
        <input className="field text-lg tracking-[0.3em]" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={11} required />
      </Field>
      {state.error && (
        <p role="alert" className="text-sm text-rose-700">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={buttonClass("primary", "md")}>
        {pending ? "Checking…" : submitLabel}
      </button>
    </form>
  );
}
