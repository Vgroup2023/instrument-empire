import Link from 'next/link';
import { getQboTokens } from '@/lib/session';
import { Badge } from '@/components/ui/Badge';
import { MobileNavDrawer } from './MobileNavDrawer';
import { SearchButton } from './SearchButton';
import { AlertBells } from './AlertBells';
import { OrgSwitcher } from './OrgSwitcher';
import { ClockCalendar } from './ClockCalendar';
import { NavIcon } from './NavIcon';
import { BRAND } from '@/lib/brand';
import { groupsFor } from './navGroups';
import { getCurrentUser } from '@/lib/auth/current';
import { roleName } from '@/lib/auth/permissions';

export async function TopBar() {
  // The QuickBooks badge is optional: a problem reading it must never take the whole page down.
  const [tokens, me] = await Promise.all([getQboTokens().catch(() => null), getCurrentUser().catch(() => null)]);
  const initials = (me?.name ?? 'Office team').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'OE';

  return (
    <header className="safe-top flex min-h-16 items-center justify-between gap-2 border-b border-white/10 glass-dark z-30 px-4 print:hidden lg:px-8">
      <div className="flex min-w-0 items-center gap-2">
        <MobileNavDrawer groups={groupsFor(me)} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/globlex-logo-360.v1.webp" width={360} height={240} decoding="async" alt="Globlex AI" className="h-9 w-auto min-w-0 rounded-md max-[399px]:hidden lg:hidden" />
        <div className="hidden min-w-0 lg:block">
          <div className="truncate text-lg font-extrabold uppercase tracking-wide text-white">{BRAND.name}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
        <ClockCalendar />
        <OrgSwitcher />
        <SearchButton />
        <AlertBells />
        <Link prefetch={false} href="/dashboard/settings" aria-label="Settings" className="hidden rounded-lg p-2 text-white hover:bg-white/10 sm:block">
          <NavIcon name="gear" size={22} />
        </Link>
        {tokens ? (
          <Link prefetch={false} href="/dashboard/settings" className="hidden items-center gap-2 xl:flex">
            <Badge tone="success">● QuickBooks connected</Badge>
          </Link>
        ) : null}
        <div className="ml-1 hidden items-center gap-2.5 border-l border-white/20 pl-3 md:flex">
          <div className="hidden text-right leading-tight xl:block">
            <div className="text-[13px] font-semibold text-white">{me?.name ?? 'Office team'}</div>
            <div className="text-[11px] text-slate-300">{me && !me.legacy ? roleName(me.role) : (tokens?.companyName ?? BRAND.tagline)}</div>
          </div>
          <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-[13px] font-bold text-white ring-1 ring-white/30">{initials}</span>
        </div>
        <form action="/api/logout" method="POST">
          <button type="submit" aria-label="Sign out" title="Sign out" className="flex items-center rounded-lg p-2 text-sm font-medium text-slate-100 hover:bg-white/10 hover:text-white min-[480px]:px-2.5 min-[480px]:py-1.5">
            {/* On a small phone the words take room the icons need, so it is a door-and-arrow icon there. */}
            <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="min-[480px]:hidden"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
            <span className="hidden min-[480px]:inline">Sign out</span>
          </button>
        </form>
      </div>
    </header>
  );
}
