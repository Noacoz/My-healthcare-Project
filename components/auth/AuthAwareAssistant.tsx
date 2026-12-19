"use client";

import { usePathname } from "next/navigation";

import { CarePulseAssistant } from "@/components/ai/CarePulseAssistant";

export function AuthAwareAssistant() {
  const pathname = usePathname();
  const authUiEnabled = process.env.NEXT_PUBLIC_AUTH_UI_V2 === "true";
  const patientRegistration = /^\/patients\/[^/]+\/register\/?$/.test(pathname);
  const authRoute = pathname === "/" || pathname === "/doctor/login" || pathname === "/admin/staff-login" || patientRegistration;
  if (authUiEnabled && authRoute) return null;
  return <CarePulseAssistant />;
}
