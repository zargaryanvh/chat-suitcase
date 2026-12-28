# CLAUDE.md - chat-suitcase

Rules for Claude Code in this repo. Read `README.md` too: it is the user guide and the code map.

## What this is

A Windows tool that copies the Claude desktop app's **Code-tab chat list** between accounts on the
same laptop. It also makes daily backups and walks the user through a switch, step by step, with
drawn pictures.

- Public repo, branch `main`. Desktop app (Electron) + local Node server (`src/server`) +
  React/MUI screens (`src/client`).
- Profiles live in `%USERPROFILE%\.chat-suitcase\profiles`, never in the repo.
- In the backup folder: `daily\` (the last few), `safety\` (never pruned), `removed\` (chats set
  aside), `logs\`.
- The owner's private notes are in `CLAUDE.local.md` (not in git; may be missing).

## What it relies on (not an official interface - check after every Claude app update)

- `<claudeDataDir>\claude-code-sessions\<accountId>\<orgId>\local_<id>.json`: one file per chat.
- `archived-sessions.idx` (the archived list), `deleted_<id>` (a chat deleted in that account).
- `config.json` `lastKnownAccountUuid`: who is signed in.
- Conversations: `%USERPROFILE%\.claude\projects\**\*.jsonl`, shared by every account (can be 10 GB).
- If any of these changes shape, make the tool stop and say so. Never guess.

## Hard rules

- **Copy or set aside, never delete.** Chats leaving an account go to `<backup>\removed\`.
  Every move and restore takes a snapshot first, and that snapshot is the undo.
- **Never write while the Claude app is open.** Moves and restores check it right before writing;
  if the check itself fails, treat Claude as running.
- **Never run a real move, removal or restore yourself.** Quitting Claude stops this chat. Give
  the owner short numbered steps instead, and test on throwaway copies (`npm run selftest`, which
  uses `.test-sandbox`).
- **Never start the app for the owner from inside Claude** (a Bash/PowerShell run or the Run
  button). A process started inside the Claude Store app dies when Claude quits, and its
  AppData writes go to the app's private folder. The owner starts it from the Start menu (or
  Explorer); the app reopens itself outside Claude if needed.
- **Live files grow while being read.** Back them up with `tarWriter.ts` (reads up to the size
  seen at the start), never a library that fails on a growing file.
- **`Get-Process` with no match exits 1.** Every PowerShell process query ends with `; exit 0`.
  This froze the "Claude is closed" step once.
- Keep `npm run selftest` green; add a check for every bug fixed.

## UI

Plain words, short sentences, no em dashes. Primary `#5290FF`,
Plus Jakarta Sans, 40 px buttons and fields, 12 px corners, no ripple. Every dialog has an X.
A step the app can check ticks itself; one it cannot is a checkbox the owner ticks.

## Git and releases

- Commit and push to `main` when a piece of work is done and the self-test passes (the owner
  allowed pushes for this repo). End commit messages with the Co-Authored-By line.
- **Publishing a GitHub release needs the owner's OK each time.** For a release: bump `version`
  in `package.json`, `npm run dist` (installer in `release\`), then `gh release create vX.Y.Z`
  with the setup file attached.
- Never commit `release\`, `dist\` or `node_modules\`. In `profiles\` only
  `example.json` is tracked.
- **The repo is public.** No real email, account id, name, user folder, chat title or backup path
  in any file, commit message, picture or release. README pictures come only from
  `npm run pictures`, which uses made-up chats.
