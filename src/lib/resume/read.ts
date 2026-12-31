import { redact } from "../agent/redact.ts";

/** Reads a resume in memory. The file is never written to disk, saved or sent to anyone. */
export const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 12;
const MAX_CHARS = 14_000;
const MAX_UNZIPPED = 40 * 1024 * 1024;

export class ResumeError extends Error {}

/** The first bytes say what a file really is. Its name and the browser's label can be wrong or forged. */
function kindOf(bytes: Uint8Array): "PDF" | "Word" {
  const start = Buffer.from(bytes.subarray(0, 8)).toString("latin1");
  if (Buffer.from(bytes.subarray(0, 1024)).toString("latin1").includes("%PDF-")) return "PDF";
  if (start.startsWith("\xD0\xCF\x11\xE0")) throw new ResumeError("That's an old Word file (.doc). Please save it as .docx or PDF and send it again.");
  if (start.startsWith("PK\x03\x04") && Buffer.from(bytes).includes("word/document.xml")) return "Word";
  throw new ResumeError("I can only read PDF or Word (.docx) resumes. Please send one of those.");
}

/** A tiny Word file can unpack to gigabytes. The sizes are listed in the file, so check before unpacking. */
function checkUnzippedSize(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes);
  let total = 0;
  for (let at = buffer.indexOf("PK\x01\x02", 0, "latin1"); at >= 0 && at + 46 <= buffer.length; at = buffer.indexOf("PK\x01\x02", at + 46, "latin1")) total += buffer.readUInt32LE(at + 24);
  if (total > MAX_UNZIPPED) throw new ResumeError("That Word file is too large to open. Please send a PDF instead.");
}

async function textOf(bytes: Uint8Array, kind: "PDF" | "Word"): Promise<string> {
  if (kind === "Word") {
    checkUnzippedSize(bytes);
    const { default: mammoth } = await import("mammoth");
    return (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
  }
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  if (pdf.numPages > MAX_PAGES) throw new ResumeError(`That PDF has ${pdf.numPages} pages. Please send a resume of up to ${MAX_PAGES} pages.`);
  return (await extractText(pdf, { mergePages: false })).text.join("\n");
}

const HEADINGS = /\b(resume|curriculum|vitae|cv|profile|summary|objective|experience|education|skills?|projects?|contact|engineer|developer|analyst|scientist|manager|designer|intern|student|consultant|architect|chef|teacher|bachelor|master|university|college|institute|technolog\w*|hyderabad|bengaluru|bangalore|chennai|mumbai|pune|delhi|india|python|java|javascript|react|sql)\b/i;

/** The name is almost always one of the first lines. Every later mention goes too, such as "Asha's portfolio". */
export function findName(text: string): string | null {
  const labelled = text.match(/^\s*(?:full )?name\s*[:\-–]\s*(.+)$/im)?.[1];
  const first = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5);
  for (const line of [labelled, ...first]) {
    const candidate = line?.split(/\s*[|,•·–]\s*|\s{3,}|\t|\s[+(]?\d|\s\S+@/)[0].trim();
    if (candidate && !HEADINGS.test(candidate) && /^(?:[\p{L}][\p{L}.'’-]*)(?:\s+[\p{L}][\p{L}.'’-]*){0,4}$/u.test(candidate) && /^\p{Lu}/u.test(candidate) && candidate.length <= 50) return candidate;
  }
  return null;
}

const PRIVATE_LINE = /^\s*(?:father|mother|husband|wife|spouse|date of birth|d\.?o\.?b|birth|gender|sex|marital|religion|caste|nationality|passport|aadhaa?r|pan\b|blood|permanent address|address|current address)[^:\n]{0,20}[:\-–].*$/gim;

/** Any web address can lead to the person: a portfolio, a GitHub page, a live demo. */
const WEB_ADDRESS = /(?:https?:\/\/|www\.)[^\s|,)<>]+|(?<![\w@.-])(?:[A-Za-z0-9-]+\.)+(?:com|in|org|net|io|dev|app|ai|me|co|edu|tech|site|xyz|info|page|link|online|studio|cloud)(?![\w-]|\.\w)(?:\/[^\s|,)<>]*)?/g;
/** Tools whose names look like web addresses. */
const TOOL_NAMES = /^(?:asp|ado|vb|ml)\.net$|^(?:socket|draw)\.io$|^(?:fast|h2o)\.ai$/i;

/** Requests to Gemini can be read by the organisers, so everything that identifies the person is removed first. */
export function anonymise(text: string): string {
  const name = findName(text);
  const city = text.match(PRIVATE_LINE)?.join(" ").match(/\b(hyderabad|secunderabad|bengaluru|bangalore|chennai|mumbai|pune|delhi|noida|gurugram|gurgaon|kolkata|ahmedabad|visakhapatnam|vijayawada|warangal|kochi|coimbatore|jaipur|indore)\b/i)?.[0];
  let clean = redact(text)
    .replace(PRIVATE_LINE, "")
    .replace(/\b(?:linkedin|github|gitlab|leetcode|medium|behance|kaggle|hackerrank)\.com\/[^\s|,)<>]*/gi, "[link removed]")
    .replace(WEB_ADDRESS, (address) => (TOOL_NAMES.test(address) ? address : "[link removed]"));
  if (name) {
    const parts = name.split(/\s+/).filter((part) => part.replace(/\W/g, "").length > 2);
    for (const part of [name, ...parts]) {
      const pattern = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      clean = clean.replace(new RegExp(`(?<!\\p{L})${pattern}(?!\\p{L})`, "giu"), "[name]");
    }
    // Usernames join the name to something else, such as "ashatester99" or "demo-ashas-projects".
    for (const part of parts.filter((p) => p.length >= 5)) clean = clean.replace(new RegExp(`[\\w.-]*${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\w.-]*`, "giu"), "[name]");
    clean = clean.replace(/\[name\](?:[\s.]*(?:\p{Lu}\b\.?)?[\s.]*\[name\])*/gu, "[name]");
  }
  return `${city ? `Location: ${city}\n` : ""}${clean}`;
}

export async function readResume(bytes: Uint8Array): Promise<{ text: string; kind: "PDF" | "Word" }> {
  if (bytes.length > MAX_BYTES) throw new ResumeError("That file is over 4 MB. Please send a smaller one.");
  const kind = kindOf(bytes);
  let raw: string;
  try {
    raw = await textOf(bytes, kind);
  } catch (error) {
    if (error instanceof ResumeError) throw error;
    if (/password/i.test((error as Error).message)) throw new ResumeError("That PDF is locked with a password. Please send an unlocked copy.");
    throw new ResumeError("I couldn't open that file. It may be damaged. Please send it again as a PDF or .docx.");
  }
  const text = raw.normalize("NFKC").replace(/\u0000/g, "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  if (text.replace(/\W/g, "").length < 120) throw new ResumeError("I couldn't find text in that file. It may be a scan or photo. Please send a PDF or Word file where the text can be selected.");
  return { text: anonymise(text).slice(0, MAX_CHARS), kind };
}
