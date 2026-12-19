/* Lista "Quero jogar": cadastro, edição, exclusão e "Iniciado" (abre o cadastro no diário). */

import { api } from './armazenamento.js';
import { prepareImage } from './imagens.js';
import { coverHtml, mediaSrc } from './jogos.js';
import { applyNeon } from './efeitos.js';
import {
  PRIORITY_LABELS, PRIORITY_ORDER, escapeHtml, validateImageFile,
  renderPlatformPicker, readPlatformPicker, toast,
} from './utilitarios.js';

let items = [];
let editable = false;
let editingId = null;
let pendingCover = null; // data URL da nova capa
let removeCover = false;

const gridEl = document.getElementById('wishlist-grid');
const dialog = document.getElementById('wish-dialog');
const form = document.getElementById('wish-form');
const titleEl = document.getElementById('wish-dialog-title');
const nameEl = document.getElementById('wish-name');
const priorityEl = document.getElementById('wish-priority');
const coverInput = document.getElementById('wish-cover');
const coverPreview = document.getElementById('wish-cover-preview');
const coverRemoveBtn = document.getElementById('wish-cover-remove');
const platformsEl = document.getElementById('wish-platforms');
const errorEl = document.getElementById('wish-error');
const saveBtn = document.getElementById('wish-save');

function sorted(list) {
  return [...list].sort((a, b) =>
    (PRIORITY_ORDER[a.priority] ?? 3) - (PRIORITY_ORDER[b.priority] ?? 3)
    || a.name.localeCompare(b.name, 'pt-BR'));
}

function wishCardHtml(item) {
  const platforms = (item.platforms || []).join(' · ');
  const actions = editable ? `
    <div class="wish__actions">
      <a class="btn btn--primary btn--small" href="jogo.html?desejo=${encodeURIComponent(item.id)}"
        title="Abre o cadastro no diário com o status Jogando">▶ Iniciado</a>
      <button type="button" class="btn btn--ghost btn--small" data-action="edit">Editar</button>
      <button type="button" class="btn btn--danger-ghost btn--small" data-action="delete">Excluir</button>
    </div>` : '';
  return `
    <li class="wish" data-id="${escapeHtml(item.id)}" data-neon>
      <div class="wish__media">${coverHtml(item.cover, item.name, 'wish__cover', { decorative: true })}</div>
      <div class="wish__body">
        <h3 class="wish__title">${escapeHtml(item.name)}</h3>
        <div class="wish__tags">
          ${item.priority ? `<span class="badge badge--priority-${item.priority}">Prioridade ${PRIORITY_LABELS[item.priority].toLowerCase()}</span>` : ''}
        </div>
        ${platforms ? `<p class="wish__platforms">${escapeHtml(platforms)}</p>` : ''}
        ${actions}
      </div>
    </li>`;
}

function emptyWishCardHtml() {
  return `
    <li>
      <button type="button" class="wish wish--empty" data-action="add" aria-label="Adicionar jogo à lista Quero jogar">
        <span class="card--empty__plus" aria-hidden="true">+</span>
        <span class="card--empty__label">Adicionar jogo</span>
      </button>
    </li>`;
}

function render() {
  if (!items.length && !editable) {
    gridEl.innerHTML = '<li class="empty-message">Nenhum jogo na lista de desejos.</li>';
    return;
  }
  // Sempre um card "+" ao final da lista para adicionar um jogo novo.
  gridEl.innerHTML = sorted(items).map(wishCardHtml).join('') + (editable ? emptyWishCardHtml() : '');
  applyNeon(gridEl);
}

function setPreview(src) {
  coverPreview.innerHTML = src
    ? `<img ${mediaSrc(src)} alt="Pré-visualização da capa">`
    : '<span class="muted">Sem capa</span>';
  coverRemoveBtn.hidden = !src;
}

function openDialog(item = null) {
  editingId = item ? item.id : null;
  pendingCover = null;
  removeCover = false;
  form.reset();
  errorEl.hidden = true;
  titleEl.textContent = item ? 'Editar jogo da lista' : 'Adicionar à lista de desejos';
  nameEl.value = item ? item.name : '';
  priorityEl.value = item && item.priority ? item.priority : '';
  renderPlatformPicker(platformsEl, item ? item.platforms || [] : []);
  setPreview(item && item.cover ? item.cover : '');
  dialog.showModal();
  nameEl.focus();
}

function showError(message) {
  errorEl.textContent = message;
  errorEl.hidden = false;
}

async function onCoverChange() {
  const file = coverInput.files[0];
  if (!file) return;
  const problem = validateImageFile(file);
  if (problem) {
    coverInput.value = '';
    showError(problem);
    return;
  }
  errorEl.hidden = true;
  try {
    pendingCover = await prepareImage(file);
  } catch (err) {
    coverInput.value = '';
    showError(err.message);
    return;
  }
  removeCover = false;
  setPreview(pendingCover);
}

async function onSubmit(event) {
  event.preventDefault();
  errorEl.hidden = true;
  const name = nameEl.value.trim();
  if (!name) {
    showError('Informe o nome do jogo.');
    nameEl.focus();
    return;
  }
  let platforms;
  try {
    platforms = readPlatformPicker(platformsEl);
  } catch (err) {
    showError(err.message);
    return;
  }
  const payload = {
    name,
    platforms,
    priority: priorityEl.value || null,
    coverImage: pendingCover || undefined,
    removeCover: removeCover || undefined,
  };
  saveBtn.disabled = true;
  try {
    if (editingId) {
      const updated = await api.updateWish(editingId, payload);
      items = items.map((i) => (i.id === editingId ? updated : i));
      toast('Lista de desejos atualizada.');
    } else {
      const created = await api.createWish(payload);
      items.push(created);
      toast(`“${created.name}” entrou na lista de desejos.`);
    }
    dialog.close();
    render();
  } catch (err) {
    showError(err.message);
  } finally {
    saveBtn.disabled = false;
  }
}

async function onGridClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  if (button.dataset.action === 'add') {
    openDialog();
    return;
  }
  const id = button.closest('.wish').dataset.id;
  const item = items.find((i) => i.id === id);
  if (!item) return;
  const action = button.dataset.action;

  if (action === 'edit') {
    openDialog(item);
    return;
  }
  button.disabled = true;
  try {
    if (action === 'delete') {
      if (!window.confirm(`Excluir “${item.name}” da lista de desejos?`)) return;
      await api.deleteWish(id);
      items = items.filter((i) => i.id !== id);
      toast(`“${item.name}” saiu da lista.`);
    }
    render();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

export function initWishlist(data) {
  items = data.wishlist;
  editable = data.mode === 'local';
  render();
  if (!editable) return;

  document.getElementById('wish-add').addEventListener('click', () => openDialog());
  gridEl.addEventListener('click', onGridClick);
  coverInput.addEventListener('change', onCoverChange);
  coverRemoveBtn.addEventListener('click', () => {
    pendingCover = null;
    removeCover = true;
    coverInput.value = '';
    setPreview('');
  });
  form.addEventListener('submit', onSubmit);
  document.getElementById('wish-cancel').addEventListener('click', () => dialog.close());
}
