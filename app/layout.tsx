import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";
import "./workspace.css";
import clsx from "clsx";
import { Analytics } from "@vercel/analytics/next"

import LayoutShell from "@/components/LayoutShell";
import AuthGate from "@/components/AuthGate";
import RowsSettle from "@/components/RowsSettle";
import { BrandProvider } from "@/components/BrandContext";
import { UserProvider } from "@/components/UserContext";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Titles and figures on Blake's dashboard (the .dash-ni rules in globals.css).
const displaySerif = Instrument_Serif({
  variable: "--font-display",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: {
    default: "FMG Portal",
    template: "%s · FMG Portal",
  },
  description:
    "Fragrance Marketing Group's internal portal — inventory forecasting, sales analysis, storefront management, marketing and team operations in one place.",
  applicationName: "FMG Portal",
};

export const viewport: Viewport = {
  // Matches --color-brand-900, so mobile browser chrome blends into the nav bar.
  themeColor: "#10293a",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <Analytics />
      <body
        className={clsx(
          geistSans.variable,
          geistMono.variable,
          displaySerif.variable,
          "antialiased bg-surface-muted text-ink"
        )}
      >
        <RowsSettle />
        <AuthGate>
          <UserProvider>
            <BrandProvider>
              <LayoutShell>{children}</LayoutShell>
            </BrandProvider>
          </UserProvider>
        </AuthGate>
      </body>
    </html>
  );
}
