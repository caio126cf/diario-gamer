/*
 * Acesso aos dados. Três caminhos, com a mesma interface (`api`, `loadData`):
 *
 * - Servidor Node (npm start): lê e grava pela API em /api. Quem é o dono
 *   (entrou com a senha, ou está no próprio computador sem senha configurada)
 *   fica no modo 'local' e pode gravar; o resto fica em 'readonly'.
 * - GitHub Pages: o dono cola uma chave de acesso do GitHub e o navegador
 *   grava direto no repositório (js/github.js); visitantes só leem.
 * - Outro host estático: lê data/jogos.json e só mostra.
 */

import * as github from './github.js';

let modePromise = null;

/** Versão da API que este front-end espera (ver API_VERSION em server.js). */
export const EXPECTED_API_VERSION = 5;
let serverInfo = null;

/** Dados de /api/status (null no modo leitura). */
export function getServerInfo() {
  return serverInfo;
}

/** Modo GitHub: no GitHub Pages, ou quando há um repositório salvo e não há servidor. */
async function detectGithub() {
  const target = github.githubTarget();
  if (!target) return 'readonly';
  const session = await github.resume();
  serverInfo = {
    mode: session ? 'local' : 'public',
    writable: Boolean(session),
    authEnabled: true,
    backend: 'github',
    repo: `${target.owner}/${target.repo}`,
    apiVersion: EXPECTED_API_VERSION,
  };
  return session ? 'local' : 'readonly';
}

/** Resolve para 'local' (dono, pode editar) ou 'readonly' (visitante). */
export function detectMode() {
  if (!modePromise) {
    if (window.location.protocol === 'file:') modePromise = Promise.resolve('readonly');
    // No GitHub Pages não existe /api: nem tenta (evita um 404 no console).
    else if (github.isGithubPages()) modePromise = detectGithub();
    else {
      modePromise = fetch('api/status', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
        .then((info) => {
          if (info && typeof info === 'object' && 'mode' in info) {
            serverInfo = info;
            return info.writable ? 'local' : 'readonly';
          }
          return detectGithub();
        });
    }
  }
  return modePromise;
}

/** Modo GitHub com o dono conectado? */
export function isGithubOwner() {
  return Boolean(serverInfo && serverInfo.backend === 'github' && serverInfo.writable);
}

/** Endereço de exibição de uma imagem (no modo GitHub do dono, direto do repositório). */
export function mediaUrl(rel) {
  return isGithubOwner() ? github.mediaUrl(rel) : rel;
}

/** Registros antigos tinham `completed` (true/false) em vez de `status`. */
function migrateGame(game) {
  const out = { ...game };
  if (!out.status && typeof out.completed === 'boolean') out.status = out.completed ? 'completed' : 'not_completed';
  delete out.completed;
  if (!Array.isArray(out.screenshots)) out.screenshots = [];
  if (!Array.isArray(out.genres)) out.genres = [];
  return out;
}

function normalize(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  return {
    games: Array.isArray(data.games) ? data.games.map(migrateGame) : [],
    wishlist: Array.isArray(data.wishlist) ? data.wishlist : [],
    updatedAt: data.updatedAt || null,
  };
}

export async function loadData() {
  const mode = await detectMode();
  if (isGithubOwner()) return { mode, ...normalize(await github.readData()) };
  const url = serverInfo && serverInfo.backend !== 'github' ? 'api/data' : 'data/jogos.json';
  let res;
  try {
    res = await fetch(url, { cache: 'no-store' });
  } catch {
    throw new Error(window.location.protocol === 'file:'
      ? 'Abra o site pelo servidor local (npm start → http://localhost:3000), e não pelo arquivo direto.'
      : 'Não foi possível carregar os dados.');
  }
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    throw new Error('O arquivo de dados não é um JSON válido.');
  }
  if (!res.ok) throw new Error((payload && payload.error) || `Erro ${res.status} ao carregar os dados.`);
  return { mode, ...normalize(payload) };
}

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Ele está rodando (npm start)?');
  }
  if (res.status === 204) return null;
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    /* resposta sem corpo JSON */
  }
  if (!res.ok) {
    const error = new Error((payload && payload.error) || `Erro ${res.status}.`);
    error.status = res.status;
    throw error;
  }
  return payload;
}

/** Galeria pelo servidor: uma requisição por imagem. */
async function serverSaveGallery(id, { remove = [], add = [] }, progress = () => {}) {
  const enc = encodeURIComponent(id);
  let game = null;
  const failures = [];
  for (const rel of remove) {
    try {
      game = await request('DELETE', `api/games/${enc}/screenshots/${encodeURIComponent(rel.split('/').pop())}`);
    } catch (err) {
      if (err.status !== 404) failures.push(err.message);
    }
  }
  for (let i = 0; i < add.length; i += 1) {
    progress(`Enviando imagens ${i + 1}/${add.length}…`);
    try {
      game = await request('POST', `api/games/${enc}/screenshots`, { image: add[i].data });
    } catch (err) {
      failures.push(`${add[i].name}: ${err.message}`);
    }
  }
  if (!game) game = (await loadData()).games.find((g) => g.id === id);
  return { game, failures };
}

const useGithub = () => serverInfo && serverInfo.backend === 'github';

export const api = {
  createGame: (game) => (useGithub() ? github.createGame(game) : request('POST', 'api/games', game)),
  updateGame: (id, game) => (useGithub() ? github.updateGame(id, game) : request('PUT', `api/games/${encodeURIComponent(id)}`, game)),
  deleteGame: (id) => (useGithub() ? github.deleteGame(id) : request('DELETE', `api/games/${encodeURIComponent(id)}`)),
  createWish: (item) => (useGithub() ? github.createWish(item) : request('POST', 'api/wishlist', item)),
  updateWish: (id, item) => (useGithub() ? github.updateWish(id, item) : request('PUT', `api/wishlist/${encodeURIComponent(id)}`, item)),
  deleteWish: (id) => (useGithub() ? github.deleteWish(id) : request('DELETE', `api/wishlist/${encodeURIComponent(id)}`)),
  /** Remove e adiciona imagens da galeria; devolve { game, failures }. */
  saveGallery: (id, changes, progress) => (useGithub() ? github.saveGallery(id, changes) : serverSaveGallery(id, changes, progress)),
  restoreBackup: (backup) => request('POST', 'api/backup/restore', backup),
  /** Entrar como dono: senha (servidor) ou chave + repositório (GitHub). */
  login: (password, repo) => {
    if (!useGithub()) return request('POST', 'api/login', { password });
    const [owner, name] = String(repo || '').trim().replace(/^https?:\/\/github\.com\//, '').split('/');
    return github.connect(password, owner, name);
  },
  logout: () => (useGithub() ? Promise.resolve(github.disconnect()) : request('POST', 'api/logout')),
  backupUrl: 'api/backup',
};
