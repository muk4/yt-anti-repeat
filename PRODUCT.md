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
- Configuration through the extension popup.

## Capabilities and Constraints

- Current: TypeScript with an explicit build step to `extension/dist/`, referenced by `manifest.json`. A MAIN-world and an isolated content script run on YouTube: they recognise entering a video together with the entry source, accumulate the furthest watched position, and pause and skip a track that the cooldown or the window limit blocks after it was heard up to the threshold. Live streams and premieres are never judged by the repeat rules. Bans on a track or a channel, set from the popup for the currently playing track, take precedence over gestures, resume and the rules, and expire after 6 calendar months. After the queue panel and the configured next attempts are exhausted, a single pass over the related sidebar evaluates each candidate with the same decision function and jumps to the first allowed one; when none passes, playback pauses with an `exhausted` event. The listening history, bans, daily per-track statistics and the event log live in `chrome.storage.local`, and the badge counts the skips of the browser session. The event log is capped by a byte budget and trimmed oldest first, while the daily statistics stay untouched. Daily statistics keep one record per track per day with attempts, blocked reasons, plays, listening time and the maximum watched percentage. The popup edits the master toggle, the listening threshold, the cooldown and the window limit in h/d/w/mo units, and the attempt count; every change is validated and logged as a `settings` event with the changed fields. The popup also shows recent decisions from the log and a per-track view aggregated across all days with per-day breakdowns, each entry carrying the full track title and video ID. The Data section erases the listening history (keeping bans, statistics, the log and the session counter, and logging a `history-cleared` event) or all collected data except the settings, each after a second click that expires after 5 seconds; a full erase also zeroes the badge, and both erase the listening accumulator of the playing track.
- Stack: TypeScript, esbuild, Vitest; no framework and no runtime dependencies.

## Brand Commitments

Name: YT Anti-Repeat. UI in English and Polish, repo documentation in English.

## Evidence on Hand

No marketing materials, data or visual references. Do not invent them.

## Product Principles

- The rule must match what the user actually saw, not what YouTube's DOM suggests.
- By default do not hide content without the user's knowledge: mark it explicitly, restrict only within the configured rule.
- Thresholds are configurable and extensible; until they are settled, treat them as open, not as assumptions.
- TypeScript with an explicit build step to the artifact referenced by `manifest.json`; the artifact stays reviewable and permissions stay minimal.
