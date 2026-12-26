import { useState } from "react";
import { api, niceDate, useApi, type Announcement, type ClassRow } from "../api.ts";
import { useSession } from "../App.tsx";
import { Badge, ConfirmButton, Empty, Field, Load, Notice, Page, Submit, useSubmit } from "../ui.tsx";
import { ClassChips } from "./people.tsx";

const AUDIENCE = { everyone: "Everyone", parents: "All parents", teachers: "All teachers", classes: "Selected classes" } as const;

export function AnnouncementCard({ a, onDelete }: { a: Announcement; onDelete?: () => Promise<unknown> }) {
  return (
    <article className="card news">
      <div className="between"><h3>{a.title}</h3><Badge tone="amber">{a.audience === "classes" ? a.classes.join(", ") : AUDIENCE[a.audience]}</Badge></div>
      <p className="body">{a.body}</p>
      <div className="between"><small>{niceDate(a.createdAt)}{a.author && ` · ${a.author}`}</small>
        {onDelete && <ConfirmButton className="link red" label="Delete" title="Delete this announcement?" body={`“${a.title}” will disappear for everyone.`} confirm="Delete" onConfirm={onDelete} />}</div>
    </article>
  );
}

export function Announcements() {
  const { me } = useSession();
  const list = useApi<Announcement[]>("/announcements");
  const isAdmin = me.role === "admin";
  return (
    <Page title="Announcements" back={isAdmin ? "/more" : undefined}>
      {isAdmin && <Composer reload={list.reload} />}
      {isAdmin && <h2>Recent</h2>}
      <Load from={list}>{(rows) => rows.length
        ? rows.map((a) => <AnnouncementCard key={a.id} a={a} onDelete={isAdmin ? async () => { await api("DELETE", `/announcements/${a.id}`); await list.reload(); } : undefined} />)
        : <Empty title="No announcements yet">{isAdmin ? "Anything you post appears here." : "News from your school will appear here."}</Empty>}</Load>
    </Page>
  );
}

function Composer({ reload }: { reload: () => Promise<void> }) {
  const blank = { title: "", body: "", audience: "everyone" as keyof typeof AUDIENCE };
  const [form, setForm] = useState(blank);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [posted, setPosted] = useState(false);
  const classes = useApi<ClassRow[]>("/classes");
  const { busy, error, fields, submit } = useSubmit(async () => {
    setPosted(false);
    await api("POST", "/announcements", { ...form, classIds: form.audience === "classes" ? classIds : [] });
    setForm(blank); setClassIds([]); setPosted(true);
    await reload();
  });
  return (
    <form className="card stack amber-top" onSubmit={submit} noValidate>
      <h2>New announcement</h2>
      {error && <Notice>{error}</Notice>}
      {posted && <Notice tone="green">Posted. People will see it when they open SchoolHub.</Notice>}
      <Field label="Title" error={fields.title}><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
      <Field label="Message" error={fields.body}><textarea rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
      <Field label="Who is this for?" error={fields.audience}><select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value as keyof typeof AUDIENCE })}>{Object.entries(AUDIENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      {form.audience === "classes" && <><Load from={classes}>{(rows) => <ClassChips label="Classes" rows={rows} value={classIds} onChange={setClassIds} />}</Load>{fields.classIds && <p className="error" role="alert">{fields.classIds}</p>}</>}
      <p className="hint">Shown inside SchoolHub only. No push, SMS or email is sent.</p>
      <Submit busy={busy} tone="amber">Post announcement</Submit>
    </form>
  );
}
