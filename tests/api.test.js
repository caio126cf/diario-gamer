'use strict';

/*
 * Testes da API local. Usam pastas temporárias: não tocam em
 * data/jogos.json nem em assets/covers/ do projeto.
 * Rodar com: npm test
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createApp, hashPassword, verifyPassword } = require('../server');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const JPG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0xff, 0xd9]).toString('base64')}`;
const FAKE = `data:image/png;base64,${Buffer.from('isto não é uma imagem').toString('base64')}`;

async function setup(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pj-test-'));
  const paths = {
    dataFile: path.join(dir, 'data', 'jogos.json'),
    coversDir: path.join(dir, 'covers'),
    screenshotsDir: path.join(dir, 'screenshots'),
    backupsDir: path.join(dir, 'data', 'backups'),
  };
  const app = createApp({ ...paths, ...extra });
  await app.locals.store.ensure();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://localhost:${server.address().port}`;
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };
  const readJson = () => JSON.parse(fs.readFileSync(paths.dataFile, 'utf8'));
  const coverExists = (rel) => fs.existsSync(rel.startsWith('assets/screenshots/')
    ? path.join(paths.screenshotsDir, rel.replace('assets/screenshots/', ''))
    : path.join(paths.coversDir, rel.replace('assets/covers/', '')));
  const close = () => new Promise((r) => server.close(r));
  return { dir, paths, base, call, readJson, coverExists, close };
}

const longComment = 'Uma experiência marcante. '.repeat(400);

function sampleGame(overrides = {}) {
  return {
    name: 'Jogo de Teste',
    rating: 4.5,
    status: 'completed',
    year: 2026,
    startDate: '2026-02-10',
    endDate: '2026-03-15',
    platforms: ['PC', 'PlayStation 5', 'Sega Saturn'],
    genres: ['RPG', 'Ação', 'rpg', ' Aventura '],
    comments: longComment,
    coverImage: PNG,
    ...overrides,
  };
}

test('fluxo completo do diário, lista de desejos e backup', async (t) => {
  const env = await setup();
  t.after(env.close);

  await t.test('começa vazio', async () => {
    const { body } = await env.call('GET', '/api/data');
    assert.deepEqual(body.games, []);
    assert.deepEqual(body.wishlist, []);
  });

  let game;
  await t.test('cadastra jogo com capa, nota 4,5, zerado, datas, plataformas e comentário longo', async () => {
    const res = await env.call('POST', '/api/games', sampleGame());
    assert.equal(res.status, 201);
    game = res.body;
    assert.match(game.id, /^[a-f0-9]{12}$/);
    assert.equal(game.rating, 4.5);
    assert.equal(game.status, 'completed');
    assert.equal('completed' in game, false);
    assert.deepEqual(game.screenshots, []);
    assert.deepEqual(game.platforms, ['PC', 'PlayStation 5', 'Sega Saturn']);
    assert.deepEqual(game.genres, ['RPG', 'Ação', 'Aventura'], 'gêneros sem repetição e sem espaços');
    assert.equal(game.comments, longComment.trim());
    assert.match(game.cover, /^assets\/covers\/[a-f0-9]{12}-[a-z0-9]+\.png$/);
    assert.ok(env.coverExists(game.cover));
    assert.equal(env.readJson().games.length, 1);
  });

  await t.test('rejeita dados inválidos sem gravar nada', async () => {
    assert.equal((await env.call('POST', '/api/games', sampleGame({ genres: 'RPG' }))).status, 400, 'gêneros precisam ser lista');
    const cases = [
      [{ rating: 0 }, /0,5 a 5/],
      [{ rating: 4.3 }, /0,5 a 5/],
      [{ name: '  ' }, /Nome do jogo/],
      [{ status: undefined }, /status/],
      [{ status: 'zerado' }, /status/],
      [{ year: 1800 }, /Ano/],
      [{ startDate: '2026-03-20', endDate: '2026-03-01' }, /anterior/],
      [{ endDate: '2026-02-30', startDate: null }, /inexistente/],
      [{ coverImage: undefined }, /capa é obrigatória/],
      [{ coverImage: FAKE }, /imagem/],
      [{ coverImage: 'data:image/gif;base64,R0lGOD' }, /Formato/],
    ];
    for (const [patch, message] of cases) {
      const res = await env.call('POST', '/api/games', sampleGame(patch));
      assert.equal(res.status, 400, JSON.stringify(patch));
      assert.match(res.body.error, message);
    }
    assert.equal(env.readJson().games.length, 1);
    assert.equal(fs.readdirSync(env.paths.coversDir).length, 1);
  });

  await t.test('aceita os 5 status, inclusive Jogando', async () => {
    for (const status of ['playing', 'completed', 'not_completed', 'paused', 'abandoned']) {
      const res = await env.call('POST', '/api/games', sampleGame({ name: `St ${status}`, status }));
      assert.equal(res.status, 201, status);
      assert.equal(res.body.status, status);
      await env.call('DELETE', `/api/games/${res.body.id}`);
    }
  });

  await t.test('aceita jogo sem nota e só com data final', async () => {
    const res = await env.call('POST', '/api/games', sampleGame({ name: 'Sem nota', rating: null, startDate: null, platforms: [] }));
    assert.equal(res.status, 201);
    assert.equal(res.body.rating, null);
    assert.equal(res.body.startDate, null);
    await env.call('DELETE', `/api/games/${res.body.id}`);
  });

  await t.test('edita nota para 3,5, status e substitui a capa', async () => {
    const oldCover = game.cover;
    const res = await env.call('PUT', `/api/games/${game.id}`, sampleGame({ rating: 3.5, status: 'paused', coverImage: JPG }));
    assert.equal(res.status, 200);
    assert.equal(res.body.rating, 3.5);
    assert.equal(res.body.status, 'paused');
    assert.match(res.body.cover, /\.jpg$/);
    assert.ok(env.coverExists(res.body.cover));
    assert.ok(!env.coverExists(oldCover), 'capa antiga removida');
    assert.equal(res.body.createdAt, game.createdAt);
    const saved = env.readJson().games[0];
    assert.equal(saved.rating, 3.5);
    assert.equal(saved.status, 'paused');
    game = res.body;
  });

  await t.test('editar sem nova capa mantém a atual', async () => {
    const res = await env.call('PUT', `/api/games/${game.id}`, sampleGame({ rating: 3.5, status: 'abandoned', coverImage: undefined, year: 2025 }));
    assert.equal(res.status, 200);
    assert.equal(res.body.cover, game.cover);
    assert.equal(res.body.year, 2025);
    game = res.body;
  });

  await t.test('cadastra jogo em outro ano', async () => {
    const res = await env.call('POST', '/api/games', sampleGame({ name: 'Outro ano', year: 2024 }));
    assert.equal(res.status, 201);
    const years = [...new Set(env.readJson().games.map((g) => g.year))].sort();
    assert.deepEqual(years, [2024, 2025]);
  });

  let wish;
  await t.test('lista de desejos: adiciona, marca iniciado', async () => {
    const res = await env.call('POST', '/api/wishlist', { name: 'Desejado', platforms: ['Nintendo Switch 2'], priority: 'high', coverImage: PNG });
    assert.equal(res.status, 201);
    wish = res.body;
    assert.equal(wish.started, false);
    const bad = await env.call('POST', '/api/wishlist', { name: 'X', priority: 'urgente' });
    assert.equal(bad.status, 400);
    const noCover = await env.call('POST', '/api/wishlist', { name: 'Sem capa' });
    assert.equal(noCover.status, 201);
    assert.equal(noCover.body.cover, '');
    assert.equal(noCover.body.priority, null);
    const started = await env.call('PUT', `/api/wishlist/${wish.id}`, { ...wish, started: true });
    assert.equal(started.body.started, true);
    assert.equal(started.body.cover, wish.cover);
    wish = started.body;
  });

  await t.test('transfere da lista para o diário preservando nome e capa, sem duplicar', async () => {
    const payload = sampleGame({ name: wish.name, coverImage: undefined, fromWishlistId: wish.id, year: 2026 });
    const res = await env.call('POST', '/api/games', payload);
    assert.equal(res.status, 201);
    assert.equal(res.body.name, 'Desejado');
    assert.notEqual(res.body.cover, wish.cover);
    assert.ok(env.coverExists(res.body.cover));
    assert.ok(!env.coverExists(wish.cover), 'capa da lista removida após a transferência');
    const data = env.readJson();
    assert.ok(!data.wishlist.some((w) => w.id === wish.id));
    const again = await env.call('POST', '/api/games', payload);
    assert.equal(again.status, 409);
    assert.equal(env.readJson().games.length, data.games.length);
  });

  await t.test('transferência com erro de validação mantém o item na lista', async () => {
    const item = (await env.call('POST', '/api/wishlist', { name: 'Fica na lista' })).body;
    const res = await env.call('POST', '/api/games', sampleGame({ name: item.name, coverImage: undefined, fromWishlistId: item.id }));
    assert.equal(res.status, 400);
    assert.ok(env.readJson().wishlist.some((w) => w.id === item.id));
  });

  await t.test('exclui registro e a capa dele', async () => {
    const extra = (await env.call('POST', '/api/games', sampleGame({ name: 'Para excluir' }))).body;
    const res = await env.call('DELETE', `/api/games/${extra.id}`);
    assert.equal(res.status, 204);
    assert.ok(!env.coverExists(extra.cover));
    assert.equal((await env.call('DELETE', `/api/games/${extra.id}`)).status, 404);
  });

  await t.test('galeria: adiciona, valida, remove prints', async () => {
    const a = await env.call('POST', `/api/games/${game.id}/screenshots`, { image: PNG });
    assert.equal(a.status, 201);
    const b = await env.call('POST', `/api/games/${game.id}/screenshots`, { image: JPG });
    const c = await env.call('POST', `/api/games/${game.id}/screenshots`, { image: PNG });
    assert.equal(c.body.screenshots.length, 3);
    for (const rel of c.body.screenshots) {
      assert.match(rel, /^assets\/screenshots\//);
      assert.ok(env.coverExists(rel));
    }
    assert.equal((await env.call('POST', `/api/games/${game.id}/screenshots`, { image: FAKE })).status, 400);
    assert.equal((await env.call('POST', '/api/games/naoexiste/screenshots', { image: PNG })).status, 404);
    const gone = c.body.screenshots[1];
    const d = await env.call('DELETE', `/api/games/${game.id}/screenshots/${gone.split('/').pop()}`);
    assert.equal(d.status, 200);
    assert.equal(d.body.screenshots.length, 2);
    assert.ok(!env.coverExists(gone));
    assert.equal((await env.call('DELETE', `/api/games/${game.id}/screenshots/${gone.split('/').pop()}`)).status, 404);
    assert.equal((await env.call('DELETE', `/api/games/${game.id}/screenshots/..%2F..%2Fjogos.json`)).status, 404);
    // editar o jogo não mexe na galeria
    const put = await env.call('PUT', `/api/games/${game.id}`, sampleGame({ rating: 3.5, status: 'abandoned', coverImage: undefined, year: 2025 }));
    assert.equal(put.body.screenshots.length, 2);
    game = put.body;
    assert.equal((await fetch(`${env.base}/${game.screenshots[0]}`)).status, 200);
  });

  await t.test('exporta backup e restaura com imagens', async () => {
    const before = env.readJson();
    const backup = (await env.call('GET', '/api/backup')).body;
    assert.equal(backup.format, 'players-journal-backup');
    assert.equal(backup.formatVersion, 2);
    assert.equal(Object.keys(backup.files).length, before.games.length + before.games.reduce((n, g) => n + g.screenshots.length, 0));

    // estraga o estado atual e restaura
    for (const g of before.games) await env.call('DELETE', `/api/games/${g.id}`);
    assert.equal(env.readJson().games.length, 0);
    assert.equal(fs.readdirSync(env.paths.coversDir).length, 0);
    assert.equal(fs.readdirSync(env.paths.screenshotsDir).length, 0, 'prints removidos junto com o jogo');

    const res = await env.call('POST', '/api/backup/restore', backup);
    assert.equal(res.status, 200);
    const after = env.readJson();
    assert.deepEqual(after.games, before.games);
    assert.deepEqual(after.wishlist, before.wishlist);
    for (const g of after.games) assert.ok(env.coverExists(g.cover));
    for (const rel of after.games.flatMap((g) => g.screenshots)) assert.ok(env.coverExists(rel));
    assert.ok(after.games.some((g) => g.screenshots.length === 2), 'galeria restaurada');
    assert.ok(res.body.safetyCopy, 'cópia de segurança criada');
  });

  await t.test('backup inválido não altera nada', async () => {
    const before = fs.readFileSync(env.paths.dataFile, 'utf8');
    const invalids = [
      { foo: 1 },
      { format: 'players-journal-backup', formatVersion: 1, data: { games: 'x', wishlist: [] } },
      { format: 'players-journal-backup', formatVersion: 1, data: { games: [{ id: 'abc123def456', name: 'X', completed: true, year: 2026, rating: 9 }], wishlist: [] } },
      { format: 'players-journal-backup', formatVersion: 1, data: { games: [{ id: 'abc123def456', name: 'X', completed: true, year: 2026, cover: 'assets/covers/a.png' }], wishlist: [] }, covers: { 'assets/covers/a.png': FAKE } },
      { format: 'players-journal-backup', formatVersion: 1, data: { games: [{ id: '../../etc', name: 'X', completed: true, year: 2026 }], wishlist: [] } },
    ];
    for (const b of invalids) {
      const res = await env.call('POST', '/api/backup/restore', b);
      assert.equal(res.status, 400, JSON.stringify(b).slice(0, 80));
    }
    assert.equal(fs.readFileSync(env.paths.dataFile, 'utf8'), before);
  });

  await t.test('arquivo JSON continua válido e versionado', async () => {
    const data = env.readJson();
    assert.equal(data.version, 1);
    assert.ok(Array.isArray(data.games));
    assert.ok(Array.isArray(data.wishlist));
    assert.ok(!Number.isNaN(Date.parse(data.updatedAt)));
  });

});

test('servidor não expõe arquivos internos', async (t) => {
  const env = await setup();
  t.after(env.close);
  for (const url of ['/server.js', '/package.json', '/node_modules/express/package.json', '/data/jogos.json.bak', '/tests/api.test.js']) {
    const res = await fetch(env.base + url);
    assert.equal(res.status, 404, url);
  }
  for (const url of ['/', '/index.html', '/jogo.html', '/estatisticas.html', '/configuracoes.html', '/css/style.css', '/js/app.js', '/data/jogos.json']) {
    const res = await fetch(env.base + url);
    assert.equal(res.status, 200, url);
  }
  // páginas, CSS e JS sem cache: o navegador nunca usa um formulário antigo
  for (const url of ['/jogo.html', '/js/formulario.js', '/css/style.css']) {
    const res = await fetch(env.base + url);
    assert.match(res.headers.get('cache-control'), /no-store/, url);
  }
  const status = await (await fetch(`${env.base}/api/status`)).json();
  assert.equal(status.apiVersion, 5);
});

test('migra registros e backups antigos (completed → status)', async (t) => {
  const env = await setup();
  t.after(env.close);
  const legacy = {
    version: 1,
    games: [
      { id: 'aaaaaa111111', name: 'Antigo zerado', completed: true, year: 2024, rating: 4, platforms: [], comments: '', cover: '' },
      { id: 'bbbbbb222222', name: 'Antigo não zerado', completed: false, year: 2024, rating: null, platforms: [], comments: '', cover: '' },
    ],
    wishlist: [],
  };
  fs.writeFileSync(env.paths.dataFile, JSON.stringify(legacy));
  const { body } = await env.call('GET', '/api/data');
  assert.deepEqual(body.games.map((g) => g.status), ['completed', 'not_completed']);
  assert.ok(body.games.every((g) => !('completed' in g) && Array.isArray(g.screenshots) && Array.isArray(g.genres)));

  const backupV1 = {
    format: 'players-journal-backup',
    formatVersion: 1,
    data: { games: [{ id: 'cccccc333333', name: 'Do backup v1', completed: false, year: 2023, cover: 'assets/covers/cccccc333333-x.png' }], wishlist: [] },
    covers: { 'assets/covers/cccccc333333-x.png': PNG },
  };
  const res = await env.call('POST', '/api/backup/restore', backupV1);
  assert.equal(res.status, 200);
  const saved = env.readJson().games[0];
  assert.equal(saved.status, 'not_completed');
  assert.deepEqual(saved.screenshots, []);
  assert.ok(env.coverExists(saved.cover));
});

test('senha do dono: visitante vê tudo, só o dono grava', async (t) => {
  const PASSWORD = 'senha-do-dono-123';
  const env = await setup({ auth: { passwordHash: hashPassword(PASSWORD), sessionSecret: 'x'.repeat(64) }, localOnly: false });
  t.after(env.close);

  assert.ok(verifyPassword(PASSWORD, hashPassword(PASSWORD)));
  assert.equal(verifyPassword('outra', hashPassword(PASSWORD)), false);

  // visitante: lê, mas não grava
  const visitor = await env.call('GET', '/api/status');
  assert.equal(visitor.body.writable, false);
  assert.equal(visitor.body.authEnabled, true);
  assert.equal((await env.call('GET', '/api/data')).status, 200);
  assert.equal((await env.call('POST', '/api/games', sampleGame())).status, 401);
  assert.equal((await env.call('GET', '/api/backup')).status, 401, 'backup só para o dono');
  assert.equal(env.readJson().games.length, 0);

  // senha errada
  const wrong = await env.call('POST', '/api/login', { password: 'errada' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('set-cookie'), null);

  // senha certa: cookie HttpOnly e SameSite=Strict
  const ok = await env.call('POST', '/api/login', { password: PASSWORD });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const session = { Cookie: cookie.split(';')[0] };
  assert.equal((await env.call('GET', '/api/status', null, session)).body.writable, true);
  assert.equal((await env.call('POST', '/api/games', sampleGame(), session)).status, 201);
  assert.equal((await env.call('GET', '/api/backup', null, session)).status, 200);

  // outro site não consegue gravar mesmo com o cookie
  const cross = await env.call('POST', '/api/games', sampleGame(), { ...session, Origin: 'https://site-malicioso.example' });
  assert.equal(cross.status, 403);

  // cookie adulterado não vale
  const forged = { Cookie: `dg_session=${String(Date.now() + 1e9)}.${'0'.repeat(64)}` };
  assert.equal((await env.call('POST', '/api/games', sampleGame(), forged)).status, 401);

  // sair encerra a sessão no navegador
  const out = await env.call('POST', '/api/logout', null, session);
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);

  // muitas tentativas erradas bloqueiam por 15 minutos (até a senha certa)
  for (let i = 0; i < 5; i += 1) await env.call('POST', '/api/login', { password: 'errada' });
  assert.equal((await env.call('POST', '/api/login', { password: PASSWORD })).status, 429);

  // cabeçalhos de segurança
  const page = await fetch(`${env.base}/`);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
});

test('sem senha: só o próprio computador edita', async (t) => {
  const env = await setup();
  t.after(env.close);
  // fetch não deixa trocar o Host; http.request deixa (simula acesso por outro endereço)
  const rawCall = (method, url, body, host) => new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = http.request(env.base + url, {
      method,
      headers: { Host: host, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
    req.end(data);
  });
  assert.equal((await env.call('GET', '/api/status')).body.writable, true, 'localhost edita');
  assert.equal((await rawCall('POST', '/api/games', sampleGame(), 'meu-diario.example')).status, 401, 'outro endereço não edita');
  assert.equal((await rawCall('GET', '/api/status', null, 'meu-diario.example')).body.writable, false);
  assert.equal((await env.call('POST', '/api/login', { password: 'x' })).status, 400);
});
