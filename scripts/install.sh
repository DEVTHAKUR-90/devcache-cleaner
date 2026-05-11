#!/usr/bin/env bash
# DevCache Cleaner — Unix Installer
#
# Pulls directly from a GitHub clone — no npm publish needed.
#
# Install:
#   curl -fsSL https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.sh | bash
#
# Uninstall:
#   DEVCACHE_UNINSTALL=1 curl -fsSL https://raw.githubusercontent.com/DEVTHAKUR-90/devcache-cleaner/main/scripts/install.sh | bash

# We deliberately do NOT use `set -e` — the previous version did, and that
# broke every if/else fallback (e.g. "try npm install -g, on failure retry
# with sudo"). With set -e, the first npm fail terminates the script before
# the else branch can run. We use explicit `|| { handler; }` checks instead.
set -u
set -o pipefail

REPO="${DEVCACHE_REPO:-https://github.com/DEVTHAKUR-90/devcache-cleaner.git}"
BRANCH="${DEVCACHE_BRANCH:-main}"
INSTALL_DIR="${DEVCACHE_DIR:-$HOME/.devcache-cleaner}"

# Treat DEVCACHE_UNINSTALL as a flag — only "1", "true", "yes", "y" trigger.
# Without this guard, DEVCACHE_UNINSTALL=0 (or =false) would still uninstall
# because the variable is non-empty.
SHOULD_UNINSTALL=0
if [ -n "${DEVCACHE_UNINSTALL:-}" ]; then
    case "$(printf '%s' "$DEVCACHE_UNINSTALL" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')" in
        1|true|yes|y) SHOULD_UNINSTALL=1 ;;
    esac
fi

# Scratch file for capturing stderr — kept in /tmp so it doesn't pollute
# the install dir.
TMP_STDERR="${TMPDIR:-/tmp}/devcache-install-$$.log"
cleanup_tmp() { rm -f "$TMP_STDERR" 2>/dev/null || true; }
trap cleanup_tmp EXIT

# ── Pretty output (only when stdout is a TTY) ────────────────────────────
if [ -t 1 ]; then
    GREEN='\033[0;32m'; RED='\033[0;31m'; YELLOW='\033[1;33m'
    GRAY='\033[0;90m';  CYAN='\033[0;36m'; NC='\033[0m'
else
    GREEN=''; RED=''; YELLOW=''; GRAY=''; CYAN=''; NC=''
fi
# Honour NO_COLOR per https://no-color.org/
if [ -n "${NO_COLOR:-}" ]; then
    GREEN=''; RED=''; YELLOW=''; GRAY=''; CYAN=''; NC=''
fi

banner() {
    printf "\n"
    printf "${CYAN}+------------------------------------------+${NC}\n"
    printf "${CYAN}|   DevCache Cleaner - Installer           |${NC}\n"
    printf "${CYAN}|   github.com/DEVTHAKUR-90                |${NC}\n"
    printf "${CYAN}+------------------------------------------+${NC}\n"
    printf "\n"
}

ok()    { printf "${GREEN}[ok]${NC} %s\n" "$*"; }
warn()  { printf "${YELLOW}[!]${NC} %s\n" "$*"; }
err()   { printf "${RED}[x]${NC} %s\n" "$*" >&2; }
step()  { printf "${GRAY}  %s${NC}\n" "$*"; }

# Detect privilege-escalation tool (sudo > doas).
have_sudo() { command -v sudo >/dev/null 2>&1; }
have_doas() { command -v doas >/dev/null 2>&1; }
priv_cmd() {
    if have_sudo; then printf 'sudo'
    elif have_doas; then printf 'doas'
    fi
}

# Run a step; on failure, print a helpful message and exit cleanly.
run_step() {
    local label="$1"; shift
    step "$label..."
    if ! "$@"; then
        err "$label failed."
        warn "Re-run with DEVCACHE_DEBUG=1 for full output, or check $INSTALL_DIR for partial state."
        exit 1
    fi
}

# ── Uninstall mode ───────────────────────────────────────────────────────
if [ "$SHOULD_UNINSTALL" -eq 1 ]; then
    banner
    warn "Uninstalling devcache-cleaner..."

    removal_ok=1

    if command -v npm >/dev/null 2>&1; then
        npm uninstall -g devcache-cleaner >/dev/null 2>&1 || true
        # If --prefix was system-owned, also try sudo (only if available).
        # Don't redirect stderr — sudo may need to prompt for password.
        local_prefix=""
        local_prefix="$(npm prefix -g 2>/dev/null || true)"
        if [ -n "$local_prefix" ] && \
           [ -d "$local_prefix/lib/node_modules/devcache-cleaner" ]; then
            sudo_cmd="$(priv_cmd)"
            if [ -n "$sudo_cmd" ]; then
                step "Retrying npm uninstall with $sudo_cmd (may prompt for password)..."
                $sudo_cmd npm uninstall -g devcache-cleaner >/dev/null || removal_ok=0
            fi
        fi
    fi

    if [ -d "$INSTALL_DIR" ]; then
        if rm -rf "$INSTALL_DIR" 2>/dev/null; then
            ok "Removed $INSTALL_DIR"
        else
            warn "Could not fully remove $INSTALL_DIR (permissions?)"
            removal_ok=0
        fi
    fi

    if [ "$removal_ok" -eq 1 ]; then
        ok "Uninstalled."
    else
        warn "Uninstall completed with warnings."
    fi
    exit 0
fi

banner

# ── Prereqs ──────────────────────────────────────────────────────────────
if ! command -v node >/dev/null 2>&1; then
    err "Node.js is not installed. Install it from https://nodejs.org"
    exit 1
fi

# `node -v` outputs e.g. "v20.10.0\n". Take the first line defensively in
# case Node is mis-configured and prints other content first.
NODE_VER="$(node -v 2>/dev/null | head -n1 | tr -d '[:space:]')"
NODE_MAJOR="$(printf '%s' "$NODE_VER" | sed 's/^v//' | cut -d. -f1)"
case "$NODE_MAJOR" in
    ''|*[!0-9]*)
        err "Could not parse Node.js version: '$NODE_VER'"
        exit 1
        ;;
esac
if [ "$NODE_MAJOR" -lt 18 ]; then
    err "Node.js v18+ required. Current: $NODE_VER"
    exit 1
fi
ok "Node.js $NODE_VER detected"

if ! command -v npm >/dev/null 2>&1; then
    err "npm not found on PATH (should ship with Node.js)."
    exit 1
fi

if ! command -v git >/dev/null 2>&1; then
    err "git is required for the install. Install via your package manager."
    exit 1
fi
ok "git detected"

# ── Clone or update ──────────────────────────────────────────────────────
if [ -d "$INSTALL_DIR/.git" ]; then
    step "Updating existing install at $INSTALL_DIR..."
    if ! git -C "$INSTALL_DIR" fetch --quiet origin "$BRANCH" 2>"$TMP_STDERR"; then
        err "Failed to fetch branch '$BRANCH' from origin."
        if [ -s "$TMP_STDERR" ]; then
            sed 's/^/    /' "$TMP_STDERR" >&2
        fi
        warn "Check your network and that branch '$BRANCH' exists in $REPO."
        exit 1
    fi
    if ! git -C "$INSTALL_DIR" rev-parse --verify --quiet "origin/$BRANCH" >/dev/null; then
        err "Remote branch 'origin/$BRANCH' does not exist locally."
        warn "It may have been renamed or deleted on the remote. Try DEVCACHE_BRANCH=main."
        exit 1
    fi
    if ! git -C "$INSTALL_DIR" reset --hard "origin/$BRANCH" --quiet; then
        err "Failed to reset to origin/$BRANCH."
        exit 1
    fi
else
    if [ -d "$INSTALL_DIR" ]; then
        step "Removing stale directory at $INSTALL_DIR..."
        rm -rf "$INSTALL_DIR"
    fi
    step "Cloning $REPO (branch: $BRANCH)..."
    if ! git clone --quiet --depth 1 --branch "$BRANCH" "$REPO" "$INSTALL_DIR" 2>"$TMP_STDERR"; then
        err "git clone failed."
        if [ -s "$TMP_STDERR" ]; then
            sed 's/^/    /' "$TMP_STDERR" >&2
        fi
        warn "Verify $REPO is accessible and that branch '$BRANCH' exists."
        exit 1
    fi
fi

# ── Build ────────────────────────────────────────────────────────────────
cd "$INSTALL_DIR" || { err "Could not cd into $INSTALL_DIR"; exit 1; }

# Real failures must surface — drop --silent.
NPM_FLAGS="--no-audit --no-fund --loglevel=error"

# Always run npm install, even on update — when package.json changes,
# stale node_modules causes weird build failures. npm install is idempotent
# and fast on no-change.
run_step "Installing dependencies" npm install $NPM_FLAGS
run_step "Compiling CLI" npm run build:cli

# ── Global link with sudo fallback ───────────────────────────────────────
# Without `set -e`, the if/else fallback works correctly.
step "Linking devcache globally..."
: > "$TMP_STDERR"  # Reset before use
if npm install -g . $NPM_FLAGS >/dev/null 2>"$TMP_STDERR"; then
    ok "Linked globally."
else
    if grep -qiE 'EACCES|permission denied' "$TMP_STDERR" 2>/dev/null; then
        SUDO_CMD="$(priv_cmd)"
        if [ -z "$SUDO_CMD" ]; then
            err "Permission denied and no sudo/doas available."
            warn "Set npm prefix to a user-owned dir: 'npm config set prefix ~/.npm-global'"
            warn "Then add ~/.npm-global/bin to your PATH and re-run this installer."
            exit 1
        fi
        warn "Global install failed without privileges — retrying with $SUDO_CMD (may prompt for password)..."
        # IMPORTANT: don't redirect stderr OR stdout for sudo retry — user
        # must see any password prompt and any genuine error messages.
        # Otherwise sudo prompts to stderr, we hide it, install hangs.
        if ! $SUDO_CMD npm install -g . $NPM_FLAGS; then
            err "$SUDO_CMD npm install -g . failed."
            warn "Set npm prefix to a user-owned dir: 'npm config set prefix ~/.npm-global'"
            exit 1
        fi
        ok "Linked globally (via $SUDO_CMD)."
    else
        # A real install failure (not a permission issue) — surface it.
        err "Global install failed."
        if [ -s "$TMP_STDERR" ]; then
            sed 's/^/    /' "$TMP_STDERR" >&2
        fi
        exit 1
    fi
fi

# ── Verify ───────────────────────────────────────────────────────────────
printf "\n"
if command -v devcache >/dev/null 2>&1; then
    ok "Installed at: $INSTALL_DIR"
    ok "Run: devcache"
    printf "\n"
else
    NPM_BIN_PARENT="$(npm prefix -g 2>/dev/null || true)"
    NPM_BIN="${NPM_BIN_PARENT:+$NPM_BIN_PARENT/bin}"
    if [ -n "$NPM_BIN" ] && [ -x "$NPM_BIN/devcache" ]; then
        ok "Installed at: $INSTALL_DIR"
        warn "devcache binary is at $NPM_BIN/devcache but not on this shell's PATH."
        warn "Add this to your shell profile:"
        printf "    export PATH=\"%s:\$PATH\"\n\n" "$NPM_BIN"
    else
        warn "Install completed, but devcache binary was not found."
        if [ -n "$NPM_BIN" ]; then
            warn "Check $NPM_BIN or your npm global prefix."
        fi
        printf "\n"
    fi
fi
