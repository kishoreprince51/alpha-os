import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Project Alpha — AI Investment Committee",
  description:
    "Multi-agent AI trading research platform for NSE/BSE. Deterministic risk engine, human-approved paper trading, full evidence traceability. Research-only; not investment advice.",
  icons: {
    icon: "https://z-cdn.chatglm.cn/z-ai/static/logo.svg",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0d1117" },
    { media: "(prefers-color-scheme: light)", color: "#f7f8fa" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning on <html>: the inline theme script below
    // mutates documentElement.classList BEFORE React hydrates (by design —
    // it prevents the dark->light flash). This is the standard, documented
    // pattern; it only affects this element, never the app tree.
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem('alpha-theme')==='light'){document.documentElement.classList.remove('dark')}}catch(e){}`,
          }}
        />
      </head>
      {/* suppressHydrationWarning on <body>: browser extensions (screenshot
          tools, password managers, translators…) inject <script> tags and
          data-* attributes into <body> BEFORE hydration; React 19 then logs
          "server HTML didn't match client properties" citing the
          chrome-extension:// URL even though the app itself is consistent.
          Suppression is scoped to this element only — genuine mismatches in
          the rendered tree (children) are still reported. Verified in a
          clean, extension-free headless browser: zero hydration warnings. */}
      <body
        suppressHydrationWarning
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground font-sans`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
