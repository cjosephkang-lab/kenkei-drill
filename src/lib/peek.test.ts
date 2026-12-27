import { describe, expect, it } from "vitest";
import { hasReference, panelHeight, scrollToShow } from "./peek";

describe("入力しながら問題文を見る", () => {
  it("資料の表か長い文がある大問だけに出す（小問ごとに問題文が付く大問・勘定科目群だけの大問には出さない）", () => {
    const base = { title: "", parts: [] };
    expect(hasReference({ ...base, problem: [{ t: "p", text: "次の【 】に入る数値を計算しなさい。" }] })).toBe(false);
    expect(hasReference({ ...base, problem: [{ t: "choices", title: "勘定科目群", items: [["Ａ", "現金".repeat(200)]] }] })).toBe(false);
    expect(hasReference({ ...base, problem: [{ t: "table", rows: [["工事番号", "No.301"]] }] })).toBe(true);
    expect(hasReference({ ...base, problem: [{ t: "p", text: "決".repeat(251) }] })).toBe(true);
  });
  it("問題文の高さは、キーボードが出ている時も入力欄が見えるように画面の見える範囲の半分弱にする", () => {
    expect(panelHeight(797)).toBe(300); // キーボードなし（上限）
    expect(panelHeight(462)).toBe(231); // 数字キーボードあり
  });
  it("入力中の欄が問題文かキーボードに隠れる時だけ、見える所まで動かす量を返す", () => {
    const view = { top: 231, bottom: 462 };
    expect(scrollToShow({ top: 260, bottom: 300 }, view)).toBe(0);
    expect(scrollToShow({ top: 200, bottom: 240 }, view)).toBe(-43); // 12px の余白をあけて下へ
    expect(scrollToShow({ top: 440, bottom: 480 }, view)).toBe(30);
  });
});
