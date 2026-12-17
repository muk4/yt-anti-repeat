# Demo video playbook

How to record and publish a demo for a ticket. The goal is evidence that the extension works on real YouTube, not a marketing video.

## Language

Everything in this playbook and in new demo assets is in English: title cards, captions, file names, config keys, evidence JSON, PR comments and commit messages. The extension UI is localizable in English and Polish through `chrome.i18n`; record with `--lang=en` when the UI language is part of the demo. Existing recordings are not retrofitted; this rule applies to new recordings.

## Principles

- Show the real extension on a real YouTube page. Authored PASS screens, reports and storage dumps are not evidence.
- Keep the browser chrome in frame: the URL bar and the pinned extension icon with the badge.
- Use short captions to label a phase; the footage is the evidence.
- Record audio. The pause, the silence and the allowed track must be audible.
- Keep one real-time pass, then add a slow replay for the transition that is too quick to follow.
- Keep it as short as the ticket needs. The length follows the behavior being shown. The audio may start after the title, the loaded browser and the page load.
- If recording uncovers something that took significant time and would help the next recording, update this playbook with the finding.

## Prerequisites

- Windows with Brave, `ffmpeg` on `PATH`, Node.js 20+.
- `npm ci` and `npm run build` in the repo.
- `gh` 2.99 or newer for `gh pr comment --attach`.
- Push access to the repository and a fresh temporary Brave profile. Never use the personal profile.

## Setup

Prepare a temporary profile with `createDemoProfile` and `prepareDemoProfile` from `scripts/demo/brave-demo.mjs`. The preparation launches a hidden Brave, downloads the Brave Ad Block components, warms the profile on `youtube.com`, pins the extension, disables the P3A notice and sets the YouTube Shields to aggressive.

`launchDemoBrave` then opens the headful window at 1600x1000 at the top left with `--force-device-scale-factor=1`, `--autoplay-policy=no-user-gesture-required`, `--lang=en` and the unpacked `extension/dist/`, and removes the Playwright defaults that disable the ad block updater and mute the audio.

Dismiss the YouTube consent dialog with `dismissYoutubeConsent` before recording. Close any extra pages in `browserContext.pages()` and call `page.bringToFront()` before `startWindowCapture`: the prepared profile uses restore-on-startup, so a fresh launch can leave a restored `about:blank` tab in front while the controlled YouTube tab plays in the background.

## Recording

1. Start with a short title card.
2. Show the loaded browser with no video for about 3 seconds. The YouTube home page with the toolbar is enough.
3. Navigate to the video page and let the loading state be visible before the track starts.
4. Start the audio with `startAudioCapture` close to the target playback start (after playback has started, or when the allowed track's play decision is logged before its picture plays) and stop it with `stopAudioCapture` after the capture.
5. For the threshold demo, create the listening history with real playback: play a few seconds, scrub to about 85 percent, play about 5 seconds more, and then enter the track again as an automatic entry. The scrub and playback are the evidence, not seeded storage.
6. Enter the repeat through a non-gesture path, such as a programmatic queue row click or the player API. A real tile click is a user gesture and must play by design, so it cannot demonstrate the threshold rule. The queue index comes from the row anchor, not from a hardcoded attribute.
7. Hold the pause long enough to hear the silence, then hold the first allowed track long enough to hear it play.
8. Capture the window with `startWindowCapture` and `stopWindowCapture`, targeting 30 frames per second. Turn `timestamps.txt` into the ffconcat list with `writeFrameTimeline` and store the phase times and the storage evidence in JSON.
9. Record the restart in a second window and show the same toolbar with an empty badge.

Probe `#movie_player.ad-showing` during the whole recording with `createAdProbe`. If an ad appears, fix the ad block components or the Shields level and record again.

## Deterministic setup

- Use a repeatable source whose contents and order do not change between loads or interactions. Put the scenario in `.artifacts/` and reset extension storage between takes.
- Prepare the complete relevant state (bans and settings included) through the extension storage contract (`chrome.storage.local.set`, `chrome.storage.session.clear`) and reload the target page so content scripts start from it. Clear `eventLog`, listening history and session state for each take.
- Poll storage through the extension service worker (`worker.evaluate`) instead of opening the popup or switching tabs; the controlled page must stay in front for the window capture.
- Choose settings and data that expose the target branch without a race. For example, on a rescue demo use a fixed public playlist, ban its queued tracks, keep one allowed candidate outside the playlist and set `maxSkipAttempts: 1` so one `next` click reaches rescue; let the extension choose the related candidate and read the resulting `skip` event. For an exhaustion demo ban every related candidate too and verify the pause and the `exhausted` event's candidate count.

## Editing

- Build the video with ffmpeg: title, loaded browser, video page loading, real-time flow, slow replay, badge zoom, restart badge.
- Use a 3x slow replay of the actual transition. Keep the replay muted and label it as muted in its caption.
- Crop or pad the bottom of the window to hide YouTube performance warnings; keep the URL bar and the queue panel visible.
- Keep captions short and in English. Label loading, scrub, return, skip and the allowed track.
- Align audio with the live segment using the capture start from `started.txt` as zero, not the time after the first frame is ready. Follow Recording step 4 for when to start capture and do not capture audio across blocked SPA navigations. Pad leading silence with `adelay` and `apad` so every segment's audio stream starts at 0; never give audio a later stream start with `-itsoffset` before `concat -c copy`, because it writes an edit list that makes players start the music early. If needed, skip the first few hundred milliseconds of audio and add the same amount to `adelay` so sound starts only after the first playing frame is visible. A `MediaRecorder` WebM carries no duration metadata, so read the length from the offsets, not from the container.
- Concatenate the final segments with the concat filter and re-encode (`concat=n=<number of inputs>:v=1:a=1`) instead of stream copying. Verify the final MP4 by decoding its audio to WAV and checking RMS per second together with `silencedetect`; filters can hide an edit list that players obey.
- Output H.264 with AAC audio at 1600x900 and 30 fps. The duration follows the evidence. The captured 1600x1000 window crops with `crop=1600:900:0:0,fps=30`; put caption text in files and use `textfile=` in `drawtext` to avoid filter quoting issues.
- `frames.txt` is relative to its own directory and goes straight into `ffmpeg -f concat -safe 0 -i <capture>/frames.txt`. `started.txt` carries the capture start in Unix milliseconds on the same clock as `timestamps.txt`; use it as zero when aligning audio and phases.

## Publishing

Attach the MP4 directly to a PR comment:

```text
gh pr comment <number> --body-file <body.md> --attach <path>/demo.mp4
```

The comment states what the video shows, the evidence (max watched percentage, skip source and target, badge value, `sawAd`), the timing and the review summary when relevant.

The MP4 and raw captures stay out of the repository. GitHub starts an embedded video muted, so mention that the sound can be enabled.

## Checklist

- [ ] Title card, loaded browser with no video, page loading, then the flow.
- [ ] Browser chrome visible: URL and pinned extension badge.
- [ ] The ticket's precondition is visible through real actions; for the threshold demo, a scrub with about 5 seconds of playback and history above the threshold.
- [ ] Pause and skip to the first allowed queue row or a next click.
- [ ] Allowed track playing; badge incremented.
- [ ] Restart shows the same toolbar with an empty badge.
- [ ] No ads; `sawAd: false`.
- [ ] Audio present and aligned; the pause is audible as silence.
- [ ] English captions, title cards, file names, evidence and PR text.
- [ ] MP4 attached with `gh --attach`.

## Harness

The reusable pieces live in `scripts/demo/`:

```text
scripts/demo/
  brave-demo.mjs       temporary profile, ad block components, aggressive Shields, pinned icon, launch
  capture-window.ps1   PrintWindow loop over one window of one process
  window-capture.mjs   starts and stops the loop, builds the ffconcat timeline from timestamps.txt
  audio-capture.mjs    MediaRecorder over video.captureStream(), saved as WebM
  youtube.mjs          consent dismissal, playback wait, ad probe
```

The scenario belongs to the ticket and is not committed; put it in `.artifacts/`, which is gitignored. It imports the pieces and keeps only the ticket's page, actions and evidence:

```js
import { createDemoProfile, launchDemoBrave, prepareDemoProfile } from "../scripts/demo/brave-demo.mjs";
import { startAudioCapture, stopAudioCapture } from "../scripts/demo/audio-capture.mjs";
import { startWindowCapture, stopWindowCapture, writeFrameTimeline } from "../scripts/demo/window-capture.mjs";
import { createAdProbe, dismissYoutubeConsent, waitForPlayback } from "../scripts/demo/youtube.mjs";

const profileDir = await createDemoProfile();
await prepareDemoProfile({ profileDir });
const browserContext = await launchDemoBrave({ profileDir });
const page = browserContext.pages()[0] ?? (await browserContext.newPage());
await page.goto("https://www.youtube.com/");
await dismissYoutubeConsent(page);

const capture = await startWindowCapture({ outputDir: "capture/live" });
const adProbe = createAdProbe(page);

await page.goto(ticketUrl);
await waitForPlayback(page);
const audio = await startAudioCapture(page);
await ticketActions(page);

adProbe.stop();
await stopAudioCapture(page, audio, "capture/live/audio.webm");
await stopWindowCapture(capture, "capture/live");
await writeFrameTimeline("capture/live");
await browserContext.close();
```

The ffconcat durations come from the real capture times, so a frame the capture loop misses does not shift the audio, and the encode at 30 fps only duplicates frames where the capture was slower.

The harness needs Windows, Brave, ffmpeg and real YouTube, so it stays out of CI.
