"use client";
import { useCallback, useEffect, useState } from "react";
import { lt, normalizeSearch, type EntityTable, type LocalizedText, type Permission } from "@campusnav/core";
import { getAdminSource, useAdmin } from "./admin";

const SOURCES: { table: EntityTable; path: string; perm: Permission; sub: string }[] = [
  { table: "buildings", path: "/buildings", perm: "building.manage", sub: "Building" },
  { table: "rooms", path: "/rooms", perm: "room.manage", sub: "Room" },
  { table: "lecturers", path: "/lecturers", perm: "lecturer.manage", sub: "Lecturer" },
  { table: "courses", path: "/courses", perm: "course.manage", sub: "Course" },
  { table: "departments", path: "/departments", perm: "department.manage", sub: "Department" },
];

export interface RecordHit {
  id: string;
  table: EntityTable;
  href: string;
  label: string;
  sub: string;
}

/** Searches the university's records by name (any language) or code. Loads nothing until `enabled`. */
export function useRecordSearch(enabled: boolean): (query: string) => RecordHit[] {
  const { universityId, version, can, role } = useAdmin();
  const [index, setIndex] = useState<(RecordHit & { text: string })[]>([]);
  useEffect(() => {
    if (!enabled || !universityId) return;
    let cancelled = false;
    void Promise.all(
      SOURCES.filter((s) => can(s.perm)).map(async (s) => {
        // One failing table must not take the others down with it.
        const rows = await getAdminSource().list<Record<string, unknown>>(s.table, universityId).catch(() => []);
        return rows.map((r) => {
          const name = (r.fullName ?? r.name) as LocalizedText | undefined;
          const code = (r.code as string | undefined) ?? "";
          const label = [s.table === "rooms" || s.table === "courses" ? code : "", lt(name, "en")].filter(Boolean).join(" · ");
          return { id: r.id as string, table: s.table, href: `${s.path}?edit=${r.id as string}`, label, sub: s.sub, text: normalizeSearch(`${code} ${name?.en ?? ""} ${name?.ckb ?? ""} ${name?.ar ?? ""}`) };
        });
      }),
    ).then((all) => !cancelled && setIndex(all.flat()));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `can` follows `role`
  }, [enabled, universityId, version, role]);
  return useCallback(
    (query) => {
      const q = normalizeSearch(query);
      if (q.length < 2) return [];
      return index.filter((r) => r.text.includes(q)).sort((a, b) => Number(b.text.startsWith(q)) - Number(a.text.startsWith(q))).slice(0, 8);
    },
    [index],
  );
}
