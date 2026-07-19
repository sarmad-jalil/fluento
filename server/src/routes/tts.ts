import { Router } from "express";
import { GoogleGenAI } from "@google/genai";

export const ttsRouter = Router();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY ?? "" });

const TTS_MODEL = "gemini-2.5-flash-preview-tts";
const SAMPLE_RATE = 24000;
const DEFAULT_VOICE = "Kore";

// Gemini's prebuilt voices are language-agnostic — the spoken language follows
// the text itself, so the map only picks a timbre per language.
const VOICE_MAP: Record<string, string> = {
  English: "Kore",
  Spanish: "Kore",
  French: "Puck",
  German: "Kore",
  Italian: "Puck",
  Japanese: "Kore",
};

// Gemini TTS returns headerless 16-bit mono PCM; browsers need a RIFF header.
function pcmToWav(pcm: Buffer, sampleRate = SAMPLE_RATE): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // format = PCM
  header.writeUInt16LE(1, 22); // channels = mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

ttsRouter.post("/", async (req, res) => {
  try {
    const { text, language } = req.body;

    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ error: "No text provided" });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: "GEMINI_API_KEY not configured" });
    }

    const lang = typeof language === "string" && VOICE_MAP[language] ? language : "English";
    const voice = VOICE_MAP[lang] ?? DEFAULT_VOICE;

    // Without an explicit read-aloud instruction the model sometimes replies with
    // text instead of speech, which the TTS endpoint rejects with a 400.
    const prompt =
      `Read the following ${lang} text aloud, naturally and clearly. ` +
      `Output only speech, do not add any commentary:\n\n${text}`;

    const response = await ai.models.generateContent({
      model: TTS_MODEL,
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
        },
      },
    });

    const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!audioData) {
      console.error("TTS: model returned no audio", JSON.stringify(response).slice(0, 300));
      return res.status(502).json({ error: "TTS returned no audio" });
    }

    const wav = pcmToWav(Buffer.from(audioData, "base64"));

    res.set({
      "Content-Type": "audio/wav",
      "Content-Length": wav.length.toString(),
    });
    res.send(wav);
  } catch (error: any) {
    console.error("TTS Error:", error);
    // Gemini's TTS preview models have tight free-tier rate limits; surface that
    // distinctly so the client can tell the user to retry rather than fail silently.
    if (error?.status === 429) {
      return res.status(429).json({ error: "TTS rate limit reached. Please try again in a moment." });
    }
    res.status(500).json({ error: "Failed to generate speech" });
  }
});
