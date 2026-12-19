/* Regras do arquivo de jogos: agrupamento por ano, cards, filtros e estatísticas. */

import { escapeHtml, normalizeText, starsHtml, formatRating, STATUS_LABELS } from './utilitarios.js';
import { mediaUrl } from './armazenamento.js';

/**
 * Atributo src de uma capa ou print. No modo GitHub do dono a imagem vem
 * direto do repositório (outra origem): crossorigin deixa o neon ler as cores.
 */
export function mediaSrc(rel) {
  const url = mediaUrl(rel);
  return `src="${escapeHtml(url)}"${/^https?:/.test(url) ? ' crossorigin="anonymous"' : ''}`;
}

/** Cards "+" mostrados quando o arquivo ainda está vazio. */
export const EMPTY_CARDS = 4;

/** Data de referência para ordenar dentro do ano: término, início ou cadastro. */
function sortKey(game) {
  return game.endDate || game.startDate || (game.createdAt || '').slice(0, 10);
}

/** [{ year, games }] em ordem decrescente de ano; jogos mais recentes primeiro. */
export function groupByYear(games) {
  const map = new Map();
  for (const game of games) {
    if (!map.has(game.year)) map.set(game.year, []);
    map.get(game.year).push(game);
  }
  return [...map.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({
      year,
      games: list.sort((a, b) => sortKey(b).localeCompare(sortKey(a)) || a.name.localeCompare(b.name, 'pt-BR')),
    }));
}

/**
 * Filtros e ordenação. Hoje a homepage usa só `query`; os demais
 * critérios já ficam prontos para os filtros futuros.
 */
export function filterGames(games, { query = '', year = null, platform = null, minRating = null, status = null, sort = null } = {}) {
  const q = normalizeText(query);
  let list = games.filter((g) =>
    (!q || normalizeText(g.name).includes(q))
    && (year === null || g.year === year)
    && (platform === null || (g.platforms || []).includes(platform))
    && (minRating === null || (g.rating || 0) >= minRating)
    && (status === null || g.status === status));
  if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  if (sort === 'rating') list = [...list].sort((a, b) => (b.rating || 0) - (a.rating || 0));
  return list;
}

export function statusBadge(status) {
  const label = STATUS_LABELS[status] || STATUS_LABELS.not_completed;
  return `<span class="badge badge--status-${escapeHtml(status || 'not_completed')}">${label}</span>`;
}

/**
 * Capa do jogo. Em cards o nome já aparece no título, então a imagem é
 * decorativa (alt vazio) para não ser lida duas vezes por leitores de tela.
 */
export function coverHtml(src, name, className = 'card__cover', { decorative = false } = {}) {
  if (!src) {
    return decorative
      ? `<div class="${className} cover--missing" aria-hidden="true"><span>${escapeHtml(initials(name))}</span></div>`
      : `<div class="${className} cover--missing" role="img" aria-label="Sem capa"><span>${escapeHtml(initials(name))}</span></div>`;
  }
  const alt = decorative ? '' : `Capa de ${escapeHtml(name)}`;
  return `<img class="${className}" ${mediaSrc(src)} alt="${alt}" loading="lazy" decoding="async">`;
}

export function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

export function gameCardHtml(game) {
  return `
    <li class="card-item" data-neon>
      <a class="card" href="jogo.html?id=${encodeURIComponent(game.id)}">
        <div class="card__media">${coverHtml(game.cover, game.name, 'card__cover', { decorative: true })}</div>
        <div class="card__body">
          <h3 class="card__title">${escapeHtml(game.name)}</h3>
          <div class="card__rating">${starsHtml(game.rating, { showNumber: Boolean(game.rating) })}</div>
          ${statusBadge(game.status)}
        </div>
      </a>
    </li>`;
}

export function emptyCardHtml(year, editable, fill = false) {
  const inner = `
    <span class="card--empty__plus" aria-hidden="true">+</span>
    <span class="card--empty__label">${editable ? 'Adicionar jogo' : 'Vazio'}</span>`;
  if (!editable) return `<li class="card-item"><div class="card card--empty card--disabled">${inner}</div></li>`;
  return `
    <li class="card-item">
      <a class="card card--empty${fill ? ' card--fill' : ''}" href="jogo.html?novo=1&amp;ano=${year}" aria-label="Adicionar jogo em ${year}">${inner}</a>
    </li>`;
}

/** Números da página Estatísticas. */
export function computeStats(games) {
  const rated = games.filter((g) => typeof g.rating === 'number');
  const byYear = {};
  const byPlatform = {};
  const byGenre = {};
  const byStatus = Object.fromEntries(Object.keys(STATUS_LABELS).map((k) => [k, 0]));
  for (const g of games) {
    if (g.status in byStatus) byStatus[g.status] += 1;
    byYear[g.year] = (byYear[g.year] || 0) + 1;
    for (const p of g.platforms || []) byPlatform[p] = (byPlatform[p] || 0) + 1;
    for (const genre of g.genres || []) byGenre[genre] = (byGenre[genre] || 0) + 1;
  }
  return {
    total: games.length,
    playing: byStatus.playing,
    completed: byStatus.completed,
    notCompleted: byStatus.not_completed,
    paused: byStatus.paused,
    abandoned: byStatus.abandoned,
    byStatus,
    averageRating: rated.length ? rated.reduce((s, g) => s + g.rating, 0) / rated.length : null,
    byYear,
    byPlatform,
    byGenre,
    topRated: [...rated].sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name, 'pt-BR')).slice(0, 5),
  };
}

export function formatAverage(value) {
  return value === null ? '—' : formatRating(Math.round(value * 10) / 10);
}
