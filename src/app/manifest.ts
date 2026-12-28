import type { MetadataRoute } from "next";

/** For putting the app on a phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bubbles",
    short_name: "Bubbles",
    description: "One chat for Claude, ChatGPT, Grok, Gemini, Copilot and models on your own computer, on the plans you already have.",
    start_url: "/",
    display: "standalone",
    background_color: "#d3ddd6",
    theme_color: "#d3ddd6",
    icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
