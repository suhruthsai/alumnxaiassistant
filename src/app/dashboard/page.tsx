import { after } from "next/server";
import { DashboardView } from "@/components/dashboard/view.tsx";
import { judgeQuietChats } from "@/lib/agent/sentiment.ts";
import { limits } from "@/lib/config.ts";
import { getDashboard } from "@/lib/dashboard/analytics.ts";
import { asRange } from "@/lib/dashboard/ranges.ts";
import { spentToday } from "@/lib/store.ts";

/** Open to everyone on purpose. Nothing on it can be changed, and contact details are removed before a chat is saved. */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  after(judgeQuietChats);
  const { key, days } = asRange((await searchParams).range);
  const [data, spent] = await Promise.all([getDashboard(days), spentToday()]);
  return <DashboardView data={data} range={key} spent={spent} limit={limits.dailySpendUsd} />;
}
