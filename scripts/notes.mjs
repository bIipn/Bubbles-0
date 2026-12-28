// Notes on a run of the checks. GitHub shows them on the list of checks, where
// they can be read on a phone without opening the full log.
import os from "node:os";

/** How GitHub wants a note's text written: on one line, with these spelled out. */
const text = (s) => String(s).replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const label = (s) => text(s).replaceAll(":", "%3A").replaceAll(",", "%2C");

/** kind: "notice" for what was found, "warning" for what to keep an eye on, "error" for what failed. */
export const note = (kind, heading, body = "") => console.log(`::${kind} title=${label(heading)}::${text(body) || " "}`);

/** This machine, in words: "Mac arm64". */
export const here = `${{ darwin: "Mac", win32: "Windows", linux: "Linux" }[process.platform] ?? process.platform} ${os.arch()}`;
