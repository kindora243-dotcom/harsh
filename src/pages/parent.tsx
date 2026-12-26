import { Link, useParams } from "react-router";
import { ChevronRight } from "lucide-react";
import { useApi, type Announcement, type StudentRecord } from "../api.ts";
import { useSession } from "../App.tsx";
import { Card, Empty, Load, Page } from "../ui.tsx";
import { AnnouncementCard } from "./announcements.tsx";
import { Avatar } from "./people.tsx";
import { RecordView } from "./record.tsx";

export function ParentHome() {
  const { me } = useSession();
  const data = useApi<{ children: { id: string; name: string; className: string }[]; announcements: Announcement[] }>("/parent/children");
  return (
    <Page title={`Hello, ${me.name}`} subtitle={me.schoolName}>
      <Load from={data}>{({ children, announcements }) => <>
        <h2>{children.length > 1 ? "Your children" : "Your child"}</h2>
        {children.length ? children.map((c) => <Link key={c.id} to={`/child/${c.id}`} className="card child"><Avatar name={c.name} tone="teal" /><span className="grow"><b>{c.name}</b><small>{c.className} · View attendance and grades</small></span><ChevronRight aria-hidden /></Link>)
          : <Empty title="No child linked">Your email is no longer on a student’s record. Please contact the school.</Empty>}
        <div className="sectionhead"><h2>From the school</h2><Link to="/announcements">See all</Link></div>
        {announcements.length ? announcements.map((a) => <AnnouncementCard key={a.id} a={a} />) : <Card><p className="muted">No announcements yet.</p></Card>}
      </>}</Load>
    </Page>
  );
}

export function ChildPage() {
  const { id } = useParams();
  const record = useApi<StudentRecord>(`/parent/children/${id}`);
  return <Page title={record.data?.student.name ?? "Your child"} back="/"><Load from={record}>{(r) => <RecordView r={r} tone="rose" />}</Load></Page>;
}
