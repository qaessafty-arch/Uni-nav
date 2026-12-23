/**
 * How campus buildings, ground and interior walls look in 3D. Shapes come from
 * the caller (stored outlines); window rows and trees are decoration, and the
 * map's note says so. Everything is generated here: no model or image files.
 */
import * as THREE from "three";

/** A point on the ground: x east, z south, in metres. */
export type Pt = [number, number];

/** The dark theme shows the campus at night. */
export function isNight(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark";
}

/** Small seeded generator so the same campus always looks the same. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── Façades ──────────────────────────────────────────────────────────────
const CELLS = 4; // windows per texture side
const BAY_M = 3.2; // width of one window bay

interface Skin {
  map: THREE.CanvasTexture;
  glow: THREE.CanvasTexture | null;
}

/** One tileable wall: a plaster grid with windows. `lit` = share of windows with the light on. */
function facade(night: boolean, lit: number): Skin {
  const cell = 64;
  const size = CELLS * cell;
  const make = () => {
    const el = document.createElement("canvas");
    el.width = el.height = size;
    return [el, el.getContext("2d")!] as const;
  };
  const [wall, w] = make();
  const [glow, g] = make();
  w.fillStyle = "#ffffff";
  w.fillRect(0, 0, size, size);
  g.fillStyle = "#000000";
  g.fillRect(0, 0, size, size);
  const rnd = seeded(7);
  for (let y = 0; y < CELLS; y++) {
    // slab line between storeys
    w.fillStyle = "rgba(20,24,34,0.16)";
    w.fillRect(0, y * cell, size, 3);
    for (let x = 0; x < CELLS; x++) {
      const [px, py, pw, ph] = [x * cell + 12, y * cell + 14, cell - 24, cell - 26];
      const on = rnd() < lit;
      const glass = w.createLinearGradient(0, py, 0, py + ph);
      if (night) {
        glass.addColorStop(0, on ? "#ffdf9e" : "#1b2230");
        glass.addColorStop(1, on ? "#ffc76b" : "#10151f");
      } else {
        // Open buildings have bright sky-blue glass; closed ones have blinds down.
        glass.addColorStop(0, on ? "#8fc3e8" : "#8b95a3");
        glass.addColorStop(1, on ? "#3f7199" : "#767f8c");
      }
      w.fillStyle = glass;
      w.fillRect(px, py, pw, ph);
      w.fillStyle = night ? "rgba(0,0,0,0.4)" : "rgba(255,255,255,0.75)";
      w.fillRect(px + pw / 2 - 1, py, 2, ph); // mullion
      w.fillStyle = "rgba(20,24,34,0.22)";
      w.fillRect(px - 2, py + ph, pw + 4, 3); // sill
      if (on) {
        g.fillStyle = "#ffc873";
        g.fillRect(px, py, pw, ph);
      }
    }
  }
  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  return { map: tex(wall), glow: night ? tex(glow) : null };
}

export function skins(night: boolean) {
  const open = facade(night, night ? 0.75 : 1);
  const closed = facade(night, night ? 0.04 : 0);
  // Hours not published: neither lit up nor shut, so the picture claims nothing.
  const plain = facade(night, night ? 0.3 : 1);
  return {
    open,
    closed,
    plain,
    dispose: () => [open, closed, plain].forEach((s) => (s.map.dispose(), s.glow?.dispose())),
  };
}

const area = (r: readonly Pt[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length]![1] - r[(i + 1) % r.length]![0] * p[1], 0) / 2;

function isConvex(r: readonly Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < r.length; i++) {
    const [a, b, c] = [r[i]!, r[(i + 1) % r.length]!, r[(i + 2) % r.length]!];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) continue;
    if (sign && Math.sign(z) !== sign) return false;
    sign = Math.sign(z);
  }
  return true;
}

function extrude(ring: readonly Pt[], depth: number, y: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))), { depth, bevelEnabled: false });
  return g.rotateX(-Math.PI / 2).translate(0, y, 0);
}

/** Vertical walls around an outline with window rows matched to the storeys. */
function walls(ring: readonly Pt[], height: number, storeys: number): THREE.BufferGeometry {
  const r = area(ring) > 0 ? [...ring].reverse() : [...ring];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const v = storeys / CELLS;
  for (let i = 0; i < r.length; i++) {
    const [a, b] = [r[i]!, r[(i + 1) % r.length]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-3) continue;
    const u = Math.max(1, Math.round(len / BAY_M)) / CELLS;
    const n = [-(b[1] - a[1]) / len, 0, (b[0] - a[0]) / len];
    for (const [p, y, uu, vv] of [[a, 0, 0, 0], [b, 0, u, 0], [b, height, u, v], [a, 0, 0, 0], [b, height, u, v], [a, height, 0, v]] as const) {
      pos.push(p[0], y, p[1]);
      nor.push(...n);
      uv.push(uu, vv);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

export interface CampusBuildingOptions {
  ring: Pt[];
  height: number;
  storeys: number;
  color: string | null;
  selected: boolean;
  accent: THREE.Color;
  skin: Skin;
  night: boolean;
}

export function buildCampusBuilding(o: CampusBuildingOptions): { group: THREE.Group; pickables: THREE.Mesh[] } {
  const g = new THREE.Group();
  const plaster = new THREE.Color(o.night ? "#7d8596" : "#ffffff");
  const tint = o.color ? new THREE.Color(o.color) : o.selected ? o.accent : null;
  const wallColor = tint ? plaster.clone().lerp(tint, o.selected ? 0.55 : o.night ? 0.3 : 0.24) : plaster;
  const wall = new THREE.Mesh(
    walls(o.ring, o.height, o.storeys),
    new THREE.MeshStandardMaterial({ color: wallColor, map: o.skin.map, roughness: 0.8, side: THREE.DoubleSide, ...(o.skin.glow ? { emissive: 0xffffff, emissiveMap: o.skin.glow, emissiveIntensity: 0.85 } : {}) }),
  );
  // The roof carries the building's own colour, so it reads from above like on the plan.
  const roofColor = tint ? plaster.clone().lerp(tint, o.night ? 0.6 : 0.72) : plaster.clone().multiplyScalar(0.9);
  const rimMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.9 });
  const roof = new THREE.Mesh(extrude(o.ring, 0.55, o.height), rimMat);
  const parts = [wall, roof];
  if (isConvex(o.ring)) {
    // Sunken roof deck inside a parapet, with two plant boxes for scale.
    const cx = o.ring.reduce((s, p) => s + p[0], 0) / o.ring.length;
    const cz = o.ring.reduce((s, p) => s + p[1], 0) / o.ring.length;
    const inset = o.ring.map((p): Pt => {
      const d = Math.hypot(p[0] - cx, p[1] - cz) || 1;
      const k = Math.max(0.5, 1 - 1.1 / d);
      return [cx + (p[0] - cx) * k, cz + (p[1] - cz) * k];
    });
    const deckMat = new THREE.MeshStandardMaterial({ color: roofColor.clone().lerp(new THREE.Color(o.night ? "#20242e" : "#eef0f2"), 0.5), roughness: 1 });
    parts.push(new THREE.Mesh(extrude(inset, 0.03, o.height + 0.55), deckMat));
    const span = Math.min(...[0, 1].map((k) => Math.max(...o.ring.map((p) => p[k]!)) - Math.min(...o.ring.map((p) => p[k]!))));
    if (span > 9)
      for (const [dx, dz, s] of [[-0.16, -0.12, 0.17], [0.18, 0.1, 0.11]] as const) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(span * s * 1.4, 1.1, span * s), rimMat);
        m.position.set(cx + span * dx, o.height + 1.1, cz + span * dz);
        parts.push(m);
      }
  }
  for (const m of parts) {
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  if (o.selected) {
    // Accent kerb on the ground around the chosen building.
    const k = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(o.ring.map((p) => new THREE.Vector3(p[0], o.height + 0.6, p[1]))),
      new THREE.LineBasicMaterial({ color: o.accent }),
    );
    g.add(k);
    rimMat.emissive = o.accent;
    rimMat.emissiveIntensity = 0.35;
  }
  return { group: g, pickables: [wall, roof] };
}

// ─── Ground and trees ─────────────────────────────────────────────────────
export function buildGround(min: Pt, max: Pt, night: boolean) {
  const [w, d] = [max[0] - min[0], max[1] - min[1]];
  const r = Math.min(w, d) * 0.08;
  const s = new THREE.Shape();
  s.moveTo(r, 0).lineTo(w - r, 0).quadraticCurveTo(w, 0, w, r).lineTo(w, d - r).quadraticCurveTo(w, d, w - r, d).lineTo(r, d).quadraticCurveTo(0, d, 0, d - r).lineTo(0, r).quadraticCurveTo(0, 0, r, 0);
  const depth = Math.min(w, d) * 0.025;
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2).translate(min[0], -depth, max[1]);
  const top = new THREE.MeshStandardMaterial({ color: night ? "#26352f" : "#bcd3a4", roughness: 1 });
  const side = new THREE.MeshStandardMaterial({ color: night ? "#1a2028" : "#a99c86", roughness: 1 });
  const base = new THREE.Mesh(geo, [top, side]);
  base.receiveShadow = true;
  const group = new THREE.Group();
  group.add(base);
  return {
    group,
    /** Lays the campus picture staff uploaded over the ground. */
    setImage(tex: THREE.Texture) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
      m.rotation.x = -Math.PI / 2;
      m.position.set((min[0] + max[0]) / 2, 0.02, (min[1] + max[1]) / 2);
      m.receiveShadow = true;
      group.add(m);
    },
  };
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}

function inside(p: Pt, r: readonly Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = [r[i]!, r[j]!];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Decorative trees on open ground, clear of buildings and walkways. None over an uploaded campus picture. */
export function buildTrees(o: { min: Pt; max: Pt; avoid: Pt[][]; paths: Pt[][]; night: boolean; onPicture: boolean }): THREE.Group | null {
  if (o.onPicture) return null;
  const rnd = seeded(41);
  const [w, d] = [o.max[0] - o.min[0], o.max[1] - o.min[1]];
  const want = Math.round(THREE.MathUtils.clamp((w * d) / 130, 24, 180));
  const spots: { p: Pt; s: number }[] = [];
  for (let i = 0; i < want * 5 && spots.length < want; i++) {
    const p: Pt = [o.min[0] + 3 + rnd() * (w - 6), o.min[1] + 3 + rnd() * (d - 6)];
    const clear = (rings: Pt[][], gap: number, closed: boolean) => rings.every((r) => r.every((a, k) => (k === r.length - 1 && !closed) || distToSegment(p, a, r[(k + 1) % r.length]!) > gap));
    if (o.avoid.some((r) => inside(p, r)) || !clear(o.avoid, 3, true) || !clear(o.paths, 3, false)) continue;
    if (spots.some((q) => Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) < 3.4)) continue;
    spots.push({ p, s: 0.75 + rnd() * 0.6 });
  }
  if (!spots.length) return null;
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.35, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), spots.length);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.24, 1.5, 6), new THREE.MeshStandardMaterial({ color: o.night ? "#3b3330" : "#8a6d52", roughness: 1 }), spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const base = new THREE.Color(o.night ? "#2f5a45" : "#6d9f58");
  spots.forEach(({ p, s }, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 1.7);
    leaves.setMatrixAt(i, m.compose(new THREE.Vector3(p[0], 2.3 * s, p[1]), q, new THREE.Vector3(s, s * 1.15, s)));
    leaves.setColorAt(i, base.clone().offsetHSL((rnd() - 0.5) * 0.05, 0, (rnd() - 0.5) * 0.08));
    trunks.setMatrixAt(i, m.compose(new THREE.Vector3(p[0], 0.75 * s, p[1]), q, new THREE.Vector3(s, s, s)));
  });
  const g = new THREE.Group();
  for (const x of [leaves, trunks]) {
    x.castShadow = x.receiveShadow = true;
    g.add(x);
  }
  return g;
}

// ─── Interior walls ───────────────────────────────────────────────────────
const WALL_T = 0.16;
const DOOR_W = 1.3;

/** Unit-box transforms for the walls around a room, leaving a doorway in the wall nearest to `door`. */
export function wallBoxes(ring: readonly Pt[], height: number, door: Pt | null): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  const pts = ring.filter((p, i) => Math.hypot(p[0] - ring[(i + 1) % ring.length]![0], p[1] - ring[(i + 1) % ring.length]![1]) > 1e-3);
  let doorEdge = -1;
  if (door) {
    let best = 2.5; // an entrance further than this from every wall is not this room's door
    pts.forEach((a, i) => {
      const dist = distToSegment(door, a, pts[(i + 1) % pts.length]!);
      if (dist < best) [best, doorEdge] = [dist, i];
    });
  }
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const wall = (from: number, to: number) => {
      if (to - from < 0.05) return;
      const mid = (from + to) / 2;
      out.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(a[0] + ux * mid, height / 2, a[1] + uz * mid),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(uz, ux)),
          new THREE.Vector3(to - from + WALL_T, height, WALL_T),
        ),
      );
    };
    if (i !== doorEdge || len < DOOR_W + 0.4) return wall(0, len);
    const at = THREE.MathUtils.clamp((door![0] - a[0]) * ux + (door![1] - a[1]) * uz, DOOR_W / 2 + 0.2, len - DOOR_W / 2 - 0.2);
    wall(0, at - DOOR_W / 2);
    wall(at + DOOR_W / 2, len);
  });
  return out;
}
