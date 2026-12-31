import { z } from "zod";
import { ratings } from "@/lib/ratings.ts";
import { currentUserId } from "@/lib/session.ts";
import { saveFeedback } from "@/lib/store.ts";

const Body = z.object({ feedback: z.enum(ratings).nullable() });

/** null takes a rating back. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Please choose Happy, Neutral or Not happy." }, { status: 400 });
  const userId = await currentUserId();
  const saved = userId && z.uuid().safeParse(id).success && (await saveFeedback(userId, id, body.data.feedback));
  return saved ? new Response(null, { status: 204 }) : Response.json({ error: "That reply was not found." }, { status: 404 });
}
