// Fiche de perso, commune au téléphone du joueur et à l'écran MJ :
// barres de PV et de psy, fiche du perso (venue de son JSON) et inventaire (où arrive aussi
// l'équipement de sa fiche).

import { EFFECTS, el, giftCost, giftCostText, giftMaxAmount, giftNeedsAmount, SCORES, stateLook, stateModsText, stateOf, uid } from './common.js';

export const STATS = [['hp', 'PV'], ['psy', 'Psy']];

function askNumber(message, current) {
  const answer = prompt(message, current);
  if (answer === null || answer.trim() === '') return null;
  const value = Number(answer.replace(',', '.'));
  return Number.isFinite(value) ? Math.round(value) : null;
}

/**
 * Barres d'un perso.
 *   send(type, data)   envoie un message au serveur (le perso est ajouté par l'appelant)
 *   gm                 vue MJ : affiche aussi les barres pas encore définies, avec leur max modifiable
 */
export function renderStats(parent, character, send, { gm = false } = {}) {
  parent.replaceChildren();
  for (const [key, label] of STATS) {
    const value = character[key] ?? 0;
    const max = character[`${key}_max`] ?? 0;
    if (!max && !gm) continue;

    const row = el('div', `stat ${key}`, parent);
    el('span', 'stat-label', row).textContent = label;

    const minus = el('button', '', row);
    minus.textContent = '−';
    minus.title = `Retirer 1 ${label}`;
    minus.disabled = !max || value <= 0;
    minus.onclick = () => send('stat', { stat: key, delta: -1 });

    const bar = el('button', 'stat-bar', row);
    bar.title = 'Toucher pour taper une valeur';
    bar.disabled = !max;
    const fill = el('span', 'stat-fill', bar);
    fill.style.width = max ? `${(100 * value) / max}%` : '0';
    el('span', 'stat-value', bar).textContent = max ? `${value} / ${max}` : 'pas défini';
    bar.onclick = () => {
      const v = askNumber(`${label} de ${character.name} (entre 0 et ${max}) :`, value);
      if (v !== null) send('stat', { stat: key, value: v });
    };

    const plus = el('button', '', row);
    plus.textContent = '+';
    plus.title = `Ajouter 1 ${label}`;
    plus.disabled = !max || value >= max;
    plus.onclick = () => send('stat', { stat: key, delta: 1 });

    if (gm) {
      const input = el('input', 'stat-max', row);
      input.type = 'number';
      input.min = 0;
      input.max = 9999;
      input.value = max;
      input.title = `${label} max (0 = pas de barre)`;
      input.onchange = () => {
        const v = Math.round(Number(input.value));
        if (Number.isFinite(v)) send('max', { stat: key, value: v });
        input.blur(); // pour que la fiche se mette à jour avec la réponse du serveur
      };
    }
  }
}

// Inventaire : une ligne par objet (nom modifiable, quantité − / +, suppression) et un formulaire
// d'ajout. Le formulaire est construit une seule fois : la liste se met à jour sans effacer ce
// qu'on est en train de taper, et ne bouge pas tant qu'on renomme un objet.
export function renderInventory(parent, character, send) {
  parent.sendSheet = send;
  if (parent.dataset.character !== character.id) {
    parent.dataset.character = character.id;
    parent.replaceChildren(el('ul', 'inventory'), inventoryForm(parent));
  }
  const list = parent.firstChild;
  if (list.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  list.replaceChildren();
  const items = character.inventory ?? [];
  if (!items.length) el('li', 'empty', list).textContent = 'Rien pour le moment.';
  for (const item of items) {
    const li = el('li', item.qty === 0 ? 'out' : '', list);

    const name = el('input', 'item-name', li);
    name.type = 'text';
    name.maxLength = 100;
    name.value = item.name;
    name.onchange = () => {
      if (name.value.trim()) send('item_update', { item: item.id, fields: { name: name.value } });
      else name.value = item.name;
      name.blur();
    };

    const minus = el('button', '', li);
    minus.textContent = '−';
    minus.disabled = item.qty <= 0;
    minus.onclick = () => send('item_update', { item: item.id, fields: { add: -1 } });
    const qty = el('button', 'item-qty', li);
    qty.textContent = item.qty;
    qty.title = 'Toucher pour taper une quantité';
    qty.onclick = () => {
      const v = askNumber(`Combien de « ${item.name} » ?`, item.qty);
      if (v !== null) send('item_update', { item: item.id, fields: { qty: v } });
    };
    const plus = el('button', '', li);
    plus.textContent = '+';
    plus.onclick = () => send('item_update', { item: item.id, fields: { add: 1 } });

    const remove = el('button', 'danger', li);
    remove.textContent = '×';
    if (item.description) el('small', 'item-desc', li).textContent = item.description; // objet venu de sa fiche
    remove.title = 'Retirer de l\'inventaire';
    remove.onclick = () => {
      if (confirm(`Retirer « ${item.name} » de l'inventaire ?`)) send('item_remove', { item: item.id });
    };
  }
}

function inventoryForm(parent) {
  const form = el('form', 'item-form');
  const name = el('input', '', form);
  name.type = 'text';
  name.maxLength = 100;
  name.placeholder = 'Nouvel objet';
  name.required = true;
  const qty = el('input', '', form);
  qty.type = 'number';
  qty.min = 0;
  qty.value = 1;
  qty.title = 'Quantité';
  const add = el('button', 'primary', form);
  add.textContent = 'Ajouter';
  form.onsubmit = e => {
    e.preventDefault();
    const label = name.value.trim();
    if (!label) return;
    const n = qty.value === '' ? 1 : Math.round(Number(qty.value));
    parent.sendSheet('item_add', { item: { id: uid(), name: label, qty: Number.isFinite(n) ? Math.max(0, n) : 1 } });
    form.reset();
    name.focus();
  };
  return form;
}

const openStories = new Set(); // persos dont l'histoire est dépliée

/**
 * Fiche du perso, telle que sa fiche JSON la décrit : stats, compétences, dons (avec un bouton
 * Utiliser qui retire leur coût des barres), langues, histoire. Son équipement est dans l'inventaire.
 *   send(type, data)   comme pour renderStats
 *   party              tous les persos : ceux qu'un don de soin peut soigner
 */
export function renderProfile(parent, character, send, { party = [] } = {}) {
  parent.replaceChildren();
  const p = character.profile;
  if (!p) return;
  const id = [p.race, p.niveau != null ? `Niveau ${p.niveau}` : ''].filter(Boolean).join(' · ');
  if (id) el('p', 'profile-id', parent).textContent = id;

  // Stats, corrigées par son état (Tempête : Social 45 % → 65 %).
  const state = stateOf(character);
  const scores = el('div', 'profile-scores', parent);
  for (const [key, label] of SCORES) {
    const box = el('div', '', scores);
    el('span', '', box).textContent = label;
    const mod = p[key] != null ? state?.mods[key] ?? 0 : 0;
    el('b', mod > 0 ? 'up' : mod < 0 ? 'down' : '', box).textContent = p[key] != null ? `${Math.max(0, Math.min(100, p[key] + mod))} %` : '—';
    if (mod) el('small', '', box).textContent = `${p[key]} ${mod < 0 ? '−' : '+'} ${Math.abs(mod)} ${state.nom}`;
  }

  if (p.competences.length) {
    el('h2', '', parent).textContent = 'Compétences';
    const list = el('ul', 'profile-list', parent);
    for (const s of p.competences) {
      const li = el('li', '', list);
      el('b', '', li).textContent = s.nom;
      el('span', 'tag', li).textContent = `${s.bonus < 0 ? '−' : '+'}${Math.abs(s.bonus)} %`;
      if (s.description) el('p', '', li).textContent = s.description;
    }
  }

  if (p.dons.length) {
    el('h2', '', parent).textContent = 'Dons';
    const list = el('ul', 'profile-list gifts', parent);
    p.dons.forEach((gift, index) => {
      if (gift.etats) return stateCard(list, gift, character, send);
      const li = el('li', gift.passif ? 'passive' : '', list);
      el('b', '', li).textContent = gift.passif || !EFFECTS[gift.effet] ? gift.nom : `${EFFECTS[gift.effet].icon} ${gift.nom}`;
      el('span', 'tag', li).textContent = giftCostText(gift, character.posture);
      if (gift.description) el('p', '', li).textContent = gift.description;
      if (gift.passif) return;
      const use = el('button', 'use', li);
      use.type = 'button';
      use.textContent = 'Utiliser';
      const { psy } = giftCost(gift, character.posture, 1);
      use.disabled = psy > character.psy;
      if (use.disabled) use.title = 'Pas assez de psy';
      // Don à X ou de soin : il y a un choix à faire (combien, qui soigner). Sinon, tout de suite.
      use.onclick = () => giftNeedsAmount(gift) || gift.soin
        ? giftPicker(gift, index, character, party, send)
        : send('gift', { gift: index, name: gift.nom });
    });
  }

  const facts = [['Langues', p.langues.join(', ')], ['Thèmes', p.themes], ['Style', p.style]].filter(([, v]) => v);
  if (facts.length) {
    const dl = el('dl', 'profile-facts', parent);
    for (const [label, value] of facts) {
      el('dt', '', dl).textContent = label;
      el('dd', '', dl).textContent = value;
    }
  }
  if (p.histoire) {
    const story = el('details', 'profile-story', parent);
    story.open = openStories.has(character.id); // reste ouverte quand la fiche est redessinée
    story.ontoggle = () => { if (story.open) openStories.add(character.id); else openStories.delete(character.id); };
    el('summary', '', story).textContent = 'Histoire et personnalité';
    el('p', '', story).textContent = p.histoire;
  }
}

// Choix avant d'utiliser un don : X (de 1 à la psy disponible si le coût en psy est X, une de plus
// en Focus) et, pour un
// don de soin, qui soigner. La description et le coût se mettent à jour avec X.
function giftPicker(gift, index, character, party, send) {
  document.querySelector('.gift-picker')?.remove();
  const variable = giftNeedsAmount(gift);
  const max = giftMaxAmount(gift, character);
  let amount = Math.min(1, max);
  let target = gift.soin ? character.id : null;

  const overlay = el('div', 'gift-picker', document.body);
  const card = el('div', 'card', overlay);
  el('h2', '', card).textContent = gift.nom;
  const desc = el('p', 'gift-desc', card);

  let value, minus, plus;
  if (variable) {
    const stepper = el('div', 'gift-stepper', card);
    minus = el('button', '', stepper);
    minus.type = 'button';
    minus.textContent = '−';
    minus.onclick = () => { amount = Math.max(1, amount - 1); update(); };
    value = el('div', 'gift-x', stepper);
    plus = el('button', '', stepper);
    plus.type = 'button';
    plus.textContent = '+';
    plus.onclick = () => { amount = Math.min(max, amount + 1); update(); };
  }

  let allies = null;
  if (gift.soin) {
    el('p', 'gift-label', card).textContent = 'Qui soigner ?';
    allies = el('div', 'gift-allies', card);
  }

  const go = el('button', 'primary', card);
  go.type = 'button';
  const cancel = el('button', '', card);
  cancel.type = 'button';
  cancel.textContent = 'Annuler';
  const close = () => overlay.remove();
  cancel.onclick = close;
  overlay.onclick = e => { if (e.target === overlay) close(); };
  go.onclick = () => {
    send('gift', { gift: index, name: gift.nom, amount: variable ? amount : null, target });
    close();
  };

  function update() {
    // Description avec X remplacé par le nombre choisi, en gras.
    desc.replaceChildren();
    (gift.description || '').split(/\bX\b/).forEach((part, i) => {
      if (i) el('b', '', desc).textContent = variable ? amount : 'X';
      desc.append(part);
    });
    if (variable) {
      value.textContent = `X = ${amount}`;
      minus.disabled = amount <= 1;
      plus.disabled = amount >= max;
    }
    if (allies) {
      allies.replaceChildren();
      const heal = gift.soin === 'X' ? amount : gift.soin;
      for (const c of party) {
        const b = el('button', c.id === target ? 'on' : '', allies);
        b.type = 'button';
        b.textContent = c.id === character.id ? `${c.name} (moi)` : c.name;
        // Soin aux dés (« 1D4 ») : les dés sont lancés au moment du soin.
        if (c.hp_max) el('small', '', b).textContent = typeof heal === 'string'
          ? `${c.hp} / ${c.hp_max} PV + ${heal}` : `${c.hp} / ${c.hp_max} PV → ${Math.min(c.hp_max, c.hp + heal)}`;
        b.onclick = () => { target = c.id; update(); };
      }
    }
    const { psy, hp } = giftCost(gift, character.posture, amount);
    const cost = [psy ? `−${psy} psy` : '', hp ? `−${hp} PV` : ''].filter(Boolean).join(', ');
    go.textContent = cost ? `Utiliser (${cost})` : 'Utiliser';
    go.disabled = max < 1 || psy > character.psy || (gift.soin && !target);
  }
  update();
}

// Don qui décrit les états du perso (Tempête / Lame...) : un bouton par état pour en changer, avec
// ses bonus et malus (comptés tout seuls dans les jets sur une stat) et son style.
function stateCard(list, gift, character, send) {
  const li = el('li', 'states', list);
  el('b', '', li).textContent = gift.nom;
  const current = stateOf(character);
  el('span', 'tag', li).textContent = current ? `${stateLook(current.nom).icon} ${current.nom}` : 'À choisir';
  const seg = el('div', 'state-seg', li);
  for (const s of gift.etats) {
    const look = stateLook(s.nom);
    const b = el('button', s.nom === character.state ? 'on' : '', seg);
    b.type = 'button';
    b.style.setProperty('--c', look.color);
    el('span', 'icon', b).textContent = look.icon;
    el('span', '', b).textContent = s.nom;
    b.title = [s.detail, stateModsText(s.mods), s.texte].filter(Boolean).join(' · ');
    b.onclick = () => { if (s.nom !== character.state) send('state', { state: s.nom }); };
  }
  for (const s of gift.etats) {
    const line = el('p', s.nom === character.state ? 'on' : '', li);
    el('b', '', line).textContent = `${stateLook(s.nom).icon} ${s.nom}${s.detail ? ` (${s.detail})` : ''} : `;
    line.append([stateModsText(s.mods), s.texte].filter(Boolean).join(' · '));
  }
}
