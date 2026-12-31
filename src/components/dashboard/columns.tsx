"use client";

import { useState, type KeyboardEvent } from "react";
import type { Point } from "@/lib/dashboard/analytics.ts";
import { compact, money, slotLabel } from "./format.ts";

/** Rounds the top of the axis up to a clean number: 1, 2, 4, 5 or 10 times a power of ten. */
export function niceTop(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 10].map((n) => n * power).find((n) => n >= max * 0.9999)!;
}

type Props = { points: Point[]; hourly: boolean; kind: "tokens" | "cost" };
const valueOf = (p: Point, kind: Props["kind"]) => (kind === "cost" ? p.cost : p.input + p.output);

/** One measure per chart. Tokens and cost have different scales, so they never share an axis. */
export function Columns({ points, hourly, kind }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const show = kind === "cost" ? money : compact;
  const max = Math.max(...points.map((p) => valueOf(p, kind)));
  const top = niceTop(max);
  const every = Math.max(1, Math.ceil(points.length / 7));
  const point = active === null ? null : points[active];

  function move(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setActive((i) => Math.min(points.length - 1, Math.max(0, i === null ? points.length - 1 : i + step)));
  }

  return (
    <>
      <div className="columns" tabIndex={0} role="group" aria-label={`${kind === "cost" ? "Cost" : "Tokens"} per ${hourly ? "hour" : "day"}. Use the left and right arrow keys to read each one.`} onKeyDown={move} onFocus={(e) => { if (e.target.matches(":focus-visible")) setActive(points.length - 1); }} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}>
        {[1, 0.5, 0].map((part) => <div key={part} className="grid" style={{ bottom: `calc(var(--axis) + (100% - var(--axis)) * ${part} * .92)` }}><span>{show(top * part)}</span></div>)}
        <div className={points.length > 10 ? "slots many" : "slots"}>
          {points.map((p, i) => {
            // Counted from the right, so the newest day always has its name. A narrow chart hides every second name.
            const back = points.length - 1 - i;
            return <div key={p.at} className={i === active ? "slot active" : "slot"} onPointerEnter={() => setActive(i)}>
              <div className="plot"><i style={{ height: `${(valueOf(p, kind) / top) * 92}%` }} /></div>
              <span className={(back / every) % 2 === 1 ? "second" : undefined}>{back % every === 0 ? slotLabel(p.at, hourly) : ""}</span>
            </div>;
          })}
        </div>
        {point && active !== null && (
          <div className="tip" role="status" style={active < points.length / 2 ? { left: `calc(var(--ticks) + (100% - var(--ticks)) * ${(active + 1) / points.length})` } : { right: `calc((100% - var(--ticks)) * ${(points.length - active) / points.length})` }}>
            <strong>{kind === "cost" ? money(point.cost) : (point.input + point.output).toLocaleString("en-IN")}</strong>
            <span>{slotLabel(point.at, hourly, true)}</span>
            {kind === "tokens" && <span>{point.input.toLocaleString("en-IN")} in · {point.output.toLocaleString("en-IN")} out</span>}
            <span>{point.questions} {point.questions === 1 ? "question" : "questions"}</span>
          </div>
        )}
      </div>
      <details className="as-table">
        <summary>Show as a table</summary>
        <div className="scroll">
          <table>
            <thead><tr><th>{hourly ? "Hour" : "Day"}</th><th>Questions</th>{kind === "tokens" ? <><th>Tokens in</th><th>Tokens out</th></> : <th>Cost</th>}</tr></thead>
            <tbody>{points.filter((p) => p.questions || p.input || p.cost).reverse().map((p) => <tr key={p.at}><td>{slotLabel(p.at, hourly, true)}</td><td>{p.questions}</td>{kind === "tokens" ? <><td>{p.input.toLocaleString("en-IN")}</td><td>{p.output.toLocaleString("en-IN")}</td></> : <td>{money(p.cost)}</td>}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </>
  );
}
