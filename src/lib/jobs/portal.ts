import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { env } from "../config.ts";
import { mergeJobs, parseJobs, type Job } from "./parse.ts";

/**
 * The Alumnx Jobs MCP server also has post_job, which publishes a real job straight away.
 * This list is the only way to reach the portal, so no prompt or bug can call anything else.
 */
const READ_ONLY = ["search_jobs_by_resume", "search_jobs_by_keyword"] as const;
type ReadOnlyTool = (typeof READ_ONLY)[number];
const TIMEOUT_MS = 12_000;

export class PortalError extends Error {}

/** The MCP link is personal, and network errors like to quote the address they failed on. */
function withoutLink(message: string): string {
  const url = new URL(env.jobsMcpUrl());
  return [url.href, url.host + url.pathname, url.pathname, url.search].filter((s) => s.length > 1).reduce((text, secret) => text.replaceAll(secret, "[link hidden]"), message);
}

type Run<T> = (call: (tool: ReadOnlyTool, args: Record<string, unknown>) => Promise<string>) => Promise<T>;

/** The portal says "503" for a moment when it is busy, or drops the connection. Searching changes nothing there, so it is safe to try once more. */
export async function onceMoreIfBusy<T>(search: () => Promise<T>, wait = 1_000 + Math.random() * 1_000): Promise<T> {
  try {
    return await search();
  } catch (error) {
    if (!/\b50[234]\b|ECONNRESET|fetch failed/.test((error as Error).message)) throw error;
    await new Promise((resolve) => setTimeout(resolve, wait));
    return search();
  }
}

const withPortal = <T>(run: Run<T>): Promise<T> => onceMoreIfBusy(() => connect(run));

async function connect<T>(run: Run<T>): Promise<T> {
  const client = new Client({ name: "alumnx-assistant", version: "0.1.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(env.jobsMcpUrl())), { timeout: TIMEOUT_MS });
    return await run(async (name, args) => {
      if (!READ_ONLY.includes(name)) throw new Error(`${name} is not allowed`);
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: TIMEOUT_MS });
      const text = (result.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("\n");
      if (result.isError) throw new Error(text.slice(0, 200));
      return text;
    });
  } catch (error) {
    throw new PortalError(withoutLink((error as Error).message));
  } finally {
    await client.close().catch(() => {});
  }
}

/** The same search within five minutes, such as "now only remote ones", reuses the answer. It is quicker, and the portal gets busy easily. */
const recent = new Map<string, { until: number; jobs: Promise<Job[]> }>();
function remember(key: string, search: () => Promise<Job[]>): Promise<Job[]> {
  const known = recent.get(key);
  if (known && known.until > Date.now()) return known.jobs;
  const jobs = search();
  jobs.catch(() => recent.delete(key));
  recent.delete(key);
  if (recent.size >= 200) recent.delete(recent.keys().next().value!);
  recent.set(key, { until: Date.now() + 5 * 60_000, jobs });
  return jobs;
}

/** Sends a short skills summary, never the resume itself. */
export const jobsForProfile = (summary: string, topN = 25): Promise<Job[]> =>
  remember(`resume ${topN} ${summary}`, () => withPortal(async (call) => parseJobs(await call("search_jobs_by_resume", { resumeText: summary, topN }), true)));

/** The portal compares letters, so "data scientist" misses "Data Science" and "backend developer" misses "Backend Engineer". */
const OTHER_WORD: Record<string, string> = { scientist: "science", science: "scientist", developer: "engineer", engineer: "developer", analyst: "analytics", analytics: "analyst" };
const inOtherWords = (keyword: string) => keyword.toLowerCase().replace(/\b(scientist|science|developer|engineer|analyst|analytics)s?\b/, (_, word: string) => OTHER_WORD[word]);

/** "React developer" finds nothing on the portal although "react" does, so the first empty search is shortened once. */
export const jobsForKeyword = (keyword: string, topN = 100): Promise<Job[]> =>
  remember(`keyword ${topN} ${keyword.toLowerCase()}`, () => withPortal(async (call) => {
    const search = async (word: string) => parseJobs(await call("search_jobs_by_keyword", { keyword: word, topN }), false);
    // The keyword search leaves out company and skills. The resume search has them, but favours one
    // experience level at a time, so it is asked at three levels.
    const details = (years: number) => call("search_jobs_by_resume", { resumeText: `Role: ${keyword}. Skills: ${keyword}. Experience: ${years || "fresher"}`, topN: 40 }).then((t) => parseJobs(t, true));
    const other = inOtherWords(keyword);
    const [exact, similar, ...detailed] = await Promise.all([search(keyword), other === keyword.toLowerCase() ? [] : search(other), details(0), details(3), details(6)]);
    const found = mergeJobs(exact, similar);
    const generic = /\b(jobs?|roles?|developers?|engineers?|openings?|positions?|fresher|intern|senior|junior)\b/gi;
    const shorter = keyword.replace(generic, " ").replace(/\s+/g, " ").trim();
    const hits = found.length || !shorter || shorter === keyword ? found : await search(shorter);
    const byId = new Map(detailed.flat().map((job) => [job.id, job]));
    return mergeJobs(hits, hits.flatMap((job) => byId.get(job.id) ?? [])).map((job) => ({ ...job, portalRank: null }));
  }));
