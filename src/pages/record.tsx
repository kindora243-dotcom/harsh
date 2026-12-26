import { niceDate, pct, type StudentRecord } from "../api.ts";
import { Badge, Card, Meter, type Tone } from "../ui.tsx";
import { Avatar } from "./people.tsx";

/** A student's profile, attendance and grades. Used by admins and by the child's own parent. */
export function RecordView({ r: { student: s, attendance: a, grades }, tone }: { r: StudentRecord; tone: Tone }) {
  const rate = a.marked ? (a.present / a.marked) * 100 : null;
  const average = grades.length ? grades.reduce((n, g) => n + (g.score / g.maxScore) * 100, 0) / grades.length : null;
  const parent = [s.parentName, s.parentEmail, s.parentPhone].filter(Boolean);
  return <>
    <Card>
      <div className="between"><Avatar name={s.name} tone={tone} /><span className="grow"><h2>{s.name}</h2><small>{s.className}</small></span></div>
      <dl>
        <dt>Roll number</dt><dd>{s.rollNo ?? "Not recorded"}</dd>
        <dt>Date of birth</dt><dd>{s.dateOfBirth ? niceDate(s.dateOfBirth) : "Not recorded"}</dd>
        <dt>Parent</dt><dd>{parent.length ? parent.map((p) => <div key={p}>{p}</div>) : "Not recorded"}</dd>
      </dl>
    </Card>
    <Card>
      <div className="between"><h2>Attendance</h2>{rate !== null && <b className="figure green">{pct(rate)}</b>}</div>
      {rate === null ? <p className="muted">No attendance recorded yet, so a rate cannot be calculated.</p> : <>
        <Meter value={rate} tone="green" label={`${pct(rate)} attendance`} />
        <p>Present on {a.present} of {a.marked} marked {a.marked === 1 ? "day" : "days"}</p>
        <details><summary>Recent days</summary><ul className="plain">{a.recent.map((d) => <li key={d.date} className="between"><span>{niceDate(d.date)}</span><Badge tone={d.status === "present" ? "green" : "red"}>{d.status === "present" ? "Present" : "Absent"}</Badge></li>)}</ul></details>
      </>}
    </Card>
    <Card>
      <div className="between"><h2>Grades</h2>{average !== null && <b className="figure violet">{pct(average)}</b>}</div>
      {average === null ? <p className="muted">No grades recorded yet, so an average cannot be calculated.</p> : <>
        <p>Average of {grades.length} scored {grades.length === 1 ? "assessment" : "assessments"}</p>
        <ul className="plain">{grades.map((g) => <li key={g.id} className="between"><span><b>{g.subject}: {g.title}</b><small>{g.term} · {niceDate(g.date)}</small></span><b className="nowrap">{g.score} / {g.maxScore}</b></li>)}</ul>
      </>}
    </Card>
  </>;
}
