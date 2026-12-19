/*
 * Página do jogo (jogo.html).
 *   jogo.html?id=ID          → visualização (Editar / Excluir / Voltar)
 *   jogo.html?novo=1&ano=AAAA → cadastro
 *   jogo.html?desejo=ID      → cadastro a partir da lista de desejos
 */

import { loadData, api, getServerInfo, mediaUrl } from './armazenamento.js';
import { coverHtml, statusBadge, mediaSrc } from './jogos.js';
import { applyNeon, motionEnabled } from './efeitos.js';
import { prepareImage } from './imagens.js';
import {
  MIN_YEAR, currentYear, maxYear, escapeHtml, formatDate, formatRating, getParam, initPage,
  validateImageFile, ACCEPTED_IMAGE_TYPES, MAX_IMAGE_BYTES, renderPlatformPicker, readPlatformPicker,
  renderGenrePicker, readGenrePicker,
  createRatingInput, starsHtml, toast, normalizeText, openLoginDialog,
} from './utilitarios.js';

const MAX_SCREENSHOTS = 40;
const root = document.getElementById('game-root');
const formTemplate = document.getElementById('game-form-template');

let data = null;
let mode = 'readonly';
let dirty = false;

window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

function setTitle(text) {
  document.title = `${text} · Diário Gamer`;
}

function showMessage(message, { link = true } = {}) {
  root.innerHTML = `
    <div class="error-box" role="alert">
      <p>${escapeHtml(message)}</p>
      ${link ? '<p><a class="btn btn--ghost" href="index.html">Voltar ao arquivo</a></p>' : ''}
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Visualização                                                        */
/* ------------------------------------------------------------------ */

function renderView(game) {
  dirty = false;
  setTitle(game.name);
  const editable = mode === 'local';
  const detail = (label, value) => `
    <div class="detail">
      <dt>${label}</dt>
      <dd>${value || '<span class="muted">Não informado</span>'}</dd>
    </div>`;
  const tags = (list) => (list || []).map((p) => `<span class="tag">${escapeHtml(p)}</span>`).join('');
  const platforms = tags(game.platforms);
  const genres = tags(game.genres);
  const comments = game.comments
    ? `<div class="comments">${escapeHtml(game.comments)}</div>`
    : '<p class="muted">Nenhum comentário registrado.</p>';

  root.innerHTML = `
    <article class="game-view">
      <div class="game-view__cover-wrap" data-neon>
        <div class="game-view__cover">${coverHtml(game.cover, game.name, 'game-view__img')}</div>
      </div>
      <div class="game-view__info">
        <p class="eyebrow">Arquivo · ${game.year}</p>
        <h1 class="game-view__title">${escapeHtml(game.name)}</h1>
        <div class="game-view__rating">
          ${starsHtml(game.rating, { size: 'large' })}
          <span class="game-view__score">${game.rating ? `${formatRating(game.rating)} / 5` : 'Sem nota'}</span>
        </div>
        ${statusBadge(game.status)}
        <dl class="details">
          ${detail('Ano em que joguei', String(game.year))}
          ${detail('Plataformas', platforms ? `<span class="tags">${platforms}</span>` : '')}
          ${detail('Gêneros', genres ? `<span class="tags">${genres}</span>` : '')}
          ${detail('Data inicial', formatDate(game.startDate))}
          ${detail('Data final', formatDate(game.endDate))}
        </dl>
        <div class="game-view__actions">
          <a class="btn btn--ghost" href="index.html#ano-${game.year}">← Voltar</a>
          ${editable ? `
            <button type="button" class="btn btn--primary" id="btn-edit">Editar</button>
            <button type="button" class="btn btn--danger-ghost" id="btn-delete">Excluir</button>` : ''}
        </div>
      </div>
      ${galleryHtml(game)}
      <section class="game-view__comments" aria-labelledby="comentarios-titulo">
        <h2 id="comentarios-titulo" class="section-subtitle">Comentários</h2>
        ${comments}
      </section>
    </article>`;

  applyNeon(root);
  bindGallery(game);
  if (!editable) return;
  root.querySelector('#btn-edit').addEventListener('click', () => {
    renderForm({ game });
    window.scrollTo({ top: 0 });
  });
  root.querySelector('#btn-delete').addEventListener('click', async (e) => {
    if (!window.confirm(`Excluir “${game.name}” do diário? Esta ação não pode ser desfeita.`)) return;
    e.target.disabled = true;
    try {
      await api.deleteGame(game.id);
      window.location.href = `index.html#ano-${game.year}`;
    } catch (err) {
      toast(err.message, 'error');
      e.target.disabled = false;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Galeria (fotos e prints da gameplay, só na página do jogo)          */
/* ------------------------------------------------------------------ */

function galleryHtml(game) {
  const shots = game.screenshots || [];
  if (!shots.length) return '';
  return `
    <section class="gallery" aria-labelledby="galeria-titulo">
      <h2 id="galeria-titulo" class="section-subtitle">Galeria <span class="gallery__count">${shots.length}</span></h2>
      <ul class="gallery__grid">
        ${shots.map((src, i) => `
          <li>
            <button type="button" class="gallery__item" data-neon data-index="${i}" aria-label="Ampliar imagem ${i + 1} de ${shots.length}">
              <img ${mediaSrc(src)} alt="" loading="lazy" decoding="async">
            </button>
          </li>`).join('')}
      </ul>
    </section>`;
}

function bindGallery(game) {
  const shots = game.screenshots || [];
  const grid = root.querySelector('.gallery__grid');
  const dialog = document.getElementById('lightbox');
  if (!grid || !dialog) return;
  const img = dialog.querySelector('.lightbox__img');
  const counter = dialog.querySelector('.lightbox__counter');
  const prev = dialog.querySelector('[data-lightbox=prev]');
  const next = dialog.querySelector('[data-lightbox=next]');
  let index = 0;
  let opener = null;

  const show = (i) => {
    index = (i + shots.length) % shots.length;
    img.src = mediaUrl(shots[index]);
    img.alt = `Imagem ${index + 1} de ${shots.length} — ${game.name}`;
    counter.textContent = `${index + 1} / ${shots.length}`;
    prev.hidden = next.hidden = shots.length < 2;
  };

  grid.addEventListener('click', (e) => {
    const item = e.target.closest('.gallery__item');
    if (!item) return;
    opener = item;
    show(Number(item.dataset.index));
    dialog.showModal();
  });
  dialog.onclick = (e) => {
    const action = e.target.closest('[data-lightbox]')?.dataset.lightbox;
    if (action === 'prev') show(index - 1);
    else if (action === 'next') show(index + 1);
    else if (action === 'close' || e.target === dialog) dialog.close();
  };
  dialog.onkeydown = (e) => {
    if (e.key === 'ArrowLeft') show(index - 1);
    else if (e.key === 'ArrowRight') show(index + 1);
  };
  dialog.onclose = () => { if (opener) opener.focus(); };
}

/**
 * Editor da galeria no formulário. Novas imagens ficam pendentes e só são
 * enviadas depois que o jogo é salvo; remoções também só valem ao salvar.
 */
function createGalleryEditor(container, existing, onChange) {
  let kept = [...existing];
  const removed = [];
  let pending = []; // { file, url }
  const input = container.querySelector('#screenshots');
  const list = container.querySelector('#screenshots-list');
  const errorEl = container.querySelector('#screenshots-error');

  function render() {
    const items = [
      ...kept.map((src) => ({ src, key: `k:${src}` })),
      ...pending.map((p, i) => ({ src: p.url, key: `p:${i}`, isNew: true })),
    ];
    list.innerHTML = items.map((it, i) => `
      <li class="shot-edit${it.isNew ? ' shot-edit--new' : ''}" data-neon>
        <img ${mediaSrc(it.src)} alt="Imagem ${i + 1} da galeria">
        ${it.isNew ? '<span class="shot-edit__tag">nova</span>' : ''}
        <button type="button" class="shot-edit__remove" data-key="${escapeHtml(it.key)}" aria-label="Remover imagem ${i + 1}">×</button>
      </li>`).join('');
    list.hidden = !items.length;
    applyNeon(list);
  }

  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = '';
    const problems = [];
    for (const file of files) {
      if (kept.length + pending.length >= MAX_SCREENSHOTS) {
        problems.push(`Limite de ${MAX_SCREENSHOTS} imagens por jogo.`);
        break;
      }
      if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) problems.push(`${file.name}: use JPG, JPEG, PNG ou WEBP.`);
      else if (file.size > MAX_IMAGE_BYTES) problems.push(`${file.name}: máximo de 40 MB.`);
      else pending.push({ file, url: URL.createObjectURL(file) });
    }
    errorEl.textContent = problems.join(' ');
    errorEl.hidden = !problems.length;
    render();
    onChange();
  });

  list.addEventListener('click', (e) => {
    const btn = e.target.closest('.shot-edit__remove');
    if (!btn) return;
    const [kind, value] = [btn.dataset.key.slice(0, 1), btn.dataset.key.slice(2)];
    if (kind === 'k') {
      kept = kept.filter((s) => s !== value);
      removed.push(value);
    } else {
      const [item] = pending.splice(Number(value), 1);
      URL.revokeObjectURL(item.url);
    }
    render();
    onChange();
  });

  render();
  return {
    get removed() { return [...removed]; },
    get pending() { return pending.map((p) => p.file); },
    dispose() { pending.forEach((p) => URL.revokeObjectURL(p.url)); },
  };
}

/** Comprime as novas imagens e envia, junto com as remoções, depois de salvar o jogo. */
async function syncGallery(saved, gallery, progress) {
  const failures = [];
  const files = gallery.pending;
  const images = [];
  for (let i = 0; i < files.length; i += 1) {
    progress(`Comprimindo imagens ${i + 1}/${files.length}…`);
    try {
      images.push({ name: files[i].name, data: await prepareImage(files[i]) });
    } catch (err) {
      failures.push(`${files[i].name}: ${err.message}`);
    }
  }
  if (!gallery.removed.length && !images.length) return { game: saved, failures };
  progress('Enviando imagens…');
  const result = await api.saveGallery(saved.id, { remove: gallery.removed, add: images }, progress);
  return { game: result.game, failures: [...failures, ...result.failures] };
}

/* ------------------------------------------------------------------ */
/* Formulário                                                          */
/* ------------------------------------------------------------------ */

/**
 * @param {{game?: object, wish?: object, year?: number}} ctx
 *   game → edição; wish → transferência da lista de desejos; nada → novo.
 */
function renderForm({ game = null, wish = null, year = null } = {}) {
  const isEdit = Boolean(game);
  setTitle(isEdit ? `Editar ${game.name}` : 'Novo jogo');
  root.innerHTML = '';
  root.appendChild(formTemplate.content.cloneNode(true));

  const form = root.querySelector('#game-form');
  const el = (id) => form.querySelector(`#${id}`);
  const errorBox = el('form-error');
  const existingCover = game ? game.cover : (wish && wish.cover) || '';
  let newCover = null;

  el('form-title').textContent = isEdit ? 'Editar jogo' : 'Novo jogo';
  if (wish) {
    const notice = el('transfer-notice');
    notice.hidden = false;
    notice.innerHTML = `Iniciando <strong>${escapeHtml(wish.name)}</strong>: ele entra no arquivo com o status
      <strong>Jogando</strong> e sai da lista “Quero jogar” quando você salvar.`;
  }

  const source = game || {};
  el('name').value = source.name || (wish ? wish.name : '');
  // Ano: lista de anos (do próximo até MIN_YEAR), não um campo de texto.
  const yearInput = el('year');
  const chosenYear = source.year || year || currentYear();
  const years = [];
  for (let y = Math.max(maxYear(), chosenYear); y >= Math.min(MIN_YEAR, chosenYear); y -= 1) years.push(y);
  yearInput.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join('');
  yearInput.value = String(chosenYear);
  el('start-date').value = source.startDate || '';
  el('end-date').value = source.endDate || '';
  // O calendário da data final não deixa escolher dia anterior à data inicial.
  const syncEndMin = () => { el('end-date').min = el('start-date').value; };
  syncEndMin();
  el('start-date').addEventListener('change', syncEndMin);
  el('comments').value = source.comments || '';
  // Ao iniciar um jogo da lista "Quero jogar", o status já vem como Jogando.
  const initialStatus = isEdit ? game.status : (wish ? 'playing' : null);
  if (initialStatus) {
    const radio = form.querySelector(`input[name=status][value=${initialStatus}]`);
    if (radio) radio.checked = true;
  }

  const markDirty = () => { dirty = true; };
  const rating = createRatingInput(el('rating'), source.rating ?? null, markDirty);
  renderPlatformPicker(el('platforms'), source.platforms || (wish ? wish.platforms || [] : []));
  renderGenrePicker(el('genres'), source.genres || []);
  const gallery = createGalleryEditor(form, source.screenshots || [], markDirty);

  const preview = el('cover-preview');
  const setPreview = (src) => {
    preview.innerHTML = src
      ? `<img ${mediaSrc(src)} alt="Pré-visualização da capa">`
      : '<span class="cover-drop__empty"><span aria-hidden="true">+</span>Escolher capa</span>';
  };
  setPreview(existingCover);
  el('cover-help').textContent = existingCover
    ? 'Escolha outra imagem para substituir a capa atual.'
    : 'JPG, JPEG, PNG ou WEBP, até 40 MB (comprimida automaticamente). Proporção vertical (2:3) fica melhor.';

  el('cover').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) {
      e.target.value = '';
      showError(problem);
      return;
    }
    errorBox.hidden = true;
    try {
      newCover = await prepareImage(file);
    } catch (err) {
      e.target.value = '';
      showError(err.message);
      return;
    }
    setPreview(newCover);
    dirty = true;
  });

  form.addEventListener('input', markDirty);

  function showError(message, field) {
    errorBox.textContent = message;
    errorBox.hidden = false;
    errorBox.scrollIntoView({ behavior: motionEnabled() ? 'smooth' : 'auto', block: 'center' });
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), 'form-error'].filter(Boolean).join(' '));
      field.focus({ preventScroll: true });
    }
  }

  // Ao corrigir um campo, ele deixa de ser marcado como inválido.
  form.addEventListener('input', (e) => {
    const field = e.target;
    if (field.getAttribute('aria-invalid') !== 'true') return;
    field.removeAttribute('aria-invalid');
    const rest = (field.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== 'form-error');
    if (rest.length) field.setAttribute('aria-describedby', rest.join(' '));
    else field.removeAttribute('aria-describedby');
  });

  el('btn-cancel').addEventListener('click', () => {
    if (dirty && !window.confirm('Descartar as alterações não salvas?')) return;
    dirty = false;
    if (isEdit) renderView(game);
    else window.location.href = wish ? 'index.html#desejos' : 'index.html';
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.hidden = true;

    const name = el('name').value.trim();
    if (!name) return showError('Informe o nome do jogo.', el('name'));
    if (!newCover && !existingCover) return showError('Escolha uma capa para o jogo.', el('cover'));
    const statusInput = form.querySelector('input[name=status]:checked');
    if (!statusInput) return showError('Escolha o status do jogo.', form.querySelector('input[name=status]'));
    const yearValue = Number(yearInput.value);
    if (!Number.isInteger(yearValue) || yearValue < MIN_YEAR || yearValue > maxYear()) {
      return showError(`Informe um ano entre ${MIN_YEAR} e ${maxYear()}.`, yearInput);
    }
    const startDate = el('start-date').value || null;
    const endDate = el('end-date').value || null;
    if (startDate && endDate && endDate < startDate) {
      return showError('A data final não pode ser anterior à data inicial.', el('end-date'));
    }
    let platforms;
    try {
      platforms = readPlatformPicker(el('platforms'));
    } catch (err) {
      return showError(err.message);
    }

    if (!isEdit) {
      const twin = data.games.find((g) => normalizeText(g.name) === normalizeText(name) && g.year === yearValue);
      if (twin && !window.confirm(`“${twin.name}” já está no diário em ${yearValue}. Cadastrar mesmo assim?`)) return undefined;
    }

    const payload = {
      name,
      rating: rating.value,
      status: statusInput.value,
      year: yearValue,
      startDate,
      endDate,
      platforms,
      genres: readGenrePicker(el('genres')),
      comments: el('comments').value,
      coverImage: newCover || undefined,
      fromWishlistId: wish ? wish.id : undefined,
    };

    const saveBtn = el('btn-save');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Salvando…';
    try {
      let saved = isEdit ? await api.updateGame(game.id, payload) : await api.createGame(payload);
      const sync = await syncGallery(saved, gallery, (text) => { saveBtn.textContent = text; });
      saved = sync.game;
      gallery.dispose();
      if (sync.failures.length) toast(`O jogo foi salvo, mas algumas imagens da galeria falharam: ${sync.failures.join(' ')}`, 'error');
      if (isEdit) data.games = data.games.map((g) => (g.id === saved.id ? saved : g));
      else data.games.push(saved);
      dirty = false;
      history.replaceState(null, '', `jogo.html?id=${encodeURIComponent(saved.id)}`);
      renderView(saved);
      window.scrollTo({ top: 0 });
      toast(isEdit ? 'Alterações salvas.' : `“${saved.name}” entrou no seu diário.`);
    } catch (err) {
      showError(err.message);
      saveBtn.disabled = false;
      saveBtn.textContent = 'Salvar';
    }
    return undefined;
  });

  el('name').focus();
}

/* ------------------------------------------------------------------ */
/* Início                                                              */
/* ------------------------------------------------------------------ */

async function main() {
  initPage();
  try {
    data = await loadData();
    mode = data.mode;
  } catch (err) {
    showMessage(err.message);
    return;
  }

  const id = getParam('id');
  const wishId = getParam('desejo');
  const isNew = getParam('novo') !== null;

  if (id) {
    const game = data.games.find((g) => g.id === id);
    if (!game) return showMessage('Jogo não encontrado. Ele pode ter sido excluído.');
    return renderView(game);
  }
  if (mode !== 'local') {
    const info = getServerInfo();
    if (!info || !info.authEnabled) return showMessage('Este site está no modo leitura: cadastro e edição não estão disponíveis.');
    root.innerHTML = `
      <div class="error-box" role="alert">
        <p>Para cadastrar ou editar, entre como dono.</p>
        <p class="error-box__actions">
          <button type="button" class="btn btn--primary" id="login-open">Entrar</button>
          <a class="btn btn--ghost" href="index.html">Voltar ao arquivo</a>
        </p>
      </div>`;
    document.getElementById('login-open').addEventListener('click', openLoginDialog);
    return openLoginDialog();
  }
  if (wishId) {
    const wish = data.wishlist.find((w) => w.id === wishId);
    if (!wish) return showMessage('Este jogo não está mais na lista de desejos. Ele pode já ter sido transferido.');
    return renderForm({ wish });
  }
  if (isNew) {
    const year = Number(getParam('ano'));
    return renderForm({ year: Number.isInteger(year) && year >= MIN_YEAR ? year : null });
  }
  window.location.replace('index.html');
  return undefined;
}

main();
