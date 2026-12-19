/*
 * Configurações → Paleta de cores.
 * Cada cor pode ser escolhida no seletor ou digitada em hexadecimal, ou a
 * paleta inteira pode ser editada como JSON. A troca é aplicada e salva na
 * hora (js/tema.js guarda no localStorage e aplica em todas as páginas).
 */

import { toast } from './utilitarios.js';

const tema = window.DiarioTema;

/* ---------- Contraste (WCAG 2.x) ---------- */

function luminance([r, g, b]) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [l1, l2] = [luminance(tema.hexToRgb(a)), luminance(tema.hexToRgb(b))].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Pares que precisam ser legíveis (mínimo 4,5:1 para texto). */
const CHECKS = [
  { text: 'cream', bg: 'graphite', label: 'Texto sobre o fundo' },
  { text: 'cream', bg: 'slate', label: 'Texto sobre os cards' },
  { text: 'graphite', bg: 'coral', label: 'Texto dos botões de ação' },
];

function contrastReport(p) {
  const fmt = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const low = CHECKS
    .map((c) => ({ ...c, ratio: contrast(p[c.text], p[c.bg]) }))
    .filter((c) => c.ratio < 4.5);
  if (!low.length) return { ok: true, text: 'Contraste dos textos: ok (todos acima de 4,5:1).' };
  return {
    ok: false,
    text: `Atenção, contraste baixo, alguns textos podem ficar difíceis de ler: ${low.map((c) => `${c.label} (${fmt(c.ratio)}:1)`).join('; ')}. O recomendado é pelo menos 4,5:1.`,
  };
}

/* ---------- Interface ---------- */

export function initPalette() {
  const fields = document.getElementById('palette-fields');
  if (!tema || !fields) return;
  const contrastEl = document.getElementById('palette-contrast');
  const jsonEl = document.getElementById('palette-json');
  const jsonError = document.getElementById('palette-json-error');
  let palette = tema.load();

  fields.innerHTML = tema.COLORS.map((c) => `
    <div class="palette__row">
      <input type="color" class="palette__picker" id="pal-${c.key}-picker" data-key="${c.key}"
        aria-label="${c.label}: escolher cor">
      <div class="palette__text">
        <label class="field__label" for="pal-${c.key}">${c.label}</label>
        <input class="input palette__hex" type="text" id="pal-${c.key}" data-key="${c.key}"
          maxlength="7" pattern="#?[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?" spellcheck="false" autocomplete="off" aria-describedby="pal-${c.key}-hint">
        <p class="field__hint" id="pal-${c.key}-hint">${c.hint}</p>
      </div>
    </div>`).join('');

  function sync() {
    tema.COLORS.forEach((c) => {
      const hex = palette[c.key];
      fields.querySelector(`#pal-${c.key}-picker`).value = hex.toLowerCase();
      const text = fields.querySelector(`#pal-${c.key}`);
      text.value = hex;
      text.removeAttribute('aria-invalid');
    });
    renderStatus();
  }

  /** JSON e aviso de contraste sempre refletem a paleta atual. */
  function renderStatus() {
    jsonEl.value = JSON.stringify(palette, null, 2);
    const report = contrastReport(palette);
    contrastEl.textContent = report.text;
    contrastEl.classList.toggle('palette__contrast--warn', !report.ok);
  }

  function commit(next) {
    palette = tema.save(next);
    sync();
  }

  // Seletor de cor: muda enquanto arrasta.
  fields.addEventListener('input', (e) => {
    const { key } = e.target.dataset;
    if (!key) return;
    if (e.target.type === 'color') {
      commit({ ...palette, [key]: e.target.value });
      return;
    }
    // Campo hexadecimal: aplica quando o valor fica válido.
    const hex = tema.normalizeHex(e.target.value);
    if (hex && e.target.value.replace('#', '').length === 6) {
      palette = tema.save({ ...palette, [key]: hex });
      fields.querySelector(`#pal-${key}-picker`).value = hex.toLowerCase();
      e.target.removeAttribute('aria-invalid');
      renderStatus(); // não reescreve o campo enquanto a pessoa digita
    }
  });
  // Ao sair do campo: aceita "#abc", ou volta ao valor atual se for inválido.
  fields.addEventListener('change', (e) => {
    if (e.target.type !== 'text') return;
    const hex = tema.normalizeHex(e.target.value);
    if (hex) commit({ ...palette, [e.target.dataset.key]: hex });
    else {
      e.target.setAttribute('aria-invalid', 'true');
      toast('Cor inválida. Use o formato hexadecimal, ex.: #20252B.', 'error');
      e.target.value = palette[e.target.dataset.key];
    }
  });

  document.getElementById('palette-reset').addEventListener('click', () => {
    palette = tema.reset();
    sync();
    toast('Paleta padrão restaurada.');
  });

  document.getElementById('palette-json-apply').addEventListener('click', () => {
    jsonError.hidden = true;
    let parsed;
    try {
      parsed = JSON.parse(jsonEl.value);
    } catch {
      jsonError.textContent = 'JSON inválido. Confira aspas, vírgulas e chaves.';
      jsonError.hidden = false;
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      jsonError.textContent = 'O JSON deve ser um objeto, ex.: { "graphite": "#20252B", ... }.';
      jsonError.hidden = false;
      return;
    }
    const known = tema.COLORS.map((c) => c.key);
    const unknown = Object.keys(parsed).filter((k) => !known.includes(k));
    const invalid = known.filter((k) => k in parsed && !tema.normalizeHex(parsed[k]));
    if (unknown.length || invalid.length) {
      jsonError.textContent = [
        unknown.length ? `Chaves desconhecidas: ${unknown.join(', ')} (use ${known.join(', ')}).` : '',
        invalid.length ? `Cores inválidas em: ${invalid.join(', ')}.` : '',
      ].filter(Boolean).join(' ');
      jsonError.hidden = false;
      return;
    }
    commit({ ...palette, ...parsed });
    toast('Paleta aplicada.');
  });

  document.getElementById('palette-json-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(jsonEl.value);
      toast('JSON da paleta copiado.');
    } catch {
      jsonEl.select();
      toast('Não foi possível copiar automaticamente: o texto foi selecionado, use Ctrl+C.', 'error');
    }
  });

  sync();
}
