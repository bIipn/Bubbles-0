// npm run test:keyboard: the screen, worked with the keyboard alone, in a real browser.
// Stand-ins answer for the models, so it needs no accounts and uses nothing.
// Needs "npm run build" first, and Chrome.
//
// It is here because a change to the screen can look right and still leave the
// keyboard where it shouldn't be: on the button that deletes, behind a panel, or
// walking a list in another order than the one on screen. It also runs an
// automatic accessibility checker (axe) over the main screens.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { startGitHub } from "./github-standin.mjs";
import { setUp } from "./setup.mjs";
import { log as asked, start } from "./stand-ins.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const axe = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const PORT = 4197;
const APP = `http://127.0.0.1:${PORT}`;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Chrome's own sandbox can't start for the root user, nor on GitHub's Linux machines. The only page it opens here is this app's.
const noSandbox = process.getuid?.() === 0 || (process.platform === "linux" && Boolean(process.env.GITHUB_ACTIONS));

// ── The app, in a folder of its own, with a stand-in for Gemini to answer ────
const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "bubbles-keyboard-")));
const standins = await start();
const clis = path.join(home, "clis");
fs.mkdirSync(clis);
const root = setUp({ home, clis, standins: standins.port, browserArgs: ["--headless", ...(noSandbox ? ["--no-sandbox"] : [])] });
const bundle = path.resolve(".next/standalone/server.js");
const how = fs.existsSync(bundle) ? [bundle] : ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(PORT)];
// A stand-in plays GitHub for the Hub's payloads, so that no check here reaches the internet.
const github = await startGitHub();
const app = spawn(process.execPath, how, {
  env: { ...process.env, BUBBLES_HOME: root, PORT: String(PORT), HOSTNAME: "127.0.0.1", BUBBLES_GITHUB_API: github.base, BUBBLES_GITHUB_DOWNLOADS: github.base },
  stdio: ["ignore", "ignore", "inherit"],
});

const call = async (method, url, body) => {
  const res = await fetch(APP + url, { method, headers: { "x-bubbles": "1", "content-type": "application/json" }, body: body && JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${url}: ${json.error}`);
  return json;
};
const until = async (fn, what, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) {
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}`);
};
const one = [{ provider: "gemini", model: "" }];
/** Sends a message and waits for the answer. Without a chat, it starts one. */
const say = async (text, thread) => {
  thread ??= (await call("POST", "/api/threads", { projectId: "general", how: "one", choices: one, mode: "ask" })).id;
  await call("POST", `/api/threads/${thread}/send`, { text, how: "one", choices: one, mode: "ask" });
  await until(async () => !(await call("GET", "/api/state")).running.includes(thread), "the stand-in to answer");
  return thread;
};

let failures = 0;
const only = process.env.ONLY && new RegExp(process.env.ONLY, "i");
const report = async (name, fn) => {
  if (only && !only.test(name)) return;
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (e) {
    failures++;
    console.log(`  FAIL  ${name}\n        ${e.message.split("\n").slice(0, process.env.MORE ? 40 : 6).join("\n        ")}`);
  }
};

let browser;
try {
  await until(() => fetch(`${APP}/api/state`).then((r) => r.ok, () => false), "the app to start");
  await call("GET", "/api/accounts");
  // A chat with links in it, one with a long name, and enough others that the list has to scroll.
  const chat = await say("Here are the links: [the docs](https://example.com/docs), [a script](javascript:alert(1)) and [mail us](mailto:hi@example.com).");
  const long = await say("Plan the whole family trip to the coast in July with all the stops along the way and where everyone sleeps");
  for (let i = 1; i <= 40; i++) await say(`Chat number ${i} about the garden`);

  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", args: noSandbox ? ["--no-sandbox"] : [] });
  const WIDE = { width: 1440, height: 950 };
  const PHONE = { width: 390, height: 844 };
  const open = async (viewport, where = `/#${chat}`, look = "light") => {
    const page = await browser.newPage({ viewport, colorScheme: look });
    await page.goto(APP + where);
    await page.waitForSelector(".box textarea");
    // Until every model has been looked at, a line still says so, and the screen is still settling.
    await page.waitForFunction(() => ![...document.querySelectorAll(".line-link, .jacks button")].some((el) => /Checking/.test(el.textContent ?? "")), null, { timeout: 30_000 }).catch(() => {});
    await page.waitForTimeout(500);
    return page;
  };
  /** Opens a page, runs the check on it, and closes it whatever happened. */
  const on = async (viewport, where, fn) => {
    const page = await open(viewport, where);
    try {
      await fn(page);
    } finally {
      await page.close();
    }
  };
  /** What has the keyboard: its label or words, and which part of the screen it is in. */
  const keyboardIsOn = (page) =>
    page.evaluate(() => {
      const a = document.activeElement;
      if (!a || a === document.body) return "nothing";
      const part = a.closest(".drawer") ? "panel" : a.closest(".side") ? "chats list" : a.closest('[role="alertdialog"]') ? "question" : a.closest(".box") ? "message box" : "page";
      return `${a.getAttribute("aria-label") ?? (a.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40)} (${part})`;
    });
  const press = async (page, key, pause = 300) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(pause);
  };

  console.log("\nthe keyboard");
  await report("the command list is on screen in the order the arrow keys walk it", () =>
    on(WIDE, undefined, async (page) => {
      for (const typed of ["/", "/s", "/a", "/m"]) {
        await page.locator(".box textarea").fill(typed);
        await page.waitForTimeout(200);
        const rows = () => page.evaluate(() => [...document.querySelectorAll('#commands [role="option"]')].map((el) => ({ n: Number(el.id.replace("command-", "")), picked: el.getAttribute("aria-selected") === "true" })));
        const before = await rows();
        assert.ok(before.length > 3, `"${typed}" brings up a list`);
        assert.deepEqual(before.map((r) => r.n), before.map((_, i) => i), `after "${typed}", the rows are numbered straight down the screen`);
        assert.equal(before.findIndex((r) => r.picked), 0, `after "${typed}", the first row is the one Enter would take`);
        await press(page, "ArrowDown", 100);
        await press(page, "ArrowDown", 100);
        assert.equal((await rows()).findIndex((r) => r.picked), 2, `after "${typed}", two presses of the down arrow are on the third row`);
      }
    }),
  );

  await report("the question before a model gets the computer starts on the answer that changes nothing", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator('button.hand[aria-label="Computer"]').focus();
      await press(page, "Enter");
      assert.equal(await keyboardIsOn(page), "Not now (question)");
      // The Enter that opened the question, pressed once more, must not be what hands the computer over.
      await press(page, "Enter");
      assert.equal(await page.locator('[role="alertdialog"]').count(), 0, "the question is gone");
      assert.equal(await page.locator('button.hand[aria-label="Computer"]').getAttribute("aria-pressed"), "false", "and the computer wasn't handed over");
      assert.equal(await keyboardIsOn(page), "Computer (message box)", "the keyboard is back on the switch");
      await press(page, "Enter");
      await press(page, "Escape");
      assert.equal(await page.locator('[role="alertdialog"]').count(), 0, "Escape closes the question too");
    }),
  );

  await report("deleting a chat asks first, and starts on the answer that keeps it", () =>
    on(WIDE, `/#${long}`, async (page) => {
      await page.locator('button[aria-label="Delete this chat"]').focus();
      await press(page, "Enter");
      assert.equal(await keyboardIsOn(page), "Keep it (page)");
      await press(page, "Enter", 500);
      assert.ok(JSON.stringify(await call("GET", "/api/state")).includes(long), "pressing Enter twice deleted nothing");
      assert.equal(await keyboardIsOn(page), "Delete this chat (page)", "and the keyboard is back where it was");
      await press(page, "Enter");
      await press(page, "Escape");
      assert.equal(await page.locator('[aria-label="Delete this chat?"]').count(), 0, "Escape is a no as well");
      assert.equal(await keyboardIsOn(page), "Delete this chat (page)");
      assert.ok(JSON.stringify(await call("GET", "/api/state")).includes(long));
    }),
  );

  await report("the skip link moves the keyboard and leaves the address alone", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator("a.skip").focus();
      await press(page, "Enter");
      assert.equal(await page.evaluate(() => location.hash), `#${chat}`, "the address still says which chat is open");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "message");
      await page.reload();
      await page.waitForSelector(".turn");
    }),
  );

  await report("a panel takes the keyboard, Escape closes it, and the keyboard goes back", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator('button.tab:has-text("Usage")').focus();
      await press(page, "Enter", 500);
      assert.equal(await keyboardIsOn(page), "Close (panel)");
      await press(page, "Escape");
      assert.equal(await page.locator(".drawer").count(), 0, "Escape closed it");
      assert.equal(await keyboardIsOn(page), "Usage (page)");
    }),
  );

  await report("Escape while typing doesn't throw away what was typed", () =>
    on(WIDE, undefined, async (page) => {
      // In the message box, with a panel open beside it.
      await page.locator('button.tab:has-text("Screen")').click();
      await page.waitForTimeout(600);
      await page.locator(".box textarea").click();
      await page.keyboard.type("half a message");
      await press(page, "Escape");
      assert.equal(await page.locator(".drawer").count(), 1, "the panel beside the message is left alone");
      assert.equal(await page.locator(".box textarea").inputValue(), "half a message");
      // In a box of the panel itself.
      const address = page.locator('.drawer input[placeholder="Address or search"]');
      await address.click();
      await page.keyboard.type("example.com/half");
      await press(page, "Escape");
      assert.equal(await page.locator(".drawer").count(), 1, "the first Escape only leaves the box");
      assert.equal(await address.inputValue(), "example.com/half");
      assert.equal(await keyboardIsOn(page), "Close (panel)");
      await press(page, "Escape");
      assert.equal(await page.locator(".drawer").count(), 0, "the second one closes the panel");
    }),
  );

  await report("on a phone, a panel opened from the chats list gets the keyboard, and gives it back", () =>
    on(PHONE, undefined, async (page) => {
      await page.locator('button[aria-label="Chats"]').click();
      await page.waitForTimeout(400);
      assert.equal(await keyboardIsOn(page), "Close chats (chats list)");
      await page.locator(".side .version").click();
      await page.waitForTimeout(600);
      assert.equal(await keyboardIsOn(page), "Close (panel)");
      for (let i = 0; i < 12; i++) {
        await press(page, "Tab", 30);
        assert.match(await keyboardIsOn(page), /\(panel\)$/, "Tab stays inside the panel while it covers the page");
      }
      await press(page, "Escape");
      assert.equal(await keyboardIsOn(page), "Chats (page)", "the list is tucked away again, so its button is the nearest thing");
    }),
  );

  await report("in the Hub, the arrow keys walk the themes, and a prompt goes to the message box with the keyboard", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator('button.tab:has-text("Hub")').click();
      const themes = page.locator('#panel [role="radiogroup"][aria-label="What you\'re working on"]');
      await themes.locator('[role="radio"][aria-checked="true"]').focus();
      assert.match(await keyboardIsOn(page), /^All \(panel\)$/);
      // One stop for the whole row: the arrows move inside it, and Tab leaves it.
      await press(page, "ArrowRight", 100);
      assert.match(await keyboardIsOn(page), /^Coding \(panel\)$/);
      assert.equal(await themes.locator('[aria-checked="true"]').textContent(), "Coding");
      await press(page, "End", 100);
      assert.match(await keyboardIsOn(page), /^Systems \(panel\)$/);
      await press(page, "Home", 100);
      for (let i = 0; i < 6; i++) await press(page, "ArrowRight", 60);
      assert.equal(await themes.locator('[aria-checked="true"]').textContent(), "Robots");
      assert.equal(await page.locator("#panel .hub-head").count(), 5, "the five ready prompts for robots");
      await press(page, "Tab", 100);
      assert.match(await keyboardIsOn(page), /^Prompts ?5 \(panel\)$/);
      await press(page, "Tab", 100);
      assert.match(await keyboardIsOn(page), /^Search robots prompts \(panel\)$/);
      await page.keyboard.type("wiring");
      await page.waitForTimeout(200);
      assert.equal(await page.locator("#panel .hub-head").count(), 1);
      await press(page, "Tab", 100);
      assert.match(await keyboardIsOn(page), /^Check my wiring before I power it/);
      assert.equal(await page.locator("#panel .hub-head").getAttribute("aria-expanded"), "false");
      await press(page, "Enter", 200);
      assert.equal(await page.locator("#panel .hub-head").getAttribute("aria-expanded"), "true");
      // The prompt's own text can be reached and scrolled with the keyboard, then its two buttons.
      await press(page, "Tab", 100);
      assert.match(await keyboardIsOn(page), /^The prompt \(panel\)$/);
      await press(page, "Tab", 100);
      assert.match(await keyboardIsOn(page), /^Use in chat \(panel\)$/);
      await press(page, "Enter", 300);
      assert.match(await page.locator(".box textarea").inputValue(), /^Check the wiring of this build before I switch it on\.\n\nGo through it one connection at a time\./);
      assert.match(await keyboardIsOn(page), /\(message box\)$/, "and the keyboard is where the prompt went");
    }),
  );

  await report("a template's blanks are filled in with the keyboard, and what is left empty shows in the message", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator(".box textarea").fill("/templates error");
      await press(page, "Enter", 500);
      assert.equal(await page.locator('#panel [role="radio"][aria-checked="true"]:has-text("Templates")').count(), 1, "/templates opens the Hub at its templates");
      assert.equal(await page.locator('#panel input[type="search"]').inputValue(), "error");
      await page.locator('#panel .hub-head:has-text("Fix an error")').click();
      for (const label of ["Language", "The error", "The code", "What should have happened"]) assert.equal(await page.getByLabel(label, { exact: true }).count(), 1, `a field called ${label}`);
      await page.getByLabel("Language", { exact: true }).fill("TypeScript");
      await page.getByLabel("The error", { exact: true }).fill("TS2532: Object is possibly 'undefined'.");
      assert.match(await page.locator("#panel .hub-text").textContent(), /I'm working in TypeScript and I get this error:\n\nTS2532: Object is possibly 'undefined'\.\n\nIt comes from this code:\n\n\[the code\]/);
      assert.match(await page.locator("#panel .hub-body .quiet").textContent(), /^2 blanks are still empty\./);
      await page.locator('#panel button:has-text("Use in chat")').click();
      await page.waitForFunction(() => document.querySelector(".box textarea").value.length > 0);
      const sent = await page.locator(".box textarea").inputValue();
      assert.ok(sent.includes("TS2532") && sent.includes("[the code]") && sent.includes("What I expected: [what should have happened]") && !sent.includes("{{"), `what went into the message box: ${sent}`);
    }),
  );

  await report("a play shows all it sets up, is loaded with the keyboard, runs that way, and comes off again", () =>
    on(WIDE, "/", async (page) => {
      const strip = page.locator(".play-strip");
      const ways = page.locator('[aria-label="How they answer"] [aria-checked="true"]');
      await page.locator(".box textarea").fill("/plays one round");
      await press(page, "Enter", 500);
      assert.equal(await page.locator('#panel [role="radio"][aria-checked="true"]:has-text("Plays")').count(), 1, "/plays opens the Hub at its plays");
      const head = page.locator('#panel .hub-head:has-text("One round and done")');
      await head.focus();
      await press(page, "Enter", 200);
      const body = await page.locator("#panel .hub-body").innerText();
      for (const says of [/Gemini/, /Swarm: they make it/, /One\. Then it waits/, /More than half/, /A play can't change that/, /At least \d+ answers/]) assert.match(body, says);
      await press(page, "Tab", 100);
      assert.match(await keyboardIsOn(page), /^Load this play \(panel\)$/);
      await press(page, "Enter", 300);
      assert.match(await strip.innerText(), /One round and done[\s\S]*up to 1 round · most have to agree/);
      assert.equal(await ways.textContent(), "Swarm");
      assert.match(await keyboardIsOn(page), /\(message box\)$/, "the keyboard is where the message goes");
      assert.equal((await call("GET", "/api/state")).working, 0, "nothing was sent");
      // The socket still turns a model on, and it takes part.
      await page.locator('[data-jack="local"]').click();
      assert.match(await strip.innerText(), /Gemini[\s\S]*Local/);
      await page.locator('select[aria-label="What it may do"]').selectOption("auto");
      await page.locator(".box textarea").fill("build play.html never happy");
      await press(page, "Enter", 300);
      await page.locator('.swarm button:has-text("Keep going")').waitFor({ timeout: 60_000 });
      assert.match(await page.locator(".turn.mine .through").textContent(), /^One round and done$/);
      const id = new URL(page.url()).hash.slice(1);
      const saved = JSON.parse(fs.readFileSync(path.join(root, ".app/threads", `${id}.json`), "utf8"));
      const [s] = saved.swarms;
      assert.deepEqual([s.state, s.round, s.most, s.agree, s.play.name], ["paused", 1, 1, "most", "One round and done"], "it stopped after its one round");
      assert.equal(await strip.count(), 1, "the play stays on in the chat that was just started");
      await strip.locator('button:has-text("Take off")').click();
      assert.equal(await strip.count(), 0);
      assert.equal(await ways.textContent(), "One", "and the switches are back where they were");
    }),
  );

  await report("a play's roles reach the models, in turns, and the chat shows who had which", () =>
    on(WIDE, "/", async (page) => {
      await page.locator('[aria-label="How they answer"] [role="radio"]:has-text("At once")').click();
      if ((await page.locator('[data-jack="local"]').getAttribute("aria-checked")) !== "true") await page.locator('[data-jack="local"]').click();
      await page.locator(".box textarea").fill("/plays sharpen");
      await press(page, "Enter", 500);
      await page.locator('#panel .hub-head:has-text("Sharpen a prompt")').click();
      await page.locator('#panel button:has-text("Load this play")').click();
      asked.length = 0;
      await page.locator(".box textarea").fill("Write a poem about the sea.");
      await press(page, "Enter", 300);
      await page.waitForFunction(() => document.querySelectorAll(".prose").length >= 2 && !document.querySelector(".box footer .button:not(.send)"), null, { timeout: 60_000 });
      const mine = page.locator(".turn.mine");
      assert.match(await mine.innerText(), /^Sharpen a prompt: Gemini \(Reader, Writer\) and Local \(Troublemaker\)\s+Write a poem about the sea\.$/);
      const told = asked.map((l) => JSON.stringify(l.body));
      assert.ok(told.some((t) => /You have 2: .*Reader.* and .*Writer/.test(t)), "Gemini was told both of its roles");
      assert.ok(told.some((t) => /Your role is .*Troublemaker/.test(t)), "and Local its own");
      assert.ok(told.every((t) => !/Take on|run_tests/.test(t)) && told.some((t) => /This is a prompt I want to make better/.test(t)), "the play's words went along");
    }),
  );

  await report("/payloads with words asks GitHub for them, and a repository is loaded and taken out again with the keyboard", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator(".box textarea").fill("/payloads walker");
      await press(page, "Enter", 300);
      await page.locator('#panel .hub-repo:has-text("acme/walker")').waitFor();
      assert.equal(await page.locator("#panel h3").last().textContent(), "“walker” on GitHub1");
      assert.equal(github.seen.at(-1).query, "walker");
      const load = page.locator('#panel .hub-repo button:has-text("Load")');
      await load.focus();
      await press(page, "Enter", 200);
      await page.locator('#panel h3:has-text("In this project")').waitFor();
      assert.match(await page.locator("#panel .items").first().textContent(), /acme\/walker.*payloads\/acme-walker · 5 files · \d+ bytes · MIT/);
      assert.equal(await page.locator('#panel .hub-repo button:has-text("Load again")').count(), 1);
      // Ask about it: what to say to a model, ready in the message box.
      await page.locator('#panel button:has-text("Ask about it")').click();
      await page.waitForFunction(() => document.querySelector(".box textarea").value.length > 0);
      assert.equal(await page.locator(".box textarea").inputValue(), "Read payloads/acme-walker (acme/walker) and tell me what it is, how it is laid out, and which parts of it would help with what we're working on.");
      // Removing asks first, and Keep is one press away.
      await page.locator('#panel button:has-text("Remove")').click();
      assert.match(await page.locator("#panel .items").first().textContent(), /Take its files out of this project\?/);
      await page.locator('#panel button:has-text("Keep")').click();
      assert.equal(await page.locator('#panel h3:has-text("In this project")').count(), 1);
      await page.locator('#panel button:has-text("Remove")').click();
      await page.locator('#panel .items button:has-text("Remove")').click();
      await page.locator('#panel h3:has-text("In this project")').waitFor({ state: "detached" });
      assert.deepEqual((await call("GET", "/api/payloads?project=general")).loaded, []);
    }),
  );

  await report("when GitHub can't be asked, the Hub says why and still shows what is loaded", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator(".box textarea").fill("/payloads toooften");
      await press(page, "Enter", 300);
      const alert = page.locator('#panel [role="alert"]');
      await alert.waitFor();
      assert.match(await alert.textContent(), /GitHub only lets Bubbles look a few times a minute/);
      // Emptying the box goes back to the list, without pressing anything.
      await page.locator('#panel input[type="search"]').fill("");
      await page.locator("#panel .hub-repo").first().waitFor();
      assert.equal(await page.locator('#panel [role="alert"]').count(), 0);
    }),
  );

  console.log("\nthe screen");
  await report("a long list of chats doesn't make the page taller than the window", () =>
    on(WIDE, undefined, async (page) => {
      const found = await page.evaluate(() => {
        const list = document.querySelector(".chats");
        window.scrollTo(0, 1e6);
        const moved = window.scrollY;
        window.scrollTo(0, 0);
        return { listScrolls: list.scrollHeight > list.clientHeight, taller: document.scrollingElement.scrollHeight - innerHeight, moved };
      });
      assert.ok(found.listScrolls, "there are enough chats here for the list to scroll");
      assert.deepEqual({ taller: found.taller, moved: found.moved }, { taller: 0, moved: 0 });
    }),
  );

  await report("on a phone, nothing makes the page wider than the screen, with a panel open or not", () =>
    on(PHONE, `/#${long}`, async (page) => {
      const wider = () =>
        page.evaluate(() => {
          window.scrollTo(1e6, 0);
          const moved = window.scrollX;
          window.scrollTo(0, 0);
          return { wider: document.scrollingElement.scrollWidth - innerWidth, moved };
        });
      assert.deepEqual(await wider(), { wider: 0, moved: 0 });
      // The Bridge panel holds the widest things in the app: a row of every app to pick from, and the line to paste into Terminal.
      await page.locator('button.tab:has-text("Bridge")').click();
      await page.locator('#panel [role="radio"]:has-text("Claude Code")').click();
      await page.locator("#panel pre").first().waitFor();
      assert.deepEqual(await wider(), { wider: 0, moved: 0 }, "with the Bridge panel open");
      // Every app in the row can be reached: the row wraps instead of running off the screen.
      const row = await page.evaluate(() => [...document.querySelectorAll('#panel [aria-label="Which app"] [role="radio"]')].map((b) => Math.round(b.getBoundingClientRect().right)));
      assert.ok(row.length >= 9 && row.every((right) => right <= 390), `the apps end at ${row.join(", ")}`);
      const line = await page.evaluate(() => {
        const pre = document.querySelector("#panel pre");
        return { right: Math.round(pre.getBoundingClientRect().right), screen: innerWidth, scrolls: pre.scrollWidth > pre.clientWidth };
      });
      assert.ok(line.right <= line.screen, `the line's box ends at ${line.right} on a screen ${line.screen} wide`);
      assert.ok(line.scrolls, "and the long line scrolls inside its own box");
      // The Hub has the most to pick from: twenty-one themes, and up to thirty topics in one.
      await page.locator('#panel button[aria-label="Close"]').click();
      await page.locator('button.tab:has-text("Hub")').click();
      await page.locator('#panel [role="radio"]:has-text("Payloads")').click();
      await page.locator('#panel [role="radio"]:has-text("Coding")').click();
      await page.locator('#panel button:has-text("All 31 topics")').click();
      await page.locator("#panel .hub-repo").first().waitFor();
      assert.deepEqual(await wider(), { wider: 0, moved: 0 }, "with the Hub open on its payloads");
      const chips = await page.evaluate(() => [...document.querySelectorAll('#panel [role="radio"]')].map((b) => Math.round(b.getBoundingClientRect().right)));
      assert.ok(chips.length >= 22 + 4 + 31 && chips.every((right) => right <= 390), `the choices end at ${Math.max(...chips)}`);
      const rows = await page.evaluate(() => [...document.querySelectorAll("#panel .hub-repo")].map((r) => Math.round(r.getBoundingClientRect().right)));
      assert.ok(rows.length >= 4 && rows.every((right) => right <= 390), `the repositories end at ${Math.max(...rows)}`);
    }),
  );

  await report("on a phone, a long chat name ends in three dots, inside the screen", () =>
    on(PHONE, `/#${long}`, async (page) => {
      const name = await page.evaluate(() => {
        const b = document.querySelector(".title-button");
        return { right: Math.round(b.getBoundingClientRect().right), screen: innerWidth, cut: b.scrollWidth > b.clientWidth };
      });
      assert.ok(name.right <= name.screen, `it ends at ${name.right} on a screen ${name.screen} wide`);
      assert.ok(name.cut, "and it is cut short");
    }),
  );

  await report("a link a model wrote opens only when it is a web or mail address", () =>
    on(WIDE, undefined, async (page) => {
      const links = await page.evaluate(() => [...document.querySelectorAll(".prose a")].map((a) => a.getAttribute("href")));
      assert.deepEqual(links, ["https://example.com/docs", "mailto:hi@example.com"]);
      assert.match(await page.locator(".prose").last().innerText(), /a script/, "the words of the other one are still there, as plain words");
      // A screen reader is told where a link opens, without those words being part of the answer.
      assert.equal(await page.evaluate(() => document.getElementById(document.querySelector(".prose a").getAttribute("aria-describedby"))?.textContent?.trim()), "Opens in a new tab");
      const selected = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents([...document.querySelectorAll(".prose")].at(-1));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        return getSelection().toString();
      });
      assert.doesNotMatch(selected, /new tab/, "selecting an answer and copying it gives the answer, and nothing else");
      assert.match(selected, /the docs, a script and mail us\./);
    }),
  );

  console.log("\nthe accessibility checker");
  const checked = async (page, name) => {
    await page.evaluate(axe);
    const found = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ["violations"] })).violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n          ${v.nodes[0].html.slice(0, 140)}`));
    assert.deepEqual(found, [], name);
  };
  await report("finds nothing on a chat, the command list, a panel and the computer question", () =>
    on(WIDE, undefined, async (page) => {
      await checked(page, "a chat");
      await page.locator(".box textarea").fill("/s");
      await page.waitForTimeout(200);
      await checked(page, "the command list");
      await page.locator(".box textarea").fill("");
      for (const panel of ["Hub", "Memory", "Screen", "Connections", "Files", "Activity", "Usage", "Bridge"]) {
        await page.locator(`button.tab:has-text("${panel}")`).click();
        await page.waitForTimeout(900);
        await checked(page, `the ${panel} panel`);
      }
      // The Bridge panel's other halves: a line to paste, a list for an editor, and the door to the web.
      for (const app of ["Gemini CLI", "VS Code"]) {
        await page.locator(`#panel [role="radio"]:has-text("${app}")`).click();
        await checked(page, `the Bridge panel, for ${app}`);
      }
      await page.locator('#panel [role="radio"]:has-text("On the web or a phone")').click();
      await page.waitForTimeout(300);
      await checked(page, "the Bridge panel, on the web");
      await page.locator('#panel [role="radio"]:has-text("My own")').click();
      await page.locator('#panel input[aria-label="Your own web address"]').waitFor();
      await checked(page, "the Bridge panel, with an address of the person's own");
      await press(page, "Escape");
      await page.locator('button.hand[aria-label="Computer"]').click();
      await page.waitForTimeout(300);
      await checked(page, "the computer question");
    }),
  );
  await report("finds nothing in the Hub: a prompt open, a template with its blanks, and payloads found and loaded", () =>
    on(WIDE, undefined, async (page) => {
      await page.locator('button.tab:has-text("Hub")').click();
      await page.locator('#panel [role="radio"]:has-text("Trading")').click();
      await page.locator("#panel .hub-head").first().click();
      await checked(page, "the Hub, with a prompt open");
      await page.locator('#panel [role="radio"]:has-text("Templates")').click();
      await page.locator("#panel .hub-head").first().click();
      await page.locator("#panel .hub-blank input").first().fill("BTC against the dollar");
      await checked(page, "the Hub, with a template being filled in");
      await page.locator('#panel [role="radio"]:has-text("Payloads")').click();
      await page.locator("#panel .hub-repo").first().waitFor();
      await page.locator('#panel .hub-repo button:has-text("Load")').first().click();
      await page.locator('#panel h3:has-text("In this project")').waitFor();
      await checked(page, "the Hub, with payloads found and one loaded");
      await page.locator('#panel button:has-text("Remove")').click();
      await checked(page, "the Hub, asking before it removes one");
      await page.locator('#panel .items button:has-text("Remove")').click();
      await page.locator('#panel h3:has-text("In this project")').waitFor({ state: "detached" });
    }),
  );
  await report("finds nothing in the Hub's plays, with one open and loaded, in both looks and on a phone", async () => {
    for (const [size, look] of [[WIDE, "light"], [WIDE, "dark"], [PHONE, "light"]]) {
      const page = await open(size, "/", look);
      try {
        await page.locator('button.tab:has-text("Hub")').click();
        await page.locator('#panel [role="radio"]:has-text("Plays")').click();
        await page.locator('#panel .hub-head:has-text("Ship a change")').click();
        await checked(page, `a play that is open, ${look}`);
        const right = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#panel [role="radio"], #panel .hub-body *')].map((b) => Math.round(b.getBoundingClientRect().right))));
        assert.ok(right <= size.width, `it ends at ${right}`);
        await page.locator('#panel button:has-text("Load this play")').click();
        await page.locator(".play-strip").waitFor();
        await checked(page, `a play that is loaded, ${look}`);
        assert.equal(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth), 0);
      } finally {
        await page.close();
      }
    }
  });
  await report("finds nothing in the dark look, or before any chat", async () => {
    for (const [where, look, name] of [[`/#${chat}`, "dark", "a chat in the dark look"], ["/", "light", "the start"], ["/", "dark", "the start in the dark look"]]) {
      const page = await open(WIDE, where, look);
      try {
        await checked(page, name);
      } finally {
        await page.close();
      }
    }
  });
  await report("finds nothing on a phone, with the chats list closed and open", () =>
    on(PHONE, undefined, async (page) => {
      await checked(page, "a chat on a phone");
      await page.locator('button[aria-label="Chats"]').click();
      await page.waitForTimeout(500);
      await checked(page, "the chats list on a phone");
      await page.locator(".side .version").click();
      await page.waitForTimeout(1500);
      await checked(page, "the Check-up panel on a phone");
      await page.locator('#panel button[aria-label="Close"]').click();
      await page.locator('button.tab:has-text("Hub")').click();
      await page.locator('#panel [role="radio"]:has-text("Payloads")').click();
      await page.locator("#panel .hub-repo").first().waitFor();
      await checked(page, "the Hub's payloads on a phone");
    }),
  );

  console.log("\nafterwards");
  // Pages were opened, reloaded and closed in the middle of asking the app things. None of that is a problem to report.
  await report("Check-up has nothing to say went wrong", async () => assert.deepEqual((await call("GET", "/api/checkup")).problems, []));
} catch (e) {
  failures++;
  console.error(e);
}

await browser?.close();
app.kill("SIGINT");
await new Promise((r) => (app.exitCode === null ? app.once("exit", r) : r()));
standins.server.closeAllConnections();
standins.server.close();
await github.close();
if (!failures) fs.rmSync(home, { recursive: true, force: true });
console.log(failures ? `\n${failures} failed. What it left behind is in ${home}\n` : "\nAll good.\n");
process.exit(failures ? 1 : 0);
