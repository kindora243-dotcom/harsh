import { Router, type Request, type Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Db } from "../db.ts";
import { COOKIE, HttpError, fieldError, isUniqueViolation, parse, v } from "../http.ts";
import { hashPassword, hashToken, newSchoolCode, newSessionToken, verifyPassword } from "../security.ts";

const SESSION_DAYS = 14;
const cookieOptions = () => ({
  httpOnly: true, sameSite: "lax" as const, path: "/", secure: process.env.NODE_ENV === "production",
});

async function startSession(db: Db, res: Response, userId: string) {
  const token = newSessionToken();
  await db.query("delete from schoolhub.sessions where expires_at < now()");
  await db.query(
    `insert into schoolhub.sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [hashToken(token), userId],
  );
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: SESSION_DAYS * 86400_000 });
}

async function profile(db: Db, userId: string) {
  const [u] = await db.query(
    `select u.id, u.role, u.name, u.email, u.must_change_password as "mustChangePassword",
            s.name as "schoolName", s.code as "schoolCode"
     from schoolhub.users u join schoolhub.schools s on s.id = u.school_id where u.id = $1`,
    [userId],
  );
  return u;
}

export function authRoutes(db: Db, limits: boolean) {
  const r = Router();
  const limit = (max: number, key?: (req: Request) => string, failuresOnly = false) =>
    rateLimit({
      windowMs: 15 * 60_000, limit: max, standardHeaders: true, legacyHeaders: false,
      skip: () => !limits, skipSuccessfulRequests: failuresOnly, keyGenerator: key,
      handler: () => { throw new HttpError(429, "Too many attempts. Please wait 15 minutes and try again."); },
    });
  // A whole school often shares one IP address, so the tight limit is per account and address.
  const perAccount = limit(10, (req) =>
    [ipKeyGenerator(req.ip ?? ""), req.body?.role, req.body?.code, req.body?.email].map((x) => String(x).trim().toLowerCase()).join("|"), true);

  r.post("/schools", limit(10), async (req, res) => {
    const b = parse(z.object({
      schoolName: v.text("the school name", 120), name: v.text("your name", 100), email: v.email, password: v.password,
    }), req.body);
    const hash = await hashPassword(b.password);
    let userId = "";
    for (let attempt = 0; !userId; attempt++) {
      try {
        userId = await db.tx(async (q) => {
          const [s] = await q.query("insert into schoolhub.schools (name, code) values ($1, $2) returning id", [b.schoolName, newSchoolCode()]);
          await q.query(
            "insert into schoolhub.classes (school_id, name, grade) select $1::uuid, 'Grade ' || g, g from generate_series(1, 12) g", [s!.id]);
          const [u] = await q.query(
            `insert into schoolhub.users (school_id, role, name, email, password_hash, status)
             values ($1, 'admin', $2, $3, $4, 'active') returning id`, [s!.id, b.name, b.email, hash]);
          return u!.id as string;
        });
      } catch (e) {
        if (!isUniqueViolation(e) || attempt > 5) throw e; // school code collision: try another
      }
    }
    await startSession(db, res, userId);
    res.status(201).json(await profile(db, userId));
  });

  r.post("/auth/login", limit(100, undefined, true), perAccount, async (req, res) => {
    const b = parse(z.object({
      role: z.enum(["admin", "teacher", "parent"]), code: v.code, email: v.email,
      password: z.string({ error: "Enter your password." }).min(1, "Enter your password.").max(200),
    }), req.body);
    const [u] = await db.query(
      `select u.id, u.status, u.password_hash from schoolhub.users u join schoolhub.schools s on s.id = u.school_id
       where s.code = $1 and u.role = $2 and u.email = $3`, [b.code, b.role, b.email]);
    if (!(await verifyPassword(b.password, u?.password_hash)))
      throw new HttpError(401, "The school code, email or password is not correct." +
        (b.role === "teacher" ? " If you have not signed in before, ask your school admin to enable your access." : ""));
    if (u!.status !== "active")
      throw new HttpError(403, {
        pending: "Your account is waiting for the school admin to approve it.",
        rejected: "The school has not approved access for this account. Please contact the school.",
        disabled: "Your access has been turned off. Please ask your school admin to enable it.",
      }[u!.status as "pending"], { code: "NOT_ACTIVE" });
    await startSession(db, res, u!.id);
    res.json(await profile(db, u!.id));
  });

  r.post("/auth/parent-register", limit(30), async (req, res) => {
    const b = parse(z.object({ code: v.code, name: v.text("your name", 100), email: v.email, password: v.password }), req.body);
    const hash = await hashPassword(b.password);
    const [match] = await db.query(
      `select s.id from schoolhub.schools s where s.code = $1
       and exists (select 1 from schoolhub.students t where t.school_id = s.id and t.parent_email = $2)`, [b.code, b.email]);
    if (!match)
      throw new HttpError(404, "We could not match that school code and email to a student. Use the email address the school has on record for your child, or contact the school.");
    // A rejected parent may apply again; every application still needs admin approval.
    const [saved] = await db.query(
      `insert into schoolhub.users (school_id, role, name, email, password_hash, status) values ($1, 'parent', $2, $3, $4, 'pending')
       on conflict (school_id, role, email) do update
         set name = excluded.name, password_hash = excluded.password_hash, status = 'pending', must_change_password = false, created_at = now()
         where schoolhub.users.status = 'rejected'
       returning id`, [match.id, b.name, b.email, hash]);
    if (!saved) throw fieldError("email", "An account with this email already exists. Try signing in, or contact the school.", 409);
    res.status(201).json({ status: "pending" });
  });

  r.get("/auth/me", async (req, res) => {
    res.json(req.user ? await profile(db, req.user.id) : null);
  });

  r.post("/auth/logout", async (req, res) => {
    if (req.user) await db.query("delete from schoolhub.sessions where token_hash = $1", [req.user.tokenHash]);
    res.clearCookie(COOKIE, cookieOptions());
    res.json({ ok: true });
  });

  // Uses req.user directly because requireUser blocks accounts that still have a temporary password.
  r.post("/auth/password", limit(20, undefined, true), async (req, res) => {
    const user = req.user;
    if (!user) throw new HttpError(401, "Please sign in to continue.", { code: "SIGNED_OUT" });
    const b = parse(z.object({ current: z.string({ error: "Enter your current password." }).min(1, "Enter your current password.").max(200), password: v.password }), req.body);
    const [u] = await db.query("select password_hash from schoolhub.users where id = $1", [user.id]);
    if (!(await verifyPassword(b.current, u?.password_hash))) throw fieldError("current", "Your current password is not correct.");
    if (b.current === b.password) throw fieldError("password", "Choose a password different from the current one.");
    const hash = await hashPassword(b.password);
    await db.tx(async (q) => {
      await q.query("update schoolhub.users set password_hash = $2, must_change_password = false where id = $1", [user.id, hash]);
      await q.query("delete from schoolhub.sessions where user_id = $1 and token_hash <> $2", [user.id, user.tokenHash]);
    });
    res.json(await profile(db, user.id));
  });

  return r;
}
