"use client";

import { useState } from "react";

import { rollbackTenantSettings, saveTenantSettings } from "@/lib/actions/tenant-settings.actions";
import type { TenantConfig } from "@/lib/tenant-config-schema.mjs";

type AuditEntry = { id: string; action: string; version?: number; at: string; summary?: string; actorRole?: string; source: "fixture" | "session" | "server" };

function copyConfig(config: TenantConfig): TenantConfig {
  return structuredClone(config);
}

export function TenantSettingsWorkbench({
  initialConfig,
  fixtureMode = false,
  theme = "dark",
  initialAuditEvents = [],
  initialPreviousConfig = null,
}: {
  initialConfig: TenantConfig;
  fixtureMode?: boolean;
  theme?: "light" | "dark";
  initialAuditEvents?: Array<{ id: string; actorRole: string; action: string; summary: string; createdAt: string }>;
  initialPreviousConfig?: TenantConfig | null;
}) {
  const [draft, setDraft] = useState(() => copyConfig(initialConfig));
  const [published, setPublished] = useState(() => copyConfig(initialConfig));
  const [previous, setPrevious] = useState<TenantConfig | null>(() => initialPreviousConfig ? copyConfig(initialPreviousConfig) : null);
  const [version, setVersion] = useState(1);
  const [audit, setAudit] = useState<AuditEntry[]>(() => initialAuditEvents.map((event) => ({
    id: event.id,
    action: event.action,
    at: event.createdAt,
    summary: event.summary,
    actorRole: event.actorRole,
    source: "server",
  })));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const dirty = JSON.stringify(draft) !== JSON.stringify(published);

  function record(action: AuditEntry["action"], nextVersion: number, source: AuditEntry["source"]) {
    setAudit((entries) => [{
      id: source + "-" + (entries.length + 1),
      action,
      version: nextVersion,
      at: new Date().toISOString(),
      source,
    }, ...entries].slice(0, 8));
  }

  function updateDisplayName(value: string) {
    setDraft((current) => ({
      ...current,
      identity: { ...current.identity, displayName: value },
    }));
  }

  function updateTimezone(value: string) {
    setDraft((current) => ({
      ...current,
      locale: { ...current.locale, timezone: value },
    }));
  }

  async function publishDraft() {
    if (!dirty || busy) return;
    setBusy(true);
    setMessage("");
    try {
      let nextVersion = version + 1;
      if (!fixtureMode) {
        const result = await saveTenantSettings(draft);
        if (!result.success) {
          setMessage(result.error);
          return;
        }
        nextVersion = result.version;
        setVersion(result.version);
      } else {
        setVersion(nextVersion);
      }
      setPrevious(copyConfig(published));
      setPublished(copyConfig(draft));
      record("publish", nextVersion, fixtureMode ? "fixture" : "server");
      setMessage("Version published. The active preview now reflects this snapshot.");
    } catch {
      setMessage("The tenant settings change could not be published.");
    } finally {
      setBusy(false);
    }
  }

  async function rollback() {
    if (!previous || busy) return;
    setBusy(true);
    setMessage("");
    try {
      let nextVersion = version + 1;
      if (!fixtureMode) {
        const result = await rollbackTenantSettings();
        if (!result.success) {
          setMessage(result.error);
          return;
        }
        nextVersion = result.version;
        setVersion(result.version);
      } else {
        setVersion(nextVersion);
      }
      const restored = copyConfig(previous);
      setPrevious(copyConfig(published));
      setPublished(restored);
      setDraft(copyConfig(restored));
      record("rollback", nextVersion, fixtureMode ? "fixture" : "server");
      setMessage("Previous snapshot restored as a new version.");
    } catch {
      setMessage("The previous tenant settings snapshot could not be restored.");
    } finally {
      setBusy(false);
    }
  }

  function previewDraft() {
    record("preview", version, fixtureMode ? "fixture" : "session");
    setMessage("Preview refreshed from the current draft. Nothing has been published.");
  }

  return (
    <main data-theme={theme} className="tenant-settings-workbench mx-auto w-full max-w-7xl space-y-8 px-5 py-8 md:px-8">
      <header className="space-y-2">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-400">Tenant governance · Phase 4</p>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">Tenant settings</h1>
          <span className="rounded-full border border-amber-700/70 bg-amber-950/40 px-3 py-1 text-xs font-semibold text-amber-200">
            {fixtureMode ? "Synthetic fixture mode" : "Feature flag enabled"}
          </span>
        </div>
        <p className="max-w-3xl text-sm leading-6 text-dark-700">
          Edit a draft, inspect its preview, then publish a version. Rollback restores the previous snapshot as a new version.
          Publishing and rollback require settings:manage and create server-side audit events.
        </p>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)]">
        <section aria-labelledby="tenant-editor" className="space-y-5 rounded-2xl border border-dark-400 bg-dark-200 p-5">
          <div>
            <h2 id="tenant-editor" className="text-xl font-semibold">Draft configuration</h2>
            <p className="mt-1 text-sm text-dark-600">Changes remain local until you publish.</p>
          </div>

          <label className="block space-y-2 text-sm font-medium" htmlFor="tenant-display-name">
            Display name
            <input
              id="tenant-display-name"
              data-testid="tenant-display-name"
              value={draft.identity.displayName}
              maxLength={100}
              onChange={(event) => updateDisplayName(event.target.value)}
              className="w-full rounded-xl border border-dark-500 bg-dark-300 px-3 py-2.5 text-white outline-none focus:border-emerald-500"
            />
          </label>

          <label className="block space-y-2 text-sm font-medium" htmlFor="tenant-timezone">
            Default display timezone
            <input
              id="tenant-timezone"
              data-testid="tenant-timezone"
              value={draft.locale.timezone}
              maxLength={80}
              onChange={(event) => updateTimezone(event.target.value)}
              className="w-full rounded-xl border border-dark-500 bg-dark-300 px-3 py-2.5 text-white outline-none focus:border-emerald-500"
            />
          </label>

          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Module visibility draft</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(draft.modules).map(([key, enabled]) => (
                <label key={key} className="flex items-center gap-3 rounded-xl border border-dark-500 px-3 py-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(event) => setDraft((current) => ({
                      ...current,
                      modules: { ...current.modules, [key]: event.target.checked },
                    }))}
                    className="size-4 accent-emerald-500"
                  />
                  <span className="capitalize">{key.replace(/[A-Z]/g, (letter) => " " + letter.toLowerCase())}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-3">
            <button type="button" data-testid="preview-draft" onClick={previewDraft} className="rounded-xl border border-dark-500 px-4 py-2.5 text-sm font-semibold hover:border-emerald-500">
              Preview draft
            </button>
            <button type="button" data-testid="publish-draft" disabled={!dirty || busy} onClick={publishDraft} className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40">
              {busy ? "Saving…" : "Publish version"}
            </button>
            <button type="button" data-testid="rollback-version" disabled={!previous || busy} onClick={rollback} className="rounded-xl border border-amber-700 px-4 py-2.5 text-sm font-semibold text-amber-200 disabled:cursor-not-allowed disabled:opacity-40">
              Roll back previous
            </button>
          </div>
          <p role="status" aria-live="polite" data-testid="settings-status" className="min-h-6 text-sm text-emerald-300">{message}</p>
        </section>

        <section aria-labelledby="tenant-preview" className="space-y-5 rounded-2xl border border-dark-400 bg-dark-200 p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 id="tenant-preview" className="text-xl font-semibold">Live draft preview</h2>
              <p className="mt-1 text-sm text-dark-600">Preview only · not active until published</p>
            </div>
            <span className="rounded-full bg-dark-400 px-3 py-1 text-xs text-dark-600">v{version}{dirty ? " · draft" : " · published"}</span>
          </div>
          <article data-testid="tenant-preview-card" className="space-y-4 rounded-2xl border border-dark-500 bg-dark-300 p-5">
            <div className="flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-xl text-lg font-bold" style={{ backgroundColor: draft.identity.colors.primary.background, color: draft.identity.colors.primary.foreground }}>
                {draft.identity.displayName.slice(0, 1).toUpperCase() || "T"}
              </span>
              <div className="min-w-0">
                <h3 data-testid="preview-name" className="truncate text-lg font-bold">{draft.identity.displayName || "Unnamed tenant"}</h3>
                <p className="text-xs text-dark-600">CarePulse workspace preview</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl border border-dark-500 p-3"><p className="text-xs text-dark-600">Language</p><p className="mt-1 font-semibold">{draft.locale.language === "sw" ? "Kiswahili" : "English"}</p></div>
              <div className="rounded-xl border border-dark-500 p-3"><p className="text-xs text-dark-600">Timezone</p><p data-testid="preview-timezone" className="mt-1 break-all font-semibold">{draft.locale.timezone}</p></div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-dark-600">Enabled modules in draft</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(draft.modules).filter(([, enabled]) => enabled).map(([key]) => (
                  <span key={key} className="rounded-full border border-emerald-800 bg-emerald-950/40 px-2.5 py-1 text-xs text-emerald-200">{key}</span>
                ))}
                {!Object.values(draft.modules).some(Boolean) && <span className="text-xs text-dark-600">No modules selected.</span>}
              </div>
            </div>
          </article>

          <div className="space-y-3">
            <div className="flex items-center justify-between"><h3 className="font-semibold">Audit trail</h3><span className="text-xs text-dark-600">Latest 20 persisted + session</span></div>
            <p className="text-xs leading-5 text-dark-600">Persisted events are read from the existing audit_logs table and are written in the same transaction as each successful publish or rollback. Preview activity is local to this session.</p>
            <ol data-testid="tenant-audit-list" aria-label="Tenant settings audit activity" className="space-y-2">
              {audit.length === 0 && <li className="rounded-xl border border-dashed border-dark-500 p-3 text-sm text-dark-600">No changes recorded in this session.</li>}
              {audit.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dark-500 p-3 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium">{entry.action.replace("tenant.settings_", "").replaceAll("_", " ")}{entry.version ? " · v" + entry.version : ""}</span>
                    {entry.summary && <span className="mt-1 block text-xs text-dark-600">{entry.summary}</span>}
                    {entry.actorRole && <span className="mt-1 block text-[11px] text-dark-600">Actor role: {entry.actorRole}</span>}
                    <span className="mt-1 block text-[11px] text-dark-600">{entry.source === "server" ? "Persisted audit event" : entry.source === "fixture" ? "Fixture event" : "Session preview"}</span>
                  </span>
                  <time className="text-xs text-dark-600" dateTime={entry.at}>{entry.at ? new Date(entry.at).toLocaleString() : "Time unavailable"}</time>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>

      <aside role="note" className="rounded-2xl border border-amber-800/70 bg-amber-950/20 p-4 text-sm leading-6 text-amber-100/80">
        {fixtureMode
          ? "Synthetic fixture only. Publish, rollback and audit interactions are simulated locally; no Appwrite, patient data, or production settings are accessed."
          : "Tenant settings are guarded by TENANT_CONFIG_ENABLED and settings:manage. Do not enable the flag or provision storage until the owner-approved isolated acceptance and backup prerequisites are satisfied."}
      </aside>
    </main>
  );
}
