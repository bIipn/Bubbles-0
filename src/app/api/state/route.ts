import type { AppState } from "@/shared/types";
import { atWork } from "@/server/activity";
import { ROOT } from "@/server/files";
import { route } from "@/server/http";
import { machineInfo } from "@/server/machines";
import { deviceOf } from "@/server/phone";
import { runningIds } from "@/server/runs";
import { getSettings, listProjects, listThreads } from "@/server/store";
import { SYSTEM } from "@/server/system";
import { VERSION } from "@/shared/version";

export const dynamic = "force-dynamic";

export const GET = route((req): AppState => {
  const device = deviceOf(req);
  return {
    system: SYSTEM,
    version: VERSION,
    projects: listProjects(),
    threads: listThreads(),
    running: runningIds(),
    working: atWork().length,
    root: ROOT,
    machines: machineInfo(),
    machine: getSettings().computer?.machine ?? "",
    ...(device ? { device: { name: device.name, computer: device.computer } } : {}),
  };
});
