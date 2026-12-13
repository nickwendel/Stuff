import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Delfontaine Notes",
  description: "Your handwritten notes, transcribed and sorted.",
  appleWebApp: { capable: true, title: "Notes", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#1b1a17" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <Link href="/" className="brand">
            Delfontaine Notes
          </Link>
          <Link href="/add" className="btn btn-primary">
            + Add notes
          </Link>
        </header>
        <main className="page">{children}</main>
      </body>
    </html>
  );
}
