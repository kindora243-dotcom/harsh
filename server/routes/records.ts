import { Router } from "express";
import { z } from "zod";
import type { Db, Queryable } from "../db.ts";
import { HttpError, fieldError, idParam, parse, requireClass, requireUser, v, type User } from "../http.ts";

/** One student's saved profile, attendance and grades. Callers must check access first. */
export async function studentRecord(q: Queryable, id: string) {
  const [student] = await q.query(
    `select s.id, s.name, s.roll_no as "rollNo", s.date_of_birth::text as "dateOfBirth", s.parent_name as "parentName",
       s.parent_email as "parentEmail", s.parent_phone as "parentPhone", c.id as "classId", c.name as "className", c.grade
     from schoolhub.students s join schoolhub.classes c on c.id = s.class_id where s.id = $1`, [id]);
  const [attendance] = await q.query(
    `select count(*)::int as marked, count(*) filter (where status = 'present')::int as present from schoolhub.attendance where student_id = $1`, [id]);
  const recent = await q.query(`select date::text, status from schoolhub.attendance where student_id = $1 order by date desc limit 30`, [id]);
  const grades = await q.query(
    `select a.id, a.subject, a.title, a.term, a.date::text, a.max_score::float8 as "maxScore", g.score::float8
     from schoolhub.grades g join schoolhub.assessments a on a.id = g.assessment_id where g.student_id = $1 order by a.date desc, a.created_at desc`, [id]);
  return { student, attendance: { ...attendance, recent }, grades };
}

const announcementFields = `a.id, a.title, a.body, a.audience, a.created_at as "createdAt", (select name from schoolhub.users where id = a.created_by) as author,
  (select coalesce(json_agg(c.name order by c.grade nulls last, c.name), '[]') from schoolhub.announcement_classes ac join schoolhub.classes c on c.id = ac.class_id where ac.announcement_id = a.id) as classes`;

/** Only what this person is meant to see: parents by their children's classes, teachers by assigned classes. */
function announcementsFor(q: Queryable, u: User, limit = 100) {
  return q.query(
    `select ${announcementFields} from schoolhub.announcements a
     where a.school_id = $1 and ($2 = 'admin' or a.audience = 'everyone' or a.audience = $2 || 's'
       or (a.audience = 'classes' and exists (
         select 1 from schoolhub.announcement_classes ac where ac.announcement_id = a.id and (
           ($2 = 'teacher' and exists (select 1 from schoolhub.teacher_classes t where t.class_id = ac.class_id and t.teacher_id = $3))
           or ($2 = 'parent' and exists (select 1 from schoolhub.students s where s.class_id = ac.class_id and s.school_id = $1 and s.parent_email = $4))))))
     order by a.created_at desc limit ${limit}`, [u.schoolId, u.role, u.id, u.email]);
}

const childrenOf = (q: Queryable, u: User) => q.query(
  `select s.id, s.name, c.name as "className" from schoolhub.students s join schoolhub.classes c on c.id = s.class_id
   where s.school_id = $1 and s.parent_email = $2 order by lower(s.name)`, [u.schoolId, u.email]);

const assessmentBody = z.object({
  classId: v.id("a class"), subject: v.text("a subject", 60), title: v.text("a title", 100), term: v.text("a term", 40), date: v.date,
  maxScore: z.coerce.number({ error: "Enter the maximum score." }).positive("The maximum score must be more than 0.").max(10000, "Use 10,000 or less.")
    .multipleOf(0.01, "Use up to 2 decimal places."),
});
const assessmentFields = `a.id, a.class_id as "classId", c.name as "className", a.subject, a.title, a.term, a.date::text, a.max_score::float8 as "maxScore"`;

export function recordRoutes(db: Db) {
  const r = Router();
  const staff = requireUser("admin", "teacher");
  const admin = requireUser("admin");

  r.get("/dashboard", staff, async (req, res) => {
    const u = req.user!;
    const { date } = parse(z.object({ date: v.date }), req.query);
    const scope = `($2 = 'admin' or s.class_id in (select class_id from schoolhub.teacher_classes where teacher_id = $3))`;
    const args = [u.schoolId, u.role, u.id];
    const [students] = await db.query(`select count(*)::int as n from schoolhub.students s where s.school_id = $1 and ${scope}`, args);
    const [today] = await db.query(
      `select count(*) filter (where a.status='present')::int as present, count(*) filter (where a.status='absent')::int as absent
       from schoolhub.attendance a join schoolhub.students s on s.id = a.student_id where s.school_id = $1 and ${scope} and a.date = $4`, [...args, date]);
    const [people] = u.role === "admin" ? await db.query(
      `select count(*) filter (where role='teacher')::int as teachers, count(*) filter (where role='teacher' and status='active')::int as "teachersEnabled",
         count(*) filter (where role='parent' and status='pending')::int as "parentsPending" from schoolhub.users where school_id = $1`, [u.schoolId]) : [];
    res.json({ students: students!.n, today, ...people, announcements: await announcementsFor(db, u, 3) });
  });

  // ---- Attendance ----------------------------------------------------------
  r.get("/attendance", staff, async (req, res) => {
    const f = parse(z.object({ classId: v.id("a class"), date: v.pastDate }), req.query);
    await requireClass(db, req.user!, f.classId);
    res.json(await db.query(
      `select s.id, s.name, s.roll_no as "rollNo", a.status from schoolhub.students s
       left join schoolhub.attendance a on a.student_id = s.id and a.date = $2
       where s.class_id = $1 order by lower(s.name)`, [f.classId, f.date]));
  });
  r.put("/attendance", staff, async (req, res) => {
    const b = parse(z.object({
      classId: v.id("a class"), date: v.pastDate,
      entries: z.array(z.object({ studentId: z.uuid(), status: z.enum(["present", "absent"]) })).min(1, "Nothing to save.").max(1000),
    }), req.body);
    const u = req.user!;
    await requireClass(db, u, b.classId);
    const ids = b.entries.map((e) => e.studentId);
    if (new Set(ids).size !== ids.length) throw new HttpError(400, "Each student can only be marked once.");
    await db.tx(async (q) => {
      const saved = await q.query(
        `insert into schoolhub.attendance (school_id, student_id, date, status, marked_by)
         select s.school_id, s.id, $3::date, e.status, $4::uuid
         from unnest($1::uuid[], $2::text[]) as e(id, status) join schoolhub.students s on s.id = e.id
         where s.class_id = $5 and s.school_id = $6
         on conflict (student_id, date) do update set status = excluded.status, marked_by = excluded.marked_by, updated_at = now()
         returning student_id`, [ids, b.entries.map((e) => e.status), b.date, u.id, b.classId, u.schoolId]);
      if (saved.length !== ids.length) throw new HttpError(404, "A student is no longer in this class. Reload and try again.");
    });
    res.json({ saved: ids.length });
  });

  // ---- Gradebook -----------------------------------------------------------
  const findAssessment = async (q: Queryable, u: User, id: string, lock = "") => {
    const [a] = await q.query(
      `select ${assessmentFields} from schoolhub.assessments a join schoolhub.classes c on c.id = a.class_id
       where a.id = $1 and a.school_id = $2 and ($3 = 'admin' or exists (select 1 from schoolhub.teacher_classes t where t.class_id = a.class_id and t.teacher_id = $4)) ${lock}`,
      [id, u.schoolId, u.role, u.id]);
    if (!a) throw new HttpError(404, "Assessment not found.");
    return a;
  };
  const sheet = (q: Queryable, a: { id: string; classId: string }) => q.query(
    `select s.id, s.name, s.roll_no as "rollNo", g.score::float8 from schoolhub.students s
     left join schoolhub.grades g on g.student_id = s.id and g.assessment_id = $1
     where s.class_id = $2 or g.student_id is not null order by lower(s.name)`, [a.id, a.classId]);

  r.get("/assessments", staff, async (req, res) => {
    const f = parse(z.object({ classId: v.id("a class") }), req.query);
    await requireClass(db, req.user!, f.classId);
    res.json(await db.query(
      `select ${assessmentFields}, (select count(*)::int from schoolhub.grades g where g.assessment_id = a.id) as scored,
         (select avg(g.score / a.max_score * 100)::float8 from schoolhub.grades g where g.assessment_id = a.id) as average
       from schoolhub.assessments a join schoolhub.classes c on c.id = a.class_id where a.class_id = $1 order by a.date desc, a.created_at desc`, [f.classId]));
  });
  r.post("/assessments", staff, async (req, res) => {
    const b = parse(assessmentBody, req.body);
    await requireClass(db, req.user!, b.classId);
    const [a] = await db.query(
      `insert into schoolhub.assessments (school_id, class_id, subject, title, term, date, max_score, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [req.user!.schoolId, b.classId, b.subject, b.title, b.term, b.date, b.maxScore, req.user!.id]);
    res.status(201).json(a);
  });
  r.get("/assessments/:id", staff, async (req, res) => {
    const a = await findAssessment(db, req.user!, idParam(req));
    res.json({ assessment: a, students: await sheet(db, a as { id: string; classId: string }) });
  });
  r.put("/assessments/:id", staff, async (req, res) => {
    const b = parse(assessmentBody.omit({ classId: true }), req.body);
    const id = idParam(req);
    await db.tx(async (q) => {
      await findAssessment(q, req.user!, id, "for update of a");
      const [top] = await q.query("select max(score)::float8 as score from schoolhub.grades where assessment_id = $1", [id]);
      if (top?.score > b.maxScore) throw fieldError("maxScore", `A student already has ${top!.score}. The maximum cannot be lower than that.`);
      await q.query("update schoolhub.assessments set subject=$2, title=$3, term=$4, date=$5, max_score=$6 where id=$1", [id, b.subject, b.title, b.term, b.date, b.maxScore]);
    });
    res.json({ id });
  });
  r.delete("/assessments/:id", staff, async (req, res) => {
    const id = idParam(req);
    await findAssessment(db, req.user!, id);
    await db.query("delete from schoolhub.assessments where id = $1", [id]);
    res.json({ ok: true });
  });
  r.put("/assessments/:id/grades", staff, async (req, res) => {
    const b = parse(z.object({
      entries: z.array(z.object({
        studentId: z.uuid(),
        score: z.number({ error: "Scores must be numbers." }).min(0, "Scores cannot be below 0.").multipleOf(0.01, "Use up to 2 decimal places.").nullable(),
      })).max(1000),
    }), req.body);
    const id = idParam(req), u = req.user!;
    await db.tx(async (q) => {
      const a = await findAssessment(q, u, id, "for update of a") as { id: string; classId: string; maxScore: number };
      if (b.entries.some((e) => e.score !== null && e.score > a.maxScore)) throw new HttpError(400, `Scores must be between 0 and ${a.maxScore}.`);
      const allowed = new Set((await sheet(q, a)).map((s) => s.id));
      if (b.entries.some((e) => !allowed.has(e.studentId))) throw new HttpError(404, "A student is no longer in this class. Reload and try again.");
      for (const e of b.entries) {
        if (e.score === null) await q.query("delete from schoolhub.grades where assessment_id=$1 and student_id=$2", [id, e.studentId]);
        else await q.query(
          `insert into schoolhub.grades (school_id, assessment_id, student_id, score, updated_by) values ($1,$2,$3,$4,$5)
           on conflict (assessment_id, student_id) do update set score=excluded.score, updated_by=excluded.updated_by, updated_at=now()`,
          [u.schoolId, id, e.studentId, e.score, u.id]);
      }
    });
    res.json({ saved: b.entries.length });
  });

  // ---- Reports: every figure is computed here from saved rows ---------------
  r.get("/reports/attendance", admin, async (req, res) => {
    const f = parse(z.object({ classId: z.uuid().optional(), from: v.date, to: v.date }), req.query);
    if (f.from > f.to) throw fieldError("from", "The start date must be before the end date.");
    if (f.classId) await requireClass(db, req.user!, f.classId);
    const counts = `count(a.date)::int as marked, count(a.date) filter (where a.status='present')::int as present, count(a.date) filter (where a.status='absent')::int as absent`;
    const rows = f.classId
      ? await db.query(
        `select s.id, s.name, ${counts} from schoolhub.students s left join schoolhub.attendance a on a.student_id = s.id and a.date between $2 and $3
         where s.school_id = $1 and s.class_id = $4 group by s.id order by lower(s.name)`, [req.user!.schoolId, f.from, f.to, f.classId])
      : await db.query(
        `select c.id, c.name, ${counts} from schoolhub.classes c join schoolhub.students s on s.class_id = c.id
         left join schoolhub.attendance a on a.student_id = s.id and a.date between $2 and $3
         where c.school_id = $1 group by c.id order by c.grade nulls last, lower(c.name)`, [req.user!.schoolId, f.from, f.to]);
    const sum = (k: string) => rows.reduce((n, x) => n + x[k], 0);
    res.json({ rows, total: { marked: sum("marked"), present: sum("present"), absent: sum("absent") } });
  });
  r.get("/reports/academic", admin, async (req, res) => {
    const f = parse(z.object({ classId: v.id("a class"), term: z.string().max(40).optional() }), req.query);
    await requireClass(db, req.user!, f.classId);
    const term = f.term || null, args = [f.classId, term];
    const where = "a.class_id = $1 and ($2::text is null or a.term = $2)";
    const [count] = await db.query(`select count(*)::int as n from schoolhub.assessments a where ${where}`, args);
    const subjects = await db.query(
      `select a.subject as name, count(distinct a.id)::int as assessments, count(g.score)::int as scores, avg(g.score / a.max_score * 100)::float8 as average
       from schoolhub.assessments a left join schoolhub.grades g on g.assessment_id = a.id where ${where} group by a.subject order by a.subject`, args);
    const students = await db.query(
      `select s.id, s.name, count(x.pct)::int as scored, avg(x.pct)::float8 as average from schoolhub.students s
       left join (select g.student_id, g.score / a.max_score * 100 as pct from schoolhub.grades g join schoolhub.assessments a on a.id = g.assessment_id where ${where}) x
         on x.student_id = s.id where s.class_id = $1 group by s.id order by lower(s.name)`, args);
    const terms = await db.query("select distinct term from schoolhub.assessments where class_id = $1 order by term", [f.classId]);
    res.json({ assessments: count!.n, subjects, students, terms: terms.map((t) => t.term) });
  });

  // ---- Announcements -------------------------------------------------------
  r.get("/announcements", requireUser(), async (req, res) => {
    res.json(await announcementsFor(db, req.user!));
  });
  r.post("/announcements", admin, async (req, res) => {
    const b = parse(z.object({
      title: v.text("a title", 120), body: v.text("a message", 4000),
      audience: z.enum(["everyone", "parents", "teachers", "classes"], { error: "Choose who this is for." }),
      classIds: z.array(z.uuid()).max(200).default([]),
    }).refine((x) => x.audience !== "classes" || x.classIds.length, { path: ["classIds"], message: "Choose at least one class." }), req.body);
    const u = req.user!, classIds = [...new Set(b.classIds)];
    const id = await db.tx(async (q) => {
      const [a] = await q.query("insert into schoolhub.announcements (school_id, title, body, audience, created_by) values ($1,$2,$3,$4,$5) returning id",
        [u.schoolId, b.title, b.body, b.audience, u.id]);
      if (b.audience === "classes") {
        const rows = await q.query(
          `insert into schoolhub.announcement_classes (school_id, announcement_id, class_id)
           select school_id, $2::uuid, id from schoolhub.classes where school_id=$1 and id = any($3::uuid[]) returning class_id`, [u.schoolId, a!.id, classIds]);
        if (rows.length !== classIds.length) throw fieldError("classIds", "One of those classes no longer exists.");
      }
      return a!.id;
    });
    res.status(201).json({ id });
  });
  r.delete("/announcements/:id", admin, async (req, res) => {
    const rows = await db.query("delete from schoolhub.announcements where id=$1 and school_id=$2 returning id", [idParam(req), req.user!.schoolId]);
    if (!rows.length) throw new HttpError(404, "Announcement not found.");
    res.json({ ok: true });
  });

  // ---- Parent area ---------------------------------------------------------
  r.get("/parent/children", requireUser("parent"), async (req, res) => {
    const u = req.user!;
    res.json({ children: await childrenOf(db, u), announcements: await announcementsFor(db, u, 3) });
  });
  r.get("/parent/children/:id", requireUser("parent"), async (req, res) => {
    const id = idParam(req);
    if (!(await childrenOf(db, req.user!)).some((c) => c.id === id)) throw new HttpError(404, "Not found.");
    res.json(await studentRecord(db, id));
  });

  return r;
}
