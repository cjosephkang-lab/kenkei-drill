// 解説について Gemini に聞く（アプリの画面から離れない）。API キーは端末の中だけに置き、コードにも URL にも入れない。
// generateContent は会話を Google 側に保存しないので、毎回それまでの会話を全部送る
// 無料枠で使えて一番速いモデル（2026-12-23 に公式の料金表とモデルの選び方で確認）。説明が物足りない時は gemini-helium（速さは次点）にする
const MODEL = "gemini-3.5-flash-lite";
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
  constructor(readonly kind: "key" | "limit" | "other") {
    super(kind);
  }
}

export const askGemini = async (key: string, turns: GeminiTurn[], post: typeof fetch = fetch): Promise<GeminiTurn> => {
  let status: number;
  let text: string;
  try {
    const response = await post(`${URL_BASE}/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: turns,
        generationConfig: { thinkingConfig: { thinkingLevel: "minimal" } },
      }),
    });
    status = response.status;
    text = await response.text();
  } catch {
    throw new GeminiError("other");
  }
  if (status === 429) throw new GeminiError("limit");
  if (status === 401 || status === 403 || text.includes("API_KEY_INVALID")) throw new GeminiError("key");
  if (status !== 200) throw new GeminiError("other");
  const turn: GeminiTurn | undefined = JSON.parse(text).candidates?.[0]?.content;
  if (!turn?.parts || !answerOf(turn)) throw new GeminiError("other");
  return turn;
};
