import { useEffect, useRef, useState } from "react";
import { interests, KEEP_DAYS, type SavedEnquiry } from "@/lib/enquiry-form.ts";
import { listTime } from "./format.ts";
import { Header } from "./info-panel.tsx";

type Problem = { text: string; field?: string };
const offline: Problem = { text: "Couldn't reach the server. Please try again." };

export function EnquiryPanel({ onClose }: { onClose: () => void }) {
  const [saved, setSaved] = useState<SavedEnquiry | null>(null);
  const [state, setState] = useState<"loading" | "form" | "sending" | "saved">("loading");
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (problem?.field) form.current?.querySelector<HTMLElement>(`[name="${problem.field}"]`)?.focus();
  }, [problem]);

  useEffect(() => {
    let here = true;
    fetch("/api/enquiries").then((r) => (r.ok ? r.json() : null)).catch(() => null).then((found: SavedEnquiry | null) => {
      if (!here) return;
      setSaved(found);
      setState(found ? "saved" : "form");
    });
    return () => { here = false; };
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = new FormData(event.currentTarget);
    setProblem(null);
    setState("sending");
    const response = await fetch("/api/enquiries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...Object.fromEntries(typed), consent: typed.has("consent") }) }).catch(() => null);
    const answer = await response?.json().catch(() => null);
    if (response?.ok && answer) {
      setSaved(answer);
      return setState("saved");
    }
    setProblem(answer?.error ? { text: answer.error, field: answer.field } : offline);
    setState("form");
  }

  async function remove() {
    if (!window.confirm("Delete your request? This can't be undone.")) return;
    const response = await fetch("/api/enquiries", { method: "DELETE" }).catch(() => null);
    if (!response?.ok) return setProblem(offline);
    setProblem(null);
    setSaved(null);
    setState("form");
  }

  const wrong = (field: string) => (problem?.field === field ? { "aria-invalid": true, "aria-describedby": "enquiry-problem" } : {});
  const message = problem && <p id="enquiry-problem" className="problem" role="alert">{problem.text}</p>;
  return (
    <>
      <Header title="Ask the team to contact me" onClose={onClose} />
      <div className="info-body">
        {state === "loading" && <p className="hint">Opening…</p>}
        {state === "saved" && saved && (
          <section role="status">
            <p className="headline">Your request is saved</p>
            <p className="hint">{saved.interest} · {listTime(saved.savedAt)}</p>
            <p className="hint">This app is a Talent Hunt demo, so a call back isn't promised. For a quick answer, message Alumnx on <a href="https://wa.me/919949014298" target="_blank" rel="noreferrer">WhatsApp</a>.</p>
            {message}
            <div className="row"><button className="primary" onClick={() => setState("form")}>Send another</button><button className="danger" onClick={remove}>Delete my request</button></div>
          </section>
        )}
        {(state === "form" || state === "sending") && (
          <form ref={form} className="enquiry" onSubmit={save} noValidate>
            <label>Your name<input name="name" autoComplete="name" maxLength={60} {...wrong("name")} /></label>
            <label>Mobile or WhatsApp number<input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="98765 43210" {...wrong("phone")} /></label>
            <label>What is it about?<select name="interest" defaultValue={interests[0]} {...wrong("interest")}>{interests.map((i) => <option key={i}>{i}</option>)}</select></label>
            <label>Anything else? (optional)<textarea name="note" rows={3} maxLength={300} {...wrong("note")} /></label>
            <label className="tick"><input name="consent" type="checkbox" {...wrong("consent")} /><span>The Alumnx team may contact me about this.</span></label>
            <p className="hint">Your name and number are never sent to the AI or shown on the dashboard. You can delete them here any time. They are removed after {KEEP_DAYS} days.</p>
            {message}
            <button className="primary" disabled={state === "sending"}>{state === "sending" ? "Saving…" : "Save my request"}</button>
          </form>
        )}
      </div>
    </>
  );
}
