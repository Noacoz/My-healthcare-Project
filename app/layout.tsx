import type { Metadata } from "next";
import "./globals.css";
import { Plus_Jakarta_Sans as FontSans } from "next/font/google";
import { headers } from "next/headers";
import { ThemeProvider } from "next-themes";

import { AuthAwareAssistant } from "@/components/auth/AuthAwareAssistant";
import { DashboardFeedbackProvider } from "@/components/feedback/DashboardFeedbackProvider";
import { cn } from "@/lib/utils";

const fontSans = FontSans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-sans",
});

export const metadata: Metadata = {
  title: "CarePulse",
  description:
    "An AI-assisted healthcare management platform with a role-aware assistant for explaining authorised appointment metrics and guiding patients, clinicians, and administrators.",
  icons: { icon: "/assets/icons/logo-icon.svg" },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get("x-nonce") || undefined;

  return (
    <html lang="en">
      <body className={cn("min-h-screen bg-dark-300 font-sans antialiased", fontSans.variable)}>
        <ThemeProvider attribute="class" defaultTheme="dark" nonce={nonce}>
          <DashboardFeedbackProvider>
            {children}
            <AuthAwareAssistant />
          </DashboardFeedbackProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
