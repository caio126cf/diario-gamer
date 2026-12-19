'use strict';

/**
 * Diário Gamer — servidor do site.
 *
 * Serve as páginas e expõe uma API em /api que grava em data/jogos.json e
 * em assets/covers/ (ou em DATA_DIR, quando hospedado).
 *
 * Quem pode editar:
 *  - com senha do dono configurada (OWNER_PASSWORD_HASH, ver `npm run senha`):
 *    só quem entrar com a senha; qualquer outra pessoa vê o site completo, sem editar;
 *  - sem senha: só o próprio computador (servidor em 127.0.0.1, acesso por localhost).
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const express = require('express');

const { SCHEMA_VERSION, MIN_YEAR, MAX_SCREENSHOTS } = require('./js/regras.js');

const fsp = fs.promises;
const ROOT = __dirname;

// Sobe quando a API muda; o site compara e pede para reiniciar o servidor se estiver velho.
const API_VERSION = 5;
const BACKUP_FORMAT = 'players-journal-backup';
const BACKUP_FORMAT_VERSION = 2;
const SUPPORTED_BACKUP_VERSIONS = [1, 2];
const COVER_PREFIX = 'assets/covers/';
const SCREENSHOT_PREFIX = 'assets/screenshots/';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const AUTO_BACKUPS_TO_KEEP = 5;
const ID_PATTERN = /^[a-z0-9]{6,32}$/;
const COVER_NAME_PATTERN = /^[A-Za-z0-9_-]+\.(jpg|png|webp)$/;

const DEFAULT_PATHS = {
  dataFile: path.join(ROOT, 'data', 'jogos.json'),
  coversDir: path.join(ROOT, 'assets', 'covers'),
  screenshotsDir: path.join(ROOT, 'assets', 'screenshots'),
  backupsDir: path.join(ROOT, 'data', 'backups'),
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const badRequest = (message) => new HttpError(400, message);

/* ------------------------------------------------------------------ */
/* Configuração por variáveis de ambiente                              */
/* ------------------------------------------------------------------ */

/** Lê um arquivo .env simples (CHAVE=valor) sem sobrescrever o que já está no ambiente. */
function loadEnvFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

/** Pastas de dados. Com DATA_DIR (disco persistente da hospedagem), tudo fica nela. */
function dataPaths(dataDir) {
  if (!dataDir) return DEFAULT_PATHS;
  return {
    dataFile: path.join(dataDir, 'jogos.json'),
    coversDir: path.join(dataDir, 'covers'),
    screenshotsDir: path.join(dataDir, 'screenshots'),
    backupsDir: path.join(dataDir, 'backups'),
  };
}

/* ------------------------------------------------------------------ */
/* Senha do dono e sessão                                              */
/* ------------------------------------------------------------------ */

const SESSION_COOKIE = 'dg_session';
const SESSION_DAYS = 7;
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;

/** Hash da senha (scrypt com sal aleatório). Só o hash fica guardado, nunca a senha. */
function hashPassword(password, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (!salt.length || expected.length !== 64) return false;
  const actual = crypto.scryptSync(String(password), salt, 64);
  return crypto.timingSafeEqual(actual, expected);
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function createAuth({ passwordHash = '', sessionSecret = '' } = {}) {
  const enabled = Boolean(passwordHash);
  // Sem SESSION_SECRET, cada reinício do servidor encerra as sessões abertas.
  const secret = sessionSecret || crypto.randomBytes(32).toString('hex');
  const sign = (value) => crypto.createHmac('sha256', secret).update(value).digest('hex');
  const failures = new Map(); // ip -> { count, until }

  return {
    enabled,
    issue() {
      const exp = String(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
      return `${exp}.${sign(exp)}`;
    },
    valid(token) {
      const [exp, sig] = String(token || '').split('.');
      if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
      const a = Buffer.from(sig, 'hex');
      const b = Buffer.from(sign(exp), 'hex');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
    locked(ip) {
      const f = failures.get(ip);
      if (f && f.until && f.until > Date.now()) return true;
      if (f && f.until && f.until <= Date.now()) failures.delete(ip);
      return false;
    },
    check(ip, password) {
      const ok = enabled && verifyPassword(password, passwordHash);
      if (ok) {
        failures.delete(ip);
        return true;
      }
      const f = failures.get(ip) || { count: 0, until: 0 };
      f.count += 1;
      if (f.count >= LOGIN_MAX_FAILS) f.until = Date.now() + LOGIN_LOCK_MS;
      failures.set(ip, f);
      return false;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Validação: regras compartilhadas com o navegador (js/regras.js)     */
/* ------------------------------------------------------------------ */

const {
  maxYear, parseTimestamp, migrateGame, buildGameFields, buildWishFields,
} = require('./js/regras.js');

function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Converte um data URL em { buf, ext }, conferindo tipo e conteúdo. */
function decodeImage(dataUrl) {
  if (typeof dataUrl !== 'string') throw badRequest('Imagem inválida.');
  const comma = dataUrl.indexOf(',');
  const header = comma > 0 ? dataUrl.slice(0, comma) : '';
  if (!/^data:image\/(jpeg|jpg|png|webp);base64$/i.test(header)) {
    throw badRequest('Formato de imagem não aceito. Use JPG, JPEG, PNG ou WEBP.');
  }
  const buf = Buffer.from(dataUrl.slice(comma + 1), 'base64');
  if (!buf.length) throw badRequest('A imagem está vazia.');
  if (buf.length > MAX_IMAGE_BYTES) throw badRequest('A imagem deve ter no máximo 10 MB.');
  const ext = sniffImage(buf);
  if (!ext) throw badRequest('O arquivo não é uma imagem JPG, PNG ou WEBP válida.');
  return { buf, ext };
}

const MIME_BY_EXT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/* ------------------------------------------------------------------ */
/* Armazenamento                                                       */
/* ------------------------------------------------------------------ */

function emptyData() {
  return { version: SCHEMA_VERSION, updatedAt: null, games: [], wishlist: [] };
}

function normalizeData(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new HttpError(500, 'data/jogos.json não contém um objeto válido.');
  }
  return {
    version: SCHEMA_VERSION,
    updatedAt: raw.updatedAt || null,
    games: Array.isArray(raw.games) ? raw.games.map(migrateGame) : [],
    wishlist: Array.isArray(raw.wishlist) ? raw.wishlist : [],
  };
}

async function retry(fn, attempts = 5) {
  for (let i = 1; ; i += 1) {
    try {
      return await fn();
    } catch (err) {
      // OneDrive/antivírus podem travar o arquivo por um instante no Windows.
      if (i >= attempts || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 80 * i));
    }
  }
}

function createStore({ dataFile, coversDir, screenshotsDir, backupsDir }) {
  let queue = Promise.resolve();

  /** Executa operações de escrita uma de cada vez. */
  function serialize(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  }

  async function ensure() {
    await fsp.mkdir(path.dirname(dataFile), { recursive: true });
    await fsp.mkdir(coversDir, { recursive: true });
    await fsp.mkdir(screenshotsDir, { recursive: true });
    try {
      await fsp.access(dataFile);
    } catch {
      await write(emptyData(), { keepUpdatedAt: true });
    }
  }

  async function read() {
    let raw;
    try {
      raw = await fsp.readFile(dataFile, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return emptyData();
      throw new HttpError(500, `Não foi possível ler data/jogos.json: ${err.message}`);
    }
    try {
      return normalizeData(JSON.parse(raw));
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(500, 'data/jogos.json está corrompido. Nada foi alterado; restaure data/jogos.json.bak ou um backup.');
    }
  }

  async function write(data, { keepUpdatedAt = false } = {}) {
    const out = {
      version: SCHEMA_VERSION,
      updatedAt: keepUpdatedAt ? data.updatedAt : new Date().toISOString(),
      games: data.games,
      wishlist: data.wishlist,
    };
    const json = `${JSON.stringify(out, null, 2)}\n`;
    const tmp = `${dataFile}.tmp`;
    await fsp.writeFile(tmp, json, 'utf8');
    try {
      await retry(() => fsp.copyFile(dataFile, `${dataFile}.bak`));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    await retry(() => fsp.rename(tmp, dataFile));
    return out;
  }

  const MEDIA_DIRS = [[COVER_PREFIX, coversDir], [SCREENSHOT_PREFIX, screenshotsDir]];

  /** Caminho em disco de uma capa ou print; null se o caminho for inválido. */
  function mediaPath(rel) {
    if (typeof rel !== 'string') return null;
    for (const [prefix, dir] of MEDIA_DIRS) {
      if (!rel.startsWith(prefix)) continue;
      const name = rel.slice(prefix.length);
      return COVER_NAME_PATTERN.test(name) ? path.join(dir, name) : null;
    }
    return null;
  }

  function newName(ownerId, ext) {
    return `${ownerId}-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}.${ext}`;
  }

  async function saveMedia(prefix, ownerId, img) {
    const dir = prefix === SCREENSHOT_PREFIX ? screenshotsDir : coversDir;
    const name = newName(ownerId, img.ext);
    await fsp.writeFile(path.join(dir, name), img.buf);
    return prefix + name;
  }

  const saveCover = (ownerId, img) => saveMedia(COVER_PREFIX, ownerId, img);
  const saveScreenshot = (ownerId, img) => saveMedia(SCREENSHOT_PREFIX, ownerId, img);

  async function copyCover(rel, ownerId) {
    const src = mediaPath(rel);
    if (!src) throw badRequest('Capa de origem inválida.');
    const name = newName(ownerId, path.extname(src).slice(1));
    try {
      await fsp.copyFile(src, path.join(coversDir, name));
    } catch (err) {
      if (err.code === 'ENOENT') throw badRequest('A capa salva na lista de desejos não foi encontrada. Envie uma nova capa.');
      throw err;
    }
    return COVER_PREFIX + name;
  }

  function isReferenced(data, rel) {
    return data.games.some((g) => g.cover === rel || (g.screenshots || []).includes(rel))
      || data.wishlist.some((w) => w.cover === rel);
  }

  /** Só apaga a imagem se nenhum registro ainda apontar para ela. */
  async function removeCoverIfUnused(data, rel) {
    if (!rel || isReferenced(data, rel)) return;
    const file = mediaPath(rel);
    if (!file) return;
    try {
      await retry(() => fsp.unlink(file));
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`Aviso: não foi possível remover ${rel}: ${err.message}`);
    }
  }

  async function discardFiles(rels) {
    for (const rel of rels) {
      const file = mediaPath(rel);
      if (file) await fsp.unlink(file).catch(() => {});
    }
  }

  /** Remove capas e prints que nenhum registro usa (após restauração). */
  async function pruneCovers(data) {
    for (const [prefix, dir] of MEDIA_DIRS) {
      const files = await fsp.readdir(dir).catch(() => []);
      for (const name of files) {
        if (!COVER_NAME_PATTERN.test(name)) continue;
        if (!isReferenced(data, prefix + name)) await fsp.unlink(path.join(dir, name)).catch(() => {});
      }
    }
  }

  return {
    dataFile, coversDir, screenshotsDir, backupsDir,
    serialize, ensure, read, write, mediaPath, coverPath: mediaPath, saveCover, saveScreenshot, copyCover,
    removeCoverIfUnused, discardFiles, pruneCovers,
  };
}

function uniqueId(data) {
  for (;;) {
    const id = crypto.randomBytes(6).toString('hex');
    if (!data.games.some((g) => g.id === id) && !data.wishlist.some((w) => w.id === id)) return id;
  }
}

/* ------------------------------------------------------------------ */
/* Backup                                                              */
/* ------------------------------------------------------------------ */

async function buildBackup(store) {
  const data = await store.read();
  const files = {};
  const missingFiles = [];
  const refs = [
    ...data.games.flatMap((g) => [g.cover, ...(g.screenshots || [])]),
    ...data.wishlist.map((w) => w.cover),
  ];
  for (const rel of refs) {
    if (!rel || files[rel]) continue;
    const file = store.mediaPath(rel);
    try {
      if (!file) throw new Error('caminho inválido');
      const buf = await fsp.readFile(file);
      const ext = path.extname(file).slice(1);
      files[rel] = `data:${MIME_BY_EXT[ext]};base64,${buf.toString('base64')}`;
    } catch {
      missingFiles.push(rel);
    }
  }
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    data,
    files,
    missingFiles,
  };
}

/**
 * Valida um backup inteiro (inclusive as imagens) sem tocar no disco.
 * Retorna os registros prontos para gravação e as imagens decodificadas.
 */
function validateBackup(backup) {
  if (!backup || typeof backup !== 'object' || backup.format !== BACKUP_FORMAT) {
    throw badRequest('Este arquivo não é um backup do Diário Gamer.');
  }
  if (!SUPPORTED_BACKUP_VERSIONS.includes(backup.formatVersion)) {
    throw badRequest(`Versão de backup não suportada (${backup.formatVersion}).`);
  }
  const data = backup.data;
  if (!data || !Array.isArray(data.games) || !Array.isArray(data.wishlist)) {
    throw badRequest('Backup sem as listas "games" e "wishlist".');
  }
  // v1 guardava só capas em "covers"; v2 guarda capas e prints em "files".
  const rawFiles = backup.formatVersion === 1 ? backup.covers : backup.files;
  const covers = rawFiles && typeof rawFiles === 'object' ? rawFiles : {};
  const images = new Map();
  const warnings = [];
  const ids = new Set();
  const now = new Date().toISOString();

  function takeCover(rel, label, prefix = COVER_PREFIX, kind = 'capa') {
    if (!rel) return '';
    const name = typeof rel === 'string' && rel.startsWith(prefix) ? rel.slice(prefix.length) : '';
    if (!COVER_NAME_PATTERN.test(name)) throw badRequest(`${label}: caminho de ${kind} inválido.`);
    if (images.has(rel)) return rel;
    if (!covers[rel]) {
      warnings.push(`${label}: a imagem (${kind}) não está no backup e foi deixada de fora.`);
      return '';
    }
    let img;
    try {
      img = decodeImage(covers[rel]);
    } catch (err) {
      throw badRequest(`${label}: ${kind} inválida (${err.message})`);
    }
    if (path.extname(name).slice(1) !== img.ext) throw badRequest(`${label}: a extensão da ${kind} não corresponde ao conteúdo.`);
    images.set(rel, img.buf);
    return rel;
  }

  function takeId(id, label) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw badRequest(`${label}: id inválido.`);
    if (ids.has(id)) throw badRequest(`${label}: id duplicado (${id}).`);
    ids.add(id);
    return id;
  }

  const games = data.games.map((g, i) => {
    const label = `Jogo ${i + 1}${g && g.name ? ` (${g.name})` : ''}`;
    let fields;
    try {
      fields = buildGameFields(g);
    } catch (err) {
      throw badRequest(`${label}: ${err.message}`);
    }
    return {
      id: takeId(g.id, label),
      ...fields,
      cover: takeCover(g.cover, label),
      screenshots: (Array.isArray(g.screenshots) ? g.screenshots : [])
        .map((rel) => takeCover(rel, label, SCREENSHOT_PREFIX, 'imagem da galeria'))
        .filter(Boolean)
        .slice(0, MAX_SCREENSHOTS),
      createdAt: parseTimestamp(g.createdAt, now),
      updatedAt: parseTimestamp(g.updatedAt, now),
    };
  });

  const wishlist = data.wishlist.map((w, i) => {
    const label = `Lista de desejos ${i + 1}${w && w.name ? ` (${w.name})` : ''}`;
    let fields;
    try {
      fields = buildWishFields(w);
    } catch (err) {
      throw badRequest(`${label}: ${err.message}`);
    }
    return {
      id: takeId(w.id, label),
      ...fields,
      cover: takeCover(w.cover, label),
      createdAt: parseTimestamp(w.createdAt, now),
      updatedAt: parseTimestamp(w.updatedAt, now),
    };
  });

  return { data: { games, wishlist }, images, warnings };
}

async function saveAutoBackup(store) {
  const backup = await buildBackup(store);
  if (!backup.data.games.length && !backup.data.wishlist.length) return null;
  await fsp.mkdir(store.backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `auto-antes-da-restauracao-${stamp}.json`;
  await fsp.writeFile(path.join(store.backupsDir, name), JSON.stringify(backup), 'utf8');
  const autos = (await fsp.readdir(store.backupsDir)).filter((f) => f.startsWith('auto-')).sort();
  for (const old of autos.slice(0, -AUTO_BACKUPS_TO_KEEP)) {
    await fsp.unlink(path.join(store.backupsDir, old)).catch(() => {});
  }
  return `data/backups/${name}`;
}

/* ------------------------------------------------------------------ */
/* Aplicação                                                           */
/* ------------------------------------------------------------------ */

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

/**
 * options: caminhos dos dados (dataFile, coversDir, ...), mais
 *  - auth: { passwordHash, sessionSecret } — senha do dono;
 *  - localOnly: true quando o servidor escuta só em 127.0.0.1 (padrão);
 *  - trustProxy: true atrás do proxy HTTPS da hospedagem.
 */
function createApp(options = {}) {
  const { auth: authOptions, localOnly = true, trustProxy = false, ...paths } = options;
  const store = createStore({ ...DEFAULT_PATHS, ...paths });
  const auth = createAuth(authOptions);
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1);
  app.locals.store = store;

  // Cabeçalhos de segurança em todas as respostas.
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
        + "script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    });
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
  /** É o dono? Com senha: sessão válida. Sem senha: só no próprio computador. */
  const isOwner = (req) => {
    if (auth.enabled) return auth.valid(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    return localOnly && LOCAL_HOSTS.includes(host);
  };

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    // Gravações só a partir do próprio site (bloqueia formulários de outros sites).
    const origin = req.headers.origin;
    if (origin) {
      let originHost = '';
      try { originHost = new URL(origin).host; } catch { /* inválido */ }
      if (originHost !== req.headers.host) return res.status(403).json({ error: 'Origem não permitida.' });
    }
    if (req.path === '/login' || req.path === '/logout') return next();
    if (!isOwner(req)) {
      return res.status(401).json({ error: auth.enabled
        ? 'Sua sessão de dono expirou ou você não entrou. Clique em "Entrar" e digite a senha.'
        : 'Este site está no modo leitura.' });
    }
    return next();
  });
  app.use('/api', express.json({ limit: '120mb' }));

  /* ---- dono: entrar e sair ---- */

  const cookieAttrs = (req, maxAge) => [
    'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`, ...(req.secure ? ['Secure'] : []),
  ].join('; ');

  app.post('/api/login', (req, res) => {
    if (!auth.enabled) return res.status(400).json({ error: 'Nenhuma senha de dono configurada neste servidor (rode "npm run senha").' });
    if (auth.locked(req.ip)) return res.status(429).json({ error: 'Muitas tentativas erradas. Tente de novo em 15 minutos.' });
    const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
    if (!password || !auth.check(req.ip, password)) {
      return res.status(auth.locked(req.ip) ? 429 : 401).json({ error: auth.locked(req.ip)
        ? 'Muitas tentativas erradas. Tente de novo em 15 minutos.'
        : 'Senha incorreta.' });
    }
    res.set('Set-Cookie', `${SESSION_COOKIE}=${auth.issue()}; ${cookieAttrs(req, SESSION_DAYS * 24 * 60 * 60)}`);
    return res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => {
    res.set('Set-Cookie', `${SESSION_COOKIE}=; ${cookieAttrs(req, 0)}`);
    res.json({ ok: true });
  });

  /* ---- leitura ---- */

  app.get('/api/status', (req, res) => {
    const owner = isOwner(req);
    res.json({
      mode: owner ? 'local' : 'public',
      writable: owner,
      authEnabled: auth.enabled,
      schemaVersion: SCHEMA_VERSION,
      apiVersion: API_VERSION,
    });
  });

  app.get('/api/data', asyncRoute(async (req, res) => {
    res.json(await store.read());
  }));

  /* ---- diário ---- */

  app.post('/api/games', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const fields = buildGameFields(body);
    const img = body.coverImage ? decodeImage(body.coverImage) : null;

    const game = await store.serialize(async () => {
      const data = await store.read();
      let wish = null;
      if (body.fromWishlistId) {
        wish = data.wishlist.find((w) => w.id === body.fromWishlistId);
        if (!wish) throw new HttpError(409, 'Este jogo já foi transferido ou removido da lista de desejos.');
      }
      const id = uniqueId(data);
      let cover;
      if (img) cover = await store.saveCover(id, img);
      else if (wish && wish.cover) cover = await store.copyCover(wish.cover, id);
      else throw badRequest('A capa é obrigatória.');

      const now = new Date().toISOString();
      const created = { id, ...fields, cover, screenshots: [], createdAt: now, updatedAt: now };
      data.games.push(created);
      if (wish) data.wishlist = data.wishlist.filter((w) => w.id !== wish.id);
      try {
        await store.write(data);
      } catch (err) {
        await store.discardFiles([cover]);
        throw err;
      }
      if (wish) await store.removeCoverIfUnused(data, wish.cover);
      return created;
    });
    res.status(201).json(game);
  }));

  app.put('/api/games/:id', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const fields = buildGameFields(body);
    const img = body.coverImage ? decodeImage(body.coverImage) : null;

    const game = await store.serialize(async () => {
      const data = await store.read();
      const index = data.games.findIndex((g) => g.id === req.params.id);
      if (index < 0) throw new HttpError(404, 'Jogo não encontrado.');
      const current = data.games[index];
      const newCover = img ? await store.saveCover(current.id, img) : null;
      if (!newCover && !current.cover) {
        throw badRequest('A capa é obrigatória.');
      }
      const updated = {
        ...current,
        ...fields,
        cover: newCover || current.cover,
        updatedAt: new Date().toISOString(),
      };
      data.games[index] = updated;
      try {
        await store.write(data);
      } catch (err) {
        if (newCover) await store.discardFiles([newCover]);
        throw err;
      }
      if (newCover) await store.removeCoverIfUnused(data, current.cover);
      return updated;
    });
    res.json(game);
  }));

  app.delete('/api/games/:id', asyncRoute(async (req, res) => {
    await store.serialize(async () => {
      const data = await store.read();
      const game = data.games.find((g) => g.id === req.params.id);
      if (!game) throw new HttpError(404, 'Jogo não encontrado.');
      data.games = data.games.filter((g) => g.id !== game.id);
      await store.write(data);
      for (const rel of [game.cover, ...(game.screenshots || [])]) await store.removeCoverIfUnused(data, rel);
    });
    res.status(204).end();
  }));

  /* ---- galeria de prints do jogo ---- */

  app.post('/api/games/:id/screenshots', asyncRoute(async (req, res) => {
    const img = decodeImage((req.body || {}).image);
    const game = await store.serialize(async () => {
      const data = await store.read();
      const index = data.games.findIndex((g) => g.id === req.params.id);
      if (index < 0) throw new HttpError(404, 'Jogo não encontrado.');
      const current = data.games[index];
      if (current.screenshots.length >= MAX_SCREENSHOTS) {
        throw badRequest(`Cada jogo pode ter no máximo ${MAX_SCREENSHOTS} imagens na galeria.`);
      }
      const rel = await store.saveScreenshot(current.id, img);
      const updated = { ...current, screenshots: [...current.screenshots, rel], updatedAt: new Date().toISOString() };
      data.games[index] = updated;
      try {
        await store.write(data);
      } catch (err) {
        await store.discardFiles([rel]);
        throw err;
      }
      return updated;
    });
    res.status(201).json(game);
  }));

  app.delete('/api/games/:id/screenshots/:name', asyncRoute(async (req, res) => {
    const rel = SCREENSHOT_PREFIX + req.params.name;
    const game = await store.serialize(async () => {
      const data = await store.read();
      const index = data.games.findIndex((g) => g.id === req.params.id);
      if (index < 0) throw new HttpError(404, 'Jogo não encontrado.');
      const current = data.games[index];
      if (!current.screenshots.includes(rel)) throw new HttpError(404, 'Imagem não encontrada na galeria.');
      const updated = { ...current, screenshots: current.screenshots.filter((s) => s !== rel), updatedAt: new Date().toISOString() };
      data.games[index] = updated;
      await store.write(data);
      await store.removeCoverIfUnused(data, rel);
      return updated;
    });
    res.json(game);
  }));

  /* ---- lista de desejos ---- */

  app.post('/api/wishlist', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const fields = buildWishFields(body);
    const img = body.coverImage ? decodeImage(body.coverImage) : null;

    const item = await store.serialize(async () => {
      const data = await store.read();
      const id = uniqueId(data);
      const cover = img ? await store.saveCover(id, img) : '';
      const now = new Date().toISOString();
      const created = { id, ...fields, cover, createdAt: now, updatedAt: now };
      data.wishlist.push(created);
      try {
        await store.write(data);
      } catch (err) {
        if (cover) await store.discardFiles([cover]);
        throw err;
      }
      return created;
    });
    res.status(201).json(item);
  }));

  app.put('/api/wishlist/:id', asyncRoute(async (req, res) => {
    const body = req.body || {};
    const fields = buildWishFields(body);
    const img = body.coverImage ? decodeImage(body.coverImage) : null;

    const item = await store.serialize(async () => {
      const data = await store.read();
      const index = data.wishlist.findIndex((w) => w.id === req.params.id);
      if (index < 0) throw new HttpError(404, 'Item da lista de desejos não encontrado.');
      const current = data.wishlist[index];
      const newCover = img ? await store.saveCover(current.id, img) : null;
      let cover = current.cover || '';
      if (newCover) cover = newCover;
      else if (body.removeCover === true) cover = '';
      const updated = { ...current, ...fields, cover, updatedAt: new Date().toISOString() };
      data.wishlist[index] = updated;
      try {
        await store.write(data);
      } catch (err) {
        if (newCover) await store.discardFiles([newCover]);
        throw err;
      }
      if (cover !== current.cover) await store.removeCoverIfUnused(data, current.cover);
      return updated;
    });
    res.json(item);
  }));

  app.delete('/api/wishlist/:id', asyncRoute(async (req, res) => {
    await store.serialize(async () => {
      const data = await store.read();
      const item = data.wishlist.find((w) => w.id === req.params.id);
      if (!item) throw new HttpError(404, 'Item da lista de desejos não encontrado.');
      data.wishlist = data.wishlist.filter((w) => w.id !== item.id);
      await store.write(data);
      await store.removeCoverIfUnused(data, item.cover);
    });
    res.status(204).end();
  }));

  /* ---- backup ---- */

  app.get('/api/backup', asyncRoute(async (req, res) => {
    if (!isOwner(req)) return res.status(401).json({ error: 'Só o dono pode baixar o backup.' });
    const backup = await store.serialize(() => buildBackup(store));
    const day = new Date().toISOString().slice(0, 10);
    res.set('Content-Disposition', `attachment; filename="players-journal-backup-${day}.json"`);
    res.type('application/json').send(JSON.stringify(backup));
  }));

  app.post('/api/backup/restore', asyncRoute(async (req, res) => {
    // Valida tudo antes de mexer em qualquer arquivo.
    const { data, images, warnings } = validateBackup(req.body);

    const result = await store.serialize(async () => {
      await store.read(); // falha cedo se o arquivo atual estiver ilegível
      const safetyCopy = await saveAutoBackup(store);
      const written = [];
      try {
        for (const [rel, buf] of images) {
          await retry(() => fsp.writeFile(store.coverPath(rel), buf));
          written.push(rel);
        }
        await store.write(data);
      } catch (err) {
        throw new HttpError(500, `Falha ao restaurar: ${err.message}. Uma cópia dos dados anteriores está em ${safetyCopy || 'data/jogos.json.bak'}.`);
      }
      await store.pruneCovers(data);
      return { games: data.games.length, wishlist: data.wishlist.length, covers: written.length, warnings, safetyCopy };
    });
    res.json(result);
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

  /* ---- arquivos estáticos (somente o que o site precisa) ---- */

  // Páginas, CSS e JS nunca ficam em cache: depois de atualizar o projeto,
  // o navegador sempre usa a versão nova (evita formulário velho com API nova).
  const noCache = { setHeaders: (res) => res.set('Cache-Control', 'no-cache, no-store, must-revalidate') };
  const sendPage = (file) => (req, res) => {
    res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(ROOT, file));
  };
  app.get('/', sendPage('index.html'));
  for (const page of ['index.html', 'jogo.html', 'estatisticas.html', 'configuracoes.html']) app.get(`/${page}`, sendPage(page));
  app.use('/css', express.static(path.join(ROOT, 'css'), noCache));
  app.use('/js', express.static(path.join(ROOT, 'js'), noCache));
  app.use('/assets/icons', express.static(path.join(ROOT, 'assets', 'icons')));
  app.use('/assets/covers', express.static(store.coversDir));
  app.use('/assets/screenshots', express.static(store.screenshotsDir));
  app.get('/data/jogos.json', asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await store.read());
  }));

  /* ---- erros ---- */

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo grande demais para envio.' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido.' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    return res.status(status).json({ error: err.message || 'Erro interno.' });
  });

  return app;
}

async function start() {
  loadEnvFile(path.join(ROOT, '.env'));
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const localOnly = ['127.0.0.1', 'localhost', '::1'].includes(host);
  const passwordHash = process.env.OWNER_PASSWORD_HASH || '';
  const app = createApp({
    ...dataPaths(process.env.DATA_DIR),
    auth: { passwordHash, sessionSecret: process.env.SESSION_SECRET || '' },
    localOnly,
    trustProxy: process.env.TRUST_PROXY === '1',
  });
  await app.locals.store.ensure();
  const server = app.listen(port, host, () => {
    console.log('');
    console.log('  DIÁRIO GAMER');
    console.log(`  Neste computador: http://localhost:${port}`);
    if (!localOnly) {
      // Endereços da rede (Wi-Fi/cabo e Tailscale) para abrir no celular.
      const addrs = Object.values(os.networkInterfaces()).flat()
        .filter((a) => a && a.family === 'IPv4' && !a.internal)
        .map((a) => `http://${a.address}:${port}`);
      if (addrs.length) console.log(`  No celular (mesma rede): ${addrs.join('  ou  ')}`);
    }
    console.log(passwordHash
      ? '  Edição protegida por senha: use o botão "Entrar" no site.'
      : (localOnly ? '  Sem senha de dono: só este computador edita (configure com "npm run senha").'
        : '  ATENÇÃO: sem senha de dono (OWNER_PASSWORD_HASH), o site fica só leitura para todos.'));
    console.log('  Para encerrar, pressione Ctrl+C.');
    console.log('');
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`A porta ${port} já está em uso. Feche o outro processo ou rode com outra porta (ex.: PORT=3001 npm start).`);
    } else {
      console.error(err);
    }
    process.exit(1);
  });
}

if (require.main === module) start();

module.exports = { createApp, validateBackup, buildGameFields, buildWishFields, hashPassword, verifyPassword };
