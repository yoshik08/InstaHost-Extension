# InstaHost privacy statement

Version 0.1.0, 2026-12-09.

InstaHost is a browser extension that changes how Instagram Web looks and behaves in your own browser. It has no account, no server and no analytics.

## What InstaHost stores

Everything is stored in your browser, on your computer, and nowhere else:

- **Settings**, kept in settings profiles. Your lists live in the same profiles: hidden words and accounts, message templates, pinned people, Ghost mode exceptions.
- **For each Instagram account you use in this browser, kept apart from your other accounts:**
  - its username and which settings profile it uses;
  - history you turned on: profiles you visited, posts you downloaded, time on Reels, follower scans, follow requests you sent, notifications you saw, profiles you watch, your private notes, chats you hid;
  - your Gallery: photos, videos and audio you saved or added. Protected collections are encrypted with a passcode only you know.
- **App lock**, if you turn it on. It stores a check value made from your passcode, never the passcode itself.

You can see and clear history in the dashboard under *Your history*. *Profiles and accounts* has **Forget this account**, which deletes everything stored for that account.

## What InstaHost never does

- It never asks for, reads or stores your Instagram password, session cookies or login tokens.
- It never sends what it stores to anyone. It has no analytics, telemetry, ads or tracking, and it loads no code from the internet.
- It never follows, unfollows, likes, comments or sends messages on its own. Every such action is yours.

## Network requests

InstaHost talks to two kinds of places, and only these:

- **Instagram's own website** (`www.instagram.com`), with your existing session, and only for features you use. Examples: reading a post's media when you press Download, a profile's details when you open the profile menu, your follower lists when you press Scan, a watched profile when its daily check runs. These requests are paced, and InstaHost waits when Instagram asks it to slow down.
- **Instagram's media servers** (`*.cdninstagram.com`, `*.fbcdn.net`), to download the photo, video or audio you chose, or to save it to your Gallery.

Downloaded files go to your browser's downloads folder.

## Ghost mode

Ghost mode stops this browser from sending some activity signals to Instagram: story views, read receipts and typing. It changes only what this browser sends. It cannot change what Instagram records in other ways, and it is not a guarantee of what other people can see.

## Hidden and local changes

Hiding a post, a count, a chat or anything else changes only what you see in this browser. It does not change your account. Instagram's app, other browsers and anyone signed in to your account still see everything.

## Contact

InstaHost is open source under the MIT license. The full source and an issue tracker are at https://github.com/yoshik08/InstaHost-Extension. The troubleshooting report you can attach to an issue holds no account names, addresses or page content.
