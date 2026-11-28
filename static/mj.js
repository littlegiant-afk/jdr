// Écran du MJ. Le panneau de gauche a deux onglets : « Jouer » (TV, persos, PNJ, images à montrer)
// et « Préparer » (la carte affichée, la liste des cartes, la connexion des joueurs). Les outils
// (brouillard, murs, notes, ping) sont dans la barre collée à la carte.

import { Board, strokePath } from './board.js';
import { $, ADVENTURE_DICE, adventureText, renderAdventureRules, connect, el, giftText, renderAdventure, svg, throttle, uid, portraitUrl, imageUrl, sheetUrl, fileLabel, playerColor, storage, POSTURES, postureSeg, rollDetailText, rollOdds, SCORES, stateLook, stateModsText, stateOf, turnRange } from './common.js';
import { renderInventory, renderProfile, renderStats, STATS } from './sheet.js';
import { DICE, OUTCOMES } from './dice.js';
import { LIGHTS, PRESETS, TINTS, WEATHERS } from './ambiance.js';
import { DECOR } from './decor.js';
import { playEffect, shake } from './effects.js';

const SIZES = [[0.25, 'Minuscule (¼ case)'], [0.5, 'Normal (½ case)'], [1, 'Grand (1 case)'], [2, 'Énorme (2×2)'], [3, 'Gigantesque (3×3)']];
const DEFAULT_SIZE = 0.5;

let state = null; // partie ouverte (null tant qu'aucune n'est choisie)
let save = null; // { id, name, updated } de la partie ouverte
let saves = [];
let connected = false; // premier état déjà reçu ?
let showSaves = false; // écran des parties ouvert alors qu'une partie est en cours
let files = { maps: [], portraits: [], npc_portraits: [], images: [], sheets: [] };
let viewMap = storage('jdr.mj.map'); // carte affichée sur l'écran MJ (pas forcément celle des joueurs)
let tab = ['prep', 'dice'].includes(storage('jdr.mj.tab')) ? storage('jdr.mj.tab') : 'play';
let recentRolls = [];
const rollWho = new Set(); // persos qui devront lancer le prochain jet demandé
let rollDie = 100; // dé du prochain jet demandé (100 : jet de %)
let rollStat = null; // jet de % sur une stat de la fiche ('physique', 'social', 'mental'), ou null : % choisi
let gmDie = 20; // dé que le MJ lance lui-même
// "token:<id>", "note:<id>", "wall:<id>", "char:<id>" (fiche d'un perso), "npc:<id>" (fiche d'un PNJ) ou null
let selected = null;
let toolName = 'move';
let fogMode = 'reveal'; // révéler ou cacher
let fogShape = 'rect'; // rect, tri, circle ou brush
let fogAngle = 0; // orientation en degrés des rectangles et triangles
let focusNote = false;
let viewAs = null; // vision prévisualisée (« Voir comme ») : id d'un perso, '*' pour le groupe, ou null
let wallKind = 'wall'; // ce que trace l'outil : 'wall', 'door', 'window' ou 'threshold'
const WALL_KINDS = [['wall', 'Mur'], ['door', 'Porte'], ['window', 'Fenêtre'], ['threshold', 'Seuil']];
let npcUnique = false; // type choisi dans le formulaire « Nouveau PNJ »
let pinging = false; // bouton Ping enfoncé : le prochain clic sur la carte signale l'endroit
let msgWho = null; // perso dont on affiche la conversation (messages secrets)
let lastReply = null; // heure de la dernière réponse d'un joueur déjà signalée
let fxArmed = null; // effet ponctuel choisi (explosion...) : le prochain clic sur la carte le déclenche
let decorKind = 'feu'; // décor que pose l'outil Décors
// Effets ponctuels du MJ : [type, libellé, à placer sur la carte ?]
const FX = [['explosion', '💥 Explosion', true], ['eboulement', '🪨 Éboulement', true], ['foudre', '⚡ Éclair', true],
  ['apparition', '💨 Apparition', true], ['flash', '✨ Flash', false], ['seisme', '🌋 Séisme', false]];
let helpTimer = null;

const net = connect('gm', onMessage, online => { $('#offline').hidden = online; });
const send = (type, data = {}) => net.send({ type, ...data });
const sendMap = (type, data = {}) => viewMap && send(type, { map: viewMap, ...data });
const sendTv = fields => send('tv', { fields });

const board = new Board($('#viewport'), {
  gm: true,
  canDrag: () => true,
  onMove(kind, id, x, y, final) {
    if (kind === 'token') sendMap('move', { id, x, y });
    else if (final) sendMap(`${kind}_update`, { id, fields: { x, y } }); // note ou décor
  },
  onSelect(kind, id, pt, e) {
    if (fxArmed && pt) return fireEffect(pt);
    if (pinging || e?.altKey) return ping(pt);
    // Icône d'une porte : on l'ouvre ou la ferme, et on affiche sa fiche.
    if (kind === 'door') {
      const door = board.item(`wall:${id}`);
      if (door) sendMap('wall_update', { id, fields: { open: !door.open } });
      return select(`wall:${id}`);
    }
    // Clic dans le vide : on sélectionne le mur le plus proche, s'il y en a un sous la souris.
    const wall = !kind && pt && board.wallAt(pt, 8 / board.scale);
    select(wall ? `wall:${wall.id}` : kind && `${kind}:${id}`);
  },
});

const currentMap = () => (viewMap && state?.maps[viewMap]) || null;

function onMessage(msg) {
  if (msg.type === 'state') {
    if (connected && msg.save?.id !== save?.id) {
      // Changement de partie : on repart sur la carte que voient les joueurs.
      selected = null;
      showSaves = false;
      if (msg.state?.active_map) viewMap = msg.state.active_map;
    }
    connected = true;
    state = msg.state;
    save = msg.save;
    saves = msg.saves;
    files = msg.files;
    recentRolls = msg.recent_rolls ?? [];
    $('#player-url').textContent = msg.player_url;
    renderSaves();
    if (!state) {
      board.setMap(null);
      $('#inspector').hidden = true;
      return;
    }
    if (!files.maps.includes(viewMap)) {
      viewMap = files.maps.includes(state.active_map) ? state.active_map : files.maps[0] ?? null;
    }
    render();
  } else if (msg.type === 'fx' && msg.map === viewMap) {
    playEffect(msg.kind, 1.6, () => (msg.x == null ? null : board.screenPoint(msg.x, msg.y)));
    shake(msg.kind, $('#viewport'));
  } else if (msg.type === 'state_change' && msg.state) {
    flash(`${msg.name} passe en ${stateLook(msg.state).icon} ${msg.state}${Object.keys(msg.mods ?? {}).length ? ` (${stateModsText(msg.mods)})` : ''}`, 5000);
  } else if (msg.type === 'gift') {
    flash(`${msg.name} utilise ${giftText(msg)}`, 5000);
  } else if (msg.type === 'adventure') {
    flash(`🎲 ${msg.name} utilise un dé d'aventure (${msg.side === 'pj' ? 'il passe chez toi' : 'il revient aux PJ'}) · ${adventureText(msg.white)}`, 5000);
  } else if (msg.type === 'adventure_refused') {
    flash(msg.reason, 4000);
  } else if (msg.type === 'move') {
    const token = state?.maps[msg.map]?.tokens[msg.id];
    if (!token) return;
    // Le plateau partage les objets de `state` : moveRemote met aussi l'état à jour.
    if (msg.map === viewMap) board.moveRemote(msg.id, msg.x, msg.y);
    else Object.assign(token, { x: msg.x, y: msg.y });
  } else if (msg.type === 'ping' && msg.map === viewMap && state) {
    const who = msg.by === 'gm' ? '' : state.characters[msg.by]?.name ?? '';
    board.ping(msg.x, msg.y, playerColor(state.characters, msg.by), who);
  } else if (msg.type === 'roll') {
    const outcome = OUTCOMES[msg.outcome]?.text;
    const die = (msg.die ?? 100) !== 100 ? ` d${msg.die}` : '';
    flash(`🎲 ${msg.secret ? 'Jet secret' : msg.name}${die}${msg.label ? ` (${msg.label})` : ''} : ${msg.value}${msg.target != null ? ` / ${msg.target} %` : ''}${outcome ? ` → ${outcome}` : ''}`, 8000);
  }
}

function showMap(name) {
  board.tool?.commit?.(); // une forme en cours est validée sur la carte où elle a été tracée
  viewMap = name;
  storage('jdr.mj.map', name);
  selected = null;
  render();
}

function select(key) {
  selected = key;
  board.select(key);
  if (!state) return;
  renderInspector();
  renderCharacters(currentMap());
  renderNpcs(currentMap());
}

// Message temporaire dans la barre d'aide, en bas de la carte.
function flash(text, duration = 3000) {
  $('#help').textContent = text;
  clearTimeout(helpTimer);
  helpTimer = setTimeout(() => { $('#help').textContent = toolHelp(); }, duration);
}

// Ping : montre un endroit de la carte des joueurs sur tous les écrans.
function ping(pt) {
  setPinging(false);
  if (viewMap !== state?.active_map) return flash('Le ping ne marche que sur la carte que voient les joueurs.');
  sendMap('ping', { x: Math.round(pt.x), y: Math.round(pt.y) });
}

function setPinging(on) {
  pinging = on;
  $('#ping-tool').classList.toggle('active', on);
  $('#viewport').classList.toggle('pinging', on);
  $('#help').textContent = toolHelp();
}

// Écran des parties

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function renderSaves() {
  $('#saves').hidden = !!save && !showSaves;
  $('#saves-close').hidden = !save;
  $('#game-name').textContent = save?.name ?? 'Écran MJ';
  document.title = save ? `${save.name} · Écran MJ` : 'Écran MJ';
  const list = $('#save-list');
  // On ne reconstruit pas la liste pendant que le MJ est en train de renommer une partie.
  if (list.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  list.replaceChildren();
  if (!saves.length) {
    el('p', 'hint', list).textContent = "Aucune partie pour l'instant. Donne un nom à ta première partie juste en dessous.";
  }
  for (const s of saves) {
    const current = s.id === save?.id;
    const li = el('li', current ? 'current' : '', list);
    const info = el('div', 'info', li);
    el('b', '', info).textContent = s.name;
    el('small', '', info).textContent = (current ? 'En cours · ' : '') + `dernière modif. le ${dateFormat.format(new Date(s.updated * 1000))}`;
    const actions = el('div', 'actions', li);
    const open = el('button', 'primary', actions);
    open.textContent = current ? 'Reprendre' : 'Ouvrir';
    open.onclick = () => current ? closeSaves() : send('save_open', { id: s.id });
    const rename = el('button', '', actions);
    rename.textContent = 'Renommer';
    rename.onclick = () => renameSave(info, s);
    if (!current) {
      const remove = el('button', 'danger', actions);
      remove.textContent = '×';
      remove.title = 'Supprimer la partie';
      remove.onclick = () => {
        if (confirm(`Supprimer la partie « ${s.name} » ?\nElle sera déplacée dans data/corbeille/.`)) send('save_delete', { id: s.id });
      };
    }
  }
}

function renameSave(info, s) {
  const input = el('input');
  input.type = 'text';
  input.maxLength = 60;
  input.value = s.name;
  info.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const finish = ok => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (ok && name && name !== s.name) send('save_rename', { id: s.id, name });
    input.blur();
    renderSaves();
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
}

function closeSaves() {
  showSaves = false;
  renderSaves();
}

// Rendu du panneau

function render() {
  const map = currentMap();
  $('#show-qr').checked = state.show_qr;
  if (viewAs && viewAs !== '*' && !state.characters[viewAs]) viewAs = null;
  board.viewers = viewAs === '*' ? Object.keys(state.characters) : viewAs ? [viewAs] : [];
  board.setMap(viewMap);
  if (map) board.update({ ...map, characters: state.characters, npcs: state.npcs });
  if (selected && !exists(selected, map)) selected = null;
  board.select(selected);
  board.setRange(turnRange(state.turn, viewMap, map?.grid, state.characters));
  renderTabs();
  renderBanner();
  renderMaps();
  renderMapSettings(map);
  renderToolOptions(map);
  renderAmbiance(map);
  renderTv();
  renderAdventurePanel();
  renderCharacters(map);
  renderTurn();
  renderMessages();
  renderNpcs(map);
  renderGallery();
  renderDice();
  renderInspector();
}

function exists(key, map) {
  const [kind, id] = key.split(':');
  if (kind === 'char') return !!state.characters[id];
  if (kind === 'npc') return !!state.npcs[id];
  return !!(map && board.item(key));
}

function renderTabs() {
  for (const button of document.querySelectorAll('.tabs button')) button.classList.toggle('on', button.dataset.tab === tab);
  $('#tab-play').hidden = tab !== 'play';
  $('#tab-dice').hidden = tab !== 'dice';
  $('#tab-prep').hidden = tab !== 'prep';
  const pending = Object.keys(state?.rolls ?? {}).length;
  document.querySelector('.tabs [data-tab=dice]').textContent = pending ? `Dés (${pending})` : 'Dés';
  const unread = state ? unreadReplies().length : 0;
  document.querySelector('.tabs [data-tab=play]').textContent = unread ? `Jouer (✉ ${unread})` : 'Jouer';
}

// Onglet Dés : qui doit lancer, jets en attente, derniers résultats.
// Rangée de boutons % / d4 / d6... ; `current` : le dé choisi.
function dieSeg(box, current, onpick, withPercent = true) {
  box.replaceChildren();
  for (const sides of DICE) {
    const b = el('button', sides === current ? 'on' : '', box);
    b.type = 'button';
    b.textContent = sides === 100 ? (withPercent ? '%' : 'd100') : `d${sides}`;
    b.title = sides === 100 ? 'Jet de % (d100)' : `Un d${sides}`;
    b.onclick = () => onpick(sides);
  }
}

function renderDice() {
  const characters = Object.values(state.characters);
  dieSeg($('#roll-die'), rollDie, sides => { rollDie = sides; renderDice(); });
  dieSeg($('#gm-die'), gmDie, sides => { gmDie = sides; renderDice(); }, false);
  for (const b of document.querySelectorAll('#free-dice button')) b.classList.toggle('on', (b.dataset.free === '1') === state.free_dice);
  const percent = rollDie === 100;
  $('#roll-pct-row').hidden = !percent;
  renderRollBase(percent);
  // Désavantage : proposé si au moins un des persos choisis en a un.
  const withDis = characters.filter(c => rollWho.has(c.id) && c.disadvantage);
  $('#roll-dis-row').hidden = !percent || !withDis.length;
  $('#roll-dis-text').textContent = `Appliquer le désavantage (−10 %) : ${withDis.map(c => c.name).join(', ')}`;
  for (const id of rollWho) if (!state.characters[id]) rollWho.delete(id);
  const who = $('#roll-who');
  who.replaceChildren();
  if (!characters.length) el('p', 'hint', who).textContent = 'Aucun perso pour le moment.';
  for (const c of characters) {
    const chip = el('button', rollWho.has(c.id) ? 'on' : '', who);
    chip.type = 'button';
    chip.style.setProperty('--c', playerColor(state.characters, c.id));
    thumb(chip, c.portrait, c.name);
    chip.append(c.name);
    if (c.advantage || c.disadvantage) {
      const mods = el('span', 'mods', chip);
      if (c.advantage) Object.assign(el('span', 'adv', mods), { textContent: '✚', title: 'A un avantage' });
      if (c.disadvantage) Object.assign(el('span', 'dis', mods), { textContent: '▬', title: 'A un désavantage' });
    }
    chip.onclick = () => {
      if (rollWho.has(c.id)) rollWho.delete(c.id);
      else rollWho.add(c.id);
      renderDice();
    };
  }
  $('#roll-all').textContent = characters.length && characters.every(c => rollWho.has(c.id)) ? 'Personne' : 'Tout le groupe';
  // Jet sur une stat : seuls les persos qui l'ont sur leur fiche lanceront.
  const rolling = percent && rollStat ? rollTargets().filter(t => t.target != null).length : rollWho.size;
  $('#roll-ask').disabled = !rolling;
  $('#roll-ask').textContent = rolling > 1 ? `Demander le jet (${rolling} joueurs)` : 'Demander le jet';

  const pending = Object.values(state.rolls ?? {}).sort((a, b) => a.created - b.created);
  $('#roll-pending-block').hidden = !pending.length;
  const list = $('#roll-pending');
  list.replaceChildren();
  for (const r of pending) {
    const c = state.characters[r.character_id];
    const li = el('li', '', list);
    thumb(li, c?.portrait, c?.name).style.boxShadow = `0 0 0 2px ${playerColor(state.characters, r.character_id)}`;
    const name = el('span', 'name', li);
    name.textContent = c?.name ?? '?';
    const posture = POSTURES[c?.posture];
    const die = r.die ?? 100;
    if (die !== 100) {
      el('small', '', name).textContent = `${r.label || 'Jet'} · d${die}`;
    } else {
      // Sans compter l'avantage : c'est le joueur qui choisit de l'utiliser au moment de lancer.
      const odds = rollOdds(r.target, c?.posture, r.disadvantage ? -10 : 0);
      el('small', '', name).textContent = `${r.label || 'Jet'}${r.detail ? ` (${rollDetailText(r.detail)})` : ''} · ${odds.target} %${odds.target !== r.target ? ` (base ${r.target})` : ''}${r.show_target ? '' : ' caché'}${posture ? ` · ${posture.icon}` : ''}${r.disadvantage ? ' ▬' : ''}${c?.advantage ? ' ✚' : ''}${odds.crit > 5 ? ` crit. 1-${odds.crit}` : ''}`;
    }
    button(li, 'Lancer', () => send('roll', { id: r.id })).title = 'Lancer les dés à sa place (s\'il n\'a pas son téléphone)';
    button(li, '×', () => send('roll_cancel', { id: r.id }), 'danger').title = 'Annuler ce jet';
  }

  const log = $('#roll-log');
  log.replaceChildren();
  if (!recentRolls.length) el('p', 'hint', log).textContent = 'Aucun jet pour le moment.';
  for (const r of recentRolls) {
    const li = el('li', r.secret ? 'secret' : '', log);
    const value = el('span', 'value', li);
    value.textContent = r.value;
    const die = r.die ?? 100;
    if (r.target != null) el('small', '', value).textContent = `/${r.target}`;
    else if (die !== 100) el('small', '', value).textContent = ` d${die}`;
    const name = el('span', 'name', li);
    name.textContent = `${r.secret ? `${r.name === 'MJ' ? 'MJ' : ''} (secret)`.trim() : r.name}${POSTURES[r.posture] ? ` ${POSTURES[r.posture].icon}` : ''}`;
    el('small', '', name).textContent = [
      r.label,
      r.target != null && !r.show_target && !r.secret ? '% caché' : '',
      r.advantage ? '✚ avantage' : '', r.disadvantage ? '▬ désavantage' : '',
    ].filter(Boolean).join(' · ') || ' ';
    const outcome = OUTCOMES[r.outcome];
    if (outcome || die === 100) {
      const text = el('span', `outcome ${outcome?.cls ?? ''}`, li);
      text.textContent = outcome?.text ?? 'Pas de %';
    }
  }
}

const stem = name => name.replace(/\.[^.]+$/, '');

function renderBanner() {
  const banner = $('#banner');
  // On ne reconstruit pas le menu des cartes pendant que le MJ s'en sert.
  if (banner.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
  banner.replaceChildren();
  if (!viewMap) {
    el('span', '', banner).textContent = 'Aucune carte : dépose une image dans le dossier maps/';
    return;
  }
  const maps = el('select', '', banner);
  maps.title = 'Carte affichée sur ton écran (● : celle des joueurs)';
  for (const name of files.maps) maps.add(new Option(`${name === state.active_map ? '● ' : ''}${stem(name)}`, name));
  maps.value = viewMap;
  maps.onchange = () => {
    maps.blur();
    showMap(maps.value);
  };
  const live = viewMap === state.active_map;
  el('span', live ? 'live' : '', banner).textContent = live ? 'Les joueurs la voient' : 'Les joueurs ne la voient pas';
  const button = el('button', live ? '' : 'primary', banner);
  button.textContent = live ? 'Masquer aux joueurs' : 'Montrer aux joueurs';
  button.onclick = () => send('set_active_map', { map: live ? null : viewMap });
  if (state.tv.curtain) chip(banner, 'curtain', 'Rideau baissé', 'Lever', () => sendTv({ curtain: false }));
  if (state.tv.show) chip(banner, 'show', `TV : ${state.tv.show.caption || fileLabel(state.tv.show.file)}`, '✕', () => sendTv({ show: null }));
}

function chip(parent, cls, text, action, onclick) {
  const node = el('span', `chip ${cls}`, parent);
  node.append(text);
  const button = el('button', '', node);
  button.textContent = action;
  button.onclick = onclick;
}

function renderMaps() {
  const list = $('#map-list');
  list.replaceChildren();
  for (const name of files.maps) {
    const li = el('li', name === viewMap ? 'current' : '', list);
    el('span', 'name', li).textContent = stem(name);
    if (name === state.active_map) el('span', 'badge', li).textContent = 'joueurs';
    li.onclick = () => showMap(name);
  }
}

function renderMapSettings(map) {
  const title = $('#map-title'), cell = $('#cell-size');
  title.disabled = cell.disabled = !map;
  title.placeholder = viewMap ? stem(viewMap) : '';
  if (map && title !== document.activeElement) title.value = map.title;
  if (map && cell !== document.activeElement) cell.value = map.grid.size;
  const viewAsSelect = $('#view-as');
  viewAsSelect.replaceChildren(new Option('Personne (tout voir)', ''), new Option('Le groupe (comme la TV)', '*'));
  for (const c of Object.values(state.characters)) viewAsSelect.add(new Option(c.name, c.id));
  viewAsSelect.value = viewAs ?? '';
}

function renderToolOptions(map) {
  const fog = toolName === 'fog', wall = toolName === 'wall', decor = toolName === 'decor';
  $('#tool-options').hidden = !fog && !wall && !decor;
  $('#fog-options').hidden = !fog;
  $('#wall-options').hidden = !wall;
  $('#decor-options').hidden = !decor;
  if (decor) {
    const kinds = $('#decor-kinds');
    kinds.replaceChildren();
    for (const [kind, d] of Object.entries(DECOR)) {
      const b = el('button', kind === decorKind ? 'on' : '', kinds);
      b.textContent = `${d.icon} ${d.label}`;
      b.onclick = () => { decorKind = kind; renderToolOptions(currentMap()); };
    }
    $('#decor-size-value').textContent = sizeText(Number($('#decor-size').value));
  }
  $('#fog-enabled').checked = !!map?.fog.enabled;
  $('#vision-enabled').checked = !!map?.vision;
  $('#brush-field').hidden = fogShape !== 'brush';
  $('#angle-field').hidden = fogShape === 'brush' || fogShape === 'circle';
  const cases = Number($('#brush').value);
  $('#brush-value').textContent = `${cases} case${cases > 1 ? 's' : ''}`;
}

// Ambiance de la carte affichée ici : ambiances toutes prêtes ou enregistrées, météo, lumière,
// teinte ; et les effets ponctuels.
function renderAmbiance(map) {
  $('#ambiance-block').hidden = !map;
  if (!map) return;
  const a = map.ambiance;
  $('#amb-map').textContent = viewMap === state.active_map ? Path(viewMap) : `${Path(viewMap)} (pas celle des joueurs)`;
  const same = p => ['weather', 'intensity', 'light', 'tint', 'flicker'].every(k => (p[k] ?? null) === (a[k] ?? null) || (k === 'intensity' && !a.weather));
  const presets = $('#amb-presets');
  presets.replaceChildren();
  for (const p of PRESETS) {
    const b = el('button', same(p.ambiance) ? 'on' : '', presets);
    b.textContent = p.name;
    b.onclick = () => sendMap('ambiance', { fields: p.ambiance });
  }
  for (const p of Object.values(state.presets ?? {}).sort((x, y) => x.name.localeCompare(y.name, 'fr'))) {
    const group = el('span', 'custom', presets);
    const b = el('button', same(p.ambiance) ? 'on' : '', group);
    b.textContent = p.name;
    b.onclick = () => sendMap('ambiance', { fields: p.ambiance });
    const x = el('button', '', group);
    x.textContent = '×';
    x.title = `Oublier l'ambiance « ${p.name} »`;
    x.onclick = () => { if (confirm(`Oublier l'ambiance « ${p.name} » ?`)) send('preset_remove', { id: p.id }); };
  }
  const weather = $('#amb-weather');
  if (!weather.options.length) {
    weather.add(new Option('Pas de météo', ''));
    for (const [k, label] of Object.entries(WEATHERS)) weather.add(new Option(label, k));
    $('#amb-tint').add(new Option('Pas de teinte', ''));
    for (const [k, label] of Object.entries(TINTS)) $('#amb-tint').add(new Option(label, k));
    for (const [k, label] of Object.entries(LIGHTS)) Object.assign(el('button', '', $('#amb-light')), { textContent: label, type: 'button' }).dataset.v = k;
    for (const [kind, label, placed] of FX) {
      const b = el('button', '', $('#fx-buttons'));
      b.type = 'button';
      b.dataset.fx = kind;
      b.textContent = placed ? `${label} ⌖` : label;
      b.title = placed ? 'Puis clique l\'endroit sur la carte' : 'Sur tout l\'écran, tout de suite';
      b.onclick = () => placed ? armEffect(fxArmed === kind ? null : kind) : sendMap('fx', { kind });
    }
  }
  weather.value = a.weather ?? '';
  for (const b of $('#amb-intensity').children) b.classList.toggle('on', Number(b.dataset.v) === a.intensity);
  $('#amb-intensity').classList.toggle('disabled', !a.weather);
  for (const b of $('#amb-light').children) b.classList.toggle('on', b.dataset.v === a.light);
  $('#amb-tint').value = a.tint ?? '';
  $('#amb-flicker').checked = !!a.flicker;
  for (const b of $('#fx-buttons').children) b.classList.toggle('armed', b.dataset.fx === fxArmed);
}
const Path = name => fileLabel(name);
const sizeText = cases => `${cases} case${cases > 1 ? 's' : ''}`;

// Effet ponctuel à placer : le prochain clic sur la carte le déclenche.
function armEffect(kind) {
  fxArmed = kind;
  if (kind) {
    if (pinging) setPinging(false);
    setTool('move');
    flash(`Clique l'endroit de la carte où déclencher : ${FX.find(f => f[0] === kind)[1]} (Échap pour annuler).`, 60000);
  } else $('#help').textContent = toolHelp();
  $('#viewport').classList.toggle('pinging', !!kind);
  if (state) renderAmbiance(currentMap());
}

function fireEffect(pt) {
  sendMap('fx', { kind: fxArmed, x: round(pt.x), y: round(pt.y) });
  armEffect(null);
}

// Qui a la main : son nom, son rayon pour ce tour (modifiable), et « Reprendre la main ».
function renderTurn() {
  const box = $('#turn-box');
  if (box.contains(document.activeElement)) return; // on tape dans le rayon
  const turn = state.turn;
  const c = turn && state.characters[turn.character_id];
  box.replaceChildren();
  box.classList.toggle('on', !!c);
  if (!c) {
    box.textContent = state.active_map
      ? 'Personne n\'a la main : aucun joueur ne peut bouger. ✋ sur un perso pour lui donner la main.'
      : 'Montre une carte aux joueurs pour donner la main à un perso.';
    return;
  }
  box.style.setProperty('--c', playerColor(state.characters, c.id));
  box.append('✋ ');
  el('b', '', box).textContent = c.name;
  box.append(' joue :');
  const radius = el('input', '', box);
  Object.assign(radius, { type: 'number', min: 0, max: 99, value: turn.radius, title: 'Rayon de déplacement pour ce tour (sa fiche n\'est pas modifiée)' });
  radius.onchange = () => { send('turn_radius', { radius: Math.max(0, Math.round(Number(radius.value) || 0)) }); radius.blur(); };
  box.append('cases');
  if (turn.x == null) el('span', '', box).textContent = '(pas encore sur la carte)';
  const take = el('button', '', box);
  take.textContent = 'Reprendre la main';
  take.onclick = () => send('turn', { character_id: null });
}

// Messages secrets : on retient (sur ce PC) jusqu'à quelle réponse de chaque joueur on a lu.
function readMarks() {
  try { return JSON.parse(storage('jdr.mj.msg-seen') || '{}'); } catch { return {}; }
}
function unreadReplies(cid = null) {
  const marks = readMarks();
  return (state.messages ?? []).filter(m => m.from === 'player' && (!cid || m.character_id === cid) && m.time > (marks[m.character_id] ?? 0));
}

function renderMessages() {
  const characters = Object.values(state.characters);
  if (!state.characters[msgWho]) msgWho = characters[0]?.id ?? null;
  // Nouvelle réponse d'un joueur : signalée en bas de la carte.
  const replies = (state.messages ?? []).filter(m => m.from === 'player');
  const newest = replies.at(-1);
  if (lastReply !== null && newest && newest.time > lastReply) {
    flash(`✉ ${state.characters[newest.character_id]?.name ?? 'Un joueur'} : ${newest.text}`, 8000);
  }
  lastReply = newest?.time ?? 0;

  const open = $('#msg-block').open;
  if (open && msgWho && unreadReplies(msgWho).length) {
    const marks = readMarks();
    marks[msgWho] = Math.max(...replies.filter(m => m.character_id === msgWho).map(m => m.time));
    storage('jdr.mj.msg-seen', JSON.stringify(marks));
  }
  const total = unreadReplies().length;
  $('#msg-unread').hidden = !total;
  $('#msg-unread').textContent = total;
  renderTabs();

  const who = $('#msg-who');
  who.replaceChildren();
  if (!characters.length) el('p', 'hint', who).textContent = 'Crée d\'abord des persos.';
  for (const c of characters) {
    const b = el('button', c.id === msgWho ? 'on' : '', who);
    b.type = 'button';
    b.style.setProperty('--c', playerColor(state.characters, c.id));
    b.textContent = c.name;
    const n = unreadReplies(c.id).length;
    if (n) el('span', 'unread', b).textContent = n;
    b.onclick = () => { msgWho = c.id; renderMessages(); $('#msg-text').focus(); };
  }
  const thread = $('#msg-thread');
  const atBottom = thread.scrollTop + thread.clientHeight >= thread.scrollHeight - 30;
  thread.replaceChildren();
  const mine = (state.messages ?? []).filter(m => m.character_id === msgWho);
  if (!mine.length) el('li', 'empty', thread).textContent = msgWho ? 'Aucun message pour le moment.' : '';
  for (const m of mine) {
    const li = el('li', m.from === 'gm' ? 'gm' : '', thread);
    li.append(m.text);
    const when = new Date(m.time * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    el('small', '', li).textContent = `${m.from === 'gm' ? 'Toi' : state.characters[m.character_id]?.name} · ${when}`;
  }
  if (atBottom) thread.scrollTop = thread.scrollHeight;
  $('#msg-send').disabled = !msgWho;
}

function renderTv() {
  const tv = state.tv;
  for (const button of document.querySelectorAll('#tv-follow button')) {
    button.classList.toggle('on', (button.dataset.follow === '1') === tv.follow);
  }
  const curtain = $('#curtain-toggle');
  curtain.classList.toggle('on', tv.curtain);
  curtain.textContent = tv.curtain ? 'Lever le rideau' : 'Baisser le rideau';
  $('#on-tv').hidden = !tv.show;
  if (tv.show) $('#on-tv span').textContent = `À l'écran : ${tv.show.caption || fileLabel(tv.show.file)}`;
}

// Montre une image sur la TV, ou la retire si c'est déjà elle qui est montrée.
function toggleOnTv(kind, file, caption) {
  const shown = state.tv.show;
  sendTv({ show: shown?.kind === kind && shown.file === file ? null : { kind, file, caption } });
}
const isOnTv = file => state.tv.show?.file === file;

function thumb(parent, portrait, name) {
  const node = el('span', 'thumb', parent);
  if (portrait) node.style.backgroundImage = `url("${portraitUrl(portrait)}")`;
  else node.textContent = (name || '?').slice(0, 1).toUpperCase();
  return node;
}

const statsText = o => STATS.filter(([k]) => o[`${k}_max`] > 0).map(([k, label]) => `${label} ${o[k]}/${o[`${k}_max`]}`).join(' · ');

// Liste de portraits : groups = [[titre, fichiers], ...].
function portraitSelect(select, value, groups) {
  select.replaceChildren(new Option('Sans portrait', ''));
  const shown = groups.filter(([, list]) => list.length);
  for (const [label, list] of shown) {
    const parent = shown.length > 1 ? el('optgroup', '', select) : select;
    if (parent !== select) parent.label = label;
    for (const p of list) parent.append(new Option(fileLabel(p), p));
  }
  select.value = groups.some(([, list]) => list.includes(value)) ? value : '';
}
const pcPortraits = () => [['Persos', files.portraits]];
const npcPortraits = () => [['PNJ (portraits/pnj/)', files.npc_portraits], ['Persos (portraits/)', files.portraits]];

function renderCharacters(map) {
  const list = $('#char-list');
  list.replaceChildren();
  const characters = Object.values(state.characters);
  if (!characters.length) el('p', 'hint', list).textContent = 'Aucun personnage pour le moment.';
  for (const c of characters) {
    const token = map && Object.values(map.tokens).find(t => t.character_id === c.id);
    const current = selected === `char:${c.id}` || (token && selected === `token:${token.id}`);
    const li = el('li', current ? 'current' : '', list);
    thumb(li, c.portrait, c.name).style.boxShadow = `0 0 0 2px ${playerColor(state.characters, c.id)}`;
    const name = el('span', 'name', li);
    name.textContent = c.name;
    el('small', '', name).textContent = [POSTURES[c.posture]?.icon, c.state ? `${stateLook(c.state).icon} ${c.state}` : '', c.advantage ? '✚' : '', c.disadvantage ? '▬' : '', statsText(c) || 'Clique pour sa fiche'].filter(Boolean).join(' ');
    // Tour de jeu : donner la main à ce perso (le seul joueur qui pourra bouger), ou la reprendre.
    const playing = state.turn?.character_id === c.id;
    li.classList.toggle('playing', playing);
    li.style.setProperty('--c', playerColor(state.characters, c.id));
    const hand = el('button', playing ? 'turn on' : 'turn', li);
    hand.textContent = '✋';
    hand.title = playing ? 'Reprendre la main (plus personne ne bouge)' : `Donner la main à ${c.name} : lui seul peut bouger, de ${c.move ?? 6} cases`;
    hand.onclick = e => {
      e.stopPropagation();
      send('turn', { character_id: playing ? null : c.id });
    };
    if (map) {
      const place = el('button', '', li);
      place.textContent = token ? 'Voir' : 'Placer';
      place.onclick = e => {
        e.stopPropagation();
        if (token) focusToken(token);
        else select(`token:${addToken({ character_id: c.id })}`);
      };
    }
    const remove = el('button', 'danger', li);
    remove.textContent = '×';
    remove.title = 'Supprimer le personnage';
    remove.onclick = e => {
      e.stopPropagation();
      if (confirm(`Supprimer ${c.name} ? Son token sera retiré de toutes les cartes.`)) send('char_remove', { id: c.id });
    };
    li.onclick = () => token ? focusToken(token) : select(`char:${c.id}`);
  }
  $('#place-all').hidden = !map || !characters.length || characters.every(c => Object.values(map.tokens).some(t => t.character_id === c.id));
  portraitSelect($('#char-portrait'), $('#char-portrait').value, pcPortraits());
  // Fiches pas encore données à un perso, pour en créer un depuis sa fiche.
  const sheetSelect = $('#char-sheet');
  const free = files.sheets.filter(s => !characters.some(c => c.sheet === s.id));
  const current = sheetSelect.value;
  sheetSelect.replaceChildren(new Option(free.length ? 'Depuis une fiche... (facultatif)' : 'Pas de fiche libre dans joueurs/', ''));
  for (const s of free) sheetSelect.add(new Option(sheetLabel(s), s.id));
  sheetSelect.value = free.some(s => s.id === current) ? current : '';
}

function renderNpcs(map) {
  const list = $('#npc-list');
  list.replaceChildren();
  // Les uniques d'abord, puis les génériques, chacun par ordre alphabétique.
  const npcs = Object.values(state.npcs).sort((a, b) => (b.unique - a.unique) || a.name.localeCompare(b.name, 'fr'));
  if (!npcs.length) el('p', 'hint', list).textContent = 'Aucun PNJ pour le moment.';
  let group = null;
  for (const n of npcs) {
    if (group !== n.unique) {
      group = n.unique;
      el('li', 'sub', list).textContent = n.unique ? 'Uniques' : 'Génériques';
    }
    const tokens = map ? Object.values(map.tokens).filter(t => t.npc_id === n.id) : [];
    const current = selected === `npc:${n.id}` || tokens.some(t => selected === `token:${t.id}`);
    const li = el('li', current ? 'current' : '', list);
    thumb(li, n.portrait, n.name);
    const name = el('span', 'name', li);
    name.textContent = n.name;
    el('small', '', name).textContent = n.unique
      ? statsText(n) || 'Clique pour sa fiche'
      : [...STATS.filter(([k]) => n[`${k}_max`] > 0).map(([k, label]) => `${label} ${n[`${k}_max`]}`),
         tokens.length ? `${tokens.length} sur la carte` : ''].filter(Boolean).join(' · ') || 'Modèle';
    if (n.portrait) {
      const tv = el('button', isOnTv(n.portrait) ? 'on' : '', li);
      tv.textContent = 'TV';
      tv.title = isOnTv(n.portrait) ? 'Retirer de la TV' : 'Montrer son portrait sur la TV';
      tv.onclick = e => {
        e.stopPropagation();
        toggleOnTv('portrait', n.portrait, n.name);
      };
    }
    const onMap = n.unique && tokens[0];
    if (map) {
      const place = el('button', '', li);
      place.textContent = onMap ? 'Voir' : 'Poser';
      place.title = onMap ? 'Centrer la vue sur son token' : 'Poser un token au centre de la vue';
      place.onclick = e => {
        e.stopPropagation();
        if (onMap) focusToken(onMap);
        else placeNpc(n);
      };
    }
    li.onclick = () => onMap ? focusToken(onMap) : select(`npc:${n.id}`);
  }
  // Formulaire de création
  for (const button of document.querySelectorAll('#npc-kind button')) button.classList.toggle('on', (button.dataset.unique === '1') === npcUnique);
  const portrait = $('#npc-portrait');
  portraitSelect(portrait, portrait.value, npcPortraits());
}

function renderGallery() {
  const gallery = $('#gallery');
  gallery.replaceChildren();
  if (!files.images.length) {
    el('p', 'hint', gallery).innerHTML = 'Dépose dans le dossier <code>images/</code> ce que tu veux montrer sur la TV : lettre, objet, lieu...';
    return;
  }
  for (const file of files.images) {
    const button = el('button', isOnTv(file) ? 'on' : '', gallery);
    button.style.backgroundImage = `url("${imageUrl(file)}")`;
    button.title = isOnTv(file) ? 'Retirer de la TV' : 'Montrer sur la TV';
    el('span', '', button).textContent = fileLabel(file);
    button.onclick = () => toggleOnTv('image', file, fileLabel(file));
  }
}

// Inspecteur (fiche de ce qui est sélectionné)

function field(parent, label, input) {
  const wrapper = el('label', '', parent);
  wrapper.append(label, input);
  return input;
}

function checkbox(parent, label, checked, onchange) {
  const wrapper = el('label', 'check', parent);
  const input = el('input', '', wrapper);
  input.type = 'checkbox';
  input.checked = checked;
  wrapper.append(label);
  input.onchange = () => onchange(input.checked);
  return input;
}

function button(parent, label, onclick, cls = '') {
  const node = el('button', cls, parent);
  node.textContent = label;
  node.onclick = onclick;
  return node;
}

function renderInspector() {
  const box = $('#inspector');
  // On ne reconstruit pas pendant que le MJ est en train de taper dedans.
  const active = box.contains(document.activeElement) ? document.activeElement : null;
  // Le champ « Nouvel objet » vide ne compte pas : le curseur y est remis juste après.
  const inAddField = !!active?.closest('.item-form') && active.type === 'text';
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(active?.tagName) && !(inAddField && !active.value);
  if (box.dataset.key === (selected ?? '') && typing) return;
  const [kind, id] = selected?.split(':') ?? [];
  const character = kind === 'char' && state.characters[id];
  const npc = kind === 'npc' && state.npcs[id];
  const item = character || npc || (selected && board.item(selected));
  box.replaceChildren();
  box.dataset.key = selected ?? '';
  box.hidden = !item;
  if (!item) return;
  if (character) {
    el('h3', '', box).textContent = character.name;
    el('p', 'hint', box).textContent = "Ce perso n'est pas sur cette carte.";
    characterSheet(box, character);
  } else if (npc) npcInspector(box, npc);
  else if (kind === 'note') noteInspector(box, item);
  else if (kind === 'decor') decorInspector(box, item);
  else if (kind === 'wall') wallInspector(box, item);
  else tokenInspector(box, item);
  if (inAddField) box.querySelector('.item-form input[type=text]')?.focus();
}

// Décor animé posé sur la carte : type, taille, caché aux joueurs.
function decorInspector(box, decor) {
  const update = fields => sendMap('decor_update', { id: decor.id, fields });
  const title = el('h3', '', box);
  title.append(`Décor : ${DECOR[decor.kind]?.icon ?? ''} ${DECOR[decor.kind]?.label ?? decor.kind}`);
  if (decor.hidden) el('span', 'badge', title).textContent = 'caché';
  const kind = field(box, 'Type', el('select'));
  for (const [k, d] of Object.entries(DECOR)) kind.add(new Option(`${d.icon} ${d.label}`, k));
  kind.value = decor.kind;
  kind.onchange = () => update({ kind: kind.value });
  const size = el('input');
  Object.assign(size, { type: 'range', min: 0.25, max: 8, step: 0.25, value: decor.size });
  field(box, `Taille : ${sizeText(decor.size)} de rayon`, size);
  const label = size.parentNode.firstChild;
  const sendSize = throttle(v => update({ size: v }), 150);
  size.oninput = () => {
    label.textContent = `Taille : ${sizeText(Number(size.value))} de rayon`;
    sendSize(Number(size.value));
  };
  size.onchange = () => size.blur();
  checkbox(box, 'Caché aux joueurs', !!decor.hidden, hidden => update({ hidden }));
  const row = el('div', 'row', box);
  button(row, 'Dupliquer', () => {
    const id = uid();
    sendMap('decor_add', { decor: { ...decor, id, x: decor.x + currentMap().grid.size } });
    select(`decor:${id}`);
  });
  button(row, 'Supprimer', removeSelected, 'danger');
}

function noteInspector(box, note) {
  el('h3', '', box).textContent = 'Note MJ (invisible aux joueurs)';
  const area = el('textarea', '', box);
  area.value = note.text;
  area.placeholder = 'Piège, trésor, PNJ...';
  const save = throttle(() => sendMap('note_update', { id: note.id, fields: { text: area.value } }), 300);
  area.oninput = save;
  button(box, 'Supprimer la note', () => { sendMap('note_remove', { id: note.id }); select(null); }, 'danger');
  if (focusNote) {
    focusNote = false;
    area.focus();
  }
}

function wallInspector(box, wall) {
  const kind = wall.kind ?? 'wall';
  const update = fields => sendMap('wall_update', { id: wall.id, fields });
  el('h3', '', box).textContent = Object.fromEntries(WALL_KINDS)[kind];
  el('p', 'hint', box).textContent = {
    wall: 'Bloque la vue et le passage des joueurs quand les murs sont actifs.',
    door: 'Fermée, elle bloque la vue et le passage. Ouverte, elle laisse tout passer, mais la vue au-delà est réduite à un tiers.',
    window: 'Laisse passer la vue (réduite à un tiers au-delà), mais pas les tokens des joueurs.',
    threshold: 'Invisible pour les joueurs et ne bloque rien : la distance de vue qui reste au-delà est divisée par trois.',
  }[kind];

  const type = field(box, 'Type', el('select'));
  for (const [value, label] of WALL_KINDS) {
    const option = new Option(label, value);
    // Une porte est un seul segment : une ligne brisée ne peut pas en devenir une.
    option.disabled = value === 'door' && wall.points.length !== 2;
    type.add(option);
  }
  type.value = kind;
  type.onchange = () => update({ kind: type.value });

  if (kind === 'door') {
    button(box, wall.open ? 'Fermer la porte' : 'Ouvrir la porte', () => update({ open: !wall.open }), 'primary');
    checkbox(box, 'Verrouillée (les joueurs ne peuvent pas l\'ouvrir)', !!wall.locked, locked => update({ locked }));
  }
  button(box, 'Supprimer', removeSelected, 'danger');
}

function sizeSelect(parent, value, onchange, label = 'Taille') {
  const size = field(parent, label, el('select'));
  for (const [v, text] of SIZES) size.add(new Option(text, v));
  size.value = value;
  size.onchange = () => onchange(Number(size.value));
}

function tokenInspector(box, token) {
  const character = token.character_id && state.characters[token.character_id];
  const npc = token.npc_id && state.npcs[token.npc_id];
  const unique = npc?.unique ? npc : null;
  const owner = character || unique || token;
  const updateToken = fields => sendMap('token_update', { id: token.id, fields });
  // Pour un perso joueur ou un PNJ unique, nom et portrait sont ceux de sa fiche (communs à toutes les cartes).
  const update = character ? fields => send('char_update', { id: character.id, fields })
    : unique ? fields => send('npc_update', { id: unique.id, fields })
    : updateToken;

  const title = el('h3', '', box);
  title.append(character ? 'Personnage joueur' : unique ? 'PNJ unique' : npc ? 'PNJ générique' : 'Token');
  if (token.hidden) el('span', 'badge', title).textContent = 'caché';

  const name = field(box, 'Nom', el('input'));
  name.type = 'text';
  name.maxLength = 60;
  name.value = owner.name;
  name.onchange = () => update({ name: name.value });

  const portrait = field(box, 'Portrait', el('select'));
  portraitSelect(portrait, owner.portrait, character ? pcPortraits() : npcPortraits());
  portrait.onchange = () => update({ portrait: portrait.value || null });

  sizeSelect(box, token.size, size => updateToken({ size }));
  checkbox(box, 'Caché aux joueurs', token.hidden, hidden => updateToken({ hidden }));
  if (token.hidden) {
    // Embuscade : le token apparaît aux joueurs dans un nuage de fumée.
    button(box, '💨 Révéler avec fumée', () => {
      const half = token.size * currentMap().grid.size / 2;
      updateToken({ hidden: false });
      sendMap('fx', { kind: 'apparition', x: round(token.x + half), y: round(token.y + half) });
    }).title = 'Le token apparaît aux joueurs dans un « pouf » de fumée';
  }

  if (!character && !unique) {
    // PNJ générique ou token libre : ses propres barres, que les joueurs ne voient jamais.
    el('h4', '', box).textContent = 'Barres (dernier champ : max)';
    const sendStats = (type, data) => type === 'max'
      ? updateToken({ [`${data.stat}_max`]: data.value })
      : sendMap('token_stat', { id: token.id, ...data });
    renderStats(el('div', 'stats', box), { ...token, name: token.name || 'ce token' }, sendStats, { gm: true });
    postureField(box, token, updateToken);
    if (npc) {
      const link = el('a', 'link', box);
      link.textContent = `Modèle : ${npc.name}`;
      link.onclick = () => select(`npc:${npc.id}`);
    }
  }

  const row = el('div', 'row', box);
  if (owner.portrait && !character) {
    button(row, isOnTv(owner.portrait) ? 'Retirer de la TV' : 'Montrer à la TV', () => toggleOnTv('portrait', owner.portrait, owner.name));
  }
  if (!character && !unique) button(row, 'Dupliquer', () => duplicate(token, npc));
  button(row, character || unique ? 'Retirer de la carte' : 'Supprimer', removeSelected, 'danger');

  if (character) characterSheet(box, character);
  if (unique) npcSheet(box, unique);
  else if (npc) npcStats(box, npc, `Statistiques (modèle ${npc.name}, communes à ses tokens)`);
}

// Fiche d'un perso joueur : barres (le MJ fixe les max) et inventaire, modifiables aussi par le joueur.
function characterSheet(box, character) {
  const sendSheet = (type, data) => type === 'max'
    ? send('char_update', { id: character.id, fields: { [`${data.stat}_max`]: data.value } })
    : send(type, { character: character.id, ...data });
  el('h4', '', box).textContent = 'Barres (dernier champ : max)';
  renderStats(el('div', 'stats', box), character, sendSheet, { gm: true });
  el('h4', '', box).textContent = 'Posture (le joueur peut aussi la changer)';
  postureSeg(box, character.posture, posture => send('posture', { character: character.id, posture }));
  el('h4', '', box).textContent = 'Avantage et désavantage (perdus une fois utilisés)';
  const mods = el('div', 'mod-checks', box);
  const update = fields => send('char_update', { id: character.id, fields });
  checkbox(mods, '✚ Avantage : +10 % sur un jet, quand le joueur veut', !!character.advantage, advantage => update({ advantage }));
  checkbox(mods, '▬ Désavantage : −10 % sur un jet, quand tu l\'appliques', !!character.disadvantage, disadvantage => update({ disadvantage }));
  const vision = field(box, 'Vision en cases (0 = jusqu\'aux murs)', el('input'));
  vision.type = 'number';
  vision.min = 0;
  vision.max = 200;
  vision.step = 1;
  vision.value = character.vision ?? 0;
  vision.onchange = () => {
    const value = Math.max(0, Math.round(Number(vision.value) || 0));
    send('char_update', { id: character.id, fields: { vision: value } });
  };
  const move = field(box, 'Déplacement en cases (quand il a la main)', el('input'));
  Object.assign(move, { type: 'number', min: 0, max: 99, step: 1, value: character.move ?? 6 });
  move.onchange = () => send('char_update', { id: character.id, fields: { move: Math.max(0, Math.round(Number(move.value) || 0)) } });
  sheetField(box, character);
  if (character.profile) {
    el('h4', '', box).textContent = 'Fiche du perso';
    renderProfile(el('div', 'profile', box), character, sendSheet, { party: Object.values(state.characters) });
  }
  el('h4', '', box).textContent = 'Inventaire';
  renderInventory(el('div', '', box), character, sendSheet);
}

// Posture d'un PNJ (unique : sa fiche ; générique : chaque token la sienne), et si les joueurs la voient.
function postureField(box, holder, update) {
  el('h4', '', box).textContent = 'Posture';
  postureSeg(box, holder.posture, posture => update({ posture }));
  checkbox(box, 'Posture visible aux joueurs', holder.posture_visible !== false, posture_visible => update({ posture_visible }));
}

// Fiche PDF du perso (dossier fiches/) : le joueur l'ouvre depuis sa Fiche, sur son téléphone.
// Fiche d'un perso dans joueurs/ : « Durgrim Casse-Roc (dugrim) · JSON + PDF ».
const sheetLabel = s => `${s.name}${s.name !== s.id ? ` (${s.id})` : ''} · ${[s.json && 'JSON', s.pdf && 'PDF'].filter(Boolean).join(' + ')}${s.error ? ' ⚠' : ''}`;

// Fiche du perso : son JSON remplit la fiche (nom, barres, stats, dons...), son PDF s'ouvre sur le téléphone.
function sheetField(box, character) {
  const row = el('div', 'pdf', box);
  const select = field(row, 'Fiche (dossier joueurs/)', el('select'));
  select.add(new Option(files.sheets.length ? 'Aucune' : 'Aucune (dossier joueurs/ vide)', ''));
  for (const s of files.sheets) select.add(new Option(sheetLabel(s), s.id));
  const info = files.sheets.find(s => s.id === character.sheet);
  if (character.sheet && !info) select.add(new Option(`${character.sheet} (introuvable)`, character.sheet));
  select.value = character.sheet ?? '';
  select.title = 'Choisir une fiche remplace le nom, les PV, la psy et la posture du perso par ceux de la fiche';
  select.onchange = () => send('char_update', { id: character.id, fields: { sheet: select.value || null } });
  if (character.sheet_pdf) {
    const open = el('a', '', row);
    open.textContent = 'PDF';
    open.href = sheetUrl(character.sheet_pdf);
    open.target = '_blank';
  }
  if (info?.error) el('p', 'sheet-error', box).textContent = `⚠ joueurs/json/${info.id}.json : ${info.error}${character.profile ? ' (la dernière version valide reste utilisée)' : ''}`;
  else if (info && !info.json) el('p', 'hint', box).textContent = `Pas de joueurs/json/${info.id}.json : seul le PDF est relié.`;
}

// Base d'un jet de % : un % choisi par le MJ, ou une stat de la fiche (+ compétence + malus / bonus).
function renderRollBase(percent) {
  const seg = $('#roll-base');
  seg.hidden = !percent;
  seg.replaceChildren();
  for (const [key, label] of [[null, '% fixe'], ...SCORES]) {
    const b = el('button', key === rollStat ? 'on' : '', seg);
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => { rollStat = key; renderDice(); };
  }
  const stat = percent && rollStat;
  $('#roll-stat-row').hidden = !stat;
  $('#roll-target-label').hidden = !!stat;
  $('#roll-preview').hidden = !stat || !rollWho.size;
  if (!stat) return;

  // Compétences des persos choisis (de tous s'il n'y en a aucun), regroupées par nom.
  const pool = Object.values(state.characters).filter(c => !rollWho.size || rollWho.has(c.id));
  const skills = new Map();
  for (const c of pool) {
    for (const s of c.profile?.competences ?? []) {
      const key = plainName(s.nom);
      if (!skills.has(key)) skills.set(key, { nom: s.nom, who: [] });
      skills.get(key).who.push(`${c.name.split(' ')[0]} ${s.bonus < 0 ? '−' : '+'}${Math.abs(s.bonus)}`);
    }
  }
  const select = $('#roll-skill');
  const options = [...skills.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const signature = JSON.stringify(options);
  if (select.dataset.v !== signature) {
    const current = select.value;
    select.dataset.v = signature;
    select.replaceChildren(new Option(options.length ? 'Sans compétence' : 'Aucune compétence sur leurs fiches', ''));
    for (const s of options) select.add(new Option(`${s.nom} (${s.who.join(', ')})`, s.nom));
    select.value = options.some(s => s.nom === current) ? current : '';
  }

  const preview = $('#roll-preview');
  preview.replaceChildren();
  for (const t of rollTargets()) {
    const li = el('li', t.target == null ? 'skip' : '', preview);
    li.style.setProperty('--c', playerColor(state.characters, t.character.id));
    el('b', '', li).textContent = t.character.name;
    li.append(t.target == null ? ` : pas de ${SCORES.find(([k]) => k === rollStat)[1]} sur sa fiche, pas de jet`
      : ` : ${rollDetailText(t.detail)} = ${t.target} %`);
  }
}

// Nom sans accents ni majuscules, pour reconnaître une compétence d'une fiche à l'autre (comme plain dans server.py).
const plainName = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const rollModifier = () => Math.max(-100, Math.min(100, Math.round(Number($('#roll-mod').value) || 0)));

// % de chaque perso choisi pour un jet sur une stat (comme op_roll_request dans server.py), sans la
// posture ni l'avantage, qui comptent au moment du lancer. target null : pas cette stat sur sa fiche.
function rollTargets() {
  const skill = plainName($('#roll-skill').value);
  const modifier = rollModifier();
  return [...rollWho].map(id => state.characters[id]).filter(Boolean).map(character => {
    const p = character.profile;
    if (p?.[rollStat] == null) return { character, target: null };
    const found = skill ? p.competences.find(s => plainName(s.nom) === skill) : null;
    // Son état (Tempête, Lame...) : bonus ou malus sur cette stat, comme op_roll_request dans server.py.
    const stateBonus = stateOf(character)?.mods[rollStat] ?? 0;
    const detail = { stat: rollStat, value: p[rollStat], skill: found?.nom ?? null, bonus: found?.bonus ?? 0, modifier,
      state: stateBonus ? character.state : null, state_bonus: stateBonus };
    return { character, detail, target: Math.max(0, Math.min(100, detail.value + detail.bonus + modifier + stateBonus)) };
  });
}

// Statistiques d'un PNJ (sur le modèle des fiches de perso) : niveau, Physique / Social / Mental
// en %, et le reste en texte libre. Pour un générique, ce sont celles du modèle, communes à ses tokens.
function npcStats(box, npc, title = 'Statistiques (toi seul)') {
  const update = fields => send('npc_update', { id: npc.id, fields });
  el('h4', '', box).textContent = title;
  const scores = el('div', 'scores', box);
  for (const [key, label, max] of [['level', 'Niveau', 99], ['physique', 'Physique', 100], ['social', 'Social', 100], ['mental', 'Mental', 100]]) {
    const input = field(scores, label, el('input'));
    input.type = 'number';
    input.min = 0;
    input.max = max;
    input.placeholder = key === 'level' ? '–' : '%';
    input.title = key === 'level' ? 'Niveau' : `${label} en %`;
    input.value = npc[key] ?? '';
    input.onchange = () => {
      const v = Math.round(Number(input.value));
      update({ [key]: input.value.trim() === '' || !Number.isFinite(v) ? null : Math.max(0, Math.min(max, v)) });
    };
  }
  const traits = el('textarea', '', box);
  traits.value = npc.traits ?? '';
  traits.placeholder = 'Compétences, dons, équipement...\nEx. : Intimidation +15 %\nFeu d\'enfer (3 PSY) : 1d8 + 3 de feu sur une zone';
  traits.style.minHeight = '120px';
  traits.oninput = throttle(() => update({ traits: traits.value }), 400);
}

// Fiche d'un PNJ (depuis la liste des PNJ).
function npcInspector(box, npc) {
  const update = fields => send('npc_update', { id: npc.id, fields });
  const title = el('h3', '', box);
  title.append(npc.name);
  el('span', 'badge', title).textContent = npc.unique ? 'Unique' : 'Générique';
  el('p', 'hint', box).textContent = npc.unique
    ? 'Ses PV et sa psy le suivent sur toutes les cartes. Les joueurs ne les voient jamais.'
    : 'Modèle : chaque token posé part avec ces maximums, barres pleines, et a ensuite ses propres PV. Les joueurs ne les voient jamais.';

  const name = field(box, 'Nom', el('input'));
  name.type = 'text';
  name.maxLength = 60;
  name.value = npc.name;
  name.onchange = () => update({ name: name.value });
  const portrait = field(box, 'Portrait', el('select'));
  portraitSelect(portrait, npc.portrait, npcPortraits());
  portrait.onchange = () => update({ portrait: portrait.value || null });
  sizeSelect(box, npc.size, size => update({ size }), 'Taille du token');

  const row = el('div', 'row', box);
  if (currentMap()) button(row, 'Poser sur la carte', () => placeNpc(npc), 'primary');
  if (npc.portrait) button(row, isOnTv(npc.portrait) ? 'Retirer de la TV' : 'Montrer à la TV', () => toggleOnTv('portrait', npc.portrait, npc.name));

  if (npc.unique) npcSheet(box, npc);
  else {
    el('h4', '', box).textContent = 'Barres des tokens posés (0 = pas de barre)';
    const maxes = el('div', 'maxes', box);
    for (const [key, label] of STATS) {
      const input = field(maxes, `${label} max`, el('input'));
      input.type = 'number';
      input.min = 0;
      input.max = 9999;
      input.value = npc[`${key}_max`];
      input.onchange = () => {
        const v = Math.round(Number(input.value));
        if (Number.isFinite(v)) update({ [`${key}_max`]: Math.max(0, v) });
      };
    }
    npcStats(box, npc);
    notesField(box, npc);
  }

  button(box, 'Supprimer ce PNJ', () => {
    const message = npc.unique
      ? `Supprimer ${npc.name} ? Son token sera retiré de toutes les cartes.`
      : `Supprimer le modèle « ${npc.name} » ? Les tokens déjà posés restent sur les cartes.`;
    if (confirm(message)) {
      send('npc_remove', { id: npc.id });
      select(null);
    }
  }, 'danger');
}

// Barres et notes d'un PNJ unique (dans sa fiche et dans celle de son token).
function npcSheet(box, npc) {
  const sendStats = (type, data) => type === 'max'
    ? send('npc_update', { id: npc.id, fields: { [`${data.stat}_max`]: data.value } })
    : send('npc_stat', { id: npc.id, ...data });
  el('h4', '', box).textContent = 'Barres (dernier champ : max)';
  renderStats(el('div', 'stats', box), npc, sendStats, { gm: true });
  postureField(box, npc, fields => send('npc_update', { id: npc.id, fields }));
  npcStats(box, npc);
  notesField(box, npc);
}

function notesField(box, npc) {
  el('h4', '', box).textContent = 'Notes (toi seul)';
  const area = el('textarea', '', box);
  area.value = npc.notes;
  area.placeholder = 'Caractère, secrets, capacités...';
  area.style.minHeight = '70px';
  area.oninput = throttle(() => send('npc_update', { id: npc.id, fields: { notes: area.value } }), 400);
}

// Actions

// Pose un token au centre de la vue, décalé de (dx, dy) cases. Renvoie son id.
function addToken(fields, dx = 0, dy = 0) {
  const grid = currentMap().grid;
  const size = fields.size ?? DEFAULT_SIZE;
  const center = board.viewCenter();
  const half = size * grid.size / 2;
  const id = uid();
  const x = Math.round(center.x - half + dx * grid.size), y = Math.round(center.y - half + dy * grid.size);
  sendMap('token_add', { token: { name: '', portrait: null, size, hidden: false, ...fields, id, x, y } });
  return id;
}

// Premier « Gobelin N » libre sur la carte.
function nextName(map, npc) {
  const used = new Set(Object.values(map.tokens).filter(t => t.npc_id === npc.id).map(t => t.name));
  let n = 1;
  while (used.has(`${npc.name} ${n}`)) n++;
  return `${npc.name} ${n}`;
}

function placeNpc(npc) {
  const map = currentMap();
  if (!map) return;
  const hidden = $('#add-hidden').checked;
  const fields = { npc_id: npc.id, name: npc.name, portrait: npc.portrait, size: npc.size, hidden };
  if (npc.unique) return select(`token:${addToken(fields)}`);
  // Générique : les suivants se rangent à côté, en lignes de cinq.
  const count = Object.values(map.tokens).filter(t => t.npc_id === npc.id).length;
  const id = addToken({ ...fields, name: nextName(map, npc) }, (count % 5) * npc.size, Math.floor(count / 5) * npc.size);
  select(`token:${id}`);
}

function duplicate(token, npc) {
  const map = currentMap();
  const id = uid();
  const shift = token.size * map.grid.size;
  sendMap('token_add', { token: { ...token, id, x: token.x + shift, name: npc ? nextName(map, npc) : token.name } });
  select(`token:${id}`);
}

function focusToken(token) {
  select(`token:${token.id}`);
  const half = token.size * currentMap().grid.size / 2;
  board.focus(token.x + half, token.y + half);
}

function removeSelected() {
  if (!selected) return;
  const [kind, id] = selected.split(':');
  if (kind === 'char' || kind === 'npc') return; // une fiche se supprime depuis la fiche elle-même
  sendMap(`${kind}_remove`, { id });
  select(null);
}

// Outils (brouillard, notes, murs)

const brushRadius = () => Number($('#brush').value) * currentMap().grid.size / 2;
const round = v => Math.round(v * 10) / 10;

// Formes du brouillard : rectangle, triangle, cercle. Une fois tracée, la forme reste en
// brouillon : on peut la déplacer, la tourner et la redimensionner avant de la valider.

const HANDLE = 7; // rayon des poignées, en pixels à l'écran
const ROTATE_GAP = 30; // distance entre la forme et sa poignée de rotation, en pixels à l'écran
const MIN_SIZE = 4;
const rad = deg => (deg * Math.PI) / 180;
const normAngle = deg => Math.round(((((deg + 180) % 360) + 360) % 360) - 180);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Repère de la forme (centré, tourné de d.angle) <-> coordonnées de l'image.
function toWorld(d, lx, ly) {
  const c = Math.cos(rad(d.angle)), s = Math.sin(rad(d.angle));
  return { x: d.cx + lx * c - ly * s, y: d.cy + lx * s + ly * c };
}
function toLocal(d, p) {
  const c = Math.cos(rad(d.angle)), s = Math.sin(rad(d.angle));
  const dx = p.x - d.cx, dy = p.y - d.cy;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

// Sommets d'un rectangle ou d'un triangle (pointe vers le « haut » de la forme).
function vertices(d) {
  const w = d.w / 2, h = d.h / 2;
  const local = d.kind === 'tri' ? [[0, -h], [w, h], [-w, h]] : [[-w, -h], [w, -h], [w, h], [-w, h]];
  return local.map(([x, y]) => toWorld(d, x, y));
}

function insideDraft(d, p) {
  const l = toLocal(d, p);
  if (d.kind === 'circle') return Math.hypot(l.x, l.y) <= d.w / 2;
  if (Math.abs(l.x) > d.w / 2 || Math.abs(l.y) > d.h / 2) return false;
  // Triangle : la largeur grandit de 0 (pointe) à w (base).
  return d.kind !== 'tri' || Math.abs(l.x) <= (d.w / 2) * ((l.y + d.h / 2) / d.h);
}

function shapeTool(kind) {
  let draft = null; // { kind, mode, cx, cy, w, h, angle } ; pour le cercle, w = h = diamètre
  let action = null;
  const layer = svg('g', {}, board.overlay);
  const px = n => n / board.scale; // pixels écran -> pixels image

  const rotateHandle = () => toWorld(draft, 0, -draft.h / 2 - px(ROTATE_GAP));
  const resizeHandle = () => draft.kind === 'circle' ? toWorld(draft, draft.w / 2, 0) : toWorld(draft, draft.w / 2, draft.h / 2);

  function render() {
    layer.replaceChildren();
    $('#help').textContent = draft && action?.type !== 'draw'
      ? 'Glisse la forme pour la déplacer, la poignée ronde pour la tourner (Maj : par 15°), la carrée pour la redimensionner. Entrée ou clic ailleurs pour valider, Échap pour annuler.'
      : toolHelp();
    if (!draft) return;
    const cls = `preview shape ${draft.mode}`;
    if (draft.kind === 'circle') svg('circle', { cx: draft.cx, cy: draft.cy, r: draft.w / 2, class: cls }, layer);
    else svg('polygon', { points: vertices(draft).map(p => `${p.x},${p.y}`).join(' '), class: cls }, layer);
    if (action?.type === 'draw') return;
    if (draft.kind !== 'circle') {
      const top = toWorld(draft, 0, -draft.h / 2), knob = rotateHandle();
      svg('line', { x1: top.x, y1: top.y, x2: knob.x, y2: knob.y, class: 'handle-line' }, layer);
      svg('circle', { cx: knob.x, cy: knob.y, r: px(HANDLE), class: 'handle' }, layer);
    }
    const corner = resizeHandle(), size = px(HANDLE * 1.8);
    svg('rect', {
      x: corner.x - size / 2, y: corner.y - size / 2, width: size, height: size, class: 'handle',
      transform: `rotate(${draft.angle} ${corner.x} ${corner.y})`,
    }, layer);
  }

  function commit() {
    if (!draft) return;
    const op = draft.kind === 'circle'
      ? { shape: 'circle', cx: round(draft.cx), cy: round(draft.cy), r: round(draft.w / 2) }
      : { shape: 'poly', points: vertices(draft).map(p => [round(p.x), round(p.y)]) };
    sendMap('fog_add', { op: { mode: draft.mode, ...op } });
    draft = null;
    render();
  }

  return {
    down(pt) {
      const grab = px(HANDLE * 1.8);
      action = null;
      if (draft) {
        if (draft.kind !== 'circle' && dist(pt, rotateHandle()) <= grab) action = { type: 'rotate' };
        else if (dist(pt, resizeHandle()) <= grab) {
          action = { type: 'resize', anchor: toWorld(draft, -draft.w / 2, -draft.h / 2) };
        } else if (insideDraft(draft, pt)) action = { type: 'move', last: pt };
        else commit(); // clic ailleurs : on valide et on trace une nouvelle forme
      }
      if (!action) {
        action = { type: 'draw', start: pt };
        draft = null;
      }
    },
    move(pt, e) {
      if (!action) return;
      if (action.type === 'draw') {
        const { start } = action;
        if (kind === 'circle') {
          draft = { kind, mode: fogMode, cx: start.x, cy: start.y, w: 2 * dist(start, pt), h: 2 * dist(start, pt), angle: 0 };
        } else {
          // Tracé d'un coin à l'autre, dans le repère tourné de l'orientation choisie.
          const ref = { cx: start.x, cy: start.y, angle: fogAngle };
          const l = toLocal(ref, pt);
          draft = { kind, mode: fogMode, ...toWorldCenter(ref, l), w: Math.abs(l.x), h: Math.abs(l.y), angle: fogAngle };
        }
      } else if (action.type === 'move') {
        draft.cx += pt.x - action.last.x;
        draft.cy += pt.y - action.last.y;
        action.last = pt;
      } else if (action.type === 'rotate') {
        const deg = (Math.atan2(pt.y - draft.cy, pt.x - draft.cx) * 180) / Math.PI + 90;
        draft.angle = normAngle(e?.shiftKey ? Math.round(deg / 15) * 15 : deg);
        setAngle(draft.angle, false);
      } else if (action.type === 'resize') {
        if (draft.kind === 'circle') {
          draft.w = draft.h = Math.max(MIN_SIZE, 2 * dist(pt, { x: draft.cx, y: draft.cy }));
        } else {
          // Le coin opposé reste en place.
          const ref = { cx: action.anchor.x, cy: action.anchor.y, angle: draft.angle };
          const l = toLocal(ref, pt);
          draft.w = Math.max(MIN_SIZE, l.x);
          draft.h = Math.max(MIN_SIZE, l.y);
          Object.assign(draft, toWorldCenter(ref, { x: draft.w, y: draft.h }));
        }
      }
      render();
    },
    up(pt, e) {
      this.move(pt, e);
      if (action?.type === 'draw' && draft && (draft.w < MIN_SIZE || draft.h < MIN_SIZE)) draft = null;
      action = null;
      render();
    },
    onView: render,
    commit,
    cancel() {
      const had = !!draft;
      draft = null;
      action = null;
      render();
      return had;
    },
    setAngle(deg) {
      if (draft && draft.kind !== 'circle') {
        draft.angle = deg;
        render();
      }
    },
    end() {
      commit();
      layer.remove();
      $('#help').textContent = toolHelp();
    },
  };
}

// Centre (dans l'image) d'une boîte qui va de l'origine du repère `ref` au point local l.
function toWorldCenter(ref, l) {
  const c = toWorld(ref, l.x / 2, l.y / 2);
  return { cx: c.x, cy: c.y };
}

function brushTool() {
  let points, preview, r, mode;
  return {
    down(pt) {
      r = brushRadius();
      mode = fogMode;
      points = [[round(pt.x), round(pt.y)]];
      preview = svg('path', { class: `preview ${mode}`, 'stroke-width': r * 2, d: strokePath(points) }, board.overlay);
    },
    move(pt) {
      const [lx, ly] = points.at(-1);
      if (Math.hypot(pt.x - lx, pt.y - ly) < r / 4) return;
      points.push([round(pt.x), round(pt.y)]);
      preview.setAttribute('d', strokePath(points));
    },
    up() {
      preview.remove();
      sendMap('fog_add', { op: { mode, shape: 'stroke', r: round(r), points } });
    },
  };
}

// Décors animés : chaque clic pose le décor choisi (l'outil reste actif pour en poser plusieurs).
const decorTool = {
  down() {},
  move() {},
  up(pt) {
    const id = uid();
    sendMap('decor_add', { decor: { id, kind: decorKind, x: round(pt.x), y: round(pt.y), size: Number($('#decor-size').value), hidden: $('#decor-hidden').checked } });
    select(`decor:${id}`);
  },
};

const noteTool = {
  down() {},
  move() {},
  up(pt) {
    const id = uid();
    sendMap('note_add', { note: { id, x: round(pt.x), y: round(pt.y), text: '' } });
    focusNote = true;
    setTool('move');
    select(`note:${id}`);
  },
};

// Murs, portes et fenêtres : on clique point par point. Double-clic (deux clics au même endroit),
// clic sur le premier point ou Entrée pour terminer. Une porte s'arrête toute seule au 2e point.
// Les points s'aimantent aux extrémités des murs existants (Alt pour s'en passer).

const WALL_SNAP = 10; // distance d'aimantation, en pixels à l'écran

function wallTool() {
  let points = [];
  let hover = null;
  let kind = wallKind; // fixé au premier point : changer de type valide le tracé en cours
  const layer = svg('g', {}, board.overlay);
  const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

  function snapPoint(pt, e) {
    const map = currentMap();
    let best = null, bestD = WALL_SNAP / board.scale;
    for (const p of [...map.walls.flatMap(w => w.points), ...points]) {
      const d = Math.hypot(p[0] - pt.x, p[1] - pt.y);
      if (d <= bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best && !e?.altKey) return [best[0], best[1]];
    return [round(pt.x), round(pt.y)];
  }

  function render() {
    layer.replaceChildren();
    const r = 4 / board.scale;
    if (points.length) {
      svg('polyline', { class: `wall-draft ${kind}`, points: points.map(p => p.join(',')).join(' ') }, layer);
      if (hover) svg('line', { class: `wall-draft rubber ${kind}`, x1: points.at(-1)[0], y1: points.at(-1)[1], x2: hover[0], y2: hover[1] }, layer);
      for (const [x, y] of points) svg('circle', { class: 'wall-point', cx: x, cy: y, r }, layer);
    }
    if (hover) svg('circle', { class: 'wall-point hover', cx: hover[0], cy: hover[1], r }, layer);
  }

  function finish() {
    if (points.length >= 2) sendMap('wall_add', { wall: { id: uid(), kind, points } });
    points = [];
    kind = wallKind;
    render();
  }

  return {
    down() {},
    move(pt, e) { hover = snapPoint(pt, e); render(); },
    hover(pt, e) { hover = snapPoint(pt, e); render(); },
    up(pt, e) {
      const p = snapPoint(pt, e);
      if (same(p, points.at(-1))) return finish(); // double-clic, ou clic sur le dernier point
      if (!points.length) kind = wallKind;
      points.push(p);
      if (kind === 'door' && points.length === 2) finish(); // une porte : un seul segment
      else if (points.length > 2 && same(p, points[0])) finish(); // pièce fermée
      else render();
    },
    onView: render,
    commit: finish,
    cancel() {
      if (!points.length) return false;
      points = [];
      render();
      return true;
    },
    undoPoint() {
      if (!points.length) return false;
      points.pop();
      render();
      return true;
    },
    end() {
      finish();
      layer.remove();
    },
  };
}

// Aide affichée en bas de la carte, selon l'outil choisi.
function toolHelp() {
  if (pinging) return 'Clique l\'endroit à montrer à tout le monde (Échap pour annuler).';
  if (toolName === 'wall') return 'Clique pour poser les points, double-clic pour terminer (une porte : deux clics, d\'un montant à l\'autre). Clic sur le premier point : ferme la pièce. Échap : abandonner, Ctrl+Z : retirer le dernier point, Alt : sans aimantation. Clic droit pour déplacer la vue.';
  if (toolName === 'note') return 'Clique sur la carte pour poser une note que toi seul vois.';
  if (toolName === 'decor') return 'Clique sur la carte pour poser le décor choisi (feu, brume...). Pour en déplacer un, reviens à l\'outil ✋ (V). Clic droit pour déplacer la vue.';
  if (toolName === 'fog' && fogShape === 'brush') return 'Peins la zone à révéler ou à cacher. Ctrl+Z annule. Clic droit pour déplacer la vue.';
  if (toolName === 'fog') return 'Glisse pour tracer la forme. Ensuite : glisse-la, poignée ronde pour la tourner (Maj : par 15°), carrée pour la redimensionner. Entrée ou clic ailleurs : valider, Échap : annuler.';
  return 'Molette : zoom · glisser le fond ou clic droit : se déplacer · double-clic : toute la carte · Alt+clic : ping · Suppr : effacer la sélection';
}

// name : 'move', 'note', 'wall' ou 'fog' (brouillard, avec la forme et le mode choisis).
function setTool(name) {
  board.tool?.end?.();
  toolName = name;
  board.tool = name === 'move' ? null
    : name === 'note' ? noteTool
    : name === 'decor' ? decorTool
    : name === 'wall' ? wallTool()
    : fogShape === 'brush' ? brushTool() : shapeTool(fogShape);
  $('#help').textContent = toolHelp();
  $('#viewport').classList.toggle('tool-active', !!board.tool);
  renderToolButtons();
}

function renderToolButtons() {
  for (const button of document.querySelectorAll('button[data-tool]')) {
    button.classList.toggle('active', button.dataset.tool === toolName);
  }
  for (const button of document.querySelectorAll('#fog-shapes button')) {
    button.classList.toggle('active', button.dataset.shape === fogShape);
  }
  for (const button of document.querySelectorAll('#fog-mode button')) {
    button.classList.toggle('on', button.dataset.mode === fogMode);
  }
  for (const button of document.querySelectorAll('#wall-kind button')) {
    button.classList.toggle('on', button.dataset.kind === wallKind);
  }
  if (state) renderToolOptions(currentMap());
}

// Orientation des formes : celle de la forme en cours, et de départ pour les suivantes.
function setAngle(deg, applyToDraft = true) {
  fogAngle = normAngle(Number(deg) || 0);
  storage('jdr.mj.angle', fogAngle);
  for (const input of [$('#angle'), $('#angle-n')]) {
    if (input !== document.activeElement) input.value = fogAngle;
  }
  if (applyToDraft) board.tool?.setAngle?.(fogAngle);
}

// Branchements

$('#open-saves').onclick = () => { showSaves = true; renderSaves(); };
$('#saves-close').onclick = closeSaves;
$('#save-form').onsubmit = e => {
  e.preventDefault();
  const name = $('#save-name').value.trim();
  if (!name) return;
  send('save_create', { name });
  $('#save-name').value = '';
};

for (const button of document.querySelectorAll('.tabs button')) {
  button.onclick = () => {
    tab = button.dataset.tab;
    storage('jdr.mj.tab', tab);
    renderTabs();
  };
}

// Barre d'outils et options des outils
for (const button of document.querySelectorAll('button[data-tool]')) {
  button.onclick = () => setTool(button.dataset.tool);
}
$('#ping-tool').onclick = () => setPinging(!pinging);
for (const button of document.querySelectorAll('#fog-shapes button')) {
  button.onclick = () => {
    fogShape = button.dataset.shape;
    setTool('fog');
  };
}
for (const button of document.querySelectorAll('#fog-mode button')) {
  button.onclick = () => {
    // La forme en cours garde son mode : on la valide, et le nouveau mode vaut pour les suivantes.
    board.tool?.commit?.();
    fogMode = button.dataset.mode;
    renderToolButtons();
  };
}
for (const input of [$('#angle'), $('#angle-n')]) input.oninput = () => setAngle(input.value);
$('#angle-reset').onclick = () => setAngle(0);
setAngle(storage('jdr.mj.angle') ?? 0, false);
setTool('move');

$('#brush').value = storage('jdr.mj.brush') ?? 1;
$('#brush').oninput = () => {
  storage('jdr.mj.brush', $('#brush').value);
  renderToolOptions(currentMap());
};
$('#fog-enabled').onchange = e => sendMap('fog_enabled', { value: e.target.checked });
$('#fog-undo').onclick = () => {
  if (!board.tool?.cancel?.()) sendMap('fog_undo');
};
$('#fog-reveal-all').onclick = () => sendMap('fog_reset', { base: 'revealed' });
$('#fog-hide-all').onclick = () => {
  if (confirm('Recouvrir toute la carte de brouillard ?')) sendMap('fog_reset', { base: 'hidden' });
};

for (const button of document.querySelectorAll('#wall-kind button')) {
  button.onclick = () => {
    board.tool?.commit?.(); // le tracé en cours garde son type
    wallKind = button.dataset.kind;
    renderToolButtons();
  };
}
$('#vision-enabled').onchange = e => sendMap('vision_enabled', { value: e.target.checked });
$('#wall-undo').onclick = () => {
  if (!board.tool?.undoPoint?.()) sendMap('wall_undo');
};
$('#wall-clear').onclick = () => {
  if (currentMap()?.walls.length && confirm('Effacer tous les murs de cette carte ?')) sendMap('wall_clear');
};

// Onglet Préparer
$('#map-title').onchange = e => sendMap('map_update', { fields: { title: e.target.value } });
const sendCell = throttle(cell => sendMap('map_update', { fields: { cell } }), 100);
$('#cell-size').oninput = e => {
  const map = currentMap();
  const value = parseFloat(e.target.value);
  if (!map || !Number.isFinite(value) || value < 5) return;
  // Aperçu immédiat, puis envoi au serveur.
  map.grid.size = value;
  board.update({ ...map, characters: state.characters, npcs: state.npcs });
  sendCell(value);
};
$('#view-as').onchange = e => {
  viewAs = e.target.value || null;
  board.viewers = viewAs === '*' ? Object.keys(state.characters) : viewAs ? [viewAs] : [];
  board.requestSight();
};
$('#show-qr').onchange = e => send('set_show_qr', { value: e.target.checked });

// Onglet Jouer
// Messages secrets
const sendMessage = () => {
  const text = $('#msg-text').value.trim();
  if (!text || !msgWho) return;
  send('message', { character_id: msgWho, text });
  $('#msg-text').value = '';
};
$('#msg-form').onsubmit = e => { e.preventDefault(); sendMessage(); };
$('#msg-text').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendMessage(); } };
$('#msg-block').ontoggle = () => state && renderMessages();
// Ambiance de la carte affichée ici
const sendAmbiance = fields => sendMap('ambiance', { fields });
$('#amb-weather').onchange = e => sendAmbiance({ weather: e.target.value || null });
for (const b of document.querySelectorAll('#amb-intensity button')) b.onclick = () => sendAmbiance({ intensity: Number(b.dataset.v) });
$('#amb-light').onclick = e => { const v = e.target.closest('button')?.dataset.v; if (v) sendAmbiance({ light: v }); };
$('#amb-tint').onchange = e => sendAmbiance({ tint: e.target.value || null });
$('#amb-flicker').onchange = e => sendAmbiance({ flicker: e.target.checked });
$('#amb-save').onsubmit = e => {
  e.preventDefault();
  const name = $('#amb-save-name').value.trim();
  const map = currentMap();
  if (!name || !map) return flash('Donne un nom à cette ambiance pour l\'enregistrer.');
  send('preset_save', { preset: { id: uid(), name, ambiance: map.ambiance } });
  $('#amb-save-name').value = '';
  flash(`Ambiance « ${name} » enregistrée : elle est dans la liste, prête à servir sur n'importe quelle carte.`);
};
$('#decor-size').oninput = () => { $('#decor-size-value').textContent = sizeText(Number($('#decor-size').value)); };
for (const button of document.querySelectorAll('#tv-follow button')) {
  button.onclick = () => sendTv({ follow: button.dataset.follow === '1' });
}
$('#curtain-toggle').onclick = () => sendTv({ curtain: !state.tv.curtain });
// Onglet Dés
$('#roll-all').onclick = () => {
  const ids = Object.keys(state.characters);
  const all = ids.every(id => rollWho.has(id));
  rollWho.clear();
  if (!all) ids.forEach(id => rollWho.add(id));
  renderDice();
};
$('#roll-form').onsubmit = e => {
  e.preventDefault();
  const target = Math.round(Number($('#roll-target').value));
  const stat = rollDie === 100 ? rollStat : null;
  if (!rollWho.size || (!stat && !Number.isFinite(target))) return;
  send('roll_request', {
    characters: [...rollWho],
    label: $('#roll-label').value.trim(),
    die: rollDie,
    target: Number.isFinite(target) ? Math.max(0, Math.min(100, target)) : 50,
    ...(stat ? { stat, skill: $('#roll-skill').value || null, modifier: rollModifier() } : {}),
    show_target: $('#roll-show').checked,
    disadvantage: rollDie === 100 && $('#roll-dis').checked,
  });
  $('#roll-label').value = '';
  $('#roll-dis').checked = false;
};
$('#roll-skill').onchange = () => renderDice();
$('#roll-mod').oninput = () => renderDice();
const gmRoll = secret => send('gm_roll', { die: gmDie, secret, label: $('#gm-die-label').value.trim() });
$('#gm-die-tv').onclick = () => gmRoll(false);
$('#gm-die-secret').onclick = () => gmRoll(true);
$('#gm-die-form').onsubmit = e => { e.preventDefault(); gmRoll(false); };
for (const b of document.querySelectorAll('#free-dice button')) {
  b.onclick = () => send('free_dice', { value: b.dataset.free === '1' });
}
$('#tv-clear').onclick = () => sendTv({ show: null });

// Dés d'aventure : blancs chez les PJ, noirs chez toi. Les joueurs utilisent les leurs depuis
// leur téléphone ; les boutons servent pour toi, ou pour un PJ qui l'annonce à voix haute.
function renderAdventurePanel() {
  const white = state.adventure;
  renderAdventure($('#adventure'), white);
  renderAdventureRules($('#adventure-rules'));
  $('#adventure-count').textContent = adventureText(white);
  $('#adventure-pj').disabled = white <= 0;
  $('#adventure-gm').disabled = white >= ADVENTURE_DICE;
  $('#adventure-reset').disabled = white >= ADVENTURE_DICE;
}
$('#adventure-pj').onclick = () => send('adventure', { side: 'pj' });
$('#adventure-gm').onclick = () => send('adventure', { side: 'gm' });
$('#adventure-reset').onclick = () => {
  if (confirm(`Rendre les ${ADVENTURE_DICE} dés d'aventure aux PJ ?`)) send('adventure_reset');
};

$('#char-form').onsubmit = e => {
  e.preventDefault();
  const name = $('#char-name').value.trim();
  const sheet = $('#char-sheet').value || null;
  if (!name && !sheet) return flash('Donne un nom au perso, ou choisis sa fiche.');
  send('char_add', { character: { id: uid(), name, sheet, portrait: $('#char-portrait').value || null } });
  $('#char-name').value = '';
  $('#char-sheet').value = '';
};

$('#place-all').onclick = () => {
  const map = currentMap();
  const placed = new Set(Object.values(map.tokens).map(t => t.character_id));
  Object.values(state.characters)
    .filter(c => !placed.has(c.id))
    .forEach((c, i) => addToken({ character_id: c.id }, i));
};

for (const button of document.querySelectorAll('#npc-kind button')) {
  button.onclick = () => {
    npcUnique = button.dataset.unique === '1';
    renderNpcs(currentMap());
  };
}
// Choisir un portrait propose son nom (« Gobelin archer ») si le champ est vide.
$('#npc-portrait').onchange = e => {
  if (!$('#npc-name').value.trim() && e.target.value) $('#npc-name').value = fileLabel(e.target.value);
};
$('#npc-form').onsubmit = e => {
  e.preventDefault();
  const portrait = $('#npc-portrait').value || null;
  const name = $('#npc-name').value.trim() || (portrait ? fileLabel(portrait) : '');
  if (!name) return $('#npc-name').focus();
  const id = uid();
  send('npc_add', { npc: { id, name, portrait, unique: npcUnique } });
  $('#npc-name').value = '';
  $('#npc-portrait').value = '';
  $('#npc-add').open = false;
  select(`npc:${id}`);
};

const SHORTCUTS = { v: 'move', b: 'fog', m: 'wall', n: 'note', d: 'decor' };

addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select')) return;
  if (!$('#saves').hidden) {
    if (e.key === 'Escape' && save) closeSaves();
    return;
  }
  const key = e.key.toLowerCase();
  const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
  if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
    removeSelected();
  } else if (key === 'z' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    if (toolName === 'wall') {
      if (!board.tool.undoPoint()) sendMap('wall_undo'); // retire d'abord le dernier point posé
    } else if (!board.tool?.cancel?.()) sendMap('fog_undo'); // annule d'abord la forme en cours
  } else if (plain && SHORTCUTS[key]) {
    setTool(SHORTCUTS[key]);
  } else if (plain && key === 'p') {
    setPinging(!pinging);
  } else if (e.key === 'Enter') {
    board.tool?.commit?.();
  } else if (e.key === 'Escape') {
    if (fxArmed) return armEffect(null);
    if (pinging) return setPinging(false);
    if (board.tool?.cancel?.()) return;
    select(null);
    setTool('move');
  }
});
