"use client";

import { useState } from "react";

import type { CSSProperties, ReactNode } from "react";

export type DashboardChartDatum = {
  label: string;
  value: number;
  color: string;
};

type DashboardAnalyticsProps = {
  title: string;
  description: string;
  statusData: DashboardChartDatum[];
  trendTitle: string;
  trendData: DashboardChartDatum[];
  statusNote?: string;
  trendNote?: string;
  secondaryTrendTitle?: string;
  secondaryTrendData?: DashboardChartDatum[];
  secondaryTrendNote?: string;
  statusDataByRange?: Record<number, DashboardChartDatum[]>;
  secondaryTrendDataByRange?: Record<number, DashboardChartDatum[]>;
  tertiaryTrendTitle?: string;
  tertiaryTrendData?: DashboardChartDatum[];
  tertiaryTrendNote?: string;
  tertiaryTrendFixed?: boolean;
};

function DonutChart({ data }: { data: DashboardChartDatum[] }) {
  const safeData = data.map((item) => ({ ...item, value: Number.isFinite(item.value) ? Math.max(0, Math.floor(item.value)) : 0 }));
  const total = safeData.reduce((sum, item) => sum + item.value, 0);
  let cursor = 0;
  const segments = safeData
    .filter((item) => item.value > 0)
    .map((item) => {
      const start = cursor;
      cursor += (item.value / Math.max(total, 1)) * 100;
      return `${item.color} ${start}% ${cursor}%`;
    });
  const style: CSSProperties = {
    background: total > 0
      ? `conic-gradient(${segments.join(", ")})`
      : "conic-gradient(#363a3d 0% 100%)",
  };

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div
        role="img"
        aria-label={safeData.map((item) => `${item.label}: ${item.value}`).join(", ")}
        className="relative h-40 w-40 shrink-0 rounded-full"
        style={style}
      >
        <div className="absolute inset-[22px] flex flex-col items-center justify-center rounded-full border border-dark-400 bg-dark-200">
          <span className="text-3xl font-bold tabular-nums text-white">{total}</span>
          <span className="text-[10px] uppercase tracking-wider text-dark-600">Appointments</span>
        </div>
      </div>
      <ul className="grid w-full grid-cols-1 gap-3">
        {safeData.map((item) => (
          <li key={item.label} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2 text-dark-700">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="flex items-center gap-2 font-semibold tabular-nums text-white">{item.value}<span className="text-[10px] font-normal text-dark-600">{total > 0 ? `${Math.round((item.value / total) * 100)}%` : "0%"}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrendBars({ data }: { data: DashboardChartDatum[] }) {
  const safeData = data.map((item) => ({ ...item, value: Number.isFinite(item.value) ? Math.max(0, Math.floor(item.value)) : 0 }));
  const max = Math.max(1, ...safeData.map((item) => item.value));
  if (safeData.length === 0) {
    return <p className="rounded-xl border border-dashed border-dark-500 p-6 text-center text-sm text-dark-700">No trend data is available yet.</p>;
  }

  return (
    <div className="flex h-48 items-end gap-2 border-b border-dark-400 px-1 pb-2 pt-4 sm:gap-3">
      {safeData.map((item) => {
        const height = item.value > 0 ? Math.max(5, (item.value / max) * 100) : 2;
        return (
          <div key={item.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
            <span className="text-[10px] font-semibold tabular-nums text-dark-700">{item.value}</span>
            <div className="flex w-full flex-1 items-end">
              <div
                className="mx-auto w-full max-w-12 rounded-t-md transition-[height]"
                style={{ height: `${height}%`, backgroundColor: item.color }}
                title={`${item.label}: ${item.value}`}
              />
            </div>
            <span className="max-w-full truncate text-[10px] text-dark-600">{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function ChartPanel({ title, note, children }: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <article className="min-w-0 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div className="mb-5">
        <h3 className="font-semibold text-white">{title}</h3>
        {note && <p className="mt-1 text-xs leading-5 text-dark-600">{note}</p>}
      </div>
      {children}
    </article>
  );
}

export function DashboardAnalytics({
  title,
  description,
  statusData,
  trendTitle,
  trendData,
  statusNote,
  trendNote,
  secondaryTrendTitle,
  secondaryTrendData = [],
  secondaryTrendNote,
  statusDataByRange,
  secondaryTrendDataByRange,
  tertiaryTrendTitle,
  tertiaryTrendData = [],
  tertiaryTrendNote,
  tertiaryTrendFixed = false,
}: DashboardAnalyticsProps) {
  const [range, setRange] = useState(6);
  const selectedStatusData = statusDataByRange?.[range] || statusData;
  const selectedTrendData = trendData.slice(-range);
  const selectedSecondaryTrendData = secondaryTrendDataByRange?.[range] || secondaryTrendData.slice(-range);
  const selectedTertiaryTrendData = tertiaryTrendFixed ? tertiaryTrendData : tertiaryTrendData.slice(-range);

  return (
    <section aria-label={title} className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-green-400">Analytics</p>
          <h2 className="mt-1 text-xl font-semibold text-white">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-dark-700">{description}</p>
        </div>
        <label className="grid gap-1 text-xs text-dark-600">
          Date range
          <select value={range} onChange={(event) => setRange(Number(event.target.value))} className="shad-input rounded-lg border p-2.5 text-sm">
            <option value={3}>Last 3 months</option>
            <option value={6}>Last 6 months</option>
            <option value={12}>Last 12 months</option>
            <option value={24}>Last 24 months</option>
          </select>
        </label>
      </div>
      <div className={tertiaryTrendTitle ? "grid min-w-0 gap-4 xl:grid-cols-4" : secondaryTrendTitle ? "grid min-w-0 gap-4 xl:grid-cols-3" : "grid min-w-0 gap-4 xl:grid-cols-2"}>
        <ChartPanel title="Appointment status distribution" note={statusNote}>
          <DonutChart data={selectedStatusData} />
        </ChartPanel>
        <ChartPanel title={trendTitle} note={trendNote}>
          <TrendBars data={selectedTrendData} />
        </ChartPanel>
        {secondaryTrendTitle && (
          <ChartPanel title={secondaryTrendTitle} note={secondaryTrendNote}>
            <TrendBars data={selectedSecondaryTrendData} />
          </ChartPanel>
        )}
        {tertiaryTrendTitle && (
          <ChartPanel title={tertiaryTrendTitle} note={tertiaryTrendNote}>
            <TrendBars data={selectedTertiaryTrendData} />
          </ChartPanel>
        )}
      </div>
    </section>
  );
}
