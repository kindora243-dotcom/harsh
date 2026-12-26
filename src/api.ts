import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  status: number;
  code?: string;
  fields: Record<string, string>;
  constructor(status: number, message: string, code?: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status; this.code = code; this.fields = fields;
  }
}

let onSignedOut = () => {};
let onPasswordRequired = () => {};
export const setAuthHandlers = (signedOut: () => void, passwordRequired: () => void) => {
  onSignedOut = signedOut; onPasswordRequired = passwordRequired;
};

export async function api<T = unknown>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      method,
      headers: { "x-schoolhub": "1", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "You appear to be offline. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (data?.code === "SIGNED_OUT") onSignedOut();
    if (data?.code === "PASSWORD_CHANGE_REQUIRED") onPasswordRequired();
    throw new ApiError(res.status, data?.error ?? "SchoolHub is not responding. Please try again.", data?.code, data?.fields);
  }
  return data as T;
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** Loads a path; pass null to wait. Old responses are ignored when the path changes. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path: null });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    if (!path) return;
    try {
      const data = await api<T>("GET", path);
      if (mine === latest.current) setState({ path, data });
    } catch (e) {
      if (mine === latest.current) setState({ path, error: messageOf(e) });
    }
  }, [path]);
  useEffect(() => { void reload(); return () => { latest.current++; }; }, [reload]);
  const current = state.path === path ? state : { data: undefined, error: undefined };
  return { data: current.data, error: current.error, reload };
}

export interface Me { id: string; role: "admin" | "teacher" | "parent"; name: string; email: string; mustChangePassword: boolean; schoolName: string; schoolCode: string }
export interface ClassRow { id: string; name: string; grade: number | null; students: number; teachers: string[] }
export interface StudentRow { id: string; name: string; rollNo: string | null; parentName: string | null; classId: string; className: string }
export interface Teacher {
  id: string; name: string; email: string; phone: string | null; subject: string | null; enabled: boolean;
  hasPassword: boolean; mustChangePassword: boolean; classes: { id: string; name: string }[];
}
export interface ParentRow { id: string; name: string; email: string; status: "pending" | "active" | "rejected"; createdAt: string; children: { id: string; name: string; className: string }[] }
export interface Announcement { id: string; title: string; body: string; audience: "everyone" | "parents" | "teachers" | "classes"; createdAt: string; author: string | null; classes: string[] }
export interface Grade { id: string; subject: string; title: string; term: string; date: string; maxScore: number; score: number }
export interface StudentRecord {
  student: {
    id: string; name: string; rollNo: string | null; dateOfBirth: string | null; parentName: string | null; parentEmail: string | null;
    parentPhone: string | null; classId: string; className: string; grade: number | null;
  };
  attendance: { marked: number; present: number; recent: { date: string; status: "present" | "absent" }[] };
  grades: Grade[];
}
export interface Assessment { id: string; classId: string; className: string; subject: string; title: string; term: string; date: string; maxScore: number }

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function shiftDate(date: string, days: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const niceDate = (date: string) =>
  new Date(date.length === 10 ? date + "T12:00:00" : date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
export const pct = (n: number) => `${Math.round(n * 10) / 10}%`;
