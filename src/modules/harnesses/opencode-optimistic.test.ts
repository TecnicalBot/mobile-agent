import { describe, expect, it } from "vitest";

import type { SessionMessageInfo } from "@opencode/client";

import {
  isPendingOptimisticSession,
  OPENCODE_PENDING_SESSION_PREFIX,
  optimisticPromptPresentInSnapshot,
  presentOptimisticOpenCodePrompt,
  withPromptAttachments,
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

  it("shows the attachments sent with the pending prompt", () => {
    expect(
      presentOptimisticOpenCodePrompt(
        prompt({ selectedFileIds: ["file_1"] }),
        12,
      ).metadata?.selectedFileIds,
    ).toEqual(["file_1"]);
  });
});

describe("withPromptAttachments", () => {
  const row = (id: string, role: "user" | "assistant", sequence = 1) => ({
    id,
    conversationId: "ses_1",
    role,
    content: "hello harness",
    metadata: null,
    status: "completed" as const,
    error: null,
    sequence,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
  });

  it("restores attachments on a user row that dropped the prompt metadata", () => {
    const [patched] = withPromptAttachments(
      [row("user_1", "user")],
      new Map([["user_1", ["file_1", "file_2"]]]),
    );

    expect(patched.metadata?.selectedFileIds).toEqual(["file_1", "file_2"]);
  });

  it("keeps the metadata the host did echo", () => {
    const original = {
      ...row("user_1", "user"),
      metadata: { selectedFileIds: ["host_file"] },
    };
    const [patched] = withPromptAttachments(
      [original],
      new Map([["user_1", ["file_1"]]]),
    );

    expect(patched).toBe(original);
  });

  it("returns the same array and rows when nothing needs patching", () => {
    const messages = [row("user_1", "user"), row("asst_1", "assistant", 2)];
    expect(withPromptAttachments(messages, new Map())).toBe(messages);
    expect(
      withPromptAttachments(messages, new Map([["user_2", ["file_1"]]])),
    ).toBe(messages);
  });

  it("keeps row identity across repeated presentations", () => {
    const attachments = new Map([["user_1", ["file_1"]]]);
    const first = withPromptAttachments([row("user_1", "user")], attachments)[0];
    const second = withPromptAttachments([row("user_1", "user")], attachments)[0];

    expect(second).toBe(first);
  });
});
