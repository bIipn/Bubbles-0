import type { NextConfig } from "next";

const developing = process.env.NODE_ENV === "development";

// The screen only ever talks to this app. A page can't load something from, or
// send something to, anywhere else, and no other site can put it in a frame.
const policy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${developing ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  `connect-src 'self'${developing ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** "npm run bundle" builds a server that runs without the rest of this folder, for the desktop app. */
const bundling = process.env.BUBBLES_BUNDLE === "1";

const config: NextConfig = {
  ...(bundling
    ? {
        output: "standalone" as const,
        outputFileTracingRoot: import.meta.dirname,
        // The helpers for the shared browser and for this computer's screen are started by their path, so nothing imports them.
        outputFileTracingIncludes: {
          "/*": [
            "node_modules/@playwright/mcp/**", "node_modules/playwright/**", "node_modules/playwright-core/**",
            "helpers/**", "node_modules/x11/{lib/**,package.json,LICENSE}", "node_modules/jpeg-js/**",
            "node_modules/@nut-tree-fork/libnut-{darwin,win32}/{package.json,LICENSE*,build/Release/*.{node,dll}}",
            "node_modules/@hurdlegroup/robotjs/{package.json,LICENSE*,prebuilds/win32-x64/**}",
          ],
        },
        // Each person uses their own Claude Code. The copy that comes with the SDK is left out, and so are picture tools nothing here uses.
        outputFileTracingExcludes: { "*": ["node_modules/@anthropic-ai/claude-agent-sdk-*/**", "node_modules/@img/**", "node_modules/sharp/**", "node_modules/typescript/**", "node_modules/playwright-core/.local-browsers/**"] },
      }
    : {}),
  // Next would save a copy of the page inside the app's own folder the first time it's opened.
  // Installed, that folder often can't be written to, and on a Mac writing there breaks the app's signature.
  // It would also write an AGENTS.md with notes about its own updates into this folder.
  experimental: { isrFlushToDisk: false, agentUpgrade: false },
  // No page here uses pictures that need resizing, so the tool for that isn't needed.
  images: { unoptimized: true },
  // Answers stream in word by word. Compression would hold them back.
  compress: false,
  poweredByHeader: false,
  devIndicators: false,
  // And so would "npm run dev", with other notes.
  agentRules: false,
  // These start other programs, so they have to be loaded as they are.
  // The last one starts programs the Windows way on Windows, which it also has to find out while running.
  serverExternalPackages: [
    "cross-spawn",
    "@anthropic-ai/claude-agent-sdk",
    "@modelcontextprotocol/sdk",
    "@playwright/mcp",
    "@google/genai",
  ],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: policy },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
};

export default config;
