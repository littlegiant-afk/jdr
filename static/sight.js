// Géométrie des murs : ce qu'un perso voit depuis sa position, et jusqu'où un token peut
// avancer sans traverser un mur. Même calcul que les classes Walls de server.py.
//
// Quatre sortes de murs (champ `kind`) :
//   wall       mur plein : bloque la vue et le passage
//   door       porte (un seul segment) : comme un mur quand elle est fermée, ouverture quand elle est ouverte
//   window     fenêtre : ouverture pour la vue, mais bloque les tokens
//   threshold  seuil : trait posé en travers d'une ouverture sans porte, ne bloque rien
//
// Au-delà d'une ouverture (porte ouverte, fenêtre, seuil), la distance de vue qui reste au perso
// est divisée par OPENING_FACTOR (3), à chaque ouverture traversée. Rien ne change pour une vision illimitée.

export const blocksSight = w => (w.kind ?? 'wall') === 'wall' || (w.kind === 'door' && !w.open);
export const blocksMove = w => blocksSight(w) || w.kind === 'window';
export const isOpening = w => (w.kind === 'door' && w.open) || w.kind === 'window' || w.kind === 'threshold';

const EPS = 1e-9;
export const OPENING_FACTOR = 3; // même valeur que OPENING_FACTOR dans server.py
const FADE = 0.2; // la vue s'estompe sur le dernier cinquième de sa portée
const RAY_STEP = Math.PI / 180; // avec un rayon de vision, un rayon de plus par degré pour tracer le bord

// Point de [a, a + d] (paramètre t) où il croise le segment s, ou null.
// Les extrémités du mur comptent : deux murs qui se touchent ne laissent pas de trou.
function cross(ax, ay, dx, dy, s) {
  const ex = s[2] - s[0], ey = s[3] - s[1];
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-12) return null; // parallèles
  const px = s[0] - ax, py = s[1] - ay;
  const u = (px * dy - py * dx) / den;
  if (u < -EPS || u > 1 + EPS) return null;
  return (px * ey - py * ex) / den;
}

// Distance au carré entre le point (px, py) et le segment s.
export function segmentDist2(px, py, s) {
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.min(1, Math.max(0, ((px - s[0]) * dx + (py - s[1]) * dy) / len2)) : 0;
  const x = s[0] + t * dx - px, y = s[1] + t * dy - py;
  return x * x + y * y;
}

// Partie du segment [a, b] comprise dans la boîte, ou null (algorithme de Liang-Barsky).
function clip(ax, ay, bx, by, [x0, y0, x1, y1]) {
  const dx = bx - ax, dy = by - ay;
  let t0 = 0, t1 = 1;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return null;
    }
  }
  return [ax + t0 * dx, ay + t0 * dy, ax + t1 * dx, ay + t1 * dy];
}

// Portée de la vue le long d'un rayon, sachant qu'il traverse des ouvertures aux distances
// `openings` (triées). Renvoie { reach, clear } : la vue va jusqu'à `reach`, et elle est nette
// jusqu'à `clear` (entre les deux, elle s'estompe). Même règle que reach() dans server.py.
export function reachThrough(radius, openings) {
  let reach = radius, fade = radius * FADE, last = 0;
  for (const p of openings) {
    if (p >= reach) break;
    reach = p + (reach - p) / OPENING_FACTOR;
    fade /= OPENING_FACTOR;
    last = p;
  }
  return { reach, clear: Math.max(last, reach - fade) };
}

export class Walls {
  // walls : [{ id, kind, points: [[x, y], ...] }], chaque mur étant une ligne brisée.
  // keep : ne garde que les murs qui comptent (blocksSight, blocksMove ou isOpening).
  constructor(walls = [], keep = () => true) {
    this.segs = [];
    for (const w of walls) {
      if (!keep(w)) continue;
      const { points } = w;
      for (let i = 1; i < points.length; i++) this.segs.push([...points[i - 1], ...points[i]]);
    }
  }

  get empty() {
    return !this.segs.length;
  }

  // Plus petit t de ]0, 1] où le trajet [a, b] touche un mur, ou null s'il est libre.
  hit(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lx = Math.min(ax, bx), hx = Math.max(ax, bx), ly = Math.min(ay, by), hy = Math.max(ay, by);
    let best = null;
    for (const s of this.segs) {
      if (Math.max(s[0], s[2]) < lx || Math.min(s[0], s[2]) > hx || Math.max(s[1], s[3]) < ly || Math.min(s[1], s[3]) > hy) continue;
      const t = cross(ax, ay, dx, dy, s);
      if (t !== null && t > EPS && t <= 1 && (best === null || t < best)) best = t;
    }
    return best;
  }

  // Tous les t de ]0, 1] où le trajet [a, b] croise un de ces murs, triés.
  crossings(ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const ts = [];
    for (const s of this.segs) {
      const t = cross(ax, ay, dx, dy, s);
      if (t !== null && t > EPS && t <= 1) ts.push(t);
    }
    return ts.sort((p, q) => p - q);
  }

  // Où s'arrête un token qui va de a vers b : `margin` pixels avant le premier mur,
  // ou null si le trajet est libre.
  stop(ax, ay, bx, by, margin) {
    const t = this.hit(ax, ay, bx, by);
    if (t === null) return null;
    const len = Math.hypot(bx - ax, by - ay);
    const s = len ? Math.max(0, t - margin / len) : 0;
    return { x: ax + (bx - ax) * s, y: ay + (by - ay) * s };
  }

  // Rayons de vue depuis (ox, oy), dans un rayon `radius` (Infinity = jusqu'aux bords de la carte
  // w × h), triés par angle. Ces murs-ci bloquent la vue ; `openings` (un autre Walls) réduit la
  // portée. On lance des rayons vers chaque extrémité de mur (juste de part et d'autre, pour voir
  // derrière les coins), plus un par degré pour suivre le bord de la vue s'il y a un rayon.
  // Chaque rayon : { dx, dy, hit, reach, clear } (hit = distance du premier mur).
  rays(ox, oy, radius, w, h, openings = new Walls()) {
    const finite = Number.isFinite(radius);
    const box = finite
      ? [ox - radius - 1, oy - radius - 1, ox + radius + 1, oy + radius + 1]
      : [Math.min(0, ox) - 1, Math.min(0, oy) - 1, Math.max(w, ox) + 1, Math.max(h, oy) + 1];
    const [x0, y0, x1, y1] = box;
    const segs = [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
    for (const s of this.segs) {
      const c = clip(...s, box);
      if (c) segs.push(c);
    }
    // Du plus proche au plus loin : un rayon s'arrête dès que les murs restants sont tous
    // plus loin que celui qu'il a déjà touché. C'est ce qui garde le calcul rapide.
    for (const s of segs) s[4] = Math.sqrt(segmentDist2(ox, oy, s));
    segs.sort((p, q) => p[4] - q[4]);
    const gaps = finite ? openings.segs.map(s => clip(...s, box)).filter(Boolean) : [];

    const angles = new Set();
    for (const s of [...segs, ...gaps]) {
      for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) {
        const a = Math.atan2(y - oy, x - ox);
        angles.add(a - 1e-5).add(a + 1e-5);
      }
    }
    if (finite) for (let a = -Math.PI; a < Math.PI; a += RAY_STEP) angles.add(a);

    const rays = [];
    for (const a of [...angles].sort((p, q) => p - q)) {
      const dx = Math.cos(a), dy = Math.sin(a);
      let hit = Infinity;
      for (const s of segs) {
        if (s[4] >= hit) break;
        const t = cross(ox, oy, dx, dy, s);
        if (t !== null && t > EPS && t < hit) hit = t;
      }
      if (hit === Infinity) continue;
      let ray = { dx, dy, hit, reach: radius, clear: finite ? radius * (1 - FADE) : radius };
      if (gaps.length) {
        const ps = [];
        for (const s of gaps) {
          const t = cross(ox, oy, dx, dy, s);
          if (t !== null && t > EPS && t < hit) ps.push(t);
        }
        if (ps.length) ray = { dx, dy, hit, ...reachThrough(radius, ps.sort((p, q) => p - q)) };
      }
      rays.push(ray);
    }
    return rays;
  }
}

// Distance (en pixels) entre un token arrêté par un mur et ce mur.
export const wallMargin = grid => Math.max(1, grid * 0.05);

// Un token peut-il ouvrir cette porte ? Son bord doit être à moins d'une case environ.
// Même règle que Game.can_reach_door dans server.py.
export function canReachDoor(token, door, grid) {
  const half = token.size * grid / 2;
  const [[ax, ay], [bx, by]] = door.points;
  return segmentDist2(token.x + half, token.y + half, [ax, ay, bx, by]) <= (half + grid * 1.2) ** 2;
}
