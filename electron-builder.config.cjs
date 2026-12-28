// How the desktop app is packed for each system: npm run dist
// On a Mac it makes the Mac downloads, on Windows the Windows ones, and on
// Linux the Linux ones. The release workflow runs it on all three.
const path = require("node:path");

/** Signing happens only where the keys are: in the release workflow, when its secrets are set. */
const hasMacKey = Boolean(process.env.CSC_LINK || process.env.CSC_NAME);

module.exports = {
  appId: "app.bubbles.desktop",
  productName: "Bubbles",
  copyright: "Runs on your own accounts. Not affiliated with Anthropic, OpenAI, xAI or Google.",
  electronVersion: "45.8.2",
  // A folder of Electron's own downloads, to build without fetching them again.
  ...(process.env.ELECTRON_ZIPS ? { electronDist: process.env.ELECTRON_ZIPS } : {}),
  directories: { app: "desktop", output: "dist", buildResources: "build" },
  // Only the few files in desktop/ go in the app itself. Its server arrives through after-pack.cjs.
  files: ["**/*", "!node_modules", "!**/node_modules/**"],
  compression: "normal",
  asar: true,
  // Puts the app's server next to it, and signs a Mac build made on another system.
  afterPack: path.join(__dirname, "scripts", "after-pack.cjs"),
  // The same names for every version, so the newest is always at one address:
  // github.com/bIipn/Bubbles-0/releases/latest/download/<name>. The install lines rely on these names.
  artifactName: "Bubbles-${os}-${arch}.${ext}",
  publish: null,

  mac: {
    category: "public.app-category.developer-tools",
    icon: "build/icon-mac.png",
    target: [
      { target: "dmg", arch: ["arm64", "x64"] },
      { target: "zip", arch: ["arm64", "x64"] },
    ],
    darkModeSupport: true,
    // With a Developer ID it is signed and notarized. Without one it gets the plain signature every Mac app needs to start.
    identity: hasMacKey ? undefined : "-",
    hardenedRuntime: hasMacKey,
    notarize: hasMacKey && Boolean(process.env.APPLE_ID || process.env.APPLE_API_KEY),
    entitlements: "build/entitlements.mac.plist",
    entitlementsInherit: "build/entitlements.mac.plist",
    extendInfo: {
      NSAppleEventsUsageDescription: "Bubbles opens Terminal for you when you press Install or Sign in.",
      NSScreenCaptureUsageDescription: "When you turn on computer access in a chat, the AI model you picked sees your screen.",
      NSLocalNetworkUsageDescription: "Your own phone and computers can use Bubbles over your network, once you turn that on.",
    },
  },
  dmg: { artifactName: "Bubbles-mac-${arch}.${ext}" },

  win: {
    artifactName: "Bubbles-windows-${arch}.${ext}",
    icon: "build/icon.png",
    target: [
      { target: "nsis", arch: ["x64", "arm64"] },
      { target: "zip", arch: ["x64", "arm64"] },
    ],
    // Changing the program's icon needs Windows itself. Built anywhere else, after-pack.cjs does it.
    signAndEditExecutable: process.platform === "win32",
  },
  nsis: {
    // One installer for each kind of chip, so nobody downloads both.
    buildUniversalInstaller: false,
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    artifactName: "Bubbles-Setup-windows-${arch}.${ext}",
    shortcutName: "Bubbles",
    uninstallDisplayName: "Bubbles",
    // The chats, memory and sign-ins in the person's Bubbles folder are theirs. Uninstalling leaves them.
    deleteAppDataOnUninstall: false,
  },

  linux: {
    // One picture for each size a Linux desktop may ask for.
    icon: "build/icons",
    category: "Development",
    synopsis: "One chat for every AI model you use, on the plans you already have",
    // No contact address exists yet. Put a real one here, and in desktop/package.json, before giving these to anyone.
    maintainer: "Bubbles <nobody@bubbles.invalid>",
    vendor: "Bubbles",
    executableName: "bubbles",
    target: [
      { target: "AppImage", arch: ["x64", "arm64"] },
      { target: "deb", arch: ["x64", "arm64"] },
      { target: "rpm", arch: ["x64", "arm64"] },
      { target: "tar.gz", arch: ["x64", "arm64"] },
    ],
    desktop: { entry: { Name: "Bubbles", StartupWMClass: "Bubbles", Keywords: "AI;Claude;ChatGPT;Grok;Gemini;chat;" } },
  },
  deb: { depends: ["libgtk-3-0", "libnotify4", "libnss3", "libxss1", "libxtst6", "xdg-utils", "libatspi2.0-0", "libuuid1", "libsecret-1-0"] },
};
