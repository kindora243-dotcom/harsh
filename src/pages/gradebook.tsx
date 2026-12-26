import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ChevronRight, Pencil, Plus } from "lucide-react";
import { api, niceDate, pct, today, useApi, type Assessment, type ClassRow } from "../api.ts";
import { Badge, Card, ConfirmButton, Empty, Field, Load, Notice, Page, Submit, useSubmit } from "../ui.tsx";
import { useClassChoice } from "./attendance.tsx";

type Listed = Assessment & { scored: number; average: number | null };

export function Gradebook() {
  const { classes, chosen, picker, none } = useClassChoice();
  const list = useApi<Listed[]>(chosen ? `/assessments?classId=${chosen.id}` : null);
  const add = chosen ? `/gradebook/new?class=${chosen.id}` : "";
  return (
    <Page title="Gradebook" action={add && <Link to={add} className="iconbtn" aria-label="New assessment"><Plus /></Link>}>
      <Load from={classes}>{() => none || <>
        <div className="card filters violet-top">{picker}</div>
        <Load from={list}>{(rows) => rows.length ? <div className="card list">{rows.map((a) => (
          <Link key={a.id} to={`/gradebook/${a.id}`}><span className="grow"><b>{a.subject}: {a.title}</b><small>{a.term} · {niceDate(a.date)} · out of {a.maxScore}</small>
            <small>{a.scored ? `${a.scored} scored · class average ${pct(a.average!)}` : "No scores recorded yet"}</small></span><ChevronRight aria-hidden /></Link>
        ))}</div> : <Empty title="No assessments yet" action={<Link className="btn violet" to={add}>Create an assessment</Link>}>Create one for {chosen?.name}, then enter each student’s score.</Empty>}</Load>
      </>}</Load>
    </Page>
  );
}

export function AssessmentForm() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const classes = useApi<ClassRow[]>("/classes");
  const existing = useApi<{ assessment: Assessment }>(id ? `/assessments/${id}` : null);
  const classId = params.get("class") ?? "";
  return (
    <Page title={id ? "Edit assessment" : "New assessment"} back={id ? `/gradebook/${id}` : `/gradebook${classId && `?class=${classId}`}`}>
      <Load from={classes}>{(rows) => !rows.length ? <Empty title="No classes assigned yet">Ask your school admin to assign classes to you.</Empty>
        : id ? <Load from={existing}>{({ assessment }) => <AssessmentFields classes={rows} initial={assessment} id={id} />}</Load>
        : <AssessmentFields classes={rows} initial={{ classId: rows.some((c) => c.id === classId) ? classId : "", subject: "", title: "", term: "Term 1", date: today(), maxScore: "" }} />}</Load>
    </Page>
  );
}
type Draft = { classId: string; subject: string; title: string; term: string; date: string; maxScore: string | number };
function AssessmentFields({ classes, initial, id }: { classes: ClassRow[]; initial: Draft; id?: string }) {
  const navigate = useNavigate();
  const [form, setForm] = useState<Draft>({ classId: initial.classId, subject: initial.subject, title: initial.title, term: initial.term, date: initial.date, maxScore: initial.maxScore });
  const set = (k: keyof Draft) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const { busy, error, fields, submit } = useSubmit(async () => {
    const saved = await api<{ id: string }>(id ? "PUT" : "POST", id ? `/assessments/${id}` : "/assessments", { ...form, maxScore: form.maxScore === "" ? undefined : form.maxScore });
    navigate(`/gradebook/${saved.id}`, { replace: true });
  });
  return (
    <form className="card stack" onSubmit={submit} noValidate>
      {error && <Notice>{error}</Notice>}
      <Field label="Class" error={fields.classId}><select disabled={!!id} {...set("classId")}><option value="" disabled>Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Subject" error={fields.subject}><input placeholder="Mathematics" {...set("subject")} /></Field>
      <Field label="Title" error={fields.title}><input placeholder="Unit test 1" {...set("title")} /></Field>
      <Field label="Term" error={fields.term}><select {...set("term")}>{["Term 1", "Term 2", "Term 3"].map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label="Date" error={fields.date}><input type="date" {...set("date")} /></Field>
      <Field label="Maximum score" error={fields.maxScore}><input inputMode="decimal" {...set("maxScore")} /></Field>
      <Submit busy={busy} tone="violet">{id ? "Save changes" : "Create and enter scores"}</Submit>
    </form>
  );
}

interface SheetRow { id: string; name: string; rollNo: string | null; score: number | null }
export function AssessmentPage() {
  const { id } = useParams();
  const data = useApi<{ assessment: Assessment; students: SheetRow[] }>(`/assessments/${id}`);
  const back = data.data ? `/gradebook?class=${data.data.assessment.classId}` : "/gradebook";
  return (
    <Page title={data.data?.assessment.title ?? "Assessment"} subtitle={data.data && `${data.data.assessment.subject} · ${data.data.assessment.className}`} back={back} action={<Link to={`/gradebook/${id}/edit`} className="iconbtn" aria-label="Edit assessment"><Pencil /></Link>}>
      <Load from={data}>{({ assessment, students }) => <Scores a={assessment} students={students} back={back} />}</Load>
    </Page>
  );
}
function Scores({ a, students, back }: { a: Assessment; students: SheetRow[]; back: string }) {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(() => new Map(students.map((s) => [s.id, s.score === null ? "" : String(s.score)])));
  const [draft, setDraft] = useState(saved);
  const [justSaved, setJustSaved] = useState(false);
  const problem = (raw: string) => {
    const t = raw.trim();
    if (!t) return "";
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return "Enter a number with up to 2 decimals.";
    return Number(t) > a.maxScore ? `The maximum is ${a.maxScore}.` : "";
  };
  const changed = students.filter((s) => draft.get(s.id)!.trim() !== saved.get(s.id));
  const invalid = students.some((s) => problem(draft.get(s.id)!));
  const { busy, error, submit } = useSubmit(async () => {
    await api("PUT", `/assessments/${a.id}/grades`, { entries: changed.map((s) => { const t = draft.get(s.id)!.trim(); return { studentId: s.id, score: t ? Number(t) : null }; }) });
    setSaved(new Map(students.map((s) => [s.id, draft.get(s.id)!.trim()])));
    setJustSaved(true);
  });
  return <>
    <div className="between"><span className="muted">{a.term} · {niceDate(a.date)}</span><Badge tone="violet">Out of {a.maxScore}</Badge></div>
    {students.length ? (
      <form className="stack" onSubmit={submit} noValidate>
        <Card>{students.map((s) => {
          const value = draft.get(s.id)!, issue = problem(value);
          return <div key={s.id} className="score">
            <label htmlFor={`s-${s.id}`}><b>{s.name}</b>{s.rollNo && <small>Roll no. {s.rollNo}</small>}{issue && <span className="error" id={`e-${s.id}`}>{issue}</span>}</label>
            <input id={`s-${s.id}`} inputMode="decimal" placeholder="–" readOnly={busy} value={value} aria-invalid={issue ? true : undefined} aria-describedby={issue ? `e-${s.id}` : undefined}
              onChange={(e) => { setJustSaved(false); setDraft(new Map(draft).set(s.id, e.target.value)); }} />
          </div>;
        })}</Card>
        <p className="hint">Leave a score empty if it has not been recorded. Empty scores are left out of averages.</p>
        {error && <Notice>{error}</Notice>}
        {justSaved && !changed.length && <Notice tone="green">Scores saved.</Notice>}
        <button className="btn violet" disabled={busy || invalid || !changed.length}>{busy ? "Saving…" : changed.length ? `Save ${changed.length} ${changed.length === 1 ? "score" : "scores"}` : "No changes to save"}</button>
      </form>
    ) : <Empty title="No students in this class">Scores can be entered once students are added.</Empty>}
    <ConfirmButton label="Delete assessment" title={`Delete ${a.title}?`} body="This permanently deletes the assessment and all its scores." confirm="Delete"
      onConfirm={async () => { await api("DELETE", `/assessments/${a.id}`); navigate(back, { replace: true }); }} />
  </>;
}
