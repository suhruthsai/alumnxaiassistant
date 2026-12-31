import { deleteProfile, getProfile } from "@/lib/resume/profile.ts";
import { currentUserId } from "@/lib/session.ts";

export async function GET() {
  const userId = await currentUserId();
  return Response.json(userId ? await getProfile(userId) : null);
}

export async function DELETE() {
  const userId = await currentUserId();
  if (userId) await deleteProfile(userId);
  return new Response(null, { status: 204 });
}
