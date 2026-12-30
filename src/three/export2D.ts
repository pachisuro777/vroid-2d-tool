import * as THREE from 'three';
import type { Export2DMode, Export2DOptions } from '../types/character';

/**
 * 現在のシーンを透過PNGとして2D変換出力する
 */
export function renderTo2DDataURL(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  mode: Export2DMode,
  options: Export2DOptions
): string {
  const { pixelSize, colorSteps, edgeThreshold } = options;

  const prevBackground = scene.background;
  const prevClearAlpha = renderer.getClearAlpha();

  // 背景を透過にして通常レンダリング（MToonや透過テクスチャをそのまま活かす）
  scene.background = null;
  renderer.setClearAlpha(0);

  let dataURL = '';

  try {
    renderer.render(scene, camera);

    if (mode === 'normal') {
      dataURL = renderer.domElement.toDataURL('image/png');
    } else if (mode === 'lineart') {
      dataURL = extractLuminanceLineArt(renderer.domElement, edgeThreshold);
    } else if (mode === 'pixel') {
      dataURL = pixelateCanvas(renderer.domElement, pixelSize, colorSteps);
    }
  } finally {
    scene.background = prevBackground;
    renderer.setClearAlpha(prevClearAlpha);
    renderer.render(scene, camera);
  }

  return dataURL;
}

/**
 * 通常レンダリング結果の「輝度」と「アルファ輪郭」からSobelエッジを抽出
 * （MeshNormalMaterialを使わないため、まつ毛や髪の透過板ポリゴン枠が出ない）
 */
function extractLuminanceLineArt(source: HTMLCanvasElement, threshold: number): string {
  const w = source.width;
  const h = source.height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0);

  const src = ctx.getImageData(0, 0, w, h).data;
  const outImg = ctx.createImageData(w, h);
  const dst = outImg.data;

  // 輝度とアルファを事前配列化（計算高速化）
  const luma = new Float32Array(w * h);
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const a = src[p + 3];
    alpha[i] = a;
    // 透過領域は輝度0扱いにして背景境界を明確化
    luma[i] = a > 16 ? 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2] : 0;
  }

  const sobelAt = (arr: Float32Array, x: number, y: number): number => {
    const tl = arr[(y - 1) * w + (x - 1)];
    const tc = arr[(y - 1) * w + x];
    const tr = arr[(y - 1) * w + (x + 1)];
    const ml = arr[y * w + (x - 1)];
    const mr = arr[y * w + (x + 1)];
    const bl = arr[(y + 1) * w + (x - 1)];
    const bc = arr[(y + 1) * w + x];
    const br = arr[(y + 1) * w + (x + 1)];

    const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
    const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
    return Math.sqrt(gx * gx + gy * gy);
  };

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const alphaGrad = sobelAt(alpha, x, y);
      const lumaGrad = alpha[idx] > 16 ? sobelAt(luma, x, y) : 0;
      const strength = Math.max(lumaGrad, alphaGrad * 0.65);

      const p = idx * 4;
      if (strength > threshold) {
        // 強さに応じて線の濃さ（アンチエイリアス風アルファ）を滑らかに制御
        const lineAlpha = Math.min(255, Math.round(((strength - threshold) / (threshold * 0.8 + 1)) * 255));
        dst[p] = 24;
        dst[p + 1] = 24;
        dst[p + 2] = 30;
        dst[p + 3] = Math.max(120, lineAlpha);
      } else {
        dst[p + 3] = 0;
      }
    }
  }

  ctx.putImageData(outImg, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * 低解像度化・減色（量子化）・アルファ2値化・1pxアウトラインでドット画を生成
 */
function pixelateCanvas(source: HTMLCanvasElement, targetHeight: number, colorSteps: number): string {
  const aspect = source.width / source.height;
  const smallH = Math.max(32, Math.round(targetHeight));
  const smallW = Math.max(1, Math.round(smallH * aspect));

  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = smallW;
  smallCanvas.height = smallH;
  const sCtx = smallCanvas.getContext('2d')!;
  sCtx.imageSmoothingEnabled = false;
  sCtx.drawImage(source, 0, 0, smallW, smallH);

  const img = sCtx.getImageData(0, 0, smallW, smallH);
  const data = img.data;
  const step = 255 / Math.max(1, colorSteps - 1);

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) {
      data[i + 3] = 0;
    } else {
      data[i] = Math.round(data[i] / step) * step;
      data[i + 1] = Math.round(data[i + 1] / step) * step;
      data[i + 2] = Math.round(data[i + 2] / step) * step;
      data[i + 3] = 255;
    }
  }

  // 1pxの外周アウトライン描画
  const copy = new Uint8ClampedArray(data);
  for (let y = 1; y < smallH - 1; y++) {
    for (let x = 1; x < smallW - 1; x++) {
      const idx = (y * smallW + x) * 4;
      if (copy[idx + 3] === 0) {
        const hasOpaqueNeighbor =
          copy[((y - 1) * smallW + x) * 4 + 3] > 0 ||
          copy[((y + 1) * smallW + x) * 4 + 3] > 0 ||
          copy[(y * smallW + (x - 1)) * 4 + 3] > 0 ||
          copy[(y * smallW + (x + 1)) * 4 + 3] > 0;
        if (hasOpaqueNeighbor) {
          data[idx] = 24;
          data[idx + 1] = 24;
          data[idx + 2] = 32;
          data[idx + 3] = 255;
        }
      }
    }
  }

  sCtx.putImageData(img, 0, 0);

  // 保存・視認性用に4倍ニアレストネイバー拡大
  const outCanvas = document.createElement('canvas');
  outCanvas.width = smallW * 4;
  outCanvas.height = smallH * 4;
  const oCtx = outCanvas.getContext('2d')!;
  oCtx.imageSmoothingEnabled = false;
  oCtx.drawImage(smallCanvas, 0, 0, outCanvas.width, outCanvas.height);

  return outCanvas.toDataURL('image/png');
}