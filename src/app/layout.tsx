import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-400-italic.css";
import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow-semi-condensed/latin-500.css";
import "@fontsource/barlow-semi-condensed/latin-600.css";
import "@fontsource/commit-mono/latin-400.css";
import "./globals.css";

export const metadata: Metadata = {
  // The eyes are more than decoration here: helpers/computer knows this app's own window by them, and keeps a model out of it.
  title: "👀 Bubbles",
  description: "One chat for Claude, ChatGPT, Grok, Gemini, Copilot and models on your own computer, on the plans you already have.",
  applicationName: "Bubbles",
  appleWebApp: { capable: true, title: "Bubbles", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // When a phone's keyboard opens, the page gets shorter, and what is being typed stays in sight.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#d3ddd6" },
    { media: "(prefers-color-scheme: dark)", color: "#17221d" },
  ],
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
