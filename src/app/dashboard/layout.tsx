import type { Metadata } from "next";
import "./dashboard.css";

export const metadata: Metadata = { title: "Assistant analytics | Alumnx AI Labs", robots: { index: false, follow: false } };
export const maxDuration = 60;

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
