import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { SessionApp } from "../components/SessionApp";
import { dateKey, isDay } from "../lib/sessions";
import { readLocal } from "../server/local";

type PageProps = { searchParams: Promise<{ demo?: string | string[]; date?: string | string[] }> };

export default async function Page({ searchParams }: PageProps) {
  // Session summaries are part of this dynamic page. Check the request before reading any data.
  const request = await headers();
  const host = request.get("host")?.toLowerCase() ?? "";
  const site = request.get("sec-fetch-site");
  const origin = request.get("origin");
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host)
    || (site !== null && site !== "none" && site !== "same-origin")
    || (origin !== null && origin !== `http://${host}`)) {
    notFound();
  }

  const { demo, date } = await searchParams;
  if (Array.isArray(demo) ? demo.includes("1") : demo === "1") {
    return <SessionApp snapshot="demo" />;
  }

  const now = new Date();
  const today = dateKey(now);
  const day = isDay(date) ? date : today;
  let sessions;
  try {
    sessions = await readLocal(undefined, now, day);
  } catch {
    // Keep paths and SQLite diagnostics out of the page payload.
    return <SessionApp snapshot={{ today, day, sessions: null }} />;
  }
  return <SessionApp snapshot={{ today, day, sessions, updated: now.toTimeString().slice(0, 5) }} />;
}
