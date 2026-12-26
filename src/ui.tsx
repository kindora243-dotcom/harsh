import { cloneElement, useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, Check, CircleAlert, Copy, Inbox, LoaderCircle, type LucideIcon } from "lucide-react";
import { ApiError, messageOf } from "./api.ts";

export type Tone = "green" | "violet" | "amber" | "indigo" | "sky" | "teal" | "rose" | "red" | "grey";

export function Page({ title, back, action, children, subtitle }: { title: string; back?: string; action?: ReactNode; subtitle?: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · SchoolHub`; }, [title]);
  return (
    <>
      <header className="topbar">
        {back && <Link to={back} className="iconbtn" aria-label="Back"><ArrowLeft /></Link>}
        <div className="grow"><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
        {action}
      </header>
      <main className="stack">{children}</main>
    </>
  );
}

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => <section className={`card ${className}`}>{children}</section>;
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`badge ${tone}`}>{children}</span>;
export const IconTile = ({ icon: Icon, tone }: { icon: LucideIcon; tone: Tone }) => <span className={`tile ${tone}`} aria-hidden><Icon /></span>;

export function Notice({ tone = "red", children }: { tone?: Tone; children: ReactNode }) {
  return <div className={`notice ${tone}`} role={tone === "red" ? "alert" : "status"}>{tone === "green" ? <Check aria-hidden /> : <CircleAlert aria-hidden />}<div>{children}</div></div>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><Inbox aria-hidden /><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}
export const Loading = () => <div className="loading" role="status"><LoaderCircle className="spin" aria-hidden />Loading…</div>;

/** Shows loading and error states until the data is ready. */
export function Load<T>({ from, children }: { from: { data?: T; error?: string; reload: () => void }; children: (data: T) => ReactNode }) {
  if (from.error) return <Notice>{from.error} <button className="link" onClick={from.reload}>Try again</button></Notice>;
  if (from.data === undefined) return <Loading />;
  return <>{children(from.data)}</>;
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactElement<Record<string, unknown>> }) {
  const id = useId();
  const described = [error && `${id}-e`, hint && `${id}-h`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id, "aria-describedby": described, "aria-invalid": error ? true : undefined })}
      {error && <p className="error" id={`${id}-e`}>{error}</p>}
      {hint && <p className="hint" id={`${id}-h`}>{hint}</p>}
    </div>
  );
}

/** Shared submit handling: busy state, a form-level message, and per-field messages. */
export function useSubmit(action: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setFields({});
    try { await action(); } catch (err) {
      const f = err instanceof ApiError ? err.fields : {};
      setFields(f);
      setError(Object.keys(f).length ? "Please check the highlighted fields." : messageOf(err));
      if (Object.keys(f).length) requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    } finally { setBusy(false); }
  };
  return { busy, error, fields, submit };
}

export function Submit({ busy, children, tone = "" }: { busy: boolean; children: ReactNode; tone?: string }) {
  return <button className={`btn ${tone}`} disabled={busy}>{busy ? <><LoaderCircle className="spin" aria-hidden />Saving…</> : children}</button>;
}

/** Asks for confirmation in a dialog, and keeps it open with a message if the action fails. */
export function ConfirmButton({ label, title, body, confirm, onConfirm, className = "btn danger" }: {
  label: ReactNode; title: string; body: ReactNode; confirm: string; onConfirm: () => Promise<unknown>; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { busy, error, submit } = useSubmit(async () => { await onConfirm(); ref.current?.close(); });
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.showModal()}>{label}</button>
      <dialog ref={ref} aria-labelledby={titleId}>
        <h2 id={titleId}>{title}</h2><p>{body}</p>
        {error && <Notice>{error}</Notice>}
        <div className="row">
          <button type="button" className="btn soft" onClick={() => ref.current?.close()}>Cancel</button>
          <button type="button" className="btn danger" disabled={busy} onClick={() => void submit()}>{confirm}</button>
        </div>
      </dialog>
    </>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"" | "copied" | "failed">("");
  const copy = () => navigator.clipboard.writeText(text).then(() => setState("copied"), () => setState("failed"));
  return <button type="button" className="btn soft small" onClick={copy}>{state === "copied" ? <Check aria-hidden /> : <Copy aria-hidden />}{state === "copied" ? "Copied" : state === "failed" ? "Select and copy it by hand" : label}</button>;
}

export function TemporaryPassword({ name, password, onDone }: { name: string; password: string; onDone: () => void }) {
  return (
    <div className="card secret" role="status">
      <h2>Temporary password for {name}</h2>
      <p className="code">{password}</p>
      <p>Share it privately, along with your school code. It is shown only once, and {name} will choose a new password at first sign-in.</p>
      <div className="row"><CopyButton text={password} label="Copy" /><button type="button" className="btn soft small" onClick={onDone}>Done</button></div>
    </div>
  );
}

export function Meter({ value, tone, label }: { value: number; tone: Tone; label: string }) {
  return <div className="meter" role="img" aria-label={label}><span className={tone} style={{ width: `${Math.min(100, value)}%` }} /></div>;
}
