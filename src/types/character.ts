export type Export2DMode = 'normal' | 'lineart' | 'pixel';

export type PosePresetId =
  | 'relaxed'
  | 'walk'
  | 'wave'
  | 'armsCrossed'
  | 'handsOnHips'
  | 'guts'
  | 'bow'
  | 'lookBack'
  | 'peace'
  | 'tpose';

export interface Export2DOptions {
  pixelSize: number;     // ドット画の縦解像度 (例: 64 ~ 160)
  colorSteps: number;    // ドット画の減色階調数 (例: 4 ~ 12)
  edgeThreshold: number; // 線画抽出のしきい値 (低いほど細かい線を拾う)
}

export interface ModelMetadata {
  fileName: string;
  isVrm: boolean;
  meshCount: number;
  boneCount: number;
  expressionNames: string[];
  morphNames: string[];
}

export interface ViewerParams {
  showSkeleton: boolean;
  posePreset: PosePresetId;
  armDownDeg: number; // 腕の下げ角度の微調整 (20 ~ 82度)
  expressionWeights: Record<string, number>;
  exportOptions: Export2DOptions;
}