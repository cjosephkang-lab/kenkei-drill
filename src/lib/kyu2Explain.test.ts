import { describe, expect, it } from "vitest";
import type { Kyu2Data } from "./kyu2";
import { askPrompt, askUrl, explainByPart, openAsk } from "./kyu2Explain";

const data: Kyu2Data = {
  title: "仕訳",
  problem: [
    { t: "p", text: "次の取引を仕訳しなさい。" },
    {
      t: "choices",
      title: "勘定科目群",
      items: [
        ["Ａ", "現金"],
        ["Ｂ", "当座預金"],
        ["Ｓ", "社債"],
      ],
    },
  ],
  parts: [
    {
      kind: "journal",
      label: "(1)",
      prompt: "現金を預け入れた。",
      debit: [["Ｂ", 100]],
      credit: [["Ａ", 100]],
    },
    {
      kind: "number",
      label: "(2)",
      prompt: "利益は￥【　】である。",
      prefix: "￥",
      a: 10800,
    },
  ],
  explain: [
    {
      label: "(2)",
      title: "利益",
      blocks: [{ t: "p", text: "売上から原価を引く。" }],
    },
    {
      label: "1.",
      blocks: [
        {
          t: "table",
          rows: [
            ["借方", "金額"],
            ["現金", "100"],
          ],
        },
      ],
    },
    {
      label: "(1)",
      title: "預け入れ",
      blocks: [{ t: "p", text: "当座預金が増える。" }],
    },
  ],
};

describe("解説を答える欄に割り当てる", () => {
  it("label が同じ欄の下に出し、合わない物は最後にまとめる", () => {
    const { byPart, rest } = explainByPart(data);
    expect(byPart.get(0)?.map((s) => s.title)).toEqual(["預け入れ"]);
    expect(byPart.get(1)?.map((s) => s.title)).toEqual(["利益"]);
    expect(rest.map((s) => s.label)).toEqual(["1."]);
  });

  it("「問２」の解説は「問２ 1」〜「問２ 3」をまとめた物として最後の欄の下に出し、聞く文には3つの答えを入れる", () => {
    const grouped: Kyu2Data = {
      ...data,
      parts: [
        { kind: "number", label: "問１", a: 1000 },
        { kind: "number", label: "問２ 1", a: 2000 },
        { kind: "number", label: "問２ 2", a: 3000 },
        { kind: "number", label: "問２ 3", a: 4000 },
      ],
      explain: [{ label: "問２", blocks: [{ t: "p", text: "まとめ" }] }],
    };
    const { byPart, rest } = explainByPart(grouped);
    expect([...byPart.keys()]).toEqual([3]);
    expect(rest).toEqual([]);
    const text = askPrompt(grouped, "x", grouped.explain![0]);
    expect(text).toContain("2,000");
    expect(text).toContain("4,000");
    expect(text).not.toContain("1,000");
  });

  it("解説が無い大問は空", () => {
    const { byPart, rest } = explainByPart({ ...data, explain: undefined });
    expect(byPart.size).toBe(0);
    expect(rest).toEqual([]);
  });
});

describe("ChatGPT に聞く文", () => {
  it("問題・その欄の正しい答え・解説を入れる", () => {
    const text = askPrompt(data, "第38回 第1問", data.explain![2]);
    expect(text).toContain("第38回 第1問");
    expect(text).toContain("次の取引を仕訳しなさい。");
    expect(text).toContain("Ａ 現金");
    expect(text).toContain("現金を預け入れた。");
    expect(text).toContain("借方 Ｂ 当座預金 100");
    expect(text).toContain("貸方 Ａ 現金 100");
    expect(text).toContain("当座預金が増える。");
    expect(text).not.toContain("売上から原価を引く。"); // ほかの欄の解説は入れない
  });

  it("欄に対応しない解説（精算表の整理事項など）は表も文字にし、すべての欄の正しい答えを入れる", () => {
    const text = askPrompt(data, "第38回 第5問", data.explain![1]);
    expect(text).toContain("借方 | 金額");
    expect(text).toContain("現金 | 100");
    expect(text).toContain("借方 Ｂ 当座預金 100");
    expect(text).toContain("￥10,800");
  });

  it("数の欄の答えは単位つき", () => {
    expect(askPrompt(data, "x", data.explain![0])).toContain("￥10,800");
  });

  it("いちばん長い解説（URL で約2万2千字）まで入力欄に入れ、それより長すぎる文だけ新しい会話を開く", () => {
    expect(askUrl("短い")).toBe(
      `https://chatgpt.com/?q=${encodeURIComponent("短い")}`,
    );
    expect(askUrl("あ".repeat(2600))).toContain("?q=");
    expect(askUrl("あ".repeat(4000))).toBe("https://chatgpt.com/");
  });
});

describe("ChatGPT を開く先", () => {
  const fakeWindow = (standalone?: boolean) => {
    const opened: string[] = [];
    const win = {
      navigator: { standalone },
      location: { href: "" },
      open: (url: string) => void opened.push(url),
    };
    return { win: win as unknown as Window, opened };
  };

  it("iPhone のホーム画面から開いたアプリでは、ChatGPT アプリを開いて質問を渡す（ブラウザを開かない）", () => {
    const { win, opened } = fakeWindow(true);
    openAsk("短い", win);
    expect(win.location.href).toBe(`com.openai.chat://chatgpt.com/?prompt=${encodeURIComponent("短い")}`);
    expect(opened).toEqual([]);
  });

  it("URL に入らない長い質問の時は、ChatGPT アプリだけを開く（質問はコピー済みなので貼り付ける）", () => {
    const { win } = fakeWindow(true);
    openAsk("あ".repeat(4000), win);
    expect(win.location.href).toBe("com.openai.chat://chatgpt.com/");
  });

  it.each([undefined, false])("ブラウザで開いている時（standalone=%s）は、別タブで開く", (standalone) => {
    const { win, opened } = fakeWindow(standalone);
    openAsk("短い", win);
    expect(opened).toEqual([askUrl("短い")]);
    expect(win.location.href).toBe("");
  });
});

describe("ChatGPT に聞く文に電卓の打ち方を頼む", () => {
  it("手元の電卓の機種と、キーの順番での打ち方を頼む文が入る", () => {
    const text = askPrompt(data, "第38回 第2問", data.explain![0]);
    expect(text).toContain("カシオ MW-12A");
    expect(text).toContain("キーを押す順番");
  });
});

