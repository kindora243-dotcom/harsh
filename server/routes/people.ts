import { Router } from "express";
import { z } from "zod";
import type { Db, Queryable } from "../db.ts";
import { HttpError, fieldError, idParam, isUniqueViolation, parse, requireUser, v } from "../http.ts";
import { hashPassword, newTemporaryPassword } from "../security.ts";
import { studentRecord } from "./records.ts";

const studentBody = z.object({
  name: v.text("the student's name", 100),
  grade: z.union([z.literal("other"), z.coerce.number().int().min(1).max(12)], { error: "Choose a class." }),
  customClass: v.optional(60),
  rollNo: v.optional(30),
  dateOfBirth: z.preprocess((x) => x || null, v.pastDate.nullable()),
  parentName: v.optional(100),
  parentEmail: z.preprocess((x) => (typeof x === "string" && !x.trim() ? null : (x ?? null)), v.email.nullable()),
  parentPhone: v.optional(30),
}).refine((b) => b.grade !== "other" || b.customClass, { path: ["customClass"], message: "Enter the class name, for example Nursery A." });

const teacherBody = z.object({
  name: v.text("the teacher's name", 100), email: v.email, phone: v.optional(30), subject: v.optional(100),
  classIds: z.array(z.uuid()).max(200).default([]),
});

async function classFor(q: Queryable, schoolId: string, b: z.infer<typeof studentBody>) {
  if (b.grade !== "other") {
    const [c] = await q.query("select id from schoolhub.classes where school_id = $1 and grade = $2", [schoolId, b.grade]);
    return c!.id as string;
  }
  // Reuse a class with the same name, whatever its capitalisation.
  await q.query("insert into schoolhub.classes (school_id, name) values ($1, $2) on conflict (school_id, lower(name)) do nothing", [schoolId, b.customClass]);
  const [c] = await q.query("select id from schoolhub.classes where school_id = $1 and lower(name) = lower($2)", [schoolId, b.customClass]);
  return c!.id as string;
}

async function setClasses(q: Queryable, schoolId: string, teacherId: string, classIds: string[]) {
  await q.query("delete from schoolhub.teacher_classes where teacher_id = $1", [teacherId]);
  await q.query(
    `insert into schoolhub.teacher_classes (school_id, teacher_id, class_id)
     select school_id, $2::uuid, id from schoolhub.classes where school_id = $1 and id = any($3::uuid[])`, [schoolId, teacherId, classIds]);
}

export function peopleRoutes(db: Db) {
  const r = Router();
  const admin = requireUser("admin");

  // ---- Classes -------------------------------------------------------------
  r.get("/classes", requireUser("admin", "teacher"), async (req, res) => {
    const u = req.user!;
    res.json(await db.query(
      `select c.id, c.name, c.grade,
         (select count(*)::int from schoolhub.students s where s.class_id = c.id) as students,
         (select coalesce(json_agg(t.name order by t.name), '[]') from schoolhub.teacher_classes tc join schoolhub.users t on t.id = tc.teacher_id where tc.class_id = c.id) as teachers
       from schoolhub.classes c
       where c.school_id = $1 and ($2 = 'admin' or exists (select 1 from schoolhub.teacher_classes x where x.class_id = c.id and x.teacher_id = $3))
       order by c.grade nulls last, lower(c.name)`, [u.schoolId, u.role, u.id]));
  });
  const className = z.object({ name: v.text("a class name", 60) });
  const duplicateClass = (e: unknown) => { throw isUniqueViolation(e) ? fieldError("name", "A class with this name already exists.", 409) : e; };
  r.post("/classes", admin, async (req, res) => {
    const b = parse(className, req.body);
    const [c] = await db.query("insert into schoolhub.classes (school_id, name) values ($1, $2) returning id, name", [req.user!.schoolId, b.name]).catch(duplicateClass) as { id: string }[];
    res.status(201).json(c);
  });
  r.put("/classes/:id", admin, async (req, res) => {
    const b = parse(className, req.body);
    const rows = await db.query("update schoolhub.classes set name = $3 where id = $1 and school_id = $2 and grade is null returning id",
      [idParam(req), req.user!.schoolId, b.name]).catch(duplicateClass) as unknown[];
    if (!rows.length) throw new HttpError(404, "Only custom classes can be renamed.");
    res.json({ ok: true });
  });
  r.delete("/classes/:id", admin, async (req, res) => {
    const rows = await db.query(
      `delete from schoolhub.classes c where c.id = $1 and c.school_id = $2 and c.grade is null
         and not exists (select 1 from schoolhub.students where class_id = c.id)
         and not exists (select 1 from schoolhub.assessments where class_id = c.id)
         and not exists (select 1 from schoolhub.announcement_classes where class_id = c.id) returning id`, [idParam(req), req.user!.schoolId]);
    if (!rows.length) throw new HttpError(409, "Only custom classes with no students, assessments or announcements can be removed.");
    res.json({ ok: true });
  });

  // ---- Students ------------------------------------------------------------
  r.get("/students", admin, async (req, res) => {
    res.json(await db.query(
      `select s.id, s.name, s.roll_no as "rollNo", s.parent_name as "parentName", c.id as "classId", c.name as "className"
       from schoolhub.students s join schoolhub.classes c on c.id = s.class_id
       where s.school_id = $1 order by c.grade nulls last, lower(c.name), lower(s.name)`, [req.user!.schoolId]));
  });
  const columns = (b: z.infer<typeof studentBody>) => [b.name, b.rollNo, b.dateOfBirth, b.parentName, b.parentEmail, b.parentPhone];
  r.post("/students", admin, async (req, res) => {
    const b = parse(studentBody, req.body);
    const schoolId = req.user!.schoolId;
    const id = await db.tx(async (q) => {
      const [s] = await q.query(
        `insert into schoolhub.students (school_id, class_id, name, roll_no, date_of_birth, parent_name, parent_email, parent_phone)
         values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`, [schoolId, await classFor(q, schoolId, b), ...columns(b)]);
      return s!.id;
    });
    res.status(201).json({ id });
  });
  r.get("/students/:id", admin, async (req, res) => {
    const [s] = await db.query("select id from schoolhub.students where id = $1 and school_id = $2", [idParam(req), req.user!.schoolId]);
    if (!s) throw new HttpError(404, "Student not found.");
    res.json(await studentRecord(db, s.id));
  });
  r.put("/students/:id", admin, async (req, res) => {
    const b = parse(studentBody, req.body);
    const schoolId = req.user!.schoolId, id = idParam(req);
    await db.tx(async (q) => {
      const rows = await q.query(
        `update schoolhub.students set class_id=$3, name=$4, roll_no=$5, date_of_birth=$6, parent_name=$7, parent_email=$8, parent_phone=$9
         where id=$1 and school_id=$2 returning id`, [id, schoolId, await classFor(q, schoolId, b), ...columns(b)]);
      if (!rows.length) throw new HttpError(404, "Student not found.");
    });
    res.json({ id });
  });
  r.delete("/students/:id", admin, async (req, res) => {
    const rows = await db.query("delete from schoolhub.students where id = $1 and school_id = $2 returning id", [idParam(req), req.user!.schoolId]);
    if (!rows.length) throw new HttpError(404, "Student not found.");
    res.json({ ok: true });
  });

  // ---- Teachers ------------------------------------------------------------
  r.get("/teachers", admin, async (req, res) => {
    res.json(await db.query(
      `select u.id, u.name, u.email, u.phone, u.subject, u.status = 'active' as enabled,
         u.password_hash is not null as "hasPassword", u.must_change_password as "mustChangePassword",
         (select coalesce(json_agg(json_build_object('id', c.id, 'name', c.name) order by c.grade nulls last, c.name), '[]')
          from schoolhub.teacher_classes tc join schoolhub.classes c on c.id = tc.class_id where tc.teacher_id = u.id) as classes
       from schoolhub.users u where u.school_id = $1 and u.role = 'teacher' order by lower(u.name)`, [req.user!.schoolId]));
  });
  const duplicateTeacher = (e: unknown) => { throw isUniqueViolation(e) ? fieldError("email", "A teacher with this email already exists.", 409) : e; };
  r.post("/teachers", admin, async (req, res) => {
    const b = parse(teacherBody, req.body);
    const schoolId = req.user!.schoolId;
    const id = await db.tx(async (q) => {
      const [t] = await q.query(
        `insert into schoolhub.users (school_id, role, name, email, phone, subject, status) values ($1,'teacher',$2,$3,$4,$5,'disabled') returning id`,
        [schoolId, b.name, b.email, b.phone, b.subject]);
      await setClasses(q, schoolId, t!.id, b.classIds);
      return t!.id;
    }).catch(duplicateTeacher);
    res.status(201).json({ id });
  });
  r.put("/teachers/:id", admin, async (req, res) => {
    const b = parse(teacherBody, req.body);
    const schoolId = req.user!.schoolId, id = idParam(req);
    await db.tx(async (q) => {
      const rows = await q.query(
        `update schoolhub.users set name=$3, email=$4, phone=$5, subject=$6 where id=$1 and school_id=$2 and role='teacher' returning id`,
        [id, schoolId, b.name, b.email, b.phone, b.subject]);
      if (!rows.length) throw new HttpError(404, "Teacher not found.");
      await setClasses(q, schoolId, id, b.classIds);
    }).catch(duplicateTeacher);
    res.json({ id });
  });
  r.delete("/teachers/:id", admin, async (req, res) => {
    const rows = await db.query("delete from schoolhub.users where id=$1 and school_id=$2 and role='teacher' returning id", [idParam(req), req.user!.schoolId]);
    if (!rows.length) throw new HttpError(404, "Teacher not found.");
    res.json({ ok: true });
  });

  // First enable creates a one-time temporary password. It is returned once and only its hash is stored.
  r.post("/teachers/:id/access", admin, async (req, res) => {
    const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
    const id = idParam(req), schoolId = req.user!.schoolId;
    const temporary = newTemporaryPassword(), hash = await hashPassword(temporary);
    const isFirst = await db.tx(async (q) => {
      const [t] = await q.query("select password_hash from schoolhub.users where id=$1 and school_id=$2 and role='teacher' for update", [id, schoolId]);
      if (!t) throw new HttpError(404, "Teacher not found.");
      const first = enabled && !t.password_hash;
      await q.query("update schoolhub.users set status=$2 where id=$1", [id, enabled ? "active" : "disabled"]);
      if (first) await q.query("update schoolhub.users set password_hash=$2, must_change_password=true where id=$1", [id, hash]);
      if (!enabled) await q.query("delete from schoolhub.sessions where user_id=$1", [id]);
      return first;
    });
    res.json({ enabled, temporaryPassword: isFirst ? temporary : null });
  });

  // There is no email recovery yet, so admins can issue teachers and parents a new temporary password.
  r.post("/people/:id/reset-password", admin, async (req, res) => {
    const id = idParam(req), temporary = newTemporaryPassword(), hash = await hashPassword(temporary);
    await db.tx(async (q) => {
      const rows = await q.query(
        `update schoolhub.users set password_hash=$3, must_change_password=true
         where id=$1 and school_id=$2 and role in ('teacher','parent') and status='active' returning id`, [id, req.user!.schoolId, hash]);
      if (!rows.length) throw new HttpError(404, "Only teachers and parents with active access can be given a new password.");
      await q.query("delete from schoolhub.sessions where user_id=$1", [id]);
    });
    res.json({ temporaryPassword: temporary });
  });

  // ---- Parents -------------------------------------------------------------
  r.get("/parents", admin, async (req, res) => {
    res.json(await db.query(
      `select u.id, u.name, u.email, u.status, u.created_at as "createdAt",
         (select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'className', c.name) order by s.name), '[]')
          from schoolhub.students s join schoolhub.classes c on c.id = s.class_id
          where s.school_id = u.school_id and s.parent_email = u.email) as children
       from schoolhub.users u where u.school_id = $1 and u.role = 'parent'
       order by u.status = 'pending' desc, lower(u.name)`, [req.user!.schoolId]));
  });
  r.post("/parents/:id/status", admin, async (req, res) => {
    const { status } = parse(z.object({ status: z.enum(["active", "rejected"]) }), req.body);
    const id = idParam(req);
    await db.tx(async (q) => {
      const rows = await q.query("update schoolhub.users set status=$3 where id=$1 and school_id=$2 and role='parent' returning id", [id, req.user!.schoolId, status]);
      if (!rows.length) throw new HttpError(404, "Parent account not found.");
      if (status !== "active") await q.query("delete from schoolhub.sessions where user_id=$1", [id]);
    });
    res.json({ status });
  });

  r.put("/school", admin, async (req, res) => {
    const b = parse(z.object({ name: v.text("the school name", 120) }), req.body);
    await db.query("update schoolhub.schools set name=$2 where id=$1", [req.user!.schoolId, b.name]);
    res.json({ ok: true });
  });

  return r;
}
