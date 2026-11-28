// Petits outils partagés par les trois écrans (téléphone, TV, MJ).

export const $ = selector => document.querySelector(selector);

export function el(tag, className, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  parent?.append(node);
  return node;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svg(tag, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent?.append(node);
  return node;
}

// Les portraits des PNJ sont dans le sous-dossier pnj/ : leur nom est « pnj/Gobelin.png ».
const fileUrl = (folder, name) => `/${folder}/${name.split('/').map(encodeURIComponent).join('/')}`;
export const portraitUrl = name => fileUrl('portraits', name);
export const imageUrl = name => fileUrl('images', name);
export const sheetUrl = name => fileUrl('joueurs/fiches', name);

// Nom lisible d'un fichier image : « pnj/Gobelin_archer.png » -> « Gobelin archer ».
export const fileLabel = name => name.split('/').pop().replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();

// Couleur d'un perso (pings, bandeau de la TV), selon sa place dans la liste. Le MJ est en or.
const COLORS = ['#4fc3f7', '#7ddc8a', '#ff8a65', '#c792ff', '#ffd54f', '#f06292', '#4dd0e1', '#aed581'];
export function playerColor(characters, id) {
  if (id === 'gm') return '#e0b44c';
  const i = Object.keys(characters ?? {}).indexOf(id);
  return COLORS[(i < 0 ? 0 : i) % COLORS.length];
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Appelle fn au plus une fois toutes les `ms` millisecondes, avec les derniers arguments.
export function throttle(fn, ms) {
  let last = 0, timer = null, pending = null;
  const throttled = (...args) => {
    pending = args;
    const wait = last + ms - Date.now();
    if (wait <= 0) {
      last = Date.now();
      fn(...pending);
    } else if (!timer) {
      timer = setTimeout(() => { timer = null; last = Date.now(); fn(...pending); }, wait);
    }
  };
  throttled.cancel = () => { clearTimeout(timer); timer = null; };
  // Envoie tout de suite l'appel en attente, s'il y en a un.
  throttled.flush = () => {
    if (!timer) return;
    throttled.cancel();
    last = Date.now();
    fn(...pending);
  };
  return throttled;
}

export function storage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* navigation privée : on se passe de mémoire */ }
  return null;
}

// Connexion WebSocket au serveur, qui se reconnecte toute seule (téléphone en veille, Wi-Fi qui saute).
export function connect(role, onMessage, onStatus) {
  let ws, delay = 500;
  const api = {
    onOpen: null,
    send(msg) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
  };
  function open() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws?role=${role}`);
    ws.onopen = () => { delay = 500; onStatus?.(true); api.onOpen?.(); };
    ws.onmessage = e => onMessage(JSON.parse(e.data));
    ws.onclose = () => {
      onStatus?.(false);
      setTimeout(open, delay);
      delay = Math.min(delay * 2, 5000);
    };
  }
  open();
  return api;
}

// Cercle de déplacement du perso qui a la main, sur la carte `mapName` (pour Board.setRange et
// l'option limit du plateau), ou null.
export function turnRange(turn, mapName, grid, characters) {
  if (!turn || turn.map !== mapName || turn.x == null || !grid) return null;
  return { x: turn.x, y: turn.y, r: turn.radius * grid.size, color: playerColor(characters, turn.character_id), id: turn.character_id };
}

// Postures des persos et des PNJ. Le serveur applique les effets sur les dés (bonus du Focus,
// critiques élargis de l'Offensive) ; le reste est un rappel pour la table.
export const POSTURES = {
  focus: { label: 'Focus', icon: '🌀', effect: '+5 % aux jets · dons à 1 psy de moins' },
  offensive: { label: 'Offensive', icon: '👊', effect: 'Réussite critique de 1 à 10 · dégâts complets' },
  defensive: { label: 'Défensive', icon: '🛡️', effect: 'Peut riposter à une attaque' },
};

// % de réussite et seuil de réussite critique d'un jet selon la posture (comme le serveur).
// `bonus` : +10 (avantage utilisé), -10 (désavantage appliqué), 0 ou leur somme.
export function rollOdds(base, posture, bonus = 0) {
  const target = base == null ? null : Math.max(0, Math.min(100, base + (posture === 'focus' ? 5 : 0) + bonus));
  return { target, crit: posture === 'offensive' ? 10 : 5 };
}

// Détail du calcul des chances, pour l'afficher : « 50 % + 5 % (Focus) + 10 % (avantage) = 65 % ».
export function oddsText(base, posture, { advantage = false, disadvantage = false } = {}) {
  const bonus = (advantage ? 10 : 0) - (disadvantage ? 10 : 0);
  const { target } = rollOdds(base, posture, bonus);
  const parts = [
    posture === 'focus' ? '+5 % Focus' : '',
    advantage ? '+10 % avantage' : '',
    disadvantage ? '−10 % désavantage' : '',
  ].filter(Boolean);
  if (base == null) return parts.length ? `secret (${parts.join(', ')})` : 'secret';
  return parts.length ? `${base} % ${parts.join(' ')} = ${target} %` : `${target} %`;
}

export const SCORES = [['physique', 'Physique'], ['social', 'Social'], ['mental', 'Mental']];

// Calcul du % d'un jet sur une stat : « Physique 75 % + Fracasse-Roc 15 % − 10 % ».
export function rollDetailText(d) {
  if (!d) return '';
  const signed = v => `${v < 0 ? '−' : '+'} ${Math.abs(v)} %`;
  const label = SCORES.find(([k]) => k === d.stat)?.[1] ?? d.stat;
  return [`${label} ${d.value} %`, d.skill ? `${signed(d.bonus)} ${d.skill}` : '', d.state ? `${signed(d.state_bonus)} ${d.state}` : '',
    d.modifier ? signed(d.modifier) : '']
    .filter(Boolean).join(' ');
}

// Coût d'un don ({ psy, hp }) : « X » vaut `amount` ; en posture Focus, un don qui coûte de la psy
// en coûte 1 de moins (1 psy : gratuit ; X psy : X − 1). Même calcul que gift_cost dans server.py.
export function giftCost(gift, posture, amount = null) {
  const resolve = cost => (cost === 'X' ? amount : cost) ?? 0;
  let psy = resolve(gift.cout_psy);
  const hp = resolve(gift.cout_pv);
  if (posture === 'focus' && psy > 0) psy -= 1;
  return { psy, hp };
}

// X maximum pour un don « X psy » : toute sa psy (une de plus en Focus, où il coûte X − 1).
export const giftMaxAmount = (gift, character) =>
  gift.cout_psy === 'X' ? character.psy + (character.posture === 'focus' ? 1 : 0) : 99;

// Effets visuels des dons (le serveur choisit celui de chaque don, voir EFFECTS dans server.py).
export const EFFECTS = {
  feu: { icon: '🔥', color: '#ff7a1a' },
  vent: { icon: '💨', color: '#bfe9ff' },
  fumee: { icon: '🌫️', color: '#9a9aa6' },
  terre: { icon: '🪨', color: '#c09060' },
  soin: { icon: '💚', color: '#5dff8a' },
  foudre: { icon: '⚡', color: '#ffe94d' },
  glace: { icon: '❄️', color: '#9fe3ff' },
  musique: { icon: '🎵', color: '#ffd56b' },
  ombre: { icon: '🌑', color: '#9b6bff' },
  magie: { icon: '✨', color: '#c792ff' },
};

// États d'un perso (Tempête, Lame... décrits par un de ses dons) : icône, couleur et effet sur la TV
// quand il en change. Un état inconnu prend une icône et un effet par défaut.
const STATE_LOOKS = {
  tempete: { icon: '🌪️', color: '#c77dff', effect: 'tempete' },
  lame: { icon: '🗡️', color: '#8fd8ff', effect: 'lame' },
};
const plainName = s => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const stateLook = name => STATE_LOOKS[plainName(name)] ?? { icon: '◆', color: '#e0b44c', effect: 'magie' };

// État actuel d'un perso ({ nom, detail, mods, texte }), ou null.
export const stateOf = c => c?.profile?.etats?.find(s => s.nom === c.state) ?? null;

// Bonus et malus d'un état : « +20 % Social · −10 % Mental ».
export const stateModsText = mods => Object.entries(mods ?? {})
  .map(([k, v]) => `${v < 0 ? '−' : '+'}${Math.abs(v)} % ${SCORES.find(([key]) => key === k)?.[1] ?? k}`).join(' · ');

// Le joueur doit-il choisir combien dépenser (coût ou soin « X ») ?
export const giftNeedsAmount = gift => [gift.cout_psy, gift.cout_pv, gift.soin].includes('X');

// Annonce d'un don utilisé : « Injections de vitalité (X = 3) : −3 psy · Durgar +3 PV ».
// (`cost` vient du serveur déjà rédigé : « −2 psy (Focus) · −4 PV », « gratuit (Focus) ».)
export function giftText(g) {
  const name = `${g.gift}${g.amount != null ? ` (X = ${g.amount})` : ''}`;
  const effects = [g.cost, g.target_name ? `${g.target_name} +${g.healed} PV${g.heal_dice ? ` (${g.heal_dice})` : ''}` : '', g.bonus];
  return [name, effects.filter(Boolean).join(' · ')].filter(Boolean).join(' : ');
}

// Coût d'un don à afficher : « 2 psy », « X psy », « 1 psy (Focus) », « X − 1 psy (Focus) », « Passif ».
export function giftCostText(gift, posture) {
  if (gift.passif) return 'Passif';
  const focus = posture === 'focus' && !!gift.cout_psy;
  const psy = gift.cout_psy === 'X' ? (focus ? 'X − 1 psy' : 'X psy')
    : gift.cout_psy ? (focus && gift.cout_psy === 1 ? '0 psy' : `${focus ? gift.cout_psy - 1 : gift.cout_psy} psy`) : '';
  const parts = [psy, gift.cout_pv ? `${gift.cout_pv} PV` : ''].filter(Boolean);
  return (parts.join(' · ') || 'Gratuit') + (focus ? ' (Focus)' : '');
}

// Trois boutons Focus / Offensive / Défensive, et l'effet de la posture choisie en dessous.
export function postureSeg(parent, current, onchange, { effect = true } = {}) {
  const box = el('div', 'posture-box', parent);
  const seg = el('div', 'posture-seg', box);
  for (const [key, p] of Object.entries(POSTURES)) {
    const button = el('button', key === current ? `on ${key}` : key, seg);
    button.type = 'button';
    el('span', 'icon', button).textContent = p.icon;
    el('span', '', button).textContent = p.label;
    button.title = p.effect;
    button.onclick = () => { if (key !== current) onchange(key); };
  }
  if (effect && POSTURES[current]) el('div', 'posture-effect', box).textContent = POSTURES[current].effect;
  return box;
}

// Rappel de la posture sous le résultat d'un jet.
export function postureLine(r) {
  const p = POSTURES[r.posture];
  const extra = [r.advantage ? '✚ avantage +10 %' : '', r.disadvantage ? '▬ désavantage −10 %' : ''].filter(Boolean).join(' · ');
  if (!p) return extra;
  const line = r.posture === 'focus' ? `${p.icon} Focus : +5 % · dons à 1 psy de moins`
    : `${p.icon} ${p.label} : ${p.effect.charAt(0).toLowerCase()}${p.effect.slice(1)}`;
  return extra ? `${line} · ${extra}` : line;
}

// Dés d'aventure : ADVENTURE_DICE dés partagés, blancs chez les PJ et noirs chez le MJ (même valeur
// que ADVENTURE_DICE dans server.py). Un dé utilisé change de camp.
export const ADVENTURE_DICE = 4;
const ADVENTURE_FACE = '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="2" y="2" width="36" height="36" rx="9"/>'
  + '<path d="M20 7.5l3.4 9.1 9.1 3.4-9.1 3.4-3.4 9.1-3.4-9.1-9.1-3.4 9.1-3.4z"/></svg>';

export const adventureText = white => {
  const black = ADVENTURE_DICE - white;
  return `PJ : ${white} dé${white > 1 ? 's' : ''} · MJ : ${black} dé${black > 1 ? 's' : ''}`;
};

// Les dés dans `box` : d'abord les blancs (PJ), puis les noirs (MJ). Un dé qui change de camp se
// retourne (classe flip, voir style.css).
export function renderAdventure(box, white) {
  while (box.children.length < ADVENTURE_DICE) el('span', 'adv-die', box).innerHTML = ADVENTURE_FACE;
  [...box.children].forEach((die, i) => {
    const side = i < white ? 'white' : 'black';
    if (die.dataset.side && die.dataset.side !== side) {
      die.classList.remove('flip');
      void die.offsetWidth; // relance l'animation
      die.classList.add('flip');
    }
    die.dataset.side = side;
  });
  box.title = `Dés d'aventure : ${adventureText(white)}`;
}

// Le dé qui vient de changer de camp (pour y placer un effet) : side "pj" -> le premier noir,
// side "gm" -> le dernier blanc.
export const adventureDie = (box, msg) => box.children[msg.side === 'pj' ? msg.white : msg.white - 1] ?? null;

// Ce que permet un dé d'aventure : on lance 1D6 à la table (pas de jet dans l'appli), l'effet dépend
// du résultat. Même texte que la section « Dés d'aventure » du README.
export const ADVENTURE_RULE = "Utiliser un dé d'aventure, c'est lancer 1D6 : l'effet dépend du résultat.";
export const ADVENTURE_EFFECTS = [
  { faces: '1-2', name: 'Mouvement', text: 'Se déplacer soi-même, déplacer son adversaire ou un objet dans le même tour.' },
  { faces: '3-4', name: 'Posture', text: 'Changer immédiatement sa posture ou celle de son adversaire.' },
  { faces: '5-6', name: 'In extremis', text: '+5 % à la valeur du jet : rattrape de justesse une action manquée de peu, ou une réussite proche du critique.' },
];
export const adventureEffectsLine = () => ADVENTURE_EFFECTS.map(e => `${e.faces} ${e.name}`).join(' · ');

// La règle et les 3 effets dans `box` (téléphone, écran MJ).
export function renderAdventureRules(box) {
  if (box.childElementCount) return;
  el('p', 'adv-rule', box).textContent = ADVENTURE_RULE;
  const list = el('dl', 'adv-effects', box);
  for (const e of ADVENTURE_EFFECTS) {
    const dt = el('dt', '', list);
    el('b', 'adv-faces', dt).textContent = e.faces;
    dt.append(` ${e.name}`);
    el('dd', '', list).textContent = e.text;
  }
}
