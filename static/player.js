// Écran du téléphone d'un joueur : choisir son perso, puis déplacer son token.

import { Board } from './board.js';
import { $, adventureText, renderAdventureRules, connect, EFFECTS, el, giftText, renderAdventure, stateLook, stateModsText, oddsText, playerColor, portraitUrl, POSTURES, postureLine, postureSeg, rollDetailText, rollOdds, sheetUrl, storage, turnRange } from './common.js';
import { DICE, OUTCOMES, rollDice } from './dice.js';
import { renderInventory, renderProfile, renderStats } from './sheet.js';
import { canReachDoor } from './sight.js';
import { playEffect, shake } from './effects.js';

let view = null;
let me = storage('jdr.character');
let inventoryOpen = false;
let picking = false;
// Jet de dés en cours sur la carte : demandé par le MJ ({ id, label, target, die, disadvantage,
// useAdvantage }) ou lancer libre ({ free: true, die }), avec phase : 'ask' | 'rolling' | 'result'
let rollCard = null;
let lastFreeRoll = 0; // un lancer libre au plus toutes les 5 secondes (le serveur vérifie aussi)
const FREE_ROLL_INTERVAL = 5000;
let rollTimer = null; // écran de choix ouvert alors qu'on a déjà un perso (pour en changer)
let pinging = false; // bouton Ping enfoncé : le prochain toucher sur la carte signale l'endroit

const net = connect('player', onMessage, online => { $('#offline').hidden = online; });
net.onOpen = () => net.send({ type: 'claim', character_id: me });

const board = new Board($('#viewport'), {
  // Son token, et seulement quand le MJ lui a donné la main.
  canDrag: t => !!me && t.character_id === me && myTurn() && !view.tv.curtain,
  limit: t => (t.character_id === me ? turnRange(view.turn, view.map?.name, view.map?.grid, view.characters) : null),
  isMine: t => !!me && t.character_id === me,
  blockFog: true,
  lite: true, // décors et météo avec bien moins de particules
  onMove: (kind, id, x, y) => {
    if (view.map) net.send({ type: 'move', map: view.map.name, id, x, y });
  },
  onSelect: (kind, id, pt) => {
    if (pinging) {
      if (view.map) net.send({ type: 'ping', map: view.map.name, x: Math.round(pt.x), y: Math.round(pt.y) });
      setPinging(false);
    } else if (kind === 'door') toggleDoor(id);
    else if (kind === 'token' && view.map?.tokens[id]?.character_id === me) {
      if (!myTurn()) toast("Ce n'est pas ton tour : attends que le MJ te donne la main.");
    }
  },
});

// Ping : on touche le bouton, puis l'endroit de la carte à signaler. Entre les deux, on peut
// encore déplacer la vue pour aller chercher l'endroit.
function setPinging(on) {
  pinging = on;
  $('#ping').classList.toggle('on', on);
  if (on) toast('Touche la carte pour montrer un endroit à tout le monde.');
  else $('#toast').hidden = true;
}

// Ouvrir ou fermer une porte : il faut que son perso soit juste à côté (le serveur vérifie aussi).
function toggleDoor(id) {
  const door = view.map?.walls.find(w => w.id === id);
  const token = myToken();
  if (!door || !token) return;
  if (door.locked) return toast('La porte est verrouillée.');
  if (!canReachDoor(token, door, view.map.grid.size)) return toast('Trop loin : approche-toi de la porte.');
  net.send({ type: 'door', map: view.map.name, id });
}

let toastTimer = null;
function toast(text) {
  const node = $('#toast');
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 2200);
}

function onMessage(msg) {
  if (msg.type === 'state') {
    view = msg;
    // Sans partie ouverte, on garde le perso choisi : il existera peut-être dans la prochaine.
    if (view.game && me && !view.characters[me]) choose(null);
    render();
  } else if (msg.type === 'move' && msg.map === view?.map?.name) {
    board.moveRemote(msg.id, msg.x, msg.y);
  } else if (msg.type === 'ping' && msg.map === view?.map?.name) {
    const who = msg.by === 'gm' ? 'MJ' : view.characters[msg.by]?.name ?? '';
    board.ping(msg.x, msg.y, playerColor(view.characters, msg.by), msg.by === me ? '' : who);
  } else if (msg.type === 'roll' && rollCard && msg.id === rollCard.id) {
    showRollResult(msg); // lancé par le joueur, ou par le MJ à sa place
  } else if (msg.type === 'roll' && rollCard?.free && !rollCard.id && msg.free && msg.character_id === me) {
    rollCard.id = msg.id;
    showRollResult(msg); // mon lancer libre
  } else if (msg.type === 'fx' && msg.map === view?.map?.name) {
    if (view.tv.curtain) return;
    playEffect(msg.kind, 1.2, () => (msg.x == null ? null : board.screenPoint(msg.x, msg.y)));
    shake(msg.kind, $('#viewport'));
  } else if (msg.type === 'gift' && msg.character_id === me) {
    toast(giftText(msg));
    giftFeedback(msg.effect);
  } else if (msg.type === 'gift' && msg.target_id === me) {
    toast(`${msg.name} te soigne : +${msg.healed} PV`);
  } else if (msg.type === 'state_change' && msg.character_id === me && msg.state) {
    const look = stateLook(msg.state);
    toast(`${look.icon} ${msg.state}${Object.keys(msg.mods ?? {}).length ? ` : ${stateModsText(msg.mods)}` : ''}`);
    giftFeedback(null, look.color);
  } else if (msg.type === 'roll_refused') {
    if (rollCard?.free) closeRollCard();
    toast(msg.reason);
  } else if (msg.type === 'adventure') {
    const mine = !!me && msg.character_id === me;
    toast(`🎲 ${mine ? 'Tu utilises' : `${msg.name} utilise`} un dé d'aventure : ${msg.side === 'pj' ? 'il passe au MJ' : 'il revient aux PJ'}.`);
    if (mine) try { navigator.vibrate?.([60, 40, 120]); } catch { /* pas de vibreur */ }
  } else if (msg.type === 'adventure_refused') {
    toast(msg.reason);
  }
}

// Retour sur le téléphone quand on utilise un don : une vibration et un éclair de la couleur de
// l'effet (orange pour le feu...). La vibration ne marche pas sur iPhone.
function giftFeedback(effect, color = null) {
  try { navigator.vibrate?.([60, 40, 120]); } catch { /* pas de vibreur */ }
  const flash = el('div', 'gift-flash', document.body);
  flash.style.setProperty('--c', color ?? EFFECTS[effect]?.color ?? '#e0b44c');
  setTimeout(() => flash.remove(), 800);
}

const myTurn = () => !!me && view?.turn?.character_id === me;

// Tour de jeu : qui a la main (bandeau sous la barre du haut), et « À toi de jouer ! » en grand
// quand le MJ vient de te la donner.
let turnSeen; // perso qui avait la main au dernier état reçu (undefined : premier état)
function renderTurn(playing) {
  const bar = $('#turn-bar');
  const turn = view.turn;
  const c = turn && view.characters[turn.character_id];
  const cases = turn ? `${turn.radius} case${turn.radius > 1 ? 's' : ''}` : '';
  bar.hidden = !playing || !me || !view.map || !c || view.tv.curtain;
  if (c) {
    bar.style.setProperty('--c', playerColor(view.characters, c.id));
    bar.classList.toggle('mine', c.id === me);
    bar.textContent = c.id === me ? `✋ À toi de jouer : ${cases} autour de ton départ` : `✋ Au tour de ${c.name}`;
  }
  const now = turn?.character_id ?? null;
  if (turnSeen !== undefined && now === me && turnSeen !== me && playing && me) {
    const big = $('#your-turn');
    big.style.setProperty('--c', playerColor(view.characters, me));
    big.querySelector('p').textContent = `Tu peux te déplacer de ${cases}.`;
    big.hidden = false;
    big.style.animation = 'none';
    void big.offsetWidth;
    big.style.animation = '';
    setTimeout(() => { big.hidden = true; }, 2600);
    try { navigator.vibrate?.([80, 60, 80]); } catch { /* pas de vibreur */ }
  }
  turnSeen = now;
}

// Messages secrets du MJ : une fenêtre à l'arrivée, la liste dans « Messages », et la réponse.
// On retient (sur ce téléphone) jusqu'à quel message on a lu.
let messagesOpen = false;
const popped = new Set(); // messages déjà montrés en fenêtre
const seenKey = () => `jdr.msg-seen.${me}`;
const fromGm = () => (view.messages ?? []).filter(m => m.from === 'gm');
function markSeen() {
  const last = Math.max(0, ...fromGm().map(m => m.time));
  storage(seenKey(), String(last));
}
const clock = t => new Date(t * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function renderMessages(playing) {
  const seen = Number(storage(seenKey()) || 0);
  const unread = playing && me ? fromGm().filter(m => m.time > seen) : [];
  const badge = $('#open-messages .badge');
  badge.hidden = !unread.length;
  badge.textContent = unread.length;
  $('#messages-panel').hidden = !messagesOpen;
  if (messagesOpen) {
    if (unread.length) markSeen();
    const list = $('#message-list');
    const atBottom = list.childElementCount === 0 || innerHeight + $('#messages-panel').scrollTop >= $('#messages-panel').scrollHeight - 40;
    list.replaceChildren();
    if (!view.messages?.length) el('li', 'empty', list).textContent = 'Pas encore de message.';
    for (const m of view.messages ?? []) {
      const li = el('li', m.from === 'player' ? 'mine' : '', list);
      li.append(m.text);
      el('small', '', li).textContent = `${m.from === 'player' ? 'Toi' : 'MJ'} · ${clock(m.time)}`;
    }
    if (atBottom) $('#messages-panel').scrollTop = $('#messages-panel').scrollHeight;
    return;
  }
  // Nouveau message : la fenêtre s'ouvre par-dessus la carte, et le téléphone vibre.
  const fresh = unread.filter(m => !popped.has(m.id));
  if (fresh.length) {
    fresh.forEach(m => popped.add(m.id));
    const texts = $('#message-pop .texts');
    texts.replaceChildren(...unread.map(m => Object.assign(document.createElement('p'), { textContent: m.text })));
    $('#message-pop').hidden = false;
    try { navigator.vibrate?.([120, 80, 120]); } catch { /* pas de vibreur */ }
  }
}

function openMessages() {
  $('#message-pop').hidden = true;
  inventoryOpen = false;
  messagesOpen = true;
  markSeen();
  render();
  $('#messages-panel').scrollTop = $('#messages-panel').scrollHeight;
}

$('#message-ok').onclick = () => { $('#message-pop').hidden = true; markSeen(); render(); };
$('#message-reply').onclick = () => { openMessages(); $('#reply-text').focus(); };
$('#open-messages').onclick = openMessages;
$('#close-messages').onclick = () => { messagesOpen = false; render(); };
$('#reply-form').onsubmit = e => {
  e.preventDefault();
  const text = $('#reply-text').value.trim();
  if (!text) return;
  net.send({ type: 'reply', text });
  $('#reply-text').value = '';
};

// États du perso (Tempête / Lame...) : boutons en bas de l'écran, au-dessus de la posture, s'il en a.
function renderStateSeg(c) {
  const box = $('#state-seg');
  const states = c.profile?.etats ?? [];
  box.hidden = !states.length;
  box.replaceChildren();
  for (const s of states) {
    const look = stateLook(s.nom);
    const b = el('button', s.nom === c.state ? 'on' : '', box);
    b.style.setProperty('--c', look.color);
    b.textContent = `${look.icon} ${s.nom}`;
    b.title = [s.detail, stateModsText(s.mods)].filter(Boolean).join(' · ');
    b.onclick = () => { if (s.nom !== c.state) sendSheet('state', { state: s.nom }); };
  }
}

function choose(id) {
  me = id;
  storage('jdr.character', id);
  net.send({ type: 'claim', character_id: id });
}

// Modifie la fiche de mon perso (barres, inventaire).
const sendSheet = (type, data) => net.send({ type, character: me, ...data });

// Changer de posture : le serveur applique ses effets aux prochains jets de dés.
function setPosture(posture) {
  sendSheet('posture', { posture });
  toast(`${POSTURES[posture].icon} ${POSTURES[posture].label} : ${POSTURES[posture].effect}`);
}

function renderSheet(c) {
  // PV bas ou à terre : les bords de l'écran pulsent en rouge.
  const down = c.hp_max > 0 && c.hp <= 0;
  document.body.classList.toggle('ko', down);
  document.body.classList.toggle('low-hp', !down && c.hp_max > 0 && c.hp / c.hp_max <= 0.25);
  renderStats($('#stats'), c, sendSheet);
  $('#posture').replaceChildren();
  postureSeg($('#posture'), c.posture, setPosture, { effect: false });
  renderStateSeg(c);
  const mods = $('#mods');
  mods.replaceChildren();
  if (c.advantage) Object.assign(el('span', 'mod adv', mods), { textContent: '✚ Avantage', title: '+10 % sur un jet, quand tu veux : coche-le sur la carte du jet' });
  if (c.disadvantage) Object.assign(el('span', 'mod dis', mods), { textContent: '▬ Désavantage', title: 'Le MJ peut le t\'appliquer sur un jet : −10 %' });
  $('#open-dice').hidden = !view.free_dice;
  if (!view.free_dice) $('#dice-picker').hidden = true;
  const count = (c.inventory ?? []).length;
  $('#open-inventory').textContent = count ? `Fiche (${count})` : 'Fiche';
  $('#inventory-panel').hidden = !inventoryOpen;
  if (!inventoryOpen) return;
  $('#inventory-title').textContent = `Fiche de ${c.name}`;
  renderStats($('#panel-stats'), c, sendSheet);
  $('#panel-posture').replaceChildren();
  el('h2', '', $('#panel-posture')).textContent = 'Posture';
  postureSeg($('#panel-posture'), c.posture, setPosture);
  renderProfile($('#profile'), c, sendSheet, { party: Object.values(view.characters) });
  $('#sheet-pdf').hidden = !c.sheet_pdf;
  if (c.sheet_pdf) $('#sheet-pdf').href = sheetUrl(c.sheet_pdf);
  renderInventory($('#inventory'), c, sendSheet);
}

function myToken() {
  return Object.values(view.map?.tokens ?? {}).find(t => t.character_id === me);
}

function render() {
  const characters = Object.values(view.characters);
  const playing = !!view.game;
  if (!playing || !me) picking = false;
  $('#picker').hidden = !playing || (!!me && !picking);
  $('#picker-cancel').hidden = !picking;
  $('#topbar').hidden = !playing || !me;
  $('#sheet').hidden = !playing || !me;
  if (!playing || !me) {
    inventoryOpen = false;
    messagesOpen = false;
    $('#message-pop').hidden = true;
    document.body.classList.remove('ko', 'low-hp');
  }
  $('#inventory-panel').hidden = !inventoryOpen;
  $('#waiting').textContent = playing ? 'En attente de la carte du MJ...' : 'Le MJ prépare la partie...';

  if (!playing) {
    // Rien à afficher de plus que le message d'attente.
  } else if (!me || picking) {
    const choices = $('#choices');
    choices.replaceChildren();
    if (!characters.length) el('p', '', choices).textContent = "Le MJ n'a pas encore créé de personnage. Patience !";
    for (const c of characters) {
      const button = el('button', c.id === me ? 'choice current' : 'choice', choices);
      const face = el('div', 'face', button);
      if (c.portrait) face.style.backgroundImage = `url("${portraitUrl(c.portrait)}")`;
      else face.textContent = c.name.slice(0, 1).toUpperCase();
      el('span', '', button).textContent = c.name;
      button.onclick = () => {
        picking = false;
        if (c.id !== me) choose(c.id);
        render();
      };
    }
  }
  if (playing && me) {
    const c = view.characters[me];
    $('#me-avatar').style.backgroundImage = c.portrait ? `url("${portraitUrl(c.portrait)}")` : '';
    $('#me-name').replaceChildren(c.name);
    if (view.map && !myToken()) el('small', '', $('#me-name')).textContent = "Pas encore sur la carte";
    renderSheet(c);
    renderAdventureCard();
  } else {
    $('#adventure-card').hidden = true;
  }

  // Rideau du MJ : par-dessus la carte (la fiche et le choix du perso restent au-dessus).
  $('#curtain').hidden = !playing || !view.tv.curtain;
  if (playing && view.tv.curtain) {
    $('#toast').hidden = true;
    if (pinging) setPinging(false);
  }
  $('#curtain h1').textContent = view.game ?? '';
  $('#curtain-sheet').hidden = !me;

  renderRollCard(playing);

  $('#waiting').hidden = !!view.map;
  board.viewers = me ? [me] : []; // si la vision est active, on ne voit que ce que voit son perso
  board.setMap(view.map?.name ?? null);
  if (view.map) board.update({ ...view.map, characters: view.characters });
  board.setRange(turnRange(view.turn, view.map?.name, view.map?.grid, view.characters));
  renderTurn(playing);
  renderMessages(playing);
}

// Jet de dés : le MJ le demande, le joueur lance, les dés roulent ici et sur la TV.
function renderRollCard(playing) {
  if (!rollCard || rollCard.phase === 'ask') {
    const pending = playing && me ? view.rolls?.find(r => r.character_id === me) : null;
    const useAdvantage = pending && rollCard?.id === pending.id && rollCard.useAdvantage;
    rollCard = pending ? { ...pending, phase: 'ask', useAdvantage } : null;
  }
  const card = $('#roll-card');
  card.hidden = !rollCard;
  if (!rollCard || rollCard.phase !== 'ask') return;
  // Avantage : le joueur choisit de l'utiliser (jets de % seulement) ; il sera perdu au lancer.
  const canAdvantage = rollCard.die === 100 && !!view.characters[me]?.advantage;
  if (!canAdvantage) rollCard.useAdvantage = false;
  $('#roll-advantage').hidden = !canAdvantage;
  $('#roll-advantage input').checked = !!rollCard.useAdvantage;
  card.querySelector('.target').textContent = rollCardOdds();
  if (card.dataset.id === rollCard.id) return; // déjà affiché
  card.dataset.id = rollCard.id;
  card.querySelector('.ask').textContent = 'Le MJ te demande un jet';
  card.querySelector('h2').textContent = rollCard.label || (rollCard.die === 100 ? 'Jet de dés' : `Lancer un d${rollCard.die}`);
  card.querySelector('.detail').textContent = rollDetailText(rollCard.detail);
  card.querySelector('.detail').hidden = !rollCard.detail;
  card.querySelector('.dice').replaceChildren();
  card.querySelector('.dice').hidden = true;
  card.querySelector('.result').hidden = true;
  $('#roll-go').hidden = false;
  $('#roll-go').disabled = false;
  $('#roll-go').textContent = 'Lancer les dés';
  $('#roll-close').hidden = true;
}

// Chances affichées sur la carte du jet : posture actuelle, avantage choisi, désavantage du MJ.
function rollCardOdds() {
  if (rollCard.die !== 100) return `Un d${rollCard.die} : le nombre s'affiche sur la TV.`;
  const posture = view.characters[me]?.posture;
  const p = POSTURES[posture];
  const { crit } = rollOdds(rollCard.target, posture);
  let text = `Chances de réussite : ${oddsText(rollCard.target, posture, { advantage: rollCard.useAdvantage, disadvantage: rollCard.disadvantage })}`;
  if (crit > 5) text += ` · réussite critique de 1 à ${crit}`;
  if (p) text += ` · posture ${p.icon} ${p.label}`;
  return text;
}

$('#roll-advantage input').onchange = e => {
  if (!rollCard) return;
  rollCard.useAdvantage = e.target.checked;
  $('#roll-card .target').textContent = rollCardOdds();
};

// Lancer libre : le joueur choisit un dé, le résultat s'affiche ici et sur la TV.
function openDicePicker() {
  const grid = $('#dice-grid');
  grid.replaceChildren();
  const wait = Math.ceil((lastFreeRoll + FREE_ROLL_INTERVAL - Date.now()) / 1000);
  for (const sides of DICE) {
    const button = el('button', sides === 100 ? 'wide' : '', grid);
    button.textContent = sides === 100 ? 'd100 (%)' : `d${sides}`;
    button.disabled = wait > 0;
    button.onclick = () => freeRoll(sides);
  }
  $('#dice-picker .hint').textContent = wait > 0 ? `Attends ${wait} s avant de relancer.` : "Le résultat s'affiche sur la TV.";
  $('#dice-picker').hidden = false;
  if (wait > 0) setTimeout(() => { if (!$('#dice-picker').hidden) openDicePicker(); }, 1000);
}

function freeRoll(sides) {
  $('#dice-picker').hidden = true;
  lastFreeRoll = Date.now();
  rollCard = { id: null, free: true, die: sides, phase: 'rolling' };
  const card = $('#roll-card');
  card.dataset.id = 'free';
  card.querySelector('.ask').textContent = 'Lancer libre';
  card.querySelector('h2').textContent = sides === 100 ? 'd100' : `d${sides}`;
  card.querySelector('.target').textContent = '';
  card.querySelector('.detail').hidden = true;
  card.querySelector('.dice').replaceChildren();
  card.querySelector('.dice').hidden = false;
  card.querySelector('.result').hidden = true;
  $('#roll-advantage').hidden = true;
  $('#roll-go').hidden = true;
  $('#roll-close').hidden = true;
  card.hidden = false;
  net.send({ type: 'free_roll', die: sides });
}

// Dés d'aventure : les petits dés dans la barre du haut ; les toucher ouvre la carte pour en
// utiliser un (il passe au MJ).
function renderAdventureCard() {
  const white = view.adventure;
  renderAdventure($('#open-adventure .adventure'), white);
  renderAdventure($('#adventure-big'), white);
  renderAdventureRules($('#adventure-rules'));
  $('#adventure-count').textContent = adventureText(white);
  const use = $('#adventure-use');
  use.disabled = white <= 0;
  use.textContent = white > 0 ? "Utiliser un dé (il passe au MJ)" : 'Plus aucun dé chez les PJ';
}
$('#open-adventure').onclick = () => { $('#adventure-card').hidden = false; };
$('#adventure-close').onclick = () => { $('#adventure-card').hidden = true; };
$('#adventure-use').onclick = () => {
  $('#adventure-card').hidden = true;
  net.send({ type: 'adventure' });
};

$('#open-dice').onclick = openDicePicker;
$('#dice-cancel').onclick = () => { $('#dice-picker').hidden = true; };

async function showRollResult(r) {
  rollCard.phase = 'rolling';
  $('#roll-go').hidden = true;
  $('#roll-advantage').hidden = true;
  $('#roll-card .dice').hidden = false;
  await rollDice($('#roll-card .dice'), r.value, r.die ?? 100);
  if (rollCard?.id !== r.id) return;
  rollCard.phase = 'result';
  const outcome = OUTCOMES[r.outcome];
  const value = $('#roll-card .value');
  value.replaceChildren(String(r.value));
  if (r.target != null) el('small', '', value).textContent = ` / ${r.target} %`;
  else if ((r.die ?? 100) !== 100) el('small', '', value).textContent = ` (d${r.die})`;
  const text = $('#roll-card .outcome');
  text.hidden = !outcome;
  text.className = `outcome ${outcome?.cls ?? ''}`;
  text.textContent = outcome?.text ?? '';
  $('#roll-card .posture-line').textContent = postureLine(r);
  $('#roll-card .result').hidden = false;
  $('#roll-close').hidden = false;
  if (r.outcome === 'crit_success' || r.outcome === 'crit_fail') {
    const box = value.getBoundingClientRect();
    playEffect(r.outcome === 'crit_success' ? 'or' : 'fissure', 1.4, () => ({ x: box.left + box.width / 2, y: box.top + box.height / 2, r: box.height / 2 }));
  }
  clearTimeout(rollTimer);
  rollTimer = setTimeout(closeRollCard, 10000);
}

function closeRollCard() {
  clearTimeout(rollTimer);
  rollCard = null;
  $('#roll-card').dataset.id = '';
  render(); // un autre jet en attente ?
}

$('#roll-go').onclick = () => {
  if (!rollCard || rollCard.phase !== 'ask') return;
  $('#roll-go').disabled = true;
  $('#roll-go').textContent = 'Les dés roulent...';
  net.send({ type: 'roll', id: rollCard.id, use_advantage: !!rollCard.useAdvantage });
};
$('#roll-close').onclick = closeRollCard;

$('#find-me').onclick = () => {
  const t = myToken();
  if (!t) return;
  const half = t.size * view.map.grid.size / 2;
  board.focus(t.x + half, t.y + half);
};
$('#fit').onclick = () => board.fit();
// Changer de perso : on garde l'actuel tant qu'on n'en a pas choisi un autre (Retour possible).
const openPicker = () => { inventoryOpen = false; picking = true; render(); };
$('#me').onclick = openPicker;
$('#change').onclick = openPicker;
$('#picker-cancel').onclick = () => { picking = false; render(); };
$('#ping').onclick = () => setPinging(!pinging);
$('#open-inventory').onclick = () => { inventoryOpen = true; messagesOpen = false; render(); };
$('#curtain-sheet').onclick = () => { inventoryOpen = true; messagesOpen = false; render(); };
$('#close-inventory').onclick = () => { inventoryOpen = false; render(); };
