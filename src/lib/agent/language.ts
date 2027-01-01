import { contact } from "../config.ts";

/** The writing system the user typed in. Romanised Telugu and Hindi count as latin. */
export type Script = "latin" | "telugu" | "devanagari";

const count = (text: string, range: RegExp) => text.match(range)?.length ?? 0;

export function scriptOf(text: string): Script {
  const telugu = count(text, /[\u0C00-\u0C7F]/g);
  const devanagari = count(text, /[\u0900-\u097F]/g);
  if (telugu === 0 && devanagari === 0) return "latin";
  return telugu >= devanagari ? "telugu" : "devanagari";
}

/** Sent next to the search results, because the model otherwise answers "fee entha?" in Telugu script. */
export const replyStyle: Record<Script, string> = {
  latin:
    "Use the English alphabet with normal capital letters. If the user wrote English, reply in English. If they wrote Telugu or Hindi using English letters, reply in that language, also using English letters.",
  telugu: "Reply in Telugu, in Telugu script. Keep program names, fees, dates and 'incl. GST' as they are in the chunks.",
  devanagari: "Reply in Hindi, in Devanagari script. Keep program names, fees, dates and 'incl. GST' as they are in the chunks.",
};

/** Written by hand, so the last-resort reply never depends on a model. */
export const dontKnow: Record<Script, string> = {
  latin: `I don't have that information. Please ask the Alumnx team on WhatsApp at ${contact.whatsapp} or email ${contact.email}.`,
  telugu: `క్షమించండి, ఆ సమాచారం నా దగ్గర లేదు. దయచేసి Alumnx టీమ్‌ను WhatsApp ${contact.whatsapp} లేదా ${contact.email} ద్వారా సంప్రదించండి.`,
  devanagari: `माफ़ कीजिए, यह जानकारी मेरे पास नहीं है। कृपया Alumnx टीम से WhatsApp ${contact.whatsapp} या ${contact.email} पर संपर्क करें।`,
};

export const jobTexts: Record<"needResume" | "portalDown" | "fullDetails" | "found" | "nothing", Record<Script, string>> = {
  needResume: {
    latin: "Please attach your resume with the paperclip button (PDF or Word, up to 4 MB) and I'll find jobs that fit. Or tell me a role, like \"Python jobs in Hyderabad\".",
    telugu: "దయచేసి పేపర్‌క్లిప్ బటన్‌తో మీ రెజ్యూమె (PDF లేదా Word, 4 MB వరకు) పంపండి, మీకు సరిపోయే ఉద్యోగాలు చూపిస్తాను. లేదా \"Python jobs in Hyderabad\" లాగా ఒక రోల్ చెప్పండి.",
    devanagari: "कृपया पेपरक्लिप बटन से अपना रेज़्यूमे (PDF या Word, 4 MB तक) भेजें, मैं आपके लिए सही नौकरियाँ दिखाऊँगा। या \"Python jobs in Hyderabad\" जैसा कोई रोल बताएं।",
  },
  portalDown: {
    latin: "The jobs portal isn't answering right now. Please try again in a few minutes, or browse alumnx.com/jobs.",
    telugu: "జాబ్స్ పోర్టల్ ప్రస్తుతం స్పందించడం లేదు. కొన్ని నిమిషాల తర్వాత మళ్ళీ ప్రయత్నించండి, లేదా alumnx.com/jobs చూడండి.",
    devanagari: "जॉब्स पोर्टल अभी जवाब नहीं दे रहा है। कुछ मिनट बाद फिर कोशिश करें, या alumnx.com/jobs देखें।",
  },
  fullDetails: { latin: "Here is what the portal lists for this job. The full description is on the job page.", telugu: "ఈ ఉద్యోగం గురించి పోర్టల్‌లో ఉన్న వివరాలు ఇవి. పూర్తి వివరాలు జాబ్ పేజీలో ఉన్నాయి.", devanagari: "पोर्टल पर इस नौकरी की यही जानकारी है। पूरा विवरण जॉब पेज पर है।" },
  found: { latin: "These are the jobs that fit best right now.", telugu: "ప్రస్తుతం మీకు బాగా సరిపోయే ఉద్యోగాలు ఇవి.", devanagari: "अभी आपके लिए सबसे सही नौकरियाँ ये हैं।" },
  nothing: {
    latin: "I couldn't find a job that really fits right now. Try another role or city, or browse alumnx.com/jobs.",
    telugu: "ప్రస్తుతం మీకు నిజంగా సరిపోయే ఉద్యోగం దొరకలేదు. వేరే రోల్ లేదా నగరం చెప్పండి, లేదా alumnx.com/jobs చూడండి.",
    devanagari: "अभी आपके लिए सही नौकरी नहीं मिली। कोई और रोल या शहर बताएं, या alumnx.com/jobs देखें।",
  },
};

type Advice = { best: (job: string, partial: boolean) => string; unpaid: string; has: (skills: string) => string; lacks: (skills: string) => string; week: (week: number, skills: string) => string; separately: (skills: string) => string };
/** Short labels instead of full grammar, so any skill name fits in all three languages. */
export const jobAdvice: Record<Script, Advice> = {
  latin: {
    best: (job, partial) => (partial ? `The closest job right now is ${job}, but it is only a partial match.` : `The job that fits you best right now is ${job}.`),
    unpaid: "It is unpaid.",
    has: (skills) => `Skills you already have: ${skills}.`,
    lacks: (skills) => `Missing from your resume: ${skills}.`,
    week: (week, skills) => `Week ${week} of the AI FDE Accelerator teaches ${skills}.`,
    separately: (skills) => `Learn separately: ${skills}.`,
  },
  telugu: {
    best: (job, partial) => (partial ? `ప్రస్తుతం మీకు దగ్గరగా ఉన్న ఉద్యోగం: ${job}. కానీ ఇది పాక్షికంగా మాత్రమే సరిపోతుంది.` : `ప్రస్తుతం మీకు బాగా సరిపోయే ఉద్యోగం: ${job}.`),
    unpaid: "దీనికి జీతం లేదు.",
    has: (skills) => `మీకు ఇప్పటికే ఉన్న స్కిల్స్: ${skills}.`,
    lacks: (skills) => `మీ రెజ్యూమెలో లేని స్కిల్స్: ${skills}.`,
    week: (week, skills) => `AI FDE Accelerator Week ${week} లో నేర్పేవి: ${skills}.`,
    separately: (skills) => `విడిగా నేర్చుకోవాల్సినవి: ${skills}.`,
  },
  devanagari: {
    best: (job, partial) => (partial ? `अभी आपके सबसे करीब की नौकरी: ${job}। लेकिन यह सिर्फ़ आंशिक रूप से मेल खाती है।` : `अभी आपके लिए सबसे सही नौकरी: ${job}।`),
    unpaid: "इसमें वेतन नहीं है।",
    has: (skills) => `आपके पास पहले से ये स्किल्स हैं: ${skills}।`,
    lacks: (skills) => `आपके रेज़्यूमे में ये स्किल्स नहीं हैं: ${skills}।`,
    week: (week, skills) => `AI FDE Accelerator के Week ${week} में सिखाया जाता है: ${skills}।`,
    separately: (skills) => `अलग से सीखें: ${skills}।`,
  },
};
