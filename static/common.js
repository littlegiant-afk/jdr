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

// Chronomètre (TV et écran MJ). `offset` : écart en ms entre l'heure du serveur et celle de cet
// écran, pour que tous les écrans affichent la même chose.
export function timerState(timer, offset = 0) {
  const now = (Date.now() + offset) / 1000;
  const elapsed = timer.elapsed + (timer.started_at != null ? Math.max(0, now - timer.started_at) : 0);
  const running = timer.started_at != null;
  if (timer.mode === 'down') {
    const remaining = Math.max(0, timer.duration - elapsed);
    return { seconds: Math.ceil(remaining - 1e-6), remaining, running, ended: remaining <= 0 };
  }
  return { seconds: Math.floor(elapsed), remaining: null, running, ended: false };
}

export function formatClock(total) {
  const h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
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
  return [`${label} ${d.value} %`, d.skill ? `${signed(d.bonus)} ${d.skill}` : '', d.modifier ? signed(d.modifier) : '']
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
  magie: { icon: '✨', color: '#c792ff' },
};

// Le joueur doit-il choisir combien dépenser (coût ou soin « X ») ?
export const giftNeedsAmount = gift => [gift.cout_psy, gift.cout_pv, gift.soin].includes('X');

// Annonce d'un don utilisé : « Injections de vitalité (X = 3) : −3 psy · Durgar +3 PV ».
// (`cost` vient du serveur déjà rédigé : « −2 psy (Focus) · −4 PV », « gratuit (Focus) ».)
export function giftText(g) {
  const name = `${g.gift}${g.amount != null ? ` (X = ${g.amount})` : ''}`;
  const effects = [g.cost, g.target_name ? `${g.target_name} +${g.healed} PV` : ''];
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
