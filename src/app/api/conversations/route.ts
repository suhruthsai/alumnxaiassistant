import { currentUserId } from "@/lib/session.ts";
import { listConversations } from "@/lib/store.ts";

export async function GET() {
  const userId = await currentUserId();
  return Response.json(userId ? await listConversations(userId) : []);
}
