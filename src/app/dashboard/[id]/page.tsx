import { notFound } from "next/navigation";
import { z } from "zod";
import { money, outcomeName, when } from "@/components/dashboard/format.ts";
import { Verdict } from "@/components/dashboard/satisfaction.tsx";
import { DashboardHeader } from "@/components/dashboard/view.tsx";
import { getTranscript } from "@/lib/dashboard/analytics.ts";

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chat = z.uuid().safeParse(id).success ? await getTranscript(id) : null;
  if (!chat) notFound();
  const { lines, otherCost } = chat;
  const cost = lines.reduce((n, l) => n + l.cost, otherCost);
  return (
    <main className="dash">
      <DashboardHeader />
      <div className="body narrow">
        <a href="/dashboard">← All conversations</a>
        <h2 className="chat-name">{chat.title}</h2>
        <p className="sub">{lines.filter((l) => l.role === "user").length} questions · {money(cost)}{otherCost > 0 && `, of which ${money(otherCost)} was for judging sentiment`}</p>
        <ol className="transcript">
          {lines.map((l) => (
            <li key={l.id} className={l.role}>
              <p className="text">{l.content}</p>
              {l.role === "user" ? <small>{when(l.createdAt)}</small> : (
                <div className="facts-line">
                  <small>{[l.topic, l.outcome && outcomeName[l.outcome], l.jobs && `${l.jobs} job ${l.jobs === 1 ? "card" : "cards"}`, `${l.tokens.toLocaleString("en-IN")} tokens`, money(l.cost)].filter(Boolean).join(" · ")}</small>
                  {l.feedback ? <Verdict rating={l.feedback} of="human" /> : l.sentiment ? <><Verdict rating={l.sentiment} of="ai" />{l.reason && <small>Why: {l.reason}</small>}</> : l.outcome !== "error" && <small>Not rated yet</small>}
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>
    </main>
  );
}
