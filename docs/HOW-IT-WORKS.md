# How it works, and the details

The short version is in the [README](../README.md).

## The idea

The Claude desktop app keeps two things on your laptop:

- **The chat list.** One small file per chat, in a folder that belongs to one account. This is why
  the sidebar looks empty after you sign in to another account.
- **The conversations.** The messages themselves, in one folder that every account on the laptop
  shares.

So the conversations never have to move. Chat Suitcase copies the small chat-list files from one
account's folder to the other's, and the chats show up again with all their messages.

## The rules it follows

- **Copy or set aside, never delete.** The account you copy from is not changed. Chats that leave
  the other account go into `removed\` in your backup folder.
- **A copy first, every time.** Both chat lists are saved right before every copy or restore.
- **Never while Claude is open.** It checks right before it writes. If it cannot check, it does
  not write.
- **The newer one wins.** If a chat exists in both accounts, the one used last is kept.
- **Deleted stays deleted.** A chat you deleted in an account is not brought back into it.
- **New work is kept.** Chats you started or used in the account you switch *to* since its last move
  stay there, unless you tick **Set those aside too**.
- **No guessing.** If Claude's files do not look as expected, it stops and says so.

## Your profile

Everything about you is in one file on your laptop, in `%USERPROFILE%\.chat-suitcase\profiles`.
The first time, **Settings** opens with every field filled in:

- **Claude app data folder**: found by itself (`%LOCALAPPDATA%\Claude-Data\claude_...`).
- **Claude Code folder**: normally `C:\Users\<you>\.claude`.
- **Backup folder**: the drive with the most free space is suggested. 10 GB of conversations need
  about 4 GB per backup. Avoid a nearly full drive, and drives that cannot hold files over 4 GB
  (FAT32, and Google Drive letters).
- **Daily backup time**, and **how many daily backups to keep** (3 at first).

Your emails are asked for once and saved in the same file, so the lists can show a name instead of
a long number. [`profiles\example.json`](../profiles/example.json) shows what the file looks like.

## Three accounts or more

Set **To** to **An account not used on this laptop yet** and type its email. After its first sign-in
the app recognises it and it is in every list from then on. If Claude has not finished setting up
the new account, the copy step says so and waits.

With several accounts, always copy **from the account you worked in last**.

## Make one account match another

On **Chats**, pick the account, then use **Make this account match another**. Claude must be closed.
Only the chat list on this laptop changes: other devices, claude.ai and the conversations are not
touched. To undo it: **Backups**, then **Restore chat list** on the newest safety copy.

## Backups

- **Daily**: a Windows scheduled task. It also runs when the app is closed, and if the laptop was
  off, it runs when it is back on. The oldest is removed only after a new one is finished and
  checked.
- **Safety**: made by the guide before a move, and before every copy or restore. Never removed by
  itself, so look at the free space now and then.
- **Restore chat list** puts the list back as it was. Today's list is saved first. Chats that were
  added after that backup stay.
- **Restore conversations** brings back conversation files that are missing or shorter now. It never
  shortens or removes anything.
- **Logs** shows every backup, copy and restore of the last 90 days or so.

A backup is a folder with `chats.tar.gz`, `conversations.tar.gz` and `manifest.json`. Safety backups
from the guide also have `code\`: a patch, the new files and the unpushed commits of every project
with unsaved work, and an `info.txt` that says how to put them back.

**Backups are not encrypted.** They hold your conversations and code. Keep them on a drive only you
can open, and never upload them to a public place.

## Good to know

- **Open it yourself**, from the Start menu. Anything that Claude starts is stopped when Claude
  quits. If the app was started from inside Claude, it reopens itself outside.
- **Closing the window** keeps it in the tray next to the clock. To stop it: right-click the icon,
  **Quit**.
- **To remove it**: turn the daily backup off, then Windows Settings, Apps, Chat Suitcase,
  Uninstall. Your profile and backups stay.

### Coming from Claude Chat Mover (the old name)

Your profile is copied over by itself and your backups keep working. Uninstall Claude Chat Mover,
then turn the daily backup off and on once in the new app, so it runs from the right place.

## For developers

```
npm install
npm run build        # server (tsc) and screens (vite) into dist\
npm start            # http://127.0.0.1:5191 in the browser
npm run app          # the desktop app from this folder
npm run dist         # the installer: release\Chat-Suitcase-Setup-<version>.exe
npm run selftest     # moves there and back, on throwaway copies of your own chat folders
npm run typecheck
npm run pictures     # redraws docs\*.png from made-up chats
npm run notices      # rewrites THIRD-PARTY-NOTICES.txt after changing packages
```

Without the installer (Node.js 22 or newer): get this folder and double-click `Start.cmd`. Keep the
black window open while you use it, and do not run it together with the desktop app.

| Where | What |
|---|---|
| `electron/main.cjs` | Desktop app: window, tray, reopening itself outside Claude. Runs the server as a child process |
| `src/server/store.ts` | Reads the app's chat folders |
| `src/server/move.ts` | Previews, copies and matches |
| `src/server/backup.ts`, `tarWriter.ts` | Backs up and restores |
| `src/server/codeSafety.ts` | Finds and saves work you have not committed or pushed |
| `src/server/guard.ts` | Refuses requests that do not come from the app itself |
| `src/server/schedule.ts` | The Windows scheduled task |
| `src/client/` | React + MUI screens; `guide/` has the steps and drawn pictures |

What it relies on in Claude's data folder. None of this is an official interface:

- `claude-code-sessions\<accountId>\<orgId>\local_<id>.json`: one file per chat
- `archived-sessions.idx`: the archived list
- `deleted_<id>`: a chat deleted in that account
- `config.json`, `lastKnownAccountUuid`: who is signed in
