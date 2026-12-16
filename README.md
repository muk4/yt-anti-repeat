# yt-anti-repeat

Browser extension that keeps YouTube's algorithm from playing the same music on repeat. You decide how often the same track may return: a minimum gap and a listening limit within a time window. The first rule is in place: a track whose accumulated furthest watched position reaches the threshold is paused and skipped.

## Behavior

On entering a watch page the extension recognises the track and the source: a tile or "play" click, autoplay, a resume, a restore, or an unknown source. A tile or "play" click always plays. A track heard up to the listening threshold (80% by default) is paused immediately and skipped: the first allowed entry of the queue panel is clicked directly, otherwise the extension clicks "next" and re-evaluates, up to the configured attempt count. When nothing passes, playback stops and the log records `exhausted`. The badge counts skips in the current browser session.

Listening is measured as the furthest reached position divided by the duration, accumulated as the maximum across attempts, with ad segments excluded. The listening history and the event log live in `chrome.storage.local`; the popup edits the master switch, and the remaining repeat rules follow in later tickets.

## Development

Requires Node.js 20+.

```
npm ci
npm run check
npm run format
npm run typecheck
npm test
npm run build
npm run verify
```

`check` runs Biome over TypeScript, JavaScript, JSON and Markdown without writing, `format` applies the same rules with fixes. GitHub Actions runs `check`, `typecheck`, tests, the build and the Brave verification on every push and pull request; the workflow installs Brave on the runner. Locally, `verify` needs a Brave install and uses `BRAVE_PATH` when it lives outside the default locations. It builds the artifact, launches Brave on a separate temporary profile with `extension/dist/` loaded, and checks the popup and settings persistence without touching your profile.

## Installing (Brave)

1. `npm run build`.
2. Open `brave://extensions`.
3. Enable **Developer mode**.
4. **Load unpacked** and pick `extension/dist/`.
5. Open the popup and check the toggle.

## Agent skills

The project is developed with two sets of AI skills:

- [mattpocock/skills](https://github.com/mattpocock/skills) - engineering skills: spec, TDD, review, triage.
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable) - interface design skills: shape, audit, polish.

## Context

The project also serves as a practical check of the DeepSeek V4.1 Flash model's quality.
