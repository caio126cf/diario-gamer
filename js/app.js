/* Homepage: arquivo por ano, pesquisa e lista de desejos. */

import { loadData } from './armazenamento.js';
import { groupByYear, filterGames, gameCardHtml, emptyCardHtml, EMPTY_CARDS } from './jogos.js';
import { initWishlist } from './desejos.js';
import { applyNeon, initCardTransitions } from './efeitos.js';
import { currentYear, debounce, escapeHtml, initPage } from './utilitarios.js';

const yearsEl = document.getElementById('archive-years');
const yearSelectEl = document.getElementById('ano-filtro');
const searchEl = document.getElementById('busca');
const searchStatusEl = document.getElementById('search-status');

let state = { games: [], mode: 'readonly' };

/** Botão "+ Adicionar jogo" no fim da linha do primeiro ano (como em "Quero jogar"). */
const ADD_BUTTON = '<a class="btn btn--neon year__add" href="jogo.html?novo=1" data-edit-only>+ Adicionar jogo</a>';

function yearSectionHtml(year, cardsHtml, count, withAdd = false) {
  return `
    <section class="year" id="ano-${year}" aria-labelledby="ano-${year}-titulo">
      <header class="year__head">
        <h2 class="year__title" id="ano-${year}-titulo">${year}</h2>
        <span class="year__count">${count === null ? '' : `${count} ${count === 1 ? 'jogo' : 'jogos'}`}</span>
        ${withAdd ? ADD_BUTTON : ''}
      </header>
      <ul class="card-grid">${cardsHtml}</ul>
    </section>`;
}

/** Seletor de ano ao lado de "Meu arquivo": mostra só os jogos do ano escolhido. */
function renderYearSelect() {
  const years = groupByYear(state.games).map(({ year }) => String(year));
  const chosen = years.includes(yearSelectEl.value) ? yearSelectEl.value : '';
  yearSelectEl.innerHTML = '<option value="">Todos os anos</option>'
    + years.map((y) => `<option value="${y}">${y}</option>`).join('');
  yearSelectEl.value = chosen;
  yearSelectEl.hidden = years.length === 0;
}

function renderArchive() {
  const editable = state.mode === 'local';
  const query = searchEl.value;

  if (!state.games.length) {
    const year = currentYear();
    const empties = Array.from({ length: EMPTY_CARDS }, () => emptyCardHtml(year, editable)).join('');
    yearsEl.innerHTML = yearSectionHtml(year, empties, null, editable) + (editable ? '' : '<p class="muted">Nenhum jogo registrado ainda.</p>');
    renderYearSelect();
    searchStatusEl.textContent = '';
    return;
  }

  renderYearSelect();
  const visible = filterGames(state.games, { query });
  const year = yearSelectEl.value;
  const groups = groupByYear(visible).filter((g) => !year || String(g.year) === year);
  if (!groups.length) {
    yearsEl.innerHTML = `<p class="empty-message">Nenhum jogo encontrado para “${escapeHtml(query)}”.</p>`;
  } else {
    yearsEl.innerHTML = groups
      // Um card "+" ao lado dos jogos de cada ano, para adicionar um jogo naquele ano.
      .map(({ year, games }, i) => yearSectionHtml(
        year,
        games.map(gameCardHtml).join('') + (editable && !query ? emptyCardHtml(year, true, true) : ''),
        games.length,
        editable && i === 0,
      ))
      .join('');
    applyNeon(yearsEl);
  }
  searchStatusEl.textContent = query
    ? `${visible.length} ${visible.length === 1 ? 'resultado' : 'resultados'} para “${query}”.`
    : '';
}

async function main() {
  initPage();
  try {
    const data = await loadData();
    state = { games: data.games, mode: data.mode };
    renderArchive();
    initWishlist(data);
  } catch (err) {
    yearsEl.innerHTML = `<p class="error-box" role="alert">${escapeHtml(err.message)}</p>`;
    return;
  }
  initCardTransitions(yearsEl);
  searchEl.addEventListener('input', debounce(renderArchive, 120));
  yearSelectEl.addEventListener('change', renderArchive);
  searchEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      searchEl.value = '';
      renderArchive();
    }
  });
}

main();
