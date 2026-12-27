import { useState } from "react";
import { queueFor, type Subject } from "../lib/schedule";
import type { RecordsState } from "../lib/records";
import { SUBJECT_LABEL, type FullQuestion, type Grade } from "./types";

// 2級は大問の番号で分ける（仕訳だけ続けて解ける）。第3・4問は回によって中身が入れ替わる
const KYU2_GROUPS: [number, string][] = [
  [1, "第1問 仕訳"],
  [2, "第2問 計算"],
  [3, "第3問 原価計算・勘定記入など"],
  [4, "第4問 原価計算・用語など"],
  [5, "第5問 精算表"],
];

// 大問の回の一覧。押した1題だけを始める（2026-12-27 CEO「大問別に回の一覧を追加して」）
export function Rounds({
  title,
  questions,
  records,
  onBack,
  onAll,
  onPick,
}: {
  title: string;
  questions: FullQuestion[];
  records: RecordsState;
  onBack: () => void;
  onAll: () => void;
  onPick: (question: FullQuestion) => void;
}) {
  const due = queueFor("review", questions, records.questionRecords, new Date());
  const status = (question: FullQuestion) => {
    const last = records.questionRecords[question.id];
    if (!last) return "まだ解いていない";
    const date = new Date(last.answeredAt);
    const isDue = due.some((q) => q.id === question.id);
    return `前回 ${last.score}／${last.points}点（${date.getMonth() + 1}/${date.getDate()}）${isDue ? "・復習の時期" : ""}`;
  };
  return (
    <section className="home-pad">
      <div className="bar">
        <button className="back" aria-label="大問の選択に戻る" onClick={onBack}>
          ←
        </button>
        <div className="ttl">{title}</div>
      </div>
      <button className="start-btn" onClick={onAll}>
        {`${questions.length}題を続けて解く`}
      </button>
      <div className="slab">回を選んで1題だけ解く</div>
      <div className="stack">
        {[...questions]
          .sort((a, b) => b.round - a.round)
          .map((question) => (
            <button className="card" key={question.id} onClick={() => onPick(question)}>
              <h2>{`第${question.round}回`}</h2>
              <p>{status(question)}</p>
              <span className="go">解く →</span>
            </button>
          ))}
      </div>
    </section>
  );
}

export function Cats({
  questions,
  grade,
  records,
  onBack,
  onStart,
  onPick,
}: {
  questions: FullQuestion[];
  grade: Grade;
  records: RecordsState;
  onBack: () => void;
  onStart: (subject: Subject, no?: number) => void;
  onPick: (question: FullQuestion) => void;
}) {
  const [openNo, setOpenNo] = useState<number | null>(null); // 回の一覧を開いている大問（2級だけ）
  const groups: { key: string; title: string; subject: Subject; no?: number }[] =
    grade === 1
      ? (["zaibun", "zaihyou", "genka"] as Subject[]).map((subject) => ({
          key: subject,
          title: SUBJECT_LABEL[subject],
          subject,
        }))
      : KYU2_GROUPS.map(([no, title]) => ({ key: `${no}`, title, subject: "kyu2", no }));
  const open = groups.find((group) => group.no !== undefined && group.no === openNo);
  if (open)
    return (
      <Rounds
        title={open.title}
        questions={questions.filter((q) => !q.mock && q.subject === open.subject && q.no === open.no)}
        records={records}
        onBack={() => setOpenNo(null)}
        onAll={() => onStart(open.subject, open.no)}
        onPick={onPick}
      />
    );
  const due = queueFor("review", questions, records.questionRecords, new Date());
  return (
    <section className="home-pad">
      <div className="bar">
        <button className="back" onClick={onBack}>
          ←
        </button>
        <div className="ttl">{grade === 1 ? "科目を選択" : "大問を選択"}</div>
      </div>
      <div className="stack">
        {groups.map((group) => {
          const match = (q: { subject: Subject; no: number }) =>
            q.subject === group.subject && (group.no === undefined || q.no === group.no);
          const all = questions.filter((q) => !q.mock && match(q));
          const done = all.filter((q) => records.questionRecords[q.id]).length;
          const dueCount = due.filter(match).length;
          return (
            <button
              className="card"
              disabled={!all.length}
              key={group.key}
              onClick={() => (group.no === undefined ? onStart(group.subject) : setOpenNo(group.no))}
            >
              <h2>{group.title}</h2>
              <p>
                {all.length
                  ? `${all.length}題中 ${done}題解いた・${dueCount}題は復習の時期`
                  : "収録なし"}
              </p>
              <span className="go">{group.no === undefined ? "解く →" : "回を選ぶ →"}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
