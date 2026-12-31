import { Fragment, useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/types.ts";
import { dayLabel, fileSize, time } from "./format.ts";
import type { Rating } from "@/lib/ratings.ts";
import { Feedback } from "./feedback.tsx";
import { JobCards } from "./job-card.tsx";
import { ClipIcon, FileIcon, InfoIcon, ShieldIcon, Ticks } from "./icons.tsx";

const suggestions = [
  "What AI programs does Alumnx offer, and what do they cost?",
  "Show me Python jobs in Bengaluru",
  "Which skills do I need to become an AI engineer?",
  "Who got placed after learning at Alumnx?",
  "How do I become an FDE at Alumnx through the Talent Hunt?",
];

/** Turns links, emails and phone numbers into links. Everything else stays plain text, so no HTML can be injected. */
function RichText({ text }: { text: string }) {
  const parts = text.split(/((?:https?:\/\/)?(?:[\w-]+\.)+(?:com|in|org|io)\b(?:\/[\w\-./?=&]*[\w/])?|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+91[\d ]{10,13}\d)/g);
  

  return parts.map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    if (part.includes("@")) return <a key={i} href={`mailto:${part}`}>{part}</a>;
    if (part.startsWith("+91")) return <a key={i} href={`https://wa.me/${part.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">{part}</a>;
    return <a key={i} href={part.startsWith("http") ? part : `https://${part}`} target="_blank" rel="noreferrer">{part}</a>;
  });
}

function Body({ text }: { text: string }) {
  return text.split("\n").filter((line) => line.trim()).map((line, i) => {
    const bullet = line.match(/^\s*[-•*]\s+(.*)$/);
    return bullet ? <p key={i} className="bullet"><RichText text={bullet[1]} /></p> : <p key={i}><RichText text={line} /></p>;
  });
}

/** After a reply about joining, fees or a person, the next step is someone to talk to. Only under the newest reply, so the chat stays calm. */
const canEnquire = (m: ChatMessage) => m.role === "assistant" && (m.outcome === "contact" || (["Programs & Courses", "Admission & Cohorts"].includes(m.topic ?? "") && m.outcome !== "error"));

/** "3. Our programs > 3.1 AI FDE Accelerator" becomes "AI FDE Accelerator". */
export const sourceName = (path: string) => path.split(" > ").at(-1)!.replace(/^[\d.]+\s+/, "");

/** Mounted while a reply is on its way. Most take 3 seconds, so after 12 the user deserves to know why. */
function SlowNote() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 12_000);
    return () => clearTimeout(timer);
  }, []);
  return <p role="status" className={slow ? "notice" : undefined}>{slow && "Many people are asking right now. Your answer is on its way and can take up to a minute."}</p>;
}

type Props = { messages: ChatMessage[]; busy: boolean; loading: boolean; onInfo: (id: string) => void; onSuggest: (text: string) => void; onPick: () => void; onRate: (id: string, rating: Rating | null) => void; onEnquire: () => void };

export function Thread({ messages, busy, loading, onInfo, onSuggest, onPick, onRate, onEnquire }: Props) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would treat it as a cleanup function.
    end.current?.scrollIntoView({ block: "end" });
    // A reply with job cards can be taller than a phone. Then show its first line, not its last.
    const reply = [...(end.current?.parentElement?.querySelectorAll("article") ?? [])].at(-1);
    if (reply && reply.offsetHeight > end.current!.parentElement!.clientHeight) reply.scrollIntoView({ block: "start" });
    // Only a new message scrolls the chat down. Rating an older reply must not.
  }, [messages.length, busy]);

  return (
    <div className="thread" role="log" aria-label="Messages">
      {loading && <p className="notice">Opening chat…</p>}
      {/* People must know this before they type. Once the chat has started, Chat info still says it. */}
      {!messages.length && !loading && <p className="notice">AI assistant. Chats here are public, so please don't share private details.</p>}
      {!messages.length && !loading && (
        <div className="welcome">
          <div className="bubble theirs"><Body text={"Hi! 👋 I can help with Alumnx programs, fees, dates and AI career advice.\nSend your resume and I'll find jobs that really fit you.\nAsk in English, తెలుగు or हिन्दी."} /></div>
          <div className="chips"><button className="resume-chip" onClick={onPick} disabled={busy}><ClipIcon size={17} />Find jobs with my resume</button>{suggestions.map((s) => <button key={s} onClick={() => onSuggest(s)} disabled={busy}>{s}</button>)}</div>
        </div>
      )}
      {messages.map((m, i) => {
        const newDay = i === 0 || dayLabel(messages[i - 1].createdAt) !== dayLabel(m.createdAt);
        const mine = m.role === "user";
        const first = i === 0 || newDay || messages[i - 1].role !== m.role;
        return (
          <Fragment key={m.id}>
            {newDay && <p className="day">{dayLabel(m.createdAt)}</p>}
            <article className={`bubble ${mine ? "mine" : "theirs"}${first ? " first" : ""}${m.jobs?.length ? " wide" : ""}`} aria-label={mine ? "You" : "Assistant"}>
              {m.attachment && <div className="file"><FileIcon /><span><strong>Resume</strong><small>{m.attachment.kind} · {fileSize(m.attachment.bytes)}</small></span></div>}
              <Body text={m.content} />
              {!!m.jobs?.length && <JobCards jobs={m.jobs} />}
              {!!m.sources?.length && (
                <button className="source" onClick={() => onInfo(m.id)}>
                  <ShieldIcon /><span>{[...new Set(m.sources.map((s) => sourceName(s.path)))].join(" · ")}</span>
                </button>
              )}
              {i === messages.length - 1 && canEnquire(m) && <button className="ask-team" onClick={onEnquire}>Ask the team to contact me</button>}
              <footer>
                {!mine && <Feedback value={m.feedback ?? null} open={i === messages.length - 1} onRate={(rating) => onRate(m.id, rating)} />}
                {!mine && m.outcome !== "error" && <button className="info-button" onClick={() => onInfo(m.id)} aria-label="Message info: sources, tokens and cost" title="Message info"><InfoIcon /></button>}
                <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
                {mine && <Ticks read={i < messages.length - 1 || busy} />}
              </footer>
            </article>
          </Fragment>
        );
      })}
      {busy && <div className="bubble theirs first typing" aria-hidden="true"><i /><i /><i /></div>}
      {busy && <SlowNote />}
      <div ref={end} />
    </div>
  );
}
