"use client";

import type { ChartConfiguration, ChartType, Plugin } from "chart.js";
import Chart from "chart.js/auto";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type DashboardChartDatum = {
  label: string;
  value: number | null;
  color: string;
  suppressed?: boolean;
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

const CHART_TEXT = "#94a3a0";
const CHART_GRID = "rgba(148, 163, 160, 0.12)";
const PANEL_BORDER = "rgba(148, 163, 160, 0.16)";

function safeData(data: DashboardChartDatum[]) {
  return data.map((item) => ({
    ...item,
    value: item.value === null ? null : Number.isFinite(item.value) ? Math.max(0, Math.floor(item.value)) : 0,
  }));
}

function ChartCanvas<TType extends ChartType>({
  config,
  label,
  heightClass,
}: {
  config: ChartConfiguration<TType>;
  label: string;
  heightClass: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const chart = new Chart<TType>(canvas, config);
    return () => chart.destroy();
  }, [config]);

  return (
    <div className={"relative w-full min-w-0 " + heightClass}>
      <canvas ref={canvasRef} role="img" aria-label={label} />
    </div>
  );
}

function ChartPanel({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <article className="group min-w-0 overflow-hidden rounded-2xl border border-dark-400/80 bg-dark-200 p-5 shadow-[0_14px_38px_rgba(0,0,0,0.12)] transition-colors duration-200 hover:border-emerald-500/30 md:p-6">
      <div className="mb-4 min-h-[62px]">
        <h3 className="font-semibold tracking-tight text-white">{title}</h3>
        {note && <p className="mt-1.5 text-xs leading-5 text-dark-600">{note}</p>}
      </div>
      {children}
    </article>
  );
}

function StatusDonut({ data }: { data: DashboardChartDatum[] }) {
  const normalized = useMemo(() => safeData(data), [data]);
  const total = normalized.reduce((sum, item) => sum + (item.value ?? 0), 0);
  const centerTextPlugin = useMemo<Plugin<"doughnut">>(() => ({
    id: "carepulse-doughnut-center",
    afterDraw(chart) {
      const area = chart.chartArea;
      if (!area) return;
      const x = (area.left + area.right) / 2;
      const y = (area.top + area.bottom) / 2;
      const { ctx } = chart;
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 29px Inter, ui-sans-serif, system-ui, sans-serif";
      ctx.fillText(total.toLocaleString(), x, y - 7);
      ctx.fillStyle = "#87948f";
      ctx.font = "600 9px Inter, ui-sans-serif, system-ui, sans-serif";
      ctx.fillText("VISIBLE", x, y + 17);
      ctx.restore();
    },
  }), [total]);

  const config = useMemo<ChartConfiguration<"doughnut">>(() => ({
    type: "doughnut",
    data: {
      labels: normalized.map((item) => item.label),
      datasets: [{
        data: normalized.map((item) => item.value ?? 0),
        backgroundColor: normalized.map((item) => item.color),
        borderColor: "#171d1b",
        borderWidth: 4,
        borderRadius: 5,
        spacing: 2,
        hoverOffset: 7,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "76%",
      animation: { duration: 750, easing: "easeOutQuart" },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(10, 15, 14, 0.96)",
          borderColor: PANEL_BORDER,
          borderWidth: 1,
          cornerRadius: 10,
          padding: 12,
          displayColors: true,
          usePointStyle: true,
          callbacks: {
            label(context) {
              const datum = normalized[context.dataIndex];
              if (datum?.suppressed || datum?.value === null) return " " + (datum?.label || "Category") + ": Hidden";
              return " " + Number(context.parsed || 0).toLocaleString();
            },
          },
        },
      },
    },
    plugins: [centerTextPlugin],
  }), [centerTextPlugin, normalized, total]);

  return (
    <div className="space-y-4">
      <ChartCanvas
        config={config}
        label={"Appointment status distribution. Visible count: " + total + ". " + normalized.filter((item) => item.suppressed).length + " categories hidden."}
        heightClass="h-[178px]"
      />
      <ul className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        {normalized.map((item) => (
          <li key={item.label} className="flex min-w-0 items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-dark-700">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-white">{item.suppressed || item.value === null ? "Hidden" : item.value.toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrendAreaChart({
  title,
  data,
}: {
  title: string;
  data: DashboardChartDatum[];
}) {
  const normalized = useMemo(() => safeData(data), [data]);
  const config = useMemo<ChartConfiguration<"line">>(() => ({
    type: "line",
    data: {
      labels: normalized.map((item) => item.label),
      datasets: [{
        label: title,
        data: normalized.map((item) => item.value),
        borderColor: "#34d399",
        backgroundColor: "rgba(52, 211, 153, 0.13)",
        borderWidth: 2.5,
        fill: true,
        tension: 0.38,
        pointRadius: normalized.length > 12 ? 1.5 : 3,
        pointHoverRadius: 6,
        pointHitRadius: 12,
        pointBackgroundColor: "#34d399",
        pointBorderColor: "#101715",
        pointBorderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 750, easing: "easeOutQuart" },
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(10, 15, 14, 0.96)",
          titleColor: "#f8fafc",
          bodyColor: "#d1ddd8",
          borderColor: PANEL_BORDER,
          borderWidth: 1,
          cornerRadius: 10,
          padding: 12,
          displayColors: false,
          callbacks: {
            label(context) {
              const datum = normalized[context.dataIndex];
              if (datum?.suppressed || datum?.value === null) return " Hidden";
              return " " + Number(context.parsed.y || 0).toLocaleString() + " " + (title.toLowerCase().includes("registration") ? "registrations" : "appointments");
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: CHART_TEXT,
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 8,
            font: { size: 10 },
          },
        },
        y: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: CHART_GRID, drawTicks: false },
          ticks: {
            color: CHART_TEXT,
            precision: 0,
            padding: 9,
            font: { size: 10 },
          },
        },
      },
    },
  }), [normalized, title]);

  return (
    <ChartCanvas
      config={config}
      label={title + ": " + normalized.map((item) => item.label + " " + (item.suppressed || item.value === null ? "Hidden" : item.value)).join(", ")}
      heightClass="h-[252px]"
    />
  );
}

function DepartmentBarChart({ data }: { data: DashboardChartDatum[] }) {
  const normalized = useMemo(() => safeData(data), [data]);
  const config = useMemo<ChartConfiguration<"bar">>(() => ({
    type: "bar",
    data: {
      labels: normalized.map((item) => item.label),
      datasets: [{
        label: "Active services",
        data: normalized.map((item) => item.value ?? 0),
        backgroundColor: normalized.map((item) => item.color),
        borderRadius: 7,
        borderSkipped: false,
        maxBarThickness: 24,
        barPercentage: 0.72,
        categoryPercentage: 0.78,
      }],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 750, easing: "easeOutQuart" },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(10, 15, 14, 0.96)",
          titleColor: "#f8fafc",
          bodyColor: "#d1ddd8",
          borderColor: PANEL_BORDER,
          borderWidth: 1,
          cornerRadius: 10,
          padding: 12,
          displayColors: false,
          callbacks: {
            label(context) {
              return " " + Number(context.parsed.x || 0).toLocaleString() + " active services";
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: CHART_GRID, drawTicks: false },
          ticks: { color: CHART_TEXT, precision: 0, padding: 8, font: { size: 10 } },
        },
        y: {
          border: { display: false },
          grid: { display: false },
          ticks: {
            color: "#c1cbc7",
            autoSkip: false,
            font: { size: 10 },
          },
        },
      },
    },
  }), [normalized]);

  if (normalized.length === 0) {
    return (
      <div className="flex h-[252px] items-center justify-center rounded-xl border border-dashed border-dark-400 px-5 text-center text-sm text-dark-600">
        No active department services are available for this snapshot.
      </div>
    );
  }

  return (
    <ChartCanvas
      config={config}
      label={"Active services by department: " + normalized.map((item) => item.label + " " + (item.value ?? 0)).join(", ")}
      heightClass="h-[252px]"
    />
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
  const chartCount = 2 + Number(Boolean(secondaryTrendTitle)) + Number(Boolean(tertiaryTrendTitle));
  const gridColumns = chartCount >= 4 ? "2xl:grid-cols-4" : chartCount === 3 ? "xl:grid-cols-3" : "xl:grid-cols-2";

  return (
    <section aria-label={title} className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald-400">Analytics</p>
          <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-white">{title}</h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-dark-700">{description}</p>
        </div>
        <label className="grid shrink-0 gap-1.5 text-xs font-medium text-dark-600">
          Date range
          <select
            value={range}
            onChange={(event) => setRange(Number(event.target.value))}
            className="shad-input min-w-[150px] rounded-xl border border-dark-400 bg-dark-200 px-3 py-2.5 text-sm text-white outline-none transition focus:border-emerald-500"
          >
            <option value={3}>Last 3 months</option>
            <option value={6}>Last 6 months</option>
            <option value={12}>Last 12 months</option>
            <option value={24}>Last 24 months</option>
          </select>
        </label>
      </div>

      <div className={"grid min-w-0 grid-cols-1 gap-5 md:grid-cols-2 " + gridColumns}>
        <ChartPanel title="Appointment status" note={statusNote}>
          <StatusDonut data={selectedStatusData} />
        </ChartPanel>
        <ChartPanel title={trendTitle} note={trendNote}>
          <TrendAreaChart title={trendTitle} data={selectedTrendData} />
        </ChartPanel>
        {secondaryTrendTitle && (
          <ChartPanel title={secondaryTrendTitle} note={secondaryTrendNote}>
            <TrendAreaChart title={secondaryTrendTitle} data={selectedSecondaryTrendData} />
          </ChartPanel>
        )}
        {tertiaryTrendTitle && (
          <ChartPanel title={tertiaryTrendTitle} note={tertiaryTrendNote}>
            <DepartmentBarChart data={selectedTertiaryTrendData} />
          </ChartPanel>
        )}
      </div>
    </section>
  );
}
