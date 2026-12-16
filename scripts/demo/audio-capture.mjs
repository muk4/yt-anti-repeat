import { writeFile } from "node:fs/promises";

const audioChunkBinding = "__demoAudioChunk";
const recorderGlobal = "__demoAudioRecorder";
const stopSettleMs = 300;

export const startAudioCapture = async (page) => {
  const chunks = [];

  await page.context().exposeBinding(audioChunkBinding, (_source, hexChunk) => {
    chunks.push(hexChunk);
  });

  await page.evaluate(
    (globals) => {
      const video = document.querySelector("video");

      if (!video) {
        throw new Error("The page has no video element to capture audio from");
      }

      video.muted = false;
      video.volume = 1;

      const stream = new MediaStream(video.captureStream().getAudioTracks());
      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
      window[globals.recorder] = recorder;
      recorder.ondataavailable = (event) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const bytes = new Uint8Array(reader.result);
          let hexChunk = "";

          for (const byte of bytes) {
            hexChunk += byte.toString(16).padStart(2, "0");
          }

          window[globals.chunkBinding](hexChunk);
        };
        reader.readAsArrayBuffer(event.data);
      };
      recorder.start(250);
    },
    { chunkBinding: audioChunkBinding, recorder: recorderGlobal },
  );

  return { chunks, startedAt: Date.now() };
};

export const stopAudioCapture = async (page, capture, outputPath) => {
  await page.evaluate(
    (recorderName) =>
      new Promise((resolve) => {
        const recorder = window[recorderName];

        if (!recorder) {
          resolve();
          return;
        }

        recorder.onstop = resolve;
        recorder.stop();
      }),
    recorderGlobal,
  );

  await page.waitForTimeout(stopSettleMs);

  if (capture.chunks.length === 0) {
    throw new Error("No audio was captured");
  }

  await writeFile(outputPath, Buffer.from(capture.chunks.join(""), "hex"));

  return outputPath;
};
