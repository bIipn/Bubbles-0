import { actOnComputer } from "@/server/computer";
import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { addMachine, machineInfo, removeMachine } from "@/server/machines";
import { deviceOf } from "@/server/phone";
import { getSettings } from "@/server/store";

function onlyHere(req: Request): void {
  if (deviceOf(req)) throw new PersonError("That can only be changed on the computer itself.", 403);
}

/** Adds another computer, with the address and the code it shows, and picks it. */
export const POST = route(async (req) => {
  onlyHere(req);
  const { address, code, name } = await body<{ address: string; code: string; name: string }>(req);
  const machine = await addMachine(String(address ?? ""), String(code ?? ""), String(name ?? ""));
  await actOnComputer({ do: "machine", what: machine.id });
  return machineInfo();
});

export const DELETE = route(async (req) => {
  onlyHere(req);
  const { id } = await body<{ id: string }>(req);
  if (getSettings().computer?.machine === id) await actOnComputer({ do: "machine" });
  removeMachine(String(id));
  return machineInfo();
});
