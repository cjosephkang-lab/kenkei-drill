// 解説の下で Gemini に聞き、回答をその場に出す（別のサイトに移動しない）
import { useState } from "react";
import { answerOf, askGemini, GEMINI_KEY_STORAGE, GeminiError, userTurn, type GeminiTurn } from "../lib/gemini";

const ERRORS = {
  key: "API キーが使えませんでした。もう一度入力してください。",
  limit: "Gemini の無料枠の上限に達しました。時間をおくか、ChatGPT に聞いてください。",
  timeout: "60秒待っても Gemini から応答がありませんでした。もう一度押してください。",
  other: "回答を取得できませんでした。通信を確認して、もう一度押してください。",
};

export function AskGemini({ prompt }: { prompt: () => string }) {
  const [turns, setTurns] = useState<GeminiTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(""); // 書けた分から順に出す
  const [timing, setTiming] = useState("");
  const [needKey, setNeedKey] = useState(false);
  const [keyText, setKeyText] = useState("");
  const [more, setMore] = useState("");
  const [error, setError] = useState("");

  const send = async (text: string, key = localStorage.getItem(GEMINI_KEY_STORAGE)) => {
    if (!key) return setNeedKey(true);
    const asked = [...turns, userTurn(text)];
    setBusy(true);
    setError("");
    setWriting("");
    setTiming("");
    const start = performance.now();
    const seconds = () => ((performance.now() - start) / 1000).toFixed(1);
    let first = "";
    try {
      const answer = await askGemini(key, asked, fetch, (text) => {
        if (text) first ||= seconds();
        setWriting(text);
      });
      setTiming(`表示開始まで ${first} 秒・全部で ${seconds()} 秒`);
      setTurns([...asked, answer]);
      setMore("");
    } catch (e) {
      const { kind, detail } = e instanceof GeminiError ? e : new GeminiError("other");
      setError(`${ERRORS[kind]}${detail && `（${detail}）`}`);
      if (kind === "key") setNeedKey(true);
    } finally {
      setBusy(false);
    }
  };
  const next = () => (turns.length ? more.trim() : prompt());
  const saveKey = () => {
    const key = keyText.trim();
    try {
      localStorage.setItem(GEMINI_KEY_STORAGE, key);
    } catch {
      // 保存できない端末では、次に聞く時にもう一度入力する
    }
    setKeyText("");
    setNeedKey(false);
    void send(next(), key);
  };

  return (
    <div className="k2-gemini">
      {turns.map((turn, n) =>
        turn.role === "model" ? (
          <p className="k2-answer" key={n}>
            {answerOf(turn)}
          </p>
        ) : (
          n > 0 && (
            <p className="k2-asked" key={n}>
              {answerOf(turn)}
            </p>
          )
        ),
      )}
      {timing && <p className="k2-note">{timing}</p>}
      {error && <p className="k2-note">{error}</p>}
      {needKey ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (keyText.trim()) saveKey();
          }}
        >
          <label className="k2-note">
            Gemini の API キー（この端末の中だけに保存します）
            <input
              className="k2-more"
              type="password"
              autoComplete="off"
              value={keyText}
              onChange={(e) => setKeyText(e.target.value)}
            />
          </label>
          <button className="k2-ask">保存して聞く</button>
        </form>
      ) : busy ? (
        <>
          {writing && <p className="k2-answer">{writing}</p>}
          <p className="k2-note" role="status">
            Gemini が回答を作成しています…
          </p>
        </>
      ) : turns.length ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (more.trim()) void send(more.trim());
          }}
        >
          <textarea
            className="k2-more"
            rows={2}
            placeholder="追加の質問"
            aria-label="追加の質問"
            value={more}
            onChange={(e) => setMore(e.target.value)}
          />
          <button className="k2-ask">質問する</button>
        </form>
      ) : (
        <button className="k2-ask" onClick={() => void send(prompt())}>
          この解説を Gemini に聞く
        </button>
      )}
    </div>
  );
}
