/* Configurações: exportar/importar backup, preferência de animações e paleta de cores. */

import { loadData, api, getServerInfo } from './armazenamento.js';
import { escapeHtml, initPage, readFileAsText, toast } from './utilitarios.js';
import { motionPreference, setMotionPreference } from './efeitos.js';
import { initPalette } from './paleta.js';

const exportLink = document.getElementById('backup-export');
const importInput = document.getElementById('backup-file');
const importBtn = document.getElementById('backup-import');
const importInfo = document.getElementById('backup-info');
const modeEl = document.getElementById('mode-info');

let selectedBackup = null;

/** Conferência rápida no navegador; a validação completa é feita no servidor. */
function inspectBackup(text) {
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  if (!backup || backup.format !== 'players-journal-backup') {
    throw new Error('Este arquivo não é um backup do Diário Gamer.');
  }
  if (!backup.data || !Array.isArray(backup.data.games) || !Array.isArray(backup.data.wishlist)) {
    throw new Error('Backup incompleto: faltam os jogos ou a lista de desejos.');
  }
  return backup;
}

async function onFileChosen() {
  selectedBackup = null;
  importBtn.disabled = true;
  importInfo.className = 'backup-info';
  const file = importInput.files[0];
  if (!file) {
    importInfo.textContent = '';
    return;
  }
  try {
    const backup = inspectBackup(await readFileAsText(file));
    selectedBackup = backup;
    const exported = backup.exportedAt ? new Date(backup.exportedAt).toLocaleString('pt-BR') : 'data desconhecida';
    importInfo.innerHTML = `Backup de <strong>${escapeHtml(exported)}</strong>:
      ${backup.data.games.length} jogo(s), ${backup.data.wishlist.length} item(ns) na lista de desejos,
      ${Object.keys(backup.files || backup.covers || {}).length} imagem(ns) (capas e galerias).`;
    importBtn.disabled = false;
  } catch (err) {
    importInfo.classList.add('backup-info--error');
    importInfo.textContent = `${err.message} Nada foi alterado.`;
  }
}

async function onImport() {
  if (!selectedBackup) return;
  const ok = window.confirm('Restaurar este backup vai SUBSTITUIR todos os jogos, a lista de desejos e as capas atuais. '
    + 'Uma cópia de segurança do estado atual será salva em data/backups. Continuar?');
  if (!ok) return;
  importBtn.disabled = true;
  importBtn.textContent = 'Restaurando…';
  try {
    const result = await api.restoreBackup(selectedBackup);
    let message = `Backup restaurado: ${result.games} jogo(s), ${result.wishlist} na lista de desejos, ${result.covers} imagem(ns).`;
    if (result.warnings && result.warnings.length) message += ` Avisos: ${result.warnings.join(' ')}`;
    importInfo.className = 'backup-info backup-info--ok';
    importInfo.textContent = message;
    toast('Backup restaurado.');
    importInput.value = '';
    selectedBackup = null;
  } catch (err) {
    importInfo.className = 'backup-info backup-info--error';
    importInfo.textContent = `${err.message} Nada foi alterado.`;
    importBtn.disabled = false;
  } finally {
    importBtn.textContent = 'Importar backup';
  }
}

function initMotionToggle() {
  const toggle = document.getElementById('motion-toggle');
  const hint = document.getElementById('motion-hint');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  toggle.checked = motionPreference() === 'on';
  hint.textContent = reduced
    ? 'Seu sistema pede movimento reduzido; por isso as animações ficam desligadas mesmo com esta opção marcada.'
    : 'Desligue para um fundo estático e navegação sem animação. A preferência fica salva neste navegador.';
  toggle.addEventListener('change', () => {
    setMotionPreference(toggle.checked ? 'on' : 'off');
    toast(toggle.checked ? 'Animações ligadas.' : 'Animações desligadas.');
  });
}

async function main() {
  initPage();
  initMotionToggle();
  initPalette();
  let data;
  try {
    data = await loadData();
  } catch (err) {
    modeEl.textContent = err.message;
    return;
  }
  const info = getServerInfo() || {};
  if (info.backend === 'github') {
    // No GitHub, o repositório é o backup: cada alteração vira um commit no histórico.
    document.querySelector('[aria-labelledby="backup-titulo"]').style.display = 'none';
    modeEl.textContent = data.mode === 'local'
      ? `Modo dono, gravando no GitHub (${info.repo}). O repositório é o seu backup: cada alteração fica no histórico. Para baixar tudo, use Code → Download ZIP no GitHub.`
      : 'Paleta e animações valem só para este navegador.';
  } else if (data.mode === 'local') {
    modeEl.textContent = 'Modo dono: as alterações são gravadas no servidor (jogos e imagens).';
    exportLink.href = api.backupUrl;
    importInput.addEventListener('change', onFileChosen);
    importBtn.addEventListener('click', onImport);
  } else {
    modeEl.textContent = 'Paleta e animações valem só para este navegador.';
  }
}

main();
