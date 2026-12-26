import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Check, ChevronLeft, ChevronRight, CircleDashed, LoaderCircle, X } from "lucide-react";
import { api, messageOf, niceDate, shiftDate, today, useApi, type ClassRow } from "../api.ts";
import { useSession } from "../App.tsx";
import { Empty, Load, Loading, Notice, Page } from "../ui.tsx";

type Status = "present" | "absent";
interface Row { id: string; name: string; rollNo: string | null; status: Status | null }

/** Shared by attendance and gradebook: the chosen class lives in the URL so Back works. */
export function useClassChoice() {
  const { me } = useSession();
  const classes = useApi<ClassRow[]>("/classes");
  const [params, setParams] = useSearchParams();
  const wanted = params.get("class");
  const rows = classes.data ?? [];
  const chosen = rows.find((c) => c.id === wanted) ?? rows.find((c) => c.students > 0) ?? rows[0];
  const picker = chosen && (
    <label className="grow"><span className="sr">Class</span>
      <select value={chosen.id} onChange={(e) => setParams({ class: e.target.value }, { replace: true })}>{rows.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.students})</option>)}</select>
    </label>
  );
  const none = classes.data && !rows.length && <Empty title="No classes assigned yet">Ask your school admin to assign classes to you.</Empty>;
  return { me, classes, chosen, picker, none };
}

export function Attendance() {
  const { me, classes, chosen, picker, none } = useClassChoice();
  const [date, setDate] = useState(today);
  return (
    <Page title="Attendance">
      <Load from={classes}>{() => none || <>
        <div className="card filters green-top">
          {picker}
          <div className="datebar">
            <button className="iconbtn dark" aria-label="Previous day" onClick={() => setDate(shiftDate(date, -1))}><ChevronLeft /></button>
            <label className="grow"><span className="sr">Date</span><input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value > today() ? today() : e.target.value)} /></label>
            <button className="iconbtn dark" aria-label="Next day" disabled={date >= today()} onClick={() => setDate(shiftDate(date, 1))}><ChevronRight /></button>
          </div>
        </div>
        {chosen && (chosen.students
          ? <Sheet key={`${chosen.id} ${date}`} classId={chosen.id} date={date} />
          : <Empty title={`No students in ${chosen.name}`} action={me.role === "admin" ? <Link className="btn" to="/students/new">Add a student</Link> : undefined}>Choose another class{me.role === "admin" ? ", or add students to this one" : ""}.</Empty>)}
      </>}</Load>
    </Page>
  );
}

function Sheet({ classId, date }: { classId: string; date: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(0);
  const [everSaved, setEverSaved] = useState(false);
  const saved = useRef(new Map<string, Status | null>());   // what the server has
  const wanted = useRef(new Map<string, Status>());          // what the user last tapped, until it is saved
  const sending = useRef(false);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const data = await api<Row[]>("GET", `/attendance?classId=${classId}&date=${date}`);
      saved.current = new Map(data.map((r) => [r.id, r.status]));
      setRows(data);
    } catch (e) { setLoadError(messageOf(e)); }
  }, [classId, date]);
  useEffect(() => { void load(); }, [load]);

  // One request at a time, always sending the latest tap, so quick taps can never be saved out of order.
  const flush = async () => {
    if (sending.current) return;
    sending.current = true;
    while (wanted.current.size) {
      const batch = [...wanted.current];
      try {
        await api("PUT", "/attendance", { classId, date, entries: batch.map(([studentId, status]) => ({ studentId, status })) });
        for (const [id, status] of batch) {
          saved.current.set(id, status);
          if (wanted.current.get(id) === status) wanted.current.delete(id);
        }
        setEverSaved(true);
      } catch (e) {
        wanted.current.clear();
        setRows((r) => r && r.map((x) => ({ ...x, status: saved.current.get(x.id) ?? null })));
        setError(`Not saved. ${messageOf(e)} The cards show what was last saved.`);
      }
      setPending(wanted.current.size);
    }
    sending.current = false;
  };
  const mark = (changes: [string, Status][]) => {
    setError("");
    for (const [id, status] of changes) wanted.current.set(id, status);
    const next = new Map(changes);
    setRows((r) => r && r.map((x) => ({ ...x, status: next.get(x.id) ?? x.status })));
    setPending(wanted.current.size);
    void flush();
  };
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [pending]);

  if (loadError) return <Notice>{loadError} <button className="link" onClick={() => void load()}>Try again</button></Notice>;
  if (!rows) return <Loading />;
  const count = (s: Status | null) => rows.filter((r) => r.status === s).length;
  const unmarked = rows.filter((r) => !r.status);
  return <>
    <div className="between">
      <div className="counts"><span className="green">{count("present")} present</span><span className="red">{count("absent")} absent</span>{unmarked.length > 0 && <span className="grey">{unmarked.length} not marked</span>}</div>
      <span className="savestate" role="status">{pending ? <><LoaderCircle className="spin" aria-hidden />Saving…</> : everSaved && !error ? <><Check aria-hidden />Saved</> : ""}</span>
    </div>
    {error && <Notice>{error}</Notice>}
    {unmarked.length > 0 && <button className="btn soft" onClick={() => mark(unmarked.map((r) => [r.id, "present"]))}>Mark {unmarked.length === rows.length ? "everyone" : "the rest"} present</button>}
    <p className="hint">Tap a student to switch between Present and Absent for {niceDate(date)}.</p>
    <ul className="register">{rows.map((r) => {
      const label = r.status === "present" ? "Present" : r.status === "absent" ? "Absent" : "Not marked";
      const Icon = r.status === "present" ? Check : r.status === "absent" ? X : CircleDashed;
      return <li key={r.id}><button className={`mark ${r.status ?? "unmarked"}`} onClick={() => mark([[r.id, r.status === "present" ? "absent" : "present"]])}>
        <span className="grow"><b>{r.name}</b>{r.rollNo && <small>Roll no. {r.rollNo}</small>}</span><span className="state"><Icon aria-hidden />{label}</span></button></li>;
    })}</ul>
  </>;
}
