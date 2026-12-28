#!/usr/bin/env bash
# Bubbles: puts the desktop app on a Mac or a Linux computer, or brings the one
# that's there up to date.
#
#   curl -fsSL https://raw.githubusercontent.com/bIipn/Bubbles-0/main/install.sh | bash
#
# It finds the download for this computer on the newest release, checks it
# against the release's own list of fingerprints, puts the app in place and
# opens it. On Linux it installs a package, so it asks for your password there.
# Your chats, memory and sign-ins (the Bubbles folder in your home) aren't touched.
#
#   BUBBLES_VERSION=v0.4.0   a certain release, not the newest
#   BUBBLES_NO_OPEN=1        don't open the app when it's in place
#   BUBBLES_PLAIN=1          Linux: no package and no password, just a folder in your home
#   BUBBLES_FROM=<address>   where the downloads are, for the checks that try this script
set -euo pipefail

REPO="https://github.com/bIipn/Bubbles-0"

say() { printf '%s\n' "$*"; }
stop() { printf '\n%s\n' "$*" >&2; exit 1; }

# Everything is in one function that runs at the very end, so a script that
# arrived only half is never run half.
main() {
  local system chip from work file want got sums version
  system="$(uname -s)"
  chip="$(uname -m)"
  # A Terminal that runs in Rosetta says Intel on an Apple chip.
  if [ "$system" = "Darwin" ] && [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ]; then chip="arm64"; fi
  case "$chip" in
    arm64 | aarch64) chip="arm" ;;
    x86_64 | amd64) chip="intel" ;;
    *) stop "Bubbles isn't made for this kind of chip ($chip)." ;;
  esac

  if [ -n "${BUBBLES_FROM:-}" ]; then from="${BUBBLES_FROM%/}"
  elif [ -n "${BUBBLES_VERSION:-}" ]; then from="$REPO/releases/download/v${BUBBLES_VERSION#v}"
  else from="$REPO/releases/latest/download"; fi

  command -v curl >/dev/null || stop "This needs curl. Install it, then run this again."
  work="$(mktemp -d)"
  # shellcheck disable=SC2064
  trap "rm -rf '$work'" EXIT

  case "$system" in
    Darwin) file="Bubbles-mac-$([ "$chip" = arm ] && echo arm64 || echo x64).zip" ;;
    Linux)
      if [ -n "${BUBBLES_PLAIN:-}" ]; then file="Bubbles-linux-$([ "$chip" = arm ] && echo arm64 || echo x64).tar.gz"
      elif command -v dpkg >/dev/null && command -v apt-get >/dev/null; then file="Bubbles-linux-$([ "$chip" = arm ] && echo arm64 || echo amd64).deb"
      elif command -v rpm >/dev/null && { command -v dnf >/dev/null || command -v zypper >/dev/null || command -v yum >/dev/null; }; then file="Bubbles-linux-$([ "$chip" = arm ] && echo aarch64 || echo x86_64).rpm"
      else file="Bubbles-linux-$([ "$chip" = arm ] && echo arm64 || echo x64).tar.gz"; fi
      ;;
    *) stop "This is for a Mac or Linux. On Windows, paste this into PowerShell instead:
  irm https://raw.githubusercontent.com/bIipn/Bubbles-0/main/install.ps1 | iex" ;;
  esac

  say "Getting Bubbles ($file)"
  curl -fsSL --retry 3 "$from/SHA256SUMS.txt" -o "$work/sums" || stop "The list of downloads couldn't be fetched from
  $from
Check that this computer is online. If there's no release yet, there's nothing to install."
  curl -fL --retry 3 --progress-bar "$from/$file" -o "$work/$file" || stop "The download didn't arrive. Run this again."

  # The file has to be the one the release describes.
  want="$(awk -v f="$file" '$2 == f || $2 == "*" f { print $1 }' "$work/sums" | head -n 1)"
  if command -v sha256sum >/dev/null; then got="$(sha256sum "$work/$file" | awk '{ print $1 }')"; else got="$(shasum -a 256 "$work/$file" | awk '{ print $1 }')"; fi
  [ -n "$want" ] || stop "The release doesn't list $file, so it wasn't used."
  [ "$want" = "$got" ] || stop "The download isn't the file the release describes, so it wasn't used. Run this again."
  version="$(curl -fsSL "$from/latest.json" 2>/dev/null | sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' | head -n 1 || true)"

  if [ "$system" = "Darwin" ]; then install_mac "$work/$file" "$work"; else install_linux "$work/$file" "$work"; fi
  say ""
  say "Bubbles${version:+ $version} is in place."
}

install_mac() {
  local zip="$1" work="$2" to
  ditto -x -k "$zip" "$work/app"
  [ -d "$work/app/Bubbles.app" ] || stop "The download didn't have the app in it."
  to="/Applications"
  # Keep it where it already is. Without the right to write in Applications, it goes in your own.
  if [ -d "$HOME/Applications/Bubbles.app" ] && [ ! -d "/Applications/Bubbles.app" ]; then to="$HOME/Applications"; fi
  if [ ! -w "$to" ]; then to="$HOME/Applications"; mkdir -p "$to"; fi

  if pgrep -xq Bubbles; then
    say "Bubbles is open, so it's closed first."
    osascript -e 'tell application "Bubbles" to quit' >/dev/null 2>&1 || pkill -x Bubbles || true
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do pgrep -xq Bubbles || break; sleep 0.5; done
    pkill -x Bubbles 2>/dev/null || true
  fi
  local had=""
  [ -d "$to/Bubbles.app" ] && had=1
  rm -rf "$to/Bubbles.app"
  mv "$work/app/Bubbles.app" "$to/Bubbles.app"
  say "It's in $to."
  if [ -n "$had" ]; then
    say "This replaced the app itself, so macOS may ask again before a model can see or work the screen:"
    say "System Settings, Privacy & Security, then Screen & System Audio Recording and Accessibility."
    say "Updates from inside the app don't do that."
  fi
  [ -n "${BUBBLES_NO_OPEN:-}" ] || open "$to/Bubbles.app"
}

install_linux() {
  local file="$1" work="$2" as_root="" program="bubbles"
  [ "$(id -u)" = "0" ] || as_root="sudo"
  pkill -TERM -x bubbles 2>/dev/null && { say "Bubbles is open, so it's closed first."; sleep 2; } || true
  case "$file" in
    *.deb)
      say "Installing the package.${as_root:+ Linux asks for your password for that.}"
      $as_root apt-get install -y "$file"
      ;;
    *.rpm)
      say "Installing the package.${as_root:+ Linux asks for your password for that.}"
      if command -v dnf >/dev/null; then $as_root dnf install -y "$file"
      elif command -v zypper >/dev/null; then $as_root zypper --non-interactive install --allow-unsigned-rpm "$file"
      else $as_root yum install -y "$file"; fi
      ;;
    *)
      local to="$HOME/.local/share/bubbles"
      rm -rf "$to.new" && mkdir -p "$to.new" "$HOME/.local/bin" "$HOME/.local/share/applications"
      tar -xzf "$file" -C "$to.new" --strip-components=1
      [ -x "$to.new/bubbles" ] || stop "The download didn't have the app in it."
      rm -rf "$to" && mv "$to.new" "$to"
      ln -sf "$to/bubbles" "$HOME/.local/bin/bubbles"
      program="$to/bubbles"
      printf '[Desktop Entry]\nType=Application\nName=Bubbles\nComment=One chat for every AI model you use, on the plans you already have\nExec=%s %%U\nIcon=bubbles\nTerminal=false\nCategories=Development;\nStartupWMClass=Bubbles\n' "$to/bubbles" > "$HOME/.local/share/applications/bubbles.desktop"
      say "It's in $to, and it starts with: bubbles"
      say "If it doesn't open, your system keeps apps in a home folder from using their sandbox."
      say "Then run this again without BUBBLES_PLAIN, which installs the package."
      ;;
  esac
  if [ -z "${BUBBLES_NO_OPEN:-}" ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then
    (nohup "$program" >/dev/null 2>&1 &) || true
  fi
}

main "$@"
