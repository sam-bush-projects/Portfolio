#!/bin/sh
# Launcher for every Claude Code hook, and the status line: run.sh <hook|statusline>
# Hooks start in a bare /bin/sh without the user's profile, so find Node
# (22 or later) ourselves, in the same order as .githooks/find-node.sh.
# If none is found, the guards fail closed (block every call) and the others
# allow with a warning. Guards: secrets-guard, merge-guard, agent-scope, review-gate.
# Unlock: mv .claude/settings.json .claude/settings.json.off
# review-gate alone: a human starts Claude Code with PORTFOLIO_REVIEW_GATE=off.
# Uses only shell builtins until Node is found. Spec: docs/specs/hooks.md

hook="$1"
case "$hook" in
  secrets-guard | merge-guard | agent-scope | after-edit | stop-check | review-gate | review-record | usage-watch | statusline) ;;
  *)
    echo "run.sh: unknown hook '$hook'" >&2
    exit 2
    ;;
esac

if [ "$hook" = "review-gate" ] && [ "${PORTFOLIO_REVIEW_GATE:-}" = "off" ]; then
  cat >/dev/null
  exit 0
fi

case "$0" in
  */*) hooks_dir="${0%/*}" ;;
  *) hooks_dir="." ;;
esac
hooks_dir=$(cd "$hooks_dir" && pwd) || exit 2
project="${CLAUDE_PROJECT_DIR:-$hooks_dir/../..}"
cd "$project" 2>/dev/null || true

node_ok() {
  command -v node >/dev/null 2>&1 &&
    node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' >/dev/null 2>&1
}

find_node() {
  node_ok && return 0

  # Version managers first: they honour .nvmrc.
  nvm_dirs="${NVM_DIR:-} $HOME/.nvm"
  [ "${HOOKS_NO_FALLBACK:-}" = "1" ] || nvm_dirs="$nvm_dirs /opt/nvm"
  for nvm_dir in $nvm_dirs; do
    if [ -s "$nvm_dir/nvm.sh" ]; then
      NVM_DIR="$nvm_dir"
      export NVM_DIR
      # shellcheck disable=SC1091
      . "$nvm_dir/nvm.sh" >/dev/null 2>&1
      nvm use --silent >/dev/null 2>&1 || nvm use --silent default >/dev/null 2>&1
      node_ok && return 0
    fi
  done

  for fnm_bin in "$HOME/.local/share/fnm/fnm" "$HOME/.fnm/fnm"; do
    if [ -x "$fnm_bin" ]; then
      eval "$("$fnm_bin" env)" && "$fnm_bin" use --silent-if-unchanged >/dev/null 2>&1
      node_ok && return 0
    fi
  done

  # Fixed locations last: they don't know about .nvmrc. Tests turn them off.
  [ "${HOOKS_NO_FALLBACK:-}" = "1" ] && return 1
  for dir in "$HOME/.local/bin" /usr/local/bin /opt/homebrew/bin "$HOME/.volta/bin" "$HOME/.asdf/shims"; do
    if [ -x "$dir/node" ]; then
      PATH="$dir:$PATH"
      export PATH
      node_ok && return 0
    fi
  done
  return 1
}

if ! find_node; then
  case "$hook" in
    secrets-guard | merge-guard | agent-scope | review-gate)
      echo "$hook: blocked: no Node 22+ found for Claude Code hooks. Install Node (nvm install), or unlock with: mv .claude/settings.json .claude/settings.json.off" >&2
      exit 2
      ;;
    *)
      echo "$hook: skipped: no Node 22+ found for Claude Code hooks (nvm install)." >&2
      exit 0
      ;;
  esac
fi

exec node "$hooks_dir/$hook.cjs"
