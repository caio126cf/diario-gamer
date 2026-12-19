/*
 * Paleta de cores do site (tema).
 *
 * Script clássico (não-módulo) carregado no <head> de todas as páginas,
 * ANTES do CSS ser aplicado: assim a paleta salva entra já no primeiro
 * desenho da página, sem "piscar" com as cores padrão.
 *
 * Expõe window.DiarioTema para os módulos (Configurações e partículas).
 * As cores dos cards com capa NÃO dependem daqui: vêm só da imagem do jogo.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'pj-palette';

  // Modo GitHub com o dono conectado: já abre a conexão com o GitHub
  // enquanto a página carrega (as consultas e as imagens chegam mais rápido).
  try {
    if (localStorage.getItem('dg-github')) {
      ['https://api.github.com', 'https://raw.githubusercontent.com'].forEach(function (href) {
        var link = document.createElement('link');
        link.rel = 'preconnect';
        link.href = href;
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
      });
    }
  } catch (e) { /* armazenamento bloqueado */ }

  /** Cores-base: chave → variável CSS (canais "r g b") e valor padrão. */
  var COLORS = [
    { key: 'graphite', cssVar: '--graphite-rgb', label: 'Fundo', hint: 'Fundo de todas as páginas.', value: '#20252B' },
    { key: 'slate', cssVar: '--slate-rgb', label: 'Cards e superfícies', hint: 'Fundo dos cards, campos e painéis.', value: '#39434A' },
    { key: 'yellow', cssVar: '--yellow-rgb', label: 'Destaque', hint: 'Estrelas, anos, busca e status Jogando.', value: '#E2B65B' },
    { key: 'coral', cssVar: '--coral-rgb', label: 'Ações', hint: 'Botões, menu, títulos com neon.', value: '#D97856' },
    { key: 'cream', cssVar: '--cream-rgb', label: 'Texto', hint: 'Textos e partículas claras.', value: '#E9E3D6' },
    { key: 'neonWhite', cssVar: '--neon-white', label: 'Neon dos cards sem capa', hint: 'Cards “+”, Estatísticas e Configurações.', value: '#F0ECE2' },
  ];

  var DEFAULTS = {};
  COLORS.forEach(function (c) { DEFAULTS[c.key] = c.value; });

  /** "#abc" ou "#aabbcc" (com ou sem #) → "#AABBCC"; inválido → null. */
  function normalizeHex(value) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value || '').trim());
    if (!m) return null;
    var hex = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return '#' + hex.toUpperCase();
  }

  function hexToRgb(hex) {
    var n = parseInt(normalizeHex(hex).slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  /** Completa com o padrão o que faltar ou for inválido. */
  function sanitize(palette) {
    var out = {};
    COLORS.forEach(function (c) {
      out[c.key] = normalizeHex(palette && palette[c.key]) || c.value;
    });
    return out;
  }

  function load() {
    try {
      return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'));
    } catch (e) {
      return sanitize({});
    }
  }

  function apply(palette) {
    var p = sanitize(palette);
    var root = document.documentElement;
    COLORS.forEach(function (c) {
      root.style.setProperty(c.cssVar, hexToRgb(p[c.key]).join(' '));
    });
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', p.graphite);
    document.dispatchEvent(new CustomEvent('pj:palette', { detail: p }));
    return p;
  }

  function save(palette) {
    var p = sanitize(palette);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    } catch (e) {
      /* armazenamento indisponível: vale só nesta página */
    }
    return apply(p);
  }

  function reset() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) { /* ignora */ }
    return apply(DEFAULTS);
  }

  window.DiarioTema = {
    COLORS: COLORS,
    DEFAULTS: DEFAULTS,
    normalizeHex: normalizeHex,
    hexToRgb: hexToRgb,
    sanitize: sanitize,
    load: load,
    apply: apply,
    save: save,
    reset: reset,
  };

  apply(load());
}());
