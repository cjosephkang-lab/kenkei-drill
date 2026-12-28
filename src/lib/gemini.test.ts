import { describe, expect, it, vi } from "vitest";
import { answerOf, askGemini, GeminiError, userTurn } from "./gemini";

const reply = (status: number, body: unknown) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const post = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { post, calls };
};
const model = { role: "model", parts: [{ text: "考え中", thought: true }, { text: "**借方**は", thoughtSignature: "sig" }, { text: "現金です。" }] };

describe("Gemini に聞く", () => {
  it("API キーはヘッダーで送り（URL に入れない）、会話の全体を送る", async () => {
    const { post, calls } = reply(200, { candidates: [{ content: model }] });
    await askGemini("KEY", [userTurn("質問")], post);
    expect(calls[0].url).toContain("generativelanguage.googleapis.com");
    expect(calls[0].url).not.toContain("KEY");
    expect(new Headers(calls[0].init.headers).get("x-goog-api-key")).toBe("KEY");
    expect(JSON.parse(String(calls[0].init.body)).contents).toEqual([{ role: "user", parts: [{ text: "質問" }] }]);
  });

  it("回答は受け取ったまま返す（次の質問で署名ごと送り返すため）。画面には考えた過程と ** を出さない", async () => {
    const { post } = reply(200, { candidates: [{ content: model }] });
    const turn = await askGemini("KEY", [userTurn("質問")], post);
    expect(turn).toEqual(model);
    expect(answerOf(turn)).toBe("借方は現金です。");
  });

  it.each([
    [400, { error: { details: [{ reason: "API_KEY_INVALID" }] } }, "key"],
    [403, { error: {} }, "key"],
    [429, { error: {} }, "limit"],
    [400, { error: {} }, "other"],
    [503, { error: {} }, "busy"],
    [200, { candidates: [] }, "other"],
  ])("失敗の種類を分ける（%s %j → %s）", async (status, body, kind) => {
    const { post } = reply(status, body);
    const error = await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect(error).toBeInstanceOf(GeminiError);
    expect(error.kind).toBe(kind);
  });

  it("通信できない時は network にする", async () => {
    const post = (async () => { throw new TypeError("Load failed"); }) as unknown as typeof fetch;
    const error = await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect(error.kind).toBe("network");
  });

  it("応答が無い時は、待ち続けずに中断する", async () => {
    const silent = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))) as unknown as typeof fetch;
    const error = await askGemini("KEY", [userTurn("質問")], silent, 20).catch((e) => e);
    expect(error.kind).toBe("timeout");
  });

  it("考える量は low にし、120秒までは待つ（medium・60秒では、長い回答ができる前に中断していた）", async () => {
    vi.useFakeTimers();
    try {
      let body = "";
      const slow = ((_: string, init: RequestInit) => {
        body = String(init.body);
        return new Promise((resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
          setTimeout(() => resolve(new Response(JSON.stringify({ candidates: [{ content: model }] }))), 119000);
        });
      }) as unknown as typeof fetch;
      const asked = askGemini("KEY", [userTurn("質問")], slow).catch((e) => e);
      await vi.advanceTimersByTimeAsync(119000);
      expect(await asked).toEqual(model);
      expect(JSON.parse(body).generationConfig.thinkingConfig.thinkingLevel).toBe("low");
    } finally {
      vi.useRealTimers();
    }
  });

  it("失敗の番号を残す（画面に出して原因を調べるため）", async () => {
    const { post } = reply(503, { error: {} });
    const error = await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect(error.detail).toBe("503");
  });

  // 1回目・2回目の応答を順に返す。Error を渡した回は通信が切れた扱い
  const inOrder = (...replies: (number | Error)[]) => {
    const urls: string[] = [];
    const post = (async (url: string) => {
      const now = replies[urls.push(url) - 1];
      if (now instanceof Error) throw now;
      return new Response(JSON.stringify(now === 200 ? { candidates: [{ content: model }] } : { error: {} }), { status: now });
    }) as unknown as typeof fetch;
    return { post, urls };
  };

  it.each([[503], [500], [new TypeError("Load failed")]])("混雑・通信切れ（%s）の時は、別のモデルに1回だけ聞き直す", async (first) => {
    const { post, urls } = inOrder(first, 200);
    expect(await askGemini("KEY", [userTurn("質問")], post)).toEqual(model);
    expect(urls.map((url) => url.match(/models\/(.+):/)?.[1])).toEqual(["gemini-4-hydrogen", "gemini-helium"]);
  });

  it("2つのモデルが両方とも混雑していたら、そこで止めて busy にする", async () => {
    const { post, urls } = inOrder(503, 503);
    const error = await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect([error.kind, urls.length]).toEqual(["busy", 2]);
  });

  it.each([[200], [400], [403], [429]])("%s の時は聞き直さない", async (status) => {
    const { post, urls } = inOrder(status);
    await askGemini("KEY", [userTurn("質問")], post).catch((e) => e);
    expect(urls).toHaveLength(1);
  });
});
