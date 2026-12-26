import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../server/app.ts";
import { openDb, type Db } from "../server/db.ts";

let db: Db, app: Express;
const PASSWORD = "correct-horse-1";
const today = new Date().toISOString().slice(0, 10);

type Agent = ReturnType<typeof client>;
function client() {
  const a = request.agent(app);
  const go = (m: "post" | "put" | "delete") => (path: string, body: object = {}) => a[m]("/api" + path).set("x-schoolhub", "1").send(body);
  return { get: (path: string) => a.get("/api" + path), post: go("post"), put: go("put"), del: go("delete") };
}
async function school(name: string) {
  const admin = client();
  const res = await admin.post("/schools", { schoolName: name, name: "Admin", email: "Admin@Example.com", password: PASSWORD });
  expect(res.status).toBe(201);
  const classes = (await admin.get("/classes")).body as { id: string; name: string }[];
  return { admin, code: res.body.schoolCode as string, classId: (n: string) => classes.find((c) => c.name === n)!.id };
}
async function addStudent(admin: Agent, name: string, extra: object = {}) {
  const res = await admin.post("/students", { name, grade: "5", ...extra });
  expect(res.status).toBe(201);
  return res.body.id as string;
}
async function enabledTeacher(s: Awaited<ReturnType<typeof school>>, email: string, classNames: string[]) {
  const { id } = (await s.admin.post("/teachers", { name: "Teacher", email, classIds: classNames.map(s.classId) })).body;
  const { temporaryPassword } = (await s.admin.post(`/teachers/${id}/access`, { enabled: true })).body;
  const teacher = client();
  expect((await teacher.post("/auth/login", { role: "teacher", code: s.code, email, password: temporaryPassword })).status).toBe(200);
  expect((await teacher.post("/auth/password", { current: temporaryPassword, password: PASSWORD })).status).toBe(200);
  return { id, teacher };
}
async function approvedParent(s: Awaited<ReturnType<typeof school>>, email: string) {
  const parent = client();
  expect((await parent.post("/auth/parent-register", { code: s.code, name: "Parent", email, password: PASSWORD })).status).toBe(201);
  const id = (await s.admin.get("/parents")).body.find((p: { email: string }) => p.email === email).id;
  await s.admin.post(`/parents/${id}/status`, { status: "active" });
  expect((await parent.post("/auth/login", { role: "parent", code: s.code, email, password: PASSWORD })).status).toBe(200);
  return { id, parent };
}

beforeAll(async () => {
  db = await openDb({ memory: true, url: process.env.TEST_DATABASE_URL });
  app = createApp(db, { rateLimits: false });
});
afterAll(() => db.close());

describe("school and accounts", () => {
  it("creates a school with a readable six-character code, and signs in and out", async () => {
    const s = await school("Alpha");
    expect(s.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    const c = client();
    const bad = await c.post("/auth/login", { role: "admin", code: s.code, email: "admin@example.com", password: "nope" });
    expect(bad.status).toBe(401);
    const ok = await c.post("/auth/login", { role: "admin", code: s.code.toLowerCase(), email: "ADMIN@example.com", password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.headers["set-cookie"]![0]).toMatch(/HttpOnly/);
    expect(ok.headers["set-cookie"]![0]).toMatch(/SameSite=Lax/);
    expect(JSON.stringify(ok.body)).not.toMatch(/hash/i);
    await c.post("/auth/logout");
    expect((await c.get("/students")).status).toBe(401);
  });
  it("never stores the plain password", async () => {
    const rows = await db.query("select password_hash from schoolhub.users where password_hash is not null");
    for (const row of rows) { expect(row.password_hash).toMatch(/^scrypt\$/); expect(row.password_hash).not.toContain(PASSWORD); }
  });
  it("returns friendly field errors", async () => {
    const r = await client().post("/schools", { schoolName: " ", name: "A", email: "bad", password: "short" });
    expect(r.status).toBe(400);
    expect(Object.keys(r.body.fields).sort()).toEqual(["email", "password", "schoolName"]);
  });
  it("blocks changes without the app header (cross-site requests)", async () => {
    expect((await request(app).post("/api/auth/logout").send({})).status).toBe(403);
  });
  it("limits repeated failed sign-ins", async () => {
    const limited = createApp(db, { rateLimits: true });
    const attempt = () => request(limited).post("/api/auth/login").set("x-schoolhub", "1").send({ role: "admin", code: "ABCDEF", email: "x@example.com", password: "bad" });
    for (let i = 0; i < 10; i++) expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(429);
  });
});

describe("students and classes", () => {
  it("requires, saves and reuses a custom class", async () => {
    const s = await school("Classes");
    const missing = await s.admin.post("/students", { name: "Kid", grade: "other" });
    expect(missing.status).toBe(400);
    expect(missing.body.fields.customClass).toBeTruthy();
    const id = await addStudent(s.admin, "Kid", { grade: "other", customClass: "Nursery A" });
    await addStudent(s.admin, "Kid 2", { grade: "other", customClass: "nursery a" });
    expect((await s.admin.get(`/students/${id}`)).body.student.className).toBe("Nursery A");
    const classes = (await s.admin.get("/classes")).body;
    expect(classes).toHaveLength(13);
    expect(classes[12]).toMatchObject({ name: "Nursery A", students: 2 });
    expect((await s.admin.del(`/classes/${classes[12].id}`)).status).toBe(409);
  });
  it("edits and removes a student", async () => {
    const s = await school("Edit");
    const id = await addStudent(s.admin, "Old");
    expect((await s.admin.put(`/students/${id}`, { name: "New", grade: "6", dateOfBirth: "2015-02-03" })).status).toBe(200);
    expect((await s.admin.get(`/students/${id}`)).body.student).toMatchObject({ name: "New", className: "Grade 6", dateOfBirth: "2015-02-03" });
    expect((await s.admin.del(`/students/${id}`)).status).toBe(200);
    expect((await s.admin.get("/students")).body).toEqual([]);
  });
});

describe("teacher access", () => {
  it("blocks sign-in until enabled, and cuts off a live session when disabled", async () => {
    const s = await school("Teachers");
    const { id } = (await s.admin.post("/teachers", { name: "T", email: "t@example.com", classIds: [s.classId("Grade 5")] })).body;
    const t = client();
    const login = (password: string) => t.post("/auth/login", { role: "teacher", code: s.code, email: "t@example.com", password });
    expect((await login("anything")).status).toBe(401);

    const { temporaryPassword } = (await s.admin.post(`/teachers/${id}/access`, { enabled: true })).body;
    expect((await login(temporaryPassword)).body.mustChangePassword).toBe(true);
    expect((await t.get("/classes")).body.code).toBe("PASSWORD_CHANGE_REQUIRED");
    await t.post("/auth/password", { current: temporaryPassword, password: PASSWORD });
    expect((await t.get("/classes")).status).toBe(200);

    await s.admin.post(`/teachers/${id}/access`, { enabled: false });
    expect((await t.get("/classes")).status).toBe(401);
    const blocked = await login(PASSWORD);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toMatch(/turned off/);

    const again = await s.admin.post(`/teachers/${id}/access`, { enabled: true });
    expect(again.body.temporaryPassword).toBeNull();
    expect((await t.get("/classes")).status).toBe(401); // the old session stays dead
    expect((await login(PASSWORD)).status).toBe(200);
  });
  it("limits teachers to their assigned classes and away from admin tools", async () => {
    const s = await school("Scope");
    const mine = await addStudent(s.admin, "Mine"), other = await addStudent(s.admin, "Other", { grade: "6", parentEmail: "p@example.com" });
    const { teacher } = await enabledTeacher(s, "t@example.com", ["Grade 5"]);
    expect((await teacher.get("/classes")).body.map((c: { name: string }) => c.name)).toEqual(["Grade 5"]);
    const g5 = s.classId("Grade 5"), g6 = s.classId("Grade 6");
    expect((await teacher.get(`/attendance?classId=${g6}&date=${today}`)).status).toBe(404);
    expect((await teacher.put("/attendance", { classId: g5, date: today, entries: [{ studentId: other, status: "present" }] })).status).toBe(404);
    expect((await teacher.put("/attendance", { classId: g5, date: today, entries: [{ studentId: mine, status: "present" }] })).status).toBe(200);
    const a = (await s.admin.post("/assessments", { classId: g6, subject: "Maths", title: "Quiz", term: "Term 1", date: today, maxScore: 10 })).body.id;
    expect((await teacher.get(`/assessments/${a}`)).status).toBe(404);
    expect((await teacher.put(`/assessments/${a}/grades`, { entries: [] })).status).toBe(404);
    expect((await teacher.del(`/assessments/${a}`)).status).toBe(404);
    for (const p of ["/students", `/students/${mine}`, "/teachers", "/parents", `/reports/attendance?from=${today}&to=${today}`, "/parent/children"])
      expect((await teacher.get(p)).status, p).toBe(403);
    expect((await teacher.post("/announcements", { title: "x", body: "y", audience: "everyone" })).status).toBe(403);
  });
});

describe("parent access", () => {
  it("needs a recorded email and admin approval, and shows only linked children", async () => {
    const s = await school("Parents");
    const child = await addStudent(s.admin, "Asha", { parentEmail: "Mum@Example.com" });
    const stranger = await addStudent(s.admin, "Ravi", { parentEmail: "dad@example.com" });
    const p = client();
    const reg = (email: string, code = s.code) => p.post("/auth/parent-register", { code, name: "Mum", email, password: PASSWORD });
    expect((await reg("nobody@example.com")).status).toBe(404);
    expect((await reg("mum@example.com", "ZZZZZZ")).status).toBe(404);
    expect((await reg("mum@example.com")).status).toBe(201);
    expect((await reg("mum@example.com")).status).toBe(409);
    const login = () => p.post("/auth/login", { role: "parent", code: s.code, email: "mum@example.com", password: PASSWORD });
    expect((await login()).status).toBe(403);
    expect((await p.get("/parent/children")).status).toBe(401);

    const [pending] = (await s.admin.get("/parents")).body;
    expect(pending).toMatchObject({ status: "pending", children: [{ name: "Asha" }] });
    await s.admin.post(`/parents/${pending.id}/status`, { status: "active" });
    expect((await login()).status).toBe(200);
    expect((await p.get("/parent/children")).body.children.map((c: { id: string }) => c.id)).toEqual([child]);
    expect((await p.get(`/parent/children/${child}`)).body.student.name).toBe("Asha");
    expect((await p.get(`/parent/children/${stranger}`)).status).toBe(404);
    for (const path of ["/students", `/students/${child}`, "/classes", "/teachers", "/parents", `/dashboard?date=${today}`])
      expect((await p.get(path)).status, path).toBe(403);

    await s.admin.post(`/parents/${pending.id}/status`, { status: "rejected" });
    expect((await p.get("/parent/children")).status).toBe(401);
    expect((await login()).status).toBe(403);
    expect((await reg("mum@example.com")).status).toBe(201); // may apply again, back to pending
    expect((await login()).status).toBe(403);
  });
  it("lets an admin issue a new temporary password", async () => {
    const s = await school("Reset");
    await addStudent(s.admin, "Asha", { parentEmail: "mum@example.com" });
    const { id, parent } = await approvedParent(s, "mum@example.com");
    const { temporaryPassword } = (await s.admin.post(`/people/${id}/reset-password`)).body;
    expect((await parent.get("/parent/children")).status).toBe(401);
    const res = await parent.post("/auth/login", { role: "parent", code: s.code, email: "mum@example.com", password: temporaryPassword });
    expect(res.body.mustChangePassword).toBe(true);
  });
});

describe("attendance", () => {
  it("saves toggles and reports only from saved rows", async () => {
    const s = await school("Attendance");
    const a = await addStudent(s.admin, "A"), b = await addStudent(s.admin, "B");
    const classId = s.classId("Grade 5");
    const mark = (date: string, studentId: string, status: string) => s.admin.put("/attendance", { classId, date, entries: [{ studentId, status }] });
    const report = async () => (await s.admin.get(`/reports/attendance?classId=${classId}&from=2026-01-01&to=2026-01-31`)).body;
    expect((await report()).total).toEqual({ marked: 0, present: 0, absent: 0 });
    expect((await mark("2026-01-05", a, "present")).status).toBe(200);
    await mark("2026-01-05", a, "absent");
    await mark("2026-01-06", a, "present");
    await mark("2026-02-01", a, "present"); // outside the range
    const day = (await s.admin.get(`/attendance?classId=${classId}&date=2026-01-05`)).body;
    expect(day.map((x: { status: string }) => x.status)).toEqual(["absent", null]);
    expect((await report()).rows).toEqual([
      { id: a, name: "A", marked: 2, present: 1, absent: 1 }, { id: b, name: "B", marked: 0, present: 0, absent: 0 }]);
    expect((await mark("2999-01-01", a, "present")).status).toBe(400);
    expect((await mark("2026-01-05", a, "late")).status).toBe(400);
  });
});

describe("gradebook", () => {
  it("validates scores and calculates averages from saved grades", async () => {
    const s = await school("Grades");
    const a = await addStudent(s.admin, "A"), b = await addStudent(s.admin, "B");
    const classId = s.classId("Grade 5");
    const base = { classId, subject: "Maths", title: "Quiz", term: "Term 1", date: today };
    expect((await s.admin.post("/assessments", { ...base, maxScore: 0 })).status).toBe(400);
    const id = (await s.admin.post("/assessments", { ...base, maxScore: 20 })).body.id;
    await s.admin.post("/assessments", { ...base, title: "Unscored", subject: "Art", maxScore: 10 });
    const save = (score: number | null, studentId = a) => s.admin.put(`/assessments/${id}/grades`, { entries: [{ studentId, score }] });
    expect((await save(21)).body.error).toBe("Scores must be between 0 and 20.");
    expect((await save(-1)).status).toBe(400);
    expect((await save(15.5)).status).toBe(200);
    expect((await s.admin.put(`/assessments/${id}`, { ...base, maxScore: 10 })).body.fields.maxScore).toBeTruthy();
    const report = (await s.admin.get(`/reports/academic?classId=${classId}`)).body;
    expect(report.assessments).toBe(2);
    expect(report.subjects).toEqual([
      { name: "Art", assessments: 1, scores: 0, average: null }, { name: "Maths", assessments: 1, scores: 1, average: 77.5 }]);
    expect(report.students).toEqual([{ id: a, name: "A", scored: 1, average: 77.5 }, { id: b, name: "B", scored: 0, average: null }]);
    await save(null);
    expect((await s.admin.get(`/assessments/${id}`)).body.students[0].score).toBeNull();
  });
});

describe("announcements", () => {
  it("reach only the intended audience", async () => {
    const s = await school("News");
    await addStudent(s.admin, "A", { parentEmail: "five@example.com" });
    await addStudent(s.admin, "B", { grade: "6", parentEmail: "six@example.com" });
    const { teacher } = await enabledTeacher(s, "t@example.com", ["Grade 6"]);
    const five = await approvedParent(s, "five@example.com"), six = await approvedParent(s, "six@example.com");
    const post = (title: string, audience: string, classIds: string[] = []) => s.admin.post("/announcements", { title, body: "Hello", audience, classIds });
    expect((await post("none", "classes")).status).toBe(400);
    await post("all", "everyone"); await post("par", "parents"); await post("tea", "teachers"); await post("g5", "classes", [s.classId("Grade 5")]);
    const titles = async (c: Agent) => (await c.get("/announcements")).body.map((a: { title: string }) => a.title).sort();
    expect(await titles(s.admin)).toEqual(["all", "g5", "par", "tea"]);
    expect(await titles(five.parent)).toEqual(["all", "g5", "par"]);
    expect(await titles(six.parent)).toEqual(["all", "par"]);
    expect(await titles(teacher)).toEqual(["all", "tea"]);
  });
});

describe("school separation", () => {
  it("never lets one school read or change another's records", async () => {
    const one = await school("One"), two = await school("Two");
    const student = await addStudent(one.admin, "Secret", { parentEmail: "same@example.com" });
    await addStudent(two.admin, "Theirs", { parentEmail: "same@example.com" });
    const { id: teacher } = (await one.admin.post("/teachers", { name: "T", email: "t@example.com" })).body;
    const { id: parentId } = await approvedParent(one, "same@example.com");
    const classId = one.classId("Grade 5");
    const { id: assessment } = (await one.admin.post("/assessments", { classId, subject: "M", title: "Q", term: "T", date: today, maxScore: 5 })).body;
    const { id: news } = (await one.admin.post("/announcements", { title: "n", body: "b", audience: "everyone" })).body;

    const t = two.admin;
    expect((await t.get("/students")).body.map((x: { name: string }) => x.name)).toEqual(["Theirs"]);
    expect((await t.get("/teachers")).body).toEqual([]);
    expect((await t.get("/parents")).body).toEqual([]);
    expect((await t.get("/announcements")).body).toEqual([]);
    const attempts = [
      t.get(`/students/${student}`), t.put(`/students/${student}`, { name: "x", grade: "1" }), t.del(`/students/${student}`),
      t.put(`/teachers/${teacher}`, { name: "x", email: "x@example.com" }), t.del(`/teachers/${teacher}`), t.post(`/teachers/${teacher}/access`, { enabled: true }),
      t.post(`/parents/${parentId}/status`, { status: "rejected" }), t.post(`/people/${parentId}/reset-password`),
      t.get(`/attendance?classId=${classId}&date=${today}`), t.put("/attendance", { classId: two.classId("Grade 5"), date: today, entries: [{ studentId: student, status: "absent" }] }),
      t.get(`/assessments?classId=${classId}`), t.get(`/assessments/${assessment}`), t.del(`/assessments/${assessment}`),
      t.put(`/assessments/${assessment}/grades`, { entries: [{ studentId: student, score: 1 }] }),
      t.get(`/reports/attendance?classId=${classId}&from=${today}&to=${today}`), t.get(`/reports/academic?classId=${classId}`), t.del(`/announcements/${news}`),
    ];
    for (const [i, a] of (await Promise.all(attempts)).entries()) expect(a.status, `attempt ${i}`).toBe(404);
    expect((await t.post("/announcements", { title: "x", body: "y", audience: "classes", classIds: [classId] })).status).toBe(400);
    expect((await one.admin.get(`/students/${student}`)).body.student.name).toBe("Secret");
  });
});
