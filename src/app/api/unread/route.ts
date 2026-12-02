import { NextResponse } from "next/server";
import { navCounts } from "@/lib/services/counts";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The signed-in member's navigation counts, for live badges. Numbers only; never cached. */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  const user = await getCurrentUser();
  if (!user || !user.onboardedAt) return NextResponse.json({ error: "Sign in to see this." }, { status: 401, headers });
  return NextResponse.json({ counts: await navCounts(user.id) }, { headers });
}
