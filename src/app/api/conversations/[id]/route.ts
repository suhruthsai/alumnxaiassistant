import { z } from "zod";
import { currentUserId } from "@/lib/session.ts";
import { deleteConversation, getMessages } from "@/lib/store.ts";

type Context = { params: Promise<{ id: string }> };
const notFound = () => Response.json({ error: "That conversation was not found." }, { status: 404 });

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  const userId = await currentUserId();
  const messages = userId && z.uuid().safeParse(id).success ? await getMessages(userId, id) : null;
  return messages ? Response.json(messages) : notFound();
}

export async function DELETE(_request: Request, { params }: Context) {
  const { id } = await params;
  const userId = await currentUserId();
  const deleted = userId && z.uuid().safeParse(id).success && (await deleteConversation(userId, id));
  return deleted ? new Response(null, { status: 204 }) : notFound();
}
