import type { Metadata } from "next";
import { Bar } from "@/components/Bar";

/** The desktop app shows this in a small window while a model works the person's own screen. */
export const metadata: Metadata = { title: "👀 Bubbles bar" };

export default function Page() {
  return <Bar />;
}
