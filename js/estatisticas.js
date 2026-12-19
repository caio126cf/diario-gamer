/* Página de estatísticas. */

import { loadData } from './armazenamento.js';
import { computeStats, formatAverage, coverHtml } from './jogos.js';
import { STATUS_LABELS, escapeHtml, formatRating, initPage, starsHtml } from './utilitarios.js';

const root = document.getElementById('stats');

/** Barras horizontais simples: rótulo, barra proporcional ao maior valor, número. */
function barList(entries, { label = (k) => k } = {}) {
  const rows = entries.filter(([, v]) => v > 0);
  if (!rows.length) return '<p class="muted">Nada registrado ainda.</p>';
  const max = Math.max(...rows.map(([, v]) => v));
  return `
    <ul class="bars">
      ${rows.map(([k, v]) => `
        <li class="bars__row">
          <span class="bars__label">${escapeHtml(label(k))}</span>
          <span class="bars__track"><span class="bars__fill" style="width:${(v / max) * 100}%"></span></span>
          <span class="bars__value">${v}</span>
        </li>`).join('')}
    </ul>`;
}

function render(games, wishlist) {
  if (!games.length) {
    root.innerHTML = `
      <div class="empty-message">
        Cadastre jogos no arquivo para ver as estatísticas aqui.
        ${wishlist.length ? `<br>Você tem ${wishlist.length} jogo(s) na lista “Quero jogar”.` : ''}
      </div>`;
    return;
  }
  const s = computeStats(games);
  const byYear = Object.entries(s.byYear).sort((a, b) => Number(b[0]) - Number(a[0]));
  const byCount = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
  const byPlatform = byCount(s.byPlatform);
  const byGenre = byCount(s.byGenre);
  const byStatus = Object.keys(STATUS_LABELS).map((k) => [k, s.byStatus[k] || 0]);

  root.innerHTML = `
    <div class="stat-grid">
      <div class="stat"><span class="stat__value">${s.total}</span><span class="stat__label">jogos no arquivo</span></div>
      <div class="stat"><span class="stat__value stat__value--star">${formatAverage(s.averageRating)}</span><span class="stat__label">média das notas</span></div>
      <div class="stat"><span class="stat__value">${s.completed}</span><span class="stat__label">zerados</span></div>
      <div class="stat"><span class="stat__value">${s.playing}</span><span class="stat__label">jogando agora</span></div>
      <div class="stat"><span class="stat__value">${wishlist.length}</span><span class="stat__label">na lista Quero jogar</span></div>
    </div>

    <div class="stats__panels">
      <section class="panel" aria-labelledby="st-status">
        <h2 class="section-subtitle" id="st-status">Por status</h2>
        ${barList(byStatus, { label: (k) => STATUS_LABELS[k] })}
      </section>
      <section class="panel" aria-labelledby="st-ano">
        <h2 class="section-subtitle" id="st-ano">Por ano</h2>
        ${barList(byYear)}
      </section>
      <section class="panel" aria-labelledby="st-plat">
        <h2 class="section-subtitle" id="st-plat">Por plataforma</h2>
        ${barList(byPlatform)}
      </section>
      <section class="panel" aria-labelledby="st-genero">
        <h2 class="section-subtitle" id="st-genero">Por gênero</h2>
        ${barList(byGenre)}
      </section>
      <section class="panel" aria-labelledby="st-top">
        <h2 class="section-subtitle" id="st-top">Melhores avaliações</h2>
        ${s.topRated.length ? `
          <ol class="top-list">
            ${s.topRated.map((g) => `
              <li>
                <a class="top-list__item" href="jogo.html?id=${encodeURIComponent(g.id)}">
                  <span class="top-list__cover">${coverHtml(g.cover, g.name, 'top-list__img', { decorative: true })}</span>
                  <span class="top-list__name">${escapeHtml(g.name)}<small>${g.year}</small></span>
                  <span class="top-list__score">${starsHtml(g.rating)}<span>${formatRating(g.rating)}</span></span>
                </a>
              </li>`).join('')}
          </ol>` : '<p class="muted">Nenhum jogo avaliado ainda.</p>'}
      </section>
    </div>`;
}

async function main() {
  initPage();
  try {
    const data = await loadData();
    render(data.games, data.wishlist);
  } catch (err) {
    root.innerHTML = `<p class="error-box" role="alert">${escapeHtml(err.message)}</p>`;
  }
}

main();
