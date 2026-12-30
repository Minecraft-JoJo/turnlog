"use client";

import { use, useEffect, useEffectEvent, useMemo, useState, useTransition } from "react";
import { browser } from "react-dom";
import { useRouter } from "next/navigation";
import { demoSessions } from "../lib/demo";
import { dateKey, isDay, localDate, type Session } from "../lib/sessions";
import { refreshDelay } from "../lib/alerts";
import { Dashboard } from "./Dashboard";
import { useSessionIds } from "./useSessionIds";
import { useSessionAlerts } from "./SessionAlerts";

type Snapshot = { today: string; day: string } & (
  | { sessions: Session[]; updated: string }
  | { sessions: null; updated?: never }
);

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
  const dates = new URLSearchParams(window.location.search).getAll("date");
  const day = dates.length === 1 && isDay(dates[0]) ? dates[0] : today;
  return { today, day, sessions: day > today ? [] : demoSessions(day), updated: now.toTimeString().slice(0, 5) };
}

function DemoSessions() {
  const [data, setData] = useState(example);
  const [ignored, onIgnoreChange] = useSessionIds("demo", "ignored");
  const refresh = () => setData(example());
  function changeDay(day: string) {
    // Preserve the selection on reload without requesting a new server snapshot.
    window.history.replaceState(null, "", day === data.today ? "?demo=1" : `?demo=1&date=${day}`);
    refresh();
  }
  useAutoRefresh(refresh);
  return <Dashboard key={data.today} demo {...data} ignored={ignored} onIgnoreChange={onIgnoreChange}
    onDayChange={changeDay} onRefresh={refresh} />;
}

function LocalSessions({ snapshot }: { snapshot: Snapshot }) {
  const router = useRouter();
  const [ignored, onIgnoreChange] = useSessionIds("local", "ignored");
  const [loading, startTransition] = useTransition();
  function refresh() {
    if (!loading) startTransition(() => router.refresh());
  }
  function changeDay(day: string) {
    const href = day === snapshot.today ? "/" : `/?date=${day}`;
    startTransition(() => router.replace(href, { scroll: false }));
  }
  // Never show another day's data on failure. Keep the audio gesture and pending alerts.
  const [lastGood, setLastGood] = useState(snapshot);
  const changedDay = snapshot.today !== lastGood.today || snapshot.day !== lastGood.day;
  if (changedDay || (snapshot.sessions && snapshot !== lastGood)) setLastGood(snapshot);
  const data = snapshot.sessions || changedDay ? snapshot : lastGood;
  const localError = snapshot.sessions === null;
  const recent = useMemo(() => {
    const yesterday = dateKey(localDate(data.today), -1);
    return data.sessions?.filter(s => !ignored.has(s.id) && (s.day === data.today || s.day === yesterday)) ?? null;
  }, [data.sessions, data.today, ignored]);
  const alerts = useSessionAlerts(recent, localError, ignored);
  useAutoRefresh(refresh, alerts.enabled, localError ? null : recent);
  return <><Dashboard key={`${data.today}:${data.sessions ? "ready" : "unavailable"}`}
    today={data.today} day={data.day} onDayChange={changeDay} sessions={data.sessions ?? []} updated={data.updated}
    ignored={ignored} onIgnoreChange={onIgnoreChange}
    alertControl={alerts.control} loading={loading} localError={localError} onRefresh={refresh} />
    {alerts.panel}</>;
}

export function SessionApp({ snapshot }: { snapshot: Snapshot | "demo" }) {
  // Restore browser preferences before showing any sessions or raising alerts.
  use(browser());
  return snapshot === "demo" ? <DemoSessions /> : <LocalSessions snapshot={snapshot} />;
}
