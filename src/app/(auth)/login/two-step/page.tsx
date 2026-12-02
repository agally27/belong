import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { completeTwoStepAction } from "@/app/actions";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Card, Field } from "@/components/ui";
import { twoStepChallenge } from "@/lib/session";

export const metadata: Metadata = { title: "Enter your code" };

export default async function TwoStepPage() {
  if (!(await twoStepChallenge())) redirect("/login");
  return (
    <>
      <h1 className="text-4xl text-charcoal">One more step</h1>
      <p className="mt-2 text-ink-500">Open your authenticator app and enter the 6-digit code for BELONG.</p>
      <Card className="mt-7">
        <ActionForm action={completeTwoStepAction} className="space-y-4">
          <Field label="Code" hint="Lost your phone? Enter one of your recovery codes instead.">
            <input className="field text-lg tracking-[0.3em]" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={11} required autoFocus />
          </Field>
          <SubmitButton className="w-full" pendingLabel="Checking…">
            Sign in
          </SubmitButton>
        </ActionForm>
      </Card>
      <p className="mt-5 text-center text-sm text-ink-500">
        Not you, or started again?{" "}
        <Link href="/login" className="font-medium text-lavender-600 hover:underline">
          Back to sign in
        </Link>
      </p>
    </>
  );
}
