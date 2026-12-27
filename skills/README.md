# Global agent skills

Skills available to coding agents in every project. The installer links each folder here into
`~/.claude/skills/` (Claude Code) and `~/.agents/skills/` (Codex and other agents).

This repo is public: keep private or machine-specific skills out of it.

## Sources

| Skills | Source | Commit | License |
|---|---|---|---|
| `babysit-pr`, `catch-up`, `council`, `file-pr`, `full-send`, `full-stop`, `leaving-pr-comments`, `modernize`, `sol-loop`, `takeover` | [t3dotgg/tstack](https://github.com/t3dotgg/tstack/tree/main/skills) | `b4260d8` | [MIT](LICENSE-tstack) |
| `improve-codebase-architecture`, `implement-spec`, and the skills they need: `codebase-design`, `domain-modeling`, `grilling`, `setup-matt-pocock-skills`, `tdd`, `to-spec`, `to-tickets` | [mattpocock/skills](https://github.com/mattpocock/skills/tree/main/skills) | `688f28b` | [MIT](LICENSE-mattpocock) |
| `mac-screenshots` | Written here | | [MIT](../LICENSE) |

The copied ones are unmodified. To update them, copy the new version over the folder, read the diff,
and change the commit above. Check whether the new version calls other skills by name,
because those are needed too.

`implement-spec` also calls `code-review`. The mattpocock/skills version is left out on purpose: it has
the same name as Claude Code's built-in `/code-review`, which is used instead. Other agents need their
own `code-review` skill for that step.

## Add a skill

1. Add `skills/<name>/SKILL.md`, with `name` (same as the folder) and `description` in its frontmatter.
2. Add `<name>` to the Sources table above.
3. Run `bun run setup:dotfiles`.

To remove a skill, delete its folder and table entry. `bun run verify` then lists the old links to
delete on each machine.

If a machine already has a real folder with the same name in either skills directory, the installer
moves it to `~/.claude/skills.backup/` or `~/.agents/skills.backup/`, where agents don't load it.
