<p align="center">
  <img src="icons/icon128.png" width="128" height="128" alt="Subscription Cleaner icon">
</p>

<h1 align="center">Subscription Cleaner for YouTube</h1>

A Chrome extension that shows every channel you're subscribed to, sorted by when each
one last uploaded. You can then unsubscribe from inactive channels in bulk, or pick them
out by hand.

- **See everything at once:** all your subscriptions in one list, with each channel's
  last upload date and a link to its latest video.
- **Choose what "inactive" means:** for example *no upload in the last 6 months*. Those
  channels are highlighted, and one click selects all of them.
- **Pick by hand:** tick any channels yourself (shift-click selects a range), or
  unsubscribe from a single channel straight from its row.
- **Safe bulk unsubscribe:** you confirm the list first, can stop partway, and can
  **Undo** any channel to subscribe again.
- **Export CSV:** save a backup of your subscriptions before a big cleanup.
- **Private:** it runs inside your own YouTube tab and uses your existing login. No API
  key, no Google sign-in, no tracking, and nothing is sent anywhere except YouTube.

## Installation

The extension isn't in the Chrome Web Store, so you install it in developer mode. It takes
about a minute and works in Chrome, Edge, Brave and other Chromium browsers.

1. **Download the code.** On this page, click the green **Code** button, then
   **Download ZIP**. Unzip it somewhere you'll keep it, for example `Documents`.
   (Or clone it: `git clone https://github.com/Kanrog/yt-sub-cleaner.git`.)
2. **Open the extensions page.** Go to `chrome://extensions`
   (in Edge, `edge://extensions`; in Brave, `brave://extensions`).
3. **Turn on Developer mode** with the switch in the top-right corner
   (in Edge it's in the left sidebar).
4. **Click "Load unpacked"** and choose the unzipped folder, the one that contains
   `manifest.json`.
5. **Pin it.** Click the puzzle-piece icon in the toolbar and pin
   *Subscription Cleaner for YouTube*.

Don't delete or move the folder afterwards: Chrome loads the extension from it.

### Updating

Download the new version, replace the old folder's files, then click the reload ↻ icon on
the extension's card in `chrome://extensions`.

## How to use it

1. Sign in to YouTube in the browser.
2. Click the extension's icon. If you aren't on YouTube, it opens YouTube for you.
3. Wait while it loads your subscriptions and checks each channel's last upload. With
   hundreds of channels this takes a minute or two. Dates are saved for 24 hours, so
   opening it again is instant. **Refresh dates** checks again.
4. Set **Inactive = no upload in the last N days/weeks/months/years**, then click
   **Select all inactive**. Add or remove channels by hand as you like.
5. Click **Unsubscribe selected (N)** and confirm. Channels are unsubscribed one at a
   time, a little under one per second. **Stop** halts it, and **Undo** on a row
   subscribes you again.

Tips:

- **Show only inactive** filters the list down to the highlighted channels.
- A date with `~` in front is an estimate. YouTube only said something like
  "3 weeks ago" for that channel.
- Channels that show *No videos found* count as inactive unless you untick
  *Count channels with no videos as inactive*.
- Press `Esc` or click outside the panel to close it.

## How it works

Your subscription list comes from the same data YouTube's own *Subscriptions → Manage*
page uses. Each channel's last upload date comes from its public RSS feed. If that feed
isn't available, the extension reads the channel's Videos tab instead. Unsubscribing sends
the same request as YouTube's own Unsubscribe button.

Permissions it asks for:

| Permission | Why |
|---|---|
| `youtube.com` | To run the panel on YouTube and read your subscriptions there |
| `scripting`, `activeTab` | To open the panel in the current tab when you click the icon |
| `tabs` | To open YouTube if you click the icon on another site |

## Troubleshooting

- **"Sign in to YouTube first"**: sign in, reload the page and click the icon again.
- **The wrong account's subscriptions show up**: switch accounts on YouTube, reload, and
  open the panel again.
- **Nothing loads or unsubscribing fails**: YouTube changes how its site works now and then,
  which can break this extension. Please
  [open an issue](https://github.com/Kanrog/yt-sub-cleaner/issues).

## Disclaimer

This is an unofficial tool and isn't affiliated with or endorsed by YouTube or Google.
Use it at your own risk, and export a CSV before big cleanups.
