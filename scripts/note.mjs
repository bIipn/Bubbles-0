// node scripts/note.mjs notice "Title" "Text"
// Leaves a note on a run of the checks, from a workflow step.
import { note } from "./notes.mjs";

const [kind = "notice", title = "", ...text] = process.argv.slice(2);
note(["notice", "warning", "error"].includes(kind) ? kind : "notice", title, text.join(" "));
