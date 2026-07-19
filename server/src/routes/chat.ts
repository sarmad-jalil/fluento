import { Router } from "express";
import { z } from "zod";
import { db } from "../db";
import { messages, conversations, users } from "../db/schema";
import { eq, asc } from "drizzle-orm";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export const chatRouter = Router();

const chatSchema = z.object({
  conversationId: z.string().uuid(),
  message: z.string().min(1).max(1000),
});

const responseSchema = z.object({
  reply: z.string(),
  hasMistake: z.boolean(),
  corrected: z.string().nullable(),
  explanation: z.string().nullable(),
  newTitle: z.string().optional(),
});

chatRouter.post("/", async (req, res) => {
  try {
    const { conversationId, message: userMessageText } = chatSchema.parse(req.body);

    // Fetch conversation and user (for context)
    const conversation = await db.query.conversations.findFirst({
      where: eq(conversations.id, conversationId),
      with: {
        user: true,
      },
    });

    if (!conversation) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    const user = conversation.user;

    // Fetch last N messages
    const history = await db.query.messages.findMany({
      where: eq(messages.conversationId, conversationId),
      orderBy: [asc(messages.createdAt)],
      limit: 15,
    });

    // Save user message to DB
    await db.insert(messages).values({
      conversationId,
      role: "user",
      content: userMessageText,
    });

    // Build system prompt
    let systemPrompt = `You are a helpful AI language tutor. 
The user's native language is ${user.nativeLang || "English"}.
They are learning ${user.targetLang || "Spanish"}.
Their current level is ${user.level || "beginner"}.
Their goal is: ${user.goal || "casual conversation"}.

You MUST respond with a valid JSON object ONLY. Do not use Markdown backticks. 
Format:
{
  "reply": "Your response in the target language to continue the conversation.",
  "hasMistake": boolean, // true if they made a grammar/vocabulary mistake
  "corrected": "The corrected version of their message (null if no mistake)",
  "explanation": "Brief explanation of the mistake (null if no mistake)"`;

    if (history.length === 0) {
      systemPrompt += `,\n  "newTitle": "A short 2-4 word title summarizing this new conversation topic based on the user's first message."`;
    }
    
    systemPrompt += `\n}`;

    let aiResponse;
    try {
      const chatHistory = history.map((msg) => ({
        role: msg.role === "user" ? "user" : "model",
        parts: [{ text: msg.content }],
      }));
      
      const chat = ai.chats.create({
          model: 'gemini-2.5-flash',
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: "application/json",
          }
      });
      
      // we need to set history? With the new @google/genai SDK, chat history is passed or we just use ai.models.generateContent with history.
      // Wait, let's use generateContent for simplicity
      const contents = [
        ...chatHistory,
        { role: "user", parts: [{ text: userMessageText }] }
      ];

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: contents,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: "application/json",
        },
      });

      aiResponse = response.text;
    } catch (apiError) {
      console.error("AI API Error:", apiError);
      return res.status(500).json({ error: "Failed to generate AI response" });
    }

    let parsedResponse;
    try {
      if (!aiResponse) throw new Error("Empty AI response");
      parsedResponse = responseSchema.parse(JSON.parse(aiResponse));
    } catch (parseError) {
      console.error("Failed to parse AI response as JSON:", aiResponse);
      // Fallback
      parsedResponse = {
        reply: aiResponse || "Sorry, I had trouble processing that.",
        hasMistake: false,
        corrected: null,
        explanation: null,
      };
    }

    // Save AI message to DB
    await db.insert(messages).values({
      conversationId,
      role: "assistant",
      content: parsedResponse.reply,
      correctionJson: {
        hasMistake: parsedResponse.hasMistake,
        corrected: parsedResponse.corrected,
        explanation: parsedResponse.explanation,
      },
    });

    if (parsedResponse.newTitle) {
      await db.update(conversations)
        .set({ title: parsedResponse.newTitle })
        .where(eq(conversations.id, conversationId));
    }

    res.json(parsedResponse);
  } catch (error) {
    console.error(error);
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: error.errors });
    } else {
      res.status(500).json({ error: "Internal server error", details: error instanceof Error ? error.message : String(error) });
    }
  }
});
