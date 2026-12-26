import { useState } from "react";
import { pct, shiftDate, today, useApi, type ClassRow } from "../api.ts";
import { Card, Empty, Field, Load, Meter, Page, type Tone } from "../ui.tsx";

export function Reports() {
  const [tab, setTab] = useState<"attendance" | "academic">("attendance");
  const classes = useApi<ClassRow[]>("/classes");
  return (
    <Page title="Reports" back="/more">
      <div className="tabs" role="group" aria-label="Report type">
        <button aria-pressed={tab === "attendance"} onClick={() => setTab("attendance")}>Attendance</button>
        <button aria-pressed={tab === "academic"} onClick={() => setTab("academic")}>Academic</button>
      </div>
      <Load from={classes}>{(rows) => tab === "attendance" ? <AttendanceReport classes={rows} /> : <AcademicReport classes={rows} />}</Load>
    </Page>
  );
}

function Line({ name, value, tone, detail, missing }: { name: string; value: number | null; tone: Tone; detail: string; missing: string }) {
  return <div className="line"><div className="between"><b>{name}</b>{value === null ? <span className="muted">{missing}</span> : <b className={`figure ${tone}`}>{pct(value)}</b>}</div>
    {value !== null && <><Meter value={value} tone={tone} label={`${name}: ${pct(value)}`} /><small>{detail}</small></>}</div>;
}

interface AttRow { id: string; name: string; marked: number; present: number; absent: number }
function AttendanceReport({ classes }: { classes: ClassRow[] }) {
  const [classId, setClassId] = useState("");
  const [from, setFrom] = useState(() => shiftDate(today(), -29));
  const [to, setTo] = useState(today);
  const report = useApi<{ rows: AttRow[]; total: Omit<AttRow, "id" | "name"> }>(from && to ? `/reports/attendance?from=${from}&to=${to}${classId && `&classId=${classId}`}` : null);
  return <>
    <Card>
      <Field label="Class"><select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <div className="two"><Field label="From"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></div>
    </Card>
    {!from || !to ? <Empty title="Choose both dates" /> : <Load from={report}>{({ rows, total: t }) => !t.marked ? <Empty title="No attendance recorded">Nothing was saved for {classId ? "this class" : "any class"} between these dates, so a rate cannot be calculated.</Empty> : <>
      <Card><Line name="Overall attendance" value={(t.present / t.marked) * 100} tone="green" missing="" detail={`${t.present} present and ${t.absent} absent, from ${t.marked} saved marks`} /></Card>
      <h2>{classId ? "By student" : "By class"}</h2>
      <Card>{rows.map((r) => <Line key={r.id} name={r.name} value={r.marked ? (r.present / r.marked) * 100 : null} tone="green" missing="No records" detail={`${r.present} present, ${r.absent} absent`} />)}</Card>
    </>}</Load>}
  </>;
}

interface Academic { assessments: number; terms: string[]; subjects: { name: string; assessments: number; scores: number; average: number | null }[]; students: { id: string; name: string; scored: number; average: number | null }[] }
function AcademicReport({ classes }: { classes: ClassRow[] }) {
  const [classId, setClassId] = useState(() => (classes.find((c) => c.students) ?? classes[0])?.id ?? "");
  const [term, setTerm] = useState("");
  const report = useApi<Academic>(classId ? `/reports/academic?classId=${classId}${term && `&term=${encodeURIComponent(term)}`}` : null);
  return <>
    <Card><div className="two">
      <Field label="Class"><select value={classId} onChange={(e) => { setClassId(e.target.value); setTerm(""); }}>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Term"><select value={term} onChange={(e) => setTerm(e.target.value)}><option value="">All terms</option>{[...new Set([...(report.data?.terms ?? []), ...(term ? [term] : [])])].map((t) => <option key={t}>{t}</option>)}</select></Field>
    </div></Card>
    <Load from={report}>{(r) => !r.assessments ? <Empty title="No assessments recorded">Create assessments in the gradebook to see results for this class.</Empty> : <>
      <h2>By subject</h2>
      <Card>{r.subjects.map((s) => <Line key={s.name} name={s.name} value={s.average} tone="violet" missing="No scores yet" detail={`Average of ${s.scores} ${s.scores === 1 ? "score" : "scores"} in ${s.assessments} ${s.assessments === 1 ? "assessment" : "assessments"}`} />)}</Card>
      <h2>By student</h2>
      {r.students.length ? <Card>{r.students.map((s) => <Line key={s.id} name={s.name} value={s.average} tone="violet" missing="No scores yet" detail={`Scored in ${s.scored} of ${r.assessments} ${r.assessments === 1 ? "assessment" : "assessments"}`} />)}</Card> : <Empty title="No students in this class" />}
      <p className="hint">Each scored assessment counts equally. Missing scores are left out, not counted as zero.</p>
    </>}</Load>
  </>;
}
