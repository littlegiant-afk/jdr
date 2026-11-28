// Le plateau : affiche la carte, le brouillard, la vision, les tokens, les notes et les pings,
// et gère le zoom / déplacement à la souris (molette, glisser) et au doigt (pincer, glisser).
// Toutes les positions sont en pixels de l'image de la carte.

import { el, svg, throttle, portraitUrl, POSTURES, stateLook } from './common.js';
import { FogArea } from './fog.js';
import { Walls, blocksMove, blocksSight, isOpening, reachThrough, wallMargin } from './sight.js';
import { DECOR, DecorLayer } from './decor.js';
import { Ambiance } from './ambiance.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export function strokePath(points) {
  const [first, ...rest] = points;
  // Un trait d'un seul point est dessiné comme un rond (grâce à stroke-linecap: round).
  const tail = rest.length ? rest : [first];
  return `M${first[0]} ${first[1]}` + tail.map(([x, y]) => ` L${x} ${y}`).join('');
}

function initials(name) {
  return (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
}

// Icônes de porte (24 × 24), fermée et ouverte.
const DOOR_CLOSED = '<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="18" rx="1.5" class="panel"/><circle cx="15" cy="12.5" r="1.3" class="knob"/></svg>';
const DOOR_OPEN = '<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="18" rx="1.5" class="frame"/><path d="M6 3 L13 5.5 L13 23 L6 21 Z" class="panel"/></svg>';

// Fondu au bord de la vue : la couche i (1..N) va jusqu'à i/N de la zone qui s'estompe, et
// gomme avec cette opacité. Calculé pour que le noir remonte à peu près linéairement.
const FADE_ALPHAS = (() => {
  const n = 8;
  const dark = j => (j - 0.5) / n; // noir voulu dans la bande j (1 = juste après la zone nette)
  return Array.from({ length: n }, (_, i) => 1 - dark(i + 1) / (i + 1 < n ? dark(i + 2) : 1));
})();

export class Board {
  /**
   * options :
   *   gm            vue MJ : brouillard translucide, tokens cachés et notes visibles
   *   canDrag(t)    ce token peut-il être déplacé depuis cet écran ?
   *   isMine(t)     token à mettre en valeur (le perso du joueur)
   *   blockFog      les tokens déplacés ici s'arrêtent au bord du brouillard, et devant les murs
   *                 si la vision est active sur la carte
   *   lite          téléphone : décors et météo avec bien moins de particules
   *   limit(t)      cercle où le token peut aller ({ x, y, r } en pixels de la carte : son tour de jeu), ou null
   *   onMove(kind, id, x, y, final)   un token ou une note a été déplacé
   *   onSelect(kind, id, pt, event)   clic sur un token, une note, une icône de porte (kind = 'door'),
   *                                   ou le fond (kind = null) ; pt = point cliqué sur la carte
   *   onMapLoaded()                   l'image de la carte vient d'être chargée
   * Outil du MJ (board.tool) : down/move/up(pt, event), hover(pt, event) quand la souris passe
   * sans bouton enfoncé, et onView() appelé à chaque zoom ou déplacement.
   * board.viewers : ids des persos dont on affiche la vision, si elle est active sur la carte : le sien
   * sur un téléphone, tous sur la TV, celui (ou ceux) de « Voir comme » chez le MJ.
   */
  constructor(viewport, options = {}) {
    this.viewport = viewport;
    this.opt = options;
    this.tool = null; // outil du MJ : { down(pt), move(pt), up(pt) }
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this.size = null; // { w, h } de l'image chargée
    this.mapName = null;
    this.grid = { size: 70 };
    this.characters = {};
    this.npcs = {}; // fiches des PNJ (écran MJ seulement)
    this.tokens = {};
    this.notes = {};
    this.decors = {}; // décors animés de la carte (voir decor.js)
    this.fogArea = null; // zones révélées, si le brouillard est actif
    this.vision = false; // murs et vision actifs sur cette carte
    this.wallList = [];
    this.sightWalls = new Walls(); // murs pleins et portes fermées
    this.moveWalls = new Walls(); // en plus, les fenêtres
    this.openings = new Walls(); // portes ouvertes, fenêtres et seuils : la vue au-delà est réduite
    this.viewers = [];
    this.sightFrame = 0;
    this.anim = 0; // animation de la vue en cours (cadrage de la TV)
    // Zone du canvas de vision gommée à la dernière image (en pixels du canvas), pour ne repeindre
    // en noir que celle-là : null si tout est noir, 'all' s'il faut tout repeindre.
    this.sightDirty = 'all';
    this.sent = null; // dernière position envoyée au serveur pour le token déplacé
    this.elements = new Map(); // "token:<id>" ou "note:<id>" -> élément
    this.selected = null;
    this.dragKey = null;
    this.pointers = new Map();
    this.pinch = null;
    this.emitMove = throttle((kind, id, x, y) => {
      this.sent = { key: `${kind}:${id}`, x, y };
      this.opt.onMove?.(kind, id, x, y, false);
    }, 50);

    this.world = el('div', 'world', viewport);
    this.world.hidden = true;
    this.img = el('img', 'map-image', this.world);
    this.img.draggable = false;
    this.decorLayer = new DecorLayer(this, { lite: !!options.lite }); // juste au-dessus de l'image
    // Cercle de déplacement du perso qui a la main, sous les tokens.
    this.rangeEl = el('div', 'move-range');
    this.rangeEl.hidden = true;
    this.decorLayer.canvas.after(this.rangeEl);

    // Les PNJ/monstres sont sous le brouillard, les persos des joueurs au-dessus :
    // un joueur voit toujours son token, mais pas un monstre resté dans le noir.
    this.npcLayer = el('div', 'layer', this.world);
    // Icônes des portes. Sur un téléphone, seules celles que son perso voit sont affichées
    // (voir renderSight). Le MJ les voit toutes, au-dessus de tout le reste.
    this.doorLayer = el('div', 'layer doors');
    this.doorEls = new Map(); // id de la porte -> élément
    this.fogSvg = svg('svg', { class: 'layer fog' }, this.world);
    const fogDefs = svg('defs', {}, this.fogSvg);
    this.fogMask = svg('mask', { id: 'fog-mask', maskUnits: 'userSpaceOnUse' }, fogDefs);
    svg('rect', { width: '100%', height: '100%', class: 'fog-fill', mask: 'url(#fog-mask)' }, this.fogSvg);
    this.fogSvg.style.opacity = options.gm ? 0.55 : 1;
    // Vision : tout ce que le perso ne voit pas est noirci. Canvas en résolution réduite,
    // agrandi par le navigateur (ce qui adoucit les bords au passage).
    this.sightCanvas = el('canvas', 'layer sight', this.world);
    this.sightCanvas.hidden = true;
    this.sightCanvas.style.opacity = options.gm ? 0.7 : 1;
    if (!options.gm) this.world.append(this.doorLayer);
    this.pcLayer = el('div', 'layer', this.world);
    this.noteLayer = el('div', 'layer', this.world);
    this.wallSvg = options.gm ? svg('svg', { class: 'layer walls' }, this.world) : null; // murs, vus par le MJ seulement
    this.wallEls = new Map(); // id du mur -> élément
    if (options.gm) this.world.append(this.doorLayer);
    this.overlay = svg('svg', { class: 'layer' }, this.world); // aperçus des outils du MJ
    this.pingLayer = el('div', 'layer', this.world);
    // Lumière et météo, par-dessus la carte (atténuées chez le MJ, pour qu'il voie bien sa carte).
    this.ambiance = new Ambiance(viewport, { lite: !!options.lite, soft: !!options.gm });

    viewport.addEventListener('pointerdown', e => this.onDown(e));
    viewport.addEventListener('pointermove', e => this.onPointerMove(e));
    viewport.addEventListener('pointerup', e => this.onUp(e, false));
    viewport.addEventListener('pointercancel', e => this.onUp(e, true));
    viewport.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    viewport.addEventListener('contextmenu', e => e.preventDefault());
    viewport.addEventListener('dblclick', e => {
      if (!this.tool && !e.target.closest('.token, .note, .decor')) this.fit();
    });
  }

  // Contenu

  setMap(name) {
    if (name === this.mapName) return;
    this.mapName = name;
    this.size = null;
    this.world.hidden = true;
    if (!name) {
      this.ambiance.set(null);
      this.decorLayer.set({});
      return;
    }
    this.img.onload = () => {
      if (this.mapName !== name) return;
      const w = this.img.naturalWidth, h = this.img.naturalHeight;
      this.size = { w, h };
      this.world.style.width = `${w}px`;
      this.world.style.height = `${h}px`;
      for (const layer of [this.fogSvg, this.overlay, this.wallSvg]) layer?.setAttribute('viewBox', `0 0 ${w} ${h}`);
      const k = Math.min(1, 2048 / Math.max(w, h));
      this.sightCanvas.width = Math.round(w * k);
      this.sightCanvas.height = Math.round(h * k);
      this.sightDirty = 'all';
      Object.entries({ x: 0, y: 0, width: w, height: h }).forEach(([k, v]) => this.fogMask.setAttribute(k, v));
      this.world.hidden = false;
      this.fit();
      this.renderSight();
      this.opt.onMapLoaded?.();
    };
    this.img.src = `/maps/${encodeURIComponent(name)}`;
  }

  update({ grid, fog, tokens = {}, notes = {}, characters = {}, npcs = {}, vision = false, walls = [], decor = {}, ambiance = null }) {
    this.grid = grid;
    this.decors = decor;
    this.decorLayer.set(decor);
    this.ambiance.set(ambiance);
    this.characters = characters;
    this.npcs = npcs;
    this.tokens = tokens;
    this.notes = this.opt.gm ? notes : {};
    this.vision = !!vision;
    if (walls !== this.wallList) {
      this.wallList = walls;
      this.sightWalls = new Walls(walls, blocksSight);
      this.moveWalls = new Walls(walls, blocksMove);
      this.openings = new Walls(walls, isOpening);
    }
    this.renderFog(fog);
    this.renderItems();
    this.renderWalls();
    this.requestSight();
  }

  moveRemote(id, x, y) {
    const key = `token:${id}`;
    const token = this.tokens[id];
    if (!token || this.dragKey === key) return;
    token.x = x;
    token.y = y;
    this.place(this.elements.get(key), x, y);
    if (this.watches(token)) this.requestSight();
  }

  // Ce token est-il un des persos dont on affiche la vision ?
  watches(token) {
    return !!token.character_id && this.viewers.includes(token.character_id);
  }

  select(key) {
    this.elements.get(this.selected)?.classList.remove('selected');
    this.wallEls.get(this.selected?.slice(5))?.classList.remove('selected');
    this.selected = key;
    this.elements.get(key)?.classList.add('selected');
    if (key?.startsWith('wall:')) this.wallEls.get(key.slice(5))?.classList.add('selected');
  }

  item(key) {
    const [kind, id] = key.split(':');
    if (kind === 'wall') return this.wallList.find(w => w.id === id);
    if (kind === 'decor') return this.decors[id];
    return kind === 'token' ? this.tokens[id] : this.notes[id];
  }

  // Mur le plus proche du point, à moins de `range` pixels de l'image (ou null).
  wallAt(pt, range) {
    let best = null, bestD = range * range;
    for (const w of this.wallList) {
      for (let i = 1; i < w.points.length; i++) {
        const [ax, ay] = w.points[i - 1], [bx, by] = w.points[i];
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        const t = len2 ? clamp(((pt.x - ax) * dx + (pt.y - ay) * dy) / len2, 0, 1) : 0;
        const d = (ax + t * dx - pt.x) ** 2 + (ay + t * dy - pt.y) ** 2;
        if (d <= bestD) {
          bestD = d;
          best = w;
        }
      }
    }
    return best;
  }

  blockWalls() {
    return !!this.opt.blockFog && this.vision && !this.moveWalls.empty;
  }

  // Fiche qui donne son nom, son portrait et ses barres au token : celle du perso, celle d'un PNJ
  // unique (chez le MJ), ou le token lui-même (PNJ générique, token libre).
  owner(token) {
    const c = token.character_id && this.characters[token.character_id];
    if (c) return c;
    const npc = token.npc_id && this.npcs[token.npc_id];
    return npc?.unique ? npc : token;
  }

  // Position la plus proche de (x, y) que le token peut atteindre depuis sa place actuelle
  // sans traverser de mur ni que son centre entre dans le brouillard.
  constrain(token, x, y) {
    const limit = this.opt.limit?.(token);
    if (!this.opt.blockFog && !limit) return { x, y };
    const half = token.size * this.grid.size / 2;
    const ax = token.x + half, ay = token.y + half;
    let pt = { x: x + half, y: y + half };
    // Son tour : il reste dans son cercle de déplacement (comme within_turn dans server.py).
    if (limit) {
      const dx = pt.x - limit.x, dy = pt.y - limit.y, d = Math.hypot(dx, dy);
      if (d > limit.r) pt = { x: limit.x + dx * limit.r / d, y: limit.y + dy * limit.r / d };
    }
    if (this.blockWalls()) pt = this.moveWalls.stop(ax, ay, pt.x, pt.y, wallMargin(this.grid.size)) ?? pt;
    if (this.opt.blockFog && this.fogArea) pt = this.fogArea.walk(ax, ay, pt.x, pt.y, Math.max(2, this.grid.size / 10));
    if (pt.x === x + half && pt.y === y + half) return { x, y }; // arrivé au bout, sans arrondi
    return { x: pt.x - half, y: pt.y - half };
  }

  // Rendu

  renderFog(fog) {
    const on = !!fog?.enabled;
    this.fogArea = on ? new FogArea(fog) : null;
    this.fogSvg.style.display = on ? '' : 'none';
    if (!on) return;
    // Masque : blanc = brouillard, noir = zone révélée. Les opérations s'empilent dans l'ordre.
    this.fogMask.replaceChildren();
    svg('rect', { width: '100%', height: '100%', fill: fog.base === 'hidden' ? '#fff' : '#000' }, this.fogMask);
    for (const op of fog.ops) this.drawFogOp(op, this.fogMask);
  }

  drawFogOp(op, parent, color = op.mode === 'reveal' ? '#000' : '#fff') {
    if (op.shape === 'rect') {
      return svg('rect', { x: op.x, y: op.y, width: op.w, height: op.h, fill: color }, parent);
    }
    if (op.shape === 'poly') {
      return svg('polygon', { points: op.points.map(p => p.join(',')).join(' '), fill: color }, parent);
    }
    if (op.shape === 'circle') {
      return svg('circle', { cx: op.cx, cy: op.cy, r: op.r, fill: color }, parent);
    }
    return svg('path', {
      d: strokePath(op.points), fill: 'none', stroke: color, 'stroke-width': op.r * 2,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }, parent);
  }

  // Murs (écran MJ) : une ligne brisée par mur, en pointillés si la vision est coupée.
  // Icônes des portes : chez le MJ toujours, sur un téléphone quand la vision est active.
  renderWalls() {
    const doors = this.opt.gm || this.vision ? this.wallList.filter(w => w.kind === 'door') : [];
    this.renderDoors(doors);
    if (!this.wallSvg) return;
    this.wallSvg.classList.toggle('off', !this.vision);
    const seen = new Set();
    for (const w of this.wallList) {
      seen.add(w.id);
      let node = this.wallEls.get(w.id);
      if (!node) {
        node = svg('polyline', {}, this.wallSvg);
        this.wallEls.set(w.id, node);
      }
      node.setAttribute('class', `wall ${w.kind ?? 'wall'}${w.open ? ' open' : ''}${w.locked ? ' locked' : ''}`);
      node.setAttribute('points', w.points.map(p => p.join(',')).join(' '));
      node.classList.toggle('selected', this.selected === `wall:${w.id}`);
    }
    for (const [id, node] of this.wallEls) {
      if (!seen.has(id)) {
        node.remove();
        this.wallEls.delete(id);
      }
    }
  }

  // Téléphone et TV : n'affiche que les icônes des portes qu'au moins un des persos `eyes`
  // ({ cx, cy, radius }) voit. On teste un point juste devant le milieu de la porte, du côté du
  // perso (une porte fermée bloque sa propre vue).
  showSeenDoors(eyes) {
    for (const [id, node] of this.doorEls) {
      const door = this.wallList.find(w => w.id === id);
      const [[ax, ay], [bx, by]] = door.points;
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      node.hidden = !eyes.some(({ cx, cy, radius }) => {
        const d = Math.hypot(cx - mx, cy - my);
        const step = d ? Math.min(d, this.grid.size * 0.1) / d : 0;
        return this.sees(cx, cy, mx + (cx - mx) * step, my + (cy - my) * step, radius);
      });
    }
  }

  // Le point (px, py) est-il dans la vue d'un perso placé en (cx, cy) ? Même règle que
  // Game.sees dans server.py : pas de mur entre les deux, révélé par le brouillard, et assez près
  // compte tenu des ouvertures traversées.
  sees(cx, cy, px, py, radius) {
    const d = Math.hypot(px - cx, py - cy);
    if (d > radius) return false;
    if (this.fogArea && !this.fogArea.isRevealed(px, py)) return false;
    if (this.sightWalls.hit(cx, cy, px, py) !== null) return false;
    return d <= reachThrough(radius, this.openings.crossings(cx, cy, px, py).map(t => t * d)).reach;
  }

  renderDoors(doors) {
    const seen = new Set();
    const size = this.grid.size * 0.45;
    for (const d of doors) {
      seen.add(d.id);
      let node = this.doorEls.get(d.id);
      if (!node) {
        node = el('div', 'door', this.doorLayer);
        node.dataset.key = `door:${d.id}`;
        this.doorEls.set(d.id, node);
      }
      const [[ax, ay], [bx, by]] = d.points;
      node.style.width = node.style.height = `${size}px`;
      node.style.left = `${(ax + bx) / 2 - size / 2}px`;
      node.style.top = `${(ay + by) / 2 - size / 2}px`;
      const look = `${d.open ? 'open' : 'closed'}`;
      if (node.dataset.look !== look) {
        node.dataset.look = look;
        node.innerHTML = d.open ? DOOR_OPEN : DOOR_CLOSED;
      }
      node.classList.toggle('open', !!d.open);
      node.classList.toggle('locked', !!this.opt.gm && !!d.locked);
      node.title = this.opt.gm
        ? `Porte ${d.open ? 'ouverte' : 'fermée'}${d.locked ? ', verrouillée' : ''} : clic pour ${d.open ? 'fermer' : 'ouvrir'}`
        : '';
    }
    for (const [id, node] of this.doorEls) {
      if (!seen.has(id)) {
        node.remove();
        this.doorEls.delete(id);
      }
    }
  }

  // Vision : redessinée au plus une fois par image affichée.
  requestSight() {
    if (this.sightFrame) return;
    this.sightFrame = requestAnimationFrame(() => {
      this.sightFrame = 0;
      this.renderSight();
    });
  }

  renderSight() {
    const canvas = this.sightCanvas;
    const on = this.vision && this.viewers.length > 0 && !!this.size;
    canvas.hidden = !on;
    if (!on) {
      this.sightDirty = 'all';
      return;
    }
    const ctx = canvas.getContext('2d');
    const k = canvas.width / this.size.w;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#08080c';
    if (this.sightDirty === 'all') ctx.fillRect(0, 0, canvas.width, canvas.height);
    else if (this.sightDirty) ctx.fillRect(...this.sightDirty);
    this.sightDirty = null;

    // Persos qui regardent et qui sont sur la carte (un perso absent ne voit rien).
    const eyes = Object.values(this.tokens).filter(t => this.watches(t) && !t.hidden).map(t => {
      const half = t.size * this.grid.size / 2;
      const cases = this.characters[t.character_id]?.vision ?? 0;
      return { cx: t.x + half, cy: t.y + half, radius: cases > 0 ? cases * this.grid.size : Infinity };
    });
    if (!this.opt.gm) this.showSeenDoors(eyes);
    if (!eyes.length) return;

    // On « gomme » la zone visible de chaque perso : d'abord la partie nette, puis des couches
    // de plus en plus larges et de plus en plus légères, pour que la vue s'estompe jusqu'à sa portée.
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    let box = null; // zone gommée (x0, y0, x1, y1), ou 'all' : ce qu'il faudra repeindre la prochaine fois
    for (const { cx, cy, radius } of eyes) {
      const rays = this.sightWalls.rays(cx, cy, radius, this.size.w, this.size.h, this.openings);
      if (rays.length < 3) continue;
      const layers = Number.isFinite(radius) ? FADE_ALPHAS : [];
      for (let i = 0; i <= layers.length; i++) {
        const f = i / Math.max(1, layers.length);
        ctx.globalAlpha = i ? layers[i - 1] : 1;
        ctx.beginPath();
        for (const r of rays) {
          const d = Math.min(r.hit, r.clear + (r.reach - r.clear) * f);
          ctx.lineTo(cx + r.dx * d, cy + r.dy * d);
        }
        ctx.closePath();
        ctx.fill();
      }
      // Avec un rayon, la vue tient dans un carré autour du perso. Sans rayon, elle peut aller partout.
      if (!Number.isFinite(radius) || box === 'all') box = 'all';
      else {
        const b = [cx - radius, cy - radius, cx + radius, cy + radius];
        box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b;
      }
    }
    ctx.globalAlpha = 1;
    this.sightDirty = !box || box === 'all' ? box
      : [Math.floor(box[0] * k) - 2, Math.floor(box[1] * k) - 2, Math.ceil((box[2] - box[0]) * k) + 4, Math.ceil((box[3] - box[1]) * k) + 4];
  }

  renderItems() {
    const seen = new Set();
    for (const t of Object.values(this.tokens)) {
      const key = `token:${t.id}`;
      seen.add(key);
      this.renderToken(key, t);
    }
    for (const n of Object.values(this.notes)) {
      const key = `note:${n.id}`;
      seen.add(key);
      this.renderNote(key, n);
    }
    // Poignées des décors : chez le MJ seulement, pour les sélectionner et les déplacer.
    for (const d of this.opt.gm ? Object.values(this.decors) : []) {
      const key = `decor:${d.id}`;
      seen.add(key);
      this.renderDecorHandle(key, d);
    }
    for (const [key, node] of this.elements) {
      if (!seen.has(key)) {
        node.remove();
        this.elements.delete(key);
      }
    }
  }

  element(key, className, build) {
    let node = this.elements.get(key);
    if (!node) {
      node = el('div', className);
      node.dataset.key = key;
      build(node);
      this.elements.set(key, node);
    }
    node.classList.toggle('selected', this.selected === key);
    return node;
  }

  renderToken(key, t) {
    // Enfants : visage, barres, posture, avantage, désavantage, état, nom (le nom doit rester le dernier).
    const node = this.element(key, 'token', n => {
      el('div', 'face', n); el('div', 'bars', n); el('div', 'posture', n);
      Object.assign(el('div', 'mod adv', n), { textContent: '✚', title: 'Avantage : +10 % sur un jet', hidden: true });
      Object.assign(el('div', 'mod dis', n), { textContent: '▬', title: 'Désavantage : −10 % sur un jet', hidden: true });
      Object.assign(el('div', 'state', n), { hidden: true });
      el('div', 'label', n);
    });
    // Au-dessus de l'obscurité : les persos dont on suit la vision (tous si on n'en suit aucune).
    // Les autres (monstres, coéquipiers d'un joueur) passent dessous, comme dans la réalité.
    const layer = t.character_id && (!this.viewers.length || this.watches(t)) ? this.pcLayer : this.npcLayer;
    if (node.parentNode !== layer) layer.append(node);
    const px = t.size * this.grid.size;
    node.style.width = node.style.height = `${px}px`;
    node.style.setProperty('--s', px);
    if (this.dragKey === key) {
      // Le token est en train d'être déplacé ici : on garde la position locale.
      const local = node.dataset;
      t.x = +local.x;
      t.y = +local.y;
    } else {
      this.place(node, t.x, t.y);
    }
    const { name, portrait } = this.owner(t);
    const face = node.firstChild;
    const bg = portrait ? `url("${portraitUrl(portrait)}")` : '';
    if (face.dataset.bg !== bg) {
      face.dataset.bg = bg;
      face.style.backgroundImage = bg;
    }
    face.textContent = portrait ? '' : initials(name);
    node.lastChild.textContent = name;
    node.lastChild.hidden = !name;
    this.renderBars(node.children[1], t);
    this.renderPosture(node.children[2], t);
    const owner = this.owner(t);
    this.renderMod(node.children[3], !!owner.advantage);
    this.renderMod(node.children[4], !!owner.disadvantage);
    // État du perso (Tempête, Lame...), en haut à droite.
    const badge = node.children[5];
    badge.hidden = !owner.state;
    if (owner.state) {
      const look = stateLook(owner.state);
      badge.textContent = look.icon;
      badge.title = owner.state;
      badge.style.setProperty('--c', look.color);
    }
    node.classList.toggle('hidden-token', !!t.hidden);
    // PV (ceux d'un perso, ou d'un PNJ chez le MJ) : à terre, ou en danger (25 % ou moins).
    const life = this.owner(t);
    const down = life.hp_max > 0 && life.hp <= 0;
    node.classList.toggle('down', down);
    node.classList.toggle('danger', !down && life.hp_max > 0 && life.hp / life.hp_max <= 0.25);
    node.classList.toggle('pc', !!t.character_id);
    node.classList.toggle('mine', !!this.opt.isMine?.(t));
    node.classList.toggle('draggable', !!this.opt.canDrag?.(t));
  }

  // Barres de PV / psy (seulement celles que le MJ a définies). Celles des PNJ n'arrivent que
  // chez le MJ : le serveur ne les envoie jamais aux joueurs.
  renderBars(bars, t) {
    const c = this.owner(t);
    const stats = ['hp', 'psy'].filter(k => c[`${k}_max`] > 0).map(k => [k, c[k] / c[`${k}_max`]]);
    const signature = JSON.stringify(stats);
    if (bars.dataset.v === signature) return;
    bars.dataset.v = signature;
    bars.replaceChildren();
    for (const [k, ratio] of stats) {
      const fill = el('i', '', el('span', k, bars));
      fill.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    }
  }

  // Posture : celle de la fiche du perso ou du PNJ unique, sinon celle du token. Chez le MJ, une
  // posture que les joueurs ne voient pas est affichée en pointillés.
  renderPosture(badge, t) {
    const owner = this.owner(t);
    const posture = POSTURES[owner.posture];
    badge.hidden = !posture;
    if (!posture) return;
    badge.textContent = posture.icon;
    badge.title = `${posture.label} : ${posture.effect}`;
    badge.className = `posture ${owner.posture}`;
    badge.classList.toggle('secret', !t.character_id && owner.posture_visible === false);
  }

  // Pastille d'avantage ou de désavantage (persos seulement). Elle apparaît en « pop » quand le
  // perso la gagne et éclate quand elle est utilisée ; rien n'est animé au premier affichage.
  renderMod(badge, on) {
    const was = badge.dataset.on;
    badge.dataset.on = on ? '1' : '';
    if (was === undefined) {
      badge.hidden = !on;
      return;
    }
    if (on === (was === '1')) return;
    clearTimeout(badge.timer);
    badge.classList.remove('pop', 'burst');
    void badge.offsetWidth; // relance l'animation même si la même classe revient
    badge.hidden = false;
    badge.classList.add(on ? 'pop' : 'burst');
    // Classe retirée après l'animation : sinon elle rejouerait quand le token change de calque.
    badge.timer = setTimeout(() => { badge.hidden = !on; badge.classList.remove('pop', 'burst'); }, 700);
  }

  renderDecorHandle(key, d) {
    const node = this.element(key, 'decor', () => {});
    this.noteLayer.append(node);
    node.style.setProperty('--u', this.grid.size);
    if (this.dragKey !== key) this.place(node, d.x, d.y);
    node.textContent = DECOR[d.kind]?.icon ?? '?';
    node.title = `${DECOR[d.kind]?.label ?? d.kind}${d.hidden ? ' (caché aux joueurs)' : ''}`;
    node.classList.toggle('hidden-decor', !!d.hidden);
  }

  renderNote(key, n) {
    const node = this.element(key, 'note', node => { el('div', 'pin', node); el('div', 'note-text', node); });
    this.noteLayer.append(node);
    node.style.setProperty('--u', this.grid.size);
    if (this.dragKey !== key) this.place(node, n.x, n.y);
    node.lastChild.textContent = n.text;
    node.lastChild.hidden = !n.text;
  }

  place(node, x, y) {
    if (!node) return;
    node.dataset.x = x;
    node.dataset.y = y;
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
  }

  // Vue (zoom / déplacement)

  rect() {
    return this.viewport.getBoundingClientRect();
  }

  apply() {
    this.world.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
    this.pingLayer.style.setProperty('--z', 1 / this.scale);
    this.tool?.onView?.(); // les poignées des outils gardent la même taille à l'écran
  }

  fitScale() {
    const r = this.rect();
    return Math.min(r.width / this.size.w, r.height / this.size.h);
  }

  fit(animate = false) {
    if (!this.size) return;
    this.frame({ x0: 0, y0: 0, x1: this.size.w, y1: this.size.h }, animate);
  }

  // Cadre la zone (en pixels de l'image) au centre de l'écran. Avec `animate`, la vue y glisse
  // en douceur (cadrage automatique de la TV).
  frame({ x0, y0, x1, y1 }, animate = false) {
    if (!this.size) return;
    const r = this.rect();
    const scale = Math.min(r.width / Math.max(1, x1 - x0), r.height / Math.max(1, y1 - y0));
    const to = { scale, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    cancelAnimationFrame(this.anim);
    this.anim = 0;
    const show = ({ scale, cx, cy }) => {
      this.scale = scale;
      this.tx = r.width / 2 - cx * scale;
      this.ty = r.height / 2 - cy * scale;
      this.apply();
    };
    if (!animate) return show(to);
    const from = { scale: this.scale, ...this.viewCenter() };
    from.cx = from.x;
    from.cy = from.y;
    const start = performance.now(), duration = 900;
    const step = now => {
      const t = Math.min(1, (now - start) / duration);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; // accélère puis ralentit
      show({
        scale: from.scale * (to.scale / from.scale) ** e, // zoom géométrique : paraît régulier
        cx: from.cx + (to.cx - from.cx) * e,
        cy: from.cy + (to.cy - from.cy) * e,
      });
      this.anim = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.anim = requestAnimationFrame(step);
  }

  // Position à l'écran (pixels de la fenêtre) du centre du token d'un perso, et son rayon, ou null
  // s'il n'est pas sur la carte affichée. Sert aux effets des dons sur la TV.
  screenPos(characterId) {
    const t = Object.values(this.tokens).find(t => t.character_id === characterId && !t.hidden);
    if (!t || !this.grid || !this.size) return null;
    const r = this.rect();
    const half = t.size * this.grid.size / 2;
    return { x: r.left + this.tx + (t.x + half) * this.scale, y: r.top + this.ty + (t.y + half) * this.scale, r: half * this.scale };
  }

  // Cercle de déplacement du perso qui a la main : { x, y, r } en pixels de la carte, sa couleur et
  // son nom ; null pour l'effacer.
  setRange(range) {
    const node = this.rangeEl;
    node.hidden = !range;
    if (!range) return;
    Object.assign(node.style, { left: `${range.x - range.r}px`, top: `${range.y - range.r}px`, width: `${2 * range.r}px`, height: `${2 * range.r}px` });
    node.style.setProperty('--c', range.color);
    node.style.setProperty('--u', this.grid.size);
  }

  // Point de la carte à l'écran (pixels de la fenêtre), avec le rayon d'une demi-case : sert aux
  // effets ponctuels du MJ (explosion...).
  screenPoint(x, y) {
    if (!this.size) return null;
    const r = this.rect();
    return { x: r.left + this.tx + x * this.scale, y: r.top + this.ty + y * this.scale, r: this.grid.size * this.scale / 2 };
  }

  // Zone de l'image visible à l'écran.
  visibleBox() {
    const r = this.rect();
    return { x0: -this.tx / this.scale, y0: -this.ty / this.scale, x1: (r.width - this.tx) / this.scale, y1: (r.height - this.ty) / this.scale };
  }

  // Signale un endroit de la carte : des cercles qui pulsent quelques secondes, de la même
  // taille à l'écran quel que soit le zoom.
  ping(x, y, color, label = '') {
    const node = el('div', 'ping', this.pingLayer);
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.setProperty('--c', color);
    el('i', '', node);
    el('i', '', node);
    el('b', '', node);
    if (label) el('span', '', node).textContent = label;
    setTimeout(() => node.remove(), 3200);
  }

  // Zoome de façon à ce que le point (ix, iy) de l'image reste sous (cx, cy) à l'écran.
  zoomAround(ix, iy, cx, cy, scale) {
    cancelAnimationFrame(this.anim);
    const r = this.rect();
    this.scale = clamp(scale, this.fitScale() * 0.3, 8);
    this.tx = cx - r.left - ix * this.scale;
    this.ty = cy - r.top - iy * this.scale;
    this.apply();
  }

  // Centre la vue sur un point, en zoomant assez pour voir quelques cases autour.
  focus(x, y) {
    if (!this.size) return;
    const r = this.rect();
    this.scale = Math.max(this.scale, Math.min(r.width, r.height) / (8 * this.grid.size));
    this.tx = r.width / 2 - x * this.scale;
    this.ty = r.height / 2 - y * this.scale;
    this.apply();
  }

  toImage(e) {
    const r = this.rect();
    return { x: (e.clientX - r.left - this.tx) / this.scale, y: (e.clientY - r.top - this.ty) / this.scale };
  }

  viewCenter() {
    const r = this.rect();
    return { x: (r.width / 2 - this.tx) / this.scale, y: (r.height / 2 - this.ty) / this.scale };
  }

  // Souris et doigts

  onWheel(e) {
    e.preventDefault();
    if (!this.size) return;
    const pt = this.toImage(e);
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
    this.zoomAround(pt.x, pt.y, e.clientX, e.clientY, this.scale * factor);
  }

  onDown(e) {
    if (!this.size) return;
    cancelAnimationFrame(this.anim); // on reprend la main sur un cadrage en cours
    this.viewport.setPointerCapture(e.pointerId);
    const p = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, button: e.button, mode: 'pan', moved: false };
    this.pointers.set(e.pointerId, p);

    if (this.pointers.size > 1) {
      const others = [...this.pointers.values()].filter(q => q !== p);
      const other = others[0];
      if (others.length === 1 && other.mode === 'pan') {
        const a = other, b = p;
        a.mode = b.mode = 'pinch';
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        this.pinch = { a, b, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, scale: this.scale, anchor: this.toImage({ clientX: mid.x, clientY: mid.y }) };
      } else {
        p.mode = 'ignore';
      }
      return;
    }

    // Un outil actif (brouillard, note) a la priorité sur les tokens.
    const target = e.button === 0 && e.target.closest('.token, .note, .decor, .door');
    if (this.tool && e.button === 0) {
      p.mode = 'tool';
      this.tool.down(this.toImage(e), e);
    } else if (target) {
      p.key = target.dataset.key;
      const item = p.key.startsWith('door:') ? null : this.item(p.key); // une porte se touche, ne se déplace pas
      const draggable = item && (p.key.startsWith('note:') || p.key.startsWith('decor:') ? this.opt.gm : this.opt.canDrag?.(item));
      if (item && draggable) {
        p.mode = 'drag';
        p.start = { x: item.x, y: item.y };
        this.sent = { key: p.key, x: item.x, y: item.y };
      }
    }
  }

  onPointerMove(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (!this.pointers.size && this.size) this.tool?.hover?.(this.toImage(e), e);
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.x0, p.y - p.y0) > 6) p.moved = true;

    if (p.mode === 'pan') {
      this.tx += dx;
      this.ty += dy;
      this.apply();
    } else if (p.mode === 'pinch') {
      const { a, b, dist, scale, anchor } = this.pinch;
      this.zoomAround(anchor.x, anchor.y, (a.x + b.x) / 2, (a.y + b.y) / 2, scale * Math.hypot(a.x - b.x, a.y - b.y) / dist);
    } else if (p.mode === 'tool') {
      this.tool.move(this.toImage(e), e);
    } else if (p.mode === 'drag' && p.moved) {
      const node = this.elements.get(p.key);
      const item = this.item(p.key);
      if (!node || !item) return;
      this.dragKey = p.key;
      node.classList.add('dragging');
      let x = p.start.x + (p.x - p.x0) / this.scale;
      let y = p.start.y + (p.y - p.y0) / this.scale;
      if (p.key.startsWith('token:')) {
        ({ x, y } = this.constrain(item, x, y));
        // Le serveur vérifie chaque trajet en ligne droite depuis la dernière position envoyée :
        // si ce raccourci traverse un mur (en contournant un coin), on envoie d'abord l'étape d'avant.
        const half = item.size * this.grid.size / 2, s = this.sent;
        if (this.blockWalls() && s?.key === p.key && this.moveWalls.hit(s.x + half, s.y + half, x + half, y + half) !== null) {
          this.emitMove.flush();
        }
      }
      item.x = x;
      item.y = y;
      this.place(node, item.x, item.y);
      const [kind, id] = p.key.split(':');
      this.emitMove(kind, id, item.x, item.y);
      if (this.watches(item)) this.requestSight();
    }
  }

  onUp(e, cancelled) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);

    if (p.mode === 'pinch') {
      this.pinch = null;
      // Le doigt restant continue de déplacer la vue, sans compter comme un clic.
      for (const q of this.pointers.values()) Object.assign(q, { mode: 'pan', moved: true });
    } else if (p.mode === 'tool') {
      this.tool.up(this.toImage(e), e);
    } else if (p.mode === 'drag' && this.dragKey === p.key) {
      this.endDrag(p.key);
    } else if (!p.moved && !cancelled && p.button === 0 && (p.mode === 'pan' || p.mode === 'drag')) {
      const [kind, id] = p.key ? p.key.split(':') : [null, null];
      this.opt.onSelect?.(kind, id, this.toImage(e), e);
    }
  }

  endDrag(key) {
    this.emitMove.flush(); // la dernière étape part avant la position finale
    this.dragKey = null;
    const node = this.elements.get(key);
    node?.classList.remove('dragging');
    const item = this.item(key);
    if (!item) return;
    const [kind, id] = key.split(':');
    item.x = Math.round(item.x * 100) / 100;
    item.y = Math.round(item.y * 100) / 100;
    this.place(node, item.x, item.y);
    this.opt.onMove?.(kind, id, item.x, item.y, true);
    if (kind === 'token' && this.watches(item)) this.requestSight();
  }
}
