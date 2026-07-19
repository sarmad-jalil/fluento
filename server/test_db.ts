import { db } from "./src/db";
import { conversations, messages } from "./src/db/schema";
import { eq, asc } from "drizzle-orm";
async function main() {
  try {
    const conversationId = 1;
    const conversation = await db.query.conversations.findFirst({
      where: eq(conversations.id, conversationId),
      with: {
        user: true,
      },
    });
    console.log("Conversation:", conversation);

    const history = await db.query.messages.findMany({
      where: eq(messages.conversationId, conversationId),
      orderBy: [asc(messages.createdAt)],
      limit: 15,
    });
    console.log("History length:", history.length);
  } catch (e: any) {
    console.error("DB Error:", e.message);
  }
}
main();
