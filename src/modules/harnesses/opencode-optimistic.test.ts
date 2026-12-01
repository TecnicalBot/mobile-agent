import { describe, expect, it } from "vitest";

import type { SessionMessageInfo } from "@opencode/client";

import {
  isPendingOptimisticSession,
  OPENCODE_PENDING_SESSION_PREFIX,
  optimisticPromptPresentInSnapshot,
  presentOptimisticOpenCodePrompt,
  type OptimisticOpenCodePrompt,
} from "@/modules/harnesses/opencode-optimistic";

const prompt = (
  overrides: Partial<OptimisticOpenCodePrompt> = {},
): OptimisticOpenCodePrompt => ({
  sessionID: "ses_1",
  provisionalID: "optimistic:1",
  userID: null,
  previousMessageID: null,
  content: "hello harness",
  createdAt: Date.parse("2026-12-01T10:00:00.000Z"),
  submittedAt: 1,
  ...overrides,
});

const user = (id: string, text: string): SessionMessageInfo =>
  ({
    id,
    type: "user",
    text,
    time: { created: 1 },
  }) as SessionMessageInfo;

const assistant = (id: string): SessionMessageInfo =>
  ({
    id,
    type: "assistant",
    text: "",
    content: [],
    time: { created: 2 },
  }) as unknown as SessionMessageInfo;

describe("optimisticPromptPresentInSnapshot", () => {
  it("matches the real user-message id once the host returns it", () => {
    expect(
      optimisticPromptPresentInSnapshot(
        [user("user_2", "rewritten by host")],
        prompt({ userID: "user_2" }),
      ),
    ).toBe(true);
  });

  it("matches the first user row after the previous message", () => {
    expect(
      optimisticPromptPresentInSnapshot(
        [user("user_1", "earlier"), assistant("asst_1"), user("user_2", "hello harness")],
        prompt({ previousMessageID: "asst_1" }),
      ),
    ).toBe(true);
  });

  it("matches by content when the prompt id differs from the stored id", () => {
    expect(
      optimisticPromptPresentInSnapshot(
        [user("user_1", "earlier"), user("user_2", "hello harness")],
        prompt({ userID: "inbox_9", previousMessageID: "user_1" }),
      ),
    ).toBe(true);
  });

  it("does not match an identical older message before the anchor", () => {
    expect(
      optimisticPromptPresentInSnapshot(
        [user("user_1", "hello harness"), assistant("asst_1"), user("user_2", "next")],
        prompt({ previousMessageID: "asst_1" }),
      ),
    ).toBe(false);
  });

  it("matches the newest user row for a fresh session", () => {
    expect(
      optimisticPromptPresentInSnapshot(
        [user("user_1", "hello harness")],
        prompt(),
      ),
    ).toBe(true);
  });

  it("stays hidden until a matching row arrives", () => {
    expect(
      optimisticPromptPresentInSnapshot(
        [user("user_1", "earlier"), assistant("asst_1")],
        prompt({ previousMessageID: "asst_1" }),
      ),
    ).toBe(false);
  });

  it("never matches an empty file-only draft before the host names its row", () => {
    // A file-only prompt briefly has no text. The previous user row must not be
    // mistaken for the prompt that was just submitted.
    expect(
      optimisticPromptPresentInSnapshot(
        [user("user_1", "earlier")],
        prompt({ content: "", previousMessageID: null }),
      ),
    ).toBe(false);
  });
});

describe("pending optimistic session ids", () => {
  it("recognizes the placeholder used until session.create returns", () => {
    expect(
      isPendingOptimisticSession(`${OPENCODE_PENDING_SESSION_PREFIX}abc`),
    ).toBe(true);
    expect(isPendingOptimisticSession("ses_real")).toBe(false);
  });
});

describe("presentOptimisticOpenCodePrompt", () => {
  it("presents the pending draft as a completed user bubble", () => {
    const message = presentOptimisticOpenCodePrompt(prompt(), 12);

    expect(message).toMatchObject({
      id: "optimistic:1",
      conversationId: "ses_1",
      role: "user",
      content: "hello harness",
      status: "completed",
      sequence: 12,
      error: null,
    });
  });

  it("switches to the real id once it is known", () => {
    expect(
      presentOptimisticOpenCodePrompt(prompt({ userID: "user_7" }), 12).id,
    ).toBe("user_7");
  });
});
