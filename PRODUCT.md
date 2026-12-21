# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People who listen to music on YouTube (web in Brave/Chromium) and fall into a recommendation loop: the same track comes back several times in a short window. The extension is for one browser user, not for teams.

## Product Purpose

Stop YouTube's algorithm from looping the same tracks in recommendations. Success: during one listening session the same track does not return sooner than the rule allows, and the user does not have to skip recommendations by hand.

## Positioning

Repeat rules running locally on the YouTube page, based on the user's listening history, watched share and explicit bans - without changing the account, YouTube history or channel content.

## Operating Context

- YouTube in Brave (Chromium, Manifest V3), extension loaded as unpacked in `brave://extensions`.
- The user listens in the background and wants the recommendation list to change instead of looping.
- Configuration, decisions and stored data live in the extension popup.

## Capabilities and Constraints

- Stack and build: TypeScript with an explicit esbuild step to `extension/dist/`, which `manifest.json` references; Vitest covers pure modules; `intl-messageformat` formats ICU plural messages and templates. No UI framework, and `storage` is the only permission.
- Content scripts: a MAIN-world and an isolated content script run on `www.youtube.com` at `document_start`. They recognise entering a video together with the entry source, accumulate the furthest watched position, and pause and skip a track that the cooldown or window limit blocks after it was heard up to the threshold. Live streams and premieres are never judged by the repeat rules.
- Queue recovery: after the queue panel and the configured next attempts are exhausted, a single pass over the related sidebar evaluates each candidate with the same decision function and jumps to the first allowed one; when none passes, playback pauses with an `exhausted` event.
- Bans: set from the popup for the currently playing track or its channel, take precedence over gestures, resume and the rules, and expire after 6 calendar months.
- Storage: listening history, bans, daily per-track statistics and the event log live in `chrome.storage.local`; the current track and session skip count live in `chrome.storage.session`. The event log is capped by a byte budget and trimmed oldest first, while daily statistics stay untouched.
- Rules: the popup edits the listening threshold (1-100%, default 80), cooldown (0 or more in h/d/w/mo, 0 turns it off, default 1 week), listens allowed (at least 1, default 2), window length (h/d/w/mo, default 1 month) and skip attempts (at least 1, default 3). Valid changes save immediately and log a `settings` event with only the changed fields; invalid input shows an inline error and keeps the previous value.
- Popup shell and tabs: 380-400 px wide, at most 600 px tall, with a fixed header and tabs and one scrolling content pane. The header holds the name, status and master switch. Tabs are Now (current track, track and channel ban actions, blocked-until notice, live rule facts with Edit rules), Rules, History (last 20 decisions grouped by day; per-track statistics with daily rows) and Data.
- Data: erases listening history (keeping bans, statistics, decisions and the session counter, and logging a `history-cleared` event) or all stored local data except settings. Each action needs a second click within 5 seconds; a full erase resets the session skip count and badge. Both actions work while paused.
- Themes and localization: the interface follows the system light or dark color scheme and the browser language (English and Polish, English fallback), with no in-popup setting for either. All visible strings and ICU message templates live in `extension/_locales`; dates, times and numbers use `Intl`, while plural forms and sentence templates use ICU MessageFormat through `intl-messageformat`.
- Toolbar identity: the icon is a crossed replay-arrow mark in `extension/assets/icons/` as 16/32/48/128 PNG registered in `manifest.json`; the badge uses the accent color with white text, shows session skips, is empty at 0 and caps at "9999+".

## Brand Commitments

- Name: YT Anti-Repeat. UI in English and Polish following the browser language; repository documentation in English.
- The popup visual contract is direction A "Panel" from issue #22. The toolbar icon is the crossed replay-arrow mark on the accent tile; the badge shares that accent identity with white text.

## Evidence on Hand

- Visual and copy contract for the popup and icon: direction A mockup, screenshots and copy deck in issue #22.
- No marketing materials, analytics or other visual references. Do not invent them.

## Product Principles

- The rule must match what the user actually heard, not what YouTube's DOM suggests.
- Skip or pause only according to configured rules and explicit bans; never hide content silently or alter the YouTube page outside that behavior.
- Configuration is local, immediate, validated and logged; invalid input never replaces a stored value, and data stays in the browser.
- Keep the product small and spec-gated: minimal permissions, no account changes, and no new stored fields or features without a spec.

## Accessibility & Inclusion

- Targets WCAG 2.2 AA in both light and dark themes.
- Controls are keyboard reachable with visible focus; the popup uses a tablist with roving tabindex and arrow keys, a labelled switch, status announcements via `role="status"` and inline errors linked with `aria-describedby`, and disabled controls keep a visible reason.
- Checked at 200% zoom and in forced-colors mode. Interface language is English and Polish, following the browser with English fallback.
