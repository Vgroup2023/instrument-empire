'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

interface Ctx {
  organizations: { id: string; name: string }[];
  active: { organizationId: string; organizationName: string | null; teamId: string | null };
  teams: { id: string; name: string }[];
}

/**
 * Shows which organization (and team) you are working in, and lets you switch between the ones you belong to. The server
 * checks every switch against your memberships, so this only offers what is really yours. With a single organization and
 * team it is just a label.
 */
export function OrgSwitcher() {
  const router = useRouter();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('/api/auth/context', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((c) => { if (live) setCtx(c); }).catch(() => {});
    return () => { live = false; };
  }, []);

  if (!ctx) return null;
  async function switchTo(body: { organizationId?: string; teamId?: string | null }) {
    setBusy(true);
    try {
      const res = await fetch('/api/auth/context', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (res.ok) { router.refresh(); window.location.reload(); }
    } finally { setBusy(false); }
  }
  const sel = 'max-w-[11rem] truncate rounded-lg border border-white/20 bg-white/10 px-2 py-1.5 text-[13px] font-medium text-white focus:outline focus:outline-2 focus:outline-white/50 [&>option]:text-slate-900';
  return (
    <div className="hidden items-center gap-2 lg:flex" aria-label="Working in">
      {ctx.organizations.length > 1 ? (
        <select aria-label="Organization" disabled={busy} value={ctx.active.organizationId} onChange={(e) => switchTo({ organizationId: e.target.value, teamId: null })} className={sel}>
          {ctx.organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      ) : ctx.active.organizationName ? <span className="max-w-[11rem] truncate text-[13px] font-medium text-slate-200">{ctx.active.organizationName}</span> : null}
      {ctx.teams.length > 1 ? (
        <select aria-label="Team" disabled={busy} value={ctx.active.teamId ?? ''} onChange={(e) => switchTo({ organizationId: ctx.active.organizationId, teamId: e.target.value || null })} className={sel}>
          <option value="">All my teams</option>
          {ctx.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      ) : null}
    </div>
  );
}
