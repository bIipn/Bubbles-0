// Where the app is kept, and the one line that puts it on a computer.

export const REPO = "https://github.com/bIipn/Bubbles-0";
const RAW = "https://raw.githubusercontent.com/bIipn/Bubbles-0/main";

/** The line to paste into Terminal on a Mac or Linux, or into PowerShell on Windows. It also updates an install that is there. */
export const installLine = (system: string): string => (system === "win32" ? `irm ${RAW}/install.ps1 | iex` : `curl -fsSL ${RAW}/install.sh | bash`);

/** For the "bubbles" command, which is started from Terminal and shown in a browser. */
export const commandLine = `npm install -g ${REPO}/releases/latest/download/bubbles-npm.tgz`;

/** Where the line goes, in words. */
export const installPlace = (system: string): string => (system === "win32" ? "PowerShell" : "Terminal");

/** The end of the check-up's report: what went wrong since the app started. Nothing at all when nothing did. */
export const wrongPart = (problems: string[]): string =>
  problems.length ? ["", "", "What went wrong since Bubbles started, newest first (times are UTC):", ...problems.map((p) => `    ${p}`)].join("\n") : "";

/** A new problem report on GitHub, with the check-up already in it. */
export const reportPage = (report: string): string => `${REPO}/issues/new?template=problem.yml&report=${encodeURIComponent(report.slice(0, 5000))}`;
