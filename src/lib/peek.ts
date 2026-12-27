// 入力しながら問題文を見る（2026-12-27 CEO。手軽さで比較し、上に問題文を固定する形に決定）
import { useEffect, useRef, useState } from "react";
import type { Kyu2Data } from "./kyu2";

// 資料の表か長い文がある大問（第3〜5問）。勘定科目群は科目を選ぶ画面に出るので数えない
export const hasReference = (data: Pick<Kyu2Data, "problem">) =>
  data.problem.some((block) => block.t === "table") ||
  data.problem.reduce((sum, block) => sum + (block.t === "p" ? block.text.length : 0), 0) > 250;

export const panelHeight = (visible: number) => Math.min(300, Math.round(visible / 2));

const GAP = 12;
export const scrollToShow = (field: { top: number; bottom: number }, view: { top: number; bottom: number }) =>
  field.top < view.top + GAP ? field.top - view.top - GAP : field.bottom > view.bottom - GAP ? field.bottom - view.bottom + GAP : 0;

// iPhone はキーボードが出ても画面の高さが変わらず、見えている範囲（visualViewport）だけが縮んで動く。
// 問題文をその範囲の上端に合わせ、入力中の欄が問題文とキーボードの間に見えるようにする
export function usePeek() {
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState({ top: 0, height: 0 });
  const reading = useRef(0); // 前に見ていた位置
  const measure = () => {
    const view = window.visualViewport;
    const visible = view?.height ?? window.innerHeight;
    return { top: view?.offsetTop ?? 0, height: panelHeight(visible), visible };
  };
  useEffect(() => {
    if (!open) return;
    const view = window.visualViewport;
    const place = () => {
      const { top, height } = measure();
      setBox((old) => (old.top === top && old.height === height ? old : { top, height }));
    };
    const show = () => {
      place();
      const field = document.activeElement;
      if (!(field instanceof HTMLInputElement)) return;
      const { top, height, visible } = measure();
      const by = scrollToShow(field.getBoundingClientRect(), { top: top + height, bottom: top + visible });
      if (by) window.scrollBy({ top: by });
    };
    place();
    view?.addEventListener("resize", show);
    view?.addEventListener("scroll", place);
    document.addEventListener("focusin", show);
    return () => {
      view?.removeEventListener("resize", show);
      view?.removeEventListener("scroll", place);
      document.removeEventListener("focusin", show);
    };
  }, [open]);
  // 開いた分だけ画面を動かし、見ていた入力欄が問題文の下に隠れないようにする。閉じたら戻す
  const toggle = () => {
    const { top, height } = measure();
    setBox({ top, height });
    setOpen(!open);
    window.scrollBy({ top: open ? height : -height });
  };
  return { open, box, reading, toggle, close: () => setOpen(false) };
}
