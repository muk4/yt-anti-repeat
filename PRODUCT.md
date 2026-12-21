# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People who listen to music on YouTube (web in Brave/Chromium) and fall into a recommendation loop: the same track comes back several times in a short window. The extension is for one browser user, not for teams.

## Product Purpose

Stop YouTube's algorithm from looping the same tracks in recommendations. Success: during one listening session the same track does not return sooner than the rule allows, and the user does not have to skip recommendations by hand.

## Positioning

Repeat rules running locally on the YouTube page, matched to what the user actually saw in recommendations - without changing the account, YouTube history or channel content.

## Operating Context

- YouTube in Brave (Chromium, Manifest V3), extension loaded as unpacked in `brave://extensions`.
- The user listens in the background and wants the recommendation list to change instead of looping.
- Configuration, decisions and data live in the extension popup: 380-400 px wide, at most 600 px tall, fixed header and tabs, one scrolling content pane.
- The popup follows the browser language (English or Polish, English fallback) and the system color scheme (light or dark), with no in-popup setting for either.

## Capabilities and Constraints

- Stack and build: TypeScript with an explicit esbuild step to `extension/dist/`, which `manifest.json` references; Vitest covers pure modules. No framework, runtime dependencies or permissions beyond `storage`.
- Content scripts: a MAIN-world and an isolated content script run on `www.youtube.com` at `document_start`. They recognise entering a video together with the entry source, accumulate the furthest watched position, and pause and skip a track that the cooldown or window limit blocks after it was heard up to the threshold. Live streams and premieres are never judged by the repeat rules.
- Queue recovery: after the queue panel and the configured next attempts are exhausted, a single pass over the related sidebar evaluates each candidate with the same decision function and jumps to the first allowed one; when none passes, playback pauses with an `exhausted` event.
- Bans: set from the popup for the currently playing track or its channel, take precedence over gestures, resume and the rules, and expire after 6 calendar months.
- Storage: listening history, bans, daily per-track statistics and the event log live in `chrome.storage.local`; the current track and session skip count live in `chrome.storage.session`. The event log is capped by a byte budget and trimmed oldest first, while daily statistics stay untouched.
- Statistics: one record per track per day with attempts, blocked reasons, plays, listening time and maximum watched percentage; the popup aggregates them per track and shows a per-day breakdown.
- Popup Now: current track title with videoId fallback, track and channel ban actions, blocked-until notice, and live read-only rule facts with an Edit rules action that opens Rules.
- Popup Rules: the listening threshold (1-100%, default 80), cooldown (0 or more in h/d/w/mo, 0 turns it off, default 1 week), listens allowed (at least 1, default 2), window length (h/d/w/mo, default 1 month) and skip attempts (at least 1, default 3). Valid changes save automatically and log a `settings` event with only the changed fields; invalid input shows an inline error and keeps the previous value.
- Popup History: a segmented control switches between the last 20 decisions grouped by day (title, video ID, action, reason, time) and track statistics with per-track summaries and daily rows.
- Popup Data: states "Stored only in this browser." and erases listening history (keeping bans, statistics, decisions and the session counter, and logging a `history-cleared` event) or all collected data except settings. Each action needs a second click within 5 seconds; a full erase resets the session skip count and zeroes the badge. Both actions work while paused.
- Popup chrome: the header carries the name, status and master switch; the tabs and panels use ARIA tablist roles, roving tabindex and arrow keys. Loading, paused, no-track, banned, validation-error and armed/done erase states are covered in both languages.
- Visual system: direction A "Panel" from issue #22; cool neutrals with accent `#0B6B5B`, light and dark CSS variables via `prefers-color-scheme`, system UI font stack, 4 px grid, 4/6/8 px control and tab radii, focus ring, inline SVG sprite, state-only motion respecting `prefers-reduced-motion`, no gradients, glass, glow, emoji or external assets. Targets WCAG 2.2 AA in both themes, keyboard reachability, visible focus, status roles and forced colors.
- Localization: every user-visible string lives in `extension/_locales/en/messages.json` and `extension/_locales/pl/messages.json` with the same keys; the interface language follows the browser, with English as the fallback. Dates, times, durations and counts are formatted per locale with `Intl`.
- Toolbar identity: a crossed replay-arrow mark in `extension/assets/icons/` as 16/32/48/128 PNG registered in `manifest.json`; the badge uses `#0B6B5B` with white text, shows session skips, is empty at 0 and caps at "9999+".

## Brand Commitments

- Name: YT Anti-Repeat. UI in English and Polish, following the browser language; repository documentation in English.
- The popup visual contract is direction A "Panel" from issue #22. The toolbar icon is a white crossed replay-arrow mark on the accent green tile; the badge uses the same accent with white text.

## Evidence on Hand

- Visual and copy contract for the popup: direction A mockup, screenshots and copy deck in issue #22.
- No marketing materials, analytics or other visual references. Do not invent them.

## Product Principles

- The rule must match what the user actually saw, not what YouTube's DOM suggests.
- Skip or pause only according to the configured rules and explicit bans; never hide content silently or alter the YouTube page outside that behavior.
- Rules are configurable with validated defaults; changes are local, immediate and logged, and invalid input never replaces a stored value.
- Keep the popup inside its fixed 380-400 px wide, at most 600 px tall shell with one scrolling pane, all existing data reachable, and both themes, both languages and keyboard or screen-reader use accessible.
- TypeScript with an explicit build step to the artifact referenced by `manifest.json`; the artifact stays reviewable, the dependency and permission surface stays minimal, and no new stored fields or features arrive without a spec.
