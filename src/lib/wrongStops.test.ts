import { describe, expect, it } from "vitest";
import { gradeQuestion, type Kyu2Data, type Kyu2Inputs } from "./kyu2";
import { wrongStops } from "./wrongStops";

const stops = (data: Kyu2Data, inputs: Kyu2Inputs) =>
  wrongStops(data, inputs, gradeQuestion(data, 20, inputs).units);

describe("次の間違いへ: 移動する所", () => {
  it("小問は1つにつき1か所。合っている小問は飛ばす", () => {
    const data: Kyu2Data = {
      title: "計算", problem: [],
      parts: [
        { kind: "number", label: "(1)", a: 1 },
        { kind: "number", label: "(2)", a: 2 },
        { kind: "symbol", label: "(3)", choices: ["Ａ", "Ｂ"], a: "Ａ" },
      ],
    };
    expect(stops(data, { "0": "9", "1": "2", "2": "Ｂ" })).toEqual(["0", "2"]);
    expect(stops(data, { "0": "1", "1": "2", "2": "Ａ" })).toEqual([]);
  });
  it("表は行ごとに1か所（同じ行の間違いをまとめる）", () => {
    const data: Kyu2Data = {
      title: "表", problem: [],
      parts: [{ kind: "table", label: "損益勘定", rows: [["売上", { a: [1] }, { a: [2] }], ["原価", { a: [3] }, { a: [4] }]] }],
    };
    expect(stops(data, {})).toEqual(["0:0", "0:1"]);
    expect(stops(data, { "0:0:1": "1", "0:0:2": "2" })).toEqual(["0:1"]);
  });
  it("カードで入力する原価計算表は、入力した欄で止まり、アプリが足した表の行では止まらない", () => {
    const data: Kyu2Data = {
      title: "原価", problem: [],
      parts: [{
        kind: "table", label: "工事別原価計算表", head: [["", "No.1", "計"]],
        rows: [["材料費", { a: [10] }, { a: [10] }], ["労務費", { a: [20] }, { a: [20] }], ["完成工事原価", { a: [30] }, { a: [30] }]],
      }],
    };
    expect(stops(data, { "0:0:1": "10", "0:1:1": "5" })).toEqual(["0:1:1"]);
  });
});
