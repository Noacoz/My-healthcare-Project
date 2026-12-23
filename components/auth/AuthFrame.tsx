"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { useTenantConfig } from "@/components/tenant/TenantConfigProvider";
import { AUTH_UI_COPY, type AuthLanguage, type AuthMode } from "@/lib/auth-ui-copy";
import { replaceTenantBrand } from "@/lib/tenant-brand-copy.mjs";

type AuthContextValue = { copy: (typeof AUTH_UI_COPY)["en"]; language: AuthLanguage };
const AuthUIContext = createContext<AuthContextValue>({ copy: AUTH_UI_COPY.en, language: "en" });

export function useAuthCopy() {
  return useContext(AuthUIContext).copy;
}

export function AuthFrame({ mode, children, wide = false }: { mode: AuthMode; children: ReactNode; wide?: boolean }) {
  const tenantConfig = useTenantConfig();
  const tenantName = tenantConfig.identity.displayName;
  const support = tenantConfig.identity;
  const [language, setLanguage] = useState<AuthLanguage>(tenantConfig.locale.language);
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");
  const [systemTheme, setSystemTheme] = useState<"light" | "dark">("dark");
  const copy = replaceTenantBrand(AUTH_UI_COPY[language], tenantName);
  const content = copy.modes[mode];
  const resolvedTheme = theme === "system" ? systemTheme : theme;

  useEffect(() => {
    const preference = window.matchMedia("(prefers-color-scheme: light)");
    const updatePreference = () => setSystemTheme(preference.matches ? "light" : "dark");
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  return (
    <AuthUIContext.Provider value={{ copy, language }}>
      <div className="auth-v2" lang={language} data-theme={resolvedTheme} data-mode={mode}>
        <header className="authv2-header">
          <Link className="authv2-brand" href="/" aria-label={`${tenantName} home`}>
            <span className="authv2-brand-mark" aria-hidden="true"><svg viewBox="0 0 40 40"><path d="M4 21h9l4-8 6 16 5-10h8" /></svg></span>
            <span>{tenantName}</span>
          </Link>
          <div className="authv2-header-actions">
            <span className="authv2-concept-label">{content.portalLabel}</span>
            <button className="authv2-utility" type="button" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
              {resolvedTheme === "dark" ? copy.useLightMode : copy.useDarkMode}
            </button>
            <button className="authv2-utility authv2-language" type="button" aria-label={language === "en" ? "Kiswahili" : "English"} onClick={() => setLanguage(language === "en" ? "sw" : "en")}>
              {language === "en" ? "Kiswahili" : "English"}
            </button>
          </div>
        </header>
        <main className={wide ? "authv2-main authv2-main-wide" : "authv2-main"}>
          <section className="authv2-intro" aria-labelledby="authv2-hero">
            <p className="authv2-finishing-badge">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 10h4l2.2-4.5 3.1 9 2.3-4.5H18" /></svg>
              <span>{copy.finishingBadge}</span>
            </p>
            <p className="authv2-eyebrow">{content.eyebrow}</p>
            <h1 id="authv2-hero">{content.heroTitle}</h1>
            <p className="authv2-intro-copy">{content.heroDescription}</p>
            <div className="authv2-pulse-panel" aria-hidden="true">
              <svg viewBox="0 0 640 80" preserveAspectRatio="none">
                <path className="authv2-pulse-track" d="M4 40H168L190 40L210 18L234 62L258 27L278 40H370L392 40L412 14L434 66L458 40H636" />
                <path className="authv2-pulse-signal" d="M4 40H168L190 40L210 18L234 62L258 27L278 40H370L392 40L412 14L434 66L458 40H636" />
              </svg>
            </div>
          </section>
          <section className="authv2-card" aria-labelledby="authv2-card-title">
            <div className="authv2-card-top"><span>{content.portalLabel}</span><span className="authv2-progress-mark" aria-hidden="true"><i /><i /></span></div>
            <div className="authv2-card-heading"><h2 id="authv2-card-title">{content.cardTitle}</h2><p>{content.cardDescription}</p></div>
            {children}
            <nav className="authv2-route-links" aria-label={copy.language}>
              {mode === "patient" && <><Link href="/doctor/login">{copy.doctorAlternative}</Link><Link href="/?admin=true">{copy.adminAlternative}</Link></>}
              {mode === "doctor" && <Link href="/">{copy.returnPatient}</Link>}
              {mode === "staff" && <Link href="/?admin=true">{copy.adminAlternative}</Link>}
              {mode === "admin" && <><Link href="/admin/staff-login">{copy.staffAlternative}</Link><Link href="/">{copy.returnPatient}</Link></>}
            </nav>
            <div className="authv2-security-note">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5.5 6v5.3c0 4.4 2.7 7.7 6.5 9.7 3.8-2 6.5-5.3 6.5-9.7V6L12 3Z" /><path d="m9 12 2 2 4-4" /></svg>
              <p>{copy.secureNote}</p>
            </div>
          </section>
        </main>
        <footer className="authv2-footer">
          <span>© {new Date().getFullYear()} {tenantName}</span>
          <span>{copy.footer}</span>
          {(support.supportEmail || support.supportPhone || support.privacyUrl || support.termsUrl) && (
            <nav className="authv2-footer-links" aria-label={language === "en" ? "Clinic contact and policies" : "Mawasiliano na sera za kliniki"}>
              {support.supportEmail && <a href={`mailto:${support.supportEmail}`}>{language === "en" ? "Email support" : "Barua pepe ya msaada"}</a>}
              {support.supportPhone && <a href={`tel:${support.supportPhone}`}>{language === "en" ? "Call support" : "Piga simu"}</a>}
              {support.privacyUrl && <a href={support.privacyUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{language === "en" ? "Privacy" : "Faragha"}</a>}
              {support.termsUrl && <a href={support.termsUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{language === "en" ? "Terms" : "Masharti"}</a>}
            </nav>
          )}
        </footer>
      </div>
    </AuthUIContext.Provider>
  );
}
