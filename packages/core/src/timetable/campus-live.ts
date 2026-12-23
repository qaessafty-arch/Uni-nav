import type { CampusBundle } from "../model/types";
import { openStatus } from "./hours";
import { freeRoomsAt, freeRoomScope, lecturersAvailableAt } from "./planner";

export interface BuildingLive {
  /** From published opening hours; null = no hours published, so nothing is claimed. */
  open: boolean | null;
  /** Free teaching rooms by the timetable; null when this person isn't offered free rooms here. */
  freeRooms: number | null;
  /** Lecturers whose published office hours cover now and whose office is in this building. */
  lecturers: number;
}

/**
 * What is going on in each building right now, for labels on the campus maps.
 * Free rooms follow the same scope as the Free rooms page (the student's major
 * building and the building they are in), and only when bookings are known.
 */
export function campusLive(bundle: CampusBundle, now: Date, who: { groupId?: string | null; startNodeId?: string | null } = {}): Record<string, BuildingLive> {
  const tz = bundle.university.settings.timezone;
  const scope = freeRoomScope(bundle, who.groupId, who.startNodeId).buildingIds;
  const known = !!bundle.roomOccupancy && bundle.university.settings.features?.freeRooms !== false;
  const free = known && scope.size ? freeRoomsAt(bundle, now, { buildingIds: scope }) : [];
  const roomBuilding = new Map(bundle.rooms.map((r) => [r.id, r.buildingId]));
  const inOffice = lecturersAvailableAt(bundle, now).map((l) => (l.officeRoomId ? roomBuilding.get(l.officeRoomId) : undefined));
  return Object.fromEntries(
    bundle.buildings.map((b) => [
      b.id,
      {
        open: openStatus(b.hours, now, tz)?.open ?? null,
        freeRooms: known && scope.has(b.id) ? free.filter((f) => f.room.buildingId === b.id).length : null,
        lecturers: inOffice.filter((id) => id === b.id).length,
      },
    ]),
  );
}
