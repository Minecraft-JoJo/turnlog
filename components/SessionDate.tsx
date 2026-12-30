import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { dateKey, isDay, localDate } from "../lib/sessions";

type DateProps = {
  today: string;
  day: string;
  onDayChange: (day: string) => void;
};

const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const arrows: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function monthEnd(date: Date, offset = 0) {
  const end = new Date(date);
  end.setMonth(end.getMonth() + offset + 1, 0);
  return end;
}

export function SessionDate({ today, day, onDayChange }: DateProps) {
  // Browsing the month doesn't change the report until the user picks a date.
  const [cursor, setCursor] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const dateText = localDate(day).toLocaleDateString("zh-CN", { dateStyle: "full" }).replace("星期", " 星期");
  const open = cursor !== null;
  const date = localDate(cursor ?? day);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const prefix = (cursor ?? day).slice(0, 8);
  const firstColumn = (localDate(`${prefix}01`).getDay() + 6) % 7 + 1;

  useLayoutEffect(() => {
    if (cursor && !nav.current?.contains(document.activeElement)) active.current?.focus();
  }, [cursor]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setCursor(null);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  function close() {
    setCursor(null);
    trigger.current?.focus();
  }

  function moveMonth(offset: number) {
    const next = monthEnd(date, offset);
    next.setDate(Math.min(date.getDate(), next.getDate()));
    const key = dateKey(next);
    if (isDay(key)) setCursor(key);
  }

  function moveFocus(event: KeyboardEvent) {
    const offset = arrows[event.key];
    if (offset) {
      event.preventDefault();
      const next = dateKey(date, offset);
      if (isDay(next)) setCursor(next);
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      moveMonth((event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1));
    }
  }

  return (
    <div className="date-picker" ref={root} onKeyDown={event => {
      if (open && event.key === "Escape") { event.preventDefault(); close(); }
    }}>
      <button ref={trigger} className="day" aria-haspopup="dialog" aria-expanded={open}
        aria-label={`选择日期：${dateText}`} onClick={() => setCursor(open ? null : day)}>
        <CalendarDays size={16} aria-hidden /><time dateTime={day}>{dateText}</time><ChevronDown size={14} aria-hidden />
      </button>
      {open && <div className="calendar" role="dialog" aria-label="选择日期">
        <div className="calendar-nav" ref={nav}>
          <button aria-label="上一年" disabled={year === 1} onClick={() => moveMonth(-12)}><ChevronsLeft size={17} /></button>
          <button aria-label="上个月" disabled={year === 1 && month === 1} onClick={() => moveMonth(-1)}><ChevronLeft size={17} /></button>
          <strong aria-live="polite">{year}年{month}月</strong>
          <button aria-label="下个月" disabled={year === 9999 && month === 12} onClick={() => moveMonth(1)}><ChevronRight size={17} /></button>
          <button aria-label="下一年" disabled={year === 9999} onClick={() => moveMonth(12)}><ChevronsRight size={17} /></button>
        </div>
        <div className="calendar-days" onKeyDown={moveFocus}>
          {weekdays.map(label => <span key={label} aria-hidden>{label}</span>)}
          {Array.from({ length: monthEnd(date).getDate() }, (_, i) => {
            const key = `${prefix}${String(i + 1).padStart(2, "0")}`;
            return (
              <button key={key} style={i === 0 ? { gridColumnStart: firstColumn } : undefined}
                tabIndex={key === cursor ? 0 : -1} ref={key === cursor ? active : undefined}
                aria-label={`${year}年${month}月${i + 1}日`} aria-pressed={key === day}
                aria-current={key === today ? "date" : undefined}
                onClick={() => { close(); onDayChange(key); }}>
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>}
    </div>
  );
}

export function DayShortcuts({ today, day, onDayChange }: DateProps) {
  const selected = localDate(day);
  const prev = dateKey(selected, -1);
  const next = dateKey(selected, 1);
  return (
    <div className="period" role="group" aria-label="日期">
      <button disabled={!isDay(prev)} onClick={() => onDayChange(prev)}><ChevronLeft size={15} aria-hidden />前一天</button>
      <button aria-pressed={day === today} onClick={() => onDayChange(today)}>今天</button>
      <button disabled={!isDay(next)} onClick={() => onDayChange(next)}>后一天<ChevronRight size={15} aria-hidden /></button>
    </div>
  );
}
