# yt-anti-repeat

Brave/Chromium (Manifest V3) extension that keeps YouTube's algorithm from looping the same music by skipping tracks you have already heard according to repeat rules. Current capabilities and limitations are in PRODUCT.md.

## Context

The project is a practical check of the DeepSeek V4.1 Flash model and of two sets of AI skills:

- [mattpocock/skills](https://github.com/mattpocock/skills) - engineering skills: spec, TDD, review, triage.
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable) - interface design skills: shape, audit, polish.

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

CI runs these checks, including the Brave verification, on every push and pull request. Locally, `verify` needs Brave; set `BRAVE_PATH` when it lives outside the default locations. It builds the artifact and drives a temporary profile, so it does not touch your browser profile.

## Installing (Brave)

1. `npm ci`
2. Set `YTAR_EXTENSION_DEPLOY_DIR` to an existing directory, then run `npm run deploy-dev`.
3. Open `brave://extensions`.
4. Enable **Developer mode**.
5. **Load unpacked** and pick `YTAR_EXTENSION_DEPLOY_DIR`.

`deploy-dev` builds the extension and copies it to that directory outside the repository, so the unpacked install survives branch switches. Run it again after every code change.
