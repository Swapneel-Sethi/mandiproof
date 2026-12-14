import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { snapshotMeta } from "@/lib/data/repository";
import { formatDate } from "@/lib/domain/measures";

export const metadata: Metadata = {
  title: "MandiProof: verified net realization for Maharashtra farmers",
  description:
    "Compare Maharashtra mandi markets on net realization using government price data, real road distances and costs you control. Every number shows its source.",
};

const NAV = [
  { href: "/", label: "Decide" },
  { href: "/coverage", label: "Data coverage" },
  { href: "/sources", label: "Sources" },
  { href: "/method", label: "Method" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const meta = snapshotMeta();

  return (
    <html lang="en">
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <header className="border-b border-hairline">
          <div className="mx-auto flex max-w-content flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Link href="/" className="flex items-center gap-2 text-ink no-underline">
                <span
                  aria-hidden="true"
                  className="inline-block h-6 w-6 rounded-sm bg-forest"
                />
                <span className="text-title-sm tracking-tight">MandiProof</span>
              </Link>
              <span className="hidden text-caption text-muted sm:inline">
                Maharashtra
              </span>
            </div>
            <nav aria-label="Primary" className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="text-body-md text-body no-underline hover:text-ink"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>

        <main id="main">{children}</main>

        <footer className="mt-section-sm border-t border-hairline">
          <div className="mx-auto max-w-content px-5 py-8">
            <p className="text-body-md text-body">
              Prices from the Government of India Open Government Data Platform
              (AGMARKNET), latest verified observation{" "}
              <strong className="font-medium text-ink">
                {formatDate(meta.observationDates[meta.observationDates.length - 1])}
              </strong>
              . Routes from OpenStreetMap. This is not real time data and is not
              presented as such.
            </p>
            <p className="mt-2 text-caption text-muted">
              MandiProof compares verified market data and calculates net
              realization. It does not promise a price or guarantee an income.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
