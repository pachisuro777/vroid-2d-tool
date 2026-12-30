import * as THREE from 'three';
import type { Export2DMode, Export2DOptions, ExportAspectPreset } from '../types/character';

const ASPECT_DIMENSIONS: Record<Exclude<ExportAspectPreset, 'viewport'>, { width: number; height: number }> = {
  square: { width: 1024, height: 1024 },
  portrait: { width: 1080, height: 1920 },
  landscape: { width: 1920, height: 1080 },
};

/**
 * 透明余白を検出し、指定パディングを残して自動トリミングする
 */
function trimTransparentCanvas(source: HTMLCanvasElement, padding: number, isPixelArt: boolean): HTMLCanvasElement {
  const ctx = source.getContext('2d');
  if (!ctx) return source;

  const { width, height } = source;
  const { data } = ctx.getImageData(0, 0, width, height);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  // 完全に透明な場合はそのまま返す
  if (maxX < minX || maxY < minY) return source;

  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + padding * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + padding * 2);

  const trimmed = document.createElement('canvas');
  trimmed.width = cropW;
  trimmed.height = cropH;
  const tCtx = trimmed.getContext('2d');
  if (!tCtx) return source;

  tCtx.imageSmoothingEnabled = !isPixelArt;
  tCtx.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return trimmed;
}

/**
 * 線画抽出（Sobelフィルタによるエッジ検出・背景透過維持）
 */
function applyLineartFilter(source: HTMLCanvasElement, threshold: number): HTMLCanvasElement {
  const { width, height } = source;
  const srcCtx = source.getContext('2d');
  if (!srcCtx) return source;

  const srcData = srcCtx.getImageData(0, 0, width, height).data;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return source;

  const outImg = outCtx.createImageData(width, height);
  const out = outImg.data;

  const luma = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    const a = srcData[idx + 3] / 255;
    luma[i] = (0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2]) * a;
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const alpha = srcData[i * 4 + 3];
      if (alpha < 10) continue;

      const tl = luma[(y - 1) * width + (x - 1)];
      const tc = luma[(y - 1) * width + x];
      const tr = luma[(y - 1) * width + (x + 1)];
      const ml = luma[y * width + (x - 1)];
      const mr = luma[y * width + (x + 1)];
      const bl = luma[(y + 1) * width + (x - 1)];
      const bc = luma[(y + 1) * width + x];
      const br = luma[(y + 1) * width + (x + 1)];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.sqrt(gx * gx + gy * gy);

      // 外周（アルファ境界）も線として拾う
      const aL = srcData[(y * width + (x - 1)) * 4 + 3];
      const aR = srcData[(y * width + (x + 1)) * 4 + 3];
      const aT = srcData[((y - 1) * width + x) * 4 + 3];
      const aB = srcData[((y + 1) * width + x) * 4 + 3];
      const isSilhouette = aL < 20 || aR < 20 || aT < 20 || aB < 20;

      if (mag > threshold || isSilhouette) {
        const idx = i * 4;
        out[idx] = 24;
        out[idx + 1] = 24;
        out[idx + 2] = 32;
        out[idx + 3] = 255;
      }
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * ドット絵変換（縮小→減色→ニアレストネイバー拡大）
 */
function applyPixelFilter(source: HTMLCanvasElement, pixelHeight: number, colorSteps: number): HTMLCanvasElement {
  const { width, height } = source;
  const smallH = Math.max(16, Math.min(height, pixelHeight));
  const smallW = Math.max(16, Math.round((width / height) * smallH));

  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = smallW;
  smallCanvas.height = smallH;
  const sCtx = smallCanvas.getContext('2d');
  if (!sCtx) return source;

  sCtx.imageSmoothingEnabled = false;
  sCtx.drawImage(source, 0, 0, smallW, smallH);

  const img = sCtx.getImageData(0, 0, smallW, smallH);
  const data = img.data;
  const step = 255 / Math.max(1, colorSteps - 1);

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) {
      data[i + 3] = 0;
      continue;
    }
    data[i] = Math.round(data[i] / step) * step;
    data[i + 1] = Math.round(data[i + 1] / step) * step;
    data[i + 2] = Math.round(data[i + 2] / step) * step;
    data[i + 3] = 255;
  }
  sCtx.putImageData(img, 0, 0);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return smallCanvas;

  outCtx.imageSmoothingEnabled = false;
  outCtx.drawImage(smallCanvas, 0, 0, width, height);
  return outCanvas;
}

/**
 * 指定された背景色を最終キャンバスへ合成する
 */
function compositeBackground(source: HTMLCanvasElement, backgroundColor: string, isPixelArt: boolean): HTMLCanvasElement {
  if (!backgroundColor || backgroundColor === 'transparent') {
    return source;
  }
  const out = document.createElement('canvas');
  out.width = source.width;
  out.height = source.height;
  const ctx = out.getContext('2d');
  if (!ctx) return source;

  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = !isPixelArt;
  ctx.drawImage(source, 0, 0);
  return out;
}

/**
 * 3Dシーンを2D画像（PNG DataURL）として書き出す
 */
export function renderTo2DDataURL(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  mode: Export2DMode,
  options: Export2DOptions
): string {
  const prevBackground = scene.background;
  const prevClearAlpha = renderer.getClearAlpha();
  const prevPixelRatio = renderer.getPixelRatio();
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  const prevAspect = camera.aspect;

  const targetDim =
    options.aspectPreset === 'viewport'
      ? { width: Math.max(1, Math.round(prevSize.x)), height: Math.max(1, Math.round(prevSize.y)) }
      : ASPECT_DIMENSIONS[options.aspectPreset];

  try {
    // 1. 透過背景＋指定解像度で一時レンダリング
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(1);
    renderer.setSize(targetDim.width, targetDim.height, false);
    camera.aspect = targetDim.width / targetDim.height;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);

    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = targetDim.width;
    baseCanvas.height = targetDim.height;
    const baseCtx = baseCanvas.getContext('2d');
    if (baseCtx) {
      baseCtx.drawImage(renderer.domElement, 0, 0, targetDim.width, targetDim.height);
    }

    // 2. フィルタ処理（背景透過の状態で実行）
    let processed: HTMLCanvasElement = baseCanvas;
    if (mode === 'lineart') {
      processed = applyLineartFilter(baseCanvas, options.edgeThreshold);
    } else if (mode === 'pixel') {
      processed = applyPixelFilter(baseCanvas, options.pixelSize, options.colorSteps);
    }

    // 3. 自動トリミング（任意）
    if (options.autoTrim) {
      processed = trimTransparentCanvas(processed, 20, mode === 'pixel');
    }

    // 4. 背景色合成（透過以外が指定された場合）
    const finalCanvas = compositeBackground(processed, options.backgroundColor, mode === 'pixel');
    return finalCanvas.toDataURL('image/png');
  } finally {
    // ビューポートの状態を確実に復元
    scene.background = prevBackground;
    renderer.setClearAlpha(prevClearAlpha);
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
}