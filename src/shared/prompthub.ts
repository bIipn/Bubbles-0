// The Prompt hub: ready prompts, templates with blanks to fill in, and payloads to load,
// all sorted by the same themes, so that picking "Robots" or "Trading" at the top
// shows what there is for that kind of work in every part.

export type ThemeId =
  | "coding"
  | "design"
  | "ai"
  | "data"
  | "automation"
  | "robots"
  | "gaming"
  | "engineering"
  | "trading"
  | "business"
  | "writing"
  | "learning"
  | "science"
  | "media"
  | "maps"
  | "home"
  | "cooking"
  | "health"
  | "career"
  | "security"
  | "systems";

/** One kind of thing to look for on GitHub, inside a theme. */
export interface Topic {
  /** Its theme and its name, as one word: robots/esp32. */
  id: string;
  name: string;
  /** What GitHub's search is asked for it. */
  find: string;
}

export interface Theme {
  id: ThemeId;
  name: string;
  /** What kind of work it is for, in a few words. */
  about: string;
  /** The first one is the widest, and is what a theme shows before a topic is picked. */
  topics: Topic[];
}

/** Something to fill in before a template is used. */
export interface Blank {
  /** The word between the braces: {{key}}. */
  key: string;
  label: string;
  /** An example, shown in the empty field. */
  hint?: string;
  /** Room for several lines: code, an error, a pasted message. */
  long?: boolean;
  /** A few choices to pick from in place of typing. */
  options?: string[];
}

/** A prompt that is ready to send, or, when it has blanks, a template to fill in first. */
export interface Prompt {
  id: string;
  theme: ThemeId;
  name: string;
  /** One line on what it gets you. */
  about: string;
  text: string;
  blanks?: Blank[];
}

const word = (name: string): string =>
  name
    .toLowerCase()
    .replace(/#/g, "sharp")
    .replace(/\+/g, "plus")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** A theme's topics, written as pairs of a name and what GitHub is asked. */
function theme(id: ThemeId, name: string, about: string, topics: [name: string, find: string][]): Theme {
  return { id, name, about, topics: topics.map(([n, find]) => ({ id: `${id}/${word(n)}`, name: n, find })) };
}

// Every topic here was looked up on GitHub before it was written down: it has to be a
// label that many repositories carry, and the ones at the top have to be about the
// thing the name says. ("servo" is the label of a web browser's engine, not of motors,
// so motors are found another way.)
export const THEMES: Theme[] = [
  theme("coding", "Coding", "Building, fixing and reviewing software", [
    ["Developer tools", "topic:developer-tools"],
    ["Starters", "topic:boilerplate"],
    ["React", "topic:react"],
    ["Next.js", "topic:nextjs"],
    ["Node", "topic:nodejs"],
    ["Python", "topic:python"],
    ["TypeScript", "topic:typescript"],
    ["JavaScript", "topic:javascript"],
    ["Rust", "topic:rust"],
    ["Go", "topic:go"],
    ["C# and .NET", "topic:dotnet"],
    ["Java", "topic:java"],
    ["C++", "topic:cpp"],
    ["Swift", "topic:swift"],
    ["Kotlin", "topic:kotlin"],
    ["PHP", "topic:php"],
    ["Vue", "topic:vue"],
    ["Svelte", "topic:svelte"],
    ["iPhone apps", "topic:ios"],
    ["Android apps", "topic:android"],
    ["Flutter", "topic:flutter"],
    ["Databases", "topic:database"],
    ["Supabase", "topic:supabase"],
    ["Prisma", "topic:prisma"],
    ["APIs", "topic:api"],
    ["Testing", "topic:testing"],
    ["Command line", "topic:cli"],
    ["Desktop apps", "topic:electron"],
    ["Tauri", "topic:tauri"],
    ["Browser extensions", "topic:chrome-extension"],
    ["VS Code extensions", "topic:vscode-extension"],
  ]),
  theme("design", "Design", "Screens, looks and how things feel to use", [
    ["UI kits", "topic:ui-components"],
    ["Design systems", "topic:design-system"],
    ["Tailwind", "topic:tailwindcss"],
    ["shadcn", "topic:shadcn-ui"],
    ["Icons", "topic:icons"],
    ["Animation", "topic:animation"],
    ["Landing pages", "topic:landing-page"],
    ["Figma", "topic:figma"],
    ["Fonts", "topic:fonts"],
    ["Colours", "topic:color-palette"],
    ["CSS", "topic:css"],
    ["3D on the web", "topic:threejs"],
    ["Charts", "topic:charts"],
    ["Accessibility", "topic:accessibility"],
  ]),
  theme("ai", "AI", "Agents, prompts, connectors and models", [
    ["AI agents", "topic:ai-agents"],
    ["Agent skills", "topic:agent-skills"],
    ["MCP servers", "topic:mcp-server"],
    ["Prompts", "topic:prompt-engineering"],
    ["Claude Code", "topic:claude-code"],
    ["Local models", "topic:ollama"],
    ["LLM apps", "topic:llm"],
    ["RAG", "topic:rag"],
    ["Machine learning", "topic:machine-learning"],
    ["Computer vision", "topic:computer-vision"],
    ["Speech to text", "topic:speech-recognition"],
    ["Text to speech", "topic:text-to-speech"],
    ["Voice AI", "topic:voice-ai"],
    ["Image generation", "topic:stable-diffusion"],
    ["ComfyUI", "topic:comfyui"],
    ["Fine-tuning", "topic:fine-tuning"],
  ]),
  theme("data", "Data", "Numbers, tables, charts and collecting them", [
    ["Data analysis", "topic:data-analysis"],
    ["Data science", "topic:data-science"],
    ["Dashboards", "topic:dashboard"],
    ["Charts", "topic:data-visualization"],
    ["Web scraping", "topic:web-scraping"],
    ["SQL", "topic:sql"],
    ["Excel", "topic:excel"],
    ["Spreadsheets", "topic:spreadsheet"],
    ["Datasets", "topic:dataset"],
    ["Data pipelines", "topic:data-engineering"],
    ["Notebooks", "topic:jupyter-notebook"],
    ["Reading PDFs", "topic:ocr"],
    ["Pandas", "topic:pandas"],
  ]),
  theme("automation", "Automation", "Getting chores to run by themselves", [
    ["Automation", "topic:automation"],
    ["Workflows", "topic:workflow-automation"],
    ["n8n", "topic:n8n"],
    ["Browser automation", "topic:browser-automation"],
    ["Playwright", "topic:playwright"],
    ["Home automation", "topic:home-automation"],
    ["Home Assistant", "topic:home-assistant"],
    ["Bots", "topic:bot"],
    ["Discord bots", "topic:discord-bot"],
    ["Telegram bots", "topic:telegram-bot"],
    ["Low-code", "topic:low-code"],
    ["Power Apps", "topic:powerapps"],
    ["Power Automate", "topic:power-automate"],
    ["Scheduling", "topic:scheduler"],
    ["Software robots", "topic:rpa"],
    ["Scripts", "topic:scripts"],
  ]),
  theme("robots", "Robots", "Robots, and the boards, motors and sensors in them", [
    ["Robotics", "topic:robotics"],
    ["Arduino", "topic:arduino"],
    ["ESP32", "topic:esp32"],
    ["Raspberry Pi", "topic:raspberry-pi"],
    ["Humanoids", "topic:humanoid-robot"],
    ["Servos", "servo topic:arduino"],
    ["ROS 2", "topic:ros2"],
    ["Robot arms", "topic:robot-arm"],
    ["Four-legged robots", "topic:quadruped"],
    ["Motor control", "topic:motor-controller"],
    ["Kinematics", "topic:inverse-kinematics"],
    ["Motion sensors", "topic:imu"],
    ["Robot learning", "topic:robot-learning"],
    ["Embodied AI", "topic:embodied-ai"],
    ["LeRobot", "topic:lerobot"],
    ["MuJoCo", "topic:mujoco"],
    ["Gazebo", "topic:gazebo"],
    ["Mapping", "topic:slam"],
    ["Drones", "topic:drone"],
    ["STM32", "topic:stm32"],
    ["PlatformIO", "topic:platformio"],
    ["MicroPython", "topic:micropython"],
    ["3D printing", "topic:3d-printing"],
  ]),
  theme("gaming", "Gaming", "Making games, and the consoles they run on", [
    ["Game development", "topic:gamedev"],
    ["Game engines", "topic:game-engine"],
    ["Xbox", "topic:xbox"],
    ["PlayStation", "topic:playstation"],
    ["Unity", "topic:unity"],
    ["Godot", "topic:godot"],
    ["Unreal", "topic:unreal-engine"],
    ["Roblox", "topic:roblox"],
    ["Roblox Studio", "topic:roblox-studio"],
    ["Nintendo Switch", "topic:nintendo-switch"],
    ["Emulators", "topic:emulator"],
    ["Minecraft", "topic:minecraft"],
    ["Mods", "topic:modding"],
    ["Steam", "topic:steam"],
    ["Controllers", "topic:gamepad"],
    ["Multiplayer", "topic:multiplayer"],
    ["Shaders", "topic:shaders"],
    ["Pixel art", "topic:pixel-art"],
    ["Procedural worlds", "topic:procedural-generation"],
    ["Web games", "topic:phaser"],
    ["MonoGame", "topic:monogame"],
    ["Game jams", "topic:game-jam"],
    ["Retro", "topic:retro-gaming"],
  ]),
  theme("engineering", "Engineering", "Machines, electronics, plants and the sums behind them", [
    ["CAD", "topic:cad"],
    ["Electronics", "topic:electronics"],
    ["Circuit boards", "topic:pcb"],
    ["Embedded", "topic:embedded"],
    ["Firmware", "topic:firmware"],
    ["PLCs", "topic:plc"],
    ["SCADA", "topic:scada"],
    ["Industrial automation", "topic:industrial-automation"],
    ["Ladder logic", "topic:ladder-logic"],
    ["Operator screens", "topic:hmi"],
    ["Modbus", "topic:modbus"],
    ["OPC UA", "topic:opc-ua"],
    ["MQTT", "topic:mqtt"],
    ["Control systems", "topic:control-systems"],
    ["Simulation", "topic:simulation"],
    ["Fluid flow", "topic:cfd"],
    ["CNC", "topic:cnc"],
    ["G-code", "topic:gcode"],
    ["3D printing", "topic:3d-printing"],
    ["Internet of things", "topic:iot"],
    ["FPGAs", "topic:fpga"],
    ["Signal processing", "topic:signal-processing"],
    ["Scientific computing", "topic:scientific-computing"],
    ["Mechanical", "topic:mechanical-engineering"],
    ["Electrical", "topic:electrical-engineering"],
    ["Structural", "topic:structural-engineering"],
    ["Power systems", "topic:power-systems"],
    ["Solar", "topic:solar"],
    ["Energy", "topic:energy"],
  ]),
  theme("trading", "Trading", "Markets, bots, backtests and crypto", [
    ["Trading", "topic:trading"],
    ["Trading bots", "topic:trading-bot"],
    ["Algo trading", "topic:algorithmic-trading"],
    ["Backtesting", "topic:backtesting"],
    ["Crypto", "topic:cryptocurrency"],
    ["Solana", "topic:solana"],
    ["Stocks", "topic:stock-market"],
    ["Finance", "topic:finance"],
    ["Quant finance", "topic:quantitative-finance"],
    ["Strategies", "topic:trading-strategies"],
    ["Technical analysis", "topic:technical-analysis"],
    ["Market data", "topic:market-data"],
    ["Portfolios", "topic:portfolio-optimization"],
    ["Options", "topic:options-trading"],
    ["Forex", "topic:forex"],
    ["DeFi", "topic:defi"],
    ["Bitcoin", "topic:bitcoin"],
    ["Ethereum", "topic:ethereum"],
    ["Binance", "topic:binance"],
    ["TradingView", "topic:tradingview"],
    ["Pine Script", "topic:pinescript"],
    ["Prediction markets", "topic:polymarket"],
  ]),
  theme("business", "Business", "Shops, customers, and money in and out", [
    ["Online shops", "topic:ecommerce"],
    ["Shopify", "topic:shopify"],
    ["SaaS", "topic:saas"],
    ["Customers", "topic:crm"],
    ["Invoicing", "topic:invoice"],
    ["Accounting", "topic:accounting"],
    ["SEO", "topic:seo"],
    ["Marketing", "topic:marketing"],
    ["Analytics", "topic:analytics"],
    ["Payments", "topic:payments"],
    ["Stripe", "topic:stripe"],
    ["Email", "topic:email"],
    ["Customer support", "topic:helpdesk"],
    ["Running a company", "topic:erp"],
    ["Budgeting", "topic:personal-finance"],
    ["Startups", "topic:startup"],
    ["WordPress", "topic:wordpress"],
    ["Portfolio sites", "topic:portfolio"],
    ["Project management", "topic:project-management"],
    ["Email marketing", "topic:email-marketing"],
    ["Stock keeping", "topic:inventory-management"],
  ]),
  theme("writing", "Writing", "Docs, emails, posts and plans", [
    ["Writing", "topic:writing"],
    ["Documentation", "topic:documentation"],
    ["Markdown", "topic:markdown"],
    ["Notes", "topic:note-taking"],
    ["Obsidian", "topic:obsidian"],
    ["Blogs", "topic:blog"],
    ["Site generators", "topic:static-site-generator"],
    ["Resumes", "topic:resume"],
    ["LaTeX", "topic:latex"],
    ["Translation", "topic:translation"],
    ["READMEs", "topic:readme"],
    ["Ebooks", "topic:ebook"],
    ["Technical writing", "topic:technical-writing"],
    ["Wikis", "topic:wiki"],
    ["Knowledge bases", "topic:knowledge-base"],
    ["Newsletters", "topic:newsletter"],
    ["Publishing sites", "topic:cms"],
  ]),
  theme("learning", "Learning", "Getting good at something new", [
    ["Awesome lists", "topic:awesome-list"],
    ["Roadmaps", "topic:roadmap"],
    ["Courses", "topic:course"],
    ["Tutorials", "topic:tutorial"],
    ["Algorithms", "topic:algorithms"],
    ["Interviews", "topic:interview"],
    ["Computer science", "topic:computer-science"],
    ["Books", "topic:books"],
    ["Project ideas", "topic:projects"],
    ["Beginners", "topic:beginner"],
    ["Languages", "topic:language-learning"],
    ["Education", "topic:education"],
    ["Learn to code", "topic:learn-to-code"],
    ["Coding challenges", "topic:leetcode"],
    ["Maths", "topic:math"],
    ["Flashcards", "topic:anki"],
  ]),
  theme("science", "Science", "Papers, experiments, and the living and starry world", [
    ["Science", "topic:science"],
    ["Astronomy", "topic:astronomy"],
    ["Biology", "topic:biology"],
    ["Chemistry", "topic:chemistry"],
    ["Neuroscience", "topic:neuroscience"],
    ["Bioinformatics", "topic:bioinformatics"],
    ["Genomics", "topic:genomics"],
    ["Molecules", "topic:molecular-dynamics"],
    ["Quantum computing", "topic:quantum-computing"],
    ["Zotero", "topic:zotero"],
    ["Julia", "topic:julia"],
    ["Plots", "topic:scientific-visualization"],
  ]),
  theme("media", "Media", "Video, sound, pictures and 3D", [
    ["Video", "topic:video"],
    ["ffmpeg", "topic:ffmpeg"],
    ["Video editing", "topic:video-editing"],
    ["Video from AI", "topic:video-generation"],
    ["Sound", "topic:audio"],
    ["Music", "topic:music"],
    ["Pictures", "topic:image-processing"],
    ["YouTube", "topic:youtube"],
    ["TikTok", "topic:tiktok"],
    ["Subtitles", "topic:subtitles"],
    ["Streaming", "topic:streaming"],
    ["OBS", "topic:obs"],
    ["Blender", "topic:blender"],
    ["3D", "topic:3d"],
    ["3D scanning", "topic:photogrammetry"],
    ["Remotion", "topic:remotion"],
    ["Screen recording", "topic:screen-recorder"],
    ["Photography", "topic:photography"],
    ["Picture editing", "topic:image-editing"],
  ]),
  theme("maps", "Maps", "Maps, places, weather and getting around", [
    ["Maps", "topic:maps"],
    ["GIS", "topic:gis"],
    ["OpenStreetMap", "topic:openstreetmap"],
    ["Leaflet", "topic:leaflet"],
    ["MapLibre", "topic:maplibre"],
    ["Mapbox", "topic:mapbox"],
    ["Location data", "topic:geospatial"],
    ["GeoJSON", "topic:geojson"],
    ["GPS", "topic:gps"],
    ["Finding addresses", "topic:geocoding"],
    ["Satellite pictures", "topic:satellite-imagery"],
    ["Remote sensing", "topic:remote-sensing"],
    ["QGIS", "topic:qgis"],
    ["Globes", "topic:cesium"],
    ["Weather", "topic:weather"],
    ["Travel", "topic:travel"],
  ]),
  theme("home", "Home", "The house, the garden and what runs them", [
    ["Smart home", "topic:smart-home"],
    ["Home Assistant", "topic:home-assistant"],
    ["HomeKit", "topic:homekit"],
    ["ESPHome", "topic:esphome"],
    ["Zigbee", "topic:zigbee"],
    ["Energy use", "topic:energy-monitoring"],
    ["Gardening", "topic:gardening"],
    ["Growing in water", "topic:hydroponics"],
    ["Woodworking", "topic:woodworking"],
    ["What you own", "topic:inventory"],
    ["Floor plans", "topic:floorplan"],
    ["Family trees", "topic:genealogy"],
  ]),
  theme("cooking", "Cooking", "Recipes, meals and what is in the cupboard", [
    ["Cooking", "topic:cooking"],
    ["Recipes", "topic:recipes"],
    ["Recipe keepers", "topic:recipe-manager"],
    ["Meal plans", "topic:meal-planner"],
    ["Food", "topic:food"],
    ["Nutrition", "topic:nutrition"],
    ["Shopping lists", "topic:grocery-list"],
    ["Restaurants", "topic:restaurant"],
    ["Coffee", "topic:coffee"],
  ]),
  theme("health", "Health", "Moving, sleeping, habits and keeping track", [
    ["Fitness", "topic:fitness"],
    ["Workouts", "topic:workout"],
    ["Health", "topic:health"],
    ["Habits", "topic:habit-tracker"],
    ["Meditation", "topic:meditation"],
    ["Mental health", "topic:mental-health"],
    ["Calories", "topic:calorie-tracker"],
    ["Wearables", "topic:wearables"],
    ["Garmin", "topic:garmin"],
    ["Apple Health", "topic:apple-health"],
    ["Strava", "topic:strava"],
    ["Healthcare", "topic:healthcare"],
    ["Medical pictures", "topic:medical-imaging"],
  ]),
  theme("career", "Career", "Finding work, interviews and working for yourself", [
    ["Job search", "topic:job-search"],
    ["Resumes", "topic:resume"],
    ["Interviews", "topic:interview-preparation"],
    ["Cover letters", "topic:cover-letter"],
    ["Job boards", "topic:job-board"],
    ["Getting ahead", "topic:career"],
    ["Remote work", "topic:remote-work"],
    ["Freelancing", "topic:freelance"],
    ["Tracking time", "topic:time-tracker"],
  ]),
  theme("security", "Security", "Keeping things safe, and taking them apart to see how they work", [
    ["Hardening", "topic:hardening"],
    ["Code scanning", "topic:static-analysis"],
    ["Finding weak spots", "topic:vulnerability-scanners"],
    ["Reverse engineering", "topic:reverse-engineering"],
    ["Decompilers", "topic:decompiler"],
    ["Debuggers", "topic:debugger"],
    ["Binary files", "topic:binary-analysis"],
    ["Privacy", "topic:privacy"],
    ["Signing in", "topic:authentication"],
    ["Passwords", "topic:password-manager"],
    ["Encryption", "topic:encryption"],
    ["Networking", "topic:networking"],
    ["Disassemblers", "topic:disassembler"],
    ["Secrets", "topic:secrets-management"],
    ["Two-step sign-in", "topic:two-factor-authentication"],
  ]),
  theme("systems", "Systems", "Computers, servers and what runs on them", [
    ["Self-hosting", "topic:self-hosted"],
    ["Linux", "topic:linux"],
    ["Docker", "topic:docker"],
    ["DevOps", "topic:devops"],
    ["Kubernetes", "topic:kubernetes"],
    ["Home servers", "topic:homelab"],
    ["Terminal", "topic:terminal"],
    ["Shell", "topic:shell"],
    ["Dotfiles", "topic:dotfiles"],
    ["macOS", "topic:macos"],
    ["Monitoring", "topic:monitoring"],
    ["Backups", "topic:backup"],
    ["Git", "topic:git"],
    ["Tailscale", "topic:tailscale"],
    ["Caddy", "topic:caddy"],
    ["Nginx", "topic:nginx"],
    ["Ansible", "topic:ansible"],
    ["Rented servers", "topic:vps"],
  ]),
];

export const themeOf = (id: string | undefined): Theme | undefined => THEMES.find((t) => t.id === id);

/** A topic by its id, whatever theme it is in. */
export function topicOf(id: string): Topic | undefined {
  return themeOf(id.split("/")[0])?.topics.find((t) => t.id === id);
}

/** The blanks a text has in it, in the order they first come up. */
export function blanksIn(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/\{\{\s*([\w-]+)\s*\}\}/g)) if (!found.includes(m[1]!)) found.push(m[1]!);
  return found;
}

/**
 * A template with its blanks filled in. One that was left empty stays visible as
 * [its label], so that nothing is sent with a hole in it unnoticed.
 */
export function fill(p: Pick<Prompt, "text" | "blanks">, values: Record<string, string>): string {
  return p.text.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (_, key: string) => {
    const typed = values[key]?.trim();
    if (typed) return typed;
    const label = p.blanks?.find((b) => b.key === key)?.label ?? key;
    return `[${label.toLowerCase()}]`;
  });
}

/** The blanks of a template that are still empty. */
export const emptyBlanks = (p: Pick<Prompt, "blanks">, values: Record<string, string>): Blank[] => (p.blanks ?? []).filter((b) => !values[b.key]?.trim());

const plain = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** The prompts that have every typed word somewhere in them: in the name first, then anywhere. */
export function findPrompts(list: readonly Prompt[], typed: string): Prompt[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  const scored: { p: Prompt; score: number }[] = [];
  for (const p of list) {
    const name = plain(p.name);
    const all = plain(`${p.name} ${p.about} ${themeOf(p.theme)?.name ?? ""} ${p.text}`);
    if (!words.every((w) => all.includes(w))) continue;
    scored.push({ p, score: words.filter((w) => name.includes(w)).length });
  }
  // A sort that keeps the library's own order among equals.
  return scored.sort((a, b) => b.score - a.score).map((s) => s.p);
}
