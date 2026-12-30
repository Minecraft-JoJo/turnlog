"use client";

import { use, useEffect, useEffectEvent, useState, useTransition } from "react";
import { browser } from "react-dom";
import { useRouter } from "next/navigation";
import { demoSessions } from "../lib/demo";
import { dateKey, type Session } from "../lib/sessions";
import { refreshDelay } from "../lib/alerts";
import { Dashboard } from "./Dashboard";
import { useSessionAlerts } from "./SessionAlerts";

type Snapshot =
  | { today: string; sessions: Session[]; updated: string }
  | { today: string; sessions: null; updated?: never };

function useAutoRefresh(refresh: () => void, monitoring = false, sessions?: Session[] | null) {
  const onVisible = useEffectEvent(() => {
    if (!document.hidden) refresh();
  });
  const onTick = useEffectEvent(() => {
    if (monitoring || !document.hidden) refresh();
  });
  useEffect(() => {
    let timer: number;
    function schedule() {
      const delay = monitoring && sessions ? refreshDelay(sessions, Date.now()) : 60_000;
      timer = window.setTimeout(() => { onTick(); schedule(); }, delay);
    }
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [monitoring, sessions]);
}

function example() {
  const now = new Date();
  const today = dateKey(now);
  return { today, sessions: demoSessions(today), updated: now.toTimeString().slice(0, 5) };
}

function DemoSessions() {
  const [data, setData] = useState(example);
  const refresh = () => setData(example());
  useAutoRefresh(refresh);
  return <Dashboard key={data.today} demo {...data} onRefresh={refresh} />;
}

function LocalSessions({ snapshot }: { snapshot: Snapshot }) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  function refresh() {
    if (!loading) startTransition(() => router.refresh());
  }
  // Reset stale dashboard data across midnight, keeping the user's audio gesture and pending alerts.
  const [lastGood, setLastGood] = useState(snapshot);
  if (snapshot.today !== lastGood.today || (snapshot.sessions && snapshot !== lastGood)) setLastGood(snapshot);
  const data = snapshot.sessions || snapshot.today !== lastGood.today ? snapshot : lastGood;
  const localError = snapshot.sessions === null;
  const alerts = useSessionAlerts(data.sessions, localError);
  useAutoRefresh(refresh, alerts.enabled, snapshot.sessions);
  return <><Dashboard key={`${data.today}:${data.sessions ? "ready" : "unavailable"}`}
    today={data.today} sessions={data.sessions ?? []} updated={data.updated}
    alertControl={alerts.control} loading={loading} localError={localError} onRefresh={refresh} />
    {alerts.panel}</>;
}

export function SessionApp({ snapshot }: { snapshot: Snapshot | "demo" }) {
  // The first render restores browser-only theme and star preferences.
  use(browser());
  return snapshot === "demo" ? <DemoSessions /> : <LocalSessions snapshot={snapshot} />;
}
