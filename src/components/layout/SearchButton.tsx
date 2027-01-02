'use client';

import { openCommandPalette } from './KeyboardShortcuts';
import { NavIcon } from './NavIcon';

/** The search box in the top bar. It opens the page search (the same one as Ctrl or Command K). */
export function SearchButton() {
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      aria-label="Search pages (Ctrl or Command K)"
      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-slate-100 hover:bg-white/10 xl:w-64 xl:justify-between xl:border xl:border-white/25 xl:bg-white/10 xl:px-3"
    >
      <span className="hidden text-[13px] xl:inline">Search anything…</span>
      <NavIcon name="search" size={18} className="text-slate-200" />
    </button>
  );
}
