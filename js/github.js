/*
 * Modo GitHub: o site fica no GitHub Pages e o próprio navegador grava os
 * dados no repositório, pela API do GitHub, com a chave de acesso do dono.
 *
 * - Visitante: lê data/jogos.json e as imagens publicadas pelo Pages.
 * - Dono (chave salva neste navegador): lê e grava direto no repositório.
 *   Cada salvamento vira um único commit com o JSON e as imagens novas;
 *   as imagens aparecem na hora (raw.githubusercontent.com), sem esperar o Pages.
 *
 * Cada operação é aplicada sobre a versão mais recente do repositório, então
 * editar no celular e no PC não sobrescreve o que o outro salvou.
 */

import {
  SCHEMA_VERSION, MAX_SCREENSHOTS, ValidationError, migrateGame, buildGameFields, buildWishFields,
} from './regras.js';

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const STORAGE_KEY = 'dg-github';
const DATA_PATH = 'data/jogos.json';
const COVER_PREFIX = 'assets/covers/';
const SCREENSHOT_PREFIX = 'assets/screenshots/';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Por quanto tempo a chave conferida vale sem conferir de novo antes de abrir a página. */
const RECHECK_MS = 6 * 60 * 60 * 1000;
/** Dados lidos há pouco são reaproveitados ao trocar de página (abre na hora). */
const SNAPSHOT_KEY = 'dg-github-data';
const SNAPSHOT_MS = 60 * 1000;

let session = null; // { token, owner, repo, branch }

class GithubError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/* ---------------- configuração e sessão ---------------- */

function readStored() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/** Está publicado no GitHub Pages (usuario.github.io)? */
export function isGithubPages() {
  return /\.github\.io$/i.test(window.location.hostname);
}

/**
 * Repositório do site: o salvo neste navegador ou, no Pages, o do endereço
 * (usuario.github.io/repositorio/ → usuario/repositorio).
 */
export function githubTarget() {
  const stored = readStored();
  if (stored && stored.owner && stored.repo) return { owner: stored.owner, repo: stored.repo };
  const m = window.location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
  if (!m) return null;
  const owner = m[1];
  const first = window.location.pathname.split('/').filter(Boolean)[0];
  const repo = first && !first.includes('.') ? first : `${owner}.github.io`;
  return { owner, repo };
}

export function hasStoredToken() {
  const stored = readStored();
  return Boolean(stored && stored.token);
}

export function getSession() {
  return session;
}

async function gh(method, url, { body, token = session && session.token, raw = false } = {}) {
  let res;
  try {
    res = await fetch(url.startsWith('http') ? url : API + url, {
      method,
      cache: 'no-store',
      headers: {
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GithubError(0, 'Sem conexão com o GitHub. Confira a internet e tente de novo.');
  }
  if (res.ok) return raw ? res.text() : (res.status === 204 ? null : res.json());
  let message = '';
  try {
    message = (await res.json()).message || '';
  } catch { /* sem corpo */ }
  if (res.status === 401) {
    throw new GithubError(401, 'A chave do GitHub é inválida ou venceu. Clique em Sair e entre de novo com uma chave nova.');
  }
  if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
    throw new GithubError(429, 'O limite de uso da API do GitHub foi atingido. Tente de novo em alguns minutos.');
  }
  if (res.status === 403 || (res.status === 404 && !raw)) {
    throw new GithubError(res.status, 'Sem acesso ao repositório. Confira o nome do repositório e se a chave tem permissão de escrita (Contents: Read and write).');
  }
  throw new GithubError(res.status, message || `Erro ${res.status} do GitHub.`);
}

/** Confere a chave: precisa ter permissão de escrita no repositório. */
async function validate(token, owner, repo) {
  const info = await gh('GET', `/repos/${owner}/${repo}`, { token });
  if (!info.permissions || !info.permissions.push) {
    throw new GithubError(403, 'Essa chave só tem leitura. No GitHub, dê a ela a permissão "Contents: Read and write" neste repositório.');
  }
  return { token, owner, repo, branch: info.default_branch || 'main' };
}

/** Salva a chave neste navegador depois de conferir que ela grava no repositório. */
export async function connect(token, owner, repo) {
  const clean = String(token || '').trim();
  if (!clean) throw new GithubError(400, 'Cole a chave de acesso do GitHub.');
  if (!owner || !repo) throw new GithubError(400, 'Informe o repositório no formato usuario/repositorio.');
  session = await validate(clean, owner, repo);
  remember(session);
  return session;
}

function remember(s) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    token: s.token, owner: s.owner, repo: s.repo, branch: s.branch, checkedAt: Date.now(),
  }));
}

export function disconnect() {
  session = null;
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(SNAPSHOT_KEY);
}

/** Retoma a sessão salva neste navegador. Devolve null se não houver chave válida. */
export async function resume() {
  const stored = readStored();
  const target = githubTarget();
  if (!stored || !stored.token || !target) return null;
  const fresh = stored.branch && stored.checkedAt && Date.now() - stored.checkedAt < RECHECK_MS
    && stored.owner === target.owner && stored.repo === target.repo;
  if (fresh) {
    // Conferida há pouco: abre na hora, sem esperar o GitHub. Se a chave tiver
    // sido revogada nesse meio-tempo, a primeira gravação avisa (erro 401).
    session = { token: stored.token, owner: stored.owner, repo: stored.repo, branch: stored.branch };
    return session;
  }
  try {
    session = await validate(stored.token, target.owner, target.repo);
    remember(session);
    return session;
  } catch (err) {
    session = null;
    // Chave vencida ou revogada: some daqui, o dono entra de novo.
    if (err.status === 401 || err.status === 403) disconnect();
    return null;
  }
}

/** Endereço de uma imagem do repositório (aparece na hora, sem esperar o Pages). */
export function mediaUrl(rel) {
  if (!session || typeof rel !== 'string' || !rel.startsWith('assets/')) return rel;
  const path = rel.split('/').map(encodeURIComponent).join('/');
  return `${RAW}/${session.owner}/${session.repo}/${encodeURIComponent(session.branch)}/${path}`;
}

/* ---------------- leitura ---------------- */

function emptyData() {
  return { version: SCHEMA_VERSION, updatedAt: null, games: [], wishlist: [] };
}

function normalizeData(raw) {
  const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    version: SCHEMA_VERSION,
    updatedAt: data.updatedAt || null,
    games: Array.isArray(data.games) ? data.games.map(migrateGame) : [],
    wishlist: Array.isArray(data.wishlist) ? data.wishlist : [],
  };
}

async function readDataAt(ref) {
  const repoPath = `/repos/${session.owner}/${session.repo}`;
  let text;
  try {
    text = await gh('GET', `${repoPath}/contents/${DATA_PATH}?ref=${encodeURIComponent(ref)}`, { raw: true });
  } catch (err) {
    if (err.status === 404) return emptyData();
    throw err;
  }
  try {
    return normalizeData(JSON.parse(text));
  } catch {
    throw new GithubError(500, `${DATA_PATH} no repositório não é um JSON válido.`);
  }
}

function saveSnapshot(data) {
  try {
    sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ repo: `${session.owner}/${session.repo}`, at: Date.now(), data }));
  } catch { /* sem espaço: só não reaproveita */ }
}

/**
 * Dados do repositório (só para o dono). Ao navegar entre páginas, reaproveita
 * a leitura do último minuto; gravações sempre partem da versão mais recente.
 */
export async function readData() {
  try {
    const snap = JSON.parse(sessionStorage.getItem(SNAPSHOT_KEY) || 'null');
    if (snap && snap.repo === `${session.owner}/${session.repo}` && Date.now() - snap.at < SNAPSHOT_MS) return normalizeData(snap.data);
  } catch { /* ignora cópia inválida */ }
  const data = await readDataAt(session.branch);
  saveSnapshot(data);
  return data;
}

/* ---------------- gravação ---------------- */

function randomHex(bytes) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function uniqueId(data) {
  for (;;) {
    const id = randomHex(6);
    if (!data.games.some((g) => g.id === id) && !data.wishlist.some((w) => w.id === id)) return id;
  }
}

/** data URL → { base64, ext }, conferindo o formato. */
function decodeImage(dataUrl) {
  const m = typeof dataUrl === 'string' && dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
  if (!m) throw new ValidationError('Formato de imagem não aceito. Use JPG, JPEG, PNG ou WEBP.');
  const base64 = m[2];
  if (Math.floor((base64.length * 3) / 4) > MAX_IMAGE_BYTES) throw new ValidationError('A imagem deve ter no máximo 10 MB.');
  const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  return { base64, ext };
}

function newMediaPath(prefix, ownerId, ext) {
  return `${prefix}${ownerId}-${Date.now().toString(36)}${randomHex(2)}.${ext}`;
}

function isReferenced(data, rel) {
  return data.games.some((g) => g.cover === rel || (g.screenshots || []).includes(rel))
    || data.wishlist.some((w) => w.cover === rel);
}

/**
 * Aplica uma alteração sobre a versão mais recente do repositório e grava
 * tudo (JSON + imagens novas + imagens que deixaram de ser usadas) num único commit.
 *
 * mutate(data, files) altera `data` e devolve o resultado da operação;
 * files.add(prefix, ownerId, dataUrl) registra uma imagem nova e devolve o caminho;
 * files.dropIfUnused(rel) apaga a imagem se nenhum registro usar mais.
 */
async function commitChange(message, mutate) {
  if (!session) throw new GithubError(401, 'Entre como dono para editar.');
  const repoPath = `/repos/${session.owner}/${session.repo}`;
  const blobCache = new Map(); // dataUrl → { path, sha }

  for (let attempt = 1; ; attempt += 1) {
    const ref = await gh('GET', `${repoPath}/git/ref/heads/${encodeURIComponent(session.branch)}`);
    const headSha = ref.object.sha;
    const head = await gh('GET', `${repoPath}/git/commits/${headSha}`);
    const data = await readDataAt(headSha);

    const added = [];
    const dropped = new Set();
    const files = {
      add(prefix, ownerId, dataUrl) {
        const img = decodeImage(dataUrl);
        const cached = blobCache.get(dataUrl);
        const path = cached ? cached.path : newMediaPath(prefix, ownerId, img.ext);
        added.push({ path, dataUrl, base64: img.base64 });
        return path;
      },
      dropIfUnused(rel) {
        if (typeof rel === 'string' && rel.startsWith('assets/')) dropped.add(rel);
      },
    };
    const result = mutate(data, files);
    data.updatedAt = new Date().toISOString();

    for (const item of added) {
      if (!blobCache.has(item.dataUrl)) {
        const blob = await gh('POST', `${repoPath}/git/blobs`, { body: { content: item.base64, encoding: 'base64' } });
        blobCache.set(item.dataUrl, { path: item.path, sha: blob.sha });
      }
    }
    const json = `${JSON.stringify({
      version: SCHEMA_VERSION, updatedAt: data.updatedAt, games: data.games, wishlist: data.wishlist,
    }, null, 2)}\n`;
    const baseEntries = [
      { path: DATA_PATH, mode: '100644', type: 'blob', content: json },
      ...added.map((item) => ({ path: item.path, mode: '100644', type: 'blob', sha: blobCache.get(item.dataUrl).sha })),
    ];
    const removals = [...dropped].filter((rel) => !isReferenced(data, rel))
      .map((rel) => ({ path: rel, mode: '100644', type: 'blob', sha: null }));

    let tree;
    try {
      tree = await gh('POST', `${repoPath}/git/trees`, { body: { base_tree: head.tree.sha, tree: [...baseEntries, ...removals] } });
    } catch (err) {
      // Uma imagem a remover que não existe no repositório não pode travar o salvamento.
      if (!removals.length || err.status !== 422) throw err;
      tree = await gh('POST', `${repoPath}/git/trees`, { body: { base_tree: head.tree.sha, tree: baseEntries } });
    }
    const commit = await gh('POST', `${repoPath}/git/commits`, {
      body: { message: `Diário Gamer: ${message}`, tree: tree.sha, parents: [headSha] },
    });
    try {
      await gh('PATCH', `${repoPath}/git/refs/heads/${encodeURIComponent(session.branch)}`, { body: { sha: commit.sha, force: false } });
      saveSnapshot(data);
      return result;
    } catch (err) {
      // Outro aparelho salvou no meio do caminho: refaz sobre a versão nova.
      if (err.status !== 422 || attempt >= 3) {
        if (err.status === 422) throw new GithubError(409, 'Outro aparelho salvou ao mesmo tempo. Recarregue a página e tente de novo.');
        throw err;
      }
    }
  }
}

const notFound = (what) => new GithubError(404, `${what} não encontrado.`);

export function createGame(body = {}) {
  const fields = buildGameFields(body);
  return commitChange(`adiciona ${fields.name}`, (data, files) => {
    let wish = null;
    if (body.fromWishlistId) {
      wish = data.wishlist.find((w) => w.id === body.fromWishlistId);
      if (!wish) throw new GithubError(409, 'Este jogo já foi transferido ou removido da lista de desejos.');
    }
    const id = uniqueId(data);
    let cover;
    if (body.coverImage) cover = files.add(COVER_PREFIX, id, body.coverImage);
    else if (wish && wish.cover) cover = wish.cover;
    else throw new ValidationError('A capa é obrigatória.');
    const now = new Date().toISOString();
    const created = { id, ...fields, cover, screenshots: [], createdAt: now, updatedAt: now };
    data.games.push(created);
    if (wish) {
      data.wishlist = data.wishlist.filter((w) => w.id !== wish.id);
      files.dropIfUnused(wish.cover);
    }
    return created;
  });
}

export function updateGame(id, body = {}) {
  const fields = buildGameFields(body);
  return commitChange(`edita ${fields.name}`, (data, files) => {
    const index = data.games.findIndex((g) => g.id === id);
    if (index < 0) throw notFound('Jogo');
    const current = data.games[index];
    const cover = body.coverImage ? files.add(COVER_PREFIX, current.id, body.coverImage) : current.cover;
    if (!cover) throw new ValidationError('A capa é obrigatória.');
    const updated = { ...current, ...fields, cover, updatedAt: new Date().toISOString() };
    data.games[index] = updated;
    if (cover !== current.cover) files.dropIfUnused(current.cover);
    return updated;
  });
}

export function deleteGame(id) {
  return commitChange('exclui um jogo', (data, files) => {
    const game = data.games.find((g) => g.id === id);
    if (!game) throw notFound('Jogo');
    data.games = data.games.filter((g) => g.id !== id);
    [game.cover, ...(game.screenshots || [])].forEach((rel) => files.dropIfUnused(rel));
    return null;
  });
}

/** Remove e adiciona imagens da galeria num único commit. */
export function saveGallery(id, { remove = [], add = [] } = {}) {
  return commitChange('atualiza a galeria', (data, files) => {
    const index = data.games.findIndex((g) => g.id === id);
    if (index < 0) throw notFound('Jogo');
    const current = data.games[index];
    const failures = [];
    let shots = (current.screenshots || []).filter((s) => !remove.includes(s));
    for (const item of add) {
      if (shots.length >= MAX_SCREENSHOTS) {
        failures.push(`${item.name}: cada jogo pode ter no máximo ${MAX_SCREENSHOTS} imagens na galeria.`);
        continue;
      }
      try {
        shots = [...shots, files.add(SCREENSHOT_PREFIX, current.id, item.data)];
      } catch (err) {
        failures.push(`${item.name}: ${err.message}`);
      }
    }
    const updated = { ...current, screenshots: shots, updatedAt: new Date().toISOString() };
    data.games[index] = updated;
    remove.forEach((rel) => files.dropIfUnused(rel));
    return { game: updated, failures };
  });
}

export function createWish(body = {}) {
  const fields = buildWishFields(body);
  return commitChange(`adiciona ${fields.name} à lista`, (data, files) => {
    const id = uniqueId(data);
    const cover = body.coverImage ? files.add(COVER_PREFIX, id, body.coverImage) : '';
    const now = new Date().toISOString();
    const created = { id, ...fields, cover, createdAt: now, updatedAt: now };
    data.wishlist.push(created);
    return created;
  });
}

export function updateWish(id, body = {}) {
  const fields = buildWishFields(body);
  return commitChange(`edita ${fields.name} na lista`, (data, files) => {
    const index = data.wishlist.findIndex((w) => w.id === id);
    if (index < 0) throw notFound('Item da lista de desejos');
    const current = data.wishlist[index];
    let cover = current.cover || '';
    if (body.coverImage) cover = files.add(COVER_PREFIX, current.id, body.coverImage);
    else if (body.removeCover === true) cover = '';
    const updated = { ...current, ...fields, cover, updatedAt: new Date().toISOString() };
    data.wishlist[index] = updated;
    if (cover !== current.cover) files.dropIfUnused(current.cover);
    return updated;
  });
}

export function deleteWish(id) {
  return commitChange('remove um jogo da lista', (data, files) => {
    const item = data.wishlist.find((w) => w.id === id);
    if (!item) throw notFound('Item da lista de desejos');
    data.wishlist = data.wishlist.filter((w) => w.id !== id);
    files.dropIfUnused(item.cover);
    return null;
  });
}
