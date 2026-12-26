import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { ChevronRight, HeartHandshake, Presentation, ShieldCheck } from "lucide-react";
import { api, type Me } from "../api.ts";
import { useSession } from "../App.tsx";
import { Card, Field, IconTile, Notice, Page, Submit, useSubmit } from "../ui.tsx";

const CODE_KEY = "schoolhub.code"; // remembered so people type the school code once per phone
const savedCode = () => { try { return localStorage.getItem(CODE_KEY) ?? ""; } catch { return ""; } };
const saveCode = (code: string) => { try { localStorage.setItem(CODE_KEY, code); } catch { /* private browsing */ } };

type SignedIn = { onSignedIn: (me: Me) => void };

function CodeInput({ value, onChange, ...rest }: { value: string; onChange: (v: string) => void }) {
  return <input {...rest} className="codeinput" value={value} onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} autoComplete="off" autoCapitalize="characters" spellCheck={false} />;
}

export function Welcome() {
  return (
    <main className="welcome">
      <img src="/icons/icon.svg" alt="" width="76" height="76" />
      <h1>SchoolHub</h1>
      <p>Attendance, grades and announcements for your school.</p>
      <nav className="card list" aria-label="Sign in">
        <Link to="/signin/admin"><IconTile icon={ShieldCheck} tone="indigo" /><span className="grow"><b>School admin</b><small>Run your school</small></span><ChevronRight aria-hidden /></Link>
        <Link to="/signin/teacher"><IconTile icon={Presentation} tone="sky" /><span className="grow"><b>Teacher</b><small>Take attendance and record grades</small></span><ChevronRight aria-hidden /></Link>
        <Link to="/signin/parent"><IconTile icon={HeartHandshake} tone="teal" /><span className="grow"><b>Parent</b><small>Follow your child’s progress</small></span><ChevronRight aria-hidden /></Link>
      </nav>
      <p>New to SchoolHub? <Link to="/register-school">Register your school</Link></p>
    </main>
  );
}

const ROLES = { admin: "School admin", teacher: "Teacher", parent: "Parent" } as const;

export function SignIn({ onSignedIn }: SignedIn) {
  const role = useParams().role as keyof typeof ROLES;
  const [code, setCode] = useState(savedCode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, fields, submit } = useSubmit(async () => {
    const me = await api<Me>("POST", "/auth/login", { role, code, email, password });
    saveCode(me.schoolCode);
    onSignedIn(me);
  });
  if (!(role in ROLES)) return <Navigate to="/" replace />;
  return (
    <Page title={`${ROLES[role]} sign-in`} back="/">
      <form className="card stack" onSubmit={submit} noValidate>
        {error && <Notice>{error}</Notice>}
        <Field label="School code" error={fields.code} hint="6 letters and numbers from your school"><CodeInput value={code} onChange={setCode} /></Field>
        <Field label="Email" error={fields.email}><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password" error={fields.password}><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      {role === "admin" && <p className="center"><Link to="/forgot-password">Forgot password?</Link> · <Link to="/register-school">Register a school</Link></p>}
      {role === "teacher" && <Notice tone="sky">You can sign in once your admin has enabled your access and given you a temporary password.</Notice>}
      {role === "parent" && <p className="center">First time here? <Link to="/register-parent">Create a parent account</Link></p>}
      {role !== "admin" && <p className="center muted">Forgot your password? Your school admin can give you a new one.</p>}
    </Page>
  );
}

export function RegisterSchool({ onSignedIn }: SignedIn) {
  const [form, setForm] = useState({ schoolName: "", name: "", email: "", password: "" });
  const set = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const { busy, error, fields, submit } = useSubmit(async () => {
    const me = await api<Me>("POST", "/schools", form);
    saveCode(me.schoolCode);
    onSignedIn(me);
  });
  return (
    <Page title="Register your school" back="/">
      <form className="card stack" onSubmit={submit} noValidate>
        {error && <Notice>{error}</Notice>}
        <Field label="School name" error={fields.schoolName}><input autoComplete="organization" {...set("schoolName")} /></Field>
        <Field label="Your name" error={fields.name}><input autoComplete="name" {...set("name")} /></Field>
        <Field label="Email" error={fields.email}><input type="email" autoComplete="username" {...set("email")} /></Field>
        <Field label="Password" error={fields.password} hint="At least 8 characters. Email recovery is not available yet, so keep it safe."><input type="password" autoComplete="new-password" {...set("password")} /></Field>
        <Submit busy={busy}>Create school</Submit>
      </form>
      <p className="center muted">You will get a 6-character school code to share with teachers and parents.</p>
    </Page>
  );
}

export function RegisterParent() {
  const [form, setForm] = useState({ code: savedCode(), name: "", email: "", password: "" });
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof form) => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });
  const { busy, error, fields, submit } = useSubmit(async () => {
    await api("POST", "/auth/parent-register", form);
    saveCode(form.code);
    setDone(true);
  });
  if (done)
    return (
      <Page title="Request sent" back="/">
        <Card><Notice tone="green">Your account is waiting for approval.</Notice><p>The school admin will review it. Once approved, sign in with your school code, email and password. SchoolHub does not send emails yet, so please check back or ask the school.</p>
          <Link className="btn" to="/signin/parent">Go to parent sign-in</Link></Card>
      </Page>
    );
  return (
    <Page title="Create a parent account" back="/signin/parent">
      <form className="card stack" onSubmit={submit} noValidate>
        {error && <Notice>{error}</Notice>}
        <Field label="School code" error={fields.code} hint="Ask the school if you do not have it"><CodeInput value={form.code} onChange={(code) => setForm({ ...form, code })} /></Field>
        <Field label="Your name" error={fields.name}><input autoComplete="name" {...set("name")} /></Field>
        <Field label="Email" error={fields.email} hint="Use the email the school has on record for your child"><input type="email" autoComplete="username" {...set("email")} /></Field>
        <Field label="Password" error={fields.password} hint="At least 8 characters"><input type="password" autoComplete="new-password" {...set("password")} /></Field>
        <Submit busy={busy}>Send request</Submit>
      </form>
    </Page>
  );
}

export function ForgotPassword() {
  return (
    <Page title="Forgot password" back="/signin/admin">
      <Card>
        <Notice tone="amber">Password recovery by email is not available yet.</Notice>
        <p>It needs an email sending service, which has not been set up. No code has been sent.</p>
        <p><b>Admins:</b> ask the person who runs your SchoolHub server to issue a temporary password.</p>
        <p><b>Teachers and parents:</b> your school admin can give you a new temporary password.</p>
      </Card>
    </Page>
  );
}

export function ChangePassword({ first = false }: { first?: boolean }) {
  const { setMe } = useSession();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: "", password: "" });
  const [done, setDone] = useState(false);
  const { busy, error, fields, submit } = useSubmit(async () => {
    const me = await api<Me>("POST", "/auth/password", form);
    if (first) navigate("/", { replace: true });
    setDone(true);
    setMe(me);
  });
  const signOut = useSubmit(async () => { await api("POST", "/auth/logout"); setMe(null); });
  return (
    <Page title={first ? "Choose your password" : "Change password"} back={first ? undefined : "/profile"}>
      {done ? <Notice tone="green">Password changed. Other devices have been signed out.</Notice> : (
        <form className="card stack" onSubmit={submit} noValidate>
          {first && <p>You signed in with a temporary password. Choose your own to continue.</p>}
          {error && <Notice>{error}</Notice>}
          <Field label={first ? "Temporary password" : "Current password"} error={fields.current}><input type="password" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} /></Field>
          <Field label="New password" error={fields.password} hint="At least 8 characters"><input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          <Submit busy={busy}>Save password</Submit>
          {first && <button type="button" className="btn soft" onClick={() => void signOut.submit()}>Sign out</button>}
        </form>
      )}
    </Page>
  );
}
