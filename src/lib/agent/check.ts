import { contact } from "../config.ts";
import type { Passage } from "../kb/search.ts";
import { scriptOf } from "./language.ts";

/**
 * Checks a reply in plain code before the user sees it. A model cannot talk its way past this.
 *  - fact problems (wrong number, date, fee, name or link) stop the reply
 *  - style problems (missing "incl. GST", wrong script) only ask for a rewrite
 */
export type CheckResult = { facts: string[]; style: string[]; cited: string[]; verified: number };

const WORD_NUMBERS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10", twelve: "12",
};
/** The assistant can only talk. Saying it contacted the team would leave a customer waiting for nobody. */
const FALSE_ACTION = /\b(?:i|we)(?:'ve|’ve| have| will|'ll|’ll)? (?:already |also |just )?(?:shared?|forward(?:ed)?|inform(?:ed)?|notif(?:y|ied)|escalated?|pass(?:ed)?|sent|send|raised?|report(?:ed)?|registered|contact(?:ed)?)\b[^.!?]*\b(?:team|support|vijender|staff|department|ticket|complaint|request|details|issue|concern)\b/i;
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)";
/** Capitalised words that are not claims about Alumnx. */
const COMMON_NAMES = new Set(
  "ai alumnx labs fde whatsapp gst ist am pm i english telugu hindi india indian ok faq mon tue wed thu fri sat sun jan feb mar apr may jun jul aug sep oct nov dec sorry thanks thank hi hello namaste rs inr".split(" "),
);

export function normalise(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u0C66-\u0C6F]/g, (d) => String(d.charCodeAt(0) - 0x0c66)) // Telugu digits
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x0966)) // Devanagari digits
    .toLowerCase()
    .replace(/(?<=\d),(?=\d)/g, "")
    .replace(/\b(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/g, "$1")
    .replace(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*day s?\b|\b(mon|tues|wednes|thurs|fri|satur|sun)days?\b/g, (d) => d.slice(0, 3))
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1");
}

const numbersIn = (text: string) => text.match(/\d+(?:[.:]\d+)*/g) ?? [];
const datesIn = (text: string) => [
  ...[...text.matchAll(new RegExp(`\\b(\\d{1,2})(?: of)? ${MONTH}\\b`, "g"))].map((m) => `${m[1]} ${m[2]}`),
  ...[...text.matchAll(new RegExp(`\\b${MONTH} (\\d{1,2})\\b(?!\\d)`, "g"))].map((m) => `${m[2]} ${m[1]}`),
];
const moneyIn = (text: string) => [...text.matchAll(/(?:₹|\brs\.?|\binr) ?(\d+(?:\.\d+)?)/g)].map((m) => m[1]);
const linksIn = (text: string) => (text.match(/[\w.+-]+@[\w-]+\.[\w.]+|(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|in|org|io|ai)(?:\/\S*)?/gi) ?? []).map((l) => l.replace(/^https?:\/\/|[.,;:!?)\]]+$/gi, "").toLowerCase());

function namesIn(text: string): string[] {
  const names: string[] = [];
  for (const sentence of text.split(/(?<=[.!?:।])\s+|\n+/)) {
    const words = sentence.replace(/^[\s\-•"“(]+/, "").split(/[\s/]+/);
    words.forEach((word, i) => {
      const bare = word.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "").replace(/[’']s$/, "");
      if (i > 0 && /^[A-Z][A-Za-z.&-]+$/.test(bare)) names.push(bare);
    });
  }
  return names;
}

export const stripCitations = (text: string) =>
  text.replace(/\s*\[(?:c\d+(?:\s*,\s*c?\d+)*|none|partial)\](?:\s*,(?=\s*\[))?/gi, "").replace(/ +([.,!?।])/g, "$1").trim();

export const citedIds = (text: string) => [...new Set([...text.matchAll(/\[([^\]]*)\]/g)].flatMap((m) => m[1].match(/c\d+/gi) ?? []).map((id) => id.toLowerCase()))];

export function checkReply(reply: string, passages: Passage[], userMessage: string, askedQuestion = "", needsCitation = true): CheckResult {
  const facts: string[] = [];
  const style: string[] = [];
  const known = new Map(passages.map((p) => [p.id, p]));
  const cited = citedIds(reply);
  for (const id of cited) if (!known.has(id)) facts.push(`${id} is not one of the chunks you were given`);

  if (FALSE_ACTION.test(reply)) facts.push("you cannot contact the team or pass anything on, so ask the user to message them");

  const contacts = `whatsapp ${contact.whatsapp} ${contact.email} alumnx.com fde talent hunt accelerator personalised mentorship jobs board`;
  const text = stripCitations(reply).replaceAll(contact.whatsapp, "");
  const plain = normalise(text);
  const evidence = normalise([contacts, ...passages.map((p) => `${p.path} ${p.body}`)].join("\n"));

  const allowedNumbers = new Set(numbersIn(evidence));
  for (const [word, digit] of Object.entries(WORD_NUMBERS)) if (new RegExp(`\\b${word}\\b`).test(evidence)) allowedNumbers.add(digit);
  // "With your 3 years of experience" repeats the user, it is not a claim about Alumnx.
  for (const m of normalise(userMessage).matchAll(/(\d+)\+? ?(?:years?|yrs?|months?)/g)) allowedNumbers.add(m[1]);
  // The same goes for the year they graduate and the place they came in. A date such as "4th January" is still a claim.
  for (const m of userMessage.matchAll(/(?:graduat\w*|pass(?:ed|ing)?[ -]?out|(?:class|batch) of)\D{0,12}((?:19|20)\d\d)/gi)) allowedNumbers.add(m[1]);
  for (const m of userMessage.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)\\b(?! (?:of )?${MONTH})`, "gi"))) allowedNumbers.add(m[1]);

  const numbers = numbersIn(plain.replace(/^\s*\d+[.)] /gm, ""));
  const missing = new Set(numbers.filter((n) => !allowedNumbers.has(n) && !allowedNumbers.has(n.replace(/:00$/, ""))));
  for (const n of missing) facts.push(`the number ${n} is not in the chunks`);

  const knownDates = new Set(datesIn(evidence));
  for (const d of new Set(datesIn(plain))) if (!knownDates.has(d)) facts.push(`the date ${d} is not in the chunks`);

  const knownMoney = new Set(moneyIn(evidence));
  const money = new Set(moneyIn(plain));
  for (const m of money) if (!knownMoney.has(m) && !missing.has(m)) facts.push(`the amount ₹${m} is not in the chunks`);

  for (const link of new Set(linksIn(text))) if (!evidence.includes(link.replace(/^www\./, ""))) facts.push(`the link ${link} is not in the chunks`);

  const sources = `${evidence} ${normalise(userMessage)} ${normalise(askedQuestion)}`;
  for (const name of new Set(namesIn(text.replace(/\S+@\S+|\S+\.(?:com|in)\S*/g, "")))) {
    const word = normalise(name).replace(/\.$/, "");
    const stem = word.replace(/s$/, "");
    if (!COMMON_NAMES.has(word) && !COMMON_NAMES.has(stem) && !sources.includes(stem)) facts.push(`"${name}" is not in the chunks`);
  }

  if (needsCitation && passages.length && !cited.length && !/^\s*\[none\]/i.test(reply)) style.push("put the chunk id, like [c10], after each fact");

  const needsGst = [...money].some((m) => new RegExp(`₹ ?${m.replace(".", "\\.")} incl\\. gst`).test(evidence));
  if (needsGst && !/gst|జీఎస్టీ|జిఎస్టి|जीएसटी/i.test(text)) style.push('say "incl. GST" next to the fee, as the chunk does');

  const wanted = scriptOf(userMessage);
  const got = scriptOf(text);
  if (wanted !== got) {
    style.push(wanted === "latin" ? "use only English letters, in the user's language" : `write in ${wanted === "telugu" ? "Telugu" : "Devanagari"} script`);
  }

  return { facts, style, cited: cited.filter((id) => known.has(id)), verified: numbers.length - missing.size };
}
