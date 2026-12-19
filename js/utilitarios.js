/* Funções compartilhadas entre as páginas. */

import { detectMode, getServerInfo, EXPECTED_API_VERSION, api } from './armazenamento.js';
import { initParticles } from './efeitos.js';

export const PLATFORMS = [
  'PC',
  'PlayStation 4',
  'PlayStation 5',
  'Xbox One',
  'Xbox Series X/S',
  'Nintendo Switch',
  'Nintendo Switch 2',
];

/** Status de conclusão, na ordem exibida no formulário. */
export const STATUS_LABELS = {
  playing: 'Jogando',
  completed: 'Zerado',
  not_completed: 'Não zerado',
  paused: 'Em pausa',
  abandoned: 'Abandonado',
};

/** Gêneros pré-definidos (o jogo pode ter mais de um). */
export const GENRES = [
  'Ação',
  'Aventura',
  'RPG',
  'Mundo aberto',
  'Tiro',
  'Luta',
  'Hack and slash',
  'Soulslike',
  'Plataforma',
  'Metroidvania',
  'Roguelike',
  'Terror',
  'Sobrevivência',
  'Furtividade',
  'Estratégia',
  'Simulação',
  'Esportes',
  'Corrida',
  'Puzzle',
  'Ritmo e música',
  'Sandbox',
  'Battle royale',
  'MMO',
  'Visual novel',
  'Party',
  'Point and click',
];

export const PRIORITY_LABELS = { high: 'Alta', medium: 'Média', low: 'Baixa' };
export const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Tamanho máximo do arquivo escolhido; depois ele é comprimido (js/imagens.js). */
export const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
export const MIN_YEAR = 1950;

export const currentYear = () => new Date().getFullYear();
export const maxYear = () => currentYear() + 1;

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Remove acentos e caixa para comparar textos. */
export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatRating(rating) {
  return Number(rating).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** "2026-03-15" → "15/03/2026" */
export function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export function getParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

const STAR_PATH = 'M12 2.6l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.4l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z';

function starRow() {
  return Array.from({ length: 5 }, () =>
    `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${STAR_PATH}"/></svg>`).join('');
}

/**
 * Estrelas de 0,5 a 5. Sem nota → estrelas vazias com rótulo "Sem nota".
 * A camada preenchida é recortada na largura proporcional à nota
 * (com folga de 6px em cima, embaixo e à esquerda para o brilho do neon).
 */
export function starsHtml(rating, { showNumber = false, size = '' } = {}) {
  const has = typeof rating === 'number' && rating > 0;
  const label = has ? `Avaliação: ${formatRating(rating)} de 5 estrelas` : 'Sem avaliação';
  const pct = has ? (rating / 5) * 100 : 0;
  return `
    <span class="stars ${size ? `stars--${size}` : ''} ${has ? '' : 'stars--none'}" role="img" aria-label="${label}">
      <span class="stars__row stars__row--empty">${starRow()}</span>
      <span class="stars__row stars__row--fill" style="clip-path: inset(-6px ${pct >= 100 ? '-6px' : `${100 - pct}%`} -6px -6px)">${starRow()}</span>
    </span>${showNumber ? `<span class="stars__number">${has ? formatRating(rating) : '—'}</span>` : ''}`;
}

export function validateImageFile(file) {
  if (!file) return 'Selecione uma imagem.';
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return 'Formato não aceito. Use JPG, JPEG, PNG ou WEBP.';
  if (file.size > MAX_IMAGE_BYTES) return 'A imagem deve ter no máximo 40 MB.';
  return null;
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsText(file);
  });
}

export function debounce(fn, wait = 150) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/** Mensagem curta no canto da tela (anunciada a leitores de tela). */
export function toast(message, type = 'ok') {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toast-region';
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  const item = document.createElement('div');
  item.className = `toast toast--${type}`;
  item.textContent = message;
  region.appendChild(item);
  setTimeout(() => {
    item.classList.add('toast--leaving');
    setTimeout(() => item.remove(), 300);
  }, type === 'error' ? 6000 : 3500);
}

/* ---------- Seletor de plataformas (formulário do jogo e lista de desejos) ---------- */

let pickerCount = 0;

/**
 * Monta checkboxes das plataformas + "Outra" com campo de texto.
 * Plataformas fora da lista entram no campo "Outra", separadas por vírgula.
 */
export function renderPlatformPicker(container, selected = []) {
  pickerCount += 1;
  const prefix = `plat${pickerCount}`;
  const known = selected.filter((p) => PLATFORMS.includes(p));
  const others = selected.filter((p) => !PLATFORMS.includes(p));
  container.innerHTML = `
    <div class="chip-group">
      ${PLATFORMS.map((p, i) => `
        <label class="chip" for="${prefix}-${i}">
          <input type="checkbox" id="${prefix}-${i}" value="${escapeHtml(p)}" ${known.includes(p) ? 'checked' : ''}>
          <span>${escapeHtml(p)}</span>
        </label>`).join('')}
      <label class="chip" for="${prefix}-other">
        <input type="checkbox" id="${prefix}-other" data-other ${others.length ? 'checked' : ''}>
        <span>Outra</span>
      </label>
    </div>
    <div class="other-platform" ${others.length ? '' : 'hidden'}>
      <label class="field__label" for="${prefix}-other-name">Nome da outra plataforma</label>
      <input class="input" type="text" id="${prefix}-other-name" maxlength="120"
        placeholder="Ex.: Mega Drive, Steam Deck" value="${escapeHtml(others.join(', '))}">
      <p class="field__hint">Para mais de uma, separe por vírgula.</p>
    </div>`;
  const otherBox = container.querySelector('[data-other]');
  const otherWrap = container.querySelector('.other-platform');
  otherBox.addEventListener('change', () => {
    otherWrap.hidden = !otherBox.checked;
    if (otherBox.checked) otherWrap.querySelector('input').focus();
  });
}

/** Lê o seletor. Lança erro se "Outra" estiver marcada sem nome. */
export function readPlatformPicker(container) {
  const values = [...container.querySelectorAll('input[type=checkbox]:checked:not([data-other])')].map((i) => i.value);
  const otherBox = container.querySelector('[data-other]');
  if (otherBox.checked) {
    const names = container.querySelector('.other-platform input').value
      .split(',').map((s) => s.trim()).filter(Boolean);
    if (!names.length) throw new Error('Informe o nome da outra plataforma.');
    values.push(...names);
  }
  return values;
}

/* ---------- Seletor de gêneros ---------- */

let genrePickerCount = 0;

/** Chips dos gêneros pré-definidos; gêneros antigos fora da lista aparecem marcados no fim. */
export function renderGenrePicker(container, selected = []) {
  genrePickerCount += 1;
  const prefix = `gen${genrePickerCount}`;
  const options = [...GENRES, ...selected.filter((g) => !GENRES.includes(g))];
  container.innerHTML = `
    <div class="chip-group">
      ${options.map((g, i) => `
        <label class="chip" for="${prefix}-${i}">
          <input type="checkbox" id="${prefix}-${i}" value="${escapeHtml(g)}" ${selected.includes(g) ? 'checked' : ''}>
          <span>${escapeHtml(g)}</span>
        </label>`).join('')}
    </div>`;
}

export function readGenrePicker(container) {
  return [...container.querySelectorAll('input[type=checkbox]:checked')].map((i) => i.value);
}

/* ---------- Avaliação clicável ---------- */

/**
 * Componente de nota: clique na metade esquerda/direita da estrela,
 * ou use as setas do teclado. 0 = sem nota.
 */
export function createRatingInput(container, initial = null, onChange = () => {}) {
  let value = typeof initial === 'number' ? initial : 0;
  container.innerHTML = `
    <div class="rating-input">
      <div class="rating-input__stars" role="slider" tabindex="0" aria-label="Nota"
        aria-valuemin="0" aria-valuemax="5" aria-valuenow="0"></div>
      <span class="rating-input__value" aria-hidden="true"></span>
      <button type="button" class="btn btn--ghost btn--small rating-input__clear">Sem nota</button>
    </div>`;
  const stars = container.querySelector('.rating-input__stars');
  const output = container.querySelector('.rating-input__value');
  const clear = container.querySelector('.rating-input__clear');

  function paint(v) {
    stars.innerHTML = starsHtml(v || null, { size: 'large' });
    const inner = stars.querySelector('.stars');
    inner.removeAttribute('role');
    inner.removeAttribute('aria-label');
  }

  function render() {
    paint(value);
    output.textContent = value ? `${formatRating(value)} / 5` : 'Sem nota';
    stars.setAttribute('aria-valuenow', String(value));
    stars.setAttribute('aria-valuetext', value ? `${formatRating(value)} estrelas` : 'Sem nota');
    clear.hidden = !value;
  }

  function set(v) {
    value = Math.min(5, Math.max(0, Math.round(v * 2) / 2));
    render();
    onChange(value || null);
  }

  function valueAt(clientX) {
    const row = stars.querySelector('.stars');
    const rect = row.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    return Math.min(5, Math.max(0.5, Math.ceil(ratio * 10) / 2));
  }

  stars.addEventListener('click', (e) => set(valueAt(e.clientX)));
  stars.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') paint(valueAt(e.clientX));
  });
  stars.addEventListener('pointerleave', () => paint(value));
  stars.addEventListener('keydown', (e) => {
    const steps = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 };
    if (e.key in steps) set(value + steps[e.key]);
    else if (e.key === 'Home' || e.key === 'Delete' || e.key === 'Backspace') set(0);
    else if (e.key === 'End') set(5);
    else return;
    e.preventDefault();
  });
  clear.addEventListener('click', () => {
    set(0);
    stars.focus();
  });

  render();
  return {
    get value() { return value || null; },
    set value(v) { value = typeof v === 'number' ? v : 0; render(); },
  };
}

/* ---------- Cabeçalho e modo da página ---------- */

const NAV_ITEMS = [
  { key: 'arquivo', href: 'index.html#arquivo', label: 'Arquivo' },
  { key: 'desejos', href: 'index.html#desejos', label: 'Quero jogar' },
  { key: 'estatisticas', href: 'estatisticas.html', label: 'Estatísticas' },
  { key: 'config', href: 'configuracoes.html', label: 'Configurações' },
];

/** Faísca de 4 pontas, decoração do cabeçalho (cor definida no CSS). */
const SPARK = '<svg viewBox="0 0 16 16" focusable="false"><path d="M8 0l1.6 6.4L16 8l-6.4 1.6L8 16l-1.6-6.4L0 8l6.4-1.6z"/></svg>';

/** Cadeado do botão Entrar/Sair. */
const LOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

/* ---------- Dono: entrar com senha ---------- */

let loginDialog = null;

/**
 * Card que pede a senha do dono. Ao acertar, recarrega a página já no
 * modo de edição. Pode ser aberto de qualquer página (ex.: formulário).
 */
export function openLoginDialog() {
  const info = getServerInfo() || {};
  const viaGithub = info.backend === 'github';
  if (!loginDialog) {
    loginDialog = document.createElement('dialog');
    loginDialog.className = 'dialog login-dialog';
    loginDialog.setAttribute('aria-labelledby', 'login-title');
    loginDialog.innerHTML = `
      <form class="dialog__form" method="dialog" novalidate>
        <span class="login-dialog__icon" aria-hidden="true">${LOCK_ICON}</span>
        <h2 class="dialog__title" id="login-title">Área do dono</h2>
        ${viaGithub ? `
        <p class="muted login-dialog__text">Para editar, cole a chave de acesso do GitHub (token). Ela fica salva só neste navegador.</p>
        <div class="field">
          <label class="field__label" for="login-repo">Repositório</label>
          <input class="input" type="text" id="login-repo" value="${escapeHtml(info.repo || '')}" autocomplete="off" spellcheck="false" placeholder="usuario/repositorio" required>
        </div>
        <div class="field">
          <label class="field__label" for="login-password">Chave de acesso</label>
          <input class="input" type="password" id="login-password" autocomplete="off" spellcheck="false" placeholder="github_pat_…" required>
        </div>` : `
        <p class="muted login-dialog__text">Qualquer pessoa pode ver o arquivo. Para editar, prove que é o dono.</p>
        <input type="text" name="username" value="dono" autocomplete="username" hidden>
        <div class="field">
          <label class="field__label" for="login-password">Senha</label>
          <input class="input" type="password" id="login-password" autocomplete="current-password" required>
        </div>`}
        <p class="form-error" id="login-error" role="alert" hidden></p>
        <div class="dialog__actions">
          <button type="button" class="btn btn--ghost" data-login-cancel>Cancelar</button>
          <button type="submit" class="btn btn--primary" id="login-submit">Entrar</button>
        </div>
      </form>`;
    document.body.append(loginDialog);
    const form = loginDialog.querySelector('form');
    const input = loginDialog.querySelector('#login-password');
    const error = loginDialog.querySelector('#login-error');
    const submit = loginDialog.querySelector('#login-submit');
    const showError = (msg) => {
      error.textContent = msg;
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', 'login-error');
      input.select();
    };
    input.addEventListener('input', () => { error.hidden = true; input.removeAttribute('aria-invalid'); });
    loginDialog.querySelector('[data-login-cancel]').addEventListener('click', () => loginDialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input.value) return showError(viaGithub ? 'Cole a chave de acesso.' : 'Digite a senha.');
      submit.disabled = true;
      try {
        await api.login(input.value, viaGithub ? loginDialog.querySelector('#login-repo').value : undefined);
        window.location.reload();
      } catch (err) {
        showError(err.message);
      } finally {
        submit.disabled = false;
      }
      return undefined;
    });
  }
  loginDialog.querySelector('#login-error').hidden = true;
  loginDialog.querySelector('#login-password').value = '';
  loginDialog.showModal();
  loginDialog.querySelector('#login-password').focus();
}

/** Mostra "Entrar" ou "Sair" no menu quando o servidor tem senha de dono. */
function initAuthButton(mode) {
  const btn = document.getElementById('auth-btn');
  const info = getServerInfo();
  if (!btn || !info || !info.authEnabled) return;
  const owner = mode === 'local';
  btn.hidden = false;
  btn.querySelector('span').textContent = owner ? 'Sair' : 'Entrar';
  btn.setAttribute('aria-label', owner ? 'Sair do modo dono' : 'Entrar como dono para editar');
  btn.classList.toggle('site-nav__auth--on', owner);
  btn.addEventListener('click', async () => {
    if (!owner) return openLoginDialog();
    try {
      await api.logout();
    } finally {
      window.location.reload();
    }
    return undefined;
  });
}

/** Controle do logotipo, nas cores da paleta (segue a paleta escolhida). */
const BRAND_MARK = `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect x="6" y="18" width="52" height="30" rx="15" style="fill:var(--coral)"/><rect x="15" y="30" width="12" height="5" rx="1.5" style="fill:var(--graphite)"/><rect x="18.5" y="26.5" width="5" height="12" rx="1.5" style="fill:var(--graphite)"/><circle cx="42" cy="29" r="3.6" style="fill:var(--yellow)"/><circle cx="49" cy="36" r="3.6" style="fill:var(--cream)"/></svg>`;

function currentNavKey() {
  const page = window.location.pathname.split('/').pop() || 'index.html';
  if (page === 'estatisticas.html') return 'estatisticas';
  if (page === 'configuracoes.html') return 'config';
  if (page === 'index.html') return window.location.hash === '#desejos' ? 'desejos' : 'arquivo';
  return '';
}

/** Cabeçalho único, igual em todas as páginas. */
function renderHeader() {
  const header = document.getElementById('site-header');
  if (!header) return;
  header.innerHTML = `
    <div class="site-header__stripe" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
    <div class="container site-header__inner">
      <a class="brand" href="index.html">
        <span class="brand__mark">${BRAND_MARK}</span>
        <span class="brand__text">
          <span class="brand__title">Diário Gamer</span>
          <span class="brand__subtitle">Arquivo pessoal de jogos.<span class="brand__cursor" aria-hidden="true"></span></span>
        </span>
        <span class="brand__sparks" aria-hidden="true">${SPARK}${SPARK}${SPARK}</span>
      </a>
      <button type="button" class="menu-toggle" aria-expanded="false" aria-controls="site-nav">
        <span class="menu-toggle__bars" aria-hidden="true"></span><span class="visually-hidden">Menu</span>
      </button>
      <nav class="site-nav" id="site-nav" aria-label="Principal">
        ${NAV_ITEMS.map((item) => `<a class="site-nav__link" data-nav="${item.key}" href="${item.href}">${item.label}</a>`).join('')}
        <button type="button" class="site-nav__link site-nav__auth" id="auth-btn" hidden>${LOCK_ICON}<span>Entrar</span></button>
      </nav>
    </div>`;
  const mark = () => {
    const key = currentNavKey();
    header.querySelectorAll('[data-nav]').forEach((a) => {
      if (a.dataset.nav === key) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  };
  mark();
  window.addEventListener('hashchange', mark);
}

/**
 * Monta o cabeçalho, as partículas e o menu compacto (celular) e marca o
 * <body> com o modo: data-mode="local" (edição) ou "readonly" (publicado).
 */
export async function initPage() {
  renderHeader();
  initParticles();
  const toggle = document.querySelector('.menu-toggle');
  const nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!open));
      nav.classList.toggle('is-open', !open);
    });
    const close = () => {
      toggle.setAttribute('aria-expanded', 'false');
      nav.classList.remove('is-open');
    };
    nav.addEventListener('click', (e) => { if (e.target.closest('a, button')) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) {
        close();
        toggle.focus();
      }
    });
  }
  const mode = await detectMode();
  document.body.dataset.mode = mode;
  const banner = document.getElementById('mode-banner');
  const info = getServerInfo();
  if (banner && mode === 'local' && (!info.apiVersion || info.apiVersion < EXPECTED_API_VERSION)) {
    banner.hidden = false;
    banner.classList.add('mode-banner--warn');
    banner.textContent = 'O servidor em execução é de uma versão anterior do Diário Gamer. '
      + 'Pare-o (Ctrl+C no terminal) e rode "npm start" de novo antes de cadastrar ou editar.';
  } else if (banner && window.location.protocol === 'file:') {
    banner.hidden = false;
    banner.textContent = 'Abra o projeto pelo servidor: rode "npm start" e acesse http://localhost:3000.';
  }
  // Visitantes veem o site completo, sem aviso; o dono entra pelo botão do menu.
  initAuthButton(mode);
  return mode;
}
