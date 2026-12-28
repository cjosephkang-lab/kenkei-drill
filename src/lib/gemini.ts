// 解説について Gemini に聞く（アプリの画面から離れない）。API キーは端末の中だけに置き、コードにも URL にも入れない。
// generateContent は会話を Google 側に保存しないので、毎回それまでの会話を全部送る
// 無料枠で使えるモデル。先頭が混雑（5xx）・通信切れで失敗したら、次のモデルに1回だけ聞き直す（2026-12-28 に公式の料金表で確認。無料枠はモデルごとに別）
const MODEL = "gemini-4-hydrogen";
const BACKUP_MODEL = "gemini-helium";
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
    readonly kind: "key" | "limit" | "timeout" | "busy" | "network" | "other",
    readonly detail = "", // HTTP の番号など。画面に出して原因を調べる
  ) {
    super(kind);
  }
}

const askModel = async (
  model: string,
  key: string,
  turns: GeminiTurn[],
  post: typeof fetch,
  timeoutMs: number, // これより長くかかったら中断する（無いと、応答が無い時に「作成しています」のまま終わらない）
): Promise<GeminiTurn> => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let status: number;
  let text: string;
  try {
    const response = await post(`${URL_BASE}/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: turns,
        generationConfig: { thinkingConfig: { thinkingLevel: "low" } }, // 正しい答えと解説を渡しているので深く考えさせない（medium は60秒を超えた。2026-12-27）
      }),
      signal: abort.signal,
    });
    status = response.status;
    text = await response.text();
  } catch (e) {
    throw abort.signal.aborted ? new GeminiError("timeout") : new GeminiError("network", e instanceof Error ? e.message : "");
  } finally {
    clearTimeout(timer);
  }
  if (status === 429) throw new GeminiError("limit");
  if (status === 401 || status === 403 || text.includes("API_KEY_INVALID")) throw new GeminiError("key");
  if (status >= 500) throw new GeminiError("busy", String(status));
  if (status !== 200) throw new GeminiError("other", String(status));
  const candidate = JSON.parse(text).candidates?.[0];
  const turn: GeminiTurn | undefined = candidate?.content;
  if (!turn?.parts || !answerOf(turn)) throw new GeminiError("other", candidate?.finishReason ?? "回答が空");
  return turn;
};

export const askGemini = async (
  key: string,
  turns: GeminiTurn[],
  post: typeof fetch = fetch,
  timeoutMs = 120000,
): Promise<GeminiTurn> => {
  try {
    return await askModel(MODEL, key, turns, post, timeoutMs);
  } catch (e) {
    if (!(e instanceof GeminiError) || (e.kind !== "busy" && e.kind !== "network")) throw e;
    return askModel(BACKUP_MODEL, key, turns, post, timeoutMs);
  }
};
