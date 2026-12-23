// 解説について Gemini に聞く（アプリの画面から離れない）。API キーは端末の中だけに置き、コードにも URL にも入れない。
// この呼び方は会話を Google 側に保存しないので、毎回それまでの会話を全部送る
// 無料枠で使えるモデル（2026-12-23 に公式の料金表で確認）。最速とされる gemini-3.5-flash-lite は、CEO が試して遅く感じたので戻した
const MODEL = "gemini-4-hydrogen";
const URL_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
export const GEMINI_KEY_STORAGE = "kenkei-drill.gemini-key.v1";

const SYSTEM =
  "建設業経理士2級の受験者に教える。質問に書かれた「正しい答え」と TAC の解説を正とし、それと食い違う説明をしない。スマホの狭い画面で読むので、短い段落で書く。Markdown の記号・表・LaTeX は使わず、普通の文字だけで書く。";

export type GeminiTurn = {
  role: string;
  parts: { text?: string; thought?: boolean; [key: string]: unknown }[];
};
export const userTurn = (text: string): GeminiTurn => ({ role: "user", parts: [{ text }] });
export const answerOf = (turn: GeminiTurn) =>
  turn.parts.map((part) => (part.thought ? "" : (part.text ?? ""))).join("").replaceAll("**", "").trim();

export class GeminiError extends Error {
  constructor(
    readonly kind: "key" | "limit" | "timeout" | "other",
    readonly detail = "", // HTTP の番号など。画面に出して原因を調べる
  ) {
    super(kind);
  }
}

const SILENCE_MS = 60000; // この時間何も届かなければ中断する（考えている間は何も届かないので長めにする）

// onText には、そこまでに書けた回答の全体を渡す
export const askGemini = async (
  key: string,
  turns: GeminiTurn[],
  post: typeof fetch = fetch,
  onText: (text: string) => void = () => {},
  silenceMs = SILENCE_MS,
): Promise<GeminiTurn> => {
  const abort = new AbortController();
  let timer = setTimeout(() => abort.abort(), silenceMs);
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), silenceMs);
  };
  const turn: GeminiTurn = { role: "model", parts: [] };
  let reason = "";
  try {
    const response = await post(`${URL_BASE}/${MODEL}:streamGenerateContent?alt=sse`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: turns,
        generationConfig: { thinkingConfig: { thinkingLevel: "medium" } },
      }),
      signal: abort.signal,
    });
    heard();
    const status = response.status;
    if (status !== 200) {
      const text = await response.text();
      if (status === 429) throw new GeminiError("limit", "429");
      if (status === 401 || status === 403 || text.includes("API_KEY_INVALID")) throw new GeminiError("key", String(status));
      throw new GeminiError("other", String(status));
    }
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read();
      heard();
      rest += done ? "\n" : decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const chunk = JSON.parse(line.slice(5));
        const candidate = chunk.candidates?.[0];
        reason = candidate?.finishReason ?? chunk.promptFeedback?.blockReason ?? reason;
        if (!candidate?.content?.parts) continue;
        turn.parts.push(...candidate.content.parts);
        onText(answerOf(turn));
      }
      if (done) break;
    }
  } catch (e) {
    if (e instanceof GeminiError) throw e;
    if (abort.signal.aborted) throw new GeminiError("timeout");
    throw new GeminiError("other", e instanceof Error ? e.message : "");
  } finally {
    clearTimeout(timer);
  }
  if (!answerOf(turn)) throw new GeminiError("other", reason || "回答が空");
  return turn;
};
