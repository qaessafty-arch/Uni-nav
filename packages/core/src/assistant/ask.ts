import type { Building, CampusBundle, Lecturer, Room, RoomGender, RoomType } from "../model/types";
import { graphForBundle, nearestRooms, withClosures, type NearbyRoom, type RouteOptions } from "../navigation";
import { openStatus } from "../timetable/hours";
import { freeRoomsAt, freeRoomScope, lecturersAvailableAt, todaySummary, type FreeRoom } from "../timetable/planner";
import { currentAndNext, occurrencesOn, type Occurrence } from "../timetable/schedule";
import { addDays, zonedNow } from "../timetable/time";
import { executeIntent, RuleBasedIntentParser, type AssistantAnswer } from "./index";

export interface AskContext {
  now: Date;
  /** Verified student or staff. Visitors are asked to verify instead of being shown an empty timetable. */
  canSeeTimetable: boolean;
  groupId?: string | null;
  startNodeId?: string | null;
  routeOptions?: RouteOptions;
  gender?: "male" | "female" | null;
}

export type AskReply =
  | { kind: "class"; when: "now" | "next"; occ: Occurrence; seconds: number | null }
  | { kind: "no_class" }
  | { kind: "day"; date: string; classes: Occurrence[] }
  | { kind: "verify" }
  | { kind: "free_rooms"; rooms: FreeRoom[]; needsLocation: boolean }
  | { kind: "nearest"; roomType: RoomType; rooms: NearbyRoom[] }
  /** No starting point yet, so distances are unknown: the places are listed without claiming which is nearest. */
  | { kind: "places"; roomType: RoomType; rooms: Room[] }
  | { kind: "open_now"; open: Building[]; unknown: number }
  | { kind: "lecturer"; lecturer: Lecturer; availableNow: boolean }
  | { kind: "prayer" }
  | { kind: "search"; answer: AssistantAnswer };

const parser = new RuleBasedIntentParser();

const suits = (room: Room, gender: AskContext["gender"]) => !gender || !room.gender || room.gender === ("all" satisfies RoomGender) || room.gender === gender;

/** Answers a question from the campus bundle only. Anything it can't look up is reported as such, never guessed. */
export function ask(question: string, bundle: CampusBundle, ctx: AskContext): AskReply {
  const intent = parser.parse(question);
  const tz = bundle.university.settings.timezone;

  switch (intent.type) {
    case "next_lecture": {
      if (!ctx.canSeeTimetable) return { kind: "verify" };
      const groupId = todaySummary(bundle, ctx.now, ctx.groupId).groupId;
      if (!groupId) return { kind: "no_class" };
      const cn = currentAndNext(ctx.now, tz, bundle.timetable, bundle.scheduleChanges, { groupId });
      // "What's next" means the next one; the current class only answers when nothing follows it.
      if (cn.next) return { kind: "class", when: "next", occ: cn.next, seconds: cn.secondsUntilNext };
      return cn.current ? { kind: "class", when: "now", occ: cn.current, seconds: cn.secondsUntilCurrentEnds } : { kind: "no_class" };
    }
    case "timetable_day": {
      if (!ctx.canSeeTimetable) return { kind: "verify" };
      const groupId = todaySummary(bundle, ctx.now, ctx.groupId).groupId;
      const date = addDays(zonedNow(ctx.now, tz).date, intent.offsetDays);
      return { kind: "day", date, classes: groupId ? occurrencesOn(date, bundle.timetable, bundle.scheduleChanges, { groupId }) : [] };
    }
    case "free_rooms": {
      if (!ctx.canSeeTimetable || !bundle.roomOccupancy) return { kind: "verify" };
      const buildingIds = freeRoomScope(bundle, todaySummary(bundle, ctx.now, ctx.groupId).groupId, ctx.startNodeId).buildingIds;
      return { kind: "free_rooms", rooms: buildingIds.size ? freeRoomsAt(bundle, ctx.now, { buildingIds }).slice(0, 6) : [], needsLocation: buildingIds.size === 0 };
    }
    case "nearest": {
      const { roomType } = intent;
      if (ctx.startNodeId) {
        const rooms = nearestRooms(bundle, graphForBundle(bundle), ctx.startNodeId, [roomType], withClosures(bundle, ctx.routeOptions ?? {}, ctx.now), 60).filter((r) => suits(r.room, ctx.gender));
        if (rooms.length) return { kind: "nearest", roomType, rooms: rooms.slice(0, 3) };
      }
      return { kind: "places", roomType, rooms: bundle.rooms.filter((r) => r.type === roomType && suits(r, ctx.gender)).slice(0, 6) };
    }
    case "open_now": {
      const statuses = bundle.buildings.map((b) => ({ b, s: openStatus(b.hours, ctx.now, tz) }));
      return { kind: "open_now", open: statuses.filter((x) => x.s?.open).map((x) => x.b), unknown: statuses.filter((x) => !x.s).length };
    }
    case "prayer":
      return { kind: "prayer" };
    default: {
      const answer = executeIntent(intent, bundle);
      const top = answer.kind === "results" ? answer.results[0] : undefined;
      if (top?.type === "lecturer") return { kind: "lecturer", lecturer: top.item, availableNow: lecturersAvailableAt(bundle, ctx.now).some((l) => l.id === top.id) };
      return { kind: "search", answer };
    }
  }
}
