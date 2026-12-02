import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { parsePluginManifest } from "../manifest";
import { runPluginSetup } from "../sandbox";
import type { PluginHostContext, PluginHooks } from "../types";

const SOURCE = readFileSync(
  new URL("../../../../catalog/plugins/google-forms.js", import.meta.url),
  "utf8",
);

const DEFAULT_SECRETS = {
  GOOGLE_APPS_SCRIPT_TOKEN: "test-token",
  GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/test/exec",
};

const CREATED_FORM = {
  id: "form-id",
  title: "Feedback",
  editUrl: "https://docs.google.com/forms/d/form-id/edit",
  responderUrl: "https://docs.google.com/forms/d/e/form-id/viewform",
  published: true,
};

function createContext(options?: {
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  secrets?: Record<string, string>;
}) {
  const secrets = new Map(Object.entries(options?.secrets ?? DEFAULT_SECRETS));
  const fetchMock = vi.fn(
    options?.fetchImpl ??
      (async () =>
        new Response(JSON.stringify({ ok: true, form: CREATED_FORM }), {
          headers: { "content-type": "application/json" },
          status: 200,
        })),
  );

  const context = {
    ai: { generate: vi.fn(async () => "unused") },
    emit: vi.fn(),
    fetch: fetchMock,
    log: vi.fn(),
    secrets: {
      delete: vi.fn(async (key: string) => {
        secrets.delete(key);
      }),
      get: vi.fn(async (key: string) => secrets.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => {
        secrets.set(key, value);
      }),
    },
    storage: {
      delete: vi.fn(async () => {}),
      get: vi.fn(async () => null),
      set: vi.fn(async () => {}),
    },
  } as unknown as PluginHostContext;

  return { context, fetchMock };
}

async function loadHooks(context: PluginHostContext): Promise<PluginHooks> {
  const result = await runPluginSetup({
    context,
    id: "plugin/google-forms",
    source: SOURCE,
  });

  if (!result.ok) throw new Error(result.error);
  return result.plugin.hooks;
}

function execute(
  tool: NonNullable<PluginHooks["tool"]>[string],
  input: Record<string, unknown>,
) {
  return tool.execute(input, {
    abortSignal: new AbortController().signal,
  });
}

describe("google-forms plugin manifest and catalog", () => {
  it("has a valid manifest", () => {
    const parsed = parsePluginManifest(SOURCE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.manifest).toMatchObject({
      author: "TecnicalBot",
      name: "google-forms",
      version: "1.0.0",
    });
  });

  it("is published in the plugin catalog", () => {
    const catalog = JSON.parse(
      readFileSync(
        new URL("../../../../catalog/plugins.json", import.meta.url),
        "utf8",
      ),
    );

    expect(catalog.plugins).toEqual([
      expect.objectContaining({
        id: "google-forms",
        label: "Google Forms",
        url: expect.stringContaining(
          "/catalog/plugins/google-forms.js",
        ),
      }),
    ]);
  });
});

describe("google-forms plugin tools and actions", () => {
  it("creates a form through the Apps Script bridge", async () => {
    const { context, fetchMock } = createContext();
    const hooks = await loadHooks(context);
    const tool = hooks.tool?.createGoogleForm;

    expect(tool).toBeDefined();

    const result = await execute(tool!, {
      title: "Feedback",
      description: "Tell us what you think",
      questions: [
        { title: "Name", type: "short_text", required: true },
        {
          title: "Rating",
          type: "rating",
          ratingScaleLevel: 7,
          ratingIcon: "HEART",
        },
        {
          title: "Pick one",
          type: "multiple_choice",
          options: ["A", "B", "A"],
        },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(DEFAULT_SECRETS.GOOGLE_APPS_SCRIPT_URL);
    expect(init).toMatchObject({
      headers: { "content-type": "text/plain;charset=utf-8" },
      method: "POST",
    });

    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      action: "createForm",
      token: "test-token",
      form: {
        description: "Tell us what you think",
        publish: true,
        questions: [
          { required: true, title: "Name", type: "short_text" },
          {
            ratingIcon: "HEART",
            ratingScaleLevel: 7,
            title: "Rating",
            type: "rating",
          },
          {
            options: ["A", "B"],
            title: "Pick one",
            type: "multiple_choice",
          },
        ],
        title: "Feedback",
      },
    });

    expect(result).toMatchObject({
      title: "Google Form created",
      output: expect.stringContaining(CREATED_FORM.editUrl),
      metadata: {
        formId: "form-id",
        published: true,
      },
    });
  });

  it("reports missing configuration without calling the bridge", async () => {
    const { context, fetchMock } = createContext({ secrets: {} });
    const hooks = await loadHooks(context);

    await expect(
      execute(hooks.tool!.createGoogleForm, {
        title: "Feedback",
        questions: [{ title: "Name", type: "short_text" }],
      }),
    ).rejects.toThrow("GOOGLE_APPS_SCRIPT_URL");

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces bridge errors", async () => {
    const { context } = createContext({
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: "Unauthorized.", ok: false }), {
          status: 200,
        }),
    });
    const hooks = await loadHooks(context);

    await expect(
      execute(hooks.tool!.createGoogleForm, {
        title: "Feedback",
        questions: [{ title: "Name", type: "short_text" }],
      }),
    ).rejects.toThrow("Unauthorized.");
  });

  it("explains a non-JSON Apps Script response", async () => {
    const { context } = createContext({
      fetchImpl: async () =>
        new Response("<html>Sign in</html>", { status: 200 }),
    });
    const hooks = await loadHooks(context);

    await expect(
      execute(hooks.tool!.createGoogleForm, {
        title: "Feedback",
        questions: [{ title: "Name", type: "short_text" }],
      }),
    ).rejects.toThrow("/exec");
  });

  it("checks the bridge connection", async () => {
    const { context, fetchMock } = createContext({
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            message: "Google Forms bridge is ready.",
            ok: true,
          }),
          { status: 200 },
        ),
    });
    const hooks = await loadHooks(context);

    const result = await hooks.action!.checkConnection.run({}, {
      abortSignal: new AbortController().signal,
    });

    expect(result).toMatchObject({
      title: "Google Forms connection OK",
      output: "Google Forms bridge is ready.",
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({
      action: "ping",
      token: "test-token",
    });
  });

  it("returns setup instructions and the Apps Script code", async () => {
    const { context } = createContext();
    const hooks = await loadHooks(context);

    const setup = await hooks.action!.setup.run({}, {
      abortSignal: new AbortController().signal,
    });
    expect(setup).toMatchObject({
      output: expect.stringContaining("GOOGLE_APPS_SCRIPT_URL"),
    });

    const code = await hooks.action!.appsScript.run({}, {
      abortSignal: new AbortController().signal,
    });
    expect(code).toMatchObject({
      output: expect.stringContaining("function doPost"),
    });
    expect((code as { output: string }).output).toContain(
      "PASTE_A_LONG_RANDOM_TOKEN_HERE",
    );
  });
});

describe("google-forms Apps Script bridge", () => {
  it("creates questions and publishes the form", async () => {
    const { context } = createContext();
    const hooks = await loadHooks(context);
    const code = await hooks.action!.appsScript.run({}, {
      abortSignal: new AbortController().signal,
    });

    const match = /```javascript\n([\s\S]*?)```/.exec(
      (code as { output: string }).output,
    );
    expect(match).not.toBeNull();

    const scriptSource = match![1]!.replace(
      "PASTE_A_LONG_RANDOM_TOKEN_HERE",
      "test-token",
    );

    const items: Record<string, ReturnType<typeof vi.fn>>[] = [];
    const form: Record<string, unknown> = {
      getEditUrl: () => CREATED_FORM.editUrl,
      getId: () => CREATED_FORM.id,
      getPublishedUrl: () => CREATED_FORM.responderUrl,
      getTitle: () => form.title,
      isPublished: () => form.publish,
      setAcceptingResponses: vi.fn(),
      setDescription: vi.fn(),
      setPublished: vi.fn(),
    };

    const itemMethods = [
      "setBounds",
      "setChoiceValues",
      "setHelpText",
      "setIncludesYear",
      "setLabels",
      "setRatingIcon",
      "setRatingScaleLevel",
      "setRequired",
      "setTitle",
    ];

    function addItemFactory(name: string) {
      form[name] = vi.fn(() => {
        const item: Record<string, ReturnType<typeof vi.fn>> = {};
        for (const method of itemMethods) {
          item[method] = vi.fn(() => item);
        }
        items.push(item);
        return item;
      });
    }

    for (const name of [
      "addTextItem",
      "addParagraphTextItem",
      "addMultipleChoiceItem",
      "addCheckboxItem",
      "addListItem",
      "addScaleItem",
      "addDateItem",
      "addTimeItem",
      "addRatingItem",
      "addSectionHeaderItem",
    ]) {
      addItemFactory(name);
    }

    const FormApp = {
      RatingIconType: {
        HEART: "HEART",
        STAR: "STAR",
        THUMB_UP: "THUMB_UP",
      },
      create: vi.fn((title: string, publish: boolean) => {
        form.title = title;
        form.publish = publish;
        return form;
      }),
    };

    const ContentService = {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        setMimeType() {
          return this;
        },
        text,
      }),
    };

    const factory = new Function(
      "FormApp",
      "ContentService",
      `${scriptSource}\nreturn { doGet: doGet, doPost: doPost };`,
    ) as (
      formApp: typeof FormApp,
      contentService: typeof ContentService,
    ) => {
      doGet(): { text: string };
      doPost(event: unknown): { text: string };
    };

    const bridge = factory(FormApp, ContentService);

    const unauthorized = JSON.parse(
      bridge.doPost({
        postData: {
          contents: JSON.stringify({ action: "ping", token: "wrong" }),
        },
      }).text,
    );
    expect(unauthorized).toEqual({ error: "Unauthorized.", ok: false });

    const response = JSON.parse(
      bridge.doPost({
        postData: {
          contents: JSON.stringify({
            action: "createForm",
            token: "test-token",
            form: {
              description: "Bridge description",
              publish: true,
              questions: [
                { required: true, title: "Short", type: "short_text" },
                {
                  options: ["A", "B"],
                  title: "Pick",
                  type: "multiple_choice",
                },
                {
                  ratingIcon: "HEART",
                  ratingScaleLevel: 7,
                  title: "Rate",
                  type: "rating",
                },
              ],
              title: "Bridge form",
            },
          }),
        },
      }).text,
    );

    expect(response).toMatchObject({
      form: {
        editUrl: CREATED_FORM.editUrl,
        id: CREATED_FORM.id,
        published: true,
        responderUrl: CREATED_FORM.responderUrl,
        title: "Bridge form",
      },
      ok: true,
    });
    expect(FormApp.create).toHaveBeenCalledWith("Bridge form", true);
    expect(form.setDescription).toHaveBeenCalledWith("Bridge description");
    expect(form.setPublished).toHaveBeenCalledWith(true);
    expect(form.setAcceptingResponses).toHaveBeenCalledWith(true);
    expect(items).toHaveLength(3);
    expect(items[0]!.setRequired).toHaveBeenCalledWith(true);
    expect(items[1]!.setChoiceValues).toHaveBeenCalledWith(["A", "B"]);
    expect(items[2]!.setRatingScaleLevel).toHaveBeenCalledWith(7);
    expect(items[2]!.setRatingIcon).toHaveBeenCalledWith("HEART");
  });
});
