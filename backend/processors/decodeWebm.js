// processors/decodeWebm.js
const fs = require("fs");
const path = require("path");
const ffmpeg = require("fluent-ffmpeg");
const ffmpegPath = require("ffmpeg-static");

// configure ffmpeg binary
ffmpeg.setFfmpegPath(ffmpegPath);

/**
 * Converts base64 webm audio → PCM 16k mono wav chunk.
 * Returns full path of the generated WAV file.
 */
async function decodeWebmBase64(base64Data, seq) {
  return new Promise((resolve, reject) => {
    const buffer = Buffer.from(base64Data, "base64");

    const inputPath = path.join(__dirname, `temp_${seq}.webm`);
    const outputPath = path.join(__dirname, `pcm_${seq}.wav`);

    // write webm chunk
    fs.writeFileSync(inputPath, buffer);

    // ffmpeg conversion
    ffmpeg(inputPath)
      .audioCodec("pcm_s16le")
      .audioChannels(1)
      .audioFrequency(16000)
      .format("wav")
      .on("end", () => {
        // cleanup input
        fs.unlinkSync(inputPath);
        resolve(outputPath);
      })
      .on("error", (err) => {
        console.error("FFmpeg error:", err);
        reject(err);
      })
      .save(outputPath);
  });
}

module.exports = { decodeWebmBase64 };
