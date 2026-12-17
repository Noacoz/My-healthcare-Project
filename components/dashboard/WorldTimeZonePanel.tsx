"use client";

import { useEffect, useMemo, useState } from "react";

import { getSupportedTimeZones, getTimeZoneOffsetLabel } from "@/lib/timezone";

const DEFAULT_CLOCKS = [
  "Africa/Nairobi",
  "Europe/London",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Calcutta",
  "Asia/Tokyo",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
];

const ALL_TIME_ZONES = getSupportedTimeZones();

function zoneLabel(timeZone: string) {
  return timeZone.replaceAll("_", " ").replaceAll("/", " / ");
}

export function WorldTimeZonePanel({ clinicTimeZone }: { clinicTimeZone?: string }) {
  const [now, setNow] = useState<Date | null>(null);
  const [zones, setZones] = useState<string[]>(() =>
    Array.from(new Set([...DEFAULT_CLOCKS, ...(clinicTimeZone ? [clinicTimeZone] : [])])),
  );
  const [search, setSearch] = useState("");
  const [selectedZone, setSelectedZone] = useState("");

  useEffect(() => {
    const initialUpdate = window.setTimeout(() => setNow(new Date()), 0);
    const interval = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearTimeout(initialUpdate);
      window.clearInterval(interval);
    };
  }, []);

  const availableZones = useMemo(() => {
    const term = search.trim().toLowerCase();
    return ALL_TIME_ZONES.filter((zone) =>
      !zones.includes(zone) && (!term || zone.toLowerCase().replaceAll("_", " ").includes(term) || zoneLabel(zone).toLowerCase().includes(term)),
    );
  }, [search, zones]);

  function addZone() {
    if (!selectedZone || zones.includes(selectedZone)) return;
    setZones((current) => [...current, selectedZone]);
    setSelectedZone("");
    setSearch("");
  }

  return (
    <section className="space-y-4 rounded-2xl border border-dark-400 bg-dark-200 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-green-400">Global time</p>
          <h2 className="mt-1 text-lg font-semibold text-white">World time zones</h2>
          <p className="mt-1 text-sm text-dark-700">Live local times across the world, including daylight-saving changes where applicable.</p>
        </div>
        <span className="rounded-full border border-dark-500 px-3 py-1 text-xs text-dark-600">
          {ALL_TIME_ZONES.length} time zones available
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="grid gap-1 text-xs text-dark-600">
          Search a time zone
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search city or region, e.g. Nairobi"
            className="shad-input min-w-0 rounded-lg border p-2.5 text-sm"
          />
        </label>
        <label className="grid gap-1 text-xs text-dark-600">
          Available time zones
          <select
            value={selectedZone}
            onChange={(event) => setSelectedZone(event.target.value)}
            className="shad-input min-w-0 rounded-lg border p-2.5 text-sm"
          >
            <option value="">Choose a time zone</option>
            {availableZones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
          </select>
        </label>
        <button
          type="button"
          onClick={addZone}
          disabled={!selectedZone}
          className="self-end rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
        >
          Add clock
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {zones.map((zone) => {
          const valid = ALL_TIME_ZONES.includes(zone);
          const localTime = now && valid
            ? new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now)
            : "--:--";
          const localDate = now && valid
            ? new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(now)
            : "Time unavailable";
          const offset = now && valid ? getTimeZoneOffsetLabel(now, zone) : "—";
          const isClinic = Boolean(clinicTimeZone && clinicTimeZone === zone);

          return (
            <article key={zone} className="relative rounded-xl border border-dark-400 bg-dark-300 p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate text-xs font-semibold text-dark-600">{zoneLabel(zone)}</p>
                <div className="flex items-center gap-2">
                  {isClinic && <span className="rounded-full bg-green-950 px-2 py-0.5 text-[10px] font-semibold text-green-300">Clinic</span>}
                  {!DEFAULT_CLOCKS.includes(zone) && zone !== clinicTimeZone && (
                    <button type="button" onClick={() => setZones((current) => current.filter((item) => item !== zone))} aria-label={"Remove " + zone} className="text-xs text-dark-600 hover:text-red-300">Remove</button>
                  )}
                </div>
              </div>
              <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-white">{localTime}</p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-dark-600">
                <span>{localDate}</span>
                <span>{offset}</span>
              </div>
            </article>
          );
        })}
      </div>
      <p className="text-[11px] leading-5 text-dark-600">
        Time-zone choices are provided by the browser&apos;s IANA time-zone database. Display clocks are informational; appointment storage remains in UTC and clinic scheduling uses the configured clinic time zone.
      </p>
    </section>
  );
}
