// How actions are worded, on the screen and on the cards that ask first.

const ORDERS: [RegExp, string][] = [
  [/^Ran\b/, "Run"],
  [/^Wrote\b/, "Write"],
  [/^Edited\b/, "Edit"],
  [/^Deleted\b/, "Delete"],
  [/^Read\b/, "Read"],
  [/^Searched\b/, "Search"],
  [/^Looked\b/, "Look"],
  [/^Started\b/, "Start"],
  [/^Clicked\b/, "Click"],
  [/^Double-clicked\b/, "Double-click"],
  [/^Right-clicked\b/, "Right-click"],
  [/^Opened\b/, "Open"],
  [/^Scrolled\b/, "Scroll"],
  [/^Dragged\b/, "Drag"],
  [/^Took\b/, "Take"],
  [/^Typed\b/, "Type"],
  [/^Filled\b/, "Fill"],
  [/^Chose\b/, "Choose"],
  [/^Pressed\b/, "Press"],
  [/^Uploaded\b/, "Upload"],
];

const NOW: [RegExp, string][] = [
  [/^Ran\b/, "Running"],
  [/^Wrote\b/, "Writing"],
  [/^Edited\b/, "Editing"],
  [/^Deleted\b/, "Deleting"],
  [/^Read\b/, "Reading"],
  [/^Searched\b/, "Searching"],
  [/^Looked\b/, "Looking"],
  [/^Started\b/, "Starting"],
  [/^Clicked\b/, "Clicking"],
  [/^Double-clicked\b/, "Double-clicking"],
  [/^Right-clicked\b/, "Right-clicking"],
  [/^Opened\b/, "Opening"],
  [/^Scrolled\b/, "Scrolling"],
  [/^Dragged\b/, "Dragging"],
  [/^Took\b/, "Taking"],
  [/^Typed\b/, "Typing"],
  [/^Filled\b/, "Filling"],
  [/^Chose\b/, "Choosing"],
  [/^Pressed\b/, "Pressing"],
  [/^Uploaded\b/, "Uploading"],
  [/^Saved\b/, "Saving"],
  [/^Used\b/, "Using"],
];

/** The log says "Ran npm test". While it's still going, that is "Running npm test". */
export function asNow(title: string): string {
  for (const [past, now] of NOW) if (past.test(title)) return title.replace(past, now);
  return title;
}

/** The log says "Ran npm test". A card asking first says "Run npm test". */
export function asRequest(title: string): string {
  for (const [past, order] of ORDERS) if (past.test(title)) return title.replace(past, order);
  return title;
}

/** "Claude", "Claude and Grok", "Claude, ChatGPT and Grok" */
export function nameList(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "45 s", "12 min", "2 h 5 min" */
export function timeWords(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
}

/** "950", "12k", "1.2M": close enough for a count nobody adds up by hand. */
export function countWords(n: number | undefined): string {
  if (n === undefined) return "";
  if (n < 10_000) return n.toLocaleString("en-US");
  if (n < 999_500) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}
