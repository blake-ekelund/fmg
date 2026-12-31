import { expect, it, vi } from "vitest";
import { streamHelpAnswer } from "@/lib/assistant/helpAgent";

const { stream } = vi.hoisted(() => ({ stream: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { stream }; } }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: {} }));
vi.mock("@/lib/assistant/brain", () => ({ brainReference: async () => "" }));
vi.mock("@/lib/assistant/toolRules", () => ({ withToolRules: async (tools: unknown) => tools }));

it("keeps the authenticated speaker outside shared Sage prompt caches across two same-role sessions", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "fixture");
  try {
    stream.mockImplementation(() => ({
      async *[Symbol.asyncIterator]() {
        yield { type: "content_block_delta", delta: { type: "text_delta", text: "OK" } };
      },
      finalMessage: async () => ({ stop_reason: "end_turn", content: [] }),
    }));
    for (const firstName of ["PersonOne", "PersonTwo"]) {
      const ctx = { direct: true, role: "admin" as const, firstName, userId: "id-" + firstName,
        authorization: "secret-token", origin: "https://example.test" };
      const events = [];
      for await (const e of streamHelpAnswer(ctx, "/chat", [{ role: "user", content: "Who am I?" }])) events.push(e);
      expect(events).toContainEqual({ t: "text", v: "OK" });
      const payload = stream.mock.calls.at(-1)![0];
      expect(payload.system.at(-1).text).toContain(JSON.stringify(firstName));
      expect(payload.system.at(-1).cache_control).toBeUndefined();
      expect(JSON.stringify(payload.system.slice(0, -1))).not.toMatch(/PersonOne|PersonTwo/);
      expect(JSON.stringify(payload)).not.toContain("secret-token");
      expect(JSON.stringify(payload)).not.toContain(firstName === "PersonOne" ? "PersonTwo" : "PersonOne");
      expect(JSON.stringify(payload.tools)).toContain("email_campaign_exceptions");
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
