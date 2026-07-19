import { Router } from "express";
import multer from "multer";
import Groq from "groq-sdk";
import { Readable } from "stream";
import fs from "fs";
import path from "path";
import os from "os";

export const sttRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 } // 25MB limit
});

// Whisper takes ISO-639-1 codes. Without a hint it guesses from the audio and
// often reads a beginner's accented speech as English.
const LANG_CODES: Record<string, string> = {
  English: "en",
  Spanish: "es",
  French: "fr",
  German: "de",
  Italian: "it",
  Japanese: "ja",
};

sttRouter.post("/", upload.single("audio"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No audio file provided" });
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "GROQ_API_KEY not configured" });
    }

    const groq = new Groq({ apiKey });

    // Whisper infers the container from the file extension, so keep the one the
    // client actually recorded rather than assuming webm.
    const ext = path.extname(req.file.originalname || "").toLowerCase() || ".webm";

    // Write buffer to a temp file since Groq SDK needs a file stream
    const tempPath = path.join(os.tmpdir(), `stt-${Date.now()}${ext}`);
    fs.writeFileSync(tempPath, req.file.buffer);

    try {
      const language = LANG_CODES[req.body?.language as string];

      const transcription = await groq.audio.transcriptions.create({
        file: fs.createReadStream(tempPath),
        model: "whisper-large-v3-turbo",
        response_format: "json",
        ...(language ? { language } : {}),
      });

      res.json({ text: transcription.text });
    } finally {
      // Clean up temp file
      fs.unlinkSync(tempPath);
    }
  } catch (error) {
    console.error("STT Error:", error);
    res.status(500).json({ error: "Failed to transcribe audio" });
  }
});
