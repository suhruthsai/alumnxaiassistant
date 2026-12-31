import { contact } from "../config.ts";

/** Removes personal contact details before anything is saved or sent to Gemini. Alumnx's own details stay. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (email) => (email.toLowerCase().endsWith("alumnx.com") ? email : "[email removed]"))
    .replace(/(?<![\d₹])\+?\d[\d\s()-]{8,16}\d(?!\d)/g, (match) => {
      const digits = match.replace(/\D/g, "");
      // "2019 - 2021 2021" in a resume is a list of years, not a phone number.
      const isYears = !match.startsWith("+") && /(?<!\d)(?:19|20)\d\d(?!\d)/.test(match);
      const isPhone = digits.length >= 10 && digits.length <= 13 && !isYears;
      return !isPhone || contact.whatsapp.replace(/\D/g, "").endsWith(digits.slice(-10)) ? match : "[phone removed]";
    });
}
