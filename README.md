# yt-anti-repeat

Browser extension that keeps YouTube's algorithm from playing the same music on repeat. You decide how often the same track may return: a minimum gap and a listening limit within a time window.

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

`check` runs Biome over TypeScript, JavaScript, JSON and Markdown without writing, `format` applies the same rules with fixes. GitHub Actions runs `check`, `typecheck`, tests, the build and the Brave verification on every push and pull request; the workflow installs Brave on the runner. Locally, `verify` needs a Brave install and uses `BRAVE_PATH` when it lives outside the default locations.

## Agent skills

The project is developed with two sets of AI skills:

- [mattpocock/skills](https://github.com/mattpocock/skills) - engineering skills: spec, TDD, review, triage.
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable) - interface design skills: shape, audit, polish.

## Context

The project also serves as a practical check of the DeepSeek V4.1 Flash model's quality.
