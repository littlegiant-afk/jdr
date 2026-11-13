// Fiche de perso, commune au téléphone du joueur et à l'écran MJ :
// barres de PV et de psy, et inventaire.

import { el, uid } from './common.js';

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
