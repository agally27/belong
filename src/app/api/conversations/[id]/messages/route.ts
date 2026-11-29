import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/lib/services/core";
import { getMessagesSince, markRead } from "@/lib/services/messaging";
import { getCurrentUser } from "@/lib/session";
import { formatMessageTime } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * New messages in one conversation since `after` (ISO time), for live updates.
 * Members only; the messaging service checks access on every call. The response
 * is never cached and carries only what the member could already read on the page.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "no-store" };
  const user = await getCurrentUser();
  if (!user || !user.onboardedAt) return NextResponse.json({ error: "Sign in to see messages." }, { status: 401, headers });
  const { id } = await params;
  const after = request.nextUrl.searchParams.get("after") ?? "";
  try {
    const messages = await getMessagesSince(user.id, id, after);
    if (messages.some((m) => !m.mine)) await markRead(user.id, id);
    return NextResponse.json(
      {
        messages: messages.map((m) => ({ id: m.id, mine: m.mine, senderName: m.senderName, content: m.content, simulated: m.simulated, at: m.createdAt, time: formatMessageTime(m.createdAt) })),
      },
      { headers },
    );
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: "This conversation isn't available." }, { status: 404, headers });
    throw e;
  }
}
