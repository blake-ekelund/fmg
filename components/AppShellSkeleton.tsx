/**
 * What every page shows while the signed-in profile loads: the app's own shape
 * (sidebar, top bar, a page of cards) in soft grey, instead of a spinner
 * on a blank screen. When the profile arrives the real chrome replaces it in
 * the same places, so nothing jumps.
 */

const NAV = [72, 56, 64, 48, 80, 60, 52, 68, 44, 58];

function Bar({ className }: { className: string }) {
  return <div className={`rounded-md bg-gray-200/80 ${className}`} />;
}

export default function AppShellSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="min-h-screen">
      <span className="sr-only">Loading…</span>
      <div className="app-backdrop" aria-hidden="true" />

      {/* Sidebar */}
      <aside className="glass fixed inset-y-0 left-0 hidden w-64 flex-col gap-5 border-r border-brand-900/10 px-4 py-4 md:flex">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-brand-700" />
          <div className="h-3 w-24 rounded bg-brand-900/15" />
        </div>
        <div className="mt-2 space-y-3.5 animate-pulse">
          {NAV.map((w, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="h-4 w-4 rounded bg-brand-900/10" />
              <div className="h-2.5 rounded bg-brand-900/10" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      </aside>

      <div className="flex min-h-screen flex-col md:ml-64">
        {/* Top bar (phones get the taller mobile bar) */}
        <header className="flex h-16 items-center gap-3 glass border-b border-brand-900/10 px-4 md:h-18 md:px-8">
          <div className="h-8 w-8 rounded-lg bg-brand-900 md:hidden" />
          <div className="animate-pulse space-y-1.5">
            <Bar className="h-3.5 w-40" />
            <Bar className="hidden h-2.5 w-28 md:block" />
          </div>
          <div className="ml-auto hidden gap-2 md:flex">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-8 w-8 rounded-full bg-gray-200/80" />
            ))}
          </div>
        </header>

        {/* A generic page: a strip of figures, then two cards of rows */}
        <main className="animate-pulse space-y-5 px-4 py-6 md:px-8 md:py-8">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-3 glass-card rounded-2xl p-4">
                <Bar className="h-2.5 w-20" />
                <Bar className="h-6 w-28" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <div className="glass-card rounded-2xl xl:col-span-2">
              <div className="border-b border-gray-100 px-4 py-3">
                <Bar className="h-3 w-36" />
              </div>
              <div className="space-y-3 p-4">
                {[90, 75, 84, 68, 80, 72].map((w, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="h-8 w-8 shrink-0 rounded-lg bg-gray-100" />
                    <div className="h-3 rounded bg-gray-100" style={{ width: `${w}%` }} />
                  </div>
                ))}
              </div>
            </div>
            <div className="glass-card rounded-2xl">
              <div className="border-b border-gray-100 px-4 py-3">
                <Bar className="h-3 w-28" />
              </div>
              <div className="space-y-3 p-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-9 rounded-lg bg-gray-100" />
                ))}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
