import type { ThreadEvent } from "@/shared/types";
import { listen, pendingApprovals, withoutComputer } from "@/server/events";
import { route } from "@/server/http";
import { deviceOf } from "@/server/phone";
import { isRunning } from "@/server/runs";
import { getThread } from "@/server/store";

export const dynamic = "force-dynamic";

/** Keeps the screen up to date. It starts with the whole chat, so reopening picks up mid-answer. */
export const GET = route((req, { id }) => {
  const thread = getThread(id!);
  const encoder = new TextEncoder();
  const noComputer = deviceOf(req)?.computer === false;
  let close = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      const send = (event: ThreadEvent) => write(`data: ${JSON.stringify(noComputer ? withoutComputer(event) : event)}\n\n`);
      const stop = listen(thread.id, send);
      const beat = setInterval(() => write(": still here\n\n"), 15_000);
      close = () => {
        stop();
        clearInterval(beat);
      };
      send({ type: "snapshot", thread, running: isRunning(thread.id), approvals: pendingApprovals(thread.id) });
      req.signal.addEventListener("abort", () => close(), { once: true });
    },
    cancel: () => close(),
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
