/** Cities, in one place. "Bangalore" must find "Bengaluru", and must never find Hyderabad. */
const SAME_CITY: Record<string, string[]> = {
  Bengaluru: ["bangalore", "banglore", "bengalore", "bengaluru", "blr", "బెంగళూరు", "బెంగుళూరు", "बेंगलुरु", "बैंगलोर", "बंगलौर", "बेंगलूरु"],
  Hyderabad: ["hyderabad", "secunderabad", "hydrabad", "hyd", "హైదరాబాద్", "హైదరాబాదు", "हैदराबाद"],
  Chennai: ["chennai", "madras", "చెన్నై", "चेन्नई"],
  Mumbai: ["mumbai", "bombay", "navi mumbai", "ముంబై", "मुंबई"],
  Pune: ["pune", "poona", "పూణే", "పుణె", "पुणे"],
  Delhi: ["delhi", "new delhi", "ఢిల్లీ", "दिल्ली"],
  Gurugram: ["gurugram", "gurgaon", "గుర్గావ్", "गुरुग्राम", "गुड़गांव"],
  Noida: ["noida", "greater noida", "నోయిడా", "नोएडा"],
  Kolkata: ["kolkata", "calcutta", "కోల్‌కతా", "कोलकाता"],
  Visakhapatnam: ["visakhapatnam", "vizag", "విశాఖపట్నం", "వైజాగ్", "विशाखापत्तनम"],
  Vijayawada: ["vijayawada", "విజయవాడ", "विजयवाड़ा"],
  Kochi: ["kochi", "cochin", "కొచ్చి", "कोच्चि"],
  Thiruvananthapuram: ["thiruvananthapuram", "trivandrum"],
  Ahmedabad: ["ahmedabad", "అహ్మదాబాద్", "अहमदाबाद"],
  Jaipur: ["jaipur", "जयपुर"],
  Indore: ["indore", "इंदौर"],
  Coimbatore: ["coimbatore", "కోయంబత్తూరు", "कोयंबटूर"],
};
const NAMES = new Map(Object.entries(SAME_CITY).flatMap(([city, names]) => names.map((name) => [name, city] as const)));
/** Several cities under one name. */
const REGIONS: Record<string, string[]> = { "delhi ncr": ["Delhi", "Gurugram", "Noida", "Faridabad", "Ghaziabad"], ncr: ["Delhi", "Gurugram", "Noida", "Faridabad", "Ghaziabad"] };
const NOT_A_CITY = /^(india|bharat|remote|online|work from home|wfh|any|anywhere|any city|all|all cities|all over india|pan india|other cities)$/;

/** "Bangalore, India", "Bengaluru" and "Greater Bengaluru Area" are one city. */
export function cityName(place: string): string {
  const plain = place.split(",")[0].toLowerCase().replace(/\b(metropolitan region|metropolitan area|metro|urban|district|area|city|division)\b/g, " ").replace(/\s+/g, " ").trim();
  return NAMES.get(plain) ?? NAMES.get(plain.replace(/^greater /, "")) ?? plain.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());
}

/** The cities in a wish: "Pune or Mumbai" is two, "Bengaluru, India" is one, "India" is none. */
export function citiesIn(wish: string | null | undefined): string[] {
  const parts = (wish ?? "").split(/,|\/|&|\bor\b|\band\b/i).map((part) => part.trim().toLowerCase()).filter((part) => part && !NOT_A_CITY.test(part));
  return [...new Set(parts.flatMap((part) => REGIONS[part] ?? [cityName(part)]))];
}

/** The safety net: finds a city the user wrote, in case the model does not pass it on. "Not in Pune" and "I am from Pune" ask for something else. */
export function citiesNamed(message: string): string[] {
  const text = message.toLowerCase();
  if (/\b(not|except|other than|outside|from|live|living|based|leave|leaving|relocate)\b/.test(text)) return [];
  const found = [...NAMES].filter(([name]) => new RegExp(`(?<![\\p{L}\\p{M}])${name}${/^[a-z ]+$/.test(name) ? "(?![\\p{L}\\p{M}])" : ""}`, "u").test(text));
  return [...new Set(found.map(([, city]) => city))];
}

const country = (place: string) => place.split(",").pop()!.trim().toLowerCase();
export const inIndia = (places: string[]) => places.some((place) => country(place) === "india");
/** Only a place the listing names counts. "India" is not Bengaluru, and a remote job is not in Bengaluru either. */
export const inCity = (places: string[], cities: string[]) => places.some((place) => cities.includes(cityName(place)) || place.split(",").slice(0, -1).some((part) => cities.includes(cityName(part))));

/** The city the user asked for comes first, so a job open in six cities does not look like the wrong one. */
export function tidyPlaces(places: string[], first: string[]): string[] {
  const names = places.map((place) => (place.includes(",") ? [cityName(place), ...place.split(",").slice(1).map((part) => part.trim())].join(", ") : place));
  const wanted = (place: string) => (first.includes(cityName(place)) ? 0 : 1);
  return [...new Set(names)].sort((a, b) => wanted(a) - wanted(b));
}
