import type { Dashboard } from "@/lib/dashboard/analytics.ts";
import { asRange, type RangeKey } from "@/lib/dashboard/ranges.ts";
import { stageNames } from "../info-panel.tsx";
import { Logo } from "../icons.tsx";
import { Columns } from "./columns.tsx";
import { Live, RangePicker } from "./controls.tsx";
import { compact, money, outcomeName, percent, when } from "./format.ts";
import { Faces, Satisfaction, Source } from "./satisfaction.tsx";

export function DashboardHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="top">
      <Logo size={40} />
      <div><h1>Assistant analytics</h1><p>Alumnx AI Labs</p></div>
      {children}
      <nav><a href="/">Open the chat</a></nav>
    </header>
  );
}

function Kpi({ label, value, now, before, period, note, extra }: { label: string; value: string; now: number; before?: number; period: string; note?: string; extra?: string }) {
  // Neither up nor down is good or bad here, so the change has no colour.
  const change = before ? Math.round(((now - before) / before) * 100) : null;
  return (
    <div className="card kpi">
      <h2>{label}</h2>
      <strong>{value}</strong>
      <p>{note}{note && change !== null && " · "}{change !== null && `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)}% vs ${period}`}</p>
      {extra && <p>{extra}</p>}
    </div>
  );
}

/** Longest first, one colour, with the number at the end of every bar. */
function Bars({ rows, show = (n) => String(n), all }: { rows: { name: string; value: number; note?: string }[]; show?: (n: number) => string; all: number }) {
  const max = Math.max(...rows.map((r) => r.value), 0);
  if (!rows.length) return <p className="none">Nothing in this period.</p>;
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.name} tabIndex={0} data-tip={`${r.name}: ${show(r.value)} (${percent(r.value, all)})${r.note ? `, ${r.note}` : ""}`}>
          <span>{r.name}</span>
          <div><i style={{ width: `calc((100% - 64px) * ${max ? r.value / max : 0})` }} /><b>{show(r.value)}</b></div>
        </li>
      ))}
    </ul>
  );
}

export function DashboardView({ data, range, spent, limit }: { data: Dashboard; range: RangeKey; spent: number; limit: number }) {
  const { totals, previous } = data;
  const period = asRange(range).days === 1 ? "yesterday by now" : `the ${asRange(range).days} days before`;
  const replies = data.outcomes.reduce((n, o) => n + o.count, 0);
  const typed = data.topics.reduce((n, t) => n + t.count, 0);
  return (
    <main className="dash">
      <DashboardHeader />
      <Live />
      <div className="body">
        <RangePicker value={range} />
        <div className="content">
          <section className="kpis" aria-label="Totals">
            <Kpi label="Conversations" value={compact(totals.conversations)} now={totals.conversations} before={previous?.conversations} period={period} />
            <Kpi label="Questions" value={compact(totals.questions)} now={totals.questions} before={previous?.questions} period={period} note={totals.conversations ? `${(totals.questions / totals.conversations).toFixed(1)} per conversation` : undefined} />
            <Kpi label="Tokens" value={compact(totals.tokens)} now={totals.tokens} before={previous?.tokens} period={period} note={totals.questions ? `${compact(Math.round(totals.tokens / totals.questions))} per question` : undefined} extra={totals.deletedTokens ? `+ ${compact(totals.deletedTokens)} from deleted chats` : undefined} />
            <Kpi label="Estimated cost" value={money(totals.cost)} now={totals.cost} before={previous?.cost} period={period} note={totals.questions ? `${money(totals.cost / totals.questions)} per question` : undefined} extra={totals.deletedCost ? `+ ${money(totals.deletedCost)} from deleted chats` : undefined} />
          </section>

          <section className="card wide">
            <h2>User satisfaction</h2>
            <p className="sub">Replies by how the user felt, and where that answer came from.</p>
            <Satisfaction human={data.human} ai={data.ai} waiting={data.waiting} />
          </section>

          <section className="card">
            <h2>What people ask about</h2>
            <p className="sub">Questions by type</p>
            <Bars rows={data.topics.map((t) => ({ name: t.name, value: t.count }))} all={typed} />
          </section>
          <section className="card">
            <h2>How replies ended</h2>
            <p className="sub">{data.corrected ? `The fact check corrected ${data.corrected} ${data.corrected === 1 ? "reply" : "replies"} before sending.` : "Every reply is fact-checked before it is sent."}</p>
            <Bars rows={data.outcomes.map((o) => ({ name: outcomeName[o.name] ?? o.name, value: o.count }))} all={replies} />
          </section>

          <section className="card">
            <h2>Tokens per {data.hourly ? "hour" : "day"}</h2>
            <p className="sub">Input and output together, including deleted chats</p>
            <Columns points={data.points} hourly={data.hourly} kind="tokens" />
          </section>
          <section className="card">
            <h2>Cost per {data.hourly ? "hour" : "day"}</h2>
            <p className="sub">US dollars at Google's list prices, including deleted chats</p>
            <Columns points={data.points} hourly={data.hourly} kind="cost" />
          </section>

          <section className="card">
            <h2>Where the money goes</h2>
            <p className="sub">Cost by step, including deleted chats</p>
            <Bars rows={data.stages.map((s) => ({ name: stageNames[s.stage] ?? s.stage, value: s.cost, note: `${s.calls} calls, ${compact(s.tokens)} tokens` }))} show={money} all={totals.cost + totals.deletedCost} />
            <div className="meter" role="group" aria-label="Daily spending limit">
              <p><span>Spent in the last 24 hours</span><b>{money(spent)} of {money(limit)}</b></p>
              <div><i style={{ width: `${Math.min(100, (spent / limit) * 100)}%` }} /></div>
              <p className="note">The assistant stops calling the AI at this limit.</p>
            </div>
          </section>
          <section className="card">
            <h2>Questions the document couldn't fully answer</h2>
            <p className="sub">Add these to the Knowledge Base next</p>
            {data.gaps.length ? (
              <ul className="gaps">
                {data.gaps.map((g) => <li key={g.question}><a href={`/dashboard/${g.conversationId}`}>{g.question}</a><small>{outcomeName[g.outcome]}{g.times > 1 && ` · asked ${g.times} times`} · {when(g.lastAt)}</small></li>)}
              </ul>
            ) : <p className="none">None in this period.</p>}
          </section>

          <section className="card wide">
            <h2>Conversations</h2>
            <p className="sub">The 25 most recent. Numbers are for the whole conversation. Open one to read it with its cost and ratings.</p>
            {data.conversations.length ? (
              <div className="scroll">
                <table>
                  <thead><tr><th>Conversation</th><th>Last message</th><th>Questions</th><th>Tokens</th><th>Cost</th><th><Source of="human" /></th><th><Source of="ai" /></th></tr></thead>
                  <tbody>
                    {data.conversations.map((c) => (
                      <tr key={c.id}><td><a href={`/dashboard/${c.id}`}>{c.title}</a></td><td>{when(c.updatedAt)}</td><td>{c.questions}</td><td>{c.tokens.toLocaleString("en-IN")}</td><td>{money(c.cost)}</td><td><Faces split={c.human} /></td><td><Faces split={c.ai} /></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="none">No conversations in this period. Choose a longer one above.</p>}
          </section>
        </div>
      </div>
    </main>
  );
}
