import { describe, expect, it } from "vitest";
import { ask, bundleForAccess, campusLive, nearestBuilding, RuleBasedIntentParser, type AskContext, type LngLat } from "@campusnav/core";
import { demoBundle } from "../src";
import { did } from "../src/demo/dataset";

// Sunday 1 Nov 2026, 09:00 in Erbil: CS101 (08:30–10:00) is on, Physics I follows at 10:30.
const now = new Date("2026-11-01T06:00:00Z");
const full = demoBundle(new Date("2026-10-30T00:00:00Z"));
// What each person's phone actually holds after the access filter.
const bundle = bundleForAccess(full, { kind: "student", departmentId: did("demo-dept-cs"), year: 1 });
const publicBundle = bundleForAccess(full, { kind: "visitor" });
const student: AskContext = { now, canSeeTimetable: true, groupId: did("group-DEMO-CS-Y1-A") };
const visitor: AskContext = { now, canSeeTimetable: false };
const start = bundle.navNodes.find((n) => n.kind === "building_entrance")!.id;

describe("ask", () => {
  it("answers what's next with the next class, not the one that is on", () => {
    for (const q of ["What's next?", "where do I go", "وانەی داهاتوو چییە؟", "ما هي المحاضرة القادمة؟"]) {
      const r = ask(q, bundle, student);
      expect(r, q).toMatchObject({ kind: "class", when: "next", occ: { startTime: "10:30" }, seconds: 90 * 60 });
    }
  });
  it("lists free rooms only in the student's own building", () => {
    for (const q of ["Any free rooms?", "is there an empty classroom", "ژووری بەتاڵ هەیە؟", "هل توجد قاعة فارغة؟"]) {
      const r = ask(q, bundle, student);
      if (r.kind !== "free_rooms") throw new Error(`${q} → ${r.kind}`);
      expect(r.rooms.length).toBeGreaterThan(0);
      expect(r.rooms.every((f) => f.room.buildingId === did("demo-building-eng"))).toBe(true);
      expect(r.rooms.some((f) => f.room.code === "204")).toBe(false);
    }
  });
  it("never shows a visitor timetable data", () => {
    for (const q of ["what's next", "any free rooms", "what's on tomorrow"]) expect(ask(q, publicBundle, visitor).kind, q).toBe("verify");
  });
  it("orders places by walking distance once a start is known, and otherwise doesn't claim one is nearest", () => {
    const far = ask("nearest toilet", bundle, visitor);
    expect(far.kind).toBe("places");
    const near = ask("where is the bathroom?", bundle, { ...visitor, startNodeId: start });
    if (near.kind !== "nearest") throw new Error(near.kind);
    expect(near.rooms.map((r) => r.distanceM)).toEqual([...near.rooms.map((r) => r.distanceM)].sort((a, b) => a - b));
    expect(near.rooms.every((r) => r.room.type === "toilet")).toBe(true);
  });
  it("respects the men's/women's preference", () => {
    const r = ask("nearest toilet", bundle, { ...visitor, startNodeId: start, gender: "female" });
    if (r.kind !== "nearest") throw new Error(r.kind);
    expect(r.rooms.every((x) => x.room.gender !== "male")).toBe(true);
  });
  it("reports open buildings by their hours and counts those without any", () => {
    const b = structuredClone(bundle);
    b.buildings[0]!.hours = null;
    const r = ask("what's open now?", b, visitor);
    if (r.kind !== "open_now") throw new Error(r.kind);
    expect(r.unknown).toBeGreaterThanOrEqual(1);
    expect(r.open.some((x) => x.id === b.buildings[0]!.id)).toBe(false);
  });
  it("finds a lecturer, and says so when nothing matches", () => {
    expect(ask("Where is Demo Lecturer A?", bundle, student)).toMatchObject({ kind: "lecturer" });
    expect(ask("where is zzzzqqq", bundle, student)).toMatchObject({ kind: "search", answer: { kind: "not_found" } });
  });
  it("still routes library and room questions to search", () => {
    const p = new RuleBasedIntentParser();
    expect(p.parse("Where is the library?").type).toBe("find_place");
    expect(p.parse("How do I get to room 204").type).toBe("navigate");
    expect(p.parse("where is room 107").type).toBe("find_place");
  });
});

describe("live campus labels", () => {
  it("gives free-room counts only for the student's own building and nothing to visitors", () => {
    const eng = did("demo-building-eng");
    const mine = campusLive(bundle, now, { groupId: student.groupId });
    expect(mine[eng]).toMatchObject({ open: true });
    expect(mine[eng]!.freeRooms).toBeGreaterThan(0);
    expect(mine[did("demo-building-sci")]!.freeRooms).toBeNull();
    expect(Object.values(campusLive(publicBundle, now)).every((b) => b.freeRooms === null)).toBe(true);
  });
  it("claims neither open nor closed without published hours", () => {
    const b = structuredClone(bundle);
    b.buildings[0]!.hours = null;
    expect(campusLive(b, now)[b.buildings[0]!.id]!.open).toBeNull();
  });
});

describe("nearest building to a phone position", () => {
  const sq = (lng: number, lat: number): LngLat[] => [[lng, lat], [lng + 0.001, lat], [lng + 0.001, lat + 0.001], [lng, lat + 0.001]];
  const list = [{ id: "a", geo: { footprint: sq(44, 36) } }, { id: "b", geo: { footprint: sq(44.01, 36) } }, { id: "c", geo: null }];
  it("is 0 m inside, measured to the outline outside, null when nothing is placed", () => {
    expect(nearestBuilding(list, [44.0005, 36.0005])).toMatchObject({ building: { id: "a" }, distanceM: 0 });
    const out = nearestBuilding(list, [44.0095, 36.0005])!;
    expect(out.building.id).toBe("b");
    expect(out.distanceM).toBeGreaterThan(40);
    expect(out.distanceM).toBeLessThan(50);
    expect(nearestBuilding([list[2]!], [44, 36])).toBeNull();
  });
});
