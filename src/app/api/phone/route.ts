import { PersonError } from "@/server/files";
import { body, route } from "@/server/http";
import { allowComputer, deviceOf, endPairing, phoneStatus, removeDevice, startPairing, turnPhone } from "@/server/phone";
import { usingComputer } from "@/server/computer";

export const dynamic = "force-dynamic";

export const GET = route((req) => phoneStatus(deviceOf(req)));

interface Input {
  do: "on" | "off" | "pair" | "cancel" | "remove" | "allow";
  id: string;
  computer: boolean;
  for: "phone" | "computer";
}

export const POST = route(async (req) => {
  if (deviceOf(req)) throw new PersonError("That can only be changed on the computer itself.", 403);
  const input = await body<Input>(req);
  switch (input.do) {
    case "on":
    case "off":
      await turnPhone(input.do === "on");
      break;
    case "pair":
      if (usingComputer()) throw new PersonError("A model is working this screen, and it would see the code. Wait until it's done, or stop it.");
      startPairing(input.for === "computer" ? "computer" : "phone");
      break;
    case "cancel":
      endPairing();
      break;
    case "remove":
      removeDevice(String(input.id));
      break;
    case "allow":
      allowComputer(String(input.id), input.computer === true);
      break;
    default:
      throw new PersonError("That isn't something this can do.");
  }
  return phoneStatus();
});
