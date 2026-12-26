import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Navigate, NavLink, Route, Routes, useLocation } from "react-router";
import { BookOpenCheck, CalendarCheck, CircleUserRound, House, LayoutGrid, Megaphone, UsersRound, type LucideIcon } from "lucide-react";
import { api, messageOf, setAuthHandlers, type Me } from "./api.ts";
import { Loading, Notice } from "./ui.tsx";
import { ChangePassword, ForgotPassword, RegisterParent, RegisterSchool, SignIn, Welcome } from "./pages/auth.tsx";
import { AdminHome, Help, More, Profile, StaffHome, Subscription } from "./pages/home.tsx";
import { Classes, ParentAccess, StudentForm, StudentPage, Students, TeacherAccess, TeacherForm, Teachers } from "./pages/people.tsx";
import { Attendance } from "./pages/attendance.tsx";
import { AssessmentForm, AssessmentPage, Gradebook } from "./pages/gradebook.tsx";
import { Reports } from "./pages/reports.tsx";
import { Announcements } from "./pages/announcements.tsx";
import { ChildPage, ParentHome } from "./pages/parent.tsx";

interface Session { me: Me; setMe: (me: Me | null, notice?: string) => void }
const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext)!;

const NAV: Record<Me["role"], [string, string, LucideIcon][]> = {
  admin: [["/", "Home", House], ["/students", "Students", UsersRound], ["/attendance", "Attendance", CalendarCheck], ["/gradebook", "Gradebook", BookOpenCheck], ["/more", "More", LayoutGrid]],
  teacher: [["/", "Home", House], ["/attendance", "Attendance", CalendarCheck], ["/gradebook", "Gradebook", BookOpenCheck], ["/announcements", "News", Megaphone], ["/profile", "Profile", CircleUserRound]],
  parent: [["/", "Home", House], ["/announcements", "News", Megaphone], ["/profile", "Profile", CircleUserRound]],
};

export function App() {
  const [me, setMeState] = useState<Me | null | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const { pathname } = useLocation();

  const load = () => { setError(""); api<Me | null>("GET", "/auth/me").then(setMeState, (e) => setError(messageOf(e))); };
  useEffect(() => {
    setAuthHandlers(
      () => { setNotice("You have been signed out. Please sign in again, or ask your school admin about your access."); setMeState(null); },
      () => setMeState((m) => m && { ...m, mustChangePassword: true }),
    );
    load();
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  const setMe = (next: Me | null, message = "") => { setNotice(message); setMeState(next); };
  const session = useMemo(() => (me ? { me, setMe } : null), [me]);

  if (error) return <div className="shell"><main className="stack"><Notice>{error} <button className="link" onClick={load}>Try again</button></Notice></main></div>;
  if (me === undefined) return <div className="shell"><Loading /></div>;
  if (!me || !session)
    return (
      <div className="shell">
        {notice && <div className="pad"><Notice tone="amber">{notice}</Notice></div>}
        <Routes>
          <Route path="/signin/:role" element={<SignIn onSignedIn={setMe} />} />
          <Route path="/register-school" element={<RegisterSchool onSignedIn={setMe} />} />
          <Route path="/register-parent" element={<RegisterParent />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="*" element={<Welcome />} />
        </Routes>
      </div>
    );
  if (me.mustChangePassword)
    return <SessionContext.Provider value={session}><div className="shell"><ChangePassword first /></div></SessionContext.Provider>;

  const signedOutPages = ["signin/:role", "register-school", "register-parent", "forgot-password"].map((p) => <Route key={p} path={p} element={<Navigate to="/" replace />} />);
  return (
    <SessionContext.Provider value={session}>
      <div className="shell with-nav">
        <Routes>
          {me.role === "admin" && <>
            <Route path="/" element={<AdminHome />} />
            <Route path="/students" element={<Students />} />
            <Route path="/students/new" element={<StudentForm />} />
            <Route path="/students/:id" element={<StudentPage />} />
            <Route path="/students/:id/edit" element={<StudentForm />} />
            <Route path="/teachers" element={<Teachers />} />
            <Route path="/teachers/new" element={<TeacherForm />} />
            <Route path="/teachers/:id/edit" element={<TeacherForm />} />
            <Route path="/teacher-access" element={<TeacherAccess />} />
            <Route path="/parent-access" element={<ParentAccess />} />
            <Route path="/classes" element={<Classes />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/more" element={<More />} />
            <Route path="/help" element={<Help />} />
            <Route path="/subscription" element={<Subscription />} />
          </>}
          {me.role === "teacher" && <Route path="/" element={<StaffHome />} />}
          {me.role !== "parent" && <>
            <Route path="/attendance" element={<Attendance />} />
            <Route path="/gradebook" element={<Gradebook />} />
            <Route path="/gradebook/new" element={<AssessmentForm />} />
            <Route path="/gradebook/:id" element={<AssessmentPage />} />
            <Route path="/gradebook/:id/edit" element={<AssessmentForm />} />
          </>}
          {me.role === "parent" && <>
            <Route path="/" element={<ParentHome />} />
            <Route path="/child/:id" element={<ChildPage />} />
          </>}
          <Route path="/announcements" element={<Announcements />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/change-password" element={<ChangePassword />} />
          {signedOutPages}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <nav className="bottomnav" aria-label="Main">
          {NAV[me.role].map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === "/"}><Icon aria-hidden /><span>{label}</span></NavLink>)}
        </nav>
      </div>
    </SessionContext.Provider>
  );
}
