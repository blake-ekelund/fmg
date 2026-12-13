import { describe, expect, it } from "vitest";
import { groupChats, openingQuestion, type ChatQuestion } from "@/lib/assistant/sageChats";

const q = (id: string, at: string, more: Partial<ChatQuestion> = {}): ChatQuestion => ({
  id,
  created_at: `2026-12-12T${at}:00Z`,
  user_name: "Blake",
  chat_id: "a",
  outcome: "answered",
  rating: null,
  tool_error_count: 0,
  ...more,
});

describe("groupChats", () => {
  it("puts a chat's questions together, oldest first, newest chat first", () => {
    const chats = groupChats([
      q("3", "10:05"),
      q("9", "11:00", { chat_id: "b" }),
      q("1", "10:00"),
      q("2", "10:02"),
    ]);
    expect(chats.map((c) => c.questions.map((x) => x.id))).toEqual([["9"], ["1", "2", "3"]]);
    expect(chats[1].startedAt).toBe("2026-12-12T10:00:00Z");
    expect(chats[1].lastAt).toBe("2026-12-12T10:05:00Z");
  });

  it("keeps two people apart even with the same chat key, and a question with no key on its own", () => {
    const chats = groupChats([
      q("1", "10:00"),
      q("2", "10:01", { user_name: "Julie" }),
      q("3", "10:02", { chat_id: null }),
      q("4", "10:03", { chat_id: null }),
    ]);
    expect(chats).toHaveLength(4);
  });

  it("takes the worst ending and counts what still needs a look", () => {
    const [chat] = groupChats([
      q("1", "10:00"),
      q("2", "10:01", { outcome: "could_not_help", resolved_at: "2026-12-12T12:00:00Z" }),
      q("3", "10:02", { rating: -1 }),
      q("4", "10:03", { outcome: "error" }),
      q("5", "10:04", { rating: 1 }),
    ]);
    expect(chat.outcome).toBe("error");
    expect(chat.fellShort).toBe(3);
    expect(chat.needsLook).toBe(2);
    expect(chat.up).toBe(1);
    expect(chat.down).toBe(1);
    expect(openingQuestion(chat).id).toBe("3");
  });

  it("adds up real and estimated cost", () => {
    const [chat] = groupChats([
      q("1", "10:00", { cost_usd: "0.41" }),
      q("2", "10:01", { cost_usd: null, cost_est: 0.05 }),
      q("3", "10:02"),
    ]);
    expect(chat.cost).toBeCloseTo(0.46);
    expect(chat.costEstimated).toBeCloseTo(0.05);
    expect(chat.costCounted).toBe(2);
  });

  it("opens an all-good chat at its first question", () => {
    const [chat] = groupChats([q("2", "10:01"), q("1", "10:00")]);
    expect(openingQuestion(chat).id).toBe("1");
  });
});
