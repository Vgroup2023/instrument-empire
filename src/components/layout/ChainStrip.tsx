'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { neighbours, stepsForPath } from '@/lib/agents/chain';

/** On every page where an agent hands work over or picks it up, shows where the work came from and where it goes next. */
export function ChainStrip() {
  const pathname = usePathname();
  const steps = stepsForPath(pathname);
  if (!steps.length) return null;
  const first = steps[0]!;
  const last = steps[steps.length - 1]!;
  const prev = neighbours(first.id).prev;
  const next = neighbours(last.id).next;
  return (
    <nav aria-label="Where this page sits in the agent workflow" className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 print:hidden">
      <Link href="/dashboard/agents" prefetch={false} className="font-semibold text-slate-800 hover:underline">Agent workflow</Link>
      <span aria-hidden>·</span>
      {prev ? <><span>comes from <Link href={prev.tab.href} prefetch={false} className="text-blue-700 hover:underline">{prev.name}</Link></span><span aria-hidden>→</span></> : <span>starts here →</span>}
      <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-800">{steps.map((s) => s.name).join(' + ')}</span>
      <span aria-hidden>→</span>
      {next ? <span>passes to <Link href={next.tab.href} prefetch={false} className="text-blue-700 hover:underline">{next.name}</Link></span> : <span>ends here</span>}
      <span className="basis-full text-slate-500 sm:basis-auto sm:before:content-['·_']">{first.receives.charAt(0).toLowerCase()}{first.receives.slice(1)} → {last.handsOver.charAt(0).toLowerCase()}{last.handsOver.slice(1)}</span>
    </nav>
  );
}
