// Ambiance d'une carte, par-dessus la carte : lumière (jour, crépuscule, nuit, souterrain), teinte
// de scène, lumière vacillante, et météo (pluie, orage, neige, brume, vent, cendres, lucioles).
// La lumière est faite de calques CSS qui se mélangent à la carte ; la météo, de particules dans
// un canvas. `lite` (téléphones) : bien moins de particules ; `soft` (écran MJ) : lumière atténuée,
// pour que le MJ voie toujours bien sa carte.

const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

export const WEATHERS = {
  pluie: '🌧️ Pluie', orage: '⛈️ Orage', neige: '❄️ Neige', brume: '🌫️ Brume',
  vent: '🍃 Vent', cendres: '🌋 Cendres', lucioles: '✨ Lucioles',
};
export const LIGHTS = { jour: 'Jour', crepuscule: 'Crépuscule', nuit: 'Nuit', souterrain: 'Souterrain' };
export const TINTS = { sang: 'Rouge sang', poison: 'Vert poison', or: 'Doré', glace: 'Bleu glacé' };

// Ambiances toutes prêtes (le MJ peut aussi enregistrer les siennes).
export const PRESETS = [
  { name: '☀️ Dégagé', ambiance: { weather: null, intensity: 2, light: 'jour', tint: null, flicker: false } },
  { name: '🍺 Taverne', ambiance: { weather: null, intensity: 2, light: 'crepuscule', tint: 'or', flicker: true } },
  { name: '⚰️ Crypte', ambiance: { weather: 'brume', intensity: 2, light: 'souterrain', tint: null, flicker: false } },
  { name: '🌊 Tempête en mer', ambiance: { weather: 'orage', intensity: 3, light: 'nuit', tint: null, flicker: false } },
  { name: '🌲 Forêt de nuit', ambiance: { weather: 'lucioles', intensity: 2, light: 'nuit', tint: null, flicker: false } },
  { name: '🌋 Volcan', ambiance: { weather: 'cendres', intensity: 3, light: 'crepuscule', tint: 'sang', flicker: true } },
];

// Lumière : couleur multipliée sur la carte, et bords de l'écran assombris.
const LIGHT_LOOK = {
  jour: null,
  crepuscule: { color: '#ff9a5c', alpha: 0.45, vignette: 0.35 },
  nuit: { color: '#2b3a78', alpha: 0.8, vignette: 0.5 },
  souterrain: { color: '#3b3229', alpha: 0.55, vignette: 0.85 },
};
const TINT_COLOR = { sang: '#c4001a', poison: '#3dbb2b', or: '#e8b33a', glace: '#4aa8ff' };

export class Ambiance {
  constructor(parent, { lite = false, soft = false } = {}) {
    this.lite = lite;
    this.soft = soft;
    this.root = el('ambiance', parent);
    this.light = el('amb-light', this.root);
    this.tint = el('amb-tint', this.root);
    this.flicker = el('amb-flicker', this.root);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'amb-weather';
    this.root.append(this.canvas);
    this.vignette = el('amb-vignette', this.root); // par-dessus la météo : les bords restent sombres
    this.flash = el('amb-flash', this.root);
    this.ctx = this.canvas.getContext('2d');
    this.weather = null;
    this.intensity = 2;
    this.drops = [];
    this.raf = 0;
    this.nextBolt = 0;
    this.bolt = null;
    this.key = '';
    new ResizeObserver(() => this.resize()).observe(this.root);
  }

  resize() {
    const r = this.root.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.weather) this.fill(); // le nombre de particules suit la taille de l'écran
  }

  // a : ambiance de la carte, ou null (pas de carte : rien).
  set(a) {
    const key = JSON.stringify(a ?? null);
    if (key === this.key) return;
    this.key = key;
    const soft = this.soft ? 0.5 : 1;
    const look = a && LIGHT_LOOK[a.light];
    this.light.style.background = look?.color ?? 'transparent';
    this.light.style.opacity = look ? look.alpha * soft : 0;
    this.vignette.style.opacity = look ? look.vignette * soft : 0;
    this.tint.style.background = TINT_COLOR[a?.tint] ?? 'transparent';
    this.tint.style.opacity = a?.tint ? 0.45 * soft : 0;
    this.flicker.hidden = !a?.flicker;
    const weather = a?.weather && RECIPES[a.weather] ? a.weather : null;
    if (weather !== this.weather || a?.intensity !== this.intensity) {
      this.weather = weather;
      this.intensity = a?.intensity ?? 2;
      this.fill();
    }
    if (this.weather && !this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(t => this.frame(t));
    }
  }

  // Crée les particules de la météo (réparties sur tout l'écran dès le départ).
  fill() {
    this.drops = [];
    this.nextBolt = performance.now() + rand(2000, 5000);
    const recipe = RECIPES[this.weather];
    if (!recipe || !this.w) return;
    const area = (this.w * this.h) / (1280 * 720); // nombres prévus pour un écran 1280×720
    const n = Math.round(recipe.count[this.intensity - 1] * Math.min(2.5, Math.max(0.4, area)) * (this.lite ? 0.3 : 1));
    for (let i = 0; i < n; i++) this.drops.push(recipe.spawn(this, true));
  }

  frame(now) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.weather) {
      this.raf = 0;
      return;
    }
    this.raf = requestAnimationFrame(t => this.frame(t));
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const recipe = RECIPES[this.weather];
    ctx.globalCompositeOperation = recipe.blend ?? 'source-over';
    for (let i = 0; i < this.drops.length; i++) {
      const p = this.drops[i];
      recipe.move(p, dt, this, now);
      // Sortie de l'écran : elle repart de l'autre côté.
      if (p.y - p.size > this.h + 40 || p.x - p.size > this.w + 60 || p.x + p.size < -60 || p.y + p.size < -80 || p.dead) {
        this.drops[i] = recipe.spawn(this, false);
        continue;
      }
      recipe.draw(ctx, p, now);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (recipe.lightning) this.storm(now);
  }

  // Orage : de temps en temps, un éclair et un flash blanc.
  storm(now) {
    if (now >= this.nextBolt) {
      this.nextBolt = now + rand(4000, 11000) / this.intensity;
      const x = rand(0.1, 0.9) * this.w;
      this.bolt = { until: now + 220, points: zigzag(x, -10, x + rand(-0.15, 0.15) * this.w, rand(0.4, 0.8) * this.h) };
      this.flash.classList.remove('on');
      void this.flash.offsetWidth;
      this.flash.classList.add('on');
    }
    if (this.bolt && now < this.bolt.until) {
      const ctx = this.ctx;
      ctx.strokeStyle = 'rgba(240, 245, 255, 0.9)';
      ctx.shadowColor = 'rgba(180, 200, 255, 1)';
      ctx.shadowBlur = 20;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      this.bolt.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }
}

function el(className, parent) {
  const node = document.createElement('div');
  node.className = className;
  parent.append(node);
  return node;
}

function zigzag(x0, y0, x1, y1) {
  const pts = [[x0, y0]];
  for (let i = 1; i < 10; i++) {
    const k = i / 10;
    pts.push([x0 + (x1 - x0) * k + rand(-30, 30), y0 + (y1 - y0) * k]);
  }
  pts.push([x1, y1]);
  return pts;
}

// Pluie : des traits fins qui tombent en biais (plus fort et plus penché pour l'orage).
function rain(angle, speed) {
  return {
    count: speed > 1000 ? [260, 480, 800] : [120, 280, 550],
    spawn: (a, first) => {
      const v = rand(0.85, 1.15) * speed;
      return { x: rand(-0.2, 1) * a.w, y: first ? rand(-0.1, 1) * a.h : rand(-60, -10), vx: v * angle, vy: v, len: rand(12, 24), size: 2, alpha: rand(0.25, 0.5) };
    },
    move: (p, dt) => { p.x += p.vx * dt; p.y += p.vy * dt; },
    draw: (ctx, p) => {
      const k = p.len / Math.hypot(p.vx, p.vy);
      ctx.strokeStyle = `rgba(175, 195, 225, ${p.alpha})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * k, p.y - p.vy * k);
      ctx.stroke();
    },
  };
}

function softDot(ctx, x, y, r, rgb, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

const RECIPES = {
  pluie: rain(0.12, 900),
  orage: { ...rain(0.3, 1250), lightning: true },

  neige: {
    count: [80, 180, 350],
    spawn: (a, first) => ({ x: rand(-0.1, 1.1) * a.w, y: first ? rand(0, 1) * a.h : -10, vy: rand(30, 75) * (a.intensity === 3 ? 1.8 : 1),
      vx: a.intensity === 3 ? rand(60, 120) : rand(-10, 10), size: rand(1.5, 3.5), phase: rand(0, TAU), alpha: rand(0.6, 0.95) }),
    move: (p, dt, a, now) => { p.y += p.vy * dt; p.x += (p.vx + Math.sin(now / 900 + p.phase) * 18) * dt; },
    draw: (ctx, p) => {
      ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TAU);
      ctx.fill();
    },
  },

  // Brume : de grandes nappes très claires qui dérivent lentement, plus nombreuses en bas.
  brume: {
    count: [7, 11, 17],
    spawn: (a, first) => {
      const size = rand(0.15, 0.32) * Math.max(a.w, a.h);
      return { x: first ? rand(-0.1, 1.1) * a.w : -size + 1, y: a.h * (1 - Math.sqrt(Math.random()) * 0.9), vx: rand(8, 25), size,
        alpha: rand(0.035, 0.07) * (1 + (a.intensity - 1) * 0.45) };
    },
    move: (p, dt) => { p.x += p.vx * dt; },
    draw: (ctx, p) => softDot(ctx, p.x, p.y, p.size, '185, 195, 210', p.alpha),
  },

  // Vent : des traînées rapides et des feuilles qui traversent l'écran en ondulant.
  vent: {
    count: [25, 50, 90],
    spawn: (a, first) => {
      const leaf = Math.random() < 0.45;
      return { leaf, x: first ? rand(0, 1) * a.w : rand(-120, -20), y: rand(0, 1) * a.h, vx: leaf ? rand(220, 420) : rand(500, 900) * (0.7 + a.intensity * 0.2),
        len: rand(40, 130), size: leaf ? rand(3, 6) : 10, phase: rand(0, TAU), spin: rand(-6, 6), angle: rand(0, TAU),
        color: leaf ? ['120, 90, 40', '150, 120, 50', '90, 120, 50'][Math.random() * 3 | 0] : '230, 235, 240', alpha: leaf ? 0.85 : rand(0.12, 0.28) };
    },
    move: (p, dt, a, now) => { p.x += p.vx * dt; p.y += Math.sin(now / 300 + p.phase) * (p.leaf ? 40 : 8) * dt; p.angle += p.spin * dt; },
    draw: (ctx, p) => {
      if (p.leaf) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = `rgba(${p.color}, ${p.alpha})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.strokeStyle = `rgba(${p.color}, ${p.alpha})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.len, p.y);
        ctx.stroke();
      }
    },
  },

  // Cendres qui tombent doucement, et quelques braises qui montent en rougeoyant.
  cendres: {
    count: [60, 130, 250],
    spawn: (a, first) => {
      const ember = Math.random() < 0.18;
      return { ember, x: rand(-0.05, 1.05) * a.w, y: first ? rand(0, 1) * a.h : ember ? a.h + 10 : -10,
        vy: ember ? -rand(25, 60) : rand(20, 55), vx: rand(5, 25), size: ember ? rand(2, 3.5) : rand(1.2, 2.8), phase: rand(0, TAU) };
    },
    move: (p, dt, a, now) => { p.y += p.vy * dt; p.x += (p.vx + Math.sin(now / 700 + p.phase) * 15) * dt; },
    draw: (ctx, p, now) => {
      if (p.ember) softDot(ctx, p.x, p.y, p.size * 3, '255, 140, 40', 0.55 + 0.35 * Math.sin(now / 120 + p.phase));
      else {
        ctx.fillStyle = 'rgba(150, 145, 140, 0.7)';
        ctx.fillRect(p.x, p.y, p.size, p.size);
      }
    },
  },

  // Lucioles : des points jaune-vert qui errent et clignotent.
  lucioles: {
    count: [20, 40, 70],
    blend: 'lighter',
    spawn: (a, first) => ({ x: rand(0, 1) * a.w, y: rand(0.15, 1) * a.h, vx: rand(-20, 20), vy: rand(-15, 15), size: rand(2, 3.5), phase: rand(0, TAU), life: first ? rand(0, 12) : 0 }),
    move: (p, dt) => {
      p.vx += rand(-40, 40) * dt;
      p.vy += rand(-40, 40) * dt;
      p.vx = Math.max(-30, Math.min(30, p.vx));
      p.vy = Math.max(-25, Math.min(25, p.vy));
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life += dt;
      if (p.life > 14) p.dead = true;
    },
    draw: (ctx, p, now) => softDot(ctx, p.x, p.y, p.size * 4, '210, 255, 120', Math.max(0, Math.sin(now / 600 + p.phase)) * 0.9),
  },
};
