"use client";
import Link from "next/link";
import { detectConflicts, lt, relevantClosures, validateMap, type Closure, type ProblemReport } from "@campusnav/core";
import { useAdminBundle } from "@/lib/bundle";
import { useAdmin, useTable } from "@/lib/admin";
import { Badge, ErrorState, PageTitle, Section, Spinner } from "@/components/ui";

/**
 * Dashboard: real counts and data-quality analytics computed from the tenant's
 * data. No usage statistics are shown because none are collected.
 */
export default function Dashboard() {
  const { data, error } = useAdminBundle();
  const { can } = useAdmin();
  const reports = useTable<ProblemReport>("problem_reports");
  const closures = useTable<Closure>("closures");
  if (error) return <ErrorState title="Could not load data" body={error} />;
  if (!data) return <Spinner label="Loading…" />;
  const b = data.bundle;
  const issues = validateMap({ ...b, checkpoints: data.checkpoints });
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const conflicts = detectConflicts(b.timetable);
  const noEntrance = b.rooms.filter((r) => !r.entranceNodeId);
  const noOffice = b.lecturers.filter((l) => !l.officeRoomId);
  const unverifiedRooms = b.rooms.filter((r) => r.dataStatus !== "verified");
  const missingCkb = b.rooms.filter((r) => !r.name.ckb).length;
  const missingAr = b.rooms.filter((r) => !r.name.ar).length;

  const share = <T,>(rows: T[], missing: (r: T) => boolean) => ({ total: rows.length, left: rows.filter(missing).length });
  const steps = [
    { title: "Place every building on the map", why: "Students can only find a building outside if it is on the map.", href: "/real-map", perm: "building.manage" as const, ...share(b.buildings, (x) => !x.geo) },
    { title: "Add rooms", why: "Room search and directions need at least one floor with rooms.", href: "/rooms", perm: "room.manage" as const, total: 1, left: b.rooms.length ? 0 : 1 },
    { title: "Give every room an entrance", why: "Students can't be guided to a room without one.", href: "/rooms?show=no-entrance", perm: "room.manage" as const, ...share(b.rooms, (x) => !x.entranceNodeId) },
    { title: "Fix timetable clashes", why: "The same room, lecturer or class is booked twice at once.", href: "/timetable", perm: "timetable.department_manage" as const, total: b.timetable.length, left: new Set(conflicts.map((c) => c.a)).size },
    { title: "Set opening hours", why: "Students see “Open · closes 16:00”. Tick many buildings and set them once.", href: "/buildings?show=no-hours", perm: "building.manage" as const, ...share(b.buildings, (x) => !x.hours || !Object.keys(x.hours).length) },
    { title: "Translate building names", why: "Students using Kurdish or Arabic still see the English name.", href: "/buildings?names=1", perm: "building.manage" as const, ...share(b.buildings, (x) => !x.name.ckb || !x.name.ar) },
    { title: "Translate room names", why: "Students using Kurdish or Arabic still see the English name.", href: "/rooms?names=1", perm: "room.manage" as const, ...share(b.rooms, (x) => !x.name.ckb || !x.name.ar) },
    { title: "Check buildings on site", why: "Until then, students see “Location not verified”.", href: "/verification", perm: "building.manage" as const, ...share(b.buildings, (x) => x.dataStatus === "unverified") },
  ].filter((s) => s.total > 0 && can(s.perm));
  const todo = steps.filter((s) => s.left);
  const issueGroups = [...issues.reduce((m, i) => m.set(i.code, { severity: i.severity, n: (m.get(i.code)?.n ?? 0) + 1 }), new Map<string, { severity: string; n: number }>())].sort((x, y) => Number(y[1].severity === "error") - Number(x[1].severity === "error") || y[1].n - x[1].n);
  const plain = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, " ");
  const clash = (c: (typeof conflicts)[number]) => {
    const [x, y] = [c.a, c.b].map((id) => b.timetable.find((e) => e.id === id));
    const course = (id?: string) => lt(b.courses.find((k) => k.id === id)?.name, "en") || "?";
    const what = c.kind === "room" ? `Room ${b.rooms.find((k) => k.id === c.resourceId)?.code ?? "?"}` : c.kind === "lecturer" ? lt(b.lecturers.find((k) => k.id === c.resourceId)?.fullName, "en") : `Class ${b.groups.find((k) => k.id === c.resourceId)?.code ?? "?"}`;
    return `${what}: ${course(x?.courseId)} (${x?.startTime}–${x?.endTime}) and ${course(y?.courseId)} (${y?.startTime}–${y?.endTime}), first on ${c.firstDate}`;
  };

  const stats: [string, number, string][] = [
    ["Buildings", b.buildings.length, "/buildings"],
    ["Floors", b.floors.length, "/floors"],
    ["Rooms", b.rooms.length, "/rooms"],
    ["Departments", b.departments.length, "/departments"],
    ["Announcements", b.announcements.length, "/announcements"],
    ["QR checkpoints", data.checkpoints.length, "/checkpoints"],
    ["Lecturers", b.lecturers.length, "/lecturers"],
    ["Courses", b.courses.length, "/courses"],
    ["Groups", b.groups.length, "/groups"],
    ["Timetable entries", b.timetable.length, "/timetable"],
  ];

  const openReports = (reports.rows ?? []).filter((r) => r.status === "open" && r.category !== "feedback_poll").length;
  const cl = relevantClosures({ closures: closures.rows ?? [] }, new Date());
  const attention: [string, number, string, boolean][] = [
    ["Open problem reports", openReports, "/reports", can("report.manage")],
    ["Closures in force", cl.active.length, "/closures", can("map.edit")],
    ["Planned closures (14 days)", cl.upcoming.length, "/closures", can("map.edit")],
    ["Map errors", errors.length, "/map-editor", can("map.edit")],
  ];

  return (
    <div>
      <PageTitle eyebrow={b.university.dataStatus === "demo" ? "Demo university" : b.university.published ? "Published" : "Not published"}>{lt(b.university.name, "en")}</PageTitle>
      <section aria-label="Needs attention" className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {attention.filter((a) => a[3]).map(([label, n, href]) => (
          <Link key={label} href={href} className={`cn-panel p-4 flex items-center justify-between gap-3 hover:!border-[var(--cn-accent)] ${n ? "!border-[var(--cn-warning)]" : ""}`}>
            <span className="text-sm">{label}</span>
            <span className={`cn-figure text-3xl ${n ? "text-warn" : "text-muted"}`}>{n}</span>
          </Link>
        ))}
      </section>
      <section className="cn-panel p-5 mb-6" aria-labelledby="next-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
          <h2 id="next-h" className="text-lg font-semibold">What to do next</h2>
          <span className="text-sm text-muted">{steps.length - todo.length} of {steps.length} done</span>
        </div>
        {todo.length === 0 ? (
          <p className="text-sm text-muted">Everything on the list is done.</p>
        ) : (
          <ol className="divide-y divide-[var(--cn-border)]">
            {todo.map((s) => (
              <li key={s.title}>
                <Link href={s.href} className="group flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <span className="min-w-0 flex-1 basis-64">
                    <span className="block font-medium group-hover:underline">{s.title}</span>
                    <span className="block text-sm text-muted">{s.why}</span>
                  </span>
                  <span className="w-full sm:w-44">
                    <span className="block text-sm text-muted sm:text-end">{s.left} of {s.total} left</span>
                    <span className="block h-1.5 mt-1 rounded-full bg-[var(--cn-border)] overflow-hidden" aria-hidden>
                      <span className="block h-full rounded-full bg-[var(--cn-accent)]" style={{ width: `${Math.round(((s.total - s.left) / s.total) * 100)}%` }} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {stats.map(([label, n, href]) => (
          <Link key={label} href={href} className="cn-tile p-4 min-h-28 flex flex-col justify-between">
            <div className="label-caps">{label}</div>
            <div className="cn-figure text-4xl mt-3">{n}</div>
          </Link>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-x-10 gap-y-2 mt-12">
        <Section title="Map & navigation integrity">
          <p className="text-sm mb-3">
            {errors.length === 0 ? <Badge tone="accent">no blocking errors</Badge> : <Badge tone="danger">{errors.length} errors</Badge>} <Badge tone={warnings.length ? "warn" : "neutral"}>{warnings.length} warnings</Badge>
          </p>
          <ul className="text-sm space-y-1 max-h-64 overflow-auto">
            {issueGroups.map(([code, g]) => (
              <li key={code} className="flex items-center justify-between gap-3">
                <span>{plain(code)}</span>
                <Badge tone={g.severity === "error" ? "danger" : "warn"}>{g.n}</Badge>
              </li>
            ))}
          </ul>
          <Link href="/health" className="text-sm underline mt-3 inline-block">See each problem and how to fix it →</Link>
        </Section>
        <Section title="Timetable">
          <p className="text-sm">
            {conflicts.length === 0 ? <Badge tone="accent">no conflicts</Badge> : <Badge tone="danger">{conflicts.length} conflicts</Badge>}
          </p>
          <ul className="text-sm mt-2 space-y-1">
            {conflicts.slice(0, 10).map((c, i) => (
              <li key={i}>{clash(c)}</li>
            ))}
          </ul>
          <Link href="/timetable" className="text-sm underline mt-3 inline-block">Manage timetable →</Link>
        </Section>
        <Section title="Data completeness">
          <ul className="text-sm space-y-2">
            <li className="flex justify-between"><span>Rooms without an entrance (not navigable)</span><span className="mono">{noEntrance.length}</span></li>
            <li className="flex justify-between"><span>Lecturers without an office location</span><span className="mono">{noOffice.length}</span></li>
            <li className="flex justify-between"><span>Rooms not yet verified by the university</span><span className="mono">{unverifiedRooms.length}</span></li>
            <li className="flex justify-between"><span>Rooms missing a Sorani name</span><span className="mono">{missingCkb}</span></li>
            <li className="flex justify-between"><span>Rooms missing an Arabic name</span><span className="mono">{missingAr}</span></li>
          </ul>
        </Section>
        <Section title="Analytics">
          <p className="text-sm text-muted">
            UNI NAV does not collect usage analytics or location history from students by default, so no traffic statistics are shown here. The figures above are computed live from your university&apos;s data.
          </p>
        </Section>
      </div>
    </div>
  );
}
