/*
 * Regras dos dados do diário (validação e formato dos registros).
 *
 * Arquivo único usado pelos dois lados:
 *  - pelo servidor Node (server.js, via require), no modo local;
 *  - pelo navegador, no modo GitHub (js/github.js), em que não há servidor.
 * Assim um jogo salvo por qualquer caminho tem sempre o mesmo formato.
 */

export const SCHEMA_VERSION = 1;
export const STATUSES = ['playing', 'completed', 'not_completed', 'paused', 'abandoned'];
export const PRIORITIES = ['low', 'medium', 'high'];
export const MIN_YEAR = 1950;
export const MAX_COMMENT_LENGTH = 500000;
export const MAX_SCREENSHOTS = 40;

/** Erro de validação (o servidor responde 400 com a mensagem). */
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const invalid = (message) => new ValidationError(message);

export function maxYear() {
  return new Date().getFullYear() + 1;
}

export function cleanText(value, field, { required = false, max = 200 } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw invalid(`${field}: valor inválido.`);
  const text = value.trim();
  if (required && !text) throw invalid(`${field} é obrigatório.`);
  if (text.length > max) throw invalid(`${field} excede ${max} caracteres.`);
  return text;
}

export function parseRating(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0.5 || n > 5 || n * 2 !== Math.round(n * 2)) {
    throw invalid('A nota deve ir de 0,5 a 5, em intervalos de 0,5.');
  }
  return n;
}

export function parseYear(value) {
  const n = Number(value);
  if (value === '' || value === null || !Number.isInteger(n) || n < MIN_YEAR || n > maxYear()) {
    throw invalid(`Ano em que joguei deve estar entre ${MIN_YEAR} e ${maxYear()}.`);
  }
  return n;
}

export function parseDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw invalid(`${field}: use o formato AAAA-MM-DD.`);
  }
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw invalid(`${field}: data inexistente.`);
  }
  return value;
}

export function parsePlatforms(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid('Plataformas: valor inválido.');
  const out = [];
  for (const item of value) {
    const name = cleanText(item, 'Plataforma', { max: 60 });
    if (!name || name === 'Outra') continue;
    if (!out.some((p) => p.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  if (out.length > 20) throw invalid('Plataformas: no máximo 20.');
  return out;
}

/**
 * Gêneros do jogo. A lista de opções fica no front-end (GENRES em
 * js/utilitarios.js); aqui só se garante o formato: textos curtos, sem repetição.
 */
export function parseGenres(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw invalid('Gêneros: valor inválido.');
  const out = [];
  for (const item of value) {
    const name = cleanText(item, 'Gênero', { max: 40 });
    if (name && !out.some((g) => g.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  if (out.length > 15) throw invalid('Gêneros: no máximo 15.');
  return out;
}

export function parsePriority(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!PRIORITIES.includes(value)) throw invalid('Prioridade deve ser baixa, média ou alta.');
  return value;
}

export function parseTimestamp(value, fallback) {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return value;
  return fallback;
}

/** Status de conclusão. Aceita o campo antigo `completed` (true/false). */
export function parseStatus(input) {
  let status = input.status;
  if ((status === undefined || status === null) && typeof input.completed === 'boolean') {
    status = input.completed ? 'completed' : 'not_completed';
  }
  if (!STATUSES.includes(status)) throw invalid('Informe o status: jogando, zerado, não zerado, em pausa ou abandonado.');
  return status;
}

/** Converte registros do formato antigo (completed) para o atual (status). */
export function migrateGame(game) {
  if (!game || typeof game !== 'object') return game;
  const out = { ...game };
  if (!STATUSES.includes(out.status) && typeof out.completed === 'boolean') {
    out.status = out.completed ? 'completed' : 'not_completed';
  }
  delete out.completed;
  if (!Array.isArray(out.screenshots)) out.screenshots = [];
  if (!Array.isArray(out.genres)) out.genres = [];
  return out;
}

/** Campos editáveis de um jogo do diário (sem id/capa). */
export function buildGameFields(input) {
  if (!input || typeof input !== 'object') throw invalid('Dados do jogo ausentes.');
  const name = cleanText(input.name, 'Nome do jogo', { required: true, max: 200 });
  const rating = parseRating(input.rating);
  const status = parseStatus(input);
  const year = parseYear(input.year);
  const startDate = parseDate(input.startDate, 'Data inicial');
  const endDate = parseDate(input.endDate, 'Data final');
  if (startDate && endDate && endDate < startDate) {
    throw invalid('A data final não pode ser anterior à data inicial.');
  }
  const platforms = parsePlatforms(input.platforms);
  const genres = parseGenres(input.genres);
  const comments = cleanText(input.comments, 'Comentários', { max: MAX_COMMENT_LENGTH });
  return { name, rating, status, year, startDate, endDate, platforms, genres, comments };
}

/** Campos editáveis de um item da lista de desejos (sem id/capa). */
export function buildWishFields(input) {
  if (!input || typeof input !== 'object') throw invalid('Dados do jogo ausentes.');
  return {
    name: cleanText(input.name, 'Nome do jogo', { required: true, max: 200 }),
    platforms: parsePlatforms(input.platforms),
    priority: parsePriority(input.priority),
    started: input.started === true,
  };
}
