import type { Blank, Prompt, ThemeId } from "./prompthub.ts";

// The Hub's library: prompts that are ready to send, and templates with blanks to
// fill in first. They are written for any model, in plain words, and each one says
// what a good answer has in it, because that is what makes a prompt work.
//
// A ready prompt leans on what the chat and the project already hold ("this code",
// "the last answer"). A template is for when the model needs to be told something
// only the person knows: {{blank}} marks where it goes.

const ready = (theme: ThemeId, id: string, name: string, about: string, text: string): Prompt => ({ id: `${theme}.${id}`, theme, name, about, text: text.trim() });
const template = (theme: ThemeId, id: string, name: string, about: string, blanks: Blank[], text: string): Prompt => ({
  id: `${theme}.${id}`,
  theme,
  name,
  about,
  text: text.trim(),
  blanks,
});

const CODING: Prompt[] = [
  ready(
    "coding",
    "find-bug",
    "Find the bug",
    "Finds the cause before changing anything.",
    `
Something here doesn't work the way it should. Find out why before you change anything.

Read the code involved, reproduce the problem if you can, and name the exact line and the cause. Then show me the smallest fix and how to check that it worked.

If you can't be sure of the cause, say so, and tell me what you would test next to find out.`,
  ),
  ready(
    "coding",
    "explain",
    "Explain this code",
    "A walk through what it does and how the pieces fit.",
    `
Walk me through this code the way you would for someone who joined the project today.

What is it for? How do the pieces fit together? What happens, step by step, when it runs? Which parts are most likely to surprise me?

Point to the files and lines as you go, and skip what any programmer would already know.`,
  ),
  ready(
    "coding",
    "review",
    "Review my changes",
    "A careful second pair of eyes, worst problems first.",
    `
Review what has changed in this project the way a careful senior engineer would before it ships.

Look for bugs, edge cases nobody handled, security holes, and anything that will be hard to change later. List what you find, worst first. For each one give the file and line, why it matters, and the fix.

Say plainly what is fine, too. Don't pad the list with matters of taste.`,
  ),
  ready(
    "coding",
    "tests",
    "Write the tests",
    "Tests that would really catch a mistake.",
    `
Write tests for this code with the test tools this project already uses.

Start with what it has to do. Then the edges: nothing, a lot, the wrong kind of thing, twice in a row, two at the same time. Run them and show me the result.

A test that has never failed proves nothing. For each one, break the code once to see the test catch it, then put the code back.`,
  ),
  ready(
    "coding",
    "tidy",
    "Tidy it, change nothing",
    "Easier to read and to change, with the same behaviour.",
    `
Make this code easier to read and to change, without changing what it does.

Shorter functions, honest names, nothing written twice, nothing left that is never used. What it does from the outside stays exactly as it is.

Run the tests before you start and again when you finish, and show me both.`,
  ),
  ready(
    "coding",
    "faster",
    "Make it faster",
    "Measures first, then fixes what costs the most.",
    `
This is slower than it should be. Don't guess at why: measure first and show me the numbers.

Fix the one thing that costs the most, then measure again. Stop when the next gain is one nobody would notice.

Don't trade away being correct or being readable for speed, unless you tell me what the trade is and I say yes.`,
  ),
  ready(
    "coding",
    "plan",
    "Plan it before building",
    "What changes, in what order, and what could go wrong.",
    `
Before writing any code, plan the thing we've been talking about.

What does it have to do? Which files change? What data does it need? What could go wrong? Put the work in an order where every step can be tried on its own.

Ask me whatever you can't know from the project. Don't build anything yet.`,
  ),
  ready(
    "coding",
    "readme",
    "Write the README",
    "From what the code really does, with commands that were tried.",
    `
Write the README for this project from what the code really does.

One sentence on what it is. How to install it and run it. The commands worth knowing. How the folders are laid out. What isn't finished.

Try every command before you write it down, and leave out anything you couldn't make work.`,
  ),
  ready(
    "coding",
    "commit",
    "Say what changed",
    "A commit message from the changes themselves.",
    `
Look at what has changed since the last commit and write the commit message for it.

One line under 70 characters that says what changed. Then a short paragraph on why, for someone reading it a year from now.

If the changes are really two separate things, tell me how to split them.`,
  ),
  template(
    "coding",
    "fix-error",
    "Fix an error",
    "Paste the error and the code it points at.",
    [
      { key: "language", label: "Language", hint: "TypeScript" },
      { key: "error", label: "The error", hint: "Paste the whole message", long: true },
      { key: "code", label: "The code", hint: "The part it points at", long: true },
      { key: "expected", label: "What should have happened", hint: "The page loads the list" },
    ],
    `
I'm working in {{language}} and I get this error:

{{error}}

It comes from this code:

{{code}}

What I expected: {{expected}}

Tell me in plain words what the error means, what causes it here, and the fix. If more than one cause is possible, say how I can tell which one it is.`,
  ),
  template(
    "coding",
    "feature",
    "Build a feature",
    "What to build, what it has to do, and what to leave alone.",
    [
      { key: "feature", label: "What to build", hint: "A page where people reset their password", long: true },
      { key: "stack", label: "Made with", hint: "Next.js and Supabase" },
      { key: "must", label: "It has to", hint: "work on a phone and send one email" },
      { key: "leave", label: "Leave alone", hint: "the sign-in page" },
    ],
    `
Build this in the project: {{feature}}

It is made with {{stack}}. It has to {{must}}. Leave {{leave}} as it is.

Plan it in a few lines first. Then build it in small steps and try each step before the next. Finish by telling me what you tried and what you didn't.`,
  ),
  template(
    "coding",
    "function",
    "Write one function",
    "What goes in, what comes out, and the cases to watch.",
    [
      { key: "language", label: "Language", hint: "Python" },
      { key: "does", label: "What it does", hint: "turns a list of orders into a total per customer" },
      { key: "takes", label: "It takes", hint: "a list of orders, each with a customer and an amount" },
      { key: "gives", label: "It gives back", hint: "the customers with their totals, biggest first" },
      { key: "edges", label: "Watch out for", hint: "no orders, refunds, the same customer spelled two ways" },
    ],
    `
Write a function in {{language}} that {{does}}.

It takes: {{takes}}
It gives back: {{gives}}
Watch out for: {{edges}}

Keep it small and readable, say what it does in a comment of one or two lines, and add a few tests with the cases above.`,
  ),
  template(
    "coding",
    "convert",
    "Move code to another language",
    "Rewritten the way that language is really written.",
    [
      { key: "from", label: "From", hint: "JavaScript" },
      { key: "to", label: "To", hint: "Python" },
      { key: "code", label: "The code", hint: "Paste it here", long: true },
      { key: "keep", label: "Keep the same", hint: "the names of the functions and what they return" },
    ],
    `
Rewrite this {{from}} code in {{to}}:

{{code}}

Write it the way someone who knows {{to}} well would, not word for word. Keep {{keep}} exactly the same. Tell me about anything that can't be carried over as it is, and what you did in its place.`,
  ),
  template(
    "coding",
    "route",
    "Add an API route",
    "What it is sent, what it answers, and who may call it.",
    [
      { key: "does", label: "What it does", hint: "saves a note for the signed-in person" },
      { key: "address", label: "Its address", hint: "POST /api/notes" },
      { key: "input", label: "It is sent", hint: "a title and some text" },
      { key: "output", label: "It answers with", hint: "the saved note and its id" },
      { key: "who", label: "Who may call it", hint: "only someone signed in, for their own notes" },
    ],
    `
Add an API route to this project that {{does}}.

Address: {{address}}
It is sent: {{input}}
It answers with: {{output}}
Who may call it: {{who}}

Check everything that comes in, answer mistakes with a clear message and the right status, and write tests for the good case and the bad ones.`,
  ),
];

const DESIGN: Prompt[] = [
  ready(
    "design",
    "review-screen",
    "Review this screen",
    "Through the eyes of someone opening it for the first time.",
    `
Look at this screen the way someone opening it for the first time would.

What is it for? What would they press first? Where would they stop and wonder? Then the craft: spacing, alignment, sizes of type, contrast, and anything that looks unfinished.

Worst first, each with the fix. Tell me what already works, so I don't break it.`,
  ),
  ready(
    "design",
    "phone",
    "Make it work on a phone",
    "Nothing to pinch, nothing sideways, buttons a thumb can hit.",
    `
Make this page work as well on a phone as it does on a computer.

Nothing wider than the screen, nothing to pinch or scroll sideways, buttons a thumb can hit, text that can be read without zooming, and the most used thing within reach.

Check it at 390 pixels wide and at 1440, and show me both.`,
  ),
  ready(
    "design",
    "everyone",
    "Check it works for everyone",
    "Keyboard, screen reader, contrast and large text.",
    `
Check this for people who use a keyboard, a screen reader, or large text.

Can every control be reached and used with the keyboard alone, in an order that makes sense? Does each one have a name that says what it does? Is there enough contrast? Does anything depend on colour alone, or on hovering?

List what fails, worst first, with the fix for each.`,
  ),
  ready(
    "design",
    "words",
    "Fix the words on the screen",
    "Buttons, labels, errors and empty states.",
    `
Go through every word on this screen: headings, buttons, labels, hints, errors and empty states.

Each button should say what happens when it is pressed. Each error should say what went wrong and what to do about it. Cut what nobody needs, and use the same word for the same thing everywhere.

Show me before and after, side by side.`,
  ),
  ready(
    "design",
    "own-look",
    "Give it a look of its own",
    "Three directions to choose from, before anything is built.",
    `
This looks like a hundred other apps. Propose three different directions for how it could look, each in a few lines: the colours as hex values, the typefaces, how things are laid out, and the one thing someone would remember.

Each direction should come from what this product is and who uses it. Don't build anything yet: I'll pick one.`,
  ),
  template(
    "design",
    "screen",
    "Design a screen",
    "Who uses it, what it has to do, and how it should feel.",
    [
      { key: "screen", label: "Which screen", hint: "the first screen after signing in" },
      { key: "product", label: "Of what", hint: "an app for booking a gym class" },
      { key: "who", label: "Who uses it", hint: "someone on their phone with one free hand" },
      { key: "must", label: "It has to show or do", hint: "the next classes with room, and book one in two taps" },
      { key: "feel", label: "How it should feel", hint: "calm and quick" },
    ],
    `
Design the {{screen}} of {{product}}.

Who uses it: {{who}}
It has to show or do: {{must}}
How it should feel: {{feel}}

Start with what the person came to do, and make that the biggest thing on the screen. Give me the layout, the words on it, and what changes on a phone. Then build it.`,
  ),
  template(
    "design",
    "colours-type",
    "Colours and type",
    "A small system to build everything else from.",
    [
      { key: "what", label: "For what", hint: "a bakery" },
      { key: "mood", label: "The mood", hint: "warm, early-morning, hand-made" },
      { key: "where", label: "Where it is used", hint: "a website and the sign over the door" },
      { key: "have", label: "What I already have", hint: "a logo in dark red" },
    ],
    `
Make a small system of colours and type for {{what}}.

The mood: {{mood}}
Where it is used: {{where}}
What I already have: {{have}}

Give me five or six named colours as hex values with what each one is for, in light and in dark, checked for contrast. One or two typefaces, with sizes and weights for headings, text and small print. Show all of it on one sample card.`,
  ),
  template(
    "design",
    "landing",
    "A landing page",
    "One page with one job.",
    [
      { key: "product", label: "For what", hint: "an app that plans staff rotas" },
      { key: "who", label: "Who it is for", hint: "restaurant managers" },
      { key: "action", label: "What a visitor should do", hint: "ask for a demo" },
      { key: "proof", label: "Why they should believe it", hint: "forty restaurants use it every week" },
    ],
    `
Write and build a landing page for {{product}}.

Who it is for: {{who}}
The one thing a visitor should do: {{action}}
Why they should believe it: {{proof}}

Open with what it does for them, in their words. One main button, repeated. No section that doesn't help someone decide. Make it work on a phone first.`,
  ),
];

const AI: Prompt[] = [
  ready(
    "ai",
    "better-prompt",
    "Turn my ask into a prompt",
    "What I just asked for, written so that any model could do it.",
    `
Turn what I just asked for into a prompt that another model could follow without me there.

Say what the goal is and why. Give it what it needs to know. Say what a good result looks like, what to leave alone, and what to give back. Plain sentences, no shouting, no pretending to be someone.

Then tell me what you had to guess, so I can fill it in.`,
  ),
  ready(
    "ai",
    "check-answer",
    "Check that answer",
    "The last answer, read by someone looking for what's wrong.",
    `
Check the last answer as if someone else wrote it and you were asked to find what is wrong with it.

What in it is wrong? What is stated as fact but not shown? What is missing? What would break in real use? Look things up or run them where you can, and don't take its word.

Finish with what you would change, in order of how much it matters.`,
  ),
  ready(
    "ai",
    "agent",
    "Design an agent for this",
    "Its job, its tools, and what it has to ask about first.",
    `
Design an AI agent for the job we've been talking about.

What is it for, in one sentence? Which tools does it need, and what does each one take and give back? What may it do by itself, and what does it have to ask about first? How does it know it is finished? What does it do when a tool fails?

Keep the tools few. Write its instructions in plain words, and three tasks to test it with.`,
  ),
  ready(
    "ai",
    "connector",
    "Plan a connector",
    "An MCP server, so that any AI app can use a service.",
    `
Plan a connector (an MCP server) for the service we've been talking about, so that any AI app can use it.

List the tools, seven at most: a name, one sentence on when to use it, what it takes, what it gives back, and what it says when something goes wrong. Say how it signs in, and what it must never do without the person saying so.

Then build it and try every tool once.`,
  ),
  template(
    "ai",
    "instructions",
    "Instructions for a model",
    "A standing brief: its job, its rules, and what its answers look like.",
    [
      { key: "job", label: "Its job", hint: "answer customers of a bike shop" },
      { key: "who", label: "Who it talks to", hint: "people who want a repair booked or a price" },
      { key: "rules", label: "Always or never", hint: "never promise a day it hasn't checked" },
      { key: "gives", label: "What its answers look like", hint: "two or three friendly sentences" },
    ],
    `
Write the standing instructions for a model whose job is: {{job}}

Who it talks to: {{who}}
What it must always or never do: {{rules}}
What its answers should look like: {{gives}}

Write to it as you would brief a capable new colleague: the situation, the goal, and the reason behind each rule. Plain sentences. Then give me three messages to test it with, one of them tricky.`,
  ),
  template(
    "ai",
    "skill",
    "A skill file",
    "A short instruction file that teaches a model one job.",
    [
      { key: "task", label: "What it teaches", hint: "write up a meeting" },
      { key: "when", label: "When to use it", hint: "whenever I paste a transcript" },
      { key: "steps", label: "How I do it myself", hint: "pull out what was decided, who does what, and by when", long: true },
      { key: "tools", label: "Tools it needs", hint: "the notes connector" },
    ],
    `
Write a skill: a short instruction file that teaches a model to {{task}}.

When to use it: {{when}}
The steps I follow when I do it myself: {{steps}}
The tools or commands it needs: {{tools}}

Start it with one sentence that says when to use it. Then the steps, each with why it matters. Then the mistakes to watch for. Keep it under one page.`,
  ),
  template(
    "ai",
    "grade",
    "Grade some answers",
    "Several answers to one task, scored point by point.",
    [
      { key: "task", label: "The task", hint: "explain a refund policy to a customer" },
      { key: "good", label: "A good answer has", hint: "the right policy, a clear next step, a kind voice" },
      { key: "answers", label: "The answers", hint: "Paste them, with a blank line between", long: true },
    ],
    `
Grade these answers to the same task.

The task: {{task}}
What a good answer has: {{good}}

The answers:

{{answers}}

Score each one against every point, with one line of evidence from the answer itself. Don't let length or confidence count for anything. Then rank them, and say what the best one still gets wrong.`,
  ),
];

const DATA: Prompt[] = [
  ready(
    "data",
    "what-says",
    "What does this data say?",
    "What it is, what stands out, and what it can't tell.",
    `
Look at this data before you conclude anything from it.

First what it is: the columns, what kind of thing is in each, how much is missing, and anything odd. Then the three things most worth knowing, each with the numbers that show it. Then what this data can't tell us.

Run the numbers with code. Don't estimate by eye.`,
  ),
  ready(
    "data",
    "clean",
    "Clean this table",
    "Finds what is wrong, then fixes a copy.",
    `
Clean this table so that it can be trusted.

Find what is wrong first: repeated rows, empty cells, dates and numbers kept as text, the same thing spelled three ways, values that can't be true. Show me a count of each before you change anything.

Then fix it in a copy, never in the original, and tell me every rule you applied.`,
  ),
  ready(
    "data",
    "chart",
    "Chart it",
    "The one chart that shows what matters.",
    `
Make the chart that shows what matters in this data.

Pick the kind of chart from what is being compared: over time, between groups, parts of a whole, or one thing against another. Put the point of it in the title. Label the axes with units. Leave out every line and colour that carries no information.

Then say in two sentences what the chart shows.`,
  ),
  ready(
    "data",
    "check-numbers",
    "Check my numbers",
    "Every total worked out again from the rows under it.",
    `
Check these numbers as if you had to sign off on them.

Work each total out again from the rows underneath it. Look for things counted twice, things left out, units that got mixed, and percentages taken of the wrong thing. Compare against anything else here that should agree.

Tell me what matches, what doesn't, and by how much.`,
  ),
  template(
    "data",
    "query",
    "Write a query",
    "A question, turned into SQL for your tables.",
    [
      { key: "db", label: "Database", options: ["PostgreSQL", "MySQL", "SQLite", "SQL Server", "another database"] },
      { key: "question", label: "The question", hint: "which customers ordered more than twice last month?" },
      { key: "tables", label: "Tables and columns", hint: "orders(id, customer_id, total, created_at)", long: true },
    ],
    `
Write a {{db}} query that answers this: {{question}}

The tables and their columns:

{{tables}}

Explain in a sentence what each part of the query does. Tell me what it does with empty values and with repeated rows, and which index would make it fast.`,
  ),
  template(
    "data",
    "formula",
    "A spreadsheet formula",
    "Ready to paste, with what each part does.",
    [
      { key: "app", label: "In", options: ["Excel", "Google Sheets"] },
      { key: "want", label: "What to work out", hint: "the average of column C for rows where column A is this month" },
      { key: "where", label: "Where the data is", hint: "dates in A2:A400, amounts in C2:C400" },
    ],
    `
Write a {{app}} formula that works out {{want}}.

Where the data is: {{where}}

Give me the formula ready to paste, say what each part does, and tell me what it shows when a cell is empty or has text in it. If a helper column would make it simpler, say so.`,
  ),
  template(
    "data",
    "collect",
    "Collect data from a page",
    "A polite script that keeps to the site's rules.",
    [
      { key: "collect", label: "What to collect", hint: "the name, price and stock of every product" },
      { key: "page", label: "From", hint: "the address of the page" },
      { key: "save", label: "Save it as", hint: "a CSV file" },
    ],
    `
Write a script that collects {{collect}} from {{page}} and saves it as {{save}}.

Check first what the site's own terms and its robots.txt allow, and tell me. Go slowly, one request at a time, and stop when the site says no. Handle pages that are missing or laid out differently without losing what was already collected.`,
  ),
  template(
    "data",
    "dashboard",
    "A dashboard",
    "One number or chart for each question it has to answer.",
    [
      { key: "who", label: "For whom", hint: "the shop's owner" },
      { key: "questions", label: "The questions it answers", hint: "how much did we sell today, and what is running low?", long: true },
      { key: "data", label: "Where the data comes from", hint: "the orders spreadsheet" },
    ],
    `
Build a dashboard for {{who}}.

The questions it has to answer at a glance: {{questions}}
Where the data comes from: {{data}}

One number or chart per question, the most important at the top left. Say what period each number covers and when it was last updated. Nothing on it that doesn't answer one of the questions.`,
  ),
];

const AUTOMATION: Prompt[] = [
  ready(
    "automation",
    "what-could",
    "What here could run by itself?",
    "The chores worth automating, ranked.",
    `
Look at how this work is done now and find what could run by itself.

List each chore: how often it happens, how long it takes, and what could go wrong if a script did it. Rank them by time saved against the risk.

Pick the best one, say exactly how you would automate it, and what a person should still look at.`,
  ),
  ready(
    "automation",
    "twice",
    "Make it safe to run twice",
    "No second email, no second charge, no doubled row.",
    `
Make this script safe to run twice, or to stop halfway and start again.

Find every step that would do harm the second time: sending again, charging again, adding the same row, deleting the wrong thing. Give each a way to tell that it was already done.

Then run it twice in a row and show me that the second run changes nothing.`,
  ),
  ready(
    "automation",
    "log-retry",
    "Add a log and a second try",
    "It says what it did, and tries again when the network was down.",
    `
Make this job tell me what it did, and try again when something outside it fails.

Write one clear line for each step, with the time, to a file that doesn't grow for ever. Try again a few times, waiting longer each time, only for things that can get better by themselves, such as a network that was down. For anything else, stop and say what went wrong and where.`,
  ),
  ready(
    "automation",
    "practice",
    "Add a practice run",
    "Shows everything it would do, and does none of it.",
    `
Give this script a practice mode that shows everything it would do and does none of it.

In practice mode it reads as usual, and prints each change it would make, in the order it would make them, with enough detail to check by hand. Make practice the default, so that doing it for real has to be asked for.`,
  ),
  template(
    "automation",
    "chore",
    "Automate a chore",
    "What starts it, which apps it touches, and what happens when it fails.",
    [
      { key: "chore", label: "The chore", hint: "copy new orders from email into the spreadsheet", long: true },
      { key: "starts", label: "What starts it", hint: "a new email with Order in the subject" },
      { key: "tools", label: "Apps involved", hint: "Gmail and Google Sheets" },
      { key: "fails", label: "If it fails", hint: "tell me, and don't try again by itself" },
    ],
    `
Automate this: {{chore}}

What starts it: {{starts}}
The apps or tools involved: {{tools}}
If it fails, I want it to: {{fails}}

Write down the steps as a person does them today, then build it so that each step can be tried on its own. Add a practice mode that changes nothing, and tell me what I still have to do by hand.`,
  ),
  template(
    "automation",
    "schedule",
    "A job on a schedule",
    "Runs when you say, never twice at once, and says when it fails.",
    [
      { key: "job", label: "What it does", hint: "backs up the database" },
      { key: "when", label: "When", hint: "every night at two" },
      { key: "where", label: "Where it runs", options: ["this computer", "a server of mine", "GitHub Actions", "somewhere else"] },
    ],
    `
Set up a job that {{job}}, and runs {{when}}.

Where it runs: {{where}}

Give me the exact schedule line and where it goes. Make sure two runs can't overlap, that it writes down what it did, and that I hear about it when it fails. Tell me how to run it once by hand to try it.`,
  ),
  template(
    "automation",
    "chat-bot",
    "A bot for a chat app",
    "Its commands, its key kept safe, and how to add it.",
    [
      { key: "app", label: "For", options: ["Discord", "Telegram", "Slack", "another chat app"] },
      { key: "does", label: "What it does", hint: "posts the day's schedule every morning" },
      { key: "commands", label: "Commands it answers", hint: "/today and /tomorrow" },
    ],
    `
Build a bot for {{app}} that {{does}}.

The commands it should answer: {{commands}}

Keep its key out of the code, in a file that isn't shared. Answer a wrong command with a short help text. Only do what the person who typed the command is allowed to do. Tell me the steps to add it to my server.`,
  ),
];

const ROBOTS: Prompt[] = [
  ready(
    "robots",
    "wiring",
    "Check my wiring before I power it",
    "Volts, amps, grounds and levels, one connection at a time.",
    `
Check the wiring of this build before I switch it on.

Go through it one connection at a time. What voltage does each part need, and what does it get? How much current does each part draw at its worst, and can the supply and the pins give that? Do all the grounds meet? Does anything at 5 volts talk to a pin that only takes 3.3? Is there protection where motors switch?

List whatever could burn out, worst first, and the fix.`,
  ),
  ready(
    "robots",
    "twitch",
    "Why does it twitch?",
    "Motors that jitter, buzz or reset the board.",
    `
The motors on this robot twitch, buzz or reset the board. Find out why before changing any code.

The usual causes, in order: a supply that sags when the motors pull, grounds that don't meet, signal wires running next to power wires, updates sent too often or too rarely, and two parts of the code fighting over one motor.

Tell me what to measure for each, then fix the one the measurements point to.`,
  ),
  ready(
    "robots",
    "plan-build",
    "Plan the build",
    "Parts, a power budget, and an order where each stage is tested.",
    `
Plan this robot build from parts to first movement.

A list of parts with what each is for. A power budget: what every part draws, added up, against what the supply gives, with room to spare. Then the order to build in, so that each stage is tested before the next: power alone, the board alone, one motor, all the motors, the sensors, then moving.

Say what I can test on the bench, without the robot.`,
  ),
  ready(
    "robots",
    "tune",
    "Tune the control loop",
    "Settles quickly without shaking, one number at a time.",
    `
Tune the control loop on this robot so that it settles quickly without shaking.

Start by logging what it does now: the target, what was measured, and what was sent to the motor, over a few seconds. Then change one number at a time and log again. Explain each change by what the log showed.

Stop when it is good enough for the job, and write the final numbers down with what each one does.`,
  ),
  ready(
    "robots",
    "sensor",
    "Read the sensor properly",
    "Offsets out, noise down, and a safe stop when it goes quiet.",
    `
Make the readings from this sensor ones the robot can trust.

Log the raw values while it sits still and while it moves, and show me how noisy they are. Find the offset when it is at rest and take it out. Smooth what is left only as much as the robot's speed allows, and say how much delay that adds.

Handle the sensor going quiet: the robot should notice, and stop safely.`,
  ),
  template(
    "robots",
    "board-code",
    "Code for a board",
    "For an Arduino, an ESP32, a Pi and the parts wired to it.",
    [
      { key: "board", label: "The board", hint: "ESP32" },
      { key: "parts", label: "What is connected", hint: "a PCA9685 servo driver and an MPU6050" },
      { key: "does", label: "What it should do", hint: "sweep each servo slowly, and stop if it tips over", long: true },
      { key: "language", label: "Written in", options: ["Arduino C++", "MicroPython", "ESP-IDF", "CircuitPython", "Python on a Raspberry Pi"] },
    ],
    `
Write {{language}} code for a {{board}} with these parts connected: {{parts}}

What it should do: {{does}}

Say which pin each wire goes to, and why those pins. Never wait in a way that holds everything else up. Start with every motor still. Print what it is doing over serial so I can watch. Tell me which libraries to install, and the versions you wrote it for.`,
  ),
  template(
    "robots",
    "movement",
    "A movement, moment by moment",
    "A wave, a step or a dance move as a table of joint angles.",
    [
      { key: "move", label: "The movement", hint: "a wave with the right arm" },
      { key: "robot", label: "The robot", hint: "a small humanoid with 16 servos" },
      { key: "joints", label: "Its joints and their range", hint: "shoulder 0 to 180, elbow 20 to 160", long: true },
      { key: "time", label: "How long it takes", hint: "three seconds" },
    ],
    `
Write this movement for {{robot}}: {{move}}

Its joints and how far each can turn: {{joints}}
How long it should take: {{time}}

Give it as a table of moments: the time, and the angle of each joint. Ease in and out of every move, never jump. Keep its weight over its feet the whole way. Say which moments are the risky ones, and how to try it slowly first.`,
  ),
  template(
    "robots",
    "parts",
    "Pick the parts",
    "Motors strong enough, a battery that lasts, inside the budget.",
    [
      { key: "does", label: "What the robot does", hint: "follows a line and stops at walls" },
      { key: "budget", label: "Budget", hint: "100 dollars" },
      { key: "size", label: "Size and weight", hint: "fits on a sheet of paper" },
      { key: "have", label: "What I already have", hint: "an Arduino and some jumper wires" },
    ],
    `
Pick the parts for a robot that {{does}}.

Budget: {{budget}}
Size and weight: {{size}}
What I already have: {{have}}

For each part say what it is for, why this one, roughly what it costs, and what it needs from the others: volts, amps, pins, a way to mount it. Check that the motors are strong enough with room to spare, and that the battery lasts. Name the one part worth spending more on.`,
  ),
  template(
    "robots",
    "ros-node",
    "A ROS node",
    "What it listens to, what it sends, and how to run it.",
    [
      { key: "version", label: "For", options: ["ROS 2 Jazzy", "ROS 2 Humble", "ROS 1 Noetic", "another ROS version"] },
      { key: "language", label: "Written in", options: ["Python", "C++"] },
      { key: "does", label: "What it does", hint: "turns joystick input into wheel speeds" },
      { key: "topics", label: "Listens to and sends", hint: "listens to /joy, sends /cmd_vel" },
    ],
    `
Write a node for {{version}} in {{language}} that {{does}}.

What it listens to and what it sends: {{topics}}

Name the message type for each. Make the rates and limits settings that can be changed without touching the code. Say what it does when a message stops arriving. Give me the commands to build it, run it, and watch what it sends.`,
  ),
];

const GAMING: Prompt[] = [
  ready(
    "gaming",
    "stutter",
    "Why does it stutter?",
    "Where a frame's time goes, measured.",
    `
This game stutters. Find out where the time goes before changing anything.

Measure a frame: how long the game's rules take, the drawing, and anything that waits. Look for the usual ones: making new things every frame, loading in the middle of play, physics doing more than it needs to, and one slow frame after a long quiet stretch.

Show me the numbers, fix the worst, and measure again.`,
  ),
  ready(
    "gaming",
    "review-game",
    "Review my game code",
    "The mistakes games make: frame rate, input, state.",
    `
Review this game's code for the mistakes games make.

Does anything move faster on a faster computer? Is anything made and thrown away every frame? Is input read in one place, or all over? Can two things change the same state at once? Does it survive being paused, losing focus, or a controller being unplugged?

Worst first, each with the file, the line and the fix.`,
  ),
  ready(
    "gaming",
    "balance",
    "Balance pass",
    "What is too strong, what nobody would pick, and how long it all takes.",
    `
Go through the numbers in this game: health, damage, costs, speeds, rewards, how often things drop.

Put them in one table. Find what is so strong that nobody would pick anything else, and what is so weak that nobody would pick it at all. Work out how long each stage takes with the numbers as they are.

Propose changes one at a time, each with what it is meant to do to how the game plays.`,
  ),
  ready(
    "gaming",
    "console",
    "Ready for a console?",
    "What Xbox and PlayStation releases usually trip on.",
    `
Go through this game as if it were about to be sent to Xbox and PlayStation.

Can everything be done with a controller alone? Does it pause and come back properly? Is saving safe if the power goes? Does the picture stay clear of the edges of a TV? Can the text be read from a sofa? Does it hold its frame rate? Does it cope with the player signing out, or a controller going flat?

List what is missing, worst first. Each console maker keeps its own current list of requirements in its developer portal, so tell me what to check there.`,
  ),
  ready(
    "gaming",
    "feel",
    "Make it feel good",
    "The first tenth of a second after the button is pressed.",
    `
Make the main action in this game feel good to do.

Look at what happens in the first tenth of a second after the button is pressed: how soon it answers, what moves, what sound plays, what the camera does. Add the small things that sell it: a short squash, a few frames of pause on a hit, a sound with weight.

Change one thing at a time, and keep each one easy to turn off, so that we can tell what helped.`,
  ),
  template(
    "gaming",
    "one-page",
    "A game on one page",
    "The idea, the loop, and the smallest version that shows if it's fun.",
    [
      { key: "idea", label: "The idea", hint: "a cat delivers parcels across the rooftops of a city", long: true },
      { key: "platform", label: "Where it is played", hint: "PlayStation and Xbox" },
      { key: "player", label: "Who it is for", hint: "people who like short, cosy games" },
      { key: "session", label: "One sitting lasts", hint: "half an hour" },
    ],
    `
Write a one-page design for this game: {{idea}}

Where it is played: {{platform}}
Who it is for: {{player}}
How long one sitting lasts: {{session}}

What the player does over and over, in one sentence. Why that stays interesting. What they are working towards. The first five minutes, moment by moment. What makes it different from the three games closest to it. And the smallest version that would show whether it is fun.`,
  ),
  template(
    "gaming",
    "mechanic",
    "Build a game mechanic",
    "One thing the player can do, with its numbers easy to tune.",
    [
      { key: "engine", label: "Made with", options: ["Unity", "Godot", "Unreal Engine", "Roblox Studio", "plain web code", "another engine"] },
      { key: "mechanic", label: "The mechanic", hint: "a dash that passes through enemies", long: true },
      { key: "feel", label: "How it should feel", hint: "snappy, with a short pause before you can dash again" },
    ],
    `
Build this for a game made with {{engine}}: {{mechanic}}

How it should feel: {{feel}}

Make it work the same at any frame rate. Put every number that changes the feel in one place, where I can tune it without reading the code. Tell me where the script goes, what to set in the editor, and how to try it in an empty scene.`,
  ),
  template(
    "gaming",
    "roblox",
    "A Roblox script",
    "In Luau, with the server checking everything.",
    [
      { key: "does", label: "What it does", hint: "gives coins for finishing an obstacle course, and sells trails in a shop" },
      { key: "where", label: "Where it runs", options: ["on the server", "on the player's side", "on both"] },
      { key: "saves", label: "Kept between visits", hint: "coins and trails owned" },
    ],
    `
Write a Roblox script in Luau that {{does}}.

Where it runs: {{where}}
What has to be kept between visits: {{saves}}

Never trust what a player's own game sends: check everything on the server. Say where each script goes in the Explorer, and what else has to exist. Handle a player leaving in the middle. Keep it readable, with a comment on anything that isn't obvious.`,
  ),
  template(
    "gaming",
    "level",
    "A level or a quest",
    "Teach it, test it, combine it, then the surprise.",
    [
      { key: "game", label: "The game", hint: "a 2D platformer with a grappling hook" },
      { key: "goal", label: "What the player has to do", hint: "cross a ruined bridge" },
      { key: "length", label: "How long it takes", hint: "ten minutes" },
      { key: "twist", label: "The surprise", hint: "the wind turns round halfway" },
    ],
    `
Design a level for {{game}}.

What the player has to do: {{goal}}
How long it should take: {{length}}
The surprise in it: {{twist}}

Lay it out as a path of moments: teach one thing safely, test it, combine it with something they already know, then the surprise. Say where a player is most likely to get lost or give up, and what you put there to help.`,
  ),
];

const ENGINEERING: Prompt[] = [
  ready(
    "engineering",
    "check-calc",
    "Check my calculation",
    "Units on every step, and a rough estimate to compare with.",
    `
Check this calculation line by line.

Carry the units through every step and show them. Name each assumption, and say whether it is safe here. Compare the result with a rough estimate done another way: if they differ by much, find out why.

Tell me which input the answer is most sensitive to, and how much margin there is.`,
  ),
  ready(
    "engineering",
    "fail",
    "How could this fail?",
    "Every way it could break, sorted by how bad and how likely.",
    `
List the ways this design could fail.

For each one: what breaks, what causes it, what happens next, how likely it is, how bad it would be, and how anyone would notice in time. Think about wear, heat, vibration, dirt, the power going off, and a person doing the wrong thing.

Sort them by how bad and how likely, and say what to change for the top five.`,
  ),
  ready(
    "engineering",
    "control-logic",
    "Review the control logic",
    "Power cuts, stuck sensors, and the stop button in the middle of every step.",
    `
Read this control logic once as the operator and once as the machine.

Draw up every state it can be in, what starts each one and what ends it. Then the questions. What happens when power comes back after a cut? When a sensor fails stuck on, or stuck off? When two buttons are pressed together? When the emergency stop is pressed in the middle of each step?

Anything that can move has to stop safely by itself. List where it doesn't.`,
  ),
  ready(
    "engineering",
    "datasheet",
    "Read the datasheet for me",
    "The limits, the pins, and the usual mistakes.",
    `
Pull out of this datasheet what I need to use the part safely.

The limits that must never be passed, and the values it is meant to run at. Which pin does what. What it needs around it to work. The conditions the headline numbers were measured under, and how they change with heat or load.

Finish with the three mistakes people most often make with a part like this.`,
  ),
  ready(
    "engineering",
    "report",
    "Write it up",
    "A short report someone else could repeat the work from.",
    `
Write up this work as a short engineering report.

What was asked, in one sentence. What was done, and how. The results, with numbers and units, in a table where that helps. What they mean. What is still uncertain, and what to do next.

Someone who wasn't there should be able to repeat it from this. Keep opinions apart from measurements.`,
  ),
  template(
    "engineering",
    "size",
    "Size a part",
    "A motor, a pump, a beam, a wire: the number to shop for.",
    [
      { key: "part", label: "What to size", hint: "a motor for a belt conveyor" },
      { key: "loads", label: "The loads on it", hint: "20 tonnes an hour over 10 metres, on the level" },
      { key: "conditions", label: "Where and how it runs", hint: "indoors, 8 hours a day" },
      { key: "margin", label: "Safety margin", hint: "at least 1.5" },
    ],
    `
Help me size {{part}}.

The loads on it: {{loads}}
Where and how it runs: {{conditions}}
The safety margin I want: {{margin}}

Show the working with units at every step, and name each assumption. Give me the number to shop for, and the next standard size up. Say what would make this answer wrong.`,
  ),
  template(
    "engineering",
    "sequence",
    "A control sequence",
    "States, what moves it from one to the next, and what a stop does.",
    [
      { key: "machine", label: "The machine", hint: "a bottling line" },
      { key: "steps", label: "What it does, in order", hint: "start the conveyor, then the filler, then the capper", long: true },
      { key: "sensors", label: "Sensors and switches", hint: "bottle in place, tank low, stop button" },
      { key: "safe", label: "Its safe state", hint: "everything stopped, filler first" },
    ],
    `
Write the control sequence for {{machine}}.

What it does, in order: {{steps}}
The sensors and switches it has: {{sensors}}
Its safe state: {{safe}}

Give it as a table of states: what is on in each, what moves it to the next, and how long is too long to wait there. Add what happens on a stop, on a fault, and when power returns. Nothing starts moving by itself after a stop.`,
  ),
  template(
    "engineering",
    "procedure",
    "A written procedure",
    "Numbered steps a new person could follow without asking.",
    [
      { key: "task", label: "The task", hint: "change the blade on the table saw" },
      { key: "equipment", label: "Equipment", hint: "the saw, the new blade, the wrench, gloves" },
      { key: "hazards", label: "What can hurt someone", hint: "the blade's edge, and the saw starting by mistake" },
      { key: "who", label: "Who does it", hint: "whoever opens the workshop" },
    ],
    `
Write the procedure for this task: {{task}}

Equipment: {{equipment}}
What can hurt someone: {{hazards}}
Who does it: {{who}}

Numbered steps, one action each, in the order they are done. Put each warning before the step it belongs to. Say what to check before starting, and how to know it was done right. A new person should be able to follow it without asking anyone. The site's own safety rules come first: mark anything I should confirm against them.`,
  ),
  template(
    "engineering",
    "estimate",
    "A quick estimate",
    "Low, likely and high, with the guess that matters most.",
    [
      { key: "what", label: "What to estimate", hint: "the electricity one pump uses in a year" },
      { key: "know", label: "What I know", hint: "30 kW motor, runs about 10 hours a day", long: true },
    ],
    `
Estimate {{what}}.

What I know: {{know}}

Work it out from things that can be looked up or reasoned about, and show every step with units. Give a low, a likely and a high figure, and say which guess moves the answer most. Tell me what to measure to narrow it down.`,
  ),
];

const TRADING: Prompt[] = [
  ready(
    "trading",
    "backtest",
    "Is this backtest lying?",
    "The ways a test on old prices flatters a strategy.",
    `
Go through this backtest looking for the ways backtests flatter.

Does it use anything it couldn't have known at the time? Are the companies or coins that died left out? Are fees, the spread and slipping prices counted? Is the result carried by a handful of trades, or by one kind of market? Were the settings picked after seeing the results?

Tell me what an honest version would probably show, and the test on unseen data that would settle it.`,
  ),
  ready(
    "trading",
    "explain-strategy",
    "Explain this strategy",
    "Its rules, when it earns, when it loses, and what it depends on.",
    `
Explain this trading strategy in plain words.

The rules: when it gets in, when it gets out, and how much it puts on. In what kind of market it makes money, and in what kind it loses. The worst stretch it would have had, and how long that lasted. What has to stay true about the world for it to keep working.

Say what you can't tell from what is here. This is for understanding it, not advice on what to buy.`,
  ),
  ready(
    "trading",
    "review-bot",
    "Review my bot before real money",
    "Doubled orders, part fills, dropped connections, and a stop switch.",
    `
Review this trading bot as if real money ran on it tomorrow.

What happens when an order is sent twice? When it is only partly filled? When the exchange is slow, says no, or the connection drops in the middle? When the clock is off? When the bot starts again with a position already open? Are the keys kept out of the code, and can they only trade, never withdraw?

It needs a limit on size, a limit on loss per day, and one switch that stops everything. List what is missing, worst first.`,
  ),
  ready(
    "trading",
    "risk",
    "Risk first",
    "What one trade, one day and ten losses in a row can cost.",
    `
Before anything about returns, write down the risk in this plan.

How much can one trade lose? How much can one day lose? How big is each position against the whole account? What stops it out, and what happens if the price jumps straight past that? What happens when everything falls together?

Put a number on each, and show what ten losses in a row would do.`,
  ),
  template(
    "trading",
    "rules-to-code",
    "Turn rules into code",
    "Your rules, written so they can be tested on old prices first.",
    [
      { key: "with", label: "Written in", options: ["Python", "Pine Script", "JavaScript", "another language"] },
      { key: "market", label: "Market", hint: "BTC against the dollar, one-hour bars" },
      { key: "enter", label: "Get in when", hint: "the price closes above its 50-bar average" },
      { key: "exit", label: "Get out when", hint: "it closes below, or falls 3% from where I got in" },
      { key: "size", label: "How much each time", hint: "2% of the account" },
    ],
    `
Write this trading strategy in {{with}}.

Market: {{market}}
Get in when: {{enter}}
Get out when: {{exit}}
How much each time: {{size}}

Only use what was known at each moment: nothing from a bar before it has closed. Count fees and the spread. Keep the rules apart from the code that sends orders, so that it can be tested on old prices first. It trades nothing for real until I say so.`,
  ),
  template(
    "trading",
    "backtest-plan",
    "Plan a backtest",
    "Decide what would make you drop the idea before running anything.",
    [
      { key: "strategy", label: "The strategy", hint: "buy after three red days, sell on the first green one", long: true },
      { key: "data", label: "The data", hint: "daily prices for the 100 biggest coins" },
      { key: "period", label: "The period", hint: "2019 to today" },
      { key: "costs", label: "Costs to count", hint: "0.1% a trade and the spread" },
    ],
    `
Plan an honest test of this strategy on old prices: {{strategy}}

The data: {{data}}
The period: {{period}}
Costs to count: {{costs}}

Split the period: one part to tune on, one part kept unseen until the end. Say what result would make you drop the idea, before running anything. List what to report: the return, the worst fall and how long it lasted, how many trades, and how it did against simply holding.`,
  ),
  template(
    "trading",
    "term",
    "Explain a term",
    "What it measures, a small example in numbers, and where it misleads.",
    [
      { key: "term", label: "The term", hint: "funding rate" },
      { key: "know", label: "What I know so far", hint: "I've bought and sold coins, never used leverage" },
    ],
    `
Explain {{term}} to someone who knows this much about trading: {{know}}

What it measures, how it is worked out with a small example in numbers, what people use it for, and where it misleads. Compare it with the nearest thing I might mix it up with. No advice on what to buy or sell.`,
  ),
  template(
    "trading",
    "prices",
    "Collect prices",
    "A script that keeps old prices tidy, without gaps or repeats.",
    [
      { key: "what", label: "Prices for", hint: "BTC, ETH and SOL" },
      { key: "source", label: "From", hint: "an exchange's public API" },
      { key: "bars", label: "As", options: ["1-minute bars", "5-minute bars", "1-hour bars", "1-day bars"] },
      { key: "keep", label: "Kept in", hint: "a SQLite file" },
    ],
    `
Write a script that collects prices for {{what}} from {{source}}, as {{bars}}, and keeps them in {{keep}}.

Stay inside the source's limits and its terms. Pick up where it left off when it is run again, without gaps or repeats. Store times in UTC. Check what comes back: no missing bars without a note, no prices of zero. Keep any key out of the code.`,
  ),
];

const BUSINESS: Prompt[] = [
  ready(
    "business",
    "holes",
    "Poke holes in the plan",
    "The three weakest points, and a cheap test for each.",
    `
Find what is wrong with this plan before the market does.

Who exactly pays, how much, and why would they pick this over what they do today? What has to be true for the numbers to work, and which of those is least sure? What does it cost to find one customer? What could a bigger company do to it in a month?

Give me the three weakest points, and the cheapest way to test each one this week.`,
  ),
  ready(
    "business",
    "customer",
    "Who is the customer?",
    "One real kind of person, and the questions to ask them.",
    `
Work out who the customer for this really is.

Describe one real kind of person or company: what they are trying to get done, what they use today, what annoys them about it, where they go to find something better, and what would make them pay.

Then tell me who it is not for, and the five questions to ask the first ten of them.`,
  ),
  ready(
    "business",
    "price",
    "Price it",
    "Three ways to charge, and how to tell if it's too low.",
    `
Help me set a price for this.

What does it cost me to deliver one? What do the nearest alternatives charge, and for what? What is it worth to the customer in time or money saved? Give me three ways to charge, with a number for each and who each would suit.

Say which you would start with, and how I would know that it is too low or too high.`,
  ),
  ready(
    "business",
    "numbers",
    "Do the numbers add up?",
    "A month and a year, with every guess marked as one.",
    `
Lay out the money in this business for one month and for one year.

What comes in, from how many customers, at what price. What goes out, fixed and per sale. What is left. How many sales it takes to cover the costs. How long the money lasts if sales come in at half of what is planned.

Use my figures where I gave them, mark every guess as a guess, and show the working in a table.`,
  ),
  template(
    "business",
    "product-page",
    "A product page",
    "What they get, what they want to know, nothing that can't be proved.",
    [
      { key: "product", label: "The product", hint: "a hand-made leather wallet" },
      { key: "buyer", label: "Who buys it", hint: "people buying a present" },
      { key: "good", label: "What it does for them", hint: "lasts for years, and looks better as it ages" },
      { key: "voice", label: "The voice", hint: "friendly and straight" },
    ],
    `
Write the product page for {{product}}.

Who buys it: {{buyer}}
What it does for them: {{good}}
The voice: {{voice}}

A headline that says what they get. The three things they most want to know, in their order. What is included, prices, and how to book or return, in plain words. Nothing claimed that I couldn't prove.`,
  ),
  template(
    "business",
    "first-email",
    "A first email to a business",
    "Short, true, from one person to one person.",
    [
      { key: "who", label: "To", hint: "the owner of a café near me" },
      { key: "offer", label: "What I offer", hint: "fresh bread delivered before opening" },
      { key: "why", label: "Why them", hint: "they stopped baking their own last month" },
      { key: "ask", label: "What I'm asking for", hint: "to drop off a sample box this week" },
    ],
    `
Write a short first email to {{who}}.

What I offer: {{offer}}
Why them in particular: {{why}}
What I am asking for: {{ask}}

Open with something true about their business that shows I looked. One sentence on what I do for people like them. One small, easy ask. Under 90 words, no attachments, and an easy way to say no thanks. Written from one person to one person.`,
  ),
  template(
    "business",
    "quote",
    "A quote for a job",
    "What is included, what is not, the dates and the price.",
    [
      { key: "client", label: "For", hint: "a dental practice" },
      { key: "job", label: "The job", hint: "repainting the waiting room and two treatment rooms", long: true },
      { key: "price", label: "The price", hint: "2,400 dollars, half up front" },
      { key: "when", label: "When", hint: "over two weekends, when they are closed" },
    ],
    `
Write a quote for {{client}}.

The job: {{job}}
The price: {{price}}
When: {{when}}

Say what is included and, just as clearly, what is not. Break the price into parts they can follow. Give the dates, what I need from them and by when, how changes are handled, and how payment works. One page, plain words.`,
  ),
  template(
    "business",
    "reply",
    "Answer a customer",
    "What they asked first, then what happens next and by when.",
    [
      { key: "message", label: "Their message", hint: "Paste it here", long: true },
      { key: "outcome", label: "What I want to come of it", hint: "they keep the booking and feel looked after" },
      { key: "voice", label: "The voice", options: ["friendly", "plain", "formal", "firm but kind"] },
    ],
    `
Write a reply to this customer:

{{message}}

What I want to come of it: {{outcome}}
The voice: {{voice}}

Answer what they asked first. If something went wrong, say so plainly, and say what happens next and by when. Promise nothing I haven't said I can do. Short enough to read on a phone.`,
  ),
];

const WRITING: Prompt[] = [
  ready(
    "writing",
    "shorter",
    "Make it half as long",
    "Nothing a reader needs is lost.",
    `
Cut this to half its length without losing anything a reader needs.

Take out what is said twice, the warm-up at the start, and the summary of what was just said. Keep the facts, the numbers and the voice.

Tell me what you cut that I might want back.`,
  ),
  ready(
    "writing",
    "plain",
    "Put it in plain words",
    "For someone outside the field, on the first read.",
    `
Rewrite this so that someone outside the field can follow it on the first read.

Short sentences. Everyday words. Say who does what. Explain a term the first time it is needed, or drop it. Keep every fact as it was.

Mark anything where you had to guess the meaning.`,
  ),
  ready(
    "writing",
    "proofread",
    "Proofread only",
    "Fixes mistakes and leaves your voice alone.",
    `
Proofread this, and change as little as possible.

Fix spelling, grammar and punctuation. Leave my words, my order and my voice alone, even where you would have put it differently.

Give me the corrected text, then a list of what you changed.`,
  ),
  ready(
    "writing",
    "sum-up",
    "Sum it up",
    "For someone who has two minutes.",
    `
Sum this up for someone who has two minutes.

The main point in one sentence. The three things that support it. What is still open. What they are being asked to do, if anything.

Only what is in the text: nothing added, nothing softened.`,
  ),
  ready(
    "writing",
    "weak",
    "Tell me what's weak",
    "Where a reader would stop, and what they would ask.",
    `
Read this as the person it is written for, and tell me where it loses them.

Where would they stop reading? What is claimed but not shown? What is missing that they would ask about? Which part is the strongest, and should it come sooner?

Be direct. Then show me the first paragraph the way you would write it.`,
  ),
  template(
    "writing",
    "email",
    "Write an email",
    "One message, one ask, and the date it's needed by.",
    [
      { key: "to", label: "To", hint: "my landlord" },
      { key: "about", label: "About", hint: "the heating, which stopped working on Monday" },
      { key: "outcome", label: "What I want to happen", hint: "someone sent to fix it this week" },
      { key: "voice", label: "The voice", options: ["friendly", "plain", "formal", "firm"] },
    ],
    `
Write an email to {{to}} about {{about}}.

What I want to happen: {{outcome}}
The voice: {{voice}}

Say why I'm writing in the first line. One message, one ask, and the date I need it by. Short enough to read without scrolling. Give me a subject line that says what it is.`,
  ),
  template(
    "writing",
    "post",
    "A post",
    "One idea, said the way you would say it out loud.",
    [
      { key: "where", label: "For", options: ["LinkedIn", "X", "Instagram", "TikTok", "Facebook", "a blog"] },
      { key: "about", label: "About", hint: "the pottery class I'm starting" },
      { key: "who", label: "Who should stop for it", hint: "people nearby who want something to do on a weekday evening" },
      { key: "want", label: "What I want them to do", hint: "book the first class" },
    ],
    `
Write a post for {{where}} about {{about}}.

Who should stop for it: {{who}}
What I want them to do: {{want}}

Open with the most interesting true thing. One idea only. Written the way I would say it out loud, with no buzzwords. Fit the length and the habits of the place it is going. Give me two different openings to choose from.`,
  ),
  template(
    "writing",
    "process",
    "Write down how it's done",
    "Steps someone else can follow, and what to do when it goes wrong.",
    [
      { key: "what", label: "What", hint: "closing the shop at night" },
      { key: "reader", label: "Who will follow it", hint: "a new member of staff" },
      { key: "tools", label: "What they use", hint: "the till, the alarm, the keys" },
    ],
    `
Write down how to do this: {{what}}

Who will follow it: {{reader}}
What they use: {{tools}}

Start with what they need before they begin. Then numbered steps, one action each, with what they should see after each one. Then what to do when it goes wrong. Leave out the history and the reasons, unless a step makes no sense without them.`,
  ),
  template(
    "writing",
    "voice",
    "Say it another way",
    "The same facts in a different voice.",
    [
      { key: "text", label: "The text", hint: "Paste it here", long: true },
      { key: "voice", label: "How it should sound", hint: "warmer, and less like a form letter" },
      { key: "keep", label: "Keep exactly", hint: "the dates and the price" },
    ],
    `
Rewrite this:

{{text}}

How it should sound: {{voice}}
Keep exactly as it is: {{keep}}

Change how it sounds, not what it says. The same facts, in the same order, at about the same length.`,
  ),
];

const LEARNING: Prompt[] = [
  ready(
    "learning",
    "quiz",
    "Quiz me",
    "One question at a time, harder as you get them right.",
    `
Quiz me on what we just went through.

One question at a time, and wait for my answer. When I'm wrong, tell me what I got wrong and why, then ask something close to it. Make the questions harder as I get them right, and mix in ones where I have to use the idea, not only recall it.

After ten, tell me what I know well and what to go over again.`,
  ),
  ready(
    "learning",
    "simply",
    "Explain it simply",
    "The last answer again, for someone new to it.",
    `
Explain your last answer again for someone new to this.

No word they wouldn't know without saying what it means. One example from everyday life. Build it up in the order it makes sense, not the order it was discovered.

Then ask me one question to see whether it landed.`,
  ),
  ready(
    "learning",
    "where-wrong",
    "Show me where I went wrong",
    "Without giving the answer away.",
    `
Look at my attempt, and don't give me the answer.

Find the first step where it goes wrong. Tell me which step it is, and ask me a question that helps me see the mistake myself. If I'm still stuck after two tries, show me that one step and let me carry on from there.`,
  ),
  ready(
    "learning",
    "map",
    "Draw me the map",
    "The big ideas and the order to learn them in, before the details.",
    `
Give me a map of this subject before the details.

The five or six big ideas, and how each leads to the next. What has to be understood first. What people usually find hard, and why. What can be skipped at the start.

Then the order you would teach it in, and what I should be able to do after each part.`,
  ),
  template(
    "learning",
    "topic",
    "Learn something new",
    "From where you are, one idea at a time.",
    [
      { key: "topic", label: "What", hint: "how the internet finds a website by its name" },
      { key: "know", label: "What I already know", hint: "I've put a website up from a template" },
      { key: "time", label: "The time I have", hint: "an hour tonight" },
      { key: "goal", label: "What I want to be able to do", hint: "work out why my own site won't load" },
    ],
    `
Teach me {{topic}}.

What I already know: {{know}}
The time I have: {{time}}
What I want to be able to do: {{goal}}

Start from where I am. One idea at a time, each with an example and something for me to try before we move on. Check that I have it before going further. Tell me honestly what I can and can't reach in the time I have.`,
  ),
  template(
    "learning",
    "study-plan",
    "A study plan",
    "Week by week, inside the hours you really have.",
    [
      { key: "for", label: "For", hint: "my chemistry final" },
      { key: "date", label: "The date", hint: "three weeks from today" },
      { key: "hours", label: "Hours a week", hint: "six" },
      { key: "weak", label: "What I find hardest", hint: "balancing equations" },
    ],
    `
Make me a study plan for {{for}}.

The date: {{date}}
Hours a week I can give: {{hours}}
What I find hardest: {{weak}}

Week by week: what to cover, what to practise, and how I'll know it went in. The hard things early, and again later. Time to go back over everything before the end. One day off a week. Keep it to what fits in the hours I gave.`,
  ),
  template(
    "learning",
    "practice",
    "Practice problems",
    "Easy to hard, with worked answers kept apart.",
    [
      { key: "many", label: "How many", hint: "ten" },
      { key: "subject", label: "On", hint: "big-O notation" },
      { key: "level", label: "Level", hint: "second-year computer science" },
      { key: "kind", label: "The kind I want", hint: "short ones I can do on paper" },
    ],
    `
Write {{many}} practice problems on {{subject}}, at this level: {{level}}

The kind I want: {{kind}}

Start easy and get harder. Each one should test one idea. Give me the problems first, on their own. Put the worked answers after, with the mistake people most often make on each.`,
  ),
  template(
    "learning",
    "mix-up",
    "Two things I mix up",
    "What they share, what sets them apart, and a way to remember.",
    [
      { key: "one", label: "This", hint: "a process" },
      { key: "two", label: "And this", hint: "a thread" },
    ],
    `
I keep mixing up {{one}} and {{two}}.

Say in one sentence each what they are. Then what they share, what makes them different, one example where only the first fits and one where only the second does. Give me a way to remember which is which.`,
  ),
];

const MEDIA: Prompt[] = [
  ready(
    "media",
    "hook",
    "Check the first five seconds",
    "Read as a stranger scrolling past.",
    `
Read the start of this script as a stranger scrolling past.

What do they see and hear in the first five seconds? Does it tell them why to keep watching? Would they know what this is about with the sound off?

Give me three other ways to open it, each in one line, and say which you would use.`,
  ),
  ready(
    "media",
    "tighten",
    "Tighten the script",
    "Every second earns its place.",
    `
Tighten this script so that every second earns its place.

Cut the greeting, the wind-up and anything said twice. Put the best moment sooner. Keep sentences short enough to say in one breath. Mark where the picture should change.

Give me the new script with a rough time beside each part.`,
  ),
  ready(
    "media",
    "shots",
    "Turn it into a shot list",
    "What is on screen for each line, and what can be filmed together.",
    `
Turn this script into a list of shots.

For each line: what is on screen, how close, whether the camera moves, about how long, and any words that appear. Note what can be filmed in one go at the same place.

Keep it something one person with a phone could shoot in an afternoon.`,
  ),
  ready(
    "media",
    "around",
    "Write the title and description",
    "What goes around the video, with no promise it doesn't keep.",
    `
Write what goes around this video: a title, a description and the caption.

The title says what the viewer gets, in words they would search for. The description gives the gist in two lines, then anything worth linking. No promise the video doesn't keep.

Give me five titles to choose from, the plain ones first.`,
  ),
  template(
    "media",
    "short-video",
    "A short video script",
    "One idea, shown, with what is on screen for each line.",
    [
      { key: "length", label: "Length", options: ["15-second", "30-second", "60-second", "90-second"] },
      { key: "where", label: "For", options: ["TikTok", "YouTube Shorts", "Instagram Reels", "another place"] },
      { key: "about", label: "About", hint: "fixing a wobbly table with one cut" },
      { key: "who", label: "Who it's for", hint: "people who like fixing things at home" },
    ],
    `
Write a {{length}} script for {{where}} about {{about}}.

Who it's for: {{who}}

A first line that makes them stay. One idea, shown, not explained. Words I can say naturally at a normal pace. What is on screen for each line. End on the point, with nothing after it.`,
  ),
  template(
    "media",
    "long-video",
    "Outline a longer video",
    "Each part with its one point and the example that shows it.",
    [
      { key: "length", label: "Length", hint: "ten-minute" },
      { key: "about", label: "About", hint: "how I restored a rusty bike" },
      { key: "who", label: "Who it's for", hint: "people who might try it" },
    ],
    `
Outline a {{length}} video about {{about}}, for {{who}}.

An opening that says what they'll get, and why now. Then the parts in order, each with its one point, the example that shows it, and how long it runs. Where the picture changes. Where people usually stop watching, and what brings them back. End with one thing to do next.`,
  ),
  template(
    "media",
    "ffmpeg",
    "A video or sound command",
    "One ffmpeg line to paste, and what each part does.",
    [
      { key: "have", label: "What I have", hint: "a 4K phone video, sideways" },
      { key: "want", label: "What I want", hint: "upright, 1080p, small enough to send" },
    ],
    `
Give me the ffmpeg command for this.

What I have: {{have}}
What I want: {{want}}

One command I can paste, then what each part of it does. Keep the quality unless I asked for a smaller file. Never write over the original. Tell me how to check the result.`,
  ),
  template(
    "media",
    "cover",
    "Title and cover ideas",
    "Five pairs where the words and the picture say different halves.",
    [
      { key: "about", label: "A video about", hint: "a week of cooking with five ingredients" },
      { key: "who", label: "For", hint: "students on a budget" },
    ],
    `
Give me ideas for the title and the cover picture of a video about {{about}}, for {{who}}.

Five pairs. In each, the title and the picture say different halves of one idea. Describe the picture simply: what is in it, where, and at most three words on it. Nothing the video doesn't deliver.`,
  ),
];

const SECURITY: Prompt[] = [
  ready(
    "security",
    "safe-online",
    "Is this safe to put online?",
    "Sign-in, who can reach what, what people type, and secrets.",
    `
Review this project for security before it goes online.

How do people sign in, and how long does that last? Who can read or change what, and is that checked on the server every time? Where does anything a person types reach a database, a command, a file name or a page? Are there keys or passwords in the code or the logs? Which of the packages it uses have known holes? What does an error tell a stranger?

Worst first, each with the file, the line and the fix.`,
  ),
  ready(
    "security",
    "threats",
    "Who would attack this?",
    "What is worth taking, the ways in, and the cheap fixes first.",
    `
Think about this system the way someone who wanted to misuse it would, so that we can stop them.

What is worth taking or breaking here? Who might want to, and what can each of them already reach? Walk through the ways in, from the easiest.

For each one, say how likely it is, how bad it would be, and what would stop it or at least get it noticed. Put the cheap fixes that matter most at the top.`,
  ),
  ready(
    "security",
    "lock-down",
    "Lock down my server",
    "Close what doesn't need to be open, without locking yourself out.",
    `
Go through this server of mine and close what doesn't need to be open.

Which doors are open to the internet, and which of them need to be? How do people sign in, and can passwords be turned off in favour of keys? Is it up to date? What runs with more rights than it needs? Are there backups, and has one ever been restored? Would anyone notice a break-in?

Give me the commands in a safe order, so that I don't lock myself out.`,
  ),
  ready(
    "security",
    "what-does",
    "What does this file do?",
    "Worked out without running it.",
    `
Work out what this file or program does, without running it. It is mine to examine.

What kind of file is it, and what was it made with? What does it read, write, start or talk to? What text and names are inside it? Is anything in it hidden, packed or scrambled?

Tell me what you are sure of, what you only suspect, and what the next safe step to learn more would be.`,
  ),
  template(
    "security",
    "access-rule",
    "Check an access rule",
    "Tried against the right person, the wrong one, and nobody at all.",
    [
      { key: "who", label: "Who should get in", hint: "a signed-in person, to their own rows" },
      { key: "what", label: "To what", hint: "the notes table" },
      { key: "rule", label: "The rule as written", hint: "Paste the policy or the code", long: true },
    ],
    `
Check this access rule for holes.

Who should get in: {{who}}
What they should reach: {{what}}
The rule as it is written:

{{rule}}

Try it against each kind of person: the right one, the wrong one, someone signed out, and someone who changes the request by hand. Say who gets in that shouldn't, who is kept out that shouldn't be, and write the rule correctly.`,
  ),
  template(
    "security",
    "incident",
    "Write up what happened",
    "A timeline, what is known and what isn't, and no blame.",
    [
      { key: "what", label: "What happened", hint: "a key was pushed to a public repository", long: true },
      { key: "when", label: "When", hint: "yesterday around four" },
      { key: "touched", label: "What was touched", hint: "the staging database" },
      { key: "done", label: "Done so far", hint: "the key was replaced within the hour" },
    ],
    `
Write up this security incident.

What happened: {{what}}
When: {{when}}
What was touched: {{touched}}
What has been done so far: {{done}}

A timeline with times. What is known, what is only suspected, and what is not known yet. Who has to be told, and by when. What stops it happening again. Plain words, and no blame.`,
  ),
  template(
    "security",
    "file-format",
    "Understand a file format",
    "Where each piece of data sits, and a small reader for it.",
    [
      { key: "kind", label: "What it is", hint: "a save file from a tool I use" },
      { key: "see", label: "What I see inside", hint: "Paste the first lines, or the bytes as hex", long: true },
      { key: "want", label: "What I want out of it", hint: "the list of readings and their times" },
    ],
    `
Help me understand the layout of a file. It is mine to examine.

What it is: {{kind}}
What I see inside it:

{{see}}

What I want to get out of it: {{want}}

Work out the parts: the start, the lengths, how numbers are stored, and where each piece of data sits. Say how sure you are of each, and what I could change in a copy to test a guess. Then write a small reader for it.`,
  ),
];

const SYSTEMS: Prompt[] = [
  ready(
    "systems",
    "down",
    "Why is it down?",
    "Looks first, changes nothing until the cause is known.",
    `
Something on this machine isn't working. Find out what before fixing anything.

Is it running at all? What do its logs say around the time it stopped? Is the disk full, the memory gone, the port taken, the certificate out of date, or did something get updated? What changed last?

Only look, don't change, until you can tell me the cause. Then the smallest fix, and how to stop it happening again.`,
  ),
  ready(
    "systems",
    "go-live",
    "Write the steps to put it live",
    "Commands in order, how to check, and how to go back.",
    `
Write down how this project goes live, as steps anyone here could follow.

What has to be in place first. The commands, in order, with what each should print. How to check that it worked. How to go back to the old version in one step when it didn't.

Try the steps where you can, and mark any you could not try.`,
  ),
  ready(
    "systems",
    "backups",
    "Plan the backups",
    "What can't be made again, where the copies go, and restoring one now.",
    `
Plan backups for what is on this machine.

What here could not be made again? How much of it can I afford to lose: an hour, a day, a week? Where do the copies go, so that one fire or one mistake can't take them all? How long are they kept?

Then the part people skip: how a copy gets restored, how long that takes, and trying it once now.`,
  ),
  ready(
    "systems",
    "command",
    "What does this command do?",
    "Piece by piece, before you run it.",
    `
Before I run it, tell me what this command does.

Go through it piece by piece. What will it read, change or delete? Does it need to be run as an administrator, and why? Can it be undone?

If there is a safer way to get the same result, or a way to see first what it would do, show me that.`,
  ),
  template(
    "systems",
    "server",
    "Set up a server",
    "Keys, only the doors it needs, and the app back after a restart.",
    [
      { key: "system", label: "Running", options: ["Ubuntu", "Debian", "Raspberry Pi OS", "Windows", "another system"] },
      { key: "runs", label: "What it runs", hint: "a Next.js app behind Caddy" },
      { key: "where", label: "Where it lives", hint: "a small VPS" },
    ],
    `
Set up a server on {{system}} that runs {{runs}}.

Where it lives: {{where}}

Give me the steps in order, each command with what it does. Keys in place of passwords, only the doors it needs open, updates that install themselves, and the app coming back by itself after a restart. Say how I check that each step worked before the next.`,
  ),
  template(
    "systems",
    "shell",
    "A command for the job",
    "One line to paste, and a version that only shows what it would touch.",
    [
      { key: "shell", label: "For", options: ["Bash", "Zsh", "PowerShell", "the Windows command prompt"] },
      { key: "do", label: "What it should do", hint: "find every file over 100 MB in my home folder" },
    ],
    `
Give me a command for {{shell}} that does this: {{do}}

One line I can paste, then what each part means. If it changes or deletes anything, show me first the version that only lists what it would touch. Say what happens with names that have spaces in them.`,
  ),
  template(
    "systems",
    "container",
    "Put it in a container",
    "Small, not run as the administrator, with its data kept outside.",
    [
      { key: "app", label: "What", hint: "a Fastify API with a Postgres database" },
      { key: "needs", label: "What it needs around it", hint: "the database, and a folder for uploads" },
      { key: "where", label: "Where it will run", hint: "my VPS" },
    ],
    `
Write what is needed to run this in a container: {{app}}

What it needs around it: {{needs}}
Where it will run: {{where}}

A small image that starts quickly and doesn't run as the administrator. Settings and secrets passed in from outside, never baked in. Data kept somewhere that outlives the container. One command to start everything, and one to see whether it is healthy.`,
  ),
];

const SCIENCE: Prompt[] = [
  ready(
    "science",
    "paper",
    "Read this paper with me",
    "What it claims, how it knows, and how far to trust it.",
    `
Read the paper in this chat or project, and tell me about it in plain words.

What question did they ask, and what did they do to answer it? What did they find, with the numbers that matter? Then judge it: how many people, animals or samples, what they compared with, and what else could explain the result.

End with how sure you would be of the main claim, and what would change your mind. Quote the place in the paper for anything important.`,
  ),
  ready(
    "science",
    "experiment",
    "Check my experiment",
    "Finds what could fool you before you spend the time.",
    `
Look at the experiment we have been planning, before I run it.

What exactly is it testing? What would I see if I'm right, and what if I'm wrong? Name everything besides the thing I'm changing that could cause the same result, and say how to rule each one out.

Then tell me how many measurements I need and why, and give me the whole plan again with the fixes in it.`,
  ),
  ready(
    "science",
    "numbers",
    "What do my results say?",
    "The right test, what it shows, and what it doesn't.",
    `
Look at the results in this chat or project and tell me what they show.

Start with a plain look at the data: how much there is, how spread out it is, and anything that looks like a mistake. Pick a test that fits this kind of data and say why. Give the size of the effect and how uncertain it is, not only whether it passes a line.

Say what these results can't tell me. If a step needs a calculation, do it with code and show it.`,
  ),
  ready(
    "science",
    "sky",
    "What's up in the sky tonight?",
    "What to look for, where, and with what.",
    `
Tell me what is worth looking at in the night sky tonight. Ask me first where I am if you don't know, and whether I have only my eyes, binoculars or a telescope.

Look up what depends on the date: the Moon, which planets are up, satellites passing over, meteor showers. For each thing say when to look, in which direction and how high, and what it will really look like, not what it looks like in photographs.

Put the easiest first.`,
  ),
  template(
    "science",
    "explain",
    "Explain a piece of science",
    "At your level, with the part most people get wrong.",
    [
      { key: "what", label: "What to explain", hint: "why the sky is blue but sunsets are red" },
      { key: "level", label: "For", options: ["a curious ten-year-old", "someone who had it at school", "a student of the subject", "an expert in another field"] },
    ],
    `
Explain {{what}} for {{level}}.

Start with something I can picture or have seen myself. Build it up one step at a time, and say where the simple picture stops being true. Finish with the part people most often get wrong, and one thing nobody knows yet, if there is one.`,
  ),
  template(
    "science",
    "sources",
    "Find out what is known",
    "What the studies say, and where they disagree.",
    [
      { key: "question", label: "The question", hint: "does coffee affect sleep if you drink it before noon" },
      { key: "use", label: "What it is for", hint: "deciding when to stop drinking it" },
    ],
    `
Find out what research says about this: {{question}}

I need it for: {{use}}

Look for reviews that weigh many studies first, then the best single ones. Give me the short answer, how sure it is, and where the studies disagree and why. Link every source, and leave out any you haven't opened. Say it plainly if nobody has studied this well.`,
  ),
  template(
    "science",
    "lab-report",
    "Write up an experiment",
    "Purpose, method, results and what they mean.",
    [
      { key: "did", label: "What I did", hint: "grew cress under red, blue and white light for ten days" },
      { key: "found", label: "What I found", hint: "heights in cm for each day, and which pots died", long: true },
      { key: "style", label: "How it should look", options: ["a school lab report", "a short scientific paper", "a poster", "a plain blog post"] },
    ],
    `
Write this up as {{style}}.

What I did: {{did}}

What I found:
{{found}}

Use only what I gave you, and mark anything that is missing in square brackets. Keep what I saw apart from what I think it means. Include a table or a chart where it helps, the weak spots, and what to try next.`,
  ),
];

const MAPS: Prompt[] = [
  ready(
    "maps",
    "show",
    "Put this on a map",
    "A map from the places in this chat or project.",
    `
Make a map of the places in this chat or project. Build it as one web page I can open by itself.

Use Leaflet or MapLibre with OpenStreetMap's tiles, and keep the credit line they ask for. Give each place a marker with its name and what matters about it, and start zoomed so that all of them fit. If places only have an address, find where they are and list the ones you weren't sure of.

It should work on a phone.`,
  ),
  ready(
    "maps",
    "clean",
    "Clean up these coordinates",
    "Finds the points that landed in the sea.",
    `
Go through the location data in this project and find what is wrong with it.

Look for latitude and longitude the wrong way round, points at zero, zero, points far from all the rest, doubles, and numbers in another coordinate system than the file says. Show me what you found, with a count of each kind, before you change anything.

Then write the cleaned version to a new file, leave the original alone, and say what you changed.`,
  ),
  ready(
    "maps",
    "route",
    "Sort out this route",
    "The stops in a sensible order, with times.",
    `
Put the stops in this chat in the order that wastes the least time.

Ask how I'm travelling and when I need to be anywhere, if I haven't said. Keep fixed times fixed. Give me the order, about how long each leg takes, and where the plan is tight. Look up opening hours for places that have them, and say which numbers you looked up and which you estimated.

Finish with the list as plain addresses that I can paste into a maps app.`,
  ),
  ready(
    "maps",
    "tracks",
    "What does this GPS track show?",
    "Distance, climbs, stops and the odd points.",
    `
Read the GPS files in this project, such as GPX, FIT or GeoJSON, and tell me what they show.

For each track: the distance, how long it took moving and in all, how much it climbed, the fastest and slowest parts, and where it stopped. Say how you smoothed the heights, because raw ones always add up to too much. Point out places where the signal jumped.

Write the numbers to a table, and draw the track on a simple map.`,
  ),
  template(
    "maps",
    "trip",
    "Plan a trip",
    "Days that fit together, with room to breathe.",
    [
      { key: "where", label: "Where", hint: "northern Portugal, by car" },
      { key: "when", label: "When and how long", hint: "six days in early May" },
      { key: "like", label: "What we like", hint: "old towns, short walks, good bread" },
      { key: "avoid", label: "What to avoid", hint: "crowds, and more than two hours of driving a day" },
    ],
    `
Plan a trip to {{where}}. It is for {{when}}.

We like: {{like}}
We want to avoid: {{avoid}}

Give me each day with two or three things at most, near each other, and what to do if it rains. Say about how long it takes to get between them. Look up what has to be booked and what is closed at that time of year, with a link for each. End with the three bookings to make first.`,
  ),
  template(
    "maps",
    "app",
    "Build an app with a map in it",
    "What it shows, on what, and what it will cost.",
    [
      { key: "app", label: "What the app does", hint: "shows drinking fountains near me" },
      { key: "data", label: "Where the places come from", hint: "OpenStreetMap" },
      { key: "runs", label: "Runs on", options: ["a web page", "iPhone and Android", "an iPhone", "an Android phone"] },
    ],
    `
Build an app that does this: {{app}}

The places come from: {{data}}
It runs on: {{runs}}

Pick a map library and a source of map tiles, say what they cost once people use it, and what credit they ask for. Ask for someone's location only when they press something, and make the app useful for those who say no. Show me the smallest version that works first.`,
  ),
  template(
    "maps",
    "question",
    "Answer a question with map data",
    "From the question to layers, steps and an answer.",
    [
      { key: "question", label: "The question", hint: "which streets are more than ten minutes' walk from a park" },
      { key: "area", label: "The area", hint: "Utrecht" },
      { key: "tool", label: "I'd like to use", options: ["Python", "QGIS", "PostGIS", "whatever suits it"] },
    ],
    `
Help me answer this about {{area}}: {{question}}

I'd like to use: {{tool}}

Say which data it takes and where to get it for free, with its licence. Then the steps in order, and which coordinate system to measure in so that distances come out right. Do as much of it as you can here. End with the answer, a map of it, and what could make it wrong.`,
  ),
];

const HOME: Prompt[] = [
  ready(
    "home",
    "broken",
    "Something at home is broken",
    "What it probably is, and when to call someone.",
    `
Something at home is broken. Ask me what I see, hear and smell, one or two questions at a time, until you can narrow it down.

Before anything else, tell me if I should switch something off or leave the house. Then give me the likely causes, the most likely first, and a check for each that I can do safely.

Say which repairs I can do, with what tools, and which are for a professional: gas, mains electricity, and anything holding up the building.`,
  ),
  ready(
    "home",
    "year",
    "A year of looking after the house",
    "What to do each month, before it breaks.",
    `
Make me a plan for looking after my home through the year. Ask first what kind of home it is, how old, what the climate is like, and what is in it that needs care.

Put the jobs in the month they belong to: filters, gutters, heating, smoke alarms, seals, the garden. For each, say how long it takes and what goes wrong if it is skipped. Keep any month under two hours.

Write it as a table that I can print, or as a calendar file if I ask for one.`,
  ),
  ready(
    "home",
    "declutter",
    "Help me clear this out",
    "A plan for one room, in short sessions.",
    `
Help me clear out a room. Ask me which room, what is in it, and how much time I have.

Split it into sessions of about half an hour, each one finished by the end of it so the room is never worse than before. Give me one simple rule for what to keep, and say what to do with things I can't decide on. For the rest, say where it can be sold, given away or recycled near me.

Start with the session that makes the biggest difference.`,
  ),
  ready(
    "home",
    "plants",
    "What's wrong with this plant?",
    "The likely cause, and the one thing to change first.",
    `
Something is wrong with one of my plants. I'll describe it or add a photo. Ask me about the light, how I water it, the pot, and what changed lately.

Tell me what is most likely going on and what you see that makes you think so. Give me one thing to change first, how long to wait before I judge it, and what I'll see if it is working.

If it is a pest that spreads, say so at once. If the plant is poisonous to pets or children, mention it.`,
  ),
  template(
    "home",
    "project",
    "Plan a job around the house",
    "What to buy, in which order, and where it goes wrong.",
    [
      { key: "job", label: "The job", hint: "put up shelves in the hallway" },
      { key: "have", label: "What I have", hint: "a drill, a level, plasterboard walls" },
      { key: "skill", label: "I've done this kind of thing", options: ["never", "a few times", "often"] },
    ],
    `
Plan this job for me: {{job}}

What I have: {{have}}
I've done this kind of thing: {{skill}}

Give me a list of what to buy with sizes and amounts, then the steps in order. Point out the step where it usually goes wrong and how to tell before it is too late. Say what to check for first, such as pipes and cables in the wall, and when it is wiser to hire someone.`,
  ),
  template(
    "home",
    "compare",
    "Choose what to buy",
    "Three that fit, and one honest pick.",
    [
      { key: "what", label: "What I need", hint: "a washing machine" },
      { key: "room", label: "What it has to fit", hint: "60 cm wide, up two flights of stairs, quiet at night" },
      { key: "budget", label: "The most I'd spend", hint: "600 euros" },
      { key: "country", label: "Where I live", hint: "the Netherlands" },
    ],
    `
Help me choose {{what}}. I live in {{country}} and would spend at most {{budget}}.

It has to fit this: {{room}}

Look up what is for sale now. Compare three that really fit: what each does better, what owners complain about after a year, what it costs to run, and whether it can be repaired. Link where each fact comes from. Then say which one you would buy, and what would make you choose another.`,
  ),
  template(
    "home",
    "move",
    "Plan a move",
    "What to do when, from now until the last box.",
    [
      { key: "from", label: "From", hint: "a two-room flat in Lyon" },
      { key: "to", label: "To", hint: "a small house outside Nantes" },
      { key: "date", label: "Moving day", hint: "1 March" },
      { key: "who", label: "Who is moving", hint: "two adults, a baby and a cat" },
    ],
    `
Plan our move from {{from}} to {{to}}. Moving day: {{date}}. Who is moving: {{who}}.

Work back from that day and give me what to do each week. Include notice periods, who needs the new address, meters to read, what to have fixed or cleaned, and what to keep out of the boxes for the first night. Look up what is different where we are going. Put it in a list that I can tick off.`,
  ),
];

const COOKING: Prompt[] = [
  ready(
    "cooking",
    "fridge",
    "Cook with what I have",
    "Three dinners from the cupboard and the fridge.",
    `
Help me cook with what I already have. Ask me what is in the fridge and the cupboard, how long I have, and who can't eat what.

Give me three different ideas: a quick one, a comforting one, and one I wouldn't have thought of. For each, say what I'm missing and what to use in its place.

When I pick one, write the recipe with amounts and times, and say what to use up first because it won't keep.`,
  ),
  ready(
    "cooking",
    "rescue",
    "Save this dish",
    "Too salty, too thin, split or burnt: what to do now.",
    `
Something is going wrong with what I'm cooking, right now. Ask me one short question if you need to. Then tell me what to do in the next minute.

Keep it short, because my hands are busy. Give me the fix that works with things most kitchens have, and a second one if that fails.

When it's over, tell me in two lines what caused it, so that it doesn't happen again. If it isn't safe to eat, say that first.`,
  ),
  ready(
    "cooking",
    "week",
    "Plan a week of meals",
    "Dinners that share ingredients, and one shopping list.",
    `
Plan dinners for a week. Ask me how many of us there are, what we don't eat, which evenings are busy, and roughly what we want to spend.

Let the meals share ingredients so that nothing is left to go off. Put the quick ones on the busy evenings, and cook extra once for a lunch or another night.

Give me the week in a table, then one shopping list sorted by where things are in a shop, with amounts added together.`,
  ),
  ready(
    "cooking",
    "scale",
    "Change the amounts",
    "For more or fewer people, without ruining it.",
    `
Change the recipe in this chat for a different number of people. Ask me how many, if I haven't said, and what pans I have.

Work out each amount in grams or millilitres, rounded to something I can measure. Don't just multiply everything: say what changes with salt, spices, yeast, oven time and the size of the pan.

Give me the whole recipe again with the new numbers in the steps, so I don't have to look back.`,
  ),
  template(
    "cooking",
    "recipe",
    "Write a recipe",
    "Amounts, times, and how to tell it is ready.",
    [
      { key: "dish", label: "What to cook", hint: "mushroom risotto" },
      { key: "people", label: "For how many", hint: "4" },
      { key: "diet", label: "What to leave out", hint: "no alcohol, no nuts" },
      { key: "time", label: "I have", options: ["20 minutes", "45 minutes", "a couple of hours", "the whole day"] },
    ],
    `
Write me a recipe for {{dish}}, for {{people}} people. I have {{time}}. Leave out: {{diet}}

Weigh what matters in grams. Put the ingredients in the order they're used. In each step say what it should look, smell or sound like when it's time to go on, not only the minutes. Name the one step that decides whether it turns out well. End with what can be made ahead, and how long the rest keeps.`,
  ),
  template(
    "cooking",
    "swap",
    "Swap an ingredient",
    "What to use in its place, how much, and what changes.",
    [
      { key: "out", label: "What to replace", hint: "eggs" },
      { key: "dish", label: "In", hint: "banana bread" },
      { key: "why", label: "Because", options: ["an allergy", "I've run out", "I'd rather not eat it", "it's too expensive"] },
    ],
    `
I need to replace {{out}} in {{dish}}. The reason: {{why}}

Say what that ingredient does in this dish, then give me the three best swaps, with the amount of each and what will be different about the taste and the texture. If it is for an allergy, warn me about other ingredients that may hold the same thing. Tell me which one you would use.`,
  ),
  template(
    "cooking",
    "party",
    "Cook for a crowd",
    "A menu, a timetable, and hot food at the right moment.",
    [
      { key: "occasion", label: "The occasion", hint: "a birthday lunch" },
      { key: "guests", label: "Who is coming", hint: "14 people, two vegetarian, one can't have gluten" },
      { key: "kitchen", label: "What I have", hint: "one oven, four rings, a small fridge" },
      { key: "serve", label: "On the table at", hint: "1 pm" },
    ],
    `
Help me cook for {{occasion}}. Who is coming: {{guests}}

What I have: {{kitchen}}
It has to be on the table at {{serve}}.

Give me a menu that one person can manage, with most of it made the day before. Then a timetable that works back from serving, showing what is in the oven and on each ring at each moment. Add the shopping list with amounts, and how to keep food safely hot or cold.`,
  ),
];

const HEALTH: Prompt[] = [
  ready(
    "health",
    "start",
    "Start exercising again",
    "Three small sessions a week that you'll keep up.",
    `
Help me start exercising again. Ask me what I used to do, what I like, any injury or condition, and how much time I really have.

Give me a plan for four weeks with three sessions a week, starting easier than I think I need. For each session say what to do, for how long, and an easier version for a bad day. Say how to tell when to do more.

If something I mention should be seen by a doctor before I start, tell me so first.`,
  ),
  ready(
    "health",
    "sleep",
    "Look at how I sleep",
    "One change at a time, the likeliest first.",
    `
Help me sleep better. Ask me about my usual day: when I go to bed and get up, light, coffee, alcohol, screens, exercise, and what happens when I lie awake.

Tell me which one thing is most likely to help me, and why, based on what is well studied. Have me try only that for a week, and say what to write down each morning.

Tell me which signs mean I should talk to a doctor, such as loud snoring with pauses, or months of bad sleep.`,
  ),
  ready(
    "health",
    "appointment",
    "Get ready for the doctor",
    "A page to bring along, and the questions to ask.",
    `
Help me get ready for a doctor's appointment. Ask me what is bothering me, since when, what makes it better or worse, what I take, and what worries me most about it.

Then write one page that I can bring: the main thing first, a short timeline, my medicines, and my questions with the most important at the top.

Don't diagnose me. If something I tell you shouldn't wait for the appointment, say that before anything else.`,
  ),
  ready(
    "health",
    "habit",
    "Build one habit",
    "Small enough to do on the worst day.",
    `
Help me make one thing a habit. Ask me which one, why it matters to me, and what got in the way before.

Make it so small that I would do it on my worst day. Tie it to something I already do every day, and say what to put in place so that it's easy to begin. Decide with me what counts as done, and what I do the day after I miss one.

Give me a simple page to keep track for thirty days, and no lecture.`,
  ),
  template(
    "health",
    "training",
    "Train for something",
    "Week by week, with rest, up to the day.",
    [
      { key: "goal", label: "What for", hint: "a 10 km run" },
      { key: "date", label: "When", hint: "the last Sunday of April" },
      { key: "now", label: "What I can do now", hint: "run 3 km without stopping" },
      { key: "days", label: "Days a week", options: ["2", "3", "4", "5"] },
      { key: "care", label: "Injuries or conditions", hint: "a knee that aches going downhill" },
    ],
    `
Make me a plan to train for {{goal}}, {{date}}. I can train {{days}} days a week.

What I can do now: {{now}}
What to be careful with: {{care}}

Go up slowly, with an easier week every third or fourth, and rest before the day itself. For each session give what to do and how hard it should feel. Say what kind of pain means stop, and what to do after a week off sick. If the date is too soon to get there safely, tell me.`,
  ),
  template(
    "health",
    "result",
    "Understand a letter or a result",
    "What the words mean, and what to ask about it.",
    [
      { key: "text", label: "What it says", hint: "paste the letter or the result, without your name on it", long: true },
      { key: "know", label: "What I want to know", hint: "whether this is something to worry about" },
    ],
    `
Explain this in plain words:

{{text}}

What I want to know: {{know}}

Go through it line by line. Say what each word or number means, what the usual range is and what a value outside it can mean, from harmless to serious. You can't examine me, so don't tell me what I have. Give me the questions to ask my doctor, and say if any of it shouldn't wait.`,
  ),
  template(
    "health",
    "track",
    "Keep track of something",
    "A small log, and what to look for in it.",
    [
      { key: "what", label: "What to track", hint: "headaches" },
      { key: "why", label: "What I'd like to find out", hint: "what sets them off" },
      { key: "where", label: "Keep it in", options: ["a spreadsheet", "a page to print", "a small web page", "a text file"] },
    ],
    `
Set up a simple way for me to keep track of {{what}}, in {{where}}.

What I'd like to find out: {{why}}

Keep it under a minute a day, with only the things that help answer that. Make it for me here, with one example day filled in. Say how many weeks it takes before it can show anything, what pattern to look for, and how I could fool myself. Keep the log in this project, and don't send it anywhere.`,
  ),
];

const CAREER: Prompt[] = [
  ready(
    "career",
    "resume",
    "Go over my resume",
    "As someone who reads two hundred of them would.",
    `
Read my resume in this chat or project the way someone does who has two hundred to get through.

First: what do you remember after ten seconds, and is that what I'd want? Then go through it line by line. Turn duties into results, and ask me for the numbers where they're missing. Cut what doesn't help.

Never add anything I haven't told you. Give me the new version, and a list of what you changed and why.`,
  ),
  ready(
    "career",
    "practise",
    "Practise an interview",
    "One question at a time, with honest notes.",
    `
Interview me for a job. Ask me first which job it is, for the posting if I have it, and how hard you should be on me.

Then be the interviewer. Ask one question at a time and wait for my answer. Follow up when I'm vague, as a real one would. After each answer tell me in two lines what worked and what to change.

After six questions, stop. Tell me the two things to work on, and give me a better version of my weakest answer in my own words.`,
  ),
  ready(
    "career",
    "next",
    "What could I do next?",
    "Paths that fit what you know and what you want.",
    `
Help me think about what to do next in my work. Ask me, a few questions at a time, what I'm good at, what I like and can't stand, what I need to earn, and what I can't change.

Then give me four paths: one close to what I do now, one a step up, one sideways, and one bold. For each, say what I already have, what is missing, how to get it, and what is hard about it.

End with something small to try for each one within two weeks, before I decide anything.`,
  ),
  ready(
    "career",
    "week",
    "Write up what I did",
    "Your week as results, for a boss or a review.",
    `
Turn what I have been working on into a short report on what I got done. Use this chat and the files in this project, and ask me about whatever isn't in there.

Lead with results and who they helped, not with how busy I was. Then what is stuck and what I need from someone. Then what is next.

Keep it under two hundred words. Add a line for each result that I could keep for my next review, with numbers where I have them.`,
  ),
  template(
    "career",
    "letter",
    "Write a cover letter",
    "About them and you, on half a page.",
    [
      { key: "job", label: "The job", hint: "paste the posting", long: true },
      { key: "me", label: "Why me", hint: "five years in a bakery, and I ran the night shift", long: true },
      { key: "tone", label: "It should sound", options: ["warm and direct", "formal", "lively", "very short"] },
    ],
    `
Write a cover letter for this job. It should sound {{tone}}.

The job:
{{job}}

Why me:
{{me}}

Half a page. Open with something that is true only of this job and me. Pick the two things they need most and show, with something I did, that I have them. Say honestly how I'd close a gap that matters. No empty phrases, and nothing that I haven't told you.`,
  ),
  template(
    "career",
    "salary",
    "Ask for more money",
    "What to ask, what to say, and what if they say no.",
    [
      { key: "job", label: "My job", hint: "shift leader in a warehouse, three years" },
      { key: "where", label: "Where", hint: "Leeds" },
      { key: "now", label: "What I earn or was offered", hint: "31,000 a year" },
      { key: "case", label: "Why I'm worth more", hint: "I trained six people and cut returns by a fifth" },
    ],
    `
Help me ask for more. My job: {{job}}, in {{where}}. What I earn or was offered: {{now}}

Why I'm worth more: {{case}}

Look up what this work pays there, and link where the numbers come from. Suggest what to ask for and the least I should be happy with. Write what I say to open the conversation, in words a person would use. Then the three answers I'm likely to get, and what I say to each. Include what to ask for if there is no money.`,
  ),
  template(
    "career",
    "freelance",
    "Quote for a job",
    "What is in it, what isn't, and a price that holds.",
    [
      { key: "work", label: "The work", hint: "a website for a dentist, five pages" },
      { key: "client", label: "Who for", hint: "a practice with two dentists" },
      { key: "rate", label: "What I need to earn", hint: "400 a day" },
      { key: "due", label: "They want it by", hint: "the end of next month" },
    ],
    `
Write a quote for this work: {{work}}

Who for: {{client}}
What I need to earn: {{rate}}
They want it by: {{due}}

List what is included and what isn't. Estimate the days for each part, with room for what always goes wrong, and say if the date isn't realistic. Set out when they pay and what an extra round of changes costs. Keep it to one page. Then tell me, separately, what to ask them before I send it.`,
  ),
];

/** Every prompt and template, in the order the themes are shown. */
export const PROMPTS: Prompt[] = [
  ...CODING,
  ...DESIGN,
  ...AI,
  ...DATA,
  ...AUTOMATION,
  ...ROBOTS,
  ...GAMING,
  ...ENGINEERING,
  ...TRADING,
  ...BUSINESS,
  ...WRITING,
  ...LEARNING,
  ...SCIENCE,
  ...MEDIA,
  ...MAPS,
  ...HOME,
  ...COOKING,
  ...HEALTH,
  ...CAREER,
  ...SECURITY,
  ...SYSTEMS,
];
