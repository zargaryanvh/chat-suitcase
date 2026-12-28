<p align="center"><img src="build/icon.png" width="96" alt=""></p>

<h1 align="center">Chat Suitcase</h1>

<p align="center">Switch between your own accounts in the Claude desktop app, and take your Code-tab chats with you.</p>

<p align="center">For Windows · Free and open source · Nothing leaves your laptop</p>

> **Unofficial.** This project is not made, approved or supported by Anthropic. "Claude" is a
> trademark of Anthropic and is used here only to say what the tool works with.

![The move guide: choose the account you leave and the account you go to](docs/1-choose-accounts.png)

## The problem

You have a work account and a personal account in the Claude desktop app. You sign out of one and in
to the other, and the **Code** tab shows none of the chats you had open.

They are not lost. The messages are still on your laptop, but the chat list belongs to the first
account. Chat Suitcase copies that list to the other account.

```mermaid
flowchart LR
  A["Account you leave<br/>its chat list"] -->|"1. saved first"| B[("Your backup folder")]
  A -->|"2. chats you ticked are copied"| C["Account you go to<br/>its chat list"]
  C -->|"3. its other chats are set aside, not deleted"| B
  D["Your conversations<br/>shared by all accounts on the laptop"] -.-> A
  D -.-> C
```

## What it does

- **Guides you step by step**, with pictures of where to click. It ticks off what it can check.
- **You choose the chats.** The names are the same as in Claude.
- **Open stays open, archived stays archived**, and child chats stay under their parent.
- **Makes backups**: every day if you want, and always before it changes anything.
- **Never deletes a chat.** Chats that leave an account go into your backup folder.

| Comes along | Stays with each account |
|---|---|
| Chats: title, project folder, model, settings | Your plan and its usage limits |
| All messages | Connectors |
| Open or archived | Remote Control (phone) links |
| Which chat started which | Cloud sessions and scheduled tasks |

## Install

You need Windows and the Claude desktop app, version 7 from the Microsoft Store.

1. Download **`Chat-Suitcase-Setup-<version>.exe`** from
   [Releases](https://github.com/zargaryanvh/chat-suitcase/releases/latest).
2. Double-click it. You do not need admin rights.
3. Windows may say **"Windows protected your PC"**, because the installer is not signed. If you
   downloaded it from this page, click **More info**, then **Run anyway**. You can also
   [build it yourself](docs/HOW-IT-WORKS.md#for-developers).
4. Open **Chat Suitcase** from the Start menu, check the folders it found, and press **Create my
   profile**.

## Switch accounts

Open **Move guide**, choose **from** and **to**, and follow the steps:

1. **Make a safety backup.**
2. **Turn off Remote Control** on your chats.
3. **Let running agents finish.**
4. **Quit Claude** from the tray icon. Closing the window is not enough.
5. **Sign in to the other account**, open the **Code** tab, wait for the sidebar, and quit again.
6. **Copy your chats.** Untick the ones you do not want there.
7. **Open Claude and check.** The guide tells you how many chats to expect.
8. **Set up connectors and the phone** in the new account.

![The copy step: tick the chats that come along](docs/2-pick-chats.png)

By default, the account you go to **keeps only the chats you ticked**. Its other chats are set aside
in your backup folder. Untick that option if you only want to add chats.

To go back later, use the same guide the other way.

## See your chats

![The chats page: every chat of an account, by project](docs/3-chats.png)

## Backups and undo

![The backups page: daily and safety backups, each with a restore button](docs/4-backups.png)

Something looks wrong? Quit Claude, open **Backups**, and press **Restore chat list** on the newest
safety copy.

## Is it safe, and is it allowed?

**Your data.** The app has no account, no tracking and no server on the internet. It reads and writes
files on your laptop, and only your laptop can reach it. It never asks for your Claude password.
Backups are **not encrypted**, so keep them somewhere private.

**Your accounts.** Please use it only with accounts that are **your own**.

- [Anthropic's terms](https://www.anthropic.com/legal/consumer-terms) do not allow sharing your login
  or letting someone else use your account.
- It does not raise or get around usage limits. Each account keeps its own plan and limits, and the
  [Usage Policy](https://www.anthropic.com/legal/aup) applies to all of them.
- For an account from your company, ask your company first. Its chats may belong to the company.

**The risk.** Claude's chat files are not an official interface, and an update can change them. The
app is built to stop when something looks different, but it comes with no warranty. Keep a backup.

*This is a plain summary, not legal advice.*

## Questions

<details><summary>The new account shows no chats</summary>

Quit Claude from the tray icon and open it again. Still empty? In the guide, look at the copy step:
it says how many chats were copied and to which account.
</details>

<details><summary>Do I have to move archived chats every time?</summary>

No. Press **Only open chats** in the copy step. Archived chats stay in the first account and in your
backups.
</details>

<details><summary>Can I use three accounts?</summary>

Yes. Always copy from the account you worked in last.
[More about this](docs/HOW-IT-WORKS.md#three-accounts-or-more).
</details>

<details><summary>Does it work on a Mac, or with chats on claude.ai?</summary>

No. Only with chats in the **Code** tab of the desktop app on Windows. Normal claude.ai chats live
on Anthropic's servers and are not touched.
</details>

More: [how it works, all the rules, and notes for developers](docs/HOW-IT-WORKS.md).

## Report a problem

Open an issue, but **remove emails, chat names and folder paths** from pictures and logs first.

## Licence

[MIT](LICENSE). Packages used inside the app are listed in
[THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
