"use client";

import Image from "next/image";
import {
  ArrowUpDown, BookOpen, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Database,
  Download, FolderClosed, Folders, LayoutDashboard, Moon, RefreshCw, Search,
  SearchX, Star, Sun, X,
} from "lucide-react";
import { addTransitionType, startTransition, useEffect, useLayoutEffect, useOptimistic, useRef, useState, ViewTransition } from "react";
import { dialogSession, limits, selectSessions, summarize, toCsv, type Filter, type Session, type SortKey } from "../lib/sessions";
import { Metrics } from "./Metrics";
import { DayShortcuts, SessionDate } from "./SessionDate";
import { InfoDialog } from "./SessionInfo";
import { ProjectTable, SessionTable } from "./Tables";

const views = [
  { id: "overview", label: "会话概览", Icon: LayoutDashboard },
  { id: "projects", label: "项目统计", Icon: Folders },
  { id: "stars", label: "星标会话", Icon: Star },
] as const;
const filters = [
  { value: "all", label: "全部会话" }, { value: "pass", label: "已达标" }, { value: "failed", label: "未达标" },
] as const;
type View = (typeof views)[number]["id"];
const pageSize = 25;
const themeKey = "turnlog:theme";
// Snapshots are for deliberate view changes only. A background refresh must
// leave the controls, scroll position and unchanged results alone.
const panelTransition = { default: "none", panel: "panel-fade" };
function changePanel(update: () => void) {
  if (typeof document.startViewTransition !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  startTransition(() => {
    addTransitionType("panel");
    update();
  });
}
const sortNames: Record<SortKey, string> = {
  time: "更新时间", firstAt: "首次发送", users: "输入轮次", answers: "AI 轮次", tools: "工具调用", total: "AI + 工具",
};

function Pagination({ position, current, pages, go }: {
  position: "顶部" | "底部"; current: number; pages: number; go: (page: number) => void;
}) {
  return (
    <div className="pagination" role="navigation" aria-label={`列表${position}分页`}>
      <button aria-label="上一页" disabled={current <= 1} onClick={() => go(current - 1)}><ChevronLeft size={16} /></button>
      {pages <= 5 ? Array.from({ length: pages }, (_, i) => (
        <button key={i} aria-current={i + 1 === current ? "page" : undefined}
          onClick={() => go(i + 1)}>{i + 1}</button>
      )) : (
        <select aria-label="跳转页码" value={current} onChange={e => go(Number(e.target.value))}>
          {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>第 {i + 1} / {pages} 页</option>)}
        </select>
      )}
      <button aria-label="下一页" disabled={current >= pages} onClick={() => go(current + 1)}><ChevronRight size={16} /></button>
    </div>
  );
}

function readStars(starKey: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(starKey) ?? "[]");
    // A snapshot only covers a few days. Unloaded IDs may belong to other dates.
    return Array.isArray(saved) ? saved.filter(id => typeof id === "string") : [];
  } catch { return []; }
}

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Keep the in-memory state in private windows. */ }
}

function download(rows: Session[], day: string, demo: boolean) {
  const csv = toCsv(rows, demo ? "demo" : "local");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `Turnlog-${demo ? "示例" : "本机会话"}-${day}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface DashboardProps {
  sessions: Session[];
  today: string;
  day: string;
  onDayChange: (day: string) => void;
  updated?: string;
  onRefresh: () => void;
  demo?: boolean;
  loading?: boolean;
  localError?: boolean;
  alertControl?: React.ReactNode;
}

export function Dashboard({
  sessions, today, day, onDayChange, updated, onRefresh, demo = false, loading = false, localError = false, alertControl,
}: DashboardProps) {
  const unavailable = localError && !updated;
  const starKey = demo ? "turnlog:demo:stars:v1" : "turnlog:local:stars:v1";
  const [view, setView] = useState<View>("overview");
  // Repeated taps step from the latest request while the report is still loading or fading.
  const [targetDay, setTargetDay] = useOptimistic(day);
  const [project, setProject] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<SortKey>("time");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<"rules" | Session | null>(null);
  const [stars, setStars] = useState(() => readStars(starKey));
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem(themeKey) !== "light"; } catch { return true; }
  });
  const [refreshed, setRefreshed] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const resultPanel = useRef<HTMLElement>(null);
  const projects = [...new Set(sessions.filter(s => s.day === day).map(s => s.project))].sort();
  const scoped = view === "stars" ? sessions.filter(s => stars.includes(s.id)) : sessions;
  const options = { day, project, query, sort, direction };
  const base = selectSessions(scoped, options);
  const { count, passed } = summarize(base);
  const counts = { all: count, pass: passed, failed: count - passed };
  const rows = filter === "all" ? base : selectSessions(base, { ...options, status: filter });
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const hasFilters = Boolean(project || query || filter !== "all");
  const isProjects = view === "projects";

  // Search and paging stay synchronous so typing and scroll never wait for a snapshot.
  const lastResults = useRef({ query, current });
  useLayoutEffect(() => {
    const previous = lastResults.current;
    lastResults.current = { query, current };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const searchChanged = query !== previous.query;
    const pageChanged = current !== previous.current;
    if (!searchChanged && !pageChanged && typeof document.startViewTransition === "function") return;
    const list = resultPanel.current?.querySelector(".result-content");
    const stats = resultPanel.current?.previousElementSibling;
    const targets = pageChanged && !searchChanged ? [list] : [list, stats];
    const animations = targets.map(target => target?.animate?.(
      [{ opacity: searchChanged ? .74 : .36 }, { opacity: 1 }],
      { duration: searchChanged ? 130 : 190, easing: "ease-out" },
    ));
    return () => animations.forEach(animation => animation?.cancel());
  }, [query, current, view, day, project, sort, direction, filter]);

  useEffect(() => {
    if (!unavailable) save(starKey, JSON.stringify(stars));
  }, [stars, starKey, unavailable]);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key !== "/" || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      // The browser restores focus before dispatching the dialog's async close event.
      if (document.querySelector("dialog[open], .calendar") || e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      searchInput.current?.focus();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (!refreshed) return;
    const timer = window.setTimeout(() => setRefreshed(false), 2000);
    return () => window.clearTimeout(timer);
  }, [refreshed]);

  function resetFilters() {
    setQuery("");
    setProject("");
    setFilter("all");
    setPage(1);
  }

  function changeDay(next: string) {
    if (next === targetDay) {
      // A pinned future date can become today. Remove the pin without clearing filters.
      if (next === today) onDayChange(today);
      return;
    }
    startTransition(() => {
      setTargetDay(next);
      changePanel(() => {
        onDayChange(next);
        resetFilters();
      });
    });
  }

  function changeView(next: View) {
    changePanel(() => {
      setView(next);
      resetFilters();
    });
  }

  function openProject(name: string) {
    // The project totals already reflect the search; keep the same scope.
    changePanel(() => {
      setView("overview");
      setProject(name);
      setPage(1);
    });
  }

  function changeSort(key: SortKey) {
    changePanel(() => {
      setDirection(key === sort && direction === "desc" ? "asc" : "desc");
      setSort(key);
      setPage(1);
    });
  }

  function goToPage(next: number) {
    setPage(next);
    resultPanel.current?.focus({ preventScroll: true });
    resultPanel.current?.scrollIntoView({
      block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <div className="dashboard" data-theme={dark ? "dark" : "light"}>
      <header className="site-header">
        <div className="wrap topbar">
          <button className="brand" onClick={() => changeView("overview")} aria-label="Turnlog 首页">
            <Image src="/turnlog.svg" width={37} height={37} alt="" unoptimized />Turnlog
          </button>
          <nav aria-label="主导航">
            {views.map(({ id, label, Icon }) => (
              <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => changeView(id)}>
                <Icon size={17} />{label}
              </button>
            ))}
          </nav>
          <div className="header-tools">
            <span className="demo" title={demo ? "仅展示虚构的会话摘要" : "只读本机 OpenCode 数据库"}>
              <Database size={14} /><span>{demo ? "示例" : "本机"}<span className="source-suffix">数据</span></span>
            </span>
            {alertControl}
            <button className="rules-btn" aria-label="统计规则" title="统计规则" onClick={() => setDialog("rules")}>
              <BookOpen size={17} /><span>统计规则</span>
            </button>
            <button className="icon-btn theme" aria-label={dark ? "切换到浅色模式" : "切换到深色模式"}
              onClick={() => { setDark(!dark); save(themeKey, dark ? "light" : "dark"); }}>
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="heading">
          <div className="heading-title">
            <h1 key={view}>{views.find(v => v.id === view)?.label}</h1>
            <SessionDate day={day} today={today} onDayChange={changeDay} />
          </div>
          <div className="heading-actions">
            <DayShortcuts day={targetDay} today={today} onDayChange={changeDay} />
            <button className="control refresh" aria-label="刷新数据" title="刷新数据" disabled={loading}
              onClick={() => { onRefresh(); if (demo) setRefreshed(true); }}>
              <RefreshCw size={17} className={refreshed || loading ? "spinning" : ""} />
            </button>
            <button className="control primary" onClick={() => download(rows, day, demo)} disabled={!rows.length || day !== targetDay}>
              <Download size={16} />导出 CSV
            </button>
          </div>
        </div>

        {localError && <p role="alert" className="read-error">
          {unavailable
            ? "无法读取本机会话。请检查 OpenCode 数据库的位置和读取权限，然后点击刷新数据。"
            : `本次读取失败，当前显示 ${updated} 的本机数据。请稍后刷新。`}
        </p>}
        {!unavailable && <ViewTransition name="turnlog-stats" default="none" update={panelTransition}>
          <Metrics rows={rows} />
        </ViewTransition>}

        {!unavailable && <section className="results" aria-label={isProjects ? "项目明细" : "会话明细"} ref={resultPanel} tabIndex={-1}>
          <div className="toolbar">
            {isProjects ? <h2>项目列表 <span>{new Set(rows.map(s => s.project)).size}</span></h2> : (
              <div className="filter-tabs" role="group" aria-label="达标状态">
                {filters.map(({ value, label }) => (
                  <button key={value} aria-pressed={filter === value} onClick={() => changePanel(() => { setFilter(value); setPage(1); })}>
                    {label}<span>{counts[value]}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="search-tools">
              <div className="search control">
                <Search size={16} />
                <input type="search" ref={searchInput} aria-label="搜索会话、ID 或项目" placeholder="搜索会话、ID 或项目"
                  value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} />
                {query ? (
                  <button aria-label="清空搜索" onClick={() => { setQuery(""); setPage(1); searchInput.current?.focus(); }}>
                    <X size={15} />
                  </button>
                ) : <kbd>/</kbd>}
              </div>
              {!isProjects && (
                <label className="select control">
                  <FolderClosed size={16} />
                  <select aria-label="按项目筛选" value={project} onChange={e => {
                    const name = e.target.value;
                    changePanel(() => { setProject(name); setPage(1); });
                  }}>
                    <option value="">全部项目</option>
                    {projects.map(name => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <ChevronDown size={14} />
                </label>
              )}
              {!isProjects && (
                <label className={`mobile-sort control ${sort !== "time" || direction !== "desc" ? "sorted" : ""}`}>
                  <ArrowUpDown size={16} />
                  <select aria-label="会话排序" value={`${sort}-${direction}`} onChange={event => {
                    const [key, order] = event.target.value.split("-");
                    changePanel(() => {
                      setSort(key as SortKey);
                      setDirection(order === "asc" ? "asc" : "desc");
                      setPage(1);
                    });
                  }}>
                    {Object.entries(sortNames).map(([key, label]) => (
                      <optgroup key={key} label={label}>
                        <option value={`${key}-desc`}>{label}降序</option>
                        <option value={`${key}-asc`}>{label}升序</option>
                      </optgroup>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
          {!isProjects && pages > 1 && (
            <div className="list-top">
              <span>第 {start + 1}–{Math.min(start + pageSize, rows.length)} 条，共 {rows.length} 条</span>
              <Pagination position="顶部" current={current} pages={pages} go={goToPage} />
            </div>
          )}
          <ViewTransition name="turnlog-rows" default="none" update={panelTransition}>
            <div className="result-content">
              {!rows.length ? (
                <div className="empty">
                  {hasFilters ? <SearchX size={32} /> : view === "stars" ? <Star size={32} /> : <CalendarDays size={32} />}
                  <h3>{hasFilters ? "没有匹配的会话" : view === "stars" ? "当天还没有星标会话" : "当天暂无会话"}</h3>
                  {hasFilters ? <button onClick={() => changePanel(resetFilters)}>清除筛选</button>
                    : view === "stars" && <button onClick={() => changeView("overview")}>去会话概览添加星标</button>}
                </div>
              ) : isProjects ? (
                <ProjectTable rows={rows} onSelect={openProject} />
              ) : (
                <SessionTable rows={rows.slice(start, start + pageSize)} sort={sort} direction={direction} onSort={changeSort}
                  onOpen={setDialog} stars={stars} onStar={id => {
                    const toggle = () => setStars(prev => prev.includes(id) ? prev.filter(star => star !== id) : [...prev, id]);
                    if (view === "stars") changePanel(toggle);
                    else toggle();
                  }} />
              )}
            </div>
          </ViewTransition>
          {rows.length > 0 && (
            <div className="list-footer">
              <span>共 {rows.length} 个会话</span>
              <span className="thresholds">输入轮次 ≥ {limits.users} 轮，AI 轮次 ≥ {limits.answers} 轮</span>
              {!isProjects && pages > 1 && (
                <Pagination position="底部" current={current} pages={pages} go={goToPage} />
              )}
            </div>
          )}
        </section>}
        <footer>{demo ? "仅展示虚构示例，未读取本机会话" : "按 OpenCode Harness 消息角色推算 · 仅统计本机主会话"}
          {updated && <span>每分钟刷新 · 最近刷新 {updated}</span>}
        </footer>
      </main>
      <InfoDialog demo={demo} content={dialog && dialog !== "rules" ? dialogSession(dialog, sessions) : dialog}
        onClose={() => setDialog(null)} />
      <div className={refreshed ? "toast" : "sr-only"} role="status">{refreshed ? "已刷新示例数据" : loading ? "正在读取本机会话" : ""}</div>
    </div>
  );
}
