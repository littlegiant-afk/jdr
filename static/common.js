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
export const sheetUrl = name => fileUrl('fiches', name);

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
  focus: { label: 'Focus', icon: '🌀', effect: '+5 % aux jets · sorts à 1 psy de moins' },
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
  const line = r.posture === 'focus' ? `${p.icon} Focus : +5 % · sorts à 1 psy de moins`
    : `${p.icon} ${p.label} : ${p.effect.charAt(0).toLowerCase()}${p.effect.slice(1)}`;
  return extra ? `${line} · ${extra}` : line;
}
