// Small updates. The desktop app is two things: the window around everything
// (this folder, which only changes with a new install) and the server inside it
// (the screen, the chats, the models), which is the same on every system. A new
// version is nearly always only a new server, so that is all this fetches: one
// file, checked against the release's own fingerprint, unpacked beside the
// others. If it doesn't start, the one before it runs again.
//
// Nothing here knows about Electron. main.cjs hands it a folder, a way to fetch,
// and the versions, so the tests can run all of it without a window.
const fs = require("node:fs");
const path = require("node:path");
const packs = require("./pack.cjs");

const REPO = "https://github.com/bIipn/Bubbles-0";
const FEED = `${REPO}/releases/latest/download/latest.json`;
const MARKER = "bubbles-update.json";

/** "0.4.1" as numbers. Undefined for anything that isn't three numbers. */
function parse(version) {
  const m = typeof version === "string" ? /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(version) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

/** True when a is a later version than b. */
function newer(a, b) {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

const isLocal = (url) => url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
/** Over https, or from this computer itself, which is how the tests serve one. */
const allowed = (url) => url.protocol === "https:" || isLocal(url);

/**
 * What a release says about itself. Everything is checked here, so the rest can
 * rely on it: a bad feed is the same as no feed.
 */
function readFeed(data, feedUrl) {
  const from = new URL(feedUrl);
  const bad = (what) => new Error(`The update list isn't readable (${what}).`);
  if (!data || typeof data !== "object") throw bad("not a list");
  if (!parse(data.version)) throw bad("version");
  if (!parse(data.shell)) throw bad("app version");
  const s = data.server;
  if (!s || typeof s.file !== "string" || !/^[\w.-]{1,80}$/.test(s.file)) throw bad("file");
  if (!Number.isInteger(s.size) || s.size < 1000 || s.size > 300e6) throw bad("size");
  if (typeof s.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(s.sha256)) throw bad("fingerprint");
  const base = typeof data.base === "string" ? new URL(data.base, from) : from;
  // The file comes from where the list came from, never from somewhere the list points to.
  if (base.origin !== from.origin || !allowed(base)) throw bad("address");
  const url = new URL(s.file, base.href.endsWith("/") || base === from ? base : `${base.href}/`);
  const page = typeof data.page === "string" && data.page.startsWith(`${REPO}/`) ? data.page : `${REPO}/releases/latest`;
  return {
    version: data.version,
    shell: data.shell,
    date: typeof data.date === "string" && !Number.isNaN(Date.parse(data.date)) ? data.date : undefined,
    notes: typeof data.notes === "string" ? data.notes.slice(0, 2000) : undefined,
    page,
    server: { url: url.href, size: s.size, sha256: s.sha256 },
  };
}

/** What was remembered from the last look is checked again: it has been lying in a file since. */
function sane(feed, feedUrl) {
  try {
    const url = new URL(feed.server.url);
    return Boolean(parse(feed.version) && parse(feed.shell) && /^[0-9a-f]{64}$/.test(feed.server.sha256) && Number.isInteger(feed.server.size) && allowed(url) && url.origin === new URL(feedUrl).origin);
  } catch {
    return false;
  }
}

/**
 * Takes a folder away, and never minds if it can't: Windows keeps a folder while a program still has it
 * open, and a virus scanner may hold a file for a moment. What stays is cleared up another time.
 */
function remove(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  } catch {
    // It stays for now.
  }
}

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};

/**
 * o.dir          where updates are kept: a folder of this app's own, outside the app itself
 * o.shell        the desktop app's version
 * o.builtIn      { dir, version }: the server the app was installed with
 * o.feed         the address of the update list
 * o.fetch        fetch
 * o.onChange     called whenever what state() says has changed
 * o.off          true where updates don't apply: the app run from its source folder
 */
function createUpdater(o) {
  const feedUrl = o.feed || FEED;
  const stateFile = path.join(o.dir, "state.json");
  const kept = { auto: true, bad: {}, ...readJson(stateFile, {}) };
  if (!kept.bad || typeof kept.bad !== "object") kept.bad = {};
  let phase = "idle";
  let progress;
  let problem;
  let latest = sane(kept.latest, feedUrl) ? kept.latest : undefined;
  let running = { version: o.builtIn.version, source: "built-in" };
  let busy;

  const save = () => {
    try {
      fs.mkdirSync(o.dir, { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify({ ...kept, latest }, null, 2));
    } catch {
      // Not being able to remember this only means asking again.
    }
  };
  const changed = () => o.onChange?.(state());
  const set = (next, extra = {}) => {
    phase = next;
    progress = extra.progress;
    problem = extra.problem;
    changed();
  };

  /** The updates that are here, whole, and that this app can run. */
  function installed() {
    let names = [];
    try {
      names = fs.readdirSync(o.dir);
    } catch {
      return [];
    }
    return names
      .filter((name) => parse(name))
      .map((name) => ({ dir: path.join(o.dir, name), ...readJson(path.join(o.dir, name, MARKER), {}) }))
      .filter((u) => u.version === path.basename(u.dir) && parse(u.shell) && fs.existsSync(path.join(u.dir, "server.js")))
      .sort((a, b) => (newer(a.version, b.version) ? -1 : 1));
  }

  const fits = (u) => newer(u.version, o.builtIn.version) && !kept.bad[u.version] && !newer(u.shell, o.shell);

  /** The server to start: the newest update that fits, or else the one the app came with. */
  function choose() {
    const best = o.off ? undefined : installed().find(fits);
    return best ? { dir: best.dir, version: best.version, source: "update" } : { dir: o.builtIn.dir, version: o.builtIn.version, source: "built-in" };
  }

  /** main.cjs says which one is answering. */
  function started(choice) {
    running = { version: choice.version, source: choice.source };
    settle();
  }

  /** Where things stand, going by the newest release that is known. */
  function settle() {
    if (phase === "checking" || phase === "downloading") return;
    if (!latest || !newer(latest.version, running.version)) return set("idle");
    if (kept.bad[latest.version]) return set("idle");
    if (newer(latest.shell, o.shell)) return set("reinstall");
    if (installed().some((u) => u.version === latest.version)) return set("ready");
    set("available");
  }

  /** Asks whether there is a newer version. `asked` when the person pressed the button, so they hear about a failure. */
  async function check(asked = false) {
    if (o.off) return undefined;
    if (busy) return busy;
    busy = (async () => {
      set("checking");
      try {
        const res = await o.fetch(feedUrl, { headers: { accept: "application/json", "user-agent": `Bubbles/${o.shell}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
        if (!res.ok) throw new Error(res.status === 404 ? "There's no release to look at yet." : `GitHub answered with an error (${res.status}).`);
        const feed = readFeed(await res.json(), feedUrl);
        latest = feed;
        kept.checkedAt = new Date().toISOString();
        save();
        phase = "idle";
        settle();
      } catch (e) {
        phase = "idle";
        settle();
        if (asked) set(phase, { problem: `Couldn't look for updates. ${offline(e) ? "This computer doesn't seem to be online." : e.message}` });
      }
    })().finally(() => (busy = undefined));
    return busy;
  }

  const offline = (e) => /fetch failed|ENOTFOUND|ECONNREFUSED|ENETUNREACH|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|timeout|aborted/i.test(`${e?.message} ${e?.cause?.code ?? ""}`);

  /** Fetches the newest server, checks it is the file the release says it is, and puts it beside the others. */
  async function download() {
    if (busy) return busy;
    if (phase !== "available" || !latest) return undefined;
    const want = latest;
    busy = (async () => {
      set("downloading", { progress: 0 });
      let part;
      try {
        const res = await o.fetch(want.server.url, { headers: { "user-agent": `Bubbles/${o.shell}` }, cache: "no-store", signal: AbortSignal.timeout(10 * 60_000) });
        if (!res.ok || !res.body) throw new Error(`GitHub answered with an error (${res.status}).`);
        const chunks = [];
        let got = 0;
        let said = 0;
        for await (const chunk of res.body) {
          got += chunk.length;
          // More than the release said it would be is not the file the release described.
          if (got > want.server.size) throw new Error("The download is bigger than the release says it should be, so it wasn't used.");
          chunks.push(Buffer.from(chunk));
          if (got - said > want.server.size / 50) {
            said = got;
            set("downloading", { progress: got / want.server.size });
          }
        }
        const data = Buffer.concat(chunks);
        if (data.length !== want.server.size || packs.sha256(data) !== want.server.sha256) throw new Error("The download isn't the file the release describes, so it wasn't used.");
        const inside = packs.open(data);
        if (inside.version !== want.version || inside.shell !== want.shell) throw new Error("The download is another version than the release says, so it wasn't used.");

        fs.mkdirSync(o.dir, { recursive: true });
        part = path.join(o.dir, `${want.version}.part-${Date.now().toString(36)}`);
        packs.unpack(data, part);
        // Written last: a folder without this was never finished.
        fs.writeFileSync(path.join(part, MARKER), JSON.stringify({ version: want.version, shell: want.shell, sha256: want.server.sha256, at: new Date().toISOString() }));
        const dest = path.join(o.dir, want.version);
        remove(dest);
        fs.renameSync(part, dest);
        phase = "idle";
        settle();
      } catch (e) {
        if (part) remove(part);
        phase = "idle";
        settle();
        set(phase, { problem: `The update didn't arrive. ${offline(e) ? "This computer doesn't seem to be online." : e.message}` });
      }
    })().finally(() => (busy = undefined));
    return busy;
  }

  /** An update that didn't start, or whose page never showed. It's taken away, and not fetched again. */
  function markBad(version, why) {
    kept.bad[version] = String(why).slice(0, 300);
    kept.wentBack = { version, why: kept.bad[version] };
    save();
    remove(path.join(o.dir, version));
    settle();
  }

  /** The page of this version came up, so it works here. */
  function confirm(version) {
    if (kept.good === version) return;
    kept.good = version;
    save();
    cleanUp();
  }

  /** Takes away what is no longer needed: older updates, and ones that were never finished. */
  function cleanUp() {
    let names = [];
    try {
      names = fs.readdirSync(o.dir);
    } catch {
      return;
    }
    for (const name of names) {
      const full = path.join(o.dir, name);
      if (/\.part-[a-z0-9]+$/.test(name)) remove(full);
      // Older ones, and one that was set aside but couldn't be taken away at the time.
      else if (parse(name) && name !== running.version && (!newer(name, running.version) || kept.bad[name])) remove(full);
    }
  }

  function state() {
    return {
      version: running.version,
      source: running.source,
      shell: o.shell,
      phase,
      progress,
      problem,
      latest: latest && newer(latest.version, running.version) ? { version: latest.version, notes: latest.notes, date: latest.date, page: latest.page } : undefined,
      wentBack: kept.wentBack,
      off: o.off ? true : undefined,
      auto: kept.auto !== false,
      checkedAt: kept.checkedAt,
    };
  }

  return {
    choose,
    started,
    check,
    download,
    markBad,
    confirm,
    cleanUp,
    state,
    setAuto(on) {
      kept.auto = Boolean(on);
      save();
      changed();
    },
    /** Gives an update that was taken back another go. */
    async retry() {
      if (kept.wentBack) delete kept.bad[kept.wentBack.version];
      delete kept.wentBack;
      save();
      settle();
      await check(true);
    },
    /** The person has read that an update was taken back. */
    dismiss() {
      delete kept.wentBack;
      save();
      changed();
    },
  };
}

module.exports = { createUpdater, readFeed, newer, parse, FEED, REPO };
