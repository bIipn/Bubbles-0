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

/** The log says "Ran npm test". A card asking first says "Run npm test". */
export function asRequest(title: string): string {
  for (const [past, order] of ORDERS) if (past.test(title)) return title.replace(past, order);
  return title;
}

/** "Claude", "Claude and Grok", "Claude, ChatGPT and Grok" */
export function nameList(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
