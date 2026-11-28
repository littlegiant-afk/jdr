// Effets visuels des dons sur la TV : des particules dessinées autour du token du perso qui
// utilise le don (feu, vent, fumée, terre, soin, foudre, glace, magie), plus nombreuses et plus
// grandes quand le don coûte cher (`power`, de 0.8 à 3).
//
// playEffect(kind, power, anchor) : `anchor()` donne à chaque image la position du token à l'écran
// ({ x, y, r } en pixels), pour que l'effet le suive si la TV recadre ; null : centre de l'écran.

const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

let canvas = null, ctx = null, raf = 0, last = 0;
const running = [];

export function playEffect(kind, power = 1, anchor = () => null) {
  setup();
  const recipe = RECIPES[kind] ?? RECIPES.magie;
  running.push({ recipe, power: Math.max(0.6, Math.min(3, power)), anchor, start: performance.now(), particles: [], state: {} });
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

function setup() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.className = 'fx';
  document.body.append(canvas);
  ctx = canvas.getContext('2d');
  resize();
  addEventListener('resize', resize);
}

function resize() {
  const dpr = devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// Position de l'effet : le token (rayon au moins 36 px pour rester visible de loin), sinon le centre.
function place(fx) {
  const a = fx.anchor();
  if (a) return { x: a.x, y: a.y, s: Math.max(36, a.r) };
  return { x: innerWidth / 2, y: innerHeight / 2, s: Math.min(innerWidth, innerHeight) / 8 };
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = running.length - 1; i >= 0; i--) {
    const fx = running[i];
    const t = (now - fx.start) / 1000;
    const at = place(fx);
    const { recipe } = fx;
    if (t < recipe.emit) {
      // Nombre de particules à créer cette image (la partie décimale au hasard).
      const n = recipe.rate * fx.power * dt;
      for (let k = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); k > 0; k--) fx.particles.push(recipe.spawn(at, fx.power, t));
    }
    if (!fx.state.burst && recipe.burst) {
      fx.state.burst = true;
      recipe.burst(fx, at);
    }
    recipe.under?.(ctx, at, t, fx);
    ctx.globalCompositeOperation = recipe.blend ?? 'lighter';
    for (let j = fx.particles.length - 1; j >= 0; j--) {
      const p = fx.particles[j];
      p.age += dt;
      if (p.age >= p.life) {
        fx.particles.splice(j, 1);
        continue;
      }
      (p.move ?? drift)(p, dt);
      // Les particules sont rangées par rapport au token : l'effet le suit s'il bouge à l'écran.
      p.draw(ctx, at.x + p.x, at.y + p.y, 1 - p.age / p.life, p);
    }
    ctx.globalCompositeOperation = 'source-over';
    recipe.over?.(ctx, at, t, fx);
    if (t > recipe.emit && t > (recipe.min ?? 0) && !fx.particles.length) running.splice(i, 1);
  }
  if (running.length) raf = requestAnimationFrame(frame);
  else {
    raf = 0;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
}

// Mouvement par défaut : vitesse, accélération (gravité...) et frottement.
function drift(p, dt) {
  p.vx += (p.ax ?? 0) * dt;
  p.vy += (p.ay ?? 0) * dt;
  if (p.drag) {
    const f = Math.max(0, 1 - p.drag * dt);
    p.vx *= f;
    p.vy *= f;
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  if (p.spin) p.angle += p.spin * dt;
}

const particle = fields => ({ x: 0, y: 0, vx: 0, vy: 0, age: 0, angle: 0, ...fields });

// Point lumineux flou (feu, magie, soin...) : `color(k)` donne la couleur selon la vie qui reste.
function glowDot(ctx, x, y, k, p) {
  const r = p.size * (p.grow ? 1 + (1 - k) * p.grow : 0.4 + 0.6 * k);
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, p.color(k, 1));
  g.addColorStop(1, p.color(k, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// Halo autour du token, qui monte puis s'éteint.
function halo(ctx, at, t, rgb, duration, size = 2.4, strength = 0.45) {
  const k = Math.max(0, Math.min(t / 0.25, (duration - t) / (duration * 0.6), 1));
  if (k <= 0) return;
  const r = at.s * size;
  const g = ctx.createRadialGradient(at.x, at.y, at.s * 0.3, at.x, at.y, r);
  g.addColorStop(0, `rgba(${rgb}, ${strength * k})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(at.x, at.y, r, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}

// Onde de choc : un anneau qui s'élargit et s'efface.
function ring(ctx, at, t, start, duration, rgb, reach, width) {
  const k = (t - start) / duration;
  if (k < 0 || k > 1) return;
  ctx.strokeStyle = `rgba(${rgb}, ${0.8 * (1 - k)})`;
  ctx.lineWidth = width * (1 - k) + 1;
  ctx.beginPath();
  ctx.arc(at.x, at.y, at.s * (0.8 + reach * (1 - (1 - k) ** 3)), 0, TAU);
  ctx.stroke();
}

// Éclair en zigzag de (x0, y0) à (x1, y1).
function bolt(ctx, x0, y0, x1, y1, jag, width, alpha) {
  const steps = 12;
  ctx.strokeStyle = `rgba(255, 250, 200, ${alpha})`;
  ctx.shadowColor = 'rgba(255, 230, 90, 1)';
  ctx.shadowBlur = 25;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  for (let i = 1; i < steps; i++) {
    const k = i / steps;
    ctx.lineTo(x0 + (x1 - x0) * k + rand(-jag, jag), y0 + (y1 - y0) * k + rand(-jag / 3, jag / 3));
  }
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.shadowBlur = 0;
}

const RECIPES = {
  // Flammes qui montent du token, sur un brasier orange, et des braises projetées au départ.
  feu: {
    emit: 1.4, rate: 150,
    spawn: (at, power) => {
      const a = rand(0, TAU), d = at.s * Math.sqrt(Math.random()) * 0.9;
      return particle({
        x: Math.cos(a) * d, y: Math.sin(a) * d * 0.6 + at.s * 0.2,
        vx: rand(-25, 25), vy: -rand(70, 170) * Math.sqrt(power), drag: 0.6,
        life: rand(0.55, 1.1), size: at.s * rand(0.3, 0.55) * Math.sqrt(power),
        color: (k, a) => k > 0.65 ? `rgba(255, ${200 + 55 * a | 0}, 90, ${a * 0.9})`
          : k > 0.35 ? `rgba(255, ${110 + 40 * k | 0}, 20, ${a * 0.8 * k * 1.6})`
          : `rgba(200, 40, 10, ${a * k * 1.4})`,
        draw: glowDot,
      });
    },
    burst: (fx, at) => {
      for (let i = 0; i < 40 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(150, 380) * Math.sqrt(fx.power);
        fx.particles.push(particle({
          vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, ay: 260, drag: 1.5,
          life: rand(0.5, 1.1), size: rand(2.5, 5),
          color: (k, a) => `rgba(255, ${180 + 60 * k | 0}, 80, ${a * k})`, draw: glowDot,
        }));
      }
    },
    under: (ctx, at, t) => halo(ctx, at, t, '255, 120, 30', 1.9, 2.6, 0.5),
  },

  // Bourrasques qui tournent autour du token en s'éloignant : des traînées claires.
  vent: {
    emit: 1.5, rate: 70, blend: 'source-over',
    spawn: (at, power) => {
      const p = particle({
        angle: rand(0, TAU), radius: at.s * rand(0.6, 1.1), av: rand(3.5, 6.5),
        rv: at.s * rand(0.5, 1.2) * power, life: rand(0.8, 1.4), width: rand(1.5, 3.5) * Math.sqrt(power),
        length: rand(0.5, 1.1),
        move: (p, dt) => {
          p.angle += p.av * dt;
          p.radius += p.rv * dt;
          p.x = Math.cos(p.angle) * p.radius;
          p.y = Math.sin(p.angle) * p.radius * 0.75;
        },
        draw: (ctx, x, y, k, p) => {
          const cx = x - p.x, cy = y - p.y; // centre du tourbillon
          ctx.strokeStyle = `rgba(225, 245, 255, ${0.75 * Math.min(1, k * 2) * Math.min(1, p.age * 6)})`;
          ctx.lineWidth = p.width;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.ellipse(cx, cy, p.radius, p.radius * 0.75, 0, p.angle - p.length, p.angle);
          ctx.stroke();
        },
      });
      return p;
    },
    under: (ctx, at, t) => halo(ctx, at, t, '170, 225, 255', 2, 2.2, 0.25),
  },

  // Nuages gris qui gonflent et se dispersent lentement.
  fumee: {
    emit: 1.2, rate: 40, blend: 'source-over',
    spawn: (at, power) => {
      const a = rand(0, TAU), v = rand(15, 55) * Math.sqrt(power);
      const shade = rand(70, 130) | 0;
      return particle({
        x: Math.cos(a) * at.s * 0.4, y: Math.sin(a) * at.s * 0.3,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - 15, drag: 0.4,
        life: rand(1.4, 2.2), size: at.s * rand(0.45, 0.7), grow: 1.4 * Math.sqrt(power),
        color: (k, a) => `rgba(${shade}, ${shade}, ${shade + 8}, ${a * 0.45 * Math.min(1, k * 2.5)})`,
        draw: glowDot,
      });
    },
    min: 0.5,
  },

  // Choc : onde de choc, éclats de roche projetés (avec la gravité) et poussière.
  terre: {
    emit: 0.15, rate: 120, blend: 'source-over', shake: 'shake',
    spawn: (at, power) => {
      const a = rand(0, TAU), v = rand(30, 90) * Math.sqrt(power);
      return particle({
        x: Math.cos(a) * at.s * 0.6, y: Math.sin(a) * at.s * 0.4,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.5 - 10, drag: 0.8,
        life: rand(1, 1.6), size: at.s * rand(0.35, 0.6), grow: 1.2,
        color: (k, a) => `rgba(150, 120, 80, ${a * 0.4 * Math.min(1, k * 2.5)})`, draw: glowDot,
      });
    },
    burst: (fx, at) => {
      for (let i = 0; i < 26 * fx.power; i++) {
        const a = rand(Math.PI * 1.05, Math.PI * 1.95), v = rand(160, 420) * Math.sqrt(fx.power);
        const tone = rand(80, 140) | 0;
        fx.particles.push(particle({
          x: rand(-0.4, 0.4) * at.s, y: rand(-0.2, 0.3) * at.s,
          vx: Math.cos(a) * v * 0.9, vy: Math.sin(a) * v, ay: 900, spin: rand(-12, 12), angle: rand(0, TAU),
          life: rand(0.7, 1.2), size: rand(4, 10) * Math.sqrt(fx.power),
          draw: (ctx, x, y, k, p) => {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(p.angle);
            ctx.fillStyle = `rgba(${tone + 30}, ${tone}, ${tone - 40}, ${Math.min(1, k * 3)})`;
            ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.75);
            ctx.restore();
          },
        }));
      }
    },
    over: (ctx, at, t, fx) => {
      ring(ctx, at, t, 0, 0.6, '230, 200, 140', 2.5 * fx.power, 10);
      ring(ctx, at, t, 0.12, 0.7, '170, 130, 80', 3.2 * fx.power, 6);
    },
  },

  // Soin : des croix et des étincelles vertes qui montent, dans une lueur douce.
  soin: {
    emit: 1.4, rate: 45,
    spawn: (at, power) => {
      const cross = Math.random() < 0.4;
      return particle({
        x: rand(-1, 1) * at.s, y: rand(0, 0.8) * at.s,
        vx: rand(-10, 10), vy: -rand(40, 95) * Math.sqrt(power),
        life: rand(1, 1.6), size: cross ? rand(5, 9) * Math.sqrt(power) : at.s * rand(0.12, 0.22),
        color: (k, a) => `rgba(110, 255, 150, ${a * Math.min(1, k * 2)})`,
        draw: cross ? (ctx, x, y, k, p) => {
          ctx.fillStyle = `rgba(150, 255, 175, ${Math.min(1, k * 2)})`;
          const s = p.size, w = s / 3;
          ctx.fillRect(x - s / 2, y - w / 2, s, w);
          ctx.fillRect(x - w / 2, y - s / 2, w, s);
        } : glowDot,
      });
    },
    under: (ctx, at, t) => halo(ctx, at, t, '80, 255, 130', 1.9, 2, 0.4),
  },

  // Foudre : éclairs qui tombent du haut de l'écran sur le token, éclair blanc et étincelles.
  foudre: {
    emit: 0.1, rate: 0, shake: 'shake', min: 0.6,
    spawn: () => null,
    burst: (fx, at) => {
      for (let i = 0; i < 30 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(120, 360);
        fx.particles.push(particle({
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 3, life: rand(0.3, 0.7), size: rand(2, 4),
          color: (k, a) => `rgba(255, 245, 160, ${a * k})`, draw: glowDot,
        }));
      }
    },
    over: (ctx, at, t, fx) => {
      if (t < 0.15) {
        ctx.fillStyle = `rgba(255, 255, 240, ${0.35 * (1 - t / 0.15)})`;
        ctx.fillRect(0, 0, innerWidth, innerHeight);
      }
      if (t < 0.45 && Math.random() < 0.7) {
        for (let i = 0; i < Math.ceil(fx.power); i++) {
          bolt(ctx, at.x + rand(-1.5, 1.5) * at.s, -20, at.x + rand(-0.3, 0.3) * at.s, at.y, at.s * 0.8, 3 + fx.power, 1 - t / 0.45);
        }
      }
      halo(ctx, at, t, '255, 240, 120', 0.7, 2.2, 0.5);
    },
  },

  // Glace : éclats bleus projetés en étoile, anneau de givre et flocons.
  glace: {
    emit: 0.9, rate: 35,
    spawn: at => particle({
      x: rand(-1.3, 1.3) * at.s, y: rand(-1.3, 1.3) * at.s, vy: rand(10, 30),
      life: rand(0.8, 1.3), size: rand(2, 4), color: (k, a) => `rgba(220, 245, 255, ${a * k})`, draw: glowDot,
    }),
    burst: (fx, at) => {
      for (let i = 0; i < 22 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(200, 420) * Math.sqrt(fx.power);
        fx.particles.push(particle({
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 4, angle: a, life: rand(0.8, 1.3), size: rand(10, 20),
          draw: (ctx, x, y, k, p) => {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(p.angle);
            ctx.fillStyle = `rgba(170, 225, 255, ${Math.min(1, k * 2)})`;
            ctx.beginPath();
            ctx.moveTo(p.size, 0);
            ctx.lineTo(-p.size / 2, p.size / 4);
            ctx.lineTo(-p.size / 2, -p.size / 4);
            ctx.fill();
            ctx.restore();
          },
        }));
      }
    },
    over: (ctx, at, t, fx) => ring(ctx, at, t, 0, 0.7, '190, 235, 255', 2 * fx.power, 8),
    under: (ctx, at, t) => halo(ctx, at, t, '120, 200, 255', 1.6, 2.2, 0.35),
  },

  // Magie : étincelles violettes et dorées qui s'échappent en spirale.
  magie: {
    emit: 1.1, rate: 90,
    spawn: (at, power) => {
      const a = rand(0, TAU), gold = Math.random() < 0.35;
      return particle({
        angle: a, radius: at.s * rand(0.3, 0.7), av: rand(2, 4), rv: rand(50, 120) * Math.sqrt(power),
        life: rand(0.7, 1.2), size: rand(4, 8) * Math.sqrt(power),
        move: (p, dt) => {
          p.angle += p.av * dt;
          p.radius += p.rv * dt;
          p.x = Math.cos(p.angle) * p.radius;
          p.y = Math.sin(p.angle) * p.radius;
        },
        color: gold ? (k, a) => `rgba(255, 215, 110, ${a * k})` : (k, a) => `rgba(200, 140, 255, ${a * k})`,
        draw: glowDot,
      });
    },
    under: (ctx, at, t) => halo(ctx, at, t, '170, 110, 255', 1.6, 2.2, 0.4),
  },
};

// Effets du MJ et réactions automatiques. Ceux marqués `screen` couvrent tout l'écran (pas
// besoin d'endroit).
Object.assign(RECIPES, {
  // Explosion : boule de feu, onde de choc, débris et fumée ; la carte tremble.
  explosion: {
    emit: 0.25, rate: 60, shake: 'shake',
    spawn: (at, power) => {
      const a = rand(0, TAU), v = rand(20, 70);
      const shade = rand(50, 90) | 0;
      return particle({
        x: Math.cos(a) * at.s * 0.5, y: Math.sin(a) * at.s * 0.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, drag: 0.6,
        life: rand(1.4, 2.2), size: at.s * rand(0.5, 0.8), grow: 1.6,
        color: (k, a) => `rgba(${shade}, ${shade - 10}, ${shade - 15}, ${a * 0.5 * Math.min(1, k * 2)})`, draw: glowDot,
      });
    },
    burst: (fx, at) => {
      for (let i = 0; i < 90 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(80, 520) * Math.sqrt(fx.power);
        fx.particles.push(particle({
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.5, life: rand(0.4, 0.9), size: at.s * rand(0.4, 0.8),
          color: (k, a) => k > 0.6 ? `rgba(255, 240, 180, ${a})` : `rgba(255, ${90 + 120 * k | 0}, 20, ${a * k * 1.4})`, draw: glowDot,
        }));
      }
    },
    over: (ctx, at, t, fx) => {
      ring(ctx, at, t, 0, 0.5, '255, 220, 150', 4 * fx.power, 14);
      if (t < 0.12) {
        ctx.fillStyle = `rgba(255, 230, 180, ${0.3 * (1 - t / 0.12)})`;
        ctx.fillRect(0, 0, innerWidth, innerHeight);
      }
    },
    under: (ctx, at, t) => halo(ctx, at, t, '255, 120, 30', 1.2, 4, 0.6),
    blend: 'source-over',
  },

  // Éboulement : des pierres tombent du haut, de la poussière ; la carte tremble.
  eboulement: {
    emit: 1.2, rate: 40, blend: 'source-over', shake: 'quake',
    spawn: (at, power) => {
      const tone = rand(80, 140) | 0;
      return particle({
        x: rand(-2, 2) * at.s, y: -rand(3, 6) * at.s, vx: rand(-20, 20), vy: rand(200, 400), ay: 900,
        spin: rand(-8, 8), angle: rand(0, TAU), life: rand(0.6, 0.9), size: rand(6, 16) * Math.sqrt(power),
        draw: (ctx, x, y, k, p) => {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(p.angle);
          ctx.fillStyle = `rgba(${tone + 20}, ${tone}, ${tone - 30}, ${Math.min(1, k * 4)})`;
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
          ctx.restore();
        },
      });
    },
    burst: (fx, at) => {
      for (let i = 0; i < 18 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(20, 80);
        fx.particles.push(particle({
          x: rand(-1.5, 1.5) * at.s, y: rand(-0.5, 0.8) * at.s, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.4 - 10, drag: 0.5,
          life: rand(1.8, 2.6), size: at.s * rand(0.6, 1), grow: 1.4,
          color: (k, a) => `rgba(160, 135, 100, ${a * 0.45 * Math.min(1, k * 2, (1 - k) * 8)})`, draw: glowDot,
        }));
      }
    },
  },

  // Apparition : un « pouf » de fumée, pour révéler un monstre caché.
  apparition: {
    emit: 0.1, rate: 0, blend: 'source-over', min: 0.3,
    spawn: () => null,
    burst: (fx, at) => {
      for (let i = 0; i < 40 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(60, 200);
        const shade = rand(150, 210) | 0;
        fx.particles.push(particle({
          x: Math.cos(a) * at.s * 0.3, y: Math.sin(a) * at.s * 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, drag: 3,
          life: rand(0.9, 1.6), size: at.s * rand(0.5, 0.8), grow: 1.3,
          color: (k, a) => `rgba(${shade}, ${shade}, ${shade + 10}, ${a * 0.7 * Math.min(1, k * 2)})`, draw: glowDot,
        }));
      }
    },
  },

  // Réussite critique : une gerbe d'étincelles dorées.
  or: {
    emit: 0.6, rate: 120, min: 0.3,
    spawn: (at, power) => {
      const a = rand(-Math.PI * 0.95, -Math.PI * 0.05), v = rand(200, 520) * Math.sqrt(power);
      return particle({
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, ay: 420, drag: 0.8, life: rand(0.9, 1.6), size: rand(3, 6),
        color: (k, a) => `rgba(255, ${200 + 50 * k | 0}, 90, ${a * Math.min(1, k * 2)})`, draw: glowDot,
      });
    },
    under: (ctx, at, t) => halo(ctx, at, t, '255, 200, 80', 1.2, 3, 0.4),
  },

  // Échec critique : l'écran se fissure un instant à partir du point d'impact.
  fissure: {
    emit: 0, rate: 0, blend: 'source-over', min: 1.6, shake: 'shake',
    spawn: () => null,
    over: (ctx, at, t, fx) => {
      fx.state.cracks ??= Array.from({ length: 9 }, () => {
        const pts = [[at.x, at.y]];
        let a = rand(0, TAU), x = at.x, y = at.y;
        for (let i = 0; i < 7; i++) {
          a += rand(-0.5, 0.5);
          const step = rand(30, 90);
          x += Math.cos(a) * step;
          y += Math.sin(a) * step;
          pts.push([x, y]);
        }
        return pts;
      });
      const k = Math.min(1, t / 0.15), fade = t < 1 ? 1 : Math.max(0, 1 - (t - 1) / 0.6);
      ctx.strokeStyle = `rgba(235, 240, 255, ${0.85 * fade})`;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 4;
      ctx.lineWidth = 2;
      for (const pts of fx.state.cracks) {
        ctx.beginPath();
        pts.slice(0, Math.max(2, Math.ceil(pts.length * k))).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    },
  },

  // Flash aveuglant, sur tout l'écran.
  flash: {
    emit: 0, rate: 0, min: 1.2, screen: true,
    spawn: () => null,
    over: (ctx, at, t) => {
      ctx.fillStyle = `rgba(255, 255, 250, ${Math.max(0, t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 1.1)})`;
      ctx.fillRect(0, 0, innerWidth, innerHeight);
    },
  },

  // Séisme : tout l'écran tremble longtemps, et de la poussière tombe d'en haut.
  seisme: {
    emit: 1.6, rate: 50, blend: 'source-over', shake: 'quake', screen: true,
    spawn: () => particle({
      x: rand(-0.5, 0.5) * innerWidth, y: -innerHeight / 2 - 10, vx: rand(-15, 15), vy: rand(60, 160), ay: 200,
      life: rand(1.5, 2.5), size: rand(1.5, 3.5),
      draw: (ctx, x, y, k, p) => {
        ctx.fillStyle = `rgba(170, 150, 120, ${Math.min(1, k * 3) * 0.8})`;
        ctx.fillRect(x, y, p.size, p.size);
      },
    }),
  },

  // Un perso tombe à 0 PV : l'écran rougit et pulse une fois.
  ko: {
    emit: 0, rate: 0, min: 1.6, screen: true,
    spawn: () => null,
    over: (ctx, at, t) => {
      const k = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 1.4);
      const g = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, Math.min(innerWidth, innerHeight) * 0.25, innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) * 0.75);
      g.addColorStop(0, 'rgba(180, 0, 0, 0)');
      g.addColorStop(1, `rgba(180, 0, 0, ${0.75 * k})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, innerWidth, innerHeight);
    },
  },
});

// Tourbillon autour du token (vent d'orage...) : des arcs qui tournent en s'éloignant.
function swirl(at, power, rgb, alpha = 0.8) {
  return particle({
    angle: rand(0, TAU), radius: at.s * rand(0.6, 1.1), av: rand(5, 8), rv: at.s * rand(0.5, 1.1) * Math.sqrt(power),
    life: rand(0.7, 1.2), width: rand(1.5, 3.5) * Math.sqrt(power), length: rand(0.6, 1.2),
    move: (p, dt) => {
      p.angle += p.av * dt;
      p.radius += p.rv * dt;
      p.x = Math.cos(p.angle) * p.radius;
      p.y = Math.sin(p.angle) * p.radius * 0.75;
    },
    draw: (ctx, x, y, k, p) => {
      ctx.strokeStyle = `rgba(${rgb}, ${alpha * Math.min(1, k * 2) * Math.min(1, p.age * 6)})`;
      ctx.lineWidth = p.width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(x - p.x, y - p.y, p.radius, p.radius * 0.75, 0, p.angle - p.length, p.angle);
      ctx.stroke();
    },
  });
}

const NOTES = ['♪', '♫', '♩', '♬'];
const NOTE_COLORS = ['255, 214, 107', '120, 220, 255', '255, 150, 210'];

Object.assign(RECIPES, {
  // Musique : des notes qui s'envolent en ondulant, et des ondes sonores qui s'élargissent.
  musique: {
    emit: 1.3, rate: 22, blend: 'source-over',
    spawn: (at, power) => {
      const a = rand(0, TAU), color = NOTE_COLORS[Math.random() * NOTE_COLORS.length | 0];
      return particle({
        x: Math.cos(a) * at.s * 0.5, y: Math.sin(a) * at.s * 0.4, vx: Math.cos(a) * rand(30, 70) * Math.sqrt(power), vy: -rand(40, 90),
        phase: rand(0, TAU), life: rand(1.1, 1.8), size: rand(16, 26) * Math.sqrt(power), glyph: NOTES[Math.random() * NOTES.length | 0],
        move: (p, dt) => { p.x += (p.vx + Math.sin(p.age * 6 + p.phase) * 40) * dt; p.y += p.vy * dt; },
        draw: (ctx, x, y, k, p) => {
          ctx.font = `bold ${p.size}px serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = `rgba(${color}, ${Math.min(1, k * 2)})`;
          ctx.shadowColor = `rgba(${color}, 0.9)`;
          ctx.shadowBlur = 10;
          ctx.fillText(p.glyph, x, y);
          ctx.shadowBlur = 0;
        },
      });
    },
    under: (ctx, at, t) => halo(ctx, at, t, '255, 200, 120', 1.6, 2, 0.3),
    over: (ctx, at, t, fx) => {
      for (let i = 0; i < 3; i++) ring(ctx, at, t, i * 0.35, 1, '255, 214, 107', 2.2 * fx.power, 4);
    },
  },

  // Ombre : des volutes noires et violettes qui s'enroulent autour du token et l'assombrissent.
  ombre: {
    emit: 1.3, rate: 70, blend: 'source-over',
    spawn: (at, power) => {
      const light = Math.random() < 0.25;
      const p = particle({
        angle: rand(0, TAU), radius: at.s * rand(1.2, 2.2) * Math.sqrt(power), av: rand(2, 4) * (Math.random() < 0.5 ? 1 : -1),
        rv: -at.s * rand(0.4, 0.9), life: rand(0.9, 1.5), size: at.s * rand(0.25, 0.45), min: at.s * 0.2,
        move: (q, dt) => {
          q.angle += q.av * dt;
          q.radius = Math.max(q.min, q.radius + q.rv * dt);
          q.x = Math.cos(q.angle) * q.radius;
          q.y = Math.sin(q.angle) * q.radius * 0.8;
        },
        color: light ? (k, a) => `rgba(160, 100, 255, ${a * 0.8 * k})` : (k, a) => `rgba(22, 8, 36, ${a * 0.75 * Math.min(1, k * 2)})`,
        draw: glowDot,
      });
      return p;
    },
    under: (ctx, at, t) => {
      // L'ombre mange la lumière autour du token.
      const k = Math.max(0, Math.min(t / 0.3, (2 - t) / 1.2, 1));
      const r = at.s * 3;
      const g = ctx.createRadialGradient(at.x, at.y, at.s * 0.5, at.x, at.y, r);
      g.addColorStop(0, `rgba(10, 0, 20, ${0.55 * k})`);
      g.addColorStop(1, 'rgba(10, 0, 20, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(at.x, at.y, r, 0, TAU);
      ctx.fill();
    },
    over: (ctx, at, t) => halo(ctx, at, t, '140, 80, 255', 1.6, 1.4, 0.35),
  },

  // État Tempête : un tourbillon d'orage violet, avec des éclairs.
  tempete: {
    emit: 1.2, rate: 80, shake: 'shake',
    spawn: (at, power) => swirl(at, power, '200, 130, 255'),
    burst: (fx, at) => {
      for (let i = 0; i < 25 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(150, 380);
        fx.particles.push(particle({
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 3, life: rand(0.3, 0.7), size: rand(2, 4),
          color: (k, al) => `rgba(255, 240, 180, ${al * k})`, draw: glowDot,
        }));
      }
    },
    under: (ctx, at, t) => halo(ctx, at, t, '170, 90, 255', 1.6, 2.4, 0.45),
    over: (ctx, at, t, fx) => {
      if (t < 0.9 && Math.random() < 0.25) {
        bolt(ctx, at.x + rand(-1.5, 1.5) * at.s, at.y - at.s * 3, at.x + rand(-0.4, 0.4) * at.s, at.y, at.s * 0.5, 2 + fx.power, 0.85);
      }
    },
  },

  // État Lame : trois coups de lame froids qui tranchent l'air, et des éclats de givre.
  lame: {
    emit: 0, rate: 0, min: 1.1,
    spawn: () => null,
    burst: (fx, at) => {
      for (let i = 0; i < 26 * fx.power; i++) {
        const a = rand(0, TAU), v = rand(80, 260);
        fx.particles.push(particle({
          vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.5, life: rand(0.5, 1.1), size: rand(2, 4),
          color: (k, al) => `rgba(200, 240, 255, ${al * k})`, draw: glowDot,
        }));
      }
    },
    under: (ctx, at, t) => halo(ctx, at, t, '120, 200, 255', 1.1, 2, 0.4),
    over: (ctx, at, t, fx) => {
      fx.state.slashes ??= [0, 1, 2].map(i => ({ a: rand(0, Math.PI), delay: i * 0.14 }));
      for (const { a, delay } of fx.state.slashes) {
        const k = (t - delay) / 0.3;
        if (k < 0 || k > 2.2) continue;
        const grow = Math.min(1, k * 2.5), fade = k < 1 ? 1 : Math.max(0, 1 - (k - 1) / 1.2);
        const len = at.s * 2.6, dx = Math.cos(a) * len, dy = Math.sin(a) * len;
        ctx.strokeStyle = `rgba(230, 248, 255, ${0.95 * fade})`;
        ctx.shadowColor = 'rgba(120, 210, 255, 1)';
        ctx.shadowBlur = 18;
        ctx.lineWidth = Math.max(2, at.s * 0.08) * fade;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(at.x - dx, at.y - dy);
        ctx.lineTo(at.x - dx + 2 * dx * grow, at.y - dy + 2 * dy * grow);
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    },
  },
});

// Secousse de la carte pour les effets qui en ont une : 'shake' (courte) ou 'quake' (longue).
export function shake(kind, node) {
  const mode = RECIPES[kind]?.shake;
  if (!mode || !node) return;
  node.classList.remove('shake', 'quake');
  void node.offsetWidth;
  node.classList.add(mode === true ? 'shake' : mode);
  setTimeout(() => node.classList.remove('shake', 'quake'), mode === 'quake' ? 1700 : 600);
}
