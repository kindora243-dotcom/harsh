import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  BookOpenCheck, CalendarCheck, ChartColumn, ChevronRight, CircleHelp, CircleUserRound, CreditCard, HeartHandshake, KeyRound, LogOut, Megaphone,
  Pencil, Presentation, School, UserPlus, UsersRound, type LucideIcon,
} from "lucide-react";
import { api, today, useApi, type Announcement, type ClassRow } from "../api.ts";
import { useSession } from "../App.tsx";
import { Badge, Card, CopyButton, Empty, Field, IconTile, Load, Notice, Page, Submit, useSubmit, type Tone } from "../ui.tsx";
import { AnnouncementCard } from "./announcements.tsx";

interface Dashboard {
  students: number; today: { present: number; absent: number }; teachers?: number; teachersEnabled?: number; parentsPending?: number; announcements: Announcement[];
}

const Tile = ({ to, icon, tone, children }: { to: string; icon: LucideIcon; tone: Tone; children: ReactNode }) =>
  <Link to={to} className="action"><IconTile icon={icon} tone={tone} /><span>{children}</span></Link>;

function Today({ d }: { d: Dashboard }) {
  const { present, absent } = d.today, left = d.students - present - absent;
  return (
    <Link to="/attendance" className="card today">
      <h2>Today’s attendance</h2>
      {present + absent === 0 ? <p>{d.students ? "Not taken yet. Tap to start." : "Add students to start taking attendance."}</p> : (
        <div className="stats"><span className="green"><b>{present}</b>Present</span><span className="red"><b>{absent}</b>Absent</span><span className="grey"><b>{left}</b>Not marked</span></div>
      )}
    </Link>
  );
}
function News({ items }: { items: Announcement[] }) {
  return (
    <>
      <div className="sectionhead"><h2>Announcements</h2><Link to="/announcements">See all</Link></div>
      {items.length ? items.map((a) => <AnnouncementCard key={a.id} a={a} />) : <Card><p className="muted">No announcements yet.</p></Card>}
    </>
  );
}

export function AdminHome() {
  const { me } = useSession();
  const d = useApi<Dashboard>(`/dashboard?date=${today()}`);
  return (
    <Page title={me.schoolName} subtitle={`Welcome, ${me.name}`} action={<span className="codechip" aria-label={`School code ${me.schoolCode.split("").join(" ")}`}><small>Code</small>{me.schoolCode}</span>}>
      <Load from={d}>{(d) => <>
        {!!d.parentsPending && <Link to="/parent-access" className="notice rose"><HeartHandshake aria-hidden /><div>{d.parentsPending === 1 ? "1 parent is" : `${d.parentsPending} parents are`} waiting for approval</div><ChevronRight aria-hidden /></Link>}
        <Today d={d} />
        <div className="two">
          <Link to="/students" className="card stat"><IconTile icon={UsersRound} tone="indigo" /><b>{d.students}</b>{d.students === 1 ? "Student" : "Students"}</Link>
          <Link to="/teachers" className="card stat"><IconTile icon={Presentation} tone="sky" /><b>{d.teachers}</b>{d.teachers === 1 ? "Teacher" : "Teachers"}<small>{d.teachersEnabled} can sign in</small></Link>
        </div>
        <h2>Common tasks</h2>
        <div className="actions">
          <Tile to="/students/new" icon={UserPlus} tone="indigo">Add student</Tile>
          <Tile to="/teachers/new" icon={Presentation} tone="sky">Add teacher</Tile>
          <Tile to="/attendance" icon={CalendarCheck} tone="green">Take attendance</Tile>
          <Tile to="/gradebook/new" icon={BookOpenCheck} tone="violet">New assessment</Tile>
          <Tile to="/announcements" icon={Megaphone} tone="amber">Announce</Tile>
          <Tile to="/reports" icon={ChartColumn} tone="violet">Reports</Tile>
        </div>
        <News items={d.announcements} />
      </>}</Load>
    </Page>
  );
}

export function StaffHome() {
  const { me } = useSession();
  const d = useApi<Dashboard>(`/dashboard?date=${today()}`);
  const classes = useApi<ClassRow[]>("/classes");
  return (
    <Page title={`Hello, ${me.name}`} subtitle={me.schoolName}>
      <Load from={d}>{(d) => <>
        <Today d={d} />
        <h2>Your classes</h2>
        <Load from={classes}>{(rows) => rows.length ? rows.map((c) => (
          <Card key={c.id}>
            <div className="between"><h3>{c.name}</h3><Badge tone="indigo">{c.students} {c.students === 1 ? "student" : "students"}</Badge></div>
            <div className="row"><Link className="btn green small" to={`/attendance?class=${c.id}`}>Attendance</Link><Link className="btn violet small" to={`/gradebook?class=${c.id}`}>Gradebook</Link></div>
          </Card>
        )) : <Empty title="No classes assigned yet">Ask your school admin to assign classes to you.</Empty>}</Load>
        <News items={d.announcements} />
      </>}</Load>
    </Page>
  );
}

const Item = ({ to, icon, tone, title, sub }: { to: string; icon: LucideIcon; tone: Tone; title: string; sub?: string }) =>
  <Link to={to}><IconTile icon={icon} tone={tone} /><span className="grow"><b>{title}</b>{sub && <small>{sub}</small>}</span><ChevronRight aria-hidden /></Link>;

export function More() {
  return (
    <Page title="More">
      <nav className="card list" aria-label="People">
        <Item to="/teachers" icon={Presentation} tone="sky" title="Teachers" />
        <Item to="/teacher-access" icon={KeyRound} tone="sky" title="Teacher access" sub="Turn sign-in on or off" />
        <Item to="/parent-access" icon={HeartHandshake} tone="rose" title="Parent access" sub="Approve or reject parents" />
        <Item to="/classes" icon={School} tone="indigo" title="Classes" />
      </nav>
      <nav className="card list" aria-label="School">
        <Item to="/reports" icon={ChartColumn} tone="violet" title="Reports" sub="Attendance and academics" />
        <Item to="/announcements" icon={Megaphone} tone="amber" title="Announcements" />
        <Item to="/profile" icon={CircleUserRound} tone="indigo" title="School profile" />
        <Item to="/subscription" icon={CreditCard} tone="grey" title="Subscription" sub="Not active yet" />
        <Item to="/help" icon={CircleHelp} tone="grey" title="Help" />
      </nav>
    </Page>
  );
}

export function Profile() {
  const { me, setMe } = useSession();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(me.schoolName);
  const rename = useSubmit(async () => { await api("PUT", "/school", { name }); setMe({ ...me, schoolName: name.trim() }); setEditing(false); });
  const signOut = useSubmit(async () => { await api("POST", "/auth/logout"); setMe(null); });
  return (
    <Page title={me.role === "admin" ? "School profile" : "Profile"} back={me.role === "admin" ? "/more" : undefined}>
      <Card>
        {editing ? (
          <form className="stack" onSubmit={rename.submit} noValidate>
            {rename.error && <Notice>{rename.error}</Notice>}
            <Field label="School name" error={rename.fields.name}><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <div className="row"><button type="button" className="btn soft" onClick={() => { setEditing(false); setName(me.schoolName); }}>Cancel</button><Submit busy={rename.busy}>Save</Submit></div>
          </form>
        ) : <div className="between"><h2>{me.schoolName}</h2>{me.role === "admin" && <button className="iconbtn dark" aria-label="Edit school name" onClick={() => setEditing(true)}><Pencil /></button>}</div>}
        <dl><dt>Name</dt><dd>{me.name}</dd><dt>Email</dt><dd>{me.email}</dd><dt>Role</dt><dd>{{ admin: "School admin", teacher: "Teacher", parent: "Parent" }[me.role]}</dd></dl>
      </Card>
      <Card className="secret">
        <h2>School code</h2><p className="code">{me.schoolCode}</p>
        {me.role === "admin" && <p>Teachers and parents need this code to sign in. It is not a password, so it is fine to put in a school notice.</p>}
        <CopyButton text={me.schoolCode} label="Copy code" />
      </Card>
      {signOut.error && <Notice>{signOut.error}</Notice>}
      <Link className="btn soft" to="/change-password"><KeyRound aria-hidden />Change password</Link>
      <button className="btn danger" disabled={signOut.busy} onClick={() => void signOut.submit()}><LogOut aria-hidden />Sign out</button>
    </Page>
  );
}

export function Subscription() {
  return (
    <Page title="Subscription" back="/more">
      <Notice tone="amber">Subscriptions are not active yet. You cannot buy a plan, and nothing is being charged.</Notice>
      <Card>
        <h2>Planned pricing</h2>
        <dl><dt>Free trial</dt><dd>7 days, whole school</dd><dt>Monthly</dt><dd>₹199, auto-renewing</dd><dt>Yearly</dt><dd>₹1,499, auto-renewing</dd></dl>
        <p>One plan will cover the whole school. Teachers and parents will not pay separately.</p>
      </Card>
    </Page>
  );
}

const TOPICS: [string, ReactNode][] = [
  ["Notifications", <>Announcements appear inside SchoolHub when people open it. SchoolHub does not send push notifications, SMS or email yet, so share anything urgent another way too.</>],
  ["Teacher access", <>Add the teacher and assign their classes first. Then open <Link to="/teacher-access">Teacher access</Link> and turn on sign-in. You will see a temporary password once: share it privately with your school code. Turning access off signs the teacher out straight away.</>],
  ["Parent access", <>Record the parent’s email on the student. The parent then registers with your school code and that same email, and you approve them in <Link to="/parent-access">Parent access</Link>. Check who the person is before approving: SchoolHub does not verify email ownership yet.</>],
  ["Reports", <>Reports are calculated from saved records only. Attendance is present days divided by marked days. Academic averages give each scored assessment equal weight. If nothing is recorded, the report says so.</>],
  ["School codes", <>Your 6-character code identifies your school at sign-in. Find it in your <Link to="/profile">School profile</Link>. It never uses 0, O, 1, I or L, so it is easy to read aloud.</>],
];
export function Help() {
  return <Page title="Help" back="/more"><div className="card faq">{TOPICS.map(([q, a]) => <details key={q}><summary>{q}<ChevronRight aria-hidden /></summary><p>{a}</p></details>)}</div></Page>;
}
