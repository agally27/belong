import type { Metadata } from "next";
import Link from "next/link";
import QRCode from "qrcode";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { confirmTwoStepSetupAction, disableTwoStepAction, regenerateRecoveryCodesAction, startTwoStepSetupAction } from "@/app/actions";
import { ActionButton, ActionForm, SubmitButton } from "@/components/forms";
import { Badge, Card, Field, Logo, Notice, formatDate } from "@/components/ui";
import { homeFor, requireUser } from "@/lib/session";
import { pendingTwoStepSetup, twoStepStatus } from "@/lib/services/two-step";
import { CodesForm } from "./codes-form";

export const metadata: Metadata = { title: "Two-step sign-in", robots: { index: false } };

/** Outside the member area on purpose: administrators who haven't onboarded as members must reach it too. */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ required?: string; recovery?: string }> }) {
  const user = await requireUser();
  const { required, recovery } = await searchParams;
  const status = await twoStepStatus(user.id);
  const pending = status.enabled ? null : await pendingTwoStepSetup(user.id);
  // Generated on the server from our own otpauth link; the SVG contains no script.
  const qr = pending ? await QRCode.toString(pending.uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" }) : null;
  const back = status.required && !status.enabled ? null : user.onboardedAt ? "/settings" : homeFor(user);

  return (
    <div className="wash min-h-dvh px-5 py-8">
      <main id="main" className="mx-auto max-w-xl space-y-6">
        <div className="flex items-center justify-between">
          <Logo href={homeFor(user)} />
          {back && (
            <Link href={back} className="inline-flex items-center gap-1.5 text-sm text-ink-700 hover:underline">
              <ArrowLeft size={16} /> Back
            </Link>
          )}
        </div>
        <header>
          <h1 className="flex flex-wrap items-center gap-3 text-4xl text-charcoal">
            Two-step sign-in {status.enabled ? <Badge tone="sage">On</Badge> : <Badge tone="peach">Off</Badge>}
          </h1>
          <p className="mt-2 text-ink-500">After your password, you&apos;ll also enter a code from an authenticator app on your phone — so a stolen password alone can&apos;t open your account.</p>
        </header>

        {required === "admin" && !status.enabled && (
          <Notice tone="peach">
            <strong>Required for administrators.</strong> Switch on two-step sign-in to use the admin console.
          </Notice>
        )}
        {recovery === "used" && (
          <Notice tone="peach">
            You signed in with a recovery code, which can&apos;t be used again. You have {status.recoveryCodesLeft} left — make new ones below if you&apos;re running low.
          </Notice>
        )}

        {!status.enabled && !pending && (
          <Card>
            <h2 className="text-xl text-charcoal">Set it up</h2>
            <p className="mt-1 text-sm text-ink-700">You&apos;ll need an authenticator app, such as Google Authenticator, Microsoft Authenticator, 1Password or Authy.</p>
            <div className="mt-4">
              <ActionButton action={startTwoStepSetupAction} variant="primary" size="md" pendingLabel="Starting…">
                Set up two-step sign-in
              </ActionButton>
            </div>
          </Card>
        )}

        {pending && qr && (
          <Card>
            <h2 className="text-xl text-charcoal">1. Add BELONG to your app</h2>
            <p className="mt-1 text-sm text-ink-700">Scan this with your authenticator app, or type in the setup key.</p>
            <div className="mt-4 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
              <div role="img" aria-label="QR code for your authenticator app" className="w-44 shrink-0 rounded-xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
              <div className="min-w-0 text-sm">
                <p className="text-ink-500">Setup key</p>
                <p className="break-all font-mono text-charcoal" data-testid="setup-key">
                  {pending.secret.match(/.{1,4}/g)?.join(" ")}
                </p>
                <p className="mt-2 text-xs text-ink-500">Time-based, 6 digits. Keep this key private.</p>
              </div>
            </div>
            <h2 className="mt-6 text-xl text-charcoal">2. Enter the code it shows</h2>
            <div className="mt-3">
              <CodesForm action={confirmTwoStepSetupAction} submitLabel="Switch on" doneHref="/account/security" />
            </div>
          </Card>
        )}

        {status.enabled && (
          <>
            <Card>
              <h2 className="flex items-center gap-2 text-xl text-charcoal">
                <ShieldCheck size={20} className="text-sage-700" /> Your account is protected
              </h2>
              <p className="mt-1 text-sm text-ink-700">
                On since {formatDate(status.enabledAt!)}. Recovery codes left: <strong>{status.recoveryCodesLeft}</strong>
              </p>
            </Card>
            <Card>
              <h2 className="text-xl text-charcoal">New recovery codes</h2>
              <div className="mt-3">
                <CodesForm action={regenerateRecoveryCodesAction} submitLabel="Make new recovery codes" intro="Your old recovery codes will stop working." doneHref="/account/security" />
              </div>
            </Card>
            <Card>
              <h2 className="text-xl text-charcoal">Switch it off</h2>
              {status.required && <p className="mt-1 text-sm text-peach-700">As an administrator you won&apos;t be able to use the admin console until you switch it on again.</p>}
              <ActionForm action={disableTwoStepAction} className="mt-3 space-y-4">
                <Field label="Your password">
                  <input className="field" type="password" name="password" autoComplete="current-password" required />
                </Field>
                <Field label="A code from your app (or a recovery code)">
                  <input className="field" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={11} required />
                </Field>
                <SubmitButton variant="outline" pendingLabel="Switching off…">
                  Switch off two-step sign-in
                </SubmitButton>
              </ActionForm>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
