// Décors animés posés sur la carte par le MJ : feu de camp, torche, incendie, fumée, brume,
// portail, poison, runes, eau. Ils sont dessinés en boucle dans un canvas placé juste au-dessus
// de l'image de la carte : sous les tokens et sous le brouillard (un décor dans le noir reste caché).
//
// Les particules sont rangées en pixels de la carte, par rapport au centre du décor : elles suivent
// le zoom et le déplacement de la vue. `lite` (téléphones) : beaucoup moins de particules.

const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

export const DECOR = {
  feu: { icon: '🔥', label: 'Feu de camp' },
  torche: { icon: '🕯️', label: 'Torche' },
  incendie: { icon: '🔥', label: 'Incendie (zone)' },
  fumee: { icon: '💨', label: 'Fumée' },
  brume: { icon: '🌫️', label: 'Brume' },
  portail: { icon: '🌀', label: 'Portail' },
  poison: { icon: '🧪', label: 'Poison, acide' },
  runes: { icon: '✨', label: 'Runes' },
  eau: { icon: '💧', label: 'Eau' },
};

export class DecorLayer {
  constructor(board, { lite = false } = {}) {
    this.board = board;
    this.lite = lite;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'decor-canvas';
    board.img.after(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.items = []; // décors affichés
    this.states = new Map(); // id -> { kind, particles, t, ... }
    this.raf = 0;
    this.last = 0;
    this.box = '';
  }

  set(decor) {
    this.items = Object.values(decor ?? {});
    for (const id of this.states.keys()) if (!this.items.some(d => d.id === id)) this.states.delete(id);
    if (this.items.length && !this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(t => this.frame(t));
    }
    if (!this.items.length) this.clear();
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // Le canvas couvre exactement l'écran : placé dans la carte (qui est zoomée), on annule le zoom.
  fit() {
    const b = this.board, r = b.rect(), dpr = devicePixelRatio || 1;
    const box = `${b.tx},${b.ty},${b.scale},${r.width},${r.height}`;
    if (box === this.box) return r;
    this.box = box;
    const s = this.canvas.style;
    s.left = `${-b.tx / b.scale}px`;
    s.top = `${-b.ty / b.scale}px`;
    s.width = `${r.width}px`;
    s.height = `${r.height}px`;
    s.transform = `scale(${1 / b.scale})`;
    if (this.canvas.width !== Math.round(r.width * dpr) || this.canvas.height !== Math.round(r.height * dpr)) {
      this.canvas.width = Math.round(r.width * dpr);
      this.canvas.height = Math.round(r.height * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return r;
  }

  frame(now) {
    if (!this.items.length) {
      this.raf = 0;
      return this.clear();
    }
    this.raf = requestAnimationFrame(t => this.frame(t));
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const b = this.board;
    if (!b.size || b.world.hidden) return;
    const r = this.fit();
    const ctx = this.ctx;
    ctx.clearRect(0, 0, r.width, r.height);
    const unit = b.grid.size; // une case, en pixels de la carte
    for (const d of this.items) {
      const recipe = RECIPES[d.kind];
      if (!recipe) continue;
      let st = this.states.get(d.id);
      if (!st || st.kind !== d.kind) {
        st = { kind: d.kind, particles: [], t: 0, seed: Math.random() * 1000 };
        this.states.set(d.id, st);
      }
      st.t += dt;
      const R = d.size * unit; // rayon du décor, en pixels de la carte
      const view = { x: b.tx + d.x * b.scale, y: b.ty + d.y * b.scale, k: b.scale, R };
      // Décor hors de l'écran : on ne dessine rien (mais il continue de vivre).
      const reach = R * 3 * b.scale;
      const visible = view.x > -reach && view.y > -reach && view.x < r.width + reach && view.y < r.height + reach;
      const rate = recipe.rate(R / unit) * (this.lite ? 0.35 : 1);
      const n = rate * dt;
      for (let k = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); k > 0; k--) st.particles.push(recipe.spawn(R, st));
      for (let i = st.particles.length - 1; i >= 0; i--) {
        const p = st.particles[i];
        p.age += dt;
        if (p.age >= p.life) {
          st.particles.splice(i, 1);
          continue;
        }
        p.vx += (p.ax ?? 0) * dt;
        p.vy += (p.ay ?? 0) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      if (!visible) continue;
      recipe.under?.(ctx, view, st);
      ctx.globalCompositeOperation = recipe.blend ?? 'lighter';
      for (const p of st.particles) p.draw(ctx, view.x + p.x * view.k, view.y + p.y * view.k, 1 - p.age / p.life, p, view);
      ctx.globalCompositeOperation = 'source-over';
      recipe.over?.(ctx, view, st);
    }
  }
}

const particle = fields => ({ x: 0, y: 0, vx: 0, vy: 0, age: 0, ...fields });

// Point lumineux flou ; `color(k, a)` donne la couleur selon la vie qui reste (k) et le bord (a).
function glow(ctx, x, y, k, p, view) {
  const r = Math.max(0.5, p.size * view.k * (p.grow ? 1 + (1 - k) * p.grow : 0.4 + 0.6 * k));
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, p.color(k, 1));
  g.addColorStop(1, p.color(k, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// Lueur au sol autour du décor, qui vacille un peu.
function light(ctx, view, st, rgb, size, strength, flicker = 0.15) {
  const f = 1 - flicker + flicker * (Math.sin(st.t * 11 + st.seed) * 0.5 + Math.sin(st.t * 17.3) * 0.5);
  const r = view.R * size * view.k;
  const g = ctx.createRadialGradient(view.x, view.y, 0, view.x, view.y, r);
  g.addColorStop(0, `rgba(${rgb}, ${strength * f})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(view.x, view.y, r, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

// Flamme : jaune au départ, puis orange, puis rouge sombre.
const flameColor = (k, a) => k > 0.65 ? `rgba(255, ${200 + 55 * a | 0}, 100, ${a * 0.85})`
  : k > 0.3 ? `rgba(255, ${100 + 60 * k | 0}, 20, ${a * 0.75})`
  : `rgba(170, 40, 10, ${a * k * 2})`;

function flame(x, y, R, scale = 1) {
  return particle({
    x, y, vx: rand(-0.15, 0.15) * R, vy: -rand(0.9, 1.6) * R * scale,
    life: rand(0.45, 0.9), size: R * rand(0.28, 0.42) * scale, color: flameColor, draw: glow,
  });
}

const RECIPES = {
  feu: {
    rate: () => 45,
    spawn: R => { const a = rand(0, TAU), d = R * 0.3 * Math.sqrt(Math.random()); return flame(Math.cos(a) * d, Math.sin(a) * d * 0.5, R * 0.75); },
    under: (ctx, view, st) => {
      light(ctx, view, st, '255, 140, 50', 3, 0.35);
      // Deux bûches croisées.
      ctx.strokeStyle = 'rgba(60, 35, 20, 0.9)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(2, view.R * 0.14 * view.k);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(view.x - view.R * 0.45 * view.k, view.y + s * view.R * 0.12 * view.k);
        ctx.lineTo(view.x + view.R * 0.45 * view.k, view.y - s * view.R * 0.12 * view.k);
        ctx.stroke();
      }
    },
  },
  torche: {
    rate: () => 18,
    spawn: R => flame(rand(-0.05, 0.05) * R, 0, R * 0.35),
    under: (ctx, view, st) => light(ctx, view, st, '255, 170, 80', 4, 0.32, 0.3),
  },
  incendie: {
    rate: size => Math.min(260, 30 * size * size),
    spawn: R => { const a = rand(0, TAU), d = R * Math.sqrt(Math.random()); return flame(Math.cos(a) * d, Math.sin(a) * d, Math.min(R, 70) * 0.8); },
    under: (ctx, view, st) => light(ctx, view, st, '255, 110, 30', 1.5, 0.4),
  },
  fumee: {
    blend: 'source-over',
    rate: size => 5 + 3 * size,
    spawn: R => {
      const shade = rand(70, 120) | 0;
      return particle({
        x: rand(-0.25, 0.25) * R, y: 0, vx: rand(0.1, 0.35) * R, vy: -rand(0.4, 0.7) * R,
        life: rand(2.5, 4), size: R * rand(0.35, 0.5), grow: 2.2,
        color: (k, a) => `rgba(${shade}, ${shade}, ${shade + 6}, ${a * 0.4 * Math.min(1, k * 2, (1 - k) * 6)})`, draw: glow,
      });
    },
  },
  brume: {
    blend: 'source-over',
    rate: size => 1.5 + 1.2 * size * size,
    spawn: R => {
      const a = rand(0, TAU), d = R * Math.sqrt(Math.random()) * 0.8;
      return particle({
        x: Math.cos(a) * d, y: Math.sin(a) * d, vx: rand(0.05, 0.15) * R, vy: rand(-0.02, 0.02) * R,
        life: rand(4, 7), size: Math.min(R, 160) * rand(0.6, 1), grow: 0.6,
        color: (k, a) => `rgba(215, 222, 232, ${a * 0.22 * Math.min(1, k * 3, (1 - k) * 3)})`, draw: glow,
      });
    },
  },
  portail: {
    rate: () => 50,
    spawn: R => {
      const a = rand(0, TAU);
      const p = particle({ a, r: R * rand(0.9, 1.15), life: rand(0.9, 1.5), size: R * rand(0.06, 0.12),
        color: Math.random() < 0.5 ? (k, al) => `rgba(150, 110, 255, ${al * k})` : (k, al) => `rgba(90, 200, 255, ${al * k})`, draw: glow });
      p.vx = p.vy = 0;
      // Spirale vers le centre : la position suit l'angle et le rayon.
      p.draw = (ctx, x, y, k, q, view) => {
        q.a += 0.05;
        q.r *= 0.985;
        glow(ctx, view.x + Math.cos(q.a) * q.r * view.k, view.y + Math.sin(q.a) * q.r * view.k, k, q, view);
      };
      return p;
    },
    under: (ctx, view, st) => {
      const r = view.R * view.k;
      const g = ctx.createRadialGradient(view.x, view.y, 0, view.x, view.y, r);
      g.addColorStop(0, 'rgba(10, 0, 30, 0.85)');
      g.addColorStop(0.7, 'rgba(60, 20, 120, 0.5)');
      g.addColorStop(1, 'rgba(60, 20, 120, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(view.x, view.y, r, 0, TAU);
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, r * 0.06);
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = `rgba(${i ? '120, 200, 255' : '190, 140, 255'}, 0.7)`;
        ctx.beginPath();
        ctx.arc(view.x, view.y, r * (0.75 + i * 0.1), st.t * (2 + i) + i * 2, st.t * (2 + i) + i * 2 + Math.PI * 1.2);
        ctx.stroke();
      }
      light(ctx, view, st, '140, 100, 255', 2.2, 0.3, 0.1);
    },
  },
  poison: {
    blend: 'source-over',
    rate: size => 4 + 4 * size,
    spawn: R => {
      const a = rand(0, TAU), d = R * 0.85 * Math.sqrt(Math.random());
      return particle({
        x: Math.cos(a) * d, y: Math.sin(a) * d * 0.7, life: rand(0.6, 1.2), size: Math.min(R, 60) * rand(0.06, 0.14),
        draw: (ctx, x, y, k, p, view) => {
          // Bulle qui gonfle, puis éclate.
          const r = p.size * view.k * (0.4 + (1 - k) * 0.8);
          ctx.strokeStyle = `rgba(190, 255, 120, ${k < 0.15 ? k * 5 : 0.8})`;
          ctx.fillStyle = 'rgba(120, 220, 60, 0.35)';
          ctx.lineWidth = Math.max(1, r * 0.2);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.fill();
          ctx.stroke();
        },
      });
    },
    under: (ctx, view, st) => {
      const r = view.R * view.k;
      const g = ctx.createRadialGradient(view.x, view.y, 0, view.x, view.y, r);
      g.addColorStop(0, 'rgba(90, 190, 40, 0.65)');
      g.addColorStop(0.75, 'rgba(60, 150, 30, 0.45)');
      g.addColorStop(1, 'rgba(60, 150, 30, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(view.x, view.y, r, r * 0.75, 0, 0, TAU);
      ctx.fill();
      light(ctx, view, st, '120, 255, 80', 1.8, 0.15, 0.05);
    },
  },
  runes: {
    rate: () => 14,
    spawn: R => {
      const a = rand(0, TAU), d = R * rand(0.3, 1);
      return particle({
        x: Math.cos(a) * d, y: Math.sin(a) * d, vy: -rand(0.2, 0.5) * R, life: rand(0.8, 1.6), size: R * rand(0.05, 0.09),
        color: (k, al) => `rgba(255, 220, 130, ${al * k})`, draw: glow,
      });
    },
    under: (ctx, view, st) => {
      const r = view.R * view.k;
      const pulse = 0.55 + 0.25 * Math.sin(st.t * 2.5);
      ctx.strokeStyle = `rgba(120, 220, 255, ${pulse})`;
      ctx.shadowColor = 'rgba(120, 220, 255, 0.9)';
      ctx.shadowBlur = 12;
      ctx.lineWidth = Math.max(1.5, r * 0.035);
      ctx.beginPath();
      ctx.arc(view.x, view.y, r, 0, TAU);
      ctx.arc(view.x, view.y, r * 0.78, 0, TAU);
      ctx.stroke();
      // Huit signes qui tournent lentement entre les deux cercles.
      st.glyphs ??= Array.from({ length: 8 }, () => Array.from({ length: 3 }, () => [rand(-1, 1), rand(-1, 1)]));
      st.glyphs.forEach((glyph, i) => {
        const a = st.t * 0.3 + (i * TAU) / 8, gx = view.x + Math.cos(a) * r * 0.89, gy = view.y + Math.sin(a) * r * 0.89, s = r * 0.07;
        ctx.beginPath();
        glyph.forEach(([u, v], j) => (j ? ctx.lineTo : ctx.moveTo).call(ctx, gx + u * s, gy + v * s));
        ctx.stroke();
      });
      ctx.shadowBlur = 0;
      light(ctx, view, st, '100, 200, 255', 1.6, 0.2 * pulse, 0);
    },
  },
  eau: {
    rate: size => 6 + 5 * size * size,
    spawn: R => {
      const a = rand(0, TAU), d = R * 0.9 * Math.sqrt(Math.random());
      return particle({
        x: Math.cos(a) * d, y: Math.sin(a) * d, life: rand(0.5, 1.2), size: Math.min(R, 60) * rand(0.04, 0.08),
        color: (k, al) => `rgba(230, 250, 255, ${al * Math.sin(k * Math.PI)})`, draw: glow,
      });
    },
    under: (ctx, view, st) => {
      const r = view.R * view.k;
      const g = ctx.createRadialGradient(view.x, view.y, 0, view.x, view.y, r);
      g.addColorStop(0, 'rgba(40, 120, 190, 0.45)');
      g.addColorStop(0.8, 'rgba(40, 110, 180, 0.3)');
      g.addColorStop(1, 'rgba(40, 110, 180, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(view.x, view.y, r, 0, TAU);
      ctx.fill();
      // Ronds dans l'eau qui s'élargissent.
      for (let i = 0; i < 3; i++) {
        const k = (st.t * 0.4 + i / 3) % 1;
        ctx.strokeStyle = `rgba(200, 235, 255, ${0.35 * (1 - k)})`;
        ctx.lineWidth = Math.max(1, r * 0.02);
        ctx.beginPath();
        ctx.ellipse(view.x, view.y, r * 0.9 * k, r * 0.6 * k, 0, 0, TAU);
        ctx.stroke();
      }
    },
  },
};
