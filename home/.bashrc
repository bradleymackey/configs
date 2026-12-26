# .bashrc
# Variables and setup. 

[ -f "$HOME/.bash_secrets" ] && source "$HOME/.bash_secrets"

# Base16 Shell
BASE16_SHELL="$HOME/.config/base16-shell/"
[ -n "$PS2" ] && \
    [ -s "$BASE16_SHELL/profile_helper.sh" ] && \
        eval "$("$BASE16_SHELL/profile_helper.sh")"

# Eternal bash history.
# ---------------------
# Undocumented feature which sets the size to "unlimited".
# http://stackoverflow.com/questions/9457233/unlimited-bash-history
export HISTFILESIZE=
export HISTSIZE=
export HISTTIMEFORMAT="[%F %T] "
# Change the file location because certain bash sessions truncate .bash_history file upon close.
# http://superuser.com/questions/575479/bash-history-truncated-to-500-lines-on-each-login
export HISTFILE=~/.bash_eternal_history
# Force prompt to write history after every command.
# http://superuser.com/questions/20900/bash-history-loss
PROMPT_COMMAND="history -a; $PROMPT_COMMAND"

# GLOBALS

export LC_ALL=en_US.UTF-8
export MANPATH="/usr/local/man:$MANPATH"
export LANG=en_US.UTF-8
export DO_NOT_TRACK=1
export NO_UPDATE_NOTIFIER=1
export PAGER="less"
export BASH_SILENCE_DEPRECATION_WARNING=1

# ALIASES

if [[ -n $SSH_CONNECTION ]]; then
  export EDITOR='vim'
else
  export EDITOR='nvim'
fi
alias e='nvim'
alias nv='nvim'
alias v='nvim'
alias p='pnpm'
alias grep='rg'
alias fl="bundle exec fastlane"
alias up="cd .."
alias gap="git add -p"
alias js="node"
alias gd="git diff"
alias gds="git diff --stat"
alias glg="git log --oneline"
alias gp="git push"

# PATH

PATH=$HOME/bin:/usr/local/bin:$PATH
PATH=/opt/homebrew/bin:$PATH
PATH="$PATH:$HOME/.my_scripts"

# FASTLANE
PATH="$HOME/.fastlane/bin:$PATH"

# JAVA
export JAVA_HOME="$(/usr/libexec/java_home 2>/dev/null || true)"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export JUNIT_HOME="$HOME/java"
PATH="$PATH:$JUNIT_HOME"
export CLASSPATH="$CLASSPATH:$JUNIT_HOME/junit-4.12.jar:$JUNIT_HOME/hamcrest-core-1.3.jar"
PATH="/Library/apache-maven-3.3.9/bin/:$PATH"

# GO
export GOPATH="$HOME/go"
PATH="$PATH:$GOPATH/bin"

# Python
eval "$(pyenv init -)"
PATH=$(pyenv root)/shims:$PATH
# helps with build failures for some modules that occur on Apple Silicon (scipy, statsmodels)
export OPENBLAS="$(brew --prefix openblas 2>/dev/null || true)"

# CARGO (Rust)
PATH="$HOME/.cargo/bin:$PATH"

# PNPM (JS)
export PNPM_HOME="$HOME/Library/pnpm"
PATH="$PNPM_HOME/bin:$PATH" # global commands live in bin/

# AUTOJUMP
[[ -s $(brew --prefix)/etc/profile.d/autojump.sh ]] && . $(brew --prefix)/etc/profile.d/autojump.sh

# FZF
[ -f ~/.fzf.bash ] && source ~/.fzf.bash

# clangd
PATH="$PATH:$(brew --prefix)/opt/llvm/bin"

# Node.js
eval "$(fnm env)"

# bun
export BUN_INSTALL="$HOME/.bun"
PATH=$BUN_INSTALL/bin:$PATH

# Ruby
PATH="$PATH:$HOME/.rvm/bin"
eval "$(rbenv init - bash)"

# Mojo
export MODULAR_HOME="$HOME/.modular"
PATH="$PATH:$HOME/.modular/pkg/packages.modular.com_mojo/bin"

# OrbStack
source ~/.orbstack/shell/init.bash 2>/dev/null || :

# LM Studio
PATH="$PATH:$HOME/.lmstudio/bin"

# Postgres client tools (Homebrew does not link libpq)
PATH="/opt/homebrew/opt/libpq/bin:$PATH"

# Tools that install themselves here (Claude Code, Poetry, uv tools)
PATH="$HOME/.local/bin:$PATH"

eval "$(starship init bash)"
export PATH

# Settings for this machine only (not in the repo)
[ -f ~/.bashrc.local ] && source ~/.bashrc.local
true # so a missing file does not leave a failed status in the first prompt
