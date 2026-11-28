// Écran joueurs (TV) : la carte en grand, avec ce que voit le groupe.
//  - Si les murs et la vision sont actifs, on ne voit que ce qu'au moins un perso voit.
//  - La vue cadre les persos et les suit (le MJ peut demander toute la carte à la place).
//  - En bas, le bandeau du groupe : portrait, PV et psy de chaque perso présent.
//  - Par-dessus : l'image que montre le MJ, le nom du lieu au changement de carte, le rideau.
//  - Les jets de dés : les dés roulent en plein écran, puis Réussite / Échec.
// Molette / glisser pour zoomer ou se déplacer, double-clic pour revoir toute la carte.

import { Board } from './board.js';
import { $, adventureDie, adventureEffectsLine, adventureText, connect, el, imageUrl, playerColor, portraitUrl, POSTURES, postureLine, renderAdventure, rollOdds, stateLook, stateModsText, turnRange } from './common.js';
import { OUTCOMES, rollDice } from './dice.js';
import { playEffect, shake } from './effects.js';

let view = null;
let mapName = null;
let framed = null; // zone cadrée par le suivi des persos (null : à recalculer sans attendre)
let titleTimer = null;
const board = new Board($('#viewport'), { onMapLoaded: () => reframe(false) });

connect('table', msg => {
  if (msg.type === 'state') {
    view = msg;
    watchKnockouts();
    render();
  } else if (msg.type === 'fx' && msg.map === view?.map?.name) {
    mapEffect(msg);
  } else if (msg.type === 'move' && msg.map === view?.map?.name) {
    board.moveRemote(msg.id, msg.x, msg.y);
    follow();
  } else if (msg.type === 'ping' && msg.map === view?.map?.name) {
    const who = msg.by === 'gm' ? 'MJ' : view.characters[msg.by]?.name ?? '';
    board.ping(msg.x, msg.y, playerColor(view.characters, msg.by), who);
  } else if (msg.type === 'gift') {
    giftEffect(msg);
    giftQueue.push(msg);
    playGifts();
  } else if (msg.type === 'state_change') {
    stateChange(msg);
  } else if (msg.type === 'adventure') {
    adventureUsed(msg);
  } else if (msg.type === 'roll' && !msg.secret) {
    // Les lancers libres ne s'empilent pas sans fin si les joueurs s'amusent à relancer.
    if (msg.free && rollQueue.filter(r => r.free).length >= 3) return;
    rollQueue.push(msg);
    playRolls();
  }
}, online => { $('#offline').hidden = online; });

function render() {
  const map = view.map;
  $('#waiting').hidden = !!map;
  $('#qr').hidden = !view.show_qr;
  $('#url').textContent = view.player_url;
  if ((map?.name ?? null) !== mapName) {
    mapName = map?.name ?? null;
    framed = null;
    if (map) showTitle(map.title);
  }
  board.viewers = Object.keys(view.characters); // la vision du groupe : tous les persos
  board.setMap(map?.name ?? null);
  if (map) board.update({ ...map, characters: view.characters });
  board.setRange(turnRange(view.turn, map?.name, map?.grid, view.characters));
  renderTurn();
  renderParty();
  $('#adventure').hidden = !view.game;
  renderAdventure($('#adventure'), view.adventure);
  renderShow();
  renderPendingRolls();
  $('#curtain').hidden = !view.tv.curtain;
  $('#curtain h1').textContent = view.game ?? '';
  follow();
}

// Jets demandés par le MJ, en attente que le joueur lance.
function renderPendingRolls() {
  const box = $('#roll-pending');
  box.replaceChildren();
  for (const r of view.rolls ?? []) {
    const c = view.characters[r.character_id];
    if (!c) continue;
    const chip = el('div', '', box);
    chip.style.setProperty('--c', playerColor(view.characters, c.id));
    el('b', '', chip).textContent = c.name;
    const die = r.die ?? 100;
    const target = die === 100 ? rollOdds(r.target, c.posture, r.disadvantage ? -10 : 0).target : null;
    chip.append(` doit lancer ${die === 100 ? 'les dés' : `un d${die}`}${r.label ? ` : ${r.label}` : ''}${target != null ? ` (${target} %)` : ''}`);
  }
  box.hidden = !box.childElementCount;
}

// Résultats des jets, l'un après l'autre s'il en arrive plusieurs.
const rollQueue = [];
let rolling = false;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function playRolls() {
  if (rolling) return;
  rolling = true;
  while (rollQueue.length) await showRoll(rollQueue.shift());
  rolling = false;
}

async function showRoll(r) {
  const box = $('#roll');
  const outcome = OUTCOMES[r.outcome];
  box.className = '';
  const die = r.die ?? 100;
  box.style.setProperty('--c', view ? playerColor(view.characters, r.character_id ?? 'gm') : '#fff');
  box.querySelector('header b').textContent = r.name;
  box.querySelector('header span').textContent = [r.label, die !== 100 ? `d${die}` : ''].filter(Boolean).join(' · ');
  const result = box.querySelector('.result');
  result.classList.remove('show');
  box.hidden = false;
  await new Promise(requestAnimationFrame); // le cadre des dés doit avoir sa taille
  await rollDice(box.querySelector('.dice'), r.value, die);
  const value = result.querySelector('.value');
  value.replaceChildren(String(r.value));
  if (r.target != null) el('small', '', value).textContent = ` / ${r.target} %`;
  const text = result.querySelector('.outcome');
  text.className = `outcome ${outcome?.cls ?? ''}`;
  text.textContent = outcome?.text ?? '';
  text.hidden = !outcome;
  result.querySelector('.posture-line').textContent = postureLine(r);
  result.classList.add('show');
  critEffect(r, value);
  if (outcome) box.classList.add(outcome.cls);
  await sleep(rollQueue.length ? 3500 : die === 100 ? 6500 : 5000);
  box.classList.add('leaving');
  await sleep(500);
  box.hidden = true;
}

// Effet visuel d'un don, autour du token de celui qui l'utilise (d'un soin : de celui qu'il soigne).
// Seulement si le token est sur la carte affichée ; sinon au centre de l'écran.
function giftEffect(g) {
  if (!g.effect) return;
  const who = g.effect === 'soin' && g.target_id ? g.target_id : g.character_id;
  playEffect(g.effect, g.power, () => (view?.tv.curtain ? null : board.screenPos(who)));
  shake(g.effect, $('#viewport'));
}

// Un perso change d'état (Tempête, Lame...) : son effet autour de son token, et le bandeau.
function stateChange(msg) {
  if (!msg.state) return;
  const look = stateLook(msg.state);
  playEffect(look.effect, 1.6, () => (view?.tv.curtain ? null : board.screenPos(msg.character_id)));
  shake(look.effect, $('#viewport'));
  giftQueue.push({ character_id: msg.character_id, name: msg.name, verb: 'passe en', gift: `${look.icon} ${msg.state}`,
    cost: stateModsText(msg.mods), description: [msg.detail, msg.texte].filter(Boolean).join(' · ') });
  playGifts();
}

// Un dé d'aventure change de camp : une ombre (il passe au MJ) ou de l'or (il revient aux PJ) sur
// le dé, qui se retourne à l'état suivant, et le bandeau.
function adventureUsed(msg) {
  const box = $('#adventure');
  playEffect(msg.side === 'pj' ? 'ombre' : 'or', 0.8, () => {
    const die = !box.hidden && adventureDie(box, msg);
    if (!die) return null;
    const r = die.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
  });
  giftQueue.push({ character_id: msg.character_id ?? (msg.side === 'gm' ? 'gm' : null), name: msg.name,
    color: msg.character_id || msg.side === 'gm' ? null : '#f4efe2', gift: "🎲 Un dé d'aventure",
    cost: `${msg.side === 'pj' ? 'Il passe au MJ' : 'Il revient aux PJ'} · ${adventureText(msg.white)}`,
    description: `🎲 1D6 : ${adventureEffectsLine()}` });
  playGifts();
}

// Effet ponctuel du MJ : à un endroit de la carte (explosion...) ou sur tout l'écran (flash, séisme).
function mapEffect(msg) {
  if (view.tv.curtain) return;
  playEffect(msg.kind, 1.6, () => (msg.x == null ? null : board.screenPoint(msg.x, msg.y)));
  shake(msg.kind, $('#viewport'));
}

// Un perso tombe à 0 PV : l'écran rougit un instant.
let lastHp = null; // id du perso -> PV au dernier état reçu
function watchKnockouts() {
  const hp = Object.fromEntries(Object.values(view.characters).filter(c => c.hp_max > 0).map(c => [c.id, c.hp]));
  if (lastHp && !view.tv.curtain && Object.entries(hp).some(([id, v]) => v <= 0 && lastHp[id] > 0)) playEffect('ko');
  lastHp = hp;
}

// Dons utilisés : un bandeau chacun, l'un après l'autre.
const giftQueue = [];
let showingGift = false;

async function playGifts() {
  if (showingGift) return;
  showingGift = true;
  const box = $('#gift');
  while (giftQueue.length) {
    const g = giftQueue.shift();
    box.style.setProperty('--c', g.color ?? (view ? playerColor(view.characters, g.character_id) : '#fff'));
    box.querySelector('.who').textContent = `${g.name} ${g.verb ?? 'utilise'}`;
    box.querySelector('h2').textContent = g.amount != null ? `${g.gift} (X = ${g.amount})` : g.gift;
    box.querySelector('.cost').textContent = [g.cost,
      g.target_name ? `${g.target_name} +${g.healed} PV${g.heal_dice ? ` (${g.heal_dice})` : ''}` : '', g.bonus].filter(Boolean).join(' · ');
    box.querySelector('p').textContent = g.description;
    box.classList.remove('leaving');
    box.hidden = false;
    await sleep(giftQueue.length ? 2500 : 4500);
    box.classList.add('leaving');
    await sleep(500);
    box.hidden = true;
  }
  showingGift = false;
}

// Réussite critique : gerbe d'étincelles dorées ; échec critique : l'écran se fissure. Elles partent
// du nombre tiré (`node`).
function critEffect(r, node) {
  if (r.outcome !== 'crit_success' && r.outcome !== 'crit_fail') return;
  const at = () => {
    const box = node.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, r: box.height / 2 };
  };
  playEffect(r.outcome === 'crit_success' ? 'or' : 'fissure', 2, at);
}

// Nom du lieu en grand, quelques secondes, à chaque changement de carte.
function showTitle(title) {
  const card = $('#title-card');
  card.querySelector('h1').textContent = title;
  card.hidden = false;
  for (const node of [card, card.firstChild]) { // relance l'animation
    node.style.animation = 'none';
    void node.offsetWidth;
    node.style.animation = '';
  }
  clearTimeout(titleTimer);
  titleTimer = setTimeout(() => { card.hidden = true; }, 3600);
}

// Persos présents sur la carte (le serveur n'envoie pas les tokens cachés).
function partyTokens() {
  return Object.values(view.map?.tokens ?? {}).filter(t => t.character_id && view.characters[t.character_id]);
}

function renderParty() {
  const party = $('#party');
  const members = partyTokens().map(t => view.characters[t.character_id]);
  party.hidden = !members.length;
  party.replaceChildren();
  for (const c of members) {
    const node = el('div', 'member', party);
    node.style.setProperty('--c', playerColor(view.characters, c.id));
    node.classList.toggle('down', c.hp_max > 0 && c.hp <= 0);
    node.classList.toggle('playing', view.turn?.character_id === c.id);
    const face = el('div', 'face', node);
    if (c.portrait) face.style.backgroundImage = `url("${portraitUrl(c.portrait)}")`;
    else face.textContent = c.name.slice(0, 1).toUpperCase();
    const info = el('div', 'info', node);
    const head = el('div', 'head', info);
    el('b', '', head).textContent = c.name;
    const posture = POSTURES[c.posture];
    if (posture) {
      const badge = el('span', `posture ${c.posture}`, head);
      badge.textContent = `${posture.icon} ${posture.label}`;
    }
    if (c.state) {
      const look = stateLook(c.state);
      const badge = el('span', 'posture state', head);
      badge.style.background = look.color;
      badge.style.color = '#15161a';
      badge.textContent = look.icon; // l'icône seule : le nom du perso garde sa place
      badge.title = c.state;
    }
    for (const [key, label] of [['hp', 'PV'], ['psy', 'Psy']]) {
      const max = c[`${key}_max`];
      if (!max) continue;
      const bar = el('div', `bar ${key}`, info);
      el('i', '', bar).style.width = `${Math.max(0, Math.min(1, c[key] / max)) * 100}%`;
      el('span', '', bar).textContent = `${label} ${c[key]} / ${max}`;
    }
  }
}

// Qui a la main : en haut à gauche, « Au tour de Durgrim », qui rebondit quand ça change.
let turnShown = null;
function renderTurn() {
  const box = $('#turn');
  const c = view.turn && view.characters[view.turn.character_id];
  box.hidden = !c || !view.map || view.tv.curtain;
  if (!c) return (turnShown = null);
  box.style.setProperty('--c', playerColor(view.characters, c.id));
  box.querySelector('b').textContent = c.name;
  box.querySelector('small').textContent = `${view.turn.radius} case${view.turn.radius > 1 ? 's' : ''}`;
  if (turnShown !== c.id) {
    turnShown = c.id;
    box.classList.remove('pop');
    void box.offsetWidth;
    box.classList.add('pop');
  }
}

function renderShow() {
  const show = view.tv.show;
  const box = $('#show');
  box.hidden = !show;
  if (!show) {
    box.dataset.key = '';
    return;
  }
  const key = `${show.kind}:${show.file}:${show.caption}`;
  if (box.dataset.key === key) return; // même image : on ne relance pas le fondu
  box.dataset.key = key;
  const img = box.querySelector('img');
  img.src = show.kind === 'image' ? imageUrl(show.file) : portraitUrl(show.file);
  img.className = show.kind === 'portrait' ? 'portrait' : '';
  box.querySelector('figcaption').textContent = show.caption;
  box.querySelector('figcaption').hidden = !show.caption;
  box.style.animation = 'none';
  void box.offsetWidth;
  box.style.animation = '';
}

// Cadrage : la zone qui contient tous les persos, avec de la marge, au format de l'écran, sans
// zoomer trop fort ni sortir de la carte. null s'il n'y a personne.
function partyBox() {
  const tokens = partyTokens();
  if (!tokens.length || !board.size) return null;
  const g = view.map.grid.size;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const t of tokens) {
    const s = t.size * g;
    x0 = Math.min(x0, t.x);
    y0 = Math.min(y0, t.y);
    x1 = Math.max(x1, t.x + s);
    y1 = Math.max(y1, t.y + s);
  }
  const margin = g * 5;
  const r = board.rect();
  const aspect = r.width / r.height;
  let w = Math.max(x1 - x0 + 2 * margin, g * 18); // au plus près, on voit environ 18 cases de large
  let h = Math.max(y1 - y0 + 2 * margin, w / aspect);
  w = Math.max(w, h * aspect);
  const { w: mw, h: mh } = board.size;
  const center = (lo, hi, size, max) => size >= max ? max / 2 : Math.min(max - size / 2, Math.max(size / 2, (lo + hi) / 2));
  const cx = center(x0, x1, w, mw), cy = center(y0, y1, h, mh);
  if (w >= mw && h >= mh) return { x0: 0, y0: 0, x1: mw, y1: mh };
  return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
}

// Suivi des persos : on ne bouge la vue que si un perso approche du bord de ce qui est cadré,
// ou si le groupe s'est assez resserré pour qu'on puisse zoomer nettement.
function follow() {
  if (!view?.map || !board.size) return;
  if (!view.tv.follow) {
    if (framed !== 'map') {
      framed = 'map';
      board.fit(true);
    }
    return;
  }
  const target = partyBox();
  if (!target) {
    if (framed !== 'map') {
      framed = 'map';
      board.fit(true);
    }
    return;
  }
  if (framed && framed !== 'map') {
    const g = view.map.grid.size, pad = g * 1.5;
    const inside = partyTokens().every(t => t.x - pad >= framed.x0 && t.y - pad >= framed.y0
      && t.x + t.size * g + pad <= framed.x1 && t.y + t.size * g + pad <= framed.y1);
    const tighter = (framed.x1 - framed.x0) > (target.x1 - target.x0) * 1.5;
    if (inside && !tighter) return;
  }
  const animate = framed !== null;
  framed = target;
  // Le bandeau du groupe cache le bas de l'écran : on cadre au-dessus de lui.
  const bar = $('#party').hidden ? 0 : $('#party').offsetHeight * 0.8;
  const h = target.y1 - target.y0, screen = board.rect().height;
  board.frame({ ...target, y1: target.y1 + (bar < screen / 2 ? h * bar / (screen - bar) : 0) }, animate);
}

function reframe(animate) {
  framed = null;
  if (view?.map && !view.tv.follow) {
    framed = 'map';
    board.fit(animate);
  } else follow();
}

addEventListener('resize', () => reframe(false));

$('#fullscreen').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen();
};
