import type { AdminIntelligenceSnapshot } from "@/lib/actions/admin-intelligence.actions";

function WidgetCard({ widget }: {
  widget: AdminIntelligenceSnapshot["widgets"][number];
}) {
  const visibleValues = widget.cells
    .map((cell) => cell.value)
    .filter((value): value is number => value !== null);
  const maxValue = Math.max(1, ...visibleValues);

  return (
    <article className="min-w-0 rounded-2xl border border-dark-400 bg-dark-200 p-5">
      <h3 className="font-semibold text-white">{widget.title}</h3>
      <p className="mt-1.5 min-h-10 text-xs leading-5 text-dark-700">{widget.description}</p>
      {!widget.available ? (
        <p role="status" className="mt-4 rounded-xl border border-dashed border-dark-500 p-3 text-sm text-dark-600">
          {widget.reason || "Aggregate data is unavailable."}
        </p>
      ) : widget.cells.length === 0 ? (
        <p className="mt-4 text-sm text-dark-600">No aggregate data is available for this period.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {widget.cells.map((cell) => (
            <li key={cell.key || cell.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-xs">
              <span className="truncate text-dark-700">{cell.label}</span>
              <span className="font-semibold tabular-nums text-white">
                {cell.suppressed || cell.value === null ? "Hidden" : cell.value.toLocaleString("en-KE")}
              </span>
              <span aria-hidden="true" className="col-span-2 h-1.5 overflow-hidden rounded-full bg-dark-400">
                <span
                  className="block h-full rounded-full bg-emerald-500/80"
                  style={{ width: cell.suppressed || cell.value === null ? "0%" : `${Math.round((cell.value / maxValue) * 100)}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {widget.truncated && (
        <p className="mt-4 text-xs leading-5 text-amber-200/80">
          This view reached the 5,000-record processing limit and may be incomplete.
        </p>
      )}
    </article>
  );
}

export function AdminIntelligenceWidgetGrid({ snapshot }: {
  snapshot: AdminIntelligenceSnapshot | null;
}) {
  if (!snapshot?.enabled) return null;
  if (snapshot.widgets.length === 0) {
    return (
      <section aria-label="Clinic intelligence" className="rounded-2xl border border-dark-400 bg-dark-200 p-5">
        <h2 className="text-xl font-semibold text-white">Clinic intelligence</h2>
        <p className="mt-2 text-sm text-dark-700">No intelligence widgets are available for the current role and tenant layout.</p>
      </section>
    );
  }

  return (
    <section aria-label="Clinic intelligence" className="space-y-4">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-400">Intelligence</p>
        <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-white">Clinic intelligence</h2>
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-dark-700">
          Operational aggregates only. Cells below five are hidden, with secondary suppression where needed.
        </p>
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {snapshot.widgets.map((widget) => <WidgetCard key={widget.id} widget={widget} />)}
      </div>
    </section>
  );
}
