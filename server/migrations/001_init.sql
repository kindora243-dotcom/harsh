-- Everything lives in its own schema with row level security on and no policies,
-- so hosts that expose the "public" schema over a REST API (such as Supabase)
-- cannot serve these tables to a browser. Only the SchoolHub server reads them.

create table schoolhub.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  created_at timestamptz not null default now()
);

create table schoolhub.classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schoolhub.schools(id) on delete cascade,
  name text not null,
  grade int check (grade between 1 and 12), -- null = custom ("Other") class
  unique (school_id, id)
);
create unique index classes_name on schoolhub.classes (school_id, lower(name));

create table schoolhub.users (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schoolhub.schools(id) on delete cascade,
  role text not null check (role in ('admin','teacher','parent')),
  name text not null,
  email text not null check (email = lower(email)),
  phone text,
  subject text,
  password_hash text, -- null until a teacher is first given access
  must_change_password boolean not null default false,
  status text not null check (status in ('active','pending','rejected','disabled')),
  created_at timestamptz not null default now(),
  unique (school_id, id),
  unique (school_id, role, email)
);

create table schoolhub.sessions (
  token_hash text primary key,
  user_id uuid not null references schoolhub.users(id) on delete cascade,
  expires_at timestamptz not null
);
create index sessions_user on schoolhub.sessions (user_id);

create table schoolhub.teacher_classes (
  school_id uuid not null,
  teacher_id uuid not null,
  class_id uuid not null,
  primary key (teacher_id, class_id),
  foreign key (school_id, teacher_id) references schoolhub.users(school_id, id) on delete cascade,
  foreign key (school_id, class_id) references schoolhub.classes(school_id, id) on delete cascade
);

create table schoolhub.students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schoolhub.schools(id) on delete cascade,
  class_id uuid not null,
  name text not null,
  roll_no text,
  date_of_birth date,
  parent_name text,
  parent_email text check (parent_email = lower(parent_email)),
  parent_phone text,
  created_at timestamptz not null default now(),
  unique (school_id, id),
  foreign key (school_id, class_id) references schoolhub.classes(school_id, id)
);
create index students_class on schoolhub.students (class_id);
create index students_parent on schoolhub.students (school_id, parent_email);

create table schoolhub.attendance (
  school_id uuid not null,
  student_id uuid not null,
  date date not null,
  status text not null check (status in ('present','absent')),
  marked_by uuid references schoolhub.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (student_id, date),
  foreign key (school_id, student_id) references schoolhub.students(school_id, id) on delete cascade
);
create index attendance_day on schoolhub.attendance (school_id, date);

create table schoolhub.assessments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  class_id uuid not null,
  subject text not null,
  title text not null,
  term text not null,
  date date not null,
  max_score numeric(7,2) not null check (max_score > 0),
  created_by uuid references schoolhub.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, id),
  foreign key (school_id, class_id) references schoolhub.classes(school_id, id)
);
create index assessments_class on schoolhub.assessments (class_id, date);

create table schoolhub.grades (
  school_id uuid not null,
  assessment_id uuid not null,
  student_id uuid not null,
  score numeric(7,2) not null check (score >= 0),
  updated_by uuid references schoolhub.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (assessment_id, student_id),
  foreign key (school_id, assessment_id) references schoolhub.assessments(school_id, id) on delete cascade,
  foreign key (school_id, student_id) references schoolhub.students(school_id, id) on delete cascade
);
create index grades_student on schoolhub.grades (student_id);

create table schoolhub.announcements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schoolhub.schools(id) on delete cascade,
  title text not null,
  body text not null,
  audience text not null check (audience in ('everyone','parents','teachers','classes')),
  created_by uuid references schoolhub.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, id)
);
create index announcements_recent on schoolhub.announcements (school_id, created_at desc);

create table schoolhub.announcement_classes (
  school_id uuid not null,
  announcement_id uuid not null,
  class_id uuid not null,
  primary key (announcement_id, class_id),
  foreign key (school_id, announcement_id) references schoolhub.announcements(school_id, id) on delete cascade,
  foreign key (school_id, class_id) references schoolhub.classes(school_id, id) on delete cascade
);

alter table schoolhub.schools enable row level security;
alter table schoolhub.classes enable row level security;
alter table schoolhub.users enable row level security;
alter table schoolhub.sessions enable row level security;
alter table schoolhub.teacher_classes enable row level security;
alter table schoolhub.students enable row level security;
alter table schoolhub.attendance enable row level security;
alter table schoolhub.assessments enable row level security;
alter table schoolhub.grades enable row level security;
alter table schoolhub.announcements enable row level security;
alter table schoolhub.announcement_classes enable row level security;
