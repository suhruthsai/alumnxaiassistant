/** Makes "React.js", "ReactJS" and "react" the same skill, so ranking compares meaning and not spelling. */
const ALIASES: Record<string, string> = {
  js: "javascript", ecmascript: "javascript", ts: "typescript", reactjs: "react", "react js": "react", nextjs: "next js", nodejs: "node js", node: "node js",
  vuejs: "vue", "vue js": "vue", angularjs: "angular", golang: "go", py: "python", python3: "python", "c sharp": "c#", dotnet: ".net", "asp.net": ".net",
  postgres: "postgresql", mongo: "mongodb", k8s: "kubernetes", "amazon web services": "aws", "google cloud": "gcp", "google cloud platform": "gcp", "microsoft azure": "azure",
  llms: "llm", "large language model": "llm", "large language models": "llm", genai: "generative ai", "gen ai": "generative ai", "agentic ai": "ai agents", "agent development": "ai agents",
  "ai agent": "ai agents", agents: "ai agents", "retrieval augmented generation": "rag", "retrieval / rag": "rag", ml: "machine learning", dl: "deep learning", "ai/ml": "machine learning",
  "natural language processing": "nlp", sklearn: "scikit-learn", "scikit learn": "scikit-learn", springboot: "spring boot", "rest api": "rest apis", rest: "rest apis", "restful apis": "rest apis",
  "model context protocol": "mcp", "vector database": "vector databases", "vector db": "vector databases", "prompting": "prompt engineering", "power bi": "powerbi", "html5": "html", css3: "css",
  "google agent development kit": "google adk", adk: "google adk", "relational databases": "sql", "amazon ec2": "aws", "ci cd": "ci/cd", "spark": "apache spark", kafka: "apache kafka", "data structures and algorithms": "dsa", "mathematical modeling": "mathematical modelling",
};

/** Knowing the first really does show the second: nobody uses Spring Boot without Java. */
const IMPLIES: Record<string, string[]> = {
  "spring boot": ["java"], hibernate: ["java"], fastapi: ["python", "rest apis"], django: ["python"], flask: ["python"], pandas: ["python"], pytorch: ["deep learning", "python"],
  tensorflow: ["deep learning", "python"], keras: ["deep learning", "python"], "deep learning": ["machine learning"], "scikit-learn": ["machine learning", "python"], xgboost: ["machine learning"], "gradient boosting": ["machine learning"], "tool calling": ["llm"], react: ["javascript"],
  "next js": ["react", "javascript"], angular: ["javascript"], vue: ["javascript"], "node js": ["javascript"], "express js": ["node js", "javascript"], typescript: ["javascript"], langchain: ["llm", "generative ai"],
  langgraph: ["ai agents", "llm", "generative ai"], crewai: ["ai agents", "llm", "generative ai"], "google adk": ["ai agents", "llm", "generative ai"], rag: ["llm", "generative ai"],
  llm: ["generative ai"], "prompt engineering": ["llm"], postgresql: ["sql"], mysql: ["sql"], "sql server": ["sql"], pinecone: ["vector databases"], chromadb: ["vector databases"], pgvector: ["vector databases", "postgresql"],
};

export function skillKey(skill: string): string {
  const plain = skill.toLowerCase().replace(/\(.*?\)/g, " ").replace(/(?<=[a-z])\.(?=js\b)/g, " ").replace(/[^\w+#./ -]/g, " ").replace(/\s+/g, " ").trim();
  return ALIASES[plain] ?? ALIASES[plain.replace(/-/g, " ")] ?? plain;
}

/** One listed skill can hold several: "JavaScript / TypeScript" is met by either. */
export const skillOptions = (skill: string): string[] => [
  // "AI" on its own is left out of "AI/ML": it would match almost anything.
  ...new Set([skillKey(skill), ...skill.split(/\s*\/\s*|\s+or\s+/i).map(skillKey).filter((key) => key !== "ai")].filter(Boolean)),
];

export function expandSkills(skills: string[]): Set<string> {
  const known = new Set<string>();
  const add = (key: string) => {
    if (known.has(key)) return;
    known.add(key);
    IMPLIES[key]?.forEach(add);
  };
  // Brackets often hold more skills: "AWS (S3, Bedrock)", "Vector Databases (ChromaDB)".
  const inBrackets = skills.flatMap((s) => [...s.matchAll(/\(([^)]*)\)/g)].flatMap((m) => m[1].split(",")));
  [...skills, ...inBrackets].flatMap(skillOptions).forEach(add);
  return known;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Every spelling of a skill, for finding it in ordinary text such as a resume or the curriculum. */
export function mentions(text: string, skill: string): boolean {
  const keys = skillOptions(skill);
  const spellings = [skill, ...keys, ...Object.entries(ALIASES).filter(([, to]) => keys.includes(to)).map(([from]) => from)];
  const flat = text.toLowerCase();
  return spellings.some((s) => new RegExp(`(?<![a-z0-9])${escape(s.toLowerCase()).replace(/[ .-]|\\\.|\\-/g, "[\\s.-]*")}(?![a-z0-9+#])`).test(flat));
}
