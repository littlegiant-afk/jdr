// Géométrie du brouillard : savoir si un point de la carte est révélé, et jusqu'où un token
// peut avancer sans entrer dans le noir. Même logique que la classe FogArea de server.py.

// Distance au carré entre le point (px, py) et le segment [a, b].
function segmentDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return x * x + y * y;
}

// Le point (x, y) est-il dans le polygone ? (méthode du rayon)
function inPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Boîte englobante d'une opération, et test d'appartenance (null si la boîte suffit).
function shape(op) {
  if (op.shape === 'rect') return { box: [op.x, op.y, op.x + op.w, op.y + op.h], contains: null };
  if (op.shape === 'circle') {
    const { cx, cy, r } = op;
    return { box: [cx - r, cy - r, cx + r, cy + r], contains: (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r };
  }
  const pts = op.points;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  if (op.shape === 'poly') {
    return { box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], contains: (x, y) => inPolygon(x, y, pts) };
  }
  const r = op.r; // trait de pinceau
  const segments = pts.length > 1 ? pts.slice(1).map((p, i) => [...pts[i], ...p]) : [[...pts[0], ...pts[0]]];
  return {
    box: [Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r],
    contains: (x, y) => segments.some(s => segmentDist2(x, y, ...s) <= r * r),
  };
}

export class FogArea {
  constructor(fog) {
    this.baseRevealed = fog.base === 'revealed';
    this.ops = fog.ops.map(op => ({ reveal: op.mode === 'reveal', ...shape(op) }));
  }

  // Les opérations s'empilent : la dernière qui touche le point décide.
  isRevealed(x, y) {
    for (let i = this.ops.length - 1; i >= 0; i--) {
      const { reveal, box, contains } = this.ops[i];
      if (x < box[0] || y < box[1] || x > box[2] || y > box[3]) continue;
      if (!contains || contains(x, y)) return reveal;
    }
    return this.baseRevealed;
  }

  // Avance de a vers b par petits pas et renvoie le dernier point révélé avant de toucher
  // le brouillard. Un token déjà dans le brouillard (posé là par le MJ) peut en sortir,
  // mais une fois en zone visible il ne peut plus y retourner.
  walk(ax, ay, bx, by, step) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    let out = this.isRevealed(ax, ay);
    let ok = { x: ax, y: ay };
    for (let i = 1; i <= n; i++) {
      const pt = i === n ? { x: bx, y: by } : { x: ax + (bx - ax) * i / n, y: ay + (by - ay) * i / n };
      if (this.isRevealed(pt.x, pt.y)) {
        ok = pt;
        out = true;
      } else if (out) {
        break;
      }
    }
    return ok;
  }
}
