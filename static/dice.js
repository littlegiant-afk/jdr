// Dés animés : lancés dans un conteneur, ils rebondissent, tournent, puis s'arrêtent sur le résultat.
// Le tirage est fait par le serveur : l'animation ne fait que le montrer.
//  - d100 (jets de %) : deux d10, dizaines et unités ; 100 s'affiche « 00 » + « 0 », comme avec de vrais dés.
//  - d4, d6, d8, d10, d12, d20 : un seul dé, avec sa forme et sa couleur.

const SVG_NS = 'http://www.w3.org/2000/svg';

export const OUTCOMES = {
  crit_success: { text: 'Réussite critique', cls: 'crit-success' },
  success: { text: 'Réussite', cls: 'success' },
  fail: { text: 'Échec', cls: 'fail' },
  crit_fail: { text: 'Échec critique', cls: 'crit-fail' },
};

export const DICE = [4, 6, 8, 10, 12, 20, 100];
export const dieName = sides => sides === 100 ? 'd100 (%)' : `d${sides}`;

export const ROLL_DURATION = 1900; // ms, le temps que les dés roulent

// Faces d'un d100 : dizaines (00, 10... 90) et unités (0... 9).
export function faces(value) {
  const v = value % 100; // 100 -> 00 + 0
  return [String(Math.floor(v / 10) * 10).padStart(2, '0'), String(v % 10)];
}

function svgEl(tag, attrs, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  parent?.append(node);
  return node;
}

// Points d'un polygone régulier de `n` côtés, de rayon `r`, la pointe en haut (décalé de `turn` tours).
function regular(n, r, turn = 0) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n + turn) * 2 * Math.PI - Math.PI / 2;
    return [Math.round(r * Math.cos(a) * 10) / 10, Math.round(r * Math.sin(a) * 10) / 10];
  });
}
const pts = list => list.map(p => p.join(',')).join(' ');

// Chaque dé vu de dessus : sa silhouette, la face du dessus, et les arêtes qui les relient.
const SHAPES = {
  d4: () => {
    const outer = regular(3, 50, 0), top = regular(3, 26, 0);
    return { outer, top, edges: outer.map((p, i) => [...top[i], ...p]), y: 8, size: 26 };
  },
  d6: () => {
    const outer = [[-44, -44], [44, -44], [44, 44], [-44, 44]], top = [[-34, -36], [34, -36], [34, 32], [-34, 32]];
    return { outer, top, edges: outer.map((p, i) => [...top[i], ...p]), y: -2, size: 38 };
  },
  d8: () => {
    // Losange : un octaèdre posé sur une pointe
    const outer = [[0, -50], [40, 0], [0, 50], [-40, 0]], top = [[0, -30], [25, 0], [0, 30], [-25, 0]];
    return { outer, top, edges: outer.map((p, i) => [...top[i], ...p]), y: 2, size: 30 };
  },
  d10: () => ({
    outer: [[0, -48], [46, -8], [40, 18], [0, 46], [-40, 18], [-46, -8]],
    top: [[0, -48], [30, 4], [0, 22], [-30, 4]],
    edges: [[30, 4, 46, -8], [30, 4, 40, 18], [0, 22, 0, 46], [-30, 4, -46, -8], [-30, 4, -40, 18]],
    y: 2, size: 36,
  }),
  d12: () => {
    const outer = regular(10, 49, 0), top = regular(5, 30, 0);
    return { outer, top, edges: top.map((p, i) => [...p, ...outer[2 * i]]), y: 2, size: 30 };
  },
  d20: () => {
    const outer = regular(6, 49, 0), top = regular(3, 31, 0.5);
    return { outer, top, edges: top.flatMap((p, i) => [[...p, ...outer[(2 * i + 2) % 6]], [...p, ...outer[(2 * i + 3) % 6]], [...p, ...outer[(2 * i + 4) % 6]]]), y: 2, size: 26 };
  },
};

// Un dé : `shape` (d4... d20), `cls` (sa couleur).
function makeDie(shape, cls) {
  const geo = SHAPES[shape]();
  const wrap = document.createElement('div');
  wrap.className = `die ${cls}`;
  const shadow = document.createElement('div');
  shadow.className = 'die-shadow';
  wrap.append(shadow);
  const svg = svgEl('svg', { viewBox: '-50 -50 100 100', class: 'die-body' }, wrap);
  svgEl('polygon', { points: pts(geo.outer), class: 'side' }, svg);
  svgEl('polygon', { points: pts(geo.top), class: 'top' }, svg);
  for (const [x1, y1, x2, y2] of geo.edges) svgEl('line', { x1, y1, x2, y2, class: 'edge' }, svg);
  const label = svgEl('text', { x: 0, y: geo.y, class: 'num', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, svg);
  return { wrap, svg, shadow, label, shape, fontSize: geo.size };
}

function setFace(die, text) {
  die.label.textContent = text;
  // 6 et 9 soulignés sur les dés où on pourrait les confondre
  const ambiguous = ['d10', 'd12', 'd20'].includes(die.shape) && (text === '6' || text === '9');
  die.label.style.textDecoration = ambiguous ? 'underline' : '';
  die.label.setAttribute('font-size', text.length > 1 ? die.fontSize * 0.83 : die.fontSize);
}

const ease = t => 1 - (1 - t) ** 3;

// Lance les dés `specs` ({ shape, cls, final, random }) dans `box` (qui doit avoir une taille).
function animate(box, specs) {
  box.replaceChildren();
  const rect = box.getBoundingClientRect();
  const size = Math.min(rect.width / (specs.length > 1 ? 3.2 : 2.2), rect.height * 0.8);
  const dice = specs.map((spec, i) => {
    const die = makeDie(spec.shape, spec.cls);
    die.wrap.style.width = die.wrap.style.height = `${size}px`;
    box.append(die.wrap);
    const side = specs.length === 1 ? (Math.random() < 0.5 ? -1 : 1) : i === 0 ? -1 : 1;
    const offset = specs.length === 1 ? 0 : side * size * 0.62;
    return {
      ...die,
      ...spec,
      // départ : en bas, hors du cadre ; arrivée : au centre (ou de part et d'autre)
      x0: rect.width / 2 + side * rect.width * (0.25 + Math.random() * 0.2),
      y0: rect.height + size * (0.8 + Math.random() * 0.5),
      x1: rect.width / 2 + offset + (Math.random() - 0.5) * size * 0.15,
      y1: rect.height / 2 + (Math.random() - 0.5) * size * 0.2,
      a0: Math.random() * 360,
      spin: side * (540 + Math.random() * 360),
      a1: (Math.random() - 0.5) * 30,
      hops: 3,
      lastHop: -1,
    };
  });
  return new Promise(resolve => {
    const start = performance.now();
    const frame = now => {
      const t = Math.min(1, (now - start) / ROLL_DURATION);
      const e = ease(t);
      for (const d of dice) {
        const x = d.x0 + (d.x1 - d.x0) * e;
        const y = d.y0 + (d.y1 - d.y0) * e;
        const angle = d.a0 + d.spin * e;
        const settle = d.a1 + (angle - d.a1) * (1 - e); // finit presque droit
        // Rebonds : le dé « monte » (plus gros, ombre décalée) puis retombe, de moins en moins haut.
        const phase = t * d.hops;
        const hop = Math.abs(Math.sin(Math.PI * phase)) * (1 - t) ** 1.4;
        const scale = 1 + hop * 0.45;
        d.wrap.style.transform = `translate(${x - size / 2}px, ${y - size / 2}px)`;
        d.svg.style.transform = `translateY(${-hop * size * 0.35}px) rotate(${settle}deg) scale(${scale})`;
        d.shadow.style.transform = `scale(${1 - hop * 0.35})`;
        d.shadow.style.opacity = String(0.55 - hop * 0.3);
        // Une nouvelle face à chaque fois qu'il touche la table ; la dernière est le résultat.
        const hopIndex = Math.floor(phase);
        if (hopIndex !== d.lastHop || (t < 0.5 && Math.random() < 0.25)) {
          d.lastHop = hopIndex;
          setFace(d, hopIndex >= d.hops - 1 ? d.final : d.random());
        }
      }
      if (t < 1) requestAnimationFrame(frame);
      else {
        for (const d of dice) setFace(d, d.final);
        resolve();
      }
    };
    requestAnimationFrame(frame);
  });
}

const randomInt = n => Math.floor(Math.random() * n);

/**
 * Lance les dés d'un jet dans `box` et les arrête sur `value` : deux d10 pour un d100, sinon un
 * seul dé à `sides` faces. Renvoie une promesse résolue quand ils sont arrêtés.
 */
export function rollDice(box, value, sides = 100) {
  if (sides === 100) {
    const final = faces(value);
    return animate(box, [
      { shape: 'd10', cls: 'tens', final: final[0], random: () => String(randomInt(10) * 10).padStart(2, '0') },
      { shape: 'd10', cls: 'units', final: final[1], random: () => String(randomInt(10)) },
    ]);
  }
  return animate(box, [{ shape: `d${sides}`, cls: `d${sides}`, final: String(value), random: () => String(randomInt(sides) + 1) }]);
}
