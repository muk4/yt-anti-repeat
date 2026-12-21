# YT Anti-Repeat

Brave/Chromium (Manifest V3) extension that keeps YouTube's algorithm from looping the same music by skipping tracks you have already heard according to repeat rules.

## Context

The project is a practical check of the DeepSeek V4.1 Flash model and of two sets of AI skills:

- [mattpocock/skills](https://github.com/mattpocock/skills) - engineering skills: spec, TDD, review, triage.
- [pbakaus/impeccable](https://github.com/pbakaus/impeccable) - interface design skills: shape, audit, polish.

## Screenshots

| Now                                                    | Rules                                                    |
| ------------------------------------------------------ | -------------------------------------------------------- |
| ![Now tab](docs/screenshots/screenshot-1-1280x800.png) | ![Rules tab](docs/screenshots/screenshot-2-1280x800.png) |

| History decisions                                                                | Track statistics                                                                 |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| ![History tab with recent decisions](docs/screenshots/screenshot-3-1280x800.png) | ![History tab with track statistics](docs/screenshots/screenshot-4-1280x800.png) |

![Data tab](docs/screenshots/screenshot-5-1280x800.png)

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
