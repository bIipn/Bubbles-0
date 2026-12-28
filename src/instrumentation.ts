/** Runs once, when the app starts. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { closeProperly } = await import("./server/shutdown.ts");
  closeProperly();
  const { startPhone } = await import("./server/phone.ts");
  await startPhone();
  const { startBridge } = await import("./server/bridge.ts");
  startBridge();
  const { startWeb } = await import("./server/webdoor.ts");
  await startWeb();
}
