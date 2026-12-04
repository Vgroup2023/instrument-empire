import Link from 'next/link';
import { CHAIN, PHASES, type ChainCounts, type Guidance } from '@/lib/agents/chain';

/** The agents in the order the work flows, with what each has waiting, and the next things for a person to do. */
export function ChainPanel({ counts, guidance }: { counts: ChainCounts; guidance: Guidance[] }) {
  return (
    <section aria-label="How the agents work together" className="mb-6 space-y-4">
      <div className="rounded-xl2 border border-slate-200 bg-surface p-4">
        <h2 className="text-sm font-semibold text-slate-900">What to do next</h2>
        {guidance.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">Nothing is waiting on you. The agents will pass new work along as it comes in.</p>
        ) : (
          <ol className="mt-2 space-y-2">
            {guidance.map((g, i) => (
              <li key={g.stepId} className="flex gap-3">
                <span aria-hidden className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${g.urgent ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>{i + 1}</span>
                <span className="min-w-0 text-sm">
                  <Link href={g.href} prefetch={false} className="font-medium text-blue-700 hover:underline">{g.title}</Link>
                  <span className="block text-xs text-slate-500">{g.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="rounded-xl2 border border-slate-200 bg-surface p-4">
        <h2 className="text-sm font-semibold text-slate-900">The agent chain, from the first message to the money</h2>
        <p className="mt-1 text-xs text-slate-500">Each agent hands its result to the next. Select a step to open the page where you work on it.</p>
        <div className="mt-3 space-y-4">
          {PHASES.map((ph) => {
            const steps = CHAIN.filter((s) => s.phase === ph.id);
            return (
              <div key={ph.id}>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{ph.name} <span className="font-normal normal-case text-slate-400">· {ph.blurb}</span></div>
                <ol className="mt-2 flex flex-wrap items-stretch gap-2">
                  {steps.map((s) => {
                    const c = counts[s.id] ?? { waiting: 0, urgent: 0 };
                    return (
                      <li key={s.id} className="flex items-center gap-2">
                        <Link href={s.tab.href} prefetch={false} title={`${s.does}. Passes on: ${s.handsOver}.`} className={`push push-light block w-44 rounded-lg border bg-white p-2.5 text-left hover:border-brand-400 ${c.urgent ? 'border-red-300' : c.waiting ? 'border-amber-300' : 'border-slate-200'}`}>
                          <span className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold text-slate-400">{CHAIN.indexOf(s) + 1}</span>
                            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${c.urgent ? 'bg-red-100 text-red-700' : c.waiting ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>{c.waiting ? `${c.waiting} waiting` : 'Clear'}</span>
                          </span>
                          <span className="mt-1 block text-[13px] font-semibold text-slate-900">{s.name}</span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{s.handsOver}</span>
                        </Link>
                        <span aria-hidden className="text-slate-300">→</span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
