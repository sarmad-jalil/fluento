import { db } from "./index";
import { users, conversations } from "./schema";

async function main() {
  const [user] = await db.insert(users).values({
    email: "test@example.com",
    passwordHash: "dummy",
    nativeLang: "English",
    targetLang: "Spanish",
    level: "beginner",
    goal: "casual conversation",
  }).returning();

  const [conversation] = await db.insert(conversations).values({
    userId: user.id,
    title: "First Chat",
  }).returning();

  console.log("Seeded database.");
  console.log("User ID:", user.id);
  console.log("Conversation ID:", conversation.id);
  
  process.exit(0);
}

main().catch(console.error);
