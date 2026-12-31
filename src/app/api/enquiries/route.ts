import { addressOf } from "@/lib/address.ts";
import { deleteEnquiries, Enquiry, latestEnquiry, saveEnquiry, tooManyEnquiries } from "@/lib/enquiries.ts";
import { currentUserId, ensureUserId } from "@/lib/session.ts";

const refuse = (error: string, status: number, field?: PropertyKey) => Response.json({ error, field }, { status });

/** The visitor's own latest enquiry, or null. */
export async function GET() {
  const userId = await currentUserId();
  return Response.json(userId ? await latestEnquiry(userId) : null);
}

export async function POST(request: Request) {
  const body = Enquiry.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    const [problem] = body.error.issues;
    return refuse(problem.path.length ? problem.message : "Please fill in the form.", 400, problem.path[0]);
  }
  let user: Promise<string> | undefined;
  const thisUser = () => (user ??= ensureUserId());
  const limit = await tooManyEnquiries(addressOf(request), thisUser);
  return limit ? refuse(limit, 429) : Response.json(await saveEnquiry(await thisUser(), body.data), { status: 201 });
}

/** Removes everything this visitor asked for. */
export async function DELETE() {
  const userId = await currentUserId();
  if (userId) await deleteEnquiries(userId);
  return new Response(null, { status: 204 });
}
