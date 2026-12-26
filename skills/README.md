# Global agent skills

Skills available to coding agents in every project. The installer links each folder here into
`~/.claude/skills/` (Claude Code) and `~/.agents/skills/` (Codex and other agents).

This repo is public: keep private or machine-specific skills out of it.

## Sources

| Skills | Source | Commit | License |
|---|---|---|---|
| `babysit-pr`, `catch-up`, `council`, `file-pr`, `full-send`, `full-stop`, `leaving-pr-comments`, `modernize`, `sol-loop`, `takeover` | [t3dotgg/tstack](https://github.com/t3dotgg/tstack/tree/main/skills) | `b4260d8` | [MIT](LICENSE-tstack) |

These are unmodified copies. To update them, copy the new version over the folder, read the diff,
and change the commit above.

## Add a skill

1. Add `skills/<name>/SKILL.md`, with `name` (same as the folder) and `description` in its frontmatter.
2. Add `<name>` to the Sources table above.
3. Run `bun run setup:dotfiles`.

To remove a skill, delete its folder and table entry. `bun run verify` then lists the old links to
delete on each machine.

If a machine already has a real folder with the same name in either skills directory, the installer
moves it to `~/.claude/skills.backup/` or `~/.agents/skills.backup/`, where agents don't load it.
