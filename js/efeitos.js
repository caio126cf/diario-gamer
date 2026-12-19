/*
 * Efeitos visuais, sem bibliotecas.
 *   - neon de cada card na cor MENOS predominante da capa (Canvas);
 *   - partículas de luz no fundo (um único <canvas> fixo);
 *   - transição simples ao abrir o jogo.
 * Tudo respeita prefers-reduced-motion e a opção "Animações" das Configurações.
 */

const MOTION_KEY = 'pj-motion';
const NEON_CACHE_KEY = 'pj-neon-v4';
const NEON_CACHE_MAX = 400;
/** Jogo sem capa (ou capa sem cor): neon na cor de ação da paleta escolhida. */
const FALLBACK_GLOW = 'var(--coral-rgb)';
const NO_ACCENT = 'paleta'; // marcador no cache: capa analisada, sem cor própria
const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const smallScreen = () => window.matchMedia('(max-width: 639px)').matches;

/* ------------------------------------------------------------------ */
/* Preferência de movimento                                            */
/* ------------------------------------------------------------------ */

export function motionPreference() {
  try {
    return localStorage.getItem(MOTION_KEY) === 'off' ? 'off' : 'on';
  } catch {
    return 'on';
  }
}

export function motionEnabled() {
  return motionPreference() === 'on' && !reducedQuery.matches;
}

const motionListeners = new Set();

export function setMotionPreference(value) {
  try {
    localStorage.setItem(MOTION_KEY, value === 'off' ? 'off' : 'on');
  } catch {
    /* armazenamento indisponível: vale só nesta página */
  }
  applyMotionFlag();
  motionListeners.forEach((fn) => fn());
}

function applyMotionFlag() {
  document.documentElement.dataset.motion = motionEnabled() ? 'on' : 'off';
}

applyMotionFlag();
reducedQuery.addEventListener('change', () => {
  applyMotionFlag();
  motionListeners.forEach((fn) => fn());
});

/* ------------------------------------------------------------------ */
/* Cor do neon a partir da capa                                        */
/* ------------------------------------------------------------------ */

let neonCache = null;

function loadCache() {
  if (neonCache) return neonCache;
  try {
    neonCache = JSON.parse(localStorage.getItem(NEON_CACHE_KEY) || '{}');
  } catch {
    neonCache = {};
  }
  return neonCache;
}

function saveCache() {
  try {
    const keys = Object.keys(neonCache);
    if (keys.length > NEON_CACHE_MAX) keys.slice(0, keys.length - NEON_CACHE_MAX).forEach((k) => delete neonCache[k]);
    localStorage.setItem(NEON_CACHE_KEY, JSON.stringify(neonCache));
  } catch {
    /* cache só em memória */
  }
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h, s, l) {
  if (s === 0) return [l, l, l].map((v) => Math.round(v * 255));
  const hue = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map((v) => Math.round(v * 255));
}

/** Categorias de cor (matiz em graus). Vermelho dá a volta no círculo. */
const COLOR_FAMILIES = [
  ['vermelho', 345, 15],
  ['laranja', 15, 40],
  ['amarelo', 40, 70],
  ['verde', 70, 165],
  ['ciano', 165, 195],
  ['azul', 195, 255],
  ['roxo', 255, 290],
  ['magenta', 290, 345],
];

function familyOf(deg) {
  return COLOR_FAMILIES.findIndex(([, a, z]) => (a > z ? deg >= a || deg < z : deg >= a && deg < z));
}

/**
 * Cor do neon = a cor MENOS predominante da capa.
 *  1. A capa é reduzida para 60×90 px e cada pixel colorido (cinza, preto e
 *     branco não contam: não dão neon) cai numa das 8 cores acima.
 *  2. Contam só as cores que aparecem de verdade: pelo menos 1% da capa.
 *  3. Entre elas, vence a que tem MENOS pixels; o neon usa o tom médio
 *     desses pixels, saturado e clareado.
 *  4. Capa com uma cor só: usa a complementar. Sem cor nenhuma: coral padrão.
 */
function accentColor(img) {
  const w = 60;
  const h = 90;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const fams = COLOR_FAMILIES.map(() => ({ n: 0, x: 0, y: 0 }));
  let pixels = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    pixels += 1;
    const [hh, ss, ll] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    if (ss < 0.35 || ll < 0.15 || ll > 0.88) continue;
    const f = fams[familyOf(hh * 360)];
    f.n += 1;
    f.x += Math.cos(hh * 2 * Math.PI);
    f.y += Math.sin(hh * 2 * Math.PI);
  }
  const present = fams.filter((f) => f.n >= Math.max(4, pixels * 0.01)).sort((a, b) => a.n - b.n);
  if (!present.length) return null;
  const least = present[0];
  let hue = ((Math.atan2(least.y, least.x) / (2 * Math.PI)) + 1) % 1;
  if (present.length === 1) hue = (hue + 0.5) % 1;
  return hslToRgb(hue, 0.9, 0.6);
}

function setGlow(target, rgb) {
  const value = Array.isArray(rgb) ? rgb.join(' ') : FALLBACK_GLOW;
  target.style.setProperty('--glow', value);
  target.classList.add('has-glow');
}

/**
 * Aplica a cor da capa (--glow) em cada [data-neon] dentro de root. A cor fica em cache
 * (localStorage) pelo caminho da capa; trocar a capa muda o caminho,
 * então a cor é recalculada só nesse caso.
 */
export function applyNeon(root = document) {
  const cache = loadCache();
  root.querySelectorAll('[data-neon]').forEach((target) => {
    const img = target.querySelector('img');
    const key = img && img.getAttribute('src');
    if (!key) {
      setGlow(target, FALLBACK_GLOW);
      return;
    }
    // Imagens ainda não salvas (blob:/data:) não entram no cache: o endereço muda a cada vez.
    const cacheable = !/^(blob|data):/.test(key);
    if (cacheable && cache[key]) {
      setGlow(target, cache[key]);
      return;
    }
    const analyse = () => {
      let rgb = null;
      try {
        rgb = accentColor(img);
        if (cacheable) {
          cache[key] = rgb || NO_ACCENT;
          saveCache();
        }
      } catch {
        /* imagem não analisável (ex.: outra origem): usa a cor de ação da paleta */
      }
      setGlow(target, rgb || FALLBACK_GLOW);
    };
    if (img.complete && img.naturalWidth) analyse();
    else {
      img.addEventListener('load', analyse, { once: true });
      img.addEventListener('error', () => setGlow(target, FALLBACK_GLOW), { once: true });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Partículas de luz                                                   */
/* ------------------------------------------------------------------ */

// Pesos das cores das partículas: destaque, ação e texto da paleta, e um
// toque raro de superfície clareada. As cores em si vêm do CSS (paleta atual).
const PARTICLE_WEIGHTS = [0.4, 0.35, 0.22, 0.03];
let particleColors = [];

function readParticleColors() {
  const css = getComputedStyle(document.documentElement);
  const rgb = (name) => css.getPropertyValue(name).trim().split(/\s+/).map(Number);
  const surface = rgb('--slate-rgb').map((v) => Math.min(255, v + 55));
  particleColors = [rgb('--yellow-rgb'), rgb('--coral-rgb'), rgb('--cream-rgb'), surface]
    .map((c) => (c.length === 3 && c.every(Number.isFinite) ? c : [233, 227, 214]));
}

/** Índice da cor (a cor real é lida na hora de desenhar, para seguir a paleta). */
function pickColor() {
  let r = Math.random();
  for (let i = 0; i < PARTICLE_WEIGHTS.length; i += 1) {
    if ((r -= PARTICLE_WEIGHTS[i]) <= 0) return i;
  }
  return 0;
}

/**
 * Sprite de luz por cor, desenhado uma vez: núcleo quase branco, halo na
 * cor e aura difusa que some nas bordas. Desenhar sprites prontos com
 * mistura aditiva ("lighter") dá o brilho sem custo de gradiente por quadro.
 */
const SPRITE_SIZE = 128;
const sprites = new Map();
function sprite(color) {
  const key = color.join(',');
  if (!sprites.has(key)) {
    const c = document.createElement('canvas');
    c.width = c.height = SPRITE_SIZE;
    const g = c.getContext('2d');
    const half = SPRITE_SIZE / 2;
    const [r, gg, b] = color;
    const core = [r, gg, b].map((v) => Math.round(v + (255 - v) * 0.7)).join(',');
    const grad = g.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `rgba(${core},1)`);
    grad.addColorStop(0.12, `rgba(${core},1)`);
    grad.addColorStop(0.22, `rgba(${key},0.85)`);
    grad.addColorStop(0.42, `rgba(${key},0.32)`);
    grad.addColorStop(0.68, `rgba(${key},0.09)`);
    grad.addColorStop(1, `rgba(${key},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    sprites.set(key, c);
  }
  return sprites.get(key);
}

const rand = (min, max) => min + Math.random() * (max - min);

/**
 * Cada partícula tem tamanho (pequena, média ou grande), direção e
 * velocidade próprias, uma curva lenta na trajetória e, às vezes,
 * pulsação e ciclo de vida (acende, flutua, apaga e renasce em outro lugar).
 * Velocidades em px/s; tamanhos = diâmetro do brilho em px.
 */
function makeParticle(w, h) {
  const roll = Math.random();
  const size = roll < 0.5 ? rand(12, 20) : roll < 0.85 ? rand(22, 38) : rand(42, 70);
  const big = size > 36;
  const angle = Math.random() * Math.PI * 2;
  const speed = big ? rand(4, 12) : rand(8, 30);
  const mortal = Math.random() < 0.45;
  return {
    x: Math.random() * w,
    y: Math.random() * h,
    size,
    color: pickColor(),
    alpha: big ? rand(0.45, 0.7) : rand(0.6, 1),
    angle,
    speed,
    turn: rand(0.15, 0.5) * (Math.random() < 0.5 ? -1 : 1),
    turnFreq: rand(0.05, 0.25),
    phase: Math.random() * Math.PI * 2,
    pulse: Math.random() < 0.5 ? rand(0.8, 2.2) : 0,
    life: mortal ? rand(6, 16) : Infinity,
    age: mortal ? rand(0, 6) : 0,
  };
}

const PARTICLES_KEY = 'pj-particles';

export function initParticles() {
  if (document.getElementById('particles')) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'particles';
  canvas.className = 'particles';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let particles = [];
  let width = 0;
  let height = 0;
  let raf = 0;
  let last = 0;
  let clock = 0;

  const count = () => (smallScreen() ? 38 : 80);

  /** Partículas da página anterior (mesma largura de tela, há poucos segundos). */
  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(PARTICLES_KEY) || 'null');
      if (!saved || saved.w !== window.innerWidth || Date.now() - saved.t > 15000 || saved.list.length !== count()) return null;
      clock = saved.clock || 0;
      // JSON não guarda Infinity: partícula "imortal" volta com life = Infinity.
      return saved.list.map((p) => ({ ...p, life: p.life === null ? Infinity : p.life }));
    } catch {
      return null;
    }
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const widthChanged = window.innerWidth !== width;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // No celular, a barra de endereço some/aparece ao rolar e muda só a ALTURA:
    // as partículas continuam onde estão. Só recria se a LARGURA mudar (girar o aparelho).
    const fresh = () => Array.from({ length: count() }, () => makeParticle(width, height));
    if (!particles.length) particles = restore() || fresh();
    else if (widthChanged) particles = fresh();
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    for (const p of particles) {
      let a = p.alpha;
      let size = p.size;
      if (p.pulse) {
        const k = 0.5 + 0.5 * Math.sin(p.phase + clock * p.pulse);
        a *= 0.45 + 0.55 * k;
        size *= 0.85 + 0.25 * k;
      }
      if (p.life !== Infinity) {
        const fade = 1.6;
        a *= Math.min(1, p.age / fade, (p.life - p.age) / fade);
      }
      if (a <= 0.01) continue;
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(sprite(particleColors[p.color]), p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function step(time) {
    raf = requestAnimationFrame(step);
    const dt = last ? Math.min(0.05, (time - last) / 1000) : 0;
    last = time;
    clock += dt;
    const m = 40;
    for (const p of particles) {
      p.angle += Math.sin(p.phase + clock * p.turnFreq) * p.turn * dt;
      p.x += Math.cos(p.angle) * p.speed * dt;
      p.y += Math.sin(p.angle) * p.speed * dt;
      if (p.x < -m) p.x = width + m;
      else if (p.x > width + m) p.x = -m;
      if (p.y < -m) p.y = height + m;
      else if (p.y > height + m) p.y = -m;
      if (p.life !== Infinity) {
        p.age += dt;
        if (p.age >= p.life) Object.assign(p, makeParticle(width, height), { age: 0 });
      }
    }
    draw();
  }

  function start() {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    if (!motionEnabled()) {
      draw(); // estático
      return;
    }
    if (!document.hidden) raf = requestAnimationFrame(step);
  }

  readParticleColors();
  resize();
  start();
  // Paleta trocada nas Configurações: as partículas mudam de cor na hora.
  document.addEventListener('pj:palette', () => {
    readParticleColors();
    if (!motionEnabled()) draw();
  });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resize(); start(); }, 200);
  });
  // Ao trocar de página, guarda as partículas: a próxima página continua o movimento.
  window.addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem(PARTICLES_KEY, JSON.stringify({ w: width, t: Date.now(), clock, list: particles }));
    } catch { /* armazenamento cheio ou bloqueado: só recomeça */ }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else start();
  });
  motionListeners.add(start);
}

/* ------------------------------------------------------------------ */
/* Transição de abertura do card                                       */
/* ------------------------------------------------------------------ */

const OPEN_DURATION = 140;

function cleanupOpening() {
  document.querySelectorAll('.card-item.is-opening').forEach((el) => el.classList.remove('is-opening'));
}

/**
 * Transição simples: o card selecionado "acende" (cresce e reforça o
 * neon) por um instante; então o link abre normalmente, com o mesmo
 * endereço. A troca de página é suave pelas View Transitions (CSS).
 * Sem movimento, Ctrl/Shift/clique do meio → navegação normal.
 */
export function initCardTransitions(root = document) {
  root.addEventListener('click', (event) => {
    const link = event.target.closest('a.card:not(.card--empty)');
    if (!link || event.defaultPrevented || event.button !== 0
      || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!motionEnabled()) return;
    event.preventDefault();
    link.closest('.card-item').classList.add('is-opening');
    setTimeout(() => { window.location.href = link.href; }, OPEN_DURATION);
  });
  // Voltar pelo histórico (bfcache) não pode mostrar a página esmaecida.
  window.addEventListener('pageshow', (e) => { if (e.persisted) cleanupOpening(); });
}
