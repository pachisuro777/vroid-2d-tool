export type Export2DMode = 'normal' | 'lineart' | 'pixel';

export type ExportAspectPreset = 'viewport' | 'square' | 'portrait' | 'landscape';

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

export interface BoneOffset {
  x: number;
  y: number;
  z: number;
}

export interface PoseOffsets {
  rightUpperArm: BoneOffset;
  rightLowerArm: BoneOffset;
  rightHand: BoneOffset;
  leftUpperArm: BoneOffset;
  leftLowerArm: BoneOffset;
  leftHand: BoneOffset;
  head: BoneOffset;
  neck: BoneOffset;
  spine: BoneOffset;
}

export interface CameraState {
  position: [number, number, number];
  target: [number, number, number];
}

export interface LightingOptions {
  ambientIntensity: number; // 環境光の明るさ (0.4 ~ 1.8)
  dirIntensity: number;     // 主光源の強さ (0.0 ~ 2.2)
  lightAzimuthDeg: number;  // 主光源の水平角度 (-180 ~ 180)
}

export interface Export2DOptions {
  pixelSize: number;                // ドット画の縦解像度 (例: 64 ~ 160)
  colorSteps: number;               // ドット画の減色階調数 (例: 4 ~ 12)
  edgeThreshold: number;            // 線画抽出のしきい値 (低いほど細かい線を拾う)
  aspectPreset: ExportAspectPreset; // 出力比率・解像度プリセット
  backgroundColor: string;          // 'transparent' または '#ffffff' 等のHEX色
  autoTrim: boolean;                // 周囲の透明余白を自動カットするか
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
  armDownDeg: number;
  poseOffsets: PoseOffsets;
  expressionWeights: Record<string, number>;
  lighting: LightingOptions;
  exportOptions: Export2DOptions;
}