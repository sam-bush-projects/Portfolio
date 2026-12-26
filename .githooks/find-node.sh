# shellcheck shell=sh
# Finds node for the git hooks, which start with a bare PATH (no shell
# profile). Loaded with `.`, not run. Spec: docs/specs/commit-conventions.md

find_node() {
  command -v node >/dev/null 2>&1 && return 0

  # Version managers first: they honour .nvmrc.
  # nvm
  for nvm_dir in "${NVM_DIR:-$HOME/.nvm}" /opt/nvm; do
    if [ -s "$nvm_dir/nvm.sh" ]; then
      NVM_DIR="$nvm_dir"
      export NVM_DIR
      # shellcheck disable=SC1091
      . "$nvm_dir/nvm.sh" >/dev/null 2>&1
      nvm use --silent >/dev/null 2>&1 || nvm use --silent default >/dev/null 2>&1
      command -v node >/dev/null 2>&1 && return 0
    fi
  done

  # fnm
  for fnm_bin in "$HOME/.local/share/fnm/fnm" "$HOME/.fnm/fnm"; do
    if [ -x "$fnm_bin" ]; then
      eval "$("$fnm_bin" env)" && "$fnm_bin" use --silent-if-unchanged >/dev/null 2>&1
      command -v node >/dev/null 2>&1 && return 0
    fi
  done

  # Fixed locations last: they don't know about .nvmrc.
  for dir in "$HOME/.local/bin" /usr/local/bin /opt/homebrew/bin "$HOME/.volta/bin" "$HOME/.asdf/shims"; do
    if [ -x "$dir/node" ]; then
      PATH="$dir:$PATH"
      export PATH
      return 0
    fi
  done

  return 1
}
