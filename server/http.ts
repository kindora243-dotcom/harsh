import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import type { Db, Queryable } from "./db.ts";
import { hashToken } from "./security.ts";

export class HttpError extends Error {
  status: number;
  code?: string;
  fields?: Record<string, string>;
  constructor(status: number, message: string, extra: { code?: string; fields?: Record<string, string> } = {}) {
    super(message);
    this.status = status;
    this.code = extra.code;
    this.fields = extra.fields;
  }
}
export const fieldError = (field: string, message: string, status = 400) =>
  new HttpError(status, message, { fields: { [field]: message } });

export type Role = "admin" | "teacher" | "parent";
export interface User {
  id: string;
  schoolId: string;
  role: Role;
  name: string;
  email: string;
  mustChangePassword: boolean;
  tokenHash: string;
}
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { user?: User }
  }
}

export const COOKIE = "schoolhub_session";
export function readCookie(req: Request) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, v] = part.trim().split("=");
    if (k === COOKIE && v) return v;
  }
}

/** Account status is re-read on every request, so disabling someone takes effect at once. */
export const loadUser = (db: Db) => async (req: Request, _res: Response, next: NextFunction) => {
  const token = readCookie(req);
  if (token) {
    const tokenHash = hashToken(token);
    const [u] = await db.query(
      `select u.* from schoolhub.sessions s join schoolhub.users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now() and u.status = 'active'`,
      [tokenHash],
    );
    if (u)
      req.user = {
        id: u.id, schoolId: u.school_id, role: u.role, name: u.name, email: u.email,
        mustChangePassword: u.must_change_password, tokenHash,
      };
  }
  next();
};

export const requireUser = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) throw new HttpError(401, "Please sign in to continue.", { code: "SIGNED_OUT" });
  if (req.user.mustChangePassword)
    throw new HttpError(403, "Choose your own password before continuing.", { code: "PASSWORD_CHANGE_REQUIRED" });
  if (roles.length && !roles.includes(req.user.role))
    throw new HttpError(403, "Your account does not have access to this.");
  next();
};

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const i of r.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
  throw new HttpError(400, Object.values(fields)[0]!, { fields });
}

export function idParam(req: Request) {
  const r = z.uuid().safeParse(req.params.id);
  if (!r.success) throw new HttpError(404, "Not found.");
  return r.data;
}

/** Admins can use any class in their school; teachers only the classes assigned to them. */
export async function requireClass(q: Queryable, user: User, classId: string) {
  const [c] = await q.query(
    `select c.id, c.name from schoolhub.classes c
     where c.id = $1 and c.school_id = $2
       and ($3 = 'admin' or exists (select 1 from schoolhub.teacher_classes t where t.class_id = c.id and t.teacher_id = $4))`,
    [classId, user.schoolId, user.role, user.id],
  );
  if (!c) throw new HttpError(404, "That class was not found, or it is not assigned to you.");
  return c as { id: string; name: string };
}

const text = (label: string, max: number) =>
  z.string({ error: `Enter ${label}.` }).trim().min(1, `Enter ${label}.`).max(max, `Use ${max} characters or fewer.`);
const optional = (max: number) =>
  z.string().trim().max(max, `Use ${max} characters or fewer.`).nullish().transform((v) => v || null);
const isoDate = z.iso.date({ error: "Choose a valid date." }).refine((d) => d >= "1900-01-01" && d <= "2100-12-31", "Choose a valid date.");
export const v = {
  text,
  optional,
  date: isoDate,
  // "Today" depends on the school's time zone, so accept the date anywhere on Earth has reached.
  pastDate: isoDate.refine(
    (d) => d <= new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10),
    "Choose today or an earlier date.",
  ),
  id: (label: string) => z.uuid({ error: `Choose ${label}.` }),
  email: z.string({ error: "Enter an email address." }).trim().toLowerCase().max(200).pipe(z.email("Enter a valid email address.")),
  password: z.string({ error: "Enter a password." }).min(8, "Use at least 8 characters.").max(200, "Use 200 characters or fewer."),
  code: z.string({ error: "Enter the 6-character school code." }).trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, "Enter the 6-character school code."),
};

export const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "23505";
