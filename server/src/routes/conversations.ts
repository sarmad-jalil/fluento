import { Router } from "express";
import { db } from "../db";
import { conversations, users, messages } from "../db/schema";
import { eq, desc, asc } from "drizzle-orm";

export const conversationsRouter = Router();

conversationsRouter.get("/", async (req, res) => {
  try {
    const userId = 1; // hardcoded for MVP
    const userConversations = await db.query.conversations.findMany({
      where: eq(conversations.userId, userId),
      orderBy: [desc(conversations.createdAt)],
    });
    res.json(userConversations);
  } catch (error) {
    res.status(500).json({ error: "Failed to fetch conversations" });
  }
});

conversationsRouter.get("/:id/messages", async (req, res) => {
  try {
    const conversationId = req.params.id;
    const history = await db.query.messages.findMany({
      where: eq(messages.conversationId, conversationId),
      orderBy: [asc(messages.createdAt)],
    });
    res.json(history);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to fetch messages" });
  }
});

conversationsRouter.post("/", async (req, res) => {
  try {
    const userId = 1; // hardcoded for MVP
    const { title, targetLang } = req.body;
    
    // If targetLang is provided, update the user's target language
    if (targetLang) {
      await db.update(users).set({ targetLang }).where(eq(users.id, userId));
    }

    const [newConversation] = await db.insert(conversations).values({
      userId,
      title: title || `${targetLang || 'New'} Practice`,
      targetLang: targetLang || null,
    }).returning();
    
    res.json(newConversation);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to create conversation" });
  }
});

conversationsRouter.delete("/:id", async (req, res) => {
  try {
    const conversationId = req.params.id;
    
    // Delete messages first to avoid foreign key constraint errors
    await db.delete(messages).where(eq(messages.conversationId, conversationId));
    
    // Then delete the conversation
    await db.delete(conversations).where(eq(conversations.id, conversationId));
    
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Failed to delete conversation" });
  }
});
