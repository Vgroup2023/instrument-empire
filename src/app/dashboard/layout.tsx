import { Sidebar } from '@/components/layout/Sidebar';
import { TopBar } from '@/components/layout/TopBar';
import { ToastProvider } from '@/components/ui/Toast';
import { ScrollReset } from '@/components/layout/ScrollReset';
import { AppFooter } from '@/components/layout/AppFooter';
import { ChainStrip } from '@/components/layout/ChainStrip';
import { GlassLight } from '@/components/layout/GlassLight';
import { KeyboardShortcuts } from '@/components/layout/KeyboardShortcuts';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      {/* A fixed-height app shell: the header and menu stay put and only <main>
          scrolls, so the page doesn't bounce or slide under the browser bar. */}
      <div className="flex h-dvh overflow-hidden relative isolate bg-[#f3f6fb] print:block print:h-auto print:overflow-visible">
        <div className="glass-backdrop" aria-hidden />
        <GlassLight />
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col print:block">
          <TopBar />
          <main id="app-scroll" className="safe-bottom min-h-0 flex-1 overflow-y-auto overscroll-none px-4 py-6 lg:px-8 lg:py-8 print:overflow-visible print:p-0">
            <ScrollReset />
            <div className="mx-auto max-w-6xl"><ChainStrip />{children}</div>
          </main>
          <AppFooter />
        </div>
      </div>
      <KeyboardShortcuts />
    </ToastProvider>
  );
}
