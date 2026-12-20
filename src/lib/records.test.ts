import { beforeEach, describe, expect, it } from "vitest";
import {
  addStudyRecord,
  countCalcMisses,
  exportRecords,
  importRecords,
  loadRecords,
  saveRecords,
  studyMinutesByDay,
  studyStreak,
  type RecordsState,
} from "./records";

const empty: RecordsState = {
  questionRecords: {},
  studySessions: [],
  mockScores: {},
  settings: { dailyGoalMinutes: 60 },
};
beforeEach(() => {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      clear: () => data.clear(),
    },
  });
});

describe("localStorage記録", () => {
  it("読み書きと書き出し/読み込みができる", () => {
    saveRecords(empty);
    expect(loadRecords()).toEqual(empty);
    expect(importRecords(exportRecords(empty))).toEqual(empty);
  });
  it("1大問あたり60分で日別学習時間を打ち切る", () => {
    const next = addStudyRecord(empty, {
      questionId: "a",
      subject: "zaibun",
      startedAt: "2026-10-20T00:00:00Z",
      completedAt: "2026-10-20T02:00:00Z",
      score: 10,
      points: 20,
    });
    expect(studyMinutesByDay(next.studySessions)["2026-10-20"]).toBe(60);
  });

  it("日付をまたぐ学習時間をローカル日付ごとに分ける", () => {
    const next = addStudyRecord(empty, {
      questionId: "a",
      subject: "zaibun",
      startedAt: "2026-10-20T23:30:00+09:00",
      completedAt: "2026-10-21T01:30:00+09:00",
      score: 10,
      points: 20,
    });
    expect(studyMinutesByDay(next.studySessions)).toEqual({
      "2026-10-20": 30,
      "2026-10-21": 30,
    });
  });

  it("離脱と再開を繰り返しても同じ大問は合計60分で打ち切る", () => {
    const next = addStudyRecord(
      addStudyRecord(empty, {
        questionId: "a",
        subject: "zaibun",
        startedAt: "2026-10-20T00:00:00Z",
        completedAt: "2026-10-20T00:45:00Z",
        score: 10,
        points: 20,
      }),
      {
        questionId: "a",
        subject: "zaibun",
        startedAt: "2026-10-20T01:00:00Z",
        completedAt: "2026-10-20T01:45:00Z",
        score: 10,
        points: 20,
      },
    );
    expect(studyMinutesByDay(next.studySessions)).toEqual({ "2026-10-20": 60 });
  });

  it("別の解答は同じ大問でもそれぞれ60分まで日別に集計する", () => {
    const first = addStudyRecord(empty, {
      questionId: "a",
      subject: "zaibun",
      attemptId: "attempt-1",
      startedAt: "2026-10-20T00:00:00Z",
      completedAt: "2026-10-20T02:00:00Z",
      score: 10,
      points: 20,
    });
    const next = addStudyRecord(first, {
      questionId: "a",
      subject: "zaibun",
      attemptId: "attempt-2",
      startedAt: "2026-10-21T00:00:00Z",
      completedAt: "2026-10-21T02:00:00Z",
      score: 10,
      points: 20,
    });
    expect(studyMinutesByDay(next.studySessions)).toEqual({
      "2026-10-20": 60,
      "2026-10-21": 60,
    });
  });

  it("firstLookの初見記録を移行し、最新の復習得点を初見値にしない", () => {
    const legacy: RecordsState = {
      ...empty,
      questionRecords: {
        a: {
          questionId: "a",
          subject: "zaibun",
          answeredAt: "2026-10-20T00:00:00.000Z",
          score: 8,
          points: 20,
          firstLook: true,
        },
      },
    };
    saveRecords(legacy);
    const loaded = loadRecords();
    expect(loaded.questionRecords.a.firstLookScore).toBe(8);
    expect(loaded.questionRecords.a.firstLookPoints).toBe(20);
    expect(loaded.questionRecords.a.firstLookAnsweredAt).toBe(
      "2026-10-20T00:00:00.000Z",
    );
  });

  it("不正なインポートは詳細な形式エラーにする", () => {
    expect(() =>
      importRecords(
        JSON.stringify({
          version: 1,
          records: {
            questionRecords: [],
            studySessions: [],
            mockScores: {},
            settings: {},
          },
        }),
      ),
    ).toThrow("記録ファイルの形式が正しくありません");
  });

  it("保存失敗は例外を呼び出し元へ返す", () => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        setItem: () => {
          throw new Error("quota");
        },
        getItem: () => null,
      },
    });
    expect(() => saveRecords(empty)).toThrow("quota");
  });

  it("今日または昨日から連続して学習した日数を数える", () => {
    const sessions = [
      {
        questionId: "a",
        subject: "zaibun" as const,
        startedAt: "2026-10-27T10:00:00+09:00",
        completedAt: "2026-10-27T10:02:00+09:00",
        score: 1,
        points: 2,
      },
      {
        questionId: "b",
        subject: "zaibun" as const,
        startedAt: "2026-10-28T10:00:00+09:00",
        completedAt: "2026-10-28T10:02:00+09:00",
        score: 1,
        points: 2,
      },
      {
        questionId: "c",
        subject: "zaibun" as const,
        startedAt: "2026-10-29T10:00:00+09:00",
        completedAt: "2026-10-29T10:02:00+09:00",
        score: 1,
        points: 2,
      },
    ];
    expect(studyStreak(sessions, new Date("2026-10-29T23:59:00+09:00"))).toBe(
      3,
    );
    expect(studyStreak(sessions, new Date("2026-10-30T09:00:00+09:00"))).toBe(
      3,
    );
  });

  it("一昨日が空いていれば連続日数は0になる", () => {
    const sessions = [
      {
        questionId: "a",
        subject: "zaibun" as const,
        startedAt: "2026-10-27T10:00:00+09:00",
        completedAt: "2026-10-27T10:02:00+09:00",
        score: 1,
        points: 2,
      },
    ];
    expect(studyStreak(sessions, new Date("2026-10-30T09:00:00+09:00"))).toBe(
      0,
    );
  });
});

describe("計算ミスの集計", () => {
  const session = (
    attemptId: string,
    completedAt: string,
    extra: Partial<RecordsState["studySessions"][number]> = {},
  ) => ({
    questionId: attemptId,
    subject: "kyu2" as const,
    attemptId,
    startedAt: completedAt,
    completedAt,
    score: 10,
    points: 20,
    ...extra,
  });
  const now = new Date("2026-12-21T12:00:00+09:00");

  it("直近14日の2級の答え合わせを1回ずつ数え、計算ミスの印がある回を数える", () => {
    const sessions = [
      // 同じ回が2つの記録に分かれていても1回と数える
      session("a", "2026-12-20T10:00:00+09:00", { calcMiss: true }),
      session("a", "2026-12-20T10:30:00+09:00", { calcMiss: true }),
      session("b", "2026-12-19T10:00:00+09:00"),
      session("c", "2026-12-10T10:00:00+09:00", { calcMiss: true }),
      // 14日より前と、1級の記録は数えない
      session("d", "2026-12-01T10:00:00+09:00", { calcMiss: true }),
      { ...session("e", "2026-12-20T10:00:00+09:00", { calcMiss: true }), subject: "genka" as const },
    ];
    expect(countCalcMisses(sessions, "kyu2", now)).toEqual({ answered: 3, missed: 2 });
  });
});

