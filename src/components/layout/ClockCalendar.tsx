'use client';

import { useEffect, useRef, useState } from 'react';
import { NavIcon } from './NavIcon';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** A live clock and date in the top bar of every page. Select it to open a month calendar; today is marked. */
export function ClockCalendar() {
  // null until the browser has mounted, so the server and the first paint always agree.
  const [now, setNow] = useState<Date | null>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<{ y: number; m: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const time = now?.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' }) ?? '';
  const timeShort = now?.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) ?? '';
  const date = now?.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) ?? '';
  const zone = now ? (new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? '') : '';

  const v = view ?? (now ? { y: now.getFullYear(), m: now.getMonth() } : { y: 2026, m: 0 });
  const first = new Date(v.y, v.m, 1).getDay();
  const days = new Date(v.y, v.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const isToday = (d: number) => !!now && now.getFullYear() === v.y && now.getMonth() === v.m && now.getDate() === d;
  const shift = (n: number) => setView(() => { const d = new Date(v.y, v.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const title = new Date(v.y, v.m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); setView(null); }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={now ? `Date and time, ${date}, ${time}. Open calendar` : 'Open calendar'}
        className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-white hover:bg-white/10"
      >
        <NavIcon name="calendar" size={20} />
        <span className="text-left leading-tight" suppressHydrationWarning>
          <span className="hidden whitespace-nowrap text-[13px] font-semibold tabular-nums min-[360px]:block sm:hidden">{timeShort || ' '}</span>
          <span className="hidden whitespace-nowrap text-[13px] font-semibold tabular-nums sm:block">{time || ' '}</span>
          <span className="hidden text-[11px] text-slate-300 sm:block">{date ? `${date} · ${zone}` : ' '}</span>
        </span>
      </button>
      {open ? (
        <div role="dialog" aria-label="Calendar" className="fixed inset-x-3 top-[calc(4.25rem+env(safe-area-inset-top,0px))] z-50 mx-auto w-auto max-w-sm rounded-xl border border-slate-200 bg-white p-3 text-slate-800 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mx-0 sm:mt-2 sm:w-72">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className="rounded-md px-2 py-1 text-slate-600 hover:bg-slate-100">‹</button>
            <span className="text-sm font-semibold">{title}</span>
            <button type="button" onClick={() => shift(1)} aria-label="Next month" className="rounded-md px-2 py-1 text-slate-600 hover:bg-slate-100">›</button>
          </div>
          <div className="grid grid-cols-7 gap-y-1 text-center text-xs">
            {WEEKDAYS.map((d) => <span key={d} className="py-1 font-medium text-slate-400">{d}</span>)}
            {cells.map((d, i) => (
              <span key={i} aria-current={d && isToday(d) ? 'date' : undefined} className={d ? `mx-auto flex h-8 w-8 items-center justify-center rounded-full ${isToday(d) ? 'bg-blue-600 font-semibold text-white' : 'hover:bg-slate-100'}` : ''}>{d}</span>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-500">
            <span className="tabular-nums">{time} {zone}</span>
            <button type="button" onClick={() => setView(null)} className="rounded-md px-2 py-1 font-medium text-blue-700 hover:bg-blue-50">Today</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
