/**
 * Scene builders: CampusBundle data → three.js objects. Geometry is generated
 * only from stored map data (campus footprints, floor map elements, navigation
 * nodes). Heights are schematic (a fixed height per floor) — the UI says so.
 */
import * as THREE from "three";
import { buildingHeightM, lt, type Building, type CampusBundle, type Floor, type LngLat, type Locale, type MapElement, type NavNode, type Route } from "@campusnav/core";
import { buildCampusBuilding, buildGround, buildTrees, isNight, skins, wallBoxes, type Pt } from "./architecture";
import { cssColor, type LabelSpec, type SceneContent } from "./viewer";

const CAMPUS_SCALE = 0.1; // campus overview units → scene units
const CAMPUS_FLOOR_H = 3.2; // schematic storey height on the campus model

function palette() {
  return {
    ground: cssColor("--cn-map-bg", "#121518"),
    building: cssColor("--cn-surface-raised", "#16191c"),
    edge: cssColor("--cn-border-strong", "#353b42"),
    accent: cssColor("--cn-accent", "#b7ff35"),
    text: cssColor("--cn-text", "#ededE8"),
    room: cssColor("--cn-map-room", "#1e2328"),
    corridor: cssColor("--cn-map-corridor", "#171b1f"),
    stairs: cssColor("--cn-map-stairs", "#2a2f24"),
    elevator: cssColor("--cn-map-elevator", "#24292f"),
    toilet: cssColor("--cn-map-toilet", "#1f2630"),
    danger: cssColor("--cn-danger", "#ff5a5a"),
    info: cssColor("--cn-info", "#6cb4ff"),
    warn: cssColor("--cn-warning", "#ffb547"),
  };
}

function std(color: THREE.Color, o: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...o });
}

function edges(geo: THREE.BufferGeometry, color: THREE.Color, opacity = 1) {
  return new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}

// ─── Campus ───────────────────────────────────────────────────────────────
export interface CampusSceneOptions {
  campusId: string;
  selectedBuildingId: string | null;
  locale: Locale;
  /** The scene takes its colours from the page, so it is rebuilt when the theme changes. */
  theme?: string;
  /** What is going on in each building now: lights the windows of open buildings and adds a line to the label. */
  live?: Record<string, { open: boolean | null; note?: string }>;
  onAsset?: () => void;
}

/** Placed on the real map: has a usable outline. */
function placed(b: Building): boolean {
  return !!b.geo && b.geo.footprint.length >= 3;
}

interface Site {
  buildings: { b: Building; ring: Pt[]; height: number; storeys: number }[];
  /** Walkways staff traced on the real map. */
  paths: Pt[][];
  min: Pt;
  max: Pt;
  groundImageUrl?: string | null;
}

/**
 * Where everything stands, in metres (x east, z south). Once any building is
 * placed on the real map, its true outline, position and size are used;
 * before that, the staff's overview plan with a fixed height per floor.
 */
function siteOf(bundle: CampusBundle, campusId: string): Site {
  const campus = bundle.campuses.find((x) => x.id === campusId) ?? bundle.campuses[0]!;
  const here = bundle.buildings.filter((b) => b.campusId === campus.id);
  const levels = (b: Building) => bundle.floors.filter((f) => f.buildingId === b.id).map((f) => f.level);
  const onMap = here.filter(placed);
  if (onMap.length) {
    const all = onMap.flatMap((b) => b.geo!.footprint);
    const lng0 = all.reduce((s, p) => s + p[0], 0) / all.length;
    const lat0 = all.reduce((s, p) => s + p[1], 0) / all.length;
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
    const xz = (p: LngLat): Pt => [(p[0] - lng0) * kx, -(p[1] - lat0) * 110540];
    const pts = all.map(xz);
    const m = 40;
    return {
      buildings: onMap.map((b) => ({ b, ring: b.geo!.footprint.map(xz), height: buildingHeightM(b.geo, levels(b)), storeys: Math.max(1, levels(b).filter((l) => l >= 0).length) })),
      paths: bundle.navEdges.filter((e) => e.kind === "outdoor" && e.geometry && e.geometry.length >= 2).map((e) => e.geometry!.map(xz)),
      min: [Math.min(...pts.map((p) => p[0])) - m, Math.min(...pts.map((p) => p[1])) - m],
      max: [Math.max(...pts.map((p) => p[0])) + m, Math.max(...pts.map((p) => p[1])) + m],
    };
  }
  const W = (campus.overviewWidth ?? 1000) * CAMPUS_SCALE;
  const H = (campus.overviewHeight ?? 700) * CAMPUS_SCALE;
  return {
    buildings: here
      .filter((b) => b.overview)
      .map((b) => {
        const r = b.overview!;
        const [x0, z0] = [r.x * CAMPUS_SCALE - W / 2, r.y * CAMPUS_SCALE - H / 2];
        const [x1, z1] = [x0 + r.w * CAMPUS_SCALE, z0 + r.h * CAMPUS_SCALE];
        const storeys = Math.max(1, levels(b).length);
        return { b, ring: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as Pt[], height: storeys * CAMPUS_FLOOR_H, storeys };
      }),
    paths: [],
    min: [-W / 2, -H / 2],
    max: [W / 2, H / 2],
    groundImageUrl: campus.overviewImageUrl,
  };
}

export function buildCampus(bundle: CampusBundle, o: CampusSceneOptions): SceneContent & { buildingBoxes: Map<string, THREE.Box3> } {
  const c = palette();
  const night = isNight();
  const site = siteOf(bundle, o.campusId);
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const labels: LabelSpec[] = [];
  const buildingBoxes = new Map<string, THREE.Box3>();
  const skin = skins(night);

  const ground = buildGround(site.min, site.max, night);
  root.add(ground.group);
  if (site.groundImageUrl) {
    new THREE.TextureLoader().load(site.groundImageUrl, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      ground.setImage(tex);
      o.onAsset?.();
    });
  }

  // Walkways, drawn as paved strips along the exact traced lines.
  const paving = std(new THREE.Color(night ? "#4a5160" : "#e9e4d8"));
  for (const path of site.paths)
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1]!, path[i]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(len + 2, 2.4), paving);
      strip.receiveShadow = true;
      strip.rotation.set(-Math.PI / 2, 0, -Math.atan2(b[1] - a[1], b[0] - a[0]));
      strip.position.set((a[0] + b[0]) / 2, 0.04, (a[1] + b[1]) / 2);
      root.add(strip);
    }

  for (const { b, ring, height, storeys } of site.buildings) {
    const selected = b.id === o.selectedBuildingId;
    const live = o.live?.[b.id];
    const built = buildCampusBuilding({ ring, height, storeys, color: b.color ?? null, selected, accent: c.accent, skin: live?.open === false ? skin.closed : live?.open ? skin.open : skin.plain, night });
    built.group.userData.pick = { kind: "building", id: b.id };
    root.add(built.group);
    pickables.push(...built.pickables);
    const box = new THREE.Box3().setFromObject(built.group);
    buildingBoxes.set(b.id, box);
    const ctr = box.getCenter(new THREE.Vector3());
    labels.push({
      id: `b-${b.id}`,
      text: b.code,
      sub: lt(b.name, o.locale),
      note: live?.note,
      dot: live?.open == null ? undefined : live.open ? "open" : "closed",
      position: new THREE.Vector3(ctr.x, box.max.y + 1.2, ctr.z),
      priority: selected ? 100 : 10,
      tone: selected ? "accent" : "default",
    });
  }

  const trees = buildTrees({ min: site.min, max: site.max, avoid: site.buildings.map((x) => x.ring), paths: site.paths, night, onPicture: !!site.groundImageUrl });
  if (trees) root.add(trees);

  const bounds = new THREE.Box3(new THREE.Vector3(site.min[0], 0, site.min[1]), new THREE.Vector3(site.max[0], 10, site.max[1]));
  // Frame the buildings, not the empty edge of the ground.
  const view = new THREE.Box3();
  for (const x of buildingBoxes.values()) view.union(x);
  return { root, pickables, labels, bounds: view.isEmpty() ? bounds : view.expandByVector(new THREE.Vector3(6, 0, 6)), buildingBoxes, spin: !o.selectedBuildingId, dispose: skin.dispose };
}

// ─── Building ─────────────────────────────────────────────────────────────
export interface BuildingSceneOptions {
  buildingId: string;
  /** null = whole building */
  floorId: string | null;
  exploded: boolean;
  hideOtherFloors: boolean;
  selectedRoomId: string | null;
  /** Live status per room id: tints rooms free (green), busy (dim) or mine (accent). */
  roomTones?: Record<string, "free" | "busy" | "mine">;
  route: Route | null;
  startNodeId: string | null;
  destinationNodeId: string | null;
  locale: Locale;
  theme?: string;
  floorLabel: (f: Floor) => string;
}

const ROOM_H = 1.4; // cutaway wall height: rooms read as open boxes from above
const FLOOR_T = 0.1; // thickness of the coloured room floor
const TALL_H = 2.8;

function shapeOf(el: MapElement, mpu: number, ox: number, oz: number): THREE.Shape {
  const pts: [number, number][] =
    el.shape.type === "rect"
      ? [
          [el.shape.x, el.shape.y],
          [el.shape.x + el.shape.w, el.shape.y],
          [el.shape.x + el.shape.w, el.shape.y + el.shape.h],
          [el.shape.x, el.shape.y + el.shape.h],
        ]
      : el.shape.points;
  // Shape lives in XY; after rotateX(-90°) shape (x, -z) becomes world (x, ·, z).
  return new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x * mpu - ox, -(y * mpu - oz))));
}

/** A flight of steps filling the staircase's outline, rising along its longer side. */
function steps(outline: THREE.BufferGeometry, mat: THREE.Material): THREE.Group {
  outline.computeBoundingBox();
  const { min, max } = outline.boundingBox!;
  const [w, d] = [max.x - min.x, max.z - min.z];
  const n = 8;
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const h = ((i + 1) / n) * TALL_H * 0.8;
    const m = new THREE.Mesh(new THREE.BoxGeometry(w >= d ? w / n : w * 0.92, h, w >= d ? d * 0.92 : d / n), mat);
    m.position.set(w >= d ? min.x + (w / n) * (i + 0.5) : (min.x + max.x) / 2, h / 2, w >= d ? (min.z + max.z) / 2 : min.z + (d / n) * (i + 0.5));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

export function buildBuilding(bundle: CampusBundle, o: BuildingSceneOptions): SceneContent & { floorBoxes: Map<string, THREE.Box3>; floorsWithPlan: Set<string>; routePath: THREE.Vector3[] } {
  const c = palette();
  const floors = bundle.floors.filter((f) => f.buildingId === o.buildingId).sort((a, b) => a.level - b.level);
  const root = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const labels: LabelSpec[] = [];
  const floorBoxes = new Map<string, THREE.Box3>();
  /** Every in-building route point in walking order, for the fly-through. */
  const routePath: THREE.Vector3[] = [];
  const floorsWithPlan = new Set<string>();
  const gap = o.exploded ? 10 : 4.2;
  const ref = floors[0];
  const ox = ref ? (ref.width * ref.metersPerUnit) / 2 : 0;
  const oz = ref ? (ref.height * ref.metersPerUnit) / 2 : 0;
  const nodeById = new Map(bundle.navNodes.map((n) => [n.id, n]));
  const elevation = new Map(floors.map((f, i) => [f.id, i * gap]));

  const mats = {
    slab: std(c.ground.clone().offsetHSL(0, 0, 0.04)),
    room: std(c.room.clone().offsetHSL(0, 0, 0.07)),
    roomSel: std(c.accent, { emissive: c.accent, emissiveIntensity: 0.3 }),
    roomFree: std(cssColor("--cn-map-free-stroke", "#3fb872").lerp(c.room, 0.45)),
    roomBusy: std(c.room.clone().offsetHSL(0, 0, -0.02)),
    roomMine: std(cssColor("--cn-map-mine", "#6b9bf2").lerp(c.room, 0.25)),
    corridor: std(c.corridor.clone().offsetHSL(0, 0, 0.05)),
    stairs: std(c.warn.clone().lerp(c.stairs, 0.55)),
    elevator: std(c.info.clone().lerp(c.elevator, 0.5)),
    toilet: std(c.toilet),
    entrance: std(c.accent.clone().lerp(c.room, 0.6)),
    exit: std(c.danger.clone().lerp(c.room, 0.55)),
    wall: std(c.edge),
    partition: std(isNight() ? new THREE.Color("#59616f") : new THREE.Color("#fbfbfa")),
    glass: std(c.info.clone().lerp(new THREE.Color("#ffffff"), 0.4), { transparent: true, opacity: 0.45, depthWrite: false }),
  };
  const faded = new Map<THREE.Material, THREE.Material>();
  const fade = (m: THREE.Material) => {
    let f = faded.get(m);
    if (!f) {
      f = (m as THREE.MeshStandardMaterial).clone();
      f.transparent = true;
      f.opacity = 0.14;
      f.depthWrite = false;
      faded.set(m, f);
    }
    return f;
  };

  for (const f of floors) {
    const focused = !o.floorId || o.floorId === f.id;
    if (!focused && o.hideOtherFloors) continue;
    const y0 = elevation.get(f.id)!;
    const mpu = f.metersPerUnit;
    const fw = f.width * mpu;
    const fd = f.height * mpu;
    const g = new THREE.Group();
    g.position.y = y0;
    const slabGeo = new THREE.BoxGeometry(fw, 0.18, fd);
    const slab = new THREE.Mesh(slabGeo, focused ? mats.slab : fade(mats.slab));
    slab.position.set(fw / 2 - ox, -0.09, fd / 2 - oz);
    slab.receiveShadow = focused;
    slab.userData.pick = { kind: "floor", id: f.id };
    g.add(slab);
    const slabEdges = edges(slabGeo, c.edge, focused ? 1 : 0.25);
    slabEdges.position.copy(slab.position);
    g.add(slabEdges);
    pickables.push(slab);

    const els = bundle.mapElements.filter((e) => e.floorId === f.id);
    if (els.length) floorsWithPlan.add(f.id);
    const walls: THREE.Matrix4[] = [];
    for (const el of els) {
      if (el.kind === "outdoor" || el.kind === "building") continue;
      const kind = el.kind;
      const room = el.roomId ? bundle.rooms.find((r) => r.id === el.roomId) : undefined;
      const height = kind === "corridor" ? 0.05 : kind === "elevator" || kind === "wall" ? TALL_H : kind === "entrance" || kind === "emergency_exit" ? 0.3 : ROOM_H;
      /** Rooms are open boxes: a coloured floor with walls around it. */
      const open = kind === "room" || kind === "toilet";
      let mat: THREE.Material =
        kind === "corridor" ? mats.corridor : kind === "stairs" ? mats.stairs : kind === "elevator" ? mats.elevator : kind === "toilet" ? mats.toilet : kind === "entrance" ? mats.entrance : kind === "emergency_exit" ? mats.exit : kind === "wall" ? mats.wall : mats.room;
      const selected = !!room && room.id === o.selectedRoomId;
      const tone = room ? o.roomTones?.[room.id] : undefined;
      if (tone && kind === "room") mat = tone === "free" ? mats.roomFree : tone === "mine" ? mats.roomMine : mats.roomBusy;
      if (selected) mat = mats.roomSel;
      if (!focused) mat = fade(mat);
      if (kind === "elevator" && focused) mat = mats.glass;
      const geo = new THREE.ExtrudeGeometry(shapeOf(el, mpu, ox, oz), { depth: open || kind === "stairs" ? FLOOR_T : height, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = focused;
      mesh.castShadow = focused && !open && kind !== "corridor" && kind !== "elevator";
      if (room) mesh.userData.pick = { kind: "room", id: room.id };
      g.add(mesh);
      if (focused && open) {
        const ring = shapeOf(el, mpu, ox, oz).getPoints().map((p): Pt => [p.x, -p.y]);
        // The doorway goes where the router's own entrance node is, so the gap matches the directions.
        const door = room?.entranceNodeId ? nodeById.get(room.entranceNodeId) : undefined;
        walls.push(...wallBoxes(ring, ROOM_H, door && door.floorId === f.id ? [door.x * mpu - ox, door.y * mpu - oz] : null));
        if (selected) g.add(edges(new THREE.ExtrudeGeometry(shapeOf(el, mpu, ox, oz), { depth: ROOM_H + 0.05, bevelEnabled: false }).rotateX(-Math.PI / 2), c.accent));
      } else if (focused && kind === "stairs") g.add(steps(geo, mats.stairs));
      else if (focused && kind !== "corridor") g.add(edges(geo, selected ? c.accent : c.edge, 0.9));
      if (room) pickables.push(mesh);
      if (room && focused && (o.floorId || selected)) {
        const bb = new THREE.Box3().setFromBufferAttribute(geo.getAttribute("position") as THREE.BufferAttribute);
        const ctr = bb.getCenter(new THREE.Vector3());
        labels.push({ id: `r-${room.id}`, text: room.code, sub: selected ? lt(room.name, o.locale) : undefined, position: new THREE.Vector3(ctr.x, y0 + height + 0.4, ctr.z), priority: selected ? 100 : 5, tone: selected ? "accent" : "default" });
      }
    }
    if (walls.length) {
      const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.partition, walls.length);
      walls.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.castShadow = inst.receiveShadow = true;
      g.add(inst);
    }
    root.add(g);
    const fb = new THREE.Box3(new THREE.Vector3(-ox, y0, -oz), new THREE.Vector3(fw - ox, y0 + TALL_H, fd - oz));
    floorBoxes.set(f.id, fb);
    labels.push({ id: `f-${f.id}`, text: o.floorLabel(f), position: new THREE.Vector3(-ox - 1.5, y0 + 0.4, -oz), priority: focused ? 60 : 20, tone: focused ? (o.floorId === f.id ? "accent" : "default") : "muted" });
  }

  // Route from the navigation engine — the polyline goes through the exact graph nodes.
  if (o.route) {
    const nodeY = (n: NavNode) => (elevation.get(n.floorId) ?? 0) + 0.5;
    const toV = (n: NavNode) => {
      const f = floors.find((x) => x.id === n.floorId)!;
      return new THREE.Vector3(n.x * f.metersPerUnit - ox, nodeY(n), n.y * f.metersPerUnit - oz);
    };
    const inBuilding = (n: NavNode) => elevation.has(n.floorId) && (!o.hideOtherFloors || !o.floorId || n.floorId === o.floorId);
    const routeMat = new THREE.MeshBasicMaterial({ color: cssColor("--cn-map-route", "#6b9bf2") });
    let run: THREE.Vector3[] = [];
    const flush = () => {
      if (run.length >= 2) {
        const path = new THREE.CurvePath<THREE.Vector3>();
        for (let i = 1; i < run.length; i++) path.add(new THREE.LineCurve3(run[i - 1]!, run[i]!));
        root.add(new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(8, run.length * 6), 0.28, 6, false), routeMat));
      }
      run = [];
    };
    for (const n of o.route.nodes) {
      if (inBuilding(n)) {
        run.push(toV(n));
        routePath.push(toV(n));
      } else flush();
    }
    flush();
    const marker = (n: NavNode | undefined, color: THREE.Color, cone: boolean) => {
      if (!n || !inBuilding(n)) return;
      const m = new THREE.Mesh(cone ? new THREE.ConeGeometry(0.7, 1.8, 16) : new THREE.SphereGeometry(0.65, 16, 12), new THREE.MeshBasicMaterial({ color }));
      const p = toV(n);
      m.position.set(p.x, p.y + (cone ? 1.4 : 0.4), p.z);
      if (cone) m.rotation.x = Math.PI;
      root.add(m);
    };
    marker(o.route.nodes[0], c.info, false);
    marker(o.route.nodes.at(-1), c.accent, true);
  } else {
    const nodes = new Map(bundle.navNodes.map((n) => [n.id, n]));
    for (const [id, color, cone] of [
      [o.startNodeId, c.info, false],
      [o.destinationNodeId, c.accent, true],
    ] as const) {
      const n = id ? nodes.get(id) : undefined;
      const f = n ? floors.find((x) => x.id === n.floorId) : undefined;
      if (!n || !f || (o.hideOtherFloors && o.floorId && n.floorId !== o.floorId)) continue;
      const m = new THREE.Mesh(cone ? new THREE.ConeGeometry(0.7, 1.8, 16) : new THREE.SphereGeometry(0.65, 16, 12), new THREE.MeshBasicMaterial({ color }));
      m.position.set(n.x * f.metersPerUnit - ox, elevation.get(f.id)! + (cone ? 1.9 : 0.9), n.y * f.metersPerUnit - oz);
      if (cone) m.rotation.x = Math.PI;
      root.add(m);
    }
  }

  // QR checkpoints on visible floors
  const cpMat = new THREE.MeshBasicMaterial({ color: c.info });
  for (const cp of bundle.checkpoints) {
    const n = bundle.navNodes.find((x) => x.id === cp.nodeId);
    const f = n ? floors.find((x) => x.id === n.floorId) : undefined;
    if (!n || !f || (o.floorId && f.id !== o.floorId)) continue;
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), cpMat);
    m.position.set(n.x * f.metersPerUnit - ox, elevation.get(f.id)! + 0.6, n.y * f.metersPerUnit - oz);
    root.add(m);
  }

  const bounds = new THREE.Box3();
  for (const b of floorBoxes.values()) bounds.union(b);
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 3, 5));
  return { root, pickables, labels, bounds, floorBoxes, floorsWithPlan, routePath, dispose: () => faded.forEach((m) => m.dispose()) };
}
