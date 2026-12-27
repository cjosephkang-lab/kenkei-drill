// 2級の問題画面: 問題文と表を文字で出し、答えを欄ごとに打ち込んで端末の中で採点する
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  accountNames,
  gradeQuestion,
  journalRows,
  revealWarning,
  type Kyu2Block,
  type Kyu2Explain,
  type Kyu2Inputs,
  type Kyu2Part,
  type Kyu2Unit,
} from "../lib/kyu2";
import { askPrompt, explainByPart, openAsk } from "../lib/kyu2Explain";
import { hasReference, usePeek } from "../lib/peek";
import { wrongStops } from "../lib/wrongStops";
import { loadMemo, saveMemo } from "../lib/memo";
import { autoCells, costCards, costKind, typedIntoAuto } from "../lib/costTable";
import { entryCount, isSeisan, seisanAccounts, seisanInputs, typedIntoTable } from "../lib/seisan";
import { AskGemini } from "./AskGemini";
import { ImageViewer } from "./ImageViewer";
import type { FullQuestion } from "./types";

const draftKey = (id: string) => `kenkei-drill.kyu2-draft.v1.${id}`;
// 答え合わせをした印。開き直しても答え合わせの後の画面に戻す（答えを見てから直した点を初見の得点にしない）
const revealedKey = (id: string) => `kenkei-drill.kyu2-revealed.v1.${id}`;
// 記録した時の答え。前の問題に戻った時、打った答えと採点を見せる
const answersKey = (id: string) => `kenkei-drill.kyu2-answers.v1.${id}`;
// 計算ミスの印。答え合わせの印と同じく、開き直しても残し、記録したら消す
const calcMissKey = (id: string) => `kenkei-drill.kyu2-calc-miss.v1.${id}`;
const loadInputs = (key: string): Kyu2Inputs => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}");
  } catch {
    return {}; // 壊れた下書きは捨てて空から始める
  }
};

function Block({ block }: { block: Kyu2Block }) {
  if (block.t === "p") return <p className="k2-p">{block.text}</p>;
  if (block.t === "choices")
    return (
      <div className="k2-choices">
        <div className="k2-cap">{block.title}</div>
        <div className="k2-acc">
          {block.items.map(([code, name]) => (
            <span key={code}>
              <b>{code}</b>
              {name}
            </span>
          ))}
        </div>
      </div>
    );
  const [head, ...rows] = block.rows;
  return (
    <div className="k2-scroll">
      {block.caption && <div className="k2-cap">{block.caption}</div>}
      <table className="k2-table">
        <thead>
          <tr>
            {head.map((cell, c) => (
              <th key={c}>{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// TAC の解説の1節。聞く時は、問題・答え・この解説を1つの文にして送る。Gemini はこの場に回答を出し、ChatGPT は chatgpt.com を開く（Gemini が使えない時の予備）
function Explain({
  section,
  prompt,
  onAsk,
}: {
  section: Kyu2Explain;
  prompt: () => string;
  onAsk: () => void;
}) {
  return (
    <div className="k2-ex">
      <div className="k2-ex-h">
        解説（TAC）{section.label} {section.title}
      </div>
      {section.blocks.map((block, b) => (
        <Block block={block} key={b} />
      ))}
      <AskGemini prompt={prompt} />
      <button className="k2-ask-sub" onClick={onAsk}>
        ChatGPT に聞く
      </button>
    </div>
  );
}

type FieldProps = {
  inputs: Kyu2Inputs;
  set: (key: string, value: string) => void;
  revealed: boolean;
  result: Map<string, Kyu2Unit>;
};

const mark = (unit?: Kyu2Unit) => (unit ? (unit.ok ? "ok" : "ng") : "");

// prefix は欄の番号（"2"）か、精算表の整理仕訳の番号（"4:j:0"）。label は記号から画面に出す名前
function Journal({
  prefix,
  unit,
  inputs,
  set,
  revealed,
  pick,
  label,
  minRows,
}: Omit<FieldProps, "result"> & {
  prefix: string;
  minRows?: number;
  unit?: Kyu2Unit;
  pick: (key: string) => void;
  label: (code: string) => string;
}) {
  const i = prefix;
  const side = (s: "d" | "k", name: string) => {
    const rows = journalRows(inputs, i, s, minRows);
    return (
      <div className="k2-side">
        <div className="k2-side-h">{name}</div>
        {Array.from({ length: rows }, (_, r) => (
          <div className="k2-jrow" key={r}>
            <button
              className="k2-code"
              disabled={revealed}
              onClick={() => pick(`${i}:${s}:${r}:c`)}
            >
              {inputs[`${i}:${s}:${r}:c`]
                ? label(inputs[`${i}:${s}:${r}:c`])
                : "科目"}
            </button>
            <input
              className="k2-amt mono"
              inputMode="numeric"
              placeholder="金額"
              disabled={revealed}
              value={inputs[`${i}:${s}:${r}:a`] ?? ""}
              onChange={(e) => set(`${i}:${s}:${r}:a`, e.target.value)}
            />
          </div>
        ))}
        {!revealed && (
          <button
            className="k2-addrow"
            onClick={() => set(`${i}:${s}:n`, String(rows + 1))}
          >
            ＋ 行を足す
          </button>
        )}
      </div>
    );
  };
  return (
    <div className={`k2-journal ${revealed ? mark(unit) : ""}`}>
      {side("d", "借方")}
      {side("k", "貸方")}
      {revealed && unit && !unit.ok && (
        <p className="k2-expect">正しい答え: {unit.expected}</p>
      )}
    </div>
  );
}

// 見出しの空の欄は左の見出しの続き（「残高試算表」が借方・貸方の2列にまたがる）
const headCells = (row: string[]) =>
  row.flatMap((cell, c) => {
    if (c > 0 && cell === "" && row.slice(1, c).some((v) => v !== ""))
      return [];
    let span = 1;
    while (c > 0 && cell !== "" && row[c + span] === "") span += 1;
    return [
      <th key={c} colSpan={span}>
        {cell}
      </th>,
    ];
  });

function Table({
  part,
  i,
  inputs,
  set,
  revealed,
  result,
  pick,
  names,
  locked,
}: FieldProps & {
  part: Extract<Kyu2Part, { kind: "table" }>;
  i: number;
  pick: (key: string) => void;
  names: Map<string, string>;
  locked?: boolean; // 精算表: 整理仕訳から組み立てた値を見せるだけで、打てない
}) {
  return (
    <div className="k2-scroll">
      {part.title && <div className="k2-cap">{part.title}</div>}
      <table className="k2-table k2-input">
        {part.head && (
          <thead>
            {part.head.map((row, r) => (
              <tr key={r}>{headCells(row)}</tr>
            ))}
          </thead>
        )}
        <tbody>
          {part.rows.map((row, r) => (
            <tr key={r} data-stop={`${i}:${r}`}>
              {row.map((cell, c) => {
                if (typeof cell === "string") return <td key={c}>{cell}</td>;
                const key = `${i}:${r}:${c}`;
                const unit = result.get(key);
                if ("s" in cell)
                  return (
                    <td key={c} className={revealed ? mark(unit) : ""}>
                      <button
                        className="k2-code k2-cell-code"
                        disabled={revealed}
                        onClick={() => pick(key)}
                      >
                        {inputs[key]
                          ? `${inputs[key]} ${names.get(inputs[key]) ?? ""}`
                          : "記号"}
                      </button>
                      {revealed && unit && !unit.ok && (
                        <span className="k2-cell-expect">{unit.expected}</span>
                      )}
                    </td>
                  );
                return (
                  <td key={c} className={revealed ? mark(unit) : ""}>
                    <input
                      className="mono"
                      inputMode="numeric"
                      disabled={revealed || locked}
                      value={inputs[key] ?? ""}
                      onChange={(e) => set(key, e.target.value)}
                    />
                    {revealed && unit && !unit.ok && (
                      <span className="k2-cell-expect mono">
                        {unit.expected}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 精算表: 整理仕訳だけを打ち、精算表は seisanInputs で組み立てて見せる
function Seisan({
  part,
  i,
  inputs,
  set,
  revealed,
  result,
  pick,
}: FieldProps & {
  part: Extract<Kyu2Part, { kind: "table" }>;
  i: number;
  pick: (key: string) => void;
}) {
  const accounts = new Map(seisanAccounts(part).map((a) => [a.code, a.name]));
  const count = entryCount(inputs, i);
  return (
    <>
      <p className="k2-note">
        整理記入の仕訳を1つずつ入力すると、下の精算表が埋まります。科目は精算表の科目から選びます。
      </p>
      {Array.from({ length: count }, (_, n) => (
        <div className="k2-entry" key={n}>
          <div className="k2-ex-h">仕訳 {n + 1}</div>
          <Journal
            prefix={`${i}:j:${n}`}
            pick={pick}
            label={(code) => accounts.get(code) ?? code}
            minRows={1}
            inputs={inputs}
            set={set}
            revealed={revealed}
          />
        </div>
      ))}
      {!revealed && (
        <button className="k2-addrow" onClick={() => set(`${i}:j:n`, String(count + 1))}>
          ＋ 仕訳を足す
        </button>
      )}
      <Table
        part={part}
        i={i}
        inputs={{ ...inputs, ...seisanInputs(part, i, inputs) }}
        set={set}
        revealed={revealed}
        result={result}
        pick={pick}
        names={new Map()}
        locked
      />
    </>
  );
}

// 原価計算の表: 考える所の欄だけをカード（工事ごと・部門ごと）で縦に打ち、表は足し算の欄を埋めて見せる
function CostTable({
  part,
  i,
  inputs,
  set,
  revealed,
  result,
  pick,
}: FieldProps & {
  part: Extract<Kyu2Part, { kind: "table" }>;
  i: number;
  pick: (key: string) => void;
}) {
  return (
    <>
      <p className="k2-note">
        {costKind(part) === "kobetsu"
          ? "工事ごとに入力すると、完成・未成の行と計の列はアプリが足します。"
          : "部門費合計と、補助部門から各部門へ配賦する額を入力すると、配賦総額・合計・配賦金額はアプリが足します。"}
      </p>
      {costCards(part, i).map((card) => (
        <div className="k2-entry" key={card.title}>
          <div className="k2-ex-h">{card.title}</div>
          {card.fields.map(([key, label]) => {
            const unit = result.get(key);
            return (
              <label className={`k2-field ${revealed ? mark(unit) : ""}`} key={key} data-stop={key}>
                <span>{label}</span>
                <input
                  className="k2-amt mono"
                  inputMode="numeric"
                  disabled={revealed}
                  value={inputs[key] ?? ""}
                  onChange={(e) => set(key, e.target.value)}
                />
                {revealed && unit && !unit.ok && (
                  <span className="k2-cell-expect mono">{unit.expected}</span>
                )}
              </label>
            );
          })}
        </div>
      ))}
      <Table
        part={part}
        i={i}
        inputs={{ ...inputs, ...autoCells(part, i, inputs) }}
        set={set}
        revealed={revealed}
        result={result}
        pick={pick}
        names={new Map()}
        locked
      />
    </>
  );
}

// 入力しながら見る問題文。前に見ていた位置から開く（位置を合わせるのは開いた時だけ。描き直すたびに合わせるとスクロールが止まる）
function Peek({ blocks, peek }: { blocks: Kyu2Block[]; peek: ReturnType<typeof usePeek> }) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    panel.current!.scrollTop = peek.reading.current;
  }, []);
  return (
    <div
      className="k2-peek"
      role="region"
      aria-label="問題文"
      style={{ top: peek.box.top, height: peek.box.height }}
      ref={panel}
      onScroll={(e) => {
        peek.reading.current = e.currentTarget.scrollTop;
      }}
    >
      <div className="k2-peek-h">
        問題文
        <button onClick={peek.toggle}>閉じる</button>
      </div>
      {blocks.map((block, b) => (
        <Block block={block} key={b} />
      ))}
    </div>
  );
}

export function Kyu2Question({
  question,
  elapsed,
  position,
  total,
  onFinish,
  onRestart,
  onLeave,
  onBack,
  review,
  returning,
  onPrev,
  onNext,
}: {
  question: FullQuestion;
  elapsed: number;
  position: number;
  total: number;
  onFinish: (score: number, calcMiss: boolean) => boolean;
  onRestart: (score: number, calcMiss: boolean) => boolean;
  onLeave: (score: number, calcMiss: boolean) => boolean;
  onBack: () => void;
  review: boolean; // 前の問題に戻って、記録済みの大問を見ている（記録は付け直さない）
  returning: boolean; // 前の問題を見てから、解きかけの大問に戻ってきた（答え合わせの後の画面のまま見せる）
  onPrev?: () => void;
  onNext: () => void;
}) {
  const data = question.kyu2!;
  const [inputs, setInputs] = useState<Kyu2Inputs>(() =>
    // 記録時の答えが保存できなかった時は下書きを残してあるので、そちらを見せる
    loadInputs(
      review && localStorage.getItem(answersKey(question.id)) !== null
        ? answersKey(question.id)
        : draftKey(question.id),
    ),
  );
  const [revealed, setRevealedState] = useState(
    () => review || localStorage.getItem(revealedKey(question.id)) === "1",
  );
  const [memo, setMemo] = useState(() => loadMemo(question.id));
  // 落とした欄が電卓の打ち間違い・計算ミスだった回。ホームで直近14日の回数を出し、電卓の練習を増やすかを決める材料にする
  const [calcMiss, setCalcMissState] = useState(
    () => !review && localStorage.getItem(calcMissKey(question.id)) === "1",
  );
  const setCalcMiss = (value: boolean) => {
    setCalcMissState(value);
    try {
      localStorage.setItem(calcMissKey(question.id), value ? "1" : "");
    } catch {
      // 保存できない端末では、開き直すと印が外れる
    }
  };
  const writeMemo = (text: string) => {
    setMemo(text);
    try {
      saveMemo(question.id, text);
    } catch {
      // 保存できない端末では、メモは画面の中にだけ残る
    }
  };
  const setRevealed = (value: boolean) => {
    setRevealedState(value);
    if (value) peek.close();
    try {
      localStorage.setItem(revealedKey(question.id), value ? "1" : "");
    } catch {
      // 保存できない端末では、開き直すと答え合わせの前に戻る
    }
  };
  const [picking, setPicking] = useState<string | null>(null);
  const peek = usePeek();
  const canPeek = !revealed && hasReference(data);
  const [stop, setStop] = useState(-1); // 「次の間違いへ」で最後に移動した所
  const [warning, setWarning] = useState<string | null>(null); // 答え合わせの前の確認
  const [zoom, setZoom] = useState<string | null>(null);
  // コピーできた時は "ok"、できなかった時は質問の文（画面に出して手で写してもらう）
  const [asked, setAsked] = useState<{ ok: true } | { ok: false; text: string } | null>(null);
  const names = accountNames(data);
  const explained = explainByPart(data);
  // 科目を選ぶ一覧。精算表の整理仕訳（"4:j:0:d:0:c"）は精算表の科目（記号は出さない）、ほかは勘定科目群
  const pickerOptions = (key: string): [string, string, boolean][] => {
    const part = data.parts[Number(key.split(":")[0])];
    return /^\d+:j:/.test(key) && part?.kind === "table" && isSeisan(part)
      ? seisanAccounts(part).map((a) => [a.code, a.name, false])
      : [...names].map(([code, name]) => [code, name, true]);
  };
  const promptOf = (section: Kyu2Explain) =>
    askPrompt(data, `第${question.round}回 第${question.no}問`, section);
  const ask = (section: Kyu2Explain) => {
    const text = promptOf(section);
    // Safari はタップの中でないとコピーも別タブも許さないので、待たずに両方を始める。コピーは入力欄に入らなかった時の予備
    const copied = navigator.clipboard?.writeText(text) ?? Promise.reject();
    copied.then(
      () => setAsked({ ok: true }),
      () => setAsked({ ok: false, text }),
    );
    openAsk(text, window);
  };
  const graded = gradeQuestion(data, question.points, inputs);
  const result = new Map(graded.units.map((unit) => [unit.key, unit]));
  useEffect(() => {
    if (review) return; // 振り返りでは打てないので下書きも作らない
    try {
      localStorage.setItem(draftKey(question.id), JSON.stringify(inputs));
    } catch {
      // 保存できない端末では下書きを残さない（打った答えは画面の中には残る）
    }
  }, [inputs, question.id, review]);
  const set = (key: string, value: string) =>
    setInputs((all) => ({ ...all, [key]: value }));
  const save = (record: typeof onFinish) => {
    if (!record(graded.score, calcMiss)) return false; // 記録できなかった時は下書きを残す
    try {
      localStorage.setItem(answersKey(question.id), JSON.stringify(inputs));
      localStorage.removeItem(draftKey(question.id));
    } catch {
      // 保存できない時は、前回の答えを消して下書きを残す（前の問題に戻ると下書きを見せる）
      localStorage.removeItem(answersKey(question.id));
    }
    localStorage.removeItem(revealedKey(question.id));
    localStorage.removeItem(calcMissKey(question.id));
    return true;
  };
  // 答え合わせの後に × で閉じた時も得点を記録する
  const close = () => {
    if (!revealed || review || !save(onLeave)) onBack();
  };
  // 「学習する」などから開いた大問は、必ず解く前の状態で始める。答え合わせの後にアプリを終了して得点が未記録なら、
  // 先に記録する（答えを見た後の得点を初見の得点にしない）
  useLayoutEffect(() => {
    if (review || returning || localStorage.getItem(revealedKey(question.id)) !== "1") return;
    if (!onRestart(graded.score, calcMiss)) return;
    setInputs({});
    setCalcMiss(false);
    setRevealed(false);
  }, []);
  const stops = revealed ? wrongStops(data, inputs, graded.units) : [];
  const nextWrong = () => {
    const n = (stop + 1) % stops.length;
    const at = document.querySelector(`[data-stop="${stops[n]}"]`);
    // 小問は問題文から読めるように上端に合わせる。表は行の中の最初の間違いを、左に固定した科目の列のすぐ右に出す（列に隠れると金額を読み違える）
    const cell = at?.matches("tr") ? at.querySelector<HTMLElement>("td.ng") : null;
    if (cell) cell.style.scrollMarginLeft = `${at!.querySelector("td")!.offsetWidth}px`;
    (cell ?? at)?.scrollIntoView({ behavior: "smooth", block: at?.matches("tr, label") ? "center" : "start", inline: "start" });
    setStop(n);
  };
  const field = { inputs, set, revealed, result };
  const min = Math.floor(elapsed / 60);
  return (
    <section>
      <div className="q-top">
        <div className="prog">
          <div className="ptrack">
            <i style={{ width: `${total ? (position / total) * 100 : 0}%` }} />
          </div>
          <div className="pc mono">
            {position} / {total}
          </div>
        </div>
        <button className="q-close" aria-label="ホームに戻る" onClick={close}>
          ×
        </button>
      </div>
      <div className={`q-body ${revealed || canPeek ? "k2-with-bar" : ""}`}>
        <div className="q-meta">
          <span className="chip cat">2級</span>
          <span className="chip src mono">
            第{question.round}回 第{question.no}問
          </span>
          <span className="chip src">{data.title}</span>
          <span className="chip src">{question.points}点</span>
          {review ? (
            <span className="chip src" style={{ marginLeft: "auto" }}>
              振り返り
            </span>
          ) : (
            <span className="chip src mono" style={{ marginLeft: "auto" }}>
              {min}:{String(elapsed % 60).padStart(2, "0")}
            </span>
          )}
        </div>
        {data.problem.map((block, b) => (
          <Block block={block} key={b} />
        ))}
        {data.parts.map((part, i) => {
          const unit = result.get(`${i}`);
          return (
            <div className="k2-part" key={i} data-stop={i}>
              <div className="k2-label">{part.label}</div>
              {part.prompt && <p className="k2-p">{part.prompt}</p>}
              {part.kind === "journal" && (
                <Journal
                  prefix={`${i}`}
                  unit={unit}
                  pick={setPicking}
                  label={(code) => `${code} ${names.get(code) ?? ""}`}
                  {...field}
                />
              )}
              {part.kind === "table" && isSeisan(part) && !typedIntoTable(inputs, i) && (
                <Seisan
                  part={part}
                  i={i}
                  pick={setPicking}
                  {...field}
                />
              )}
              {part.kind === "table" && costKind(part) && !typedIntoAuto(part, i, inputs) && (
                <CostTable part={part} i={i} pick={setPicking} {...field} />
              )}
              {part.kind === "table" &&
                !(costKind(part) && !typedIntoAuto(part, i, inputs)) &&
                (!isSeisan(part) || typedIntoTable(inputs, i)) && (
                <Table
                  part={part}
                  i={i}
                  pick={setPicking}
                  names={names}
                  {...field}
                />
              )}
              {part.kind === "number" && (
                <div className={`k2-num ${revealed ? mark(unit) : ""}`}>
                  {part.prefix}
                  <input
                    className="k2-amt mono"
                    inputMode="decimal"
                    disabled={revealed}
                    value={inputs[`${i}`] ?? ""}
                    onChange={(e) => set(`${i}`, e.target.value)}
                  />
                  {part.suffix}
                  {revealed && unit && !unit.ok && (
                    <span className="k2-expect">
                      正しい答え: {unit.expected}
                    </span>
                  )}
                </div>
              )}
              {part.kind === "symbol" && (
                <div className={`k2-syms ${revealed ? mark(unit) : ""}`}>
                  {/* 3つ以上から選ぶ欄は用語・科目の名前を添える（2択は「借方差異ならＡ」のように用語群と記号が重なる） */}
                  <div className={part.choices.length > 2 && part.choices.every((c) => names.has(c)) ? "k2-acc k2-acc-pick" : "syms"}>
                    {part.choices.map((choice) => (
                      <button
                        key={choice}
                        className={`sym ${revealed ? (choice === part.a ? "ok" : choice === inputs[`${i}`] ? "ng" : "") : choice === inputs[`${i}`] ? "picked" : ""}`}
                        onClick={() => !revealed && set(`${i}`, choice)}
                      >
                        {part.choices.length > 2 && names.has(choice) ? (
                          <>
                            <b>{choice}</b>
                            {names.get(choice)}
                          </>
                        ) : (
                          choice
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {revealed &&
                explained.byPart
                  .get(i)
                  ?.map((section, n) => (
                    <Explain key={n} section={section} prompt={() => promptOf(section)} onAsk={() => ask(section)} />
                  ))}
            </div>
          );
        })}
        {!revealed ? (
          <button
            className="start-btn"
            style={{ marginTop: 20 }}
            onClick={() => {
              const text = revealWarning(data, inputs);
              if (text) setWarning(text);
              else setRevealed(true);
            }}
          >
            答え合わせ
          </button>
        ) : (
          <>
            <div className="k2-score">
              <div className="mono">
                <b>{graded.score}</b> / {question.points}点
              </div>
              <p>
                {graded.total}欄のうち {graded.correct}
                欄が正解。点は欄の数で割った目安です（本番の配点の内訳は公表されていません）。
              </p>
            </div>
            {explained.rest.map((section, n) => (
              <Explain key={n} section={section} prompt={() => promptOf(section)} onAsk={() => ask(section)} />
            ))}
            {asked?.ok && (
              <p className="k2-note">
                ChatGPT の入力欄に質問を入れました。送信ボタンを押すと聞けます。入っていなければ、コピー済みなので貼り付けてください。
              </p>
            )}
            {asked && !asked.ok && (
              <div className="k2-note">
                コピーできませんでした。下の文を長押しで全部選んでコピーし、
                <a href="https://chatgpt.com/" target="_blank" rel="noreferrer">
                  ChatGPT
                </a>
                に貼り付けてください。
                <textarea className="k2-ask-text" readOnly value={asked.text} />
              </div>
            )}
            {!data.explain && question.explain.length > 0 && (
              <div className="explain">
                <strong>解説（TAC）</strong>
                {question.explain.map((src, n) => (
                  <img
                    className="k2-explain"
                    key={n}
                    src={src}
                    alt={`解説${n + 1}`}
                    onClick={() => setZoom(src)}
                  />
                ))}
              </div>
            )}
            {!review && graded.correct < graded.total && (
              <label className="k2-calc-miss">
                <input
                  type="checkbox"
                  checked={calcMiss}
                  onChange={(e) => setCalcMiss(e.target.checked)}
                />
                計算ミス（電卓の打ち間違いを含む）で落とした欄がある
              </label>
            )}
            <label className="k2-memo">
              <span className="k2-ex-h">振り返りメモ</span>
              <textarea
                value={memo}
                placeholder="間違えた理由・次に気をつけること。次にこの大問を解いた後、答え合わせでまたここに出ます"
                onChange={(e) => writeMemo(e.target.value)}
              />
            </label>
            <button
              className="start-btn"
              style={{ marginTop: 16 }}
              onClick={review ? onNext : () => save(onFinish)}
            >
              {review ? "次の問題へ" : "記録して次へ"}
            </button>
          </>
        )}
        {onPrev && (
          <button className="k2-prev" onClick={onPrev}>
            ← 前の問題
          </button>
        )}
      </div>
      {canPeek && (
        <div className="k2-bar">
          <div className="k2-bar-s">
            第{question.round}回 第{question.no}問
          </div>
          <button className="k2-bar-b k2-bar-sub" onClick={peek.toggle}>
            {peek.open ? "問題文を閉じる" : "問題文を見ながら入力"}
          </button>
        </div>
      )}
      {canPeek && peek.open && <Peek blocks={data.problem} peek={peek} />}
      {revealed && (
        <div className="k2-bar">
          <div className="k2-bar-s">
            <span className="mono">
              <b>{graded.score}</b> / {question.points}点
            </span>
            <span>
              {!stops.length
                ? "すべて正解"
                : stop < 0
                  ? `間違い ${stops.length}か所`
                  : `間違い ${stops.length}か所のうち ${stop + 1}か所目`}
            </span>
          </div>
          {stops.length > 0 && (
            <button className="k2-bar-b" onClick={nextWrong}>
              {stop < 0 ? "間違いへ移動" : stop + 1 < stops.length ? "次の間違いへ ↓" : "最初の間違いへ ↑"}
            </button>
          )}
        </div>
      )}
      {warning && (
        <div className="k2-sheet-bg" onClick={() => setWarning(null)}>
          <div className="k2-sheet" role="dialog" aria-modal="true" aria-label="答え合わせの確認" onClick={(e) => e.stopPropagation()}>
            <p className="k2-p">
              <b>{warning}</b>
              {"\n答えを表示すると、この大問の得点が記録されます。"}
            </p>
            <button className="start-btn" onClick={() => setWarning(null)}>
              入力に戻る
            </button>
            <button
              className="home-btn"
              onClick={() => {
                setWarning(null);
                setRevealed(true);
              }}
            >
              答え合わせをする
            </button>
          </div>
        </div>
      )}
      {picking && (
        <div className="k2-sheet-bg" onClick={() => setPicking(null)}>
          <div className="k2-sheet" style={canPeek && peek.open ? { maxHeight: `calc(100dvh - ${peek.box.height}px)` } : undefined} onClick={(e) => e.stopPropagation()}>
            <div className="k2-cap">勘定科目を選ぶ</div>
            <div className="k2-acc k2-acc-pick">
              {pickerOptions(picking).map(([code, name, shown]) => (
                <button
                  key={code}
                  onClick={() => {
                    set(picking, code);
                    setPicking(null);
                  }}
                >
                  {shown && <b>{code}</b>}
                  {name}
                </button>
              ))}
              <button
                onClick={() => {
                  set(picking, "");
                  setPicking(null);
                }}
              >
                消す
              </button>
            </div>
          </div>
        </div>
      )}
      {zoom && (
        <ImageViewer
          src={zoom}
          naturalWidth={1300}
          onClose={() => setZoom(null)}
        />
      )}
    </section>
  );
}
