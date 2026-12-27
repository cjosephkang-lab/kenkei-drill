// 答え合わせの後「次の間違いへ」で止まる所（2026-12-27）。画面の data-stop と同じ名前を、上から順に返す
// 小問は "欄"、表は "欄:行"（1行に間違いがいくつあっても1か所）、カードで入力する原価計算の表は入力欄のキー
import { costCards, costKind, typedIntoAuto } from "./costTable";
import type { Kyu2Data, Kyu2Inputs, Kyu2Unit } from "./kyu2";

export const wrongStops = (data: Kyu2Data, inputs: Kyu2Inputs, units: Kyu2Unit[]): string[] => {
  const wrong = units.filter((unit) => !unit.ok).map((unit) => unit.key);
  return data.parts.flatMap((part, i) => {
    const keys = wrong.filter((key) => key === `${i}` || key.startsWith(`${i}:`));
    if (part.kind !== "table") return keys;
    if (costKind(part) && !typedIntoAuto(part, i, inputs)) {
      const fields = costCards(part, i).flatMap((card) => card.fields.map(([key]) => key)).filter((key) => keys.includes(key));
      if (fields.length) return fields;
    }
    return [...new Set(keys.map((key) => key.split(":").slice(0, 2).join(":")))];
  });
};
