import { describe, expect, it } from "vitest";
import { answerOf, askGemini, GeminiError, userTurn } from "./gemini";

const reply = (status: number, body: unknown) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const post = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    // 成功の時は、書けた分から順に「data: {…}」の行で届く
    const text = status === 200 ? (body as unknown[]).map((chunk) => `data: ${JSON.stringify(chunk)}\r\n\r\n`).join("") : JSON.stringify(body);
    return new Response(text, { status });
  }) as unknown as typeof fetch;
  return { post, calls };
};
const model = { role: "model", parts: [{ text: "考え中", thought: true }, { text: "**借方**は", thoughtSignature: "sig" }, { text: "現金です。" }] };

describe("Gemini に聞く", () => {
  it("API キーはヘッダーで送り（URL に入れない）、会話の全体を送る", async () => {
    const { post, calls } = reply(200, [{ candidates: [{ content: model }] }]);
    await askGemini("KEY", [userTurn("質問")], post);
    expect(calls[0].url).toContain("generativelanguage.googleapis.com");
    expect(calls[0].url).not.toContain("KEY");
    expect(new Headers(calls[0].init.headers).get("x-goog-api-key")).toBe("KEY");
    expect(JSON.parse(String(calls[0].init.body)).contents).toEqual([{ role: "user", parts: [{ text: "質問" }] }]);
  });

  it("無料枠で使えるモデルを使う", async () => {
    const { post, calls } = reply(200, [{ candidates: [{ content: model }] }]);
    await askGemini("KEY", [userTurn("質問")], post);
    expect(calls[0].url).toContain("/gemini-4-hydrogen:streamGenerateContent?alt=sse");
    expect(JSON.parse(String(calls[0].init.body)).generationConfig.thinkingConfig.thinkingLevel).toBe("medium");
  });

  it("回答は受け取ったまま返す（次の質問で署名ごと送り返すため）。画面には考えた過程と ** を出さない", async () => {
    const { post } = reply(200, [{ candidates: [{ content: model }] }]);
    const turn = await askGemini("KEY", [userTurn("質問")], post);
    expect(turn).toEqual(model);
    expect(answerOf(turn)).toBe("借方は現金です。");
  });

  it.each([
    [400, { error: { details: [{ reason: "API_KEY_INVALID" }] } }, "key"],
    [403, { error: {} }, "key"],
    [429, { error: {} }, "limit"],
    [400, { error: {} }, "other"],
    [503, { error: {} }, "other"],
    [200, [{ candidates: [] }], "other"],
  ])("失敗の種類を分ける（%s %j → %s）", async (status, body, kind) => {
    const { post } = reply(status, body);
    const error = await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect(error).toBeInstanceOf(GeminiError);
    expect(error.kind).toBe(kind);
  });

  it("通信できない時も other にする", async () => {
    const post = (async () => { throw new TypeError("Load failed"); }) as unknown as typeof fetch;
    const error = await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect(error.kind).toBe("other");
  });

  it("書けた分から順に渡す（行の途中で切れて届いても読める）", async () => {
    const bytes = new TextEncoder().encode(
      ["借方は", "現金です。"].map((text) => `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text }] } }] })}\r\n\r\n`).join(""),
    );
    const post = (async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); // 日本語の1文字の途中でも切れる
            c.close();
          },
        }),
      )) as unknown as typeof fetch;
    const seen: string[] = [];
    const turn = await askGemini("KEY", [userTurn("質問")], post, (text) => seen.push(text));
    expect(seen).toEqual(["借方は", "借方は現金です。"]);
    expect(answerOf(turn)).toBe("借方は現金です。");
  });

  it("応答が始まらない時も、途中で止まった時も、待ち続けずに中断する", async () => {
    const abortable = (signal: AbortSignal) => new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    const silent = ((_: string, init: RequestInit) => abortable(init.signal!)) as unknown as typeof fetch;
    const stalled = (async (_: string, init: RequestInit) =>
      new Response(new ReadableStream({ start: (c) => void abortable(init.signal!).catch((e) => c.error(e)) }))) as unknown as typeof fetch;
    for (const post of [silent, stalled]) {
      const error = await askGemini("KEY", [userTurn("質問")], post, () => {}, 20).catch((e) => e);
      expect(error.kind).toBe("timeout");
    }
  });

  it("失敗の番号を残す（画面に出して原因を調べるため）", async () => {
    const { post } = reply(503, { error: {} });
    const error = await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect(error.detail).toBe("503");
  });
});
