import type { FunctionDeclaration } from "@google/genai";

/** Dashboard categories. The model picks one while choosing a tool, so classifying costs no extra call. */
export const topics = ["Programs & Courses", "Admission & Cohorts", "Job Opportunities", "Career Guidance", "About Alumnx", "FDE Talent Hunt", "Others"] as const;
export type Topic = (typeof topics)[number];
export const asTopic = (value: unknown): Topic => topics.find((t) => t === value) ?? "Others";

const topic = {
  type: "string",
  enum: topics,
  description:
    "Programs & Courses: content, curriculum, what is included. Admission & Cohorts: fees, dates, timings, eligibility, how to join. Job Opportunities: jobs, placement, referrals. Career Guidance: roles, skills, interviews. About Alumnx: company, founder, contact, projects, alumni.",
};

/** Offered only when job cards are on screen. */
export const shownJobTool: FunctionDeclaration = {
  name: "explain_shown_job",
  description: "Tells more about one of the jobs already shown in the chat. Use it for 'tell me about the second one', 'why the first?' or a question about a shown company.",
  parametersJsonSchema: { type: "object", properties: { position: { type: "integer", description: "Its number in the latest list: 1, 2 or 3." } }, required: ["position"] },
};

/** The only tools the model is ever told about. The jobs portal's post_job is deliberately absent. */
export const toolDeclarations: FunctionDeclaration[] = [
  {
    name: "search_knowledge_base",
    description: "Finds the parts of the Alumnx Knowledge Base that answer a question.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 3,
          description:
            "Complete questions in English that make sense without the chat. One per separate thing the user asks or claims: 'fee and timings?' needs two.",
        },
        topic,
      },
      required: ["questions", "topic"],
    },
  },
  {
    name: "search_jobs_by_resume",
    description: "Finds jobs on the Alumnx Jobs portal that fit the user's saved resume. Use it when they want jobs for themselves. Works only after they attached a resume.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        role: { type: "string", description: "Only if the user names a role they want instead of their current one." },
        city: { type: "string", description: "Only if the user names a city, in English. Several cities: separate them with commas." },
        remoteOnly: { type: "boolean", description: "True only if they want remote work." },
        internshipsOnly: { type: "boolean", description: "True only if they want an internship." },
      },
    },
  },
  {
    name: "search_jobs_by_keyword",
    description: "Finds jobs on the Alumnx Jobs portal for one role or skill the user names, such as 'any Python jobs in Pune?'.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "One role or skill in English, 1 to 3 words, without the city or the word 'jobs'." },
        city: { type: "string", description: "Only if the user names a city, in English. Several cities: separate them with commas." },
        years: { type: "number", description: "Their years of experience, only if they say so. A fresher is 0." },
        remoteOnly: { type: "boolean", description: "True only if they want remote work." },
        internshipsOnly: { type: "boolean", description: "True only if they want an internship." },
      },
      required: ["keyword"],
    },
  },
  {
    name: "share_contact",
    description: "Looks up the Alumnx team's WhatsApp number and email. It does not send anything to the team. For a user who wants a person or has a complaint or payment problem.",
    parametersJsonSchema: { type: "object", properties: { topic }, required: ["topic"] },
  },
];
