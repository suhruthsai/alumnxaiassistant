"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Stage } from "@/lib/agent/run.ts";
import type { ChatEvent, ChatMessage, ConversationSummary } from "@/lib/types.ts";
import type { Rating } from "@/lib/ratings.ts";
import type { Profile } from "@/lib/resume/profile.ts";
import { EnquiryPanel } from "./enquiry-panel.tsx";
import { ChatInfo, MessageInfo, ProfilePanel } from "./info-panel.tsx";
import { BackIcon, ChartIcon, Logo, NewChatIcon, PersonIcon, TrashIcon } from "./icons.tsx";
import { listTime } from "./format.ts";
import { Thread } from "./thread.tsx";
import { Composer } from "./composer.tsx";

const stageText: Record<Stage, string> = {
  reading: "reading your resume…",
  jobs: "searching Alumnx Jobs…",
  thinking: "typing…",
  searching: "searching the knowledge base…",
  writing: "typing…",
  checking: "checking the facts…",
};
const offline = "Couldn't reach the assistant. Check your connection and try again.";

export function ChatApp() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState<{ text: string; retry?: { text: string; file: File | null } } | null>(null);
  const [chatOpen, setChatOpen] = useState(false); // phones show the list or the chat, not both
  const [info, setInfo] = useState<string | "chat" | "profile" | "enquiry" | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pick = () => picker.current?.click();
  const [loading, setLoading] = useState(false);
  /** The chat on screen now. A reply that arrives after the user moved on must not land in the wrong chat. */
  const viewing = useRef(0);

  const refreshList = useCallback(async () => {
    const response = await fetch("/api/conversations").catch(() => null);
    if (response?.ok) setConversations(await response.json());
  }, []);
  useEffect(() => void refreshList(), [refreshList]);

  function choose(picked: File | null) {
    if (picked && picked.size > 4 * 1024 * 1024) return setError({ text: "That file is over 4 MB. Please choose a smaller one." });
    setError(null);
    setFile(picked);
    if (picked) setChatOpen(true);
  }

  async function openProfile() {
    const response = await fetch("/api/profile").catch(() => null);
    setProfile(response?.ok ? await response.json() : null);
    setInfo("profile");
  }

  async function removeProfile() {
    if (!window.confirm("Delete your resume profile? This can't be undone.")) return;
    const response = await fetch("/api/profile", { method: "DELETE" }).catch(() => null);
    if (response?.ok) setProfile(null);
    else setError({ text: "Couldn't delete your profile. Please try again." });
  }

  function show(id: string | null) {
    viewing.current++;
    setActiveId(id);
    setMessages([]);
    setError(null);
    setInfo(null);
    setStage(null);
    setLoading(false);
    setChatOpen(true);
  }

  async function open(id: string) {
    show(id);
    const view = viewing.current;
    setLoading(true);
    const response = await fetch(`/api/conversations/${id}`).catch(() => null);
    if (view !== viewing.current) return;
    setLoading(false);
    if (response?.ok) setMessages(await response.json());
    else setError({ text: "Couldn't open this chat. Please try again." });
  }

  async function remove(conversation: ConversationSummary) {
    if (!window.confirm(`Delete the chat "${conversation.title}"? This can't be undone.`)) return;
    const response = await fetch(`/api/conversations/${conversation.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) return setError({ text: "Couldn't delete the chat. Please try again." });
    setConversations((list) => list.filter((c) => c.id !== conversation.id));
    if (conversation.id === activeId) {
      show(null);
      setChatOpen(false);
    }
  }

  /** Shows the choice at once, and puts the old one back if it could not be saved. */
  async function rate(id: string, feedback: Rating | null) {
    const before = messages.find((m) => m.id === id)?.feedback ?? null;
    const set = (value: Rating | null) => setMessages((list) => list.map((m) => (m.id === id ? { ...m, feedback: value } : m)));
    set(feedback);
    const response = await fetch(`/api/messages/${id}/feedback`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feedback }) }).catch(() => null);
    if (response?.ok) return;
    set(before);
    setError({ text: "Couldn't save your rating. Please try again." });
  }

  async function send(text: string, resume: File | null = null) {
    const view = viewing.current;
    const here = () => view === viewing.current;
    const draft: ChatMessage = { id: `draft-${Date.now()}`, role: "user", content: text || "Here is my resume. Which jobs fit me?", attachment: resume && { kind: /\.pdf$/i.test(resume.name) ? "PDF" : "Word", bytes: resume.size }, createdAt: new Date().toISOString() };
    setMessages((list) => [...list, draft]);
    setError(null);
    setStage(resume ? "reading" : "thinking");
    const fail = (message: string) => {
      if (!here()) return;
      setMessages((list) => list.filter((m) => m.id !== draft.id));
      setError({ text: message, retry: { text, file: resume } });
    };

    try {
      let body: BodyInit = JSON.stringify({ conversationId: activeId, message: text });
      if (resume) {
        const form = new FormData();
        form.set("message", text);
        if (activeId) form.set("conversationId", activeId);
        form.set("resume", resume);
        body = form;
      }
      // For a form the browser must set the content type itself, because it adds the boundary.
      const response = await fetch("/api/chat", { method: "POST", body, ...(!resume && { headers: { "Content-Type": "application/json" } }) });
      if (!response.ok || !response.body) {
        const problem = (await response.json().catch(() => null)) as { error?: string } | null;
        // Sending the same unreadable file again cannot work, so only offer that for other problems.
        fail(problem?.error ?? offline);
        if (response.status === 422) setError({ text: problem?.error ?? offline });
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          const event = JSON.parse(line) as ChatEvent;
          if (event.type === "stage" && here()) setStage(event.stage);
          if (event.type === "error") return fail(event.message);
          if (event.type === "done") {
            finished = true;
            void refreshList();
            if (here()) {
              setActiveId(event.conversationId);
              setMessages((list) => [...list.filter((m) => m.id !== draft.id), event.userMessage, event.reply]);
            }
          }
        }
      }
      if (!finished) fail(offline);
    } catch {
      fail(offline);
    } finally {
      if (here()) setStage(null);
    }
  }

  const infoMessage = messages.find((m) => m.id === info);
  const infoOpen = info === "chat" || info === "profile" || info === "enquiry" || !!infoMessage;

  return (
    <main className={`app${chatOpen ? " chat-open" : ""}${infoOpen ? " info-open" : ""}`}>
      <aside className="sidebar" aria-label="Your chats">
        <header className="bar">
          <Logo size={38} />
          <h1>Alumnx AI Labs</h1>
          <a className="icon-button" href="/dashboard" aria-label="Analytics dashboard" title="Analytics dashboard"><ChartIcon /></a>
          <button className="icon-button" onClick={openProfile} aria-label="Your resume profile" title="Your resume profile"><PersonIcon /></button>
          <button className="icon-button" onClick={() => show(null)} aria-label="New chat" title="New chat"><NewChatIcon /></button>
        </header>
        <ul className="chat-list">
          {conversations.map((c) => (
            <li key={c.id} className={c.id === activeId ? "active" : ""}>
              <button className="chat-row" onClick={() => open(c.id)} aria-current={c.id === activeId}>
                <Logo size={46} />
                <span className="chat-row-text">
                  <span className="chat-row-top"><strong>{c.title}</strong><time dateTime={c.updatedAt} suppressHydrationWarning>{listTime(c.updatedAt)}</time></span>
                  <span className="chat-row-preview">{c.preview}</span>
                </span>
              </button>
              <button className="icon-button delete" onClick={() => remove(c)} aria-label={`Delete chat ${c.title}`} title="Delete chat"><TrashIcon /></button>
            </li>
          ))}
        </ul>
        {!conversations.length && (
          <div className="empty-list">
            <p>Your chats will appear here.</p>
            <button className="primary" onClick={() => show(null)}>Start a chat</button>
          </div>
        )}
      </aside>

      <section className="chat" aria-label="Chat">
        <header className="bar">
          <button className="icon-button back" onClick={() => { setChatOpen(false); setInfo(null); }} aria-label="Back to chats"><BackIcon /></button>
          <button className="chat-title" onClick={() => setInfo("chat")} aria-label="Chat info: tokens and cost">
            <Logo size={40} />
            <span><strong>Alumnx AI Labs Assistant</strong><small aria-live="polite">{stage ? stageText[stage] : "online"}</small></span>
          </button>
        </header>
        <Thread messages={messages} busy={!!stage} loading={loading} onInfo={setInfo} onSuggest={send} onPick={pick} onRate={rate} onEnquire={() => setInfo("enquiry")} />
        {error && (
          <div className="error" role="alert">
            <span>{error.text}</span>
            {error.retry && <button onClick={() => send(error.retry!.text, error.retry!.file)}>Try again</button>}
          </div>
        )}
        <input ref={picker} type="file" hidden accept=".pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { choose(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        <Composer busy={!!stage} file={file} onPick={pick} onFile={choose} onSend={send} />
      </section>

      {infoOpen && (
        <aside className="info" aria-label={infoMessage ? "Message info" : info === "profile" ? "Your resume profile" : info === "enquiry" ? "Ask the team to contact me" : "Chat info"}>
          {info === "enquiry" ? <EnquiryPanel onClose={() => setInfo(null)} /> : info === "profile" ? <ProfilePanel profile={profile} onClose={() => setInfo(null)} onDelete={removeProfile} /> : infoMessage ? <MessageInfo message={infoMessage} onClose={() => setInfo(null)} /> : <ChatInfo messages={messages} onClose={() => setInfo(null)} onOpen={setInfo} />}
        </aside>
      )}
    </main>
  );
}
