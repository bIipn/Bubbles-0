// The Google services that have a server of their own for apps like this one.
// https://developers.google.com/workspace/guides/configure-mcp-servers

export interface GoogleProduct {
  id: string;
  name: string;
  host: string;
  /** What to ask for when it may only look, and what to add when it may also change things. */
  look: string[];
  change: string[];
}

const FILES = { look: ["drive.readonly"], change: ["drive.file"] };

export const GOOGLE: GoogleProduct[] = [
  { id: "gmail", name: "Gmail", host: "gmailmcp", look: ["gmail.readonly"], change: ["gmail.modify", "gmail.compose"] },
  {
    id: "calendar",
    name: "Calendar",
    host: "calendarmcp",
    look: ["calendar.calendarlist.readonly", "calendar.events.freebusy", "calendar.events.readonly"],
    change: ["calendar.events"],
  },
  { id: "drive", name: "Drive", host: "drivemcp", ...FILES },
  { id: "docs", name: "Docs", host: "docsmcp", look: [...FILES.look, "documents.readonly"], change: [...FILES.change, "documents"] },
  { id: "sheets", name: "Sheets", host: "sheetsmcp", look: [...FILES.look, "spreadsheets.readonly"], change: [...FILES.change, "spreadsheets"] },
  { id: "slides", name: "Slides", host: "slidesmcp", look: [...FILES.look, "presentations.readonly"], change: [...FILES.change, "presentations"] },
  { id: "tasks", name: "Tasks", host: "tasksmcp", look: ["tasks.readonly"], change: ["tasks"] },
];

/** Makes a sign-in key that only works for the person's own Google account. */
export const GOOGLE_SETUP = "https://console.cloud.google.com/auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=desktop&isAgent=true";
