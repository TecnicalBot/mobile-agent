import { readFileSync, statSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MAX_VIDEO_AUDIO_TRACKS } from "@/modules/preview/video-audio-limits";
import { parseSkillMarkdown } from "../skill-markdown";
import { fetchSkillFiles } from "../skill-files";

const skillRoot = new URL("../../../../skills/html-video/", import.meta.url);
const readSkillFile = (path: string) =>
  readFileSync(new URL(path, skillRoot), "utf8");

afterEach(() => vi.unstubAllGlobals());

type Segment = { start: number; end: number; text: string };
type Helpers = {
  scriptJson: (value: unknown) => string;
  toVideoSegments: (
    segments: Segment[], start: number, offset: number, duration: number,
  ) => Segment[];
  layerColorToCanvas: (color: string) => string;
};

function helpers(): Helpers {
  return runInNewContext(
    `${readSkillFile("templates/scene-helpers.js")}\n` +
    "({ scriptJson, toVideoSegments, layerColorToCanvas })",
  );
}

type Call = { method: string; args: unknown[] };
type Renderer = (t: number, canvas: object, ctx: object | null) => void;
type Scene = {
  duration: number;
  fps: number;
  width: number;
  height: number;
  canvasId: string;
  audio: unknown;
  render: Renderer;
  shots?: { id: string; start: number; end: number; render: Renderer }[];
};

/** Executes the actual shipped template, not a separately maintained example. */
function template(path: string, options: { webgl?: boolean } = {}) {
  const html = readSkillFile(path);
  const calls: Call[] = [];
  const record = (method: string) => (...args: unknown[]) => {
    calls.push({ method, args });
  };
  const ctx = {
    fillRect: record("fillRect"), beginPath: record("beginPath"),
    arc: record("arc"), fill: record("fill"), fillText: record("fillText"),
  };
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3,
    LINK_STATUS: 4, ARRAY_BUFFER: 5, STATIC_DRAW: 6,
    FLOAT: 7, COLOR_BUFFER_BIT: 8, TRIANGLES: 9,
    createShader: () => ({}), createProgram: () => ({}),
    createBuffer: () => ({}),
    getShaderParameter: () => true, getProgramParameter: () => true,
    getAttribLocation: () => 0,
    getUniformLocation: (_program: object, name: string) => name,
    shaderSource: record("shaderSource"), compileShader: record("compileShader"),
    attachShader: record("attachShader"), linkProgram: record("linkProgram"),
    bindBuffer: record("bindBuffer"), bufferData: record("bufferData"),
    viewport: record("viewport"), clearColor: record("clearColor"),
    clear: record("clear"), useProgram: record("useProgram"),
    enableVertexAttribArray: record("enableVertexAttribArray"),
    vertexAttribPointer: record("vertexAttribPointer"),
    uniform1f: record("uniform1f"), drawArrays: record("drawArrays"),
  };
  const canvas = {
    width: 1280, height: 720,
    getContext: vi.fn((kind: string) => (
      kind === "webgl" ? (options.webgl === false ? null : gl) : ctx
    )),
  };
  const window = {} as { MOBILE_AGENT_VIDEO: Scene };
  const forbidden = () => { throw new Error("Unexpected async or clock-driven work"); };
  const math = Object.create(Math);
  math.random = forbidden;
  const sandbox = {
    window,
    document: {
      getElementById: (id: string) => {
        expect(id).toBe("scene");
        return canvas;
      },
    },
    Math: math, Date: forbidden, performance: { now: forbidden },
    fetch: forbidden, requestAnimationFrame: forbidden, setInterval: forbidden,
    setTimeout: forbidden,
  };
  for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) {
    runInNewContext(match[1], sandbox);
  }
  const scene = window.MOBILE_AGENT_VIDEO;
  return {
    html, scene, canvas,
    draw(t: number, renderer?: Renderer) {
      calls.length = 0;
      const render = renderer ?? scene.shots?.find(
        (shot) => t >= shot.start && t < shot.end,
      )?.render ?? scene.render;
      render(t, canvas, path.includes("webgl") ? null : ctx);
      return [...calls];
    },
  };
}

describe("shipped html-video skill", () => {
  it("imports every linked resource through GitHub discovery without nested link traversal", async () => {
    const skill = parseSkillMarkdown(readSkillFile("SKILL.md"));
    const prefix = "skills/html-video/";
    const files = ["SKILL.md", ...skill.files];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const target = new URL(url);
      if (target.hostname === "api.github.com") {
        const current = target.pathname.split("/contents/")[1];
        const relative = current === "skills/html-video"
          ? "" : current.slice(prefix.length) + "/";
        const children = new Map<string, { name: string; path: string; type: string }>();
        for (const path of files.filter((file) => file.startsWith(relative))) {
          const tail = path.slice(relative.length);
          const name = tail.split("/")[0];
          children.set(name, {
            name, path: prefix + relative + name,
            type: tail.includes("/") ? "dir" : "file",
          });
        }
        return new Response(JSON.stringify([...children.values()]));
      }
      const path = target.pathname.split("/main/" + prefix)[1];
      if (!files.includes(path)) throw new Error(`Unexpected resource: ${url}`);
      return new Response(readSkillFile(path), {
        headers: { "Content-Type": "text/plain" },
      });
    }));
    const imported = await fetchSkillFiles({
      sourceUrl: "https://raw.githubusercontent.com/acme/repo/main/skills/html-video/SKILL.md",
      referencedPaths: skill.files,
      strict: true,
    });
    expect(imported.map((file) => file.path).sort()).toEqual(
      skill.files.map((path) => prefix + path).sort(),
    );
    for (const file of imported) {
      expect(file.content).toBe(readSkillFile(file.path.slice(prefix.length)));
    }
  });

  it("keeps the entry point short and directly includes every supporting file", () => {
    const markdown = readSkillFile("SKILL.md");
    const skill = parseSkillMarkdown(markdown);
    expect(skill.name).toBe("html-video");
    expect(markdown.split("\n").length).toBeLessThan(500);
    expect(skill.instructions.length).toBeLessThan(12_000);
    expect(skill.instructions.length).toBeLessThan(40_000);
    expect(skill.files).toHaveLength(8);
    for (const path of skill.files) {
      expect(statSync(new URL(path, skillRoot)).isFile()).toBe(true);
      expect(readSkillFile(path).length).toBeLessThan(40_000);
    }
    expect(skill.recommendedBuiltInToolKeys).toContain("workspaceRenderVideo");
    expect(skill.recommendedBuiltInToolKeys).toContain("workspaceEdit");
    expect(skill.instructions).toContain(`${MAX_VIDEO_AUDIO_TRACKS} tracks total`);
  });

  it.each(["templates/canvas.html", "templates/webgl.html"])(
    "%s is self-contained, explicitly silent, and supports out-of-order frames",
    (path) => {
      const api = template(path);
      expect(api.html).not.toMatch(/<script[^>]+src=/i);
      expect(api.html).not.toMatch(/https?:\/\//);
      expect(api.scene).toMatchObject({
        duration: 10, fps: 30, width: 1280, height: 720,
        canvasId: "scene", audio: false,
      });
      const initial = api.draw(0);
      const middle = api.draw(6);
      api.draw(9);
      expect(api.draw(0)).toEqual(initial);
      expect(api.draw(6)).toEqual(middle);
      expect(initial.length).toBeGreaterThan(0);
      expect(middle.length).toBeGreaterThan(0);
      api.draw(3, api.scene.render);
    },
  );

  it("covers the canvas timeline with stable half-open shots and complete backgrounds", () => {
    const api = template("templates/canvas.html");
    expect(api.scene.shots?.map((shot) => [shot.id, shot.start, shot.end])).toEqual([
      ["intro", 0, 5], ["detail", 5, 10],
    ]);
    for (const t of [0, 4.99, 5, 9.99]) {
      expect(api.draw(t)[0]).toEqual({
        method: "fillRect", args: [0, 0, 1280, 720],
      });
    }
  });

  it("sets the WebGL viewport from the current canvas and reports missing WebGL", () => {
    const api = template("templates/webgl.html");
    expect(api.canvas.getContext).toHaveBeenCalledWith("webgl", {
      preserveDrawingBuffer: true,
    });
    api.canvas.width = 720;
    api.canvas.height = 1280;
    expect(api.draw(2)).toContainEqual({
      method: "viewport", args: [0, 0, 720, 1280],
    });
    expect(() => template("templates/webgl.html", { webgl: false }))
      .toThrow("WebGL is unavailable");
  });

  it("serializes transcript data without allowing a closing script element", () => {
    const value = {
      text: `Quotes "' and a slash \\; </ScRiPt><script>not code</script>\u2028\u2029`,
    };
    const serialized = helpers().scriptJson(value);
    expect(serialized).not.toContain("<");
    expect(serialized).toContain("\\u003c");
    expect(JSON.parse(serialized)).toEqual(value);
    const html = `<script>var transcript = ${serialized};</script>`;
    expect(html.match(/<\/script>/gi)).toHaveLength(1);
    expect(runInNewContext(`(${serialized})`).text).toBe(value.text);
  });

  it("maps and clips source captions into the audible track window", () => {
    expect(helpers().toVideoSegments([
      { start: 13, end: 17, text: "last" },
      { start: 0, end: 9, text: "before" },
      { start: 9, end: 11, text: "first" },
      { start: 17, end: 20, text: "after" },
      { start: 11, end: 13, text: "middle" },
    ], 3, 10, 5)).toEqual([
      { start: 3, end: 4, text: "first" },
      { start: 4, end: 6, text: "middle" },
      { start: 6, end: 8, text: "last" },
    ]);
    const { toVideoSegments } = helpers();
    const parts = [
      ...toVideoSegments([{ start: 0, end: 2, text: "one" }], 0, 0, 2),
      ...toVideoSegments([{ start: 0, end: 3, text: "two" }], 2, 0, 3),
    ];
    expect(parts).toEqual([
      { start: 0, end: 2, text: "one" },
      { start: 2, end: 5, text: "two" },
    ]);
  });

  it("converts Alight alpha colors to canvas CSS instead of sharing raw strings", () => {
    const convert = helpers().layerColorToCanvas;
    expect(convert("#FF101820")).toBe("#101820FF");
    expect(convert("#8017467A")).toBe("#17467A80");
    expect(convert("#101820")).toBe("#101820");
    expect(() => convert("not a color")).toThrow("Expected");
  });

  it("keys into an isolated output layer before compositing, and surfaces key failures", () => {
    const snippet = readSkillFile("references/clips-and-keying.md")
      .match(/```js\n(var keyedLayer[\s\S]*?)\n```/)?.[1];
    expect(snippet).toBeDefined();
    const keyedCtx = { clearRect: vi.fn() };
    const keyedLayer = { getContext: () => keyedCtx };
    const person = { readyState: 2, videoWidth: 1920 };
    const mainCtx = { drawImage: vi.fn(), clearRect: vi.fn() };
    const drawKeyed = vi.fn(() => true);
    const paint = runInNewContext(`${snippet}\npaintPerson`, {
      document: {
        createElement: () => keyedLayer,
        getElementById: () => person,
      },
      window: { __mobileAgentChromaKey: { drawKeyed } },
    }) as (t: number, ctx: object) => void;

    paint(5, mainCtx);
    expect(drawKeyed).toHaveBeenCalledWith(
      keyedCtx, person, 0, 0, 480, 270, expect.any(Object),
    );
    expect(mainCtx.drawImage).toHaveBeenCalledWith(keyedLayer, 700, 40);
    expect(mainCtx.clearRect).not.toHaveBeenCalled();
    paint(8, mainCtx);
    expect(mainCtx.drawImage).toHaveBeenCalledTimes(1);
    drawKeyed.mockReturnValue(false);
    expect(() => paint(5, mainCtx)).toThrow("Chroma key failed");
    expect(mainCtx.drawImage).toHaveBeenCalledTimes(1);
  });
});
