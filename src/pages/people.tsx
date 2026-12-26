import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ChevronRight, KeyRound, Pencil, Plus, Search } from "lucide-react";
import { api, messageOf, niceDate, today, useApi, type ClassRow, type ParentRow, type StudentRecord, type StudentRow, type Teacher } from "../api.ts";
import { Badge, Card, ConfirmButton, Empty, Field, Load, Notice, Page, Submit, TemporaryPassword, useSubmit } from "../ui.tsx";
import { RecordView } from "./record.tsx";

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
export const Avatar = ({ name, tone = "indigo" }: { name: string; tone?: string }) => <span className={`avatar ${tone}`} aria-hidden>{initials(name)}</span>;
const AddLink = ({ to, label }: { to: string; label: string }) => <Link to={to} className="iconbtn" aria-label={label}><Plus /></Link>;

// ---- Students ---------------------------------------------------------------
export function Students() {
  const students = useApi<StudentRow[]>("/students");
  const [q, setQ] = useState("");
  const [cls, setCls] = useState("");
  return (
    <Page title="Students" action={<AddLink to="/students/new" label="Add student" />}>
      <Load from={students}>{(all) => {
        if (!all.length) return <Empty title="No students yet" action={<Link className="btn" to="/students/new">Add your first student</Link>}>Students you add appear here, grouped by class.</Empty>;
        const classes = [...new Map(all.map((s) => [s.classId, s.className]))];
        const shown = all.filter((s) => (!cls || s.classId === cls) && `${s.name} ${s.rollNo ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
        return <>
          <div className="filters">
            <label className="search"><Search aria-hidden /><span className="sr">Search students</span><input type="search" placeholder="Name or roll no." value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <label><span className="sr">Class</span><select value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All classes</option>{classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          </div>
          {!shown.length && <Empty title="No matches">Try another name or class.</Empty>}
          {classes.map(([id, name]) => {
            const rows = shown.filter((s) => s.classId === id);
            return rows.length > 0 && <section key={id}><h2 className="group">{name} <small>{rows.length}</small></h2>
              <div className="card list">{rows.map((s) => <Link key={s.id} to={`/students/${s.id}`}><Avatar name={s.name} /><span className="grow"><b>{s.name}</b><small>{s.rollNo ? `Roll no. ${s.rollNo}` : "No roll number"}</small></span><ChevronRight aria-hidden /></Link>)}</div></section>;
          })}
        </>;
      }}</Load>
    </Page>
  );
}

export function StudentPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const record = useApi<StudentRecord>(`/students/${id}`);
  return (
    <Page title="Student" back="/students" action={<Link to={`/students/${id}/edit`} className="iconbtn" aria-label="Edit student"><Pencil /></Link>}>
      <Load from={record}>{(r) => <>
        <RecordView r={r} tone="indigo" />
        <ConfirmButton label="Remove student" title={`Remove ${r.student.name}?`} body="This permanently deletes the student with all their attendance and grades. It cannot be undone." confirm="Remove"
          onConfirm={async () => { await api("DELETE", `/students/${id}`); navigate("/students", { replace: true }); }} />
      </>}</Load>
    </Page>
  );
}

const blank = { name: "", grade: "", customClass: "", rollNo: "", dateOfBirth: "", parentName: "", parentEmail: "", parentPhone: "" };
export function StudentForm() {
  const { id } = useParams();
  const record = useApi<StudentRecord>(id ? `/students/${id}` : null);
  const back = id ? `/students/${id}` : "/students";
  return (
    <Page title={id ? "Edit student" : "Add student"} back={back}>
      {id ? <Load from={record}>{({ student: s }) => <StudentFields id={id} initial={{
        name: s.name, grade: s.grade ? String(s.grade) : "other", customClass: s.grade ? "" : s.className, rollNo: s.rollNo ?? "", dateOfBirth: s.dateOfBirth ?? "",
        parentName: s.parentName ?? "", parentEmail: s.parentEmail ?? "", parentPhone: s.parentPhone ?? "",
      }} />}</Load> : <StudentFields initial={blank} />}
    </Page>
  );
}
function StudentFields({ id, initial }: { id?: string; initial: typeof blank }) {
  const navigate = useNavigate();
  const classes = useApi<ClassRow[]>("/classes");
  const [form, setForm] = useState(initial);
  const set = (k: keyof typeof blank) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const { busy, error, fields, submit } = useSubmit(async () => {
    const saved = await api<{ id: string }>(id ? "PUT" : "POST", id ? `/students/${id}` : "/students", { ...form, grade: form.grade || undefined });
    navigate(`/students/${saved.id}`, { replace: true });
  });
  return (
    <form className="stack" onSubmit={submit} noValidate>
      {error && <Notice>{error}</Notice>}
      <Card>
        <h2>Student</h2>
        <Field label="Full name" error={fields.name}><input autoComplete="off" {...set("name")} /></Field>
        <Field label="Class" error={fields.grade}>
          <select {...set("grade")}><option value="" disabled>Choose a class</option>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>Grade {i + 1}</option>)}<option value="other">Other</option></select>
        </Field>
        {form.grade === "other" && <>
          <Field label="Class name" error={fields.customClass} hint="For example Nursery A or Pre-KG"><input list="custom-classes" autoComplete="off" {...set("customClass")} /></Field>
          <datalist id="custom-classes">{classes.data?.filter((c) => !c.grade).map((c) => <option key={c.id} value={c.name} />)}</datalist>
        </>}
        <Field label="Roll number (optional)" error={fields.rollNo}><input autoComplete="off" {...set("rollNo")} /></Field>
        <Field label="Date of birth (optional)" error={fields.dateOfBirth}><input type="date" max={today()} {...set("dateOfBirth")} /></Field>
      </Card>
      <Card>
        <h2>Parent or guardian</h2>
        <Field label="Name (optional)" error={fields.parentName}><input autoComplete="off" {...set("parentName")} /></Field>
        <Field label="Email (optional)" error={fields.parentEmail} hint="The parent must register with this exact email"><input type="email" autoComplete="off" {...set("parentEmail")} /></Field>
        <Field label="Phone (optional)" error={fields.parentPhone}><input type="tel" autoComplete="off" {...set("parentPhone")} /></Field>
      </Card>
      <Submit busy={busy}>{id ? "Save changes" : "Add student"}</Submit>
    </form>
  );
}

// ---- Teachers ---------------------------------------------------------------
const AccessBadge = ({ t }: { t: Teacher }) => t.enabled ? <Badge tone="green">Can sign in</Badge> : <Badge tone="grey">No access</Badge>;

export function Teachers() {
  const teachers = useApi<Teacher[]>("/teachers");
  return (
    <Page title="Teachers" back="/more" action={<AddLink to="/teachers/new" label="Add teacher" />}>
      <Load from={teachers}>{(rows) => rows.length ? <>
        <div className="card list">{rows.map((t) => (
          <Link key={t.id} to={`/teachers/${t.id}/edit`}><Avatar name={t.name} tone="sky" /><span className="grow"><b>{t.name}</b><small>{[t.subject, t.classes.map((c) => c.name).join(", ") || "No classes assigned"].filter(Boolean).join(" · ")}</small></span><AccessBadge t={t} /></Link>
        ))}</div>
        <Link className="btn soft" to="/teacher-access"><KeyRound aria-hidden />Manage teacher access</Link>
      </> : <Empty title="No teachers yet" action={<Link className="btn" to="/teachers/new">Add a teacher</Link>}>Add a teacher, then turn on their sign-in.</Empty>}</Load>
    </Page>
  );
}

export function TeacherForm() {
  const { id } = useParams();
  const teachers = useApi<Teacher[]>(id ? "/teachers" : null);
  return (
    <Page title={id ? "Edit teacher" : "Add teacher"} back="/teachers">
      {id ? <Load from={teachers}>{(rows) => { const t = rows.find((r) => r.id === id); return t ? <TeacherFields teacher={t} /> : <Empty title="Teacher not found" />; }}</Load> : <TeacherFields />}
    </Page>
  );
}
function TeacherFields({ teacher: t }: { teacher?: Teacher }) {
  const navigate = useNavigate();
  const classes = useApi<ClassRow[]>("/classes");
  const [form, setForm] = useState({ name: t?.name ?? "", email: t?.email ?? "", phone: t?.phone ?? "", subject: t?.subject ?? "" });
  const [classIds, setClassIds] = useState(t?.classes.map((c) => c.id) ?? []);
  const set = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const { busy, error, fields, submit } = useSubmit(async () => {
    await api(t ? "PUT" : "POST", t ? `/teachers/${t.id}` : "/teachers", { ...form, classIds });
    navigate(t ? "/teachers" : "/teacher-access", { replace: true });
  });
  return <>
    <form className="stack" onSubmit={submit} noValidate>
      {error && <Notice>{error}</Notice>}
      <Card>
        <Field label="Full name" error={fields.name}><input autoComplete="off" {...set("name")} /></Field>
        <Field label="Email" error={fields.email} hint="They use this to sign in"><input type="email" autoComplete="off" {...set("email")} /></Field>
        <Field label="Phone (optional)" error={fields.phone}><input type="tel" autoComplete="off" {...set("phone")} /></Field>
        <Field label="Subject (optional)" error={fields.subject}><input autoComplete="off" {...set("subject")} /></Field>
      </Card>
      <Card>
        <h2>Classes</h2><p className="hint">Teachers can only see and mark the classes chosen here.</p>
        <Load from={classes}>{(rows) => <ClassChips label="Assigned classes" rows={rows} value={classIds} onChange={setClassIds} />}</Load>
      </Card>
      <Submit busy={busy}>{t ? "Save changes" : "Add teacher"}</Submit>
    </form>
    {t && <ConfirmButton label="Remove teacher" title={`Remove ${t.name}?`} body="Their account is deleted and they are signed out. Attendance and grades they recorded are kept." confirm="Remove"
      onConfirm={async () => { await api("DELETE", `/teachers/${t.id}`); navigate("/teachers", { replace: true }); }} />}
  </>;
}

export function ClassChips({ rows, value, onChange, label }: { rows: ClassRow[]; value: string[]; onChange: (ids: string[]) => void; label: string }) {
  return <fieldset className="chips"><legend className="sr">{label}</legend>{rows.map((c) => (
    <label key={c.id}><input type="checkbox" checked={value.includes(c.id)} onChange={(e) => onChange(e.target.checked ? [...value, c.id] : value.filter((x) => x !== c.id))} /><span>{c.name}</span></label>
  ))}</fieldset>;
}

/** Resets a password from the access screens, showing the temporary one once. */
function useAccessActions(reload: () => Promise<void>) {
  const [secret, setSecret] = useState<{ name: string; password: string } | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const run = async (person: { id: string; name: string }, path: string, body?: object) => {
    setBusy(person.id); setError("");
    try {
      const res = await api<{ temporaryPassword?: string | null }>("POST", path, body ?? {});
      if (res.temporaryPassword) { setSecret({ name: person.name, password: res.temporaryPassword }); window.scrollTo({ top: 0 }); }
      await reload();
    } catch (e) { setError(`${person.name}: ${messageOf(e)}`); } finally { setBusy(""); }
  };
  const panel = <>{error && <Notice>{error}</Notice>}{secret && <TemporaryPassword {...secret} onDone={() => setSecret(null)} />}</>;
  return { run, busy, panel };
}

export function TeacherAccess() {
  const teachers = useApi<Teacher[]>("/teachers");
  const { run, busy, panel } = useAccessActions(teachers.reload);
  return (
    <Page title="Teacher access" back="/more">
      {panel}
      <Load from={teachers}>{(rows) => rows.length ? rows.map((t) => (
        <Card key={t.id}>
          <div className="between">
            <span className="grow"><b>{t.name}</b><small>{t.email}</small></span>
            <label className="switch"><input type="checkbox" role="switch" checked={t.enabled} disabled={busy === t.id} aria-label={`Sign-in access for ${t.name}`}
              onChange={() => void run(t, `/teachers/${t.id}/access`, { enabled: !t.enabled })} /><span aria-hidden /></label>
          </div>
          <div className="between">
            <AccessBadge t={t} />
            {t.enabled && <ConfirmButton className="link" label="New temporary password" title={`New password for ${t.name}?`} body="Their current password stops working and they are signed out." confirm="Create password"
              onConfirm={() => run(t, `/people/${t.id}/reset-password`)} />}
          </div>
          {t.enabled && t.mustChangePassword && <p className="hint">Has not chosen their own password yet.</p>}
        </Card>
      )) : <Empty title="No teachers yet" action={<Link className="btn" to="/teachers/new">Add a teacher</Link>} />}</Load>
    </Page>
  );
}

// ---- Parents ----------------------------------------------------------------
export function ParentAccess() {
  const parents = useApi<ParentRow[]>("/parents");
  const { run, busy, panel } = useAccessActions(parents.reload);
  const status = (p: ParentRow, s: "active" | "rejected") => run(p, `/parents/${p.id}/status`, { status: s });
  const card = (p: ParentRow) => (
    <Card key={p.id}>
      <div className="between"><span className="grow"><b>{p.name}</b><small>{p.email}</small></span>
        <Badge tone={{ pending: "amber", active: "green", rejected: "red" }[p.status] as "amber"}>{{ pending: "Waiting", active: "Approved", rejected: "Rejected" }[p.status]}</Badge></div>
      {p.children.length ? <p>Linked to {p.children.map((c) => `${c.name} (${c.className})`).join(", ")}</p> : <p className="hint">No student has this email on record any more.</p>}
      {p.status === "pending" && <p className="hint">Requested {niceDate(p.createdAt)}. Email ownership is not verified, so confirm who this is first.</p>}
      <div className="row">
        {p.status !== "active" && <button className="btn green small" disabled={busy === p.id} onClick={() => void status(p, "active")}>Approve</button>}
        {p.status === "pending" && <button className="btn soft small" disabled={busy === p.id} onClick={() => void status(p, "rejected")}>Reject</button>}
        {p.status === "active" && <>
          <ConfirmButton className="btn soft small" label="Remove access" title={`Remove access for ${p.name}?`} body="They are signed out and can no longer see their child’s records." confirm="Remove access" onConfirm={() => status(p, "rejected")} />
          <ConfirmButton className="link" label="New password" title={`New password for ${p.name}?`} body="Their current password stops working and they are signed out." confirm="Create password" onConfirm={() => run(p, `/people/${p.id}/reset-password`)} />
        </>}
      </div>
    </Card>
  );
  return (
    <Page title="Parent access" back="/more">
      {panel}
      <Load from={parents}>{(rows) => {
        const waiting = rows.filter((p) => p.status === "pending"), rest = rows.filter((p) => p.status !== "pending");
        if (!rows.length) return <Empty title="No parent accounts yet">Record a parent’s email on their child, then share your school code. Their request will appear here.</Empty>;
        return <>
          {waiting.length > 0 && <><h2>Waiting for approval</h2>{waiting.map(card)}</>}
          {rest.length > 0 && <><h2>Reviewed</h2>{rest.map(card)}</>}
        </>;
      }}</Load>
    </Page>
  );
}

// ---- Classes ----------------------------------------------------------------
export function Classes() {
  const classes = useApi<ClassRow[]>("/classes");
  const [name, setName] = useState("");
  const add = useSubmit(async () => { await api("POST", "/classes", { name }); setName(""); await classes.reload(); });
  return (
    <Page title="Classes" back="/more">
      <form className="card stack" onSubmit={add.submit} noValidate>
        {add.error && !add.fields.name && <Notice>{add.error}</Notice>}
        <Field label="Add a custom class" error={add.fields.name} hint="Grades 1 to 12 are already here"><input placeholder="Nursery A" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Submit busy={add.busy}>Add class</Submit>
      </form>
      <Load from={classes}>{(rows) => <div className="card list">{rows.map((c) => <ClassItem key={c.id} c={c} reload={classes.reload} />)}</div>}</Load>
    </Page>
  );
}
function ClassItem({ c, reload }: { c: ClassRow; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  useEffect(() => setName(c.name), [c.name]);
  const save = useSubmit(async () => { await api("PUT", `/classes/${c.id}`, { name }); setEditing(false); await reload(); });
  const teachers = useMemo(() => c.teachers.join(", ") || "No teacher assigned", [c.teachers]);
  if (editing) return (
    <form className="stack item" onSubmit={save.submit} noValidate>
      {save.error && !save.fields.name && <Notice>{save.error}</Notice>}
      <Field label="Class name" error={save.fields.name}><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="row"><button type="button" className="btn soft small" onClick={() => { setEditing(false); setName(c.name); }}>Cancel</button><Submit busy={save.busy} tone="small">Save</Submit></div>
      <ConfirmButton className="link red" label="Remove class" title={`Remove ${c.name}?`} body="Only classes with no students, assessments or announcements can be removed." confirm="Remove"
        onConfirm={async () => { await api("DELETE", `/classes/${c.id}`); await reload(); }} />
    </form>
  );
  return <div className="item"><span className="grow"><b>{c.name}</b><small>{teachers}</small></span><Badge tone={c.students ? "indigo" : "grey"}>{c.students} {c.students === 1 ? "student" : "students"}</Badge>
    {!c.grade && <button className="iconbtn dark" aria-label={`Edit ${c.name}`} onClick={() => setEditing(true)}><Pencil /></button>}</div>;
}
