# Demo video playbook

How to record and publish a demo for a ticket. The goal is evidence that the extension works on real YouTube, not a marketing video.

## Language

Everything in this playbook and in new demo assets is in English: title cards, captions, file names, config keys, evidence JSON, PR comments and commit messages. The extension UI is localizable in English and Polish through `chrome.i18n`; record with `--lang=en` when the UI language is part of the demo. Existing recordings are not retrofitted; this rule applies to new recordings.

## Principles

- Show the real extension on a real YouTube page. Authored PASS screens, reports and storage dumps are not evidence.
- Keep the browser chrome in frame: the URL bar and the pinned extension icon with the badge.
- Use short captions to label a phase. Do not use captions to claim something the footage does not show.
- Record audio. The pause, the silence and the allowed track must be audible.
- Keep one real-time pass, then add a slow replay for the transition that is too quick to follow.
- Keep it as short as the ticket needs. The length follows the behavior being shown; do not pad it. The audio may start after the title, the loaded browser and the page load.

## Prerequisites

- Windows with Brave, `ffmpeg` on `PATH`, Node.js 20+.
- `npm ci` and `npm run build` in the repo.
- `gh` 2.99 or newer for `gh pr comment --attach`.
- Push access to the repository and a fresh temporary Brave profile. Never use the personal profile.

## Setup

Launch Brave through Playwright. Remove the defaults that disable the ad block updater and mute the audio:

```text
ignoreDefaultArgs:
  --disable-extensions
  --no-sandbox
  --mute-audio
  --disable-component-update
  --disable-background-networking
```

Use a headful window at 1600x1000 at the top left, `--force-device-scale-factor=1`, `--lang=en`, and the unpacked `extension/dist/`.

Prepare the temporary profile before recording:

1. Open `brave://components`, trigger an update, and wait until the Brave Ad Block versions are not `0.0.0.0`. Warm the profile on `youtube.com`.
2. In `Default/Preferences`, pin the extension with `extensions.pinned_extensions = [extensionId]` and `extensions.pinned_by_default = true`. Set `session.restore_on_startup = 5` so a restart does not reopen the previous tabs.
3. In `Local State`, set `brave.p3a.notice_acknowledged = true` and `brave.p3a.enabled = false` to remove the P3A notice infobar (Brave Privacy Preserving Product Analytics).
4. Set the YouTube site Shields to aggressive in `profile.content_settings.exceptions`: `shieldsAds` and `trackers` to `2`, `cosmeticFilteringV2` to `{ "cosmeticFilteringV2": 1 }`, and `braveShields` to `1`.
5. Dismiss the YouTube consent dialog by clicking the localized reject button. Do not rely on a headless browser: it is muted and often does not autoplay.

## Recording

1. Start with a short title card.
2. Show the loaded browser with no video for about 3 seconds. The YouTube home page with the toolbar is enough.
3. Navigate to the video page and let the loading state be visible before the track starts.
4. Start `MediaRecorder` on `video.captureStream()` after playback has started. Save the audio as WebM and stop the recorder after the capture.
5. Create the listening history with real playback: play a few seconds, scrub to about 85 percent, play about 5 seconds more, and then enter the track again as an automatic entry. Do not seed the history through storage for the final recording; the scrub and playback are the evidence.
6. Enter the repeat through a non-gesture path, such as a programmatic queue row click or the player API. A real tile click is a user gesture and must play by design, so it cannot demonstrate the threshold rule.
7. Hold the pause long enough to hear the silence, then hold the first allowed track long enough to hear it play.
8. Capture the window with `PrintWindow` rather than the desktop. Record at 30 frames per second, save `timestamps.txt`, and store the phase times and the storage evidence in JSON.
9. Record the restart in a second window and show the same toolbar with an empty badge.

Probe `#movie_player.ad-showing` during the whole recording. If an ad appears, fix the ad block components or the Shields level and record again; do not hide it in the edit.

## Editing

- Build the video with ffmpeg: title, loaded browser, video page loading, real-time flow, slow replay, badge zoom, restart badge.
- Use a 3x slow replay of the actual transition. Keep the replay muted and label it.
- Crop or pad the bottom of the window to hide YouTube performance warnings. Do not crop out the URL bar or the queue panel.
- Keep captions short and in English. Label loading, scrub, return, skip and the allowed track.
- Align the audio with the live segment. Trim or pad using the recorded offsets. Pad silence for the title, the replay and the stills.
- Output H.264 with AAC audio at 1600x900 and 30 fps. The duration follows the evidence; do not pad it.

## Publishing

Attach the MP4 directly to a PR comment:

```text
gh pr comment <number> --body-file <body.md> --attach <path>/demo.mp4
```

The comment states what the video shows, the evidence (max watched percentage, skip source and target, badge value, `sawAd`), the timing and the review summary when relevant.

Do not use a release asset or a prerelease as a video host. Do not commit the MP4 to the repository. GitHub starts an embedded video muted, so mention that the sound can be enabled.

## Checklist

- [ ] Title card, loaded browser with no video, page loading, then the flow.
- [ ] Browser chrome visible: URL and pinned extension badge.
- [ ] Real scrub with about 5 seconds of playback, history above the threshold and below 100 percent.
- [ ] Pause and skip to the first allowed queue row or a next click.
- [ ] Allowed track playing; badge incremented.
- [ ] Restart shows the same toolbar with an empty badge.
- [ ] No ads; `sawAd: false`.
- [ ] Audio present and aligned; the pause is audible as silence.
- [ ] English captions, title cards, file names, evidence and PR text.
- [ ] MP4 attached with `gh --attach`; no release asset, no repository binary.

## Pitfalls

- Playwright's defaults disable the component updater, so Brave has no ad block lists on a fresh profile.
- Headless Brave is muted and may not autoplay. Use a headful window and remove `--mute-audio`.
- A fresh profile shows the consent dialog and the P3A infobar. Patch `Preferences` and `Local State`, then dismiss consent.
- YouTube changes the queue DOM. Read the playlist index from the row anchor, not from a hardcoded attribute.
- `gh` older than 2.99 has no `--attach`. Update it before publishing.
- A release tag triggers CI and pollutes the Releases page. Attach the video to the comment instead.
- Never capture the desktop. `PrintWindow` renders only the Brave window, even when another app is on top.
- A rule-skipped track must not record listening progress. Stop measurement before the pause.

## Harness

The cleaned harness is a follow-up and will live in `scripts/demo/`:

```text
scripts/demo/
  record.mjs
  capture-window.ps1
  edit.mjs
  config.json
```

It is Windows-only and is not part of CI. Until it lands, the local reference scripts are in `.artifacts/` in the worktree; do not commit raw frames, audio, profiles or the final MP4.
