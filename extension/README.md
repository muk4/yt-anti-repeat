# YT Anti-Repeat

Browser extension for Brave (Chromium, Manifest V3) that will skip tracks you have already heard on YouTube radio.

## Building

Requires Node.js 20+.

```
npm install
npm run build
```

The artifact lands in `extension/dist/` and that directory is what the browser loads.

## Tests

```
npm test
npm run typecheck
```

## Browser verification

```
npm run verify
```

Builds the artifact and launches Brave on a separate temporary profile with `extension/dist/` loaded, then checks the service worker, popup, toggle, settings persistence and survival across a browser restart. It does not touch the user's profile.

## Installing (Brave)

1. `npm run build`.
2. Open `brave://extensions`.
3. Enable **Developer mode**.
4. **Load unpacked** and pick `extension/dist/`.
5. Open the popup and check the toggle.
