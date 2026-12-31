import { useRef, useState } from "react";
import { fileSize } from "./format.ts";
import { ClipIcon, CloseIcon, FileIcon, SendIcon } from "./icons.tsx";

const MAX = 1000;

type Props = { busy: boolean; file: File | null; onPick: () => void; onFile: (file: File | null) => void; onSend: (text: string, file: File | null) => void };

export function Composer({ busy, file, onPick, onFile, onSend }: Props) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const ready = (!!text.trim() || !!file) && !busy;

  function submit() {
    if (!ready) return;
    onSend(text.trim(), file);
    setText("");
    onFile(null);
    if (box.current) box.current.style.height = "auto";
    box.current?.focus();
  }

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {file && (
        <div className="picked">
          <FileIcon /><span><strong>{file.name}</strong><small>{fileSize(file.size)} · Read once, not saved. Your name, phone and email are removed first.</small></span>
          <button type="button" className="icon-button" onClick={() => onFile(null)} aria-label="Remove file"><CloseIcon size={18} /></button>
        </div>
      )}
      <button type="button" className="icon-button clip" onClick={onPick} disabled={busy} aria-label="Attach your resume (PDF or Word)" title="Attach your resume"><ClipIcon /></button>
      <textarea
        ref={box}
        rows={1}
        value={text}
        maxLength={MAX}
        placeholder={file ? "Add a note, like “Hyderabad only”" : "Type a message"}
        aria-label="Type a message"
        onChange={(e) => {
          setText(e.target.value);
          e.target.style.height = "auto";
          e.target.style.height = `${Math.min(e.target.scrollHeight, 132)}px`;
        }}
        onKeyDown={(e) => {
          // isComposing: Enter also confirms a word in Telugu and Hindi keyboards.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      <button type="submit" className="send" disabled={!ready} aria-label="Send"><SendIcon /></button>
    </form>
  );
}
