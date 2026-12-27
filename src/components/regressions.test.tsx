import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Result } from "./Result";
import { Today } from "./Today";
import { Question } from "./Question";
import { Kyu2Question } from "./Kyu2Question";
import { AskGemini } from "./AskGemini";
import { Cats, Rounds } from "./Cats";
import type { FullQuestion } from "./types";
import { loadRecords } from "../lib/records";

const question: FullQuestion = {
  id: "38-a-1",
  examId: "38-a",
  round: 38,
  subject: "zaibun",
  no: 1,
  points: 20,
  problem: [],
  answer: [],
  explain: [],
  items: [],
};
const noop = () => {};

describe("画面の回帰", () => {
  it("単一回の範囲・実際の模試科目数・未収録科目・空のモードを表示する", () => {
    const html = renderToStaticMarkup(
      <Today
        grade={1}
        onGrade={noop}
        index={{
          version: 1,
          examDate: "2027-03-14",
          exams: [
            {
              id: "mock-a",
              round: 39,
              date: "2026-09-01",
              subject: "zaibun",
              mock: true,
              questions: [{ no: 1, points: 20 }],
            },
          ],
        }}
        questions={[question]}
        records={{
          questionRecords: {},
          studySessions: [],
          mockScores: {},
          settings: { dailyGoalMinutes: 60 },
        }}
        days={100}
        todayMinutes={0}
        onStart={noop}
        onMode={noop}
        onNavigate={noop}
        onGoal={noop}
      />,
    );
    expect(html).toContain("過去問（第38回）");
    expect(html).toContain("1 科目");
    expect(html).toContain("収録なし");
    expect(html).not.toContain("0／0題");
    expect(html).toMatch(/class="mode" disabled=""[^>]*><div class="m-t">復習/);
  });

  it("2級のホームは模試を出さず、大問別と2級の予想点を出す", () => {
    const html = renderToStaticMarkup(
      <Today
        grade={2}
        onGrade={noop}
        index={{ version: 1, examDate: "2027-03-14", exams: [] }}
        questions={[{ ...question, id: "382-1", examId: "382", subject: "kyu2", mock: false }]}
        records={loadRecords()}
        days={100}
        todayMinutes={0}
        onStart={noop}
        onMode={noop}
        onNavigate={noop}
        onGoal={noop}
      />,
    );
    expect(html).toContain("建設業経理士2級の過去問");
    expect(html).not.toContain("grade-switch"); // 1級は非表示（2026-10-31 CEO）なので切り替えを出さない
    expect(html).toContain("大問別");
    expect(html).not.toContain("模試");
    expect(html).not.toContain("財務分析");
    expect(html).toContain("<span>2級</span>");
  });

  it("大問の現在位置と全体数から進行表示を計算する", () => {
    const html = renderToStaticMarkup(
      <Question
        question={question}
        selected={{}}
        setSelected={noop}
        revealed={false}
        setRevealed={noop}
        elapsed={0}
        onFinish={noop}
        onBack={noop}
        position={2}
        total={4}
      />,
    );
    expect(html).toContain("2 / 4");
    expect(html).toContain("width:50%");
  });
});

it("結果画面に全問の合計と実際の連続学習日数を表示する", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 30, 12));
  try {
    const sessions = [29, 30].map((day) => ({
      questionId: `q-${day}`,
      subject: "zaibun" as const,
      startedAt: new Date(2026, 9, day, 10).toISOString(),
      completedAt: new Date(2026, 9, day, 10, 2).toISOString(),
      score: 14,
      points: 20,
    }));
    const html = renderToStaticMarkup(
      <Result
        session={{
          queue: [question, { ...question, id: "q2" }],
          index: 2,
          results: [
            { score: 10, points: 20 },
            { score: 14, points: 20 },
          ],
          name: "復習",
        }}
        records={{
          questionRecords: {},
          studySessions: sessions,
          mockScores: {},
          settings: { dailyGoalMinutes: 60 },
        }}
        todayMinutes={2}
        onContinue={noop}
        onHome={noop}
      />,
    );
    expect(html).toContain("60%");
    expect(html).toContain("24 / 40");
    expect(html).toContain("<strong>2</strong><span>解いた大問</span>");
    expect(html).toContain("<strong>2</strong><span>連続学習（日）</span>");
  } finally {
    vi.useRealTimers();
  }
});

describe("計算ミスの印", () => {
  const kyu2: FullQuestion = {
    ...question,
    id: "382-2",
    examId: "382",
    subject: "kyu2",
    no: 2,
    points: 12,
    kyu2: {
      title: "計算",
      problem: [{ t: "p", text: "利益を求めなさい。" }],
      parts: [{ kind: "number", label: "(1)", a: 10800 }],
    },
  };
  const stub = (values: Record<string, string>) =>
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: { getItem: (key: string) => values[key] ?? null, setItem: noop, removeItem: noop },
    });
  const render = (review: boolean) =>
    renderToStaticMarkup(
      <Kyu2Question
        question={kyu2}
        elapsed={0}
        position={1}
        total={1}
        onFinish={() => true}
        onRestart={() => true}
        onLeave={() => true}
        returning={false}
        onBack={noop}
        review={review}
        onNext={noop}
      />,
    );

  it("答え合わせで落とした欄がある時だけ印を出し、振り返りでは出さない", () => {
    stub({ "kenkei-drill.kyu2-revealed.v1.382-2": "1" });
    expect(render(false)).toContain("計算ミス（電卓の打ち間違いを含む）で落とした欄がある");
    expect(render(true)).not.toContain("計算ミス（電卓の打ち間違いを含む）");
    stub({
      "kenkei-drill.kyu2-revealed.v1.382-2": "1",
      "kenkei-drill.kyu2-draft.v1.382-2": JSON.stringify({ "0": "10800" }),
    });
    expect(render(false)).not.toContain("計算ミス（電卓の打ち間違いを含む）"); // 全問正解
  });

  it("付けた印は画面を離れて戻っても残る", () => {
    stub({
      "kenkei-drill.kyu2-revealed.v1.382-2": "1",
      "kenkei-drill.kyu2-calc-miss.v1.382-2": "1",
    });
    expect(render(false)).toMatch(/<input type="checkbox" checked=""/);
  });

  it("2級のホームに直近14日の計算ミスの回数を出す", () => {
    const at = new Date().toISOString();
    const html = renderToStaticMarkup(
      <Today
        grade={2}
        onGrade={noop}
        index={{ version: 1, examDate: "2027-03-14", exams: [] }}
        questions={[kyu2]}
        records={{
          questionRecords: {},
          studySessions: [
            { questionId: kyu2.id, subject: "kyu2", attemptId: "x", startedAt: at, completedAt: at, score: 0, points: 12, calcMiss: true },
            { questionId: kyu2.id, subject: "kyu2", attemptId: "y", startedAt: at, completedAt: at, score: 12, points: 12 },
          ],
          mockScores: {},
          settings: { dailyGoalMinutes: 60 },
        }}
        days={100}
        todayMinutes={0}
        onStart={noop}
        onMode={noop}
        onNavigate={noop}
        onGoal={noop}
      />,
    );
    expect(html).toContain("直近14日の計算ミス");
    expect(html).toContain("1／2題");
  });
});

describe("解説について Gemini に聞く", () => {
  it("聞く前はボタンだけを出す", () => {
    const html = renderToStaticMarkup(<AskGemini prompt={() => "質問"} />);
    expect(html).toContain("この解説を Gemini に聞く");
    expect(html).not.toContain("API キー");
  });
});

describe("大問別で回を指定する", () => {
  const of = (round: number, no = 2): FullQuestion => ({
    ...question, id: `${round}2-${no}`, examId: `${round}2`, round, no, subject: "kyu2", points: 14,
  });
  const records = {
    ...loadRecords(),
    questionRecords: {
      "372-2": {
        questionId: "372-2", subject: "kyu2" as const, score: 8, points: 14, firstLook: true,
        answeredAt: new Date(2026, 11, 23, 12).toISOString(),
        nextReviewAt: new Date(2026, 11, 24, 12).toISOString(),
      },
    },
  };

  it("2級の大問を押すと回の一覧に進む（すぐには始まらない）", () => {
    const html = renderToStaticMarkup(
      <Cats questions={[of(38)]} grade={2} records={records} onBack={noop} onStart={noop} onPick={noop} />,
    );
    expect(html).toContain("回を選ぶ →");
  });

  it("回を新しい順に並べ、前回の得点と日付・復習の時期・まだ解いていないことを出す", () => {
    const html = renderToStaticMarkup(
      <Rounds title="第2問 計算" questions={[of(37), of(38)]} records={records} onBack={noop} onAll={noop} onPick={noop} />,
    );
    expect(html).toContain("第2問 計算");
    expect(html).toContain("2題を続けて解く");
    expect(html.indexOf("第38回")).toBeLessThan(html.indexOf("第37回"));
    expect(html).toMatch(/第38回<\/h2><p>まだ解いていない</);
    expect(html).toMatch(/第37回<\/h2><p>前回 8／14点（12\/23）・復習の時期</);
  });
});
