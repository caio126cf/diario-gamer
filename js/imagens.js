/*
 * Compressão automática das imagens, feita no navegador antes de enviar.
 *
 * Mantém a resolução original (só reduz fotos enormes, acima de 4096 px no
 * lado maior, que os navegadores de celular não conseguem processar) e grava
 * em WebP de alta qualidade. No Safari, que não gera WebP, sai JPEG de alta
 * qualidade. Se a versão comprimida ficar maior que o arquivo original, o
 * original é mantido.
 */

/** Maior lado aceito sem reduzir (limite seguro de canvas em celulares). */
export const MAX_SIDE = 4096;
/** Qualidade do WebP/JPEG (0 a 1). */
export const QUALITY = 0.9;
/** Tamanho máximo do arquivo escolhido (antes de comprimir). */
export const MAX_INPUT_BYTES = 40 * 1024 * 1024;
/** Tamanho máximo depois de comprimir (o mesmo limite do servidor). */
export const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

function readAsDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível abrir a imagem.'));
    img.src = url;
  });
}

function canvasToBlob(canvas, type) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

/** Tamanho final: igual ao original, ou reduzido proporcionalmente até MAX_SIDE. */
export function targetSize(width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Lê o arquivo escolhido e devolve um data URL já comprimido
 * (WebP, ou JPEG no Safari), pronto para enviar.
 */
export async function prepareImage(file) {
  if (file.size > MAX_INPUT_BYTES) throw new Error('A imagem deve ter no máximo 40 MB.');
  const url = URL.createObjectURL(file);
  let img;
  try {
    img = await loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const { width, height } = targetSize(img.naturalWidth, img.naturalHeight);
  const resized = width !== img.naturalWidth || height !== img.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  // PNG com transparência: fundo da cor do site, porque JPEG não tem transparência.
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--graphite').trim() || '#20252b';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let blob = await canvasToBlob(canvas, 'image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg');
  // Comprimir não pode piorar: sem redução, se ficou maior, fica o original.
  if (!blob || (!resized && blob.size >= file.size)) blob = file;
  if (blob.size > MAX_OUTPUT_BYTES) throw new Error('Mesmo comprimida, a imagem passou de 10 MB.');
  return readAsDataURL(blob);
}
