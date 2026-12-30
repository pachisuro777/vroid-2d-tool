import React, { useEffect, useRef, useState } from 'react';
import { CharacterEngine } from './three/CharacterEngine';
import type {
  BoneOffset,
  Export2DMode,
  ModelMetadata,
  PoseOffsets,
  PosePresetId,
  ViewerParams,
} from './types/character';

const STORAGE_KEY = 'vroid-2d-tool:saved-poses:v1';

const EXPRESSION_LABELS: Record<string, string> = {
  happy: '笑顔',
  angry: '怒り',
  sad: '悲しみ',
  relaxed: 'リラックス',
  surprised: '驚き',
  neutral: '無表情',
  blink: 'まばたき（両目）',
  blinkLeft: 'ウインク（左目）',
  blinkRight: 'ウインク（右目）',
  aa: '口：あ',
  ih: '口：い',
  ou: '口：う',
  ee: '口：え',
  oh: '口：お',
};

const VALID_POSE_PRESETS: readonly PosePresetId[] = [
  'relaxed',
  'walk',
  'wave',
  'armsCrossed',
  'handsOnHips',
  'guts',
  'bow',
  'lookBack',
  'peace',
  'tpose',
];

interface ExpressionPreset {
  id: string;
  label: string;
  weights: Record<string, number>;
}

const EXPRESSION_PRESETS: ExpressionPreset[] = [
  { id: 'neutral', label: '通常', weights: {} },
  { id: 'smile', label: '笑顔', weights: { happy: 0.85 } },
  { id: 'winkSmile', label: 'ウインク笑顔', weights: { happy: 0.75, blinkLeft: 1.0, aa: 0.25 } },
  { id: 'relaxed', label: 'ほほえみ', weights: { relaxed: 0.8 } },
  { id: 'surprised', label: '驚き', weights: { surprised: 0.9, oh: 0.5 } },
  { id: 'angry', label: '怒り', weights: { angry: 0.9 } },
  { id: 'sad', label: '悲しみ', weights: { sad: 0.85 } },
  { id: 'troubled', label: '困り笑い', weights: { happy: 0.45, sad: 0.5 } },
  { id: 'shout', label: '叫び顔', weights: { angry: 0.75, surprised: 0.4, aa: 1.0 } },
];

interface PoseSnapshot {
  posePreset: PosePresetId;
  armDownDeg: number;
  poseOffsets: PoseOffsets;
  expressionWeights: Record<string, number>;
  exportOptions: {
    pixelSize: number;
    colorSteps: number;
    edgeThreshold: number;
  };
}

interface SavedMyPose {
  id: string;
  name: string;
  savedAt: string;
  data: PoseSnapshot;
}

interface SingleSettingsJson extends PoseSnapshot {
  app: 'vroid-2d-tool';
  schemaVersion: 1;
  type: 'single';
  savedAt: string;
}

interface BundleSettingsJson {
  app: 'vroid-2d-tool';
  schemaVersion: 1;
  type: 'bundle';
  savedAt: string;
  items: SavedMyPose[];
}

function createZeroPoseOffsets(): PoseOffsets {
  return {
    rightUpperArm: { x: 0, y: 0, z: 0 },
    rightLowerArm: { x: 0, y: 0, z: 0 },
    rightHand: { x: 0, y: 0, z: 0 },
    leftUpperArm: { x: 0, y: 0, z: 0 },
    leftLowerArm: { x: 0, y: 0, z: 0 },
    leftHand: { x: 0, y: 0, z: 0 },
    head: { x: 0, y: 0, z: 0 },
    neck: { x: 0, y: 0, z: 0 },
    spine: { x: 0, y: 0, z: 0 },
  };
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function parseBoneOffset(raw: unknown, min: number, max: number): BoneOffset {
  if (!raw || typeof raw !== 'object') return { x: 0, y: 0, z: 0 };
  const obj = raw as Record<string, unknown>;
  return {
    x: Math.round(clampNumber(obj.x, min, max, 0)),
    y: Math.round(clampNumber(obj.y, min, max, 0)),
    z: Math.round(clampNumber(obj.z, min, max, 0)),
  };
}

function parsePoseSnapshot(raw: unknown, fallback: PoseSnapshot): PoseSnapshot {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const posePreset: PosePresetId =
    typeof data.posePreset === 'string' &&
    (VALID_POSE_PRESETS as readonly string[]).includes(data.posePreset)
      ? (data.posePreset as PosePresetId)
      : fallback.posePreset;

  const armDownDeg = Math.round(clampNumber(data.armDownDeg, 20, 82, fallback.armDownDeg));

  const rawOffsets = (data.poseOffsets && typeof data.poseOffsets === 'object'
    ? data.poseOffsets
    : {}) as Record<string, unknown>;

  const poseOffsets: PoseOffsets = {
    rightUpperArm: parseBoneOffset(rawOffsets.rightUpperArm, -90, 90),
    rightLowerArm: parseBoneOffset(rawOffsets.rightLowerArm, -90, 90),
    rightHand: parseBoneOffset(rawOffsets.rightHand, -90, 90),
    leftUpperArm: parseBoneOffset(rawOffsets.leftUpperArm, -90, 90),
    leftLowerArm: parseBoneOffset(rawOffsets.leftLowerArm, -90, 90),
    leftHand: parseBoneOffset(rawOffsets.leftHand, -90, 90),
    head: parseBoneOffset(rawOffsets.head, -45, 45),
    neck: parseBoneOffset(rawOffsets.neck, -45, 45),
    spine: parseBoneOffset(rawOffsets.spine, -45, 45),
  };

  const rawExpressions = (data.expressionWeights && typeof data.expressionWeights === 'object'
    ? data.expressionWeights
    : {}) as Record<string, unknown>;
  const expressionWeights: Record<string, number> = {};
  for (const [key, val] of Object.entries(rawExpressions)) {
    expressionWeights[key] = clampNumber(val, 0, 1, 0);
  }

  const rawExport = (data.exportOptions && typeof data.exportOptions === 'object'
    ? data.exportOptions
    : {}) as Record<string, unknown>;
  const exportOptions = {
    pixelSize: Math.round(clampNumber(rawExport.pixelSize, 32, 256, fallback.exportOptions.pixelSize)),
    colorSteps: Math.round(clampNumber(rawExport.colorSteps, 2, 32, fallback.exportOptions.colorSteps)),
    edgeThreshold: Math.round(clampNumber(rawExport.edgeThreshold, 15, 90, fallback.exportOptions.edgeThreshold)),
  };

  return {
    posePreset,
    armDownDeg,
    poseOffsets,
    expressionWeights,
    exportOptions,
  };
}

function loadMyPosesFromStorage(): SavedMyPose[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const fallbackSnapshot: PoseSnapshot = {
      posePreset: 'relaxed',
      armDownDeg: 68,
      poseOffsets: createZeroPoseOffsets(),
      expressionWeights: {},
      exportOptions: { pixelSize: 96, colorSteps: 8, edgeThreshold: 38 },
    };

    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `pose_${Date.now()}_${idx}`,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `マイポーズ ${idx + 1}`,
        savedAt: typeof item.savedAt === 'string' ? item.savedAt : new Date().toISOString(),
        data: parsePoseSnapshot(item.data, fallbackSnapshot),
      }));
  } catch {
    return [];
  }
}

function downloadJsonFile(data: unknown, fileName: string): void {
  const jsonText = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

function getExpressionLabel(name: string): string {
  return EXPRESSION_LABELS[name] ?? name;
}

const BODY_AXIS_LABELS: Record<keyof BoneOffset, string> = {
  x: 'X軸（うなずき・前傾）',
  y: 'Y軸（左右向き・ひねり）',
  z: 'Z軸（横傾き）',
};

export function App() {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CharacterEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const [metadata, setMetadata] = useState<ModelMetadata | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('まずはキャラクターの .vrm ファイルを入れてください');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preview2D, setPreview2D] = useState<string | null>(null);
  const [activeExprPreset, setActiveExprPreset] = useState<string>('neutral');
  const [editPartTab, setEditPartTab] = useState<'right' | 'left' | 'body'>('right');

  // ブラウザ内マイポーズ管理
  const [myPoses, setMyPoses] = useState<SavedMyPose[]>(() => loadMyPosesFromStorage());
  const [myPoseNameInput, setMyPoseNameInput] = useState<string>('');
  const [activeMyPoseId, setActiveMyPoseId] = useState<string | null>(null);
  const [editingPoseId, setEditingPoseId] = useState<string | null>(null);
  const [editingPoseName, setEditingPoseName] = useState<string>('');

  const [params, setParams] = useState<ViewerParams>({
    showSkeleton: false,
    posePreset: 'relaxed',
    armDownDeg: 68,
    poseOffsets: createZeroPoseOffsets(),
    expressionWeights: {},
    exportOptions: {
      pixelSize: 96,
      colorSteps: 8,
      edgeThreshold: 38,
    },
  });

  useEffect(() => {
    if (!viewportRef.current) return;
    const engine = new CharacterEngine(viewportRef.current);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.applyParams(params);
  }, [params]);

  const persistMyPoses = (nextList: SavedMyPose[]): boolean => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextList));
      setMyPoses(nextList);
      return true;
    } catch (err) {
      console.error('localStorage Save Error:', err);
      setErrorMessage('ブラウザ内への保存に失敗しました（シークレットモードや容量制限の可能性があります）。JSON保存をご利用ください。');
      return false;
    }
  };

  const buildCurrentSnapshot = (): PoseSnapshot => ({
    posePreset: params.posePreset,
    armDownDeg: params.armDownDeg,
    poseOffsets: params.poseOffsets,
    expressionWeights: params.expressionWeights,
    exportOptions: params.exportOptions,
  });

  const applySnapshotToCurrentModel = (snapshot: PoseSnapshot, label: string, poseId?: string) => {
    if (!metadata) {
      setErrorMessage('先にキャラクターの .vrm ファイルを読み込んでから設定を適用してください。');
      return;
    }
    const nextExpressionWeights: Record<string, number> = {};
    metadata.expressionNames.forEach((name) => {
      nextExpressionWeights[name] = clampNumber(snapshot.expressionWeights[name], 0, 1, 0);
    });

    setActiveExprPreset('custom');
    setActiveMyPoseId(poseId ?? null);
    setParams((prev) => ({
      ...prev,
      posePreset: snapshot.posePreset,
      armDownDeg: snapshot.armDownDeg,
      poseOffsets: snapshot.poseOffsets,
      expressionWeights: nextExpressionWeights,
      exportOptions: snapshot.exportOptions,
    }));
    setStatusMessage(`設定を適用しました：${label}`);
  };

  const loadFile = async (file: File) => {
    if (!engineRef.current) return;
    setErrorMessage(null);

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.vroid')) {
      setErrorMessage(
        '「.vroid」はVRoid Studioの編集用ファイルのため読み込めません。VRoid Studio右上の「VRMエクスポート」から書き出した「.vrm」ファイルを選んでください。'
      );
      return;
    }

    if (!lowerName.endsWith('.vrm') && !lowerName.endsWith('.glb') && !lowerName.endsWith('.gltf')) {
      setErrorMessage('対応していないファイル形式です。「.vrm」ファイルを選んでください。');
      return;
    }

    try {
      setStatusMessage('読み込み中...');
      const meta = await engineRef.current.loadFromFile(file);
      setMetadata(meta);

      const initialExpressions: Record<string, number> = {};
      meta.expressionNames.forEach((name) => {
        initialExpressions[name] = 0;
      });

      setActiveExprPreset('neutral');
      setActiveMyPoseId(null);
      setParams((prev) => ({
        ...prev,
        posePreset: 'relaxed',
        poseOffsets: createZeroPoseOffsets(),
        expressionWeights: initialExpressions,
      }));
      setStatusMessage(`読み込み完了：${meta.fileName}`);
    } catch (err) {
      console.error('VRM Load Error:', err);
      const detail = err instanceof Error ? err.message : String(err);
      setErrorMessage(
        `ファイルの読み込みに失敗しました。正しい .vrm ファイルか確認してください。（詳細: ${detail}）`
      );
    }
  };

  /** ブラウザ内（localStorage）にマイポーズを新規保存 */
  const handleSaveMyPose = () => {
    if (!metadata) return;
    setErrorMessage(null);

    const trimmedName = myPoseNameInput.trim() || `マイポーズ ${myPoses.length + 1}`;
    const newItem: SavedMyPose = {
      id: `pose_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      savedAt: new Date().toISOString(),
      data: buildCurrentSnapshot(),
    };

    const nextList = [newItem, ...myPoses];
    if (persistMyPoses(nextList)) {
      setMyPoseNameInput('');
      setActiveMyPoseId(newItem.id);
      setStatusMessage(`マイポーズ「${trimmedName}」をブラウザに保存しました`);
    }
  };

  /** 登録済みマイポーズを現在の調整内容で上書き保存 */
  const handleOverwriteMyPose = (item: SavedMyPose) => {
    if (!metadata) return;
    setErrorMessage(null);

    const confirmed = window.confirm(
      `マイポーズ「${item.name}」を現在のポーズ・細かい設定・表情で上書き保存しますか？`
    );
    if (!confirmed) return;

    const nextList = myPoses.map((p) =>
      p.id === item.id
        ? {
            ...p,
            savedAt: new Date().toISOString(),
            data: buildCurrentSnapshot(),
          }
        : p
    );

    if (persistMyPoses(nextList)) {
      setActiveMyPoseId(item.id);
      setStatusMessage(`マイポーズ「${item.name}」を現在の設定で上書き保存しました`);
    }
  };

  /** マイポーズの名前変更を開始 */
  const handleStartRenameMyPose = (item: SavedMyPose) => {
    setErrorMessage(null);
    setEditingPoseId(item.id);
    setEditingPoseName(item.name);
  };

  /** マイポーズの名前変更を確定 */
  const handleCommitRenameMyPose = (id: string) => {
    setErrorMessage(null);
    const trimmed = editingPoseName.trim();
    if (!trimmed) {
      setErrorMessage('ポーズ名を入力してください。');
      return;
    }

    const nextList = myPoses.map((p) => (p.id === id ? { ...p, name: trimmed } : p));
    if (persistMyPoses(nextList)) {
      setEditingPoseId(null);
      setEditingPoseName('');
      setStatusMessage(`マイポーズ名を「${trimmed}」に変更しました`);
    }
  };

  /** マイポーズの名前変更をキャンセル */
  const handleCancelRenameMyPose = () => {
    setEditingPoseId(null);
    setEditingPoseName('');
  };

  /** ブラウザ内からマイポーズを削除 */
  const handleDeleteMyPose = (id: string, name: string) => {
    setErrorMessage(null);
    const nextList = myPoses.filter((item) => item.id !== id);
    if (persistMyPoses(nextList)) {
      if (activeMyPoseId === id) setActiveMyPoseId(null);
      if (editingPoseId === id) handleCancelRenameMyPose();
      setStatusMessage(`マイポーズ「${name}」を削除しました`);
    }
  };

  /** 現在の設定1件をJSONファイルとして保存 */
  const handleSaveSingleJson = () => {
    if (!metadata) return;
    setErrorMessage(null);

    const payload: SingleSettingsJson = {
      app: 'vroid-2d-tool',
      schemaVersion: 1,
      type: 'single',
      savedAt: new Date().toISOString(),
      ...buildCurrentSnapshot(),
    };

    downloadJsonFile(payload, `vroid_pose_single_${Date.now()}.json`);
    setStatusMessage('現在の設定（1件）をJSONファイルに保存しました');
  };

  /** マイポーズ一覧まるごとをJSONファイルとしてバックアップ保存 */
  const handleSaveBundleJson = () => {
    setErrorMessage(null);
    if (myPoses.length === 0) {
      setErrorMessage('バックアップするマイポーズがまだ登録されていません。');
      return;
    }

    const payload: BundleSettingsJson = {
      app: 'vroid-2d-tool',
      schemaVersion: 1,
      type: 'bundle',
      savedAt: new Date().toISOString(),
      items: myPoses,
    };

    downloadJsonFile(payload, `vroid_my_poses_backup_${Date.now()}.json`);
    setStatusMessage(`マイポーズ一覧（${myPoses.length}件）をJSONにバックアップ保存しました`);
  };

  /** JSONファイルを自動判別して読み込み（1件適用 or 一覧マージ復元） */
  const loadSettingsJsonFile = async (file: File) => {
    setErrorMessage(null);

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('設定ファイルの構造が正しくありません。');
      }

      const data = parsed as Record<string, unknown>;
      if (data.app && data.app !== 'vroid-2d-tool') {
        throw new Error('このツールで保存された設定ファイルではありません。');
      }

      const fallbackSnapshot: PoseSnapshot = {
        posePreset: params.posePreset,
        armDownDeg: params.armDownDeg,
        poseOffsets: createZeroPoseOffsets(),
        expressionWeights: {},
        exportOptions: params.exportOptions,
      };

      if (data.type === 'bundle' || Array.isArray(data.items)) {
        const rawItems = Array.isArray(data.items) ? data.items : [];
        const existingIds = new Set(myPoses.map((p) => p.id));
        const imported: SavedMyPose[] = [];
        let skippedCount = 0;

        rawItems.forEach((item, idx) => {
          if (!item || typeof item !== 'object') return;
          const obj = item as Record<string, unknown>;
          const id = typeof obj.id === 'string' && obj.id ? obj.id : `imp_${Date.now()}_${idx}`;
          if (existingIds.has(id)) {
            skippedCount++;
            return;
          }
          existingIds.add(id);
          imported.push({
            id,
            name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `復元ポーズ ${idx + 1}`,
            savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
            data: parsePoseSnapshot(obj.data, fallbackSnapshot),
          });
        });

        const merged = [...imported, ...myPoses];
        if (persistMyPoses(merged)) {
          const skipText = skippedCount > 0 ? `（重複スキップ: ${skippedCount}件）` : '';
          setStatusMessage(`マイポーズを ${imported.length}件 復元しました${skipText}`);
        }
        return;
      }

      const snapshot = parsePoseSnapshot(data, fallbackSnapshot);
      applySnapshotToCurrentModel(snapshot, file.name);
    } catch (err) {
      console.error('JSON Load Error:', err);
      const detail = err instanceof Error ? err.message : String(err);
      setErrorMessage(`設定ファイル（.json）の読み込みに失敗しました。（詳細: ${detail}）`);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
    e.target.value = '';
  };

  const handleJsonFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadSettingsJsonFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.json')) {
      loadSettingsJsonFile(file);
    } else {
      loadFile(file);
    }
  };

  const handleExport2D = (mode: Export2DMode) => {
    if (!engineRef.current || !metadata) return;
    const dataURL = engineRef.current.export2D(mode, params.exportOptions);
    setPreview2D(dataURL);

    const labelMap: Record<Export2DMode, string> = {
      normal: 'illust',
      lineart: 'lineart',
      pixel: 'dot',
    };

    const a = document.createElement('a');
    a.href = dataURL;
    a.download = `character_${labelMap[mode]}_${Date.now()}.png`;
    a.click();
    setStatusMessage('画像を「ダウンロード」フォルダに保存しました');
  };

  const applyExpressionPreset = (preset: ExpressionPreset) => {
    if (!metadata) return;
    const nextWeights: Record<string, number> = {};
    metadata.expressionNames.forEach((name) => {
      nextWeights[name] = preset.weights[name] ?? 0;
    });
    setActiveExprPreset(preset.id);
    setParams((prev) => ({ ...prev, expressionWeights: nextWeights }));
  };

  const updatePoseOffset = (
    boneKey: keyof PoseOffsets,
    axis: keyof BoneOffset,
    value: number
  ) => {
    setParams((prev) => ({
      ...prev,
      poseOffsets: {
        ...prev.poseOffsets,
        [boneKey]: {
          ...prev.poseOffsets[boneKey],
          [axis]: value,
        },
      },
    }));
  };

  const handleCopyPoseOffsets = async () => {
    const payload = {
      posePreset: params.posePreset,
      armDownDeg: params.armDownDeg,
      poseOffsets: params.poseOffsets,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setStatusMessage('現在の角度調整値をコピーしました');
    } catch {
      setStatusMessage('クリップボードへのコピーに失敗しました');
    }
  };

  const upperKey: keyof PoseOffsets = editPartTab === 'right' ? 'rightUpperArm' : 'leftUpperArm';
  const lowerKey: keyof PoseOffsets = editPartTab === 'right' ? 'rightLowerArm' : 'leftLowerArm';
  const handKey: keyof PoseOffsets = editPartTab === 'right' ? 'rightHand' : 'leftHand';

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      {/* 左側：3Dビューポート */}
      <div
        ref={viewportRef}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        style={{ flex: 1, position: 'relative' }}
      >
        {!metadata && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                background: 'rgba(20, 20, 28, 0.88)',
                border: '2px dashed #64748b',
                borderRadius: 12,
                padding: '28px 36px',
                textAlign: 'center',
                lineHeight: 1.8,
              }}
            >
              <div style={{ fontSize: 18, fontWeight: 'bold', marginBottom: 6 }}>
                ここに .vrm ファイルをドラッグ＆ドロップ
              </div>
              <div style={{ color: '#cbd5e1', fontSize: 13 }}>
                または右の「① キャラを選ぶ」ボタンからファイルを開いてください
              </div>
            </div>
          </div>
        )}

        {metadata && (
          <div
            style={{
              position: 'absolute',
              bottom: 16,
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              gap: 6,
              background: 'rgba(22, 22, 26, 0.88)',
              padding: '8px 12px',
              borderRadius: 999,
              border: '1px solid #3f3f46',
            }}
          >
            <button onClick={() => engineRef.current?.rotateCamera(-30)} style={camBtnStyle}>
              ↺ 左に回す
            </button>
            <button onClick={() => engineRef.current?.rotateCamera(30)} style={camBtnStyle}>
              ↻ 右に回す
            </button>
            <button onClick={() => engineRef.current?.zoomCamera(0.85)} style={camBtnStyle}>
              ＋ 拡大
            </button>
            <button onClick={() => engineRef.current?.zoomCamera(1.18)} style={camBtnStyle}>
              － 縮小
            </button>
            <button onClick={() => engineRef.current?.focusCamera('full')} style={camBtnStyle}>
              全身
            </button>
            <button onClick={() => engineRef.current?.focusCamera('face')} style={camBtnStyle}>
              顔アップ
            </button>
          </div>
        )}

        {preview2D && (
          <div
            style={{
              position: 'absolute',
              top: 16,
              left: 16,
              background: 'repeating-conic-gradient(#777 0% 25%, #999 0% 50%) 50% / 14px 14px',
              border: '2px solid #fff',
              borderRadius: 8,
              padding: 4,
              maxWidth: 220,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontSize: 11, background: '#000c', color: '#fff', padding: '2px 6px', borderRadius: 4 }}>
                保存した画像
              </span>
              <button onClick={() => setPreview2D(null)} style={{ fontSize: 11, cursor: 'pointer' }}>
                ×
              </button>
            </div>
            <img
              src={preview2D}
              alt="保存プレビュー"
              style={{ width: '100%', display: 'block', imageRendering: 'pixelated' }}
            />
          </div>
        )}
      </div>

      {/* 右側：3ステップ操作パネル */}
      <aside
        style={{
          width: 360,
          padding: 16,
          background: '#16161a',
          color: '#f0f0f0',
          overflowY: 'auto',
          borderLeft: '1px solid #2e2e38',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          textAlign: 'left',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>VRoid かんたん画像メーカー</h2>
          <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 4 }}>{statusMessage}</div>
        </div>

        {errorMessage && (
          <div
            style={{
              background: '#451a1a',
              border: '1px solid #ef4444',
              color: '#fecaca',
              padding: 10,
              borderRadius: 6,
              fontSize: 12,
              lineHeight: 1.5,
              wordBreak: 'break-word',
            }}
          >
            {errorMessage}
          </div>
        )}

        {/* ステップ1：キャラを入れる */}
        <section style={cardStyle}>
          <div style={stepTitleStyle}>① キャラを選ぶ（.vrm）</div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".vrm,.glb,.gltf,.vroid"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            style={{
              width: '100%',
              padding: '10px',
              background: '#3b82f6',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              fontWeight: 'bold',
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            ファイルを選択する
          </button>
        </section>

        {/* ステップ2：ポーズと表情 */}
        <section style={{ ...cardStyle, opacity: metadata ? 1 : 0.5 }}>
          <div style={stepTitleStyle}>② ポーズと表情を決める</div>

          <div>
            <label style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>ポーズ（10種類）</label>
            <select
              disabled={!metadata?.isVrm}
              value={params.posePreset}
              onChange={(e) => setParams({ ...params, posePreset: e.target.value as PosePresetId })}
              style={{ width: '100%', padding: 6, fontSize: 13, borderRadius: 4 }}
            >
              <option value="relaxed">自然な立ちポーズ</option>
              <option value="walk">歩きポーズ</option>
              <option value="wave">手をふるポーズ</option>
              <option value="peace">ピースポーズ</option>
              <option value="guts">ガッツポーズ</option>
              <option value="armsCrossed">腕組みポーズ</option>
              <option value="handsOnHips">腰に手を当てる</option>
              <option value="lookBack">振り返りポーズ</option>
              <option value="bow">お辞儀ポーズ</option>
              <option value="tpose">Tポーズ（初期状態）</option>
            </select>
          </div>

          {metadata && metadata.expressionNames.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div style={{ fontSize: 12, marginBottom: 6 }}>かんたん表情ボタン</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 5 }}>
                {EXPRESSION_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => applyExpressionPreset(preset)}
                    style={{
                      padding: '6px 4px',
                      fontSize: 11,
                      cursor: 'pointer',
                      borderRadius: 4,
                      border: 'none',
                      color: '#fff',
                      background: activeExprPreset === preset.id ? '#3b82f6' : '#2e2e38',
                      fontWeight: activeExprPreset === preset.id ? 'bold' : 'normal',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <details style={{ marginTop: 8, fontSize: 12 }}>
                <summary style={{ cursor: 'pointer', color: '#cbd5e1' }}>
                  表情をスライダーで微調整する
                </summary>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto', marginTop: 8 }}>
                  {metadata.expressionNames.map((name) => (
                    <div key={name}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>{getExpressionLabel(name)}</span>
                        <span>{Math.round((params.expressionWeights[name] ?? 0) * 100)}%</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={params.expressionWeights[name] ?? 0}
                        onChange={(e) => {
                          setActiveExprPreset('custom');
                          setParams({
                            ...params,
                            expressionWeights: {
                              ...params.expressionWeights,
                              [name]: parseFloat(e.target.value),
                            },
                          });
                        }}
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}
                </div>
              </details>
            </div>
          )}
        </section>

        {/* ステップ3：画像を保存する */}
        <section style={{ ...cardStyle, opacity: metadata ? 1 : 0.5 }}>
          <div style={stepTitleStyle}>③ 画像を保存する（背景透過PNG）</div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              disabled={!metadata}
              onClick={() => handleExport2D('normal')}
              style={{
                padding: '11px',
                background: '#10b981',
                color: '#fff',
                border: 'none',
                borderRadius: 6,
                fontWeight: 'bold',
                fontSize: 13,
                cursor: metadata ? 'pointer' : 'not-allowed',
              }}
            >
              そのまま画像で保存
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                disabled={!metadata}
                onClick={() => handleExport2D('lineart')}
                style={{ padding: '10px 6px', cursor: metadata ? 'pointer' : 'not-allowed', fontSize: 12, fontWeight: 'bold' }}
              >
                線画で保存
              </button>
              <button
                disabled={!metadata}
                onClick={() => handleExport2D('pixel')}
                style={{ padding: '10px 6px', cursor: metadata ? 'pointer' : 'not-allowed', fontSize: 12, fontWeight: 'bold' }}
              >
                ドット絵で保存
              </button>
            </div>
          </div>

          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, color: '#9ca3af' }}>ドット絵の細かさ</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
              {[
                { label: '粗め', size: 64, steps: 6 },
                { label: 'ふつう', size: 96, steps: 8 },
                { label: '細かめ', size: 128, steps: 10 },
              ].map((p) => (
                <button
                  key={p.label}
                  onClick={() =>
                    setParams((prev) => ({
                      ...prev,
                      exportOptions: { ...prev.exportOptions, pixelSize: p.size, colorSteps: p.steps },
                    }))
                  }
                  style={{
                    padding: '4px',
                    fontSize: 11,
                    cursor: 'pointer',
                    background: params.exportOptions.pixelSize === p.size ? '#3b82f6' : '#2e2e38',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 4,
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* マイポーズ（ブラウザ保存）＆ JSONバックアップ */}
        <section style={cardStyle}>
          <div style={stepTitleStyle}>マイポーズ＆設定の保存・復元</div>

          {/* ブラウザ内保存フォーム */}
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              placeholder="ポーズ名（例：配信用笑顔）"
              value={myPoseNameInput}
              onChange={(e) => setMyPoseNameInput(e.target.value)}
              disabled={!metadata}
              style={{
                flex: 1,
                padding: '6px 8px',
                fontSize: 12,
                borderRadius: 4,
                border: '1px solid #475569',
                background: '#16161c',
                color: '#fff',
              }}
            />
            <button
              disabled={!metadata}
              onClick={handleSaveMyPose}
              style={{
                padding: '6px 10px',
                background: '#0284c7',
                color: '#fff',
                border: 'none',
                borderRadius: 4,
                fontSize: 11,
                fontWeight: 'bold',
                cursor: metadata ? 'pointer' : 'not-allowed',
                whiteSpace: 'nowrap',
              }}
            >
              新規登録
            </button>
          </div>

          {/* 保存済みマイポーズ一覧 */}
          {myPoses.length > 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                maxHeight: 170,
                overflowY: 'auto',
                padding: 6,
                background: '#16161c',
                borderRadius: 6,
              }}
            >
              {myPoses.map((item) => {
                const isEditing = editingPoseId === item.id;
                const isActive = activeMyPoseId === item.id;
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      padding: '5px 6px',
                      background: '#22222c',
                      borderRadius: 4,
                      borderLeft: isActive ? '3px solid #3b82f6' : '3px solid transparent',
                    }}
                  >
                    {isEditing ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <input
                          type="text"
                          value={editingPoseName}
                          onChange={(e) => setEditingPoseName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCommitRenameMyPose(item.id);
                            if (e.key === 'Escape') handleCancelRenameMyPose();
                          }}
                          autoFocus
                          style={{
                            flex: 1,
                            padding: '3px 6px',
                            fontSize: 11,
                            borderRadius: 3,
                            border: '1px solid #60a5fa',
                            background: '#16161c',
                            color: '#fff',
                          }}
                        />
                        <button
                          onClick={() => handleCommitRenameMyPose(item.id)}
                          style={{
                            ...miniBtnStyle,
                            background: '#10b981',
                            color: '#fff',
                            border: 'none',
                          }}
                        >
                          保存
                        </button>
                        <button
                          onClick={handleCancelRenameMyPose}
                          style={miniBtnStyle}
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 4,
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            color: '#e2e8f0',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            flex: 1,
                          }}
                          title={item.name}
                        >
                          {item.name}
                        </span>
                        <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                          <button
                            disabled={!metadata}
                            onClick={() => applySnapshotToCurrentModel(item.data, item.name, item.id)}
                            style={{
                              ...miniBtnStyle,
                              background: metadata ? '#3b82f6' : '#334155',
                              color: '#fff',
                              border: 'none',
                              cursor: metadata ? 'pointer' : 'not-allowed',
                            }}
                          >
                            適用
                          </button>
                          <button
                            disabled={!metadata}
                            onClick={() => handleOverwriteMyPose(item)}
                            title="現在の調整内容でこのマイポーズを上書き保存"
                            style={{
                              ...miniBtnStyle,
                              background: metadata ? '#0f766e' : '#334155',
                              color: '#fff',
                              border: 'none',
                              cursor: metadata ? 'pointer' : 'not-allowed',
                            }}
                          >
                            上書き
                          </button>
                          <button
                            onClick={() => handleStartRenameMyPose(item)}
                            style={miniBtnStyle}
                          >
                            改名
                          </button>
                          <button
                            onClick={() => handleDeleteMyPose(item.id, item.name)}
                            style={{
                              ...miniBtnStyle,
                              background: '#7f1d1d',
                              color: '#fecaca',
                              border: 'none',
                            }}
                          >
                            削除
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ fontSize: 11, color: '#9ca3af' }}>
              登録済みのマイポーズはありません（ブラウザ内に保存されます）
            </div>
          )}

          {/* JSONファイル保存・復元ボタン */}
          <div style={{ paddingTop: 6, borderTop: '1px solid #32323e', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11, color: '#9ca3af' }}>JSONファイル（バックアップ・他PC移行用）</div>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleJsonFileChange}
              style={{ display: 'none' }}
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                disabled={!metadata}
                onClick={handleSaveSingleJson}
                style={{
                  padding: '6px 4px',
                  background: '#475569',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 11,
                  fontWeight: 'bold',
                  cursor: metadata ? 'pointer' : 'not-allowed',
                }}
              >
                現在をJSON保存
              </button>
              <button
                disabled={myPoses.length === 0}
                onClick={handleSaveBundleJson}
                style={{
                  padding: '6px 4px',
                  background: '#475569',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 11,
                  fontWeight: 'bold',
                  cursor: myPoses.length > 0 ? 'pointer' : 'not-allowed',
                }}
              >
                一覧をJSON保存
              </button>
            </div>
            <button
              onClick={() => jsonInputRef.current?.click()}
              style={{
                width: '100%',
                padding: '7px 6px',
                background: '#4f46e5',
                color: '#fff',
                border: 'none',
                borderRadius: 4,
                fontSize: 12,
                fontWeight: 'bold',
                cursor: 'pointer',
              }}
            >
              JSONを読込（1件適用 / 一覧復元を自動判別）
            </button>
          </div>
        </section>

        {/* 詳細設定（折りたたみ） */}
        <details style={{ fontSize: 12, color: '#cbd5e1', background: '#1e1e26', padding: 10, borderRadius: 6 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 'bold' }}>細かい設定（腕・手首・頭・首・腰の微調整）</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            <div style={{ padding: 8, background: '#16161c', borderRadius: 6, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 'bold', fontSize: 11, color: '#93c5fd' }}>ポーズ角度の微調整</span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    onClick={() => setParams((prev) => ({ ...prev, poseOffsets: createZeroPoseOffsets() }))}
                    style={miniBtnStyle}
                  >
                    リセット
                  </button>
                  <button onClick={handleCopyPoseOffsets} style={miniBtnStyle}>
                    数値をコピー
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
                <button
                  onClick={() => setEditPartTab('right')}
                  style={{
                    padding: '5px 2px',
                    fontSize: 10,
                    cursor: 'pointer',
                    border: 'none',
                    borderRadius: 4,
                    color: '#fff',
                    background: editPartTab === 'right' ? '#3b82f6' : '#2e2e38',
                  }}
                >
                  右腕(画面左)
                </button>
                <button
                  onClick={() => setEditPartTab('left')}
                  style={{
                    padding: '5px 2px',
                    fontSize: 10,
                    cursor: 'pointer',
                    border: 'none',
                    borderRadius: 4,
                    color: '#fff',
                    background: editPartTab === 'left' ? '#3b82f6' : '#2e2e38',
                  }}
                >
                  左腕(画面右)
                </button>
                <button
                  onClick={() => setEditPartTab('body')}
                  style={{
                    padding: '5px 2px',
                    fontSize: 10,
                    cursor: 'pointer',
                    border: 'none',
                    borderRadius: 4,
                    color: '#fff',
                    background: editPartTab === 'body' ? '#3b82f6' : '#2e2e38',
                  }}
                >
                  頭・首・腰
                </button>
              </div>

              {editPartTab !== 'body' ? (
                <>
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>上腕（肩の付け根）</div>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <div key={`upper-${axis}`}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>上腕 {axis.toUpperCase()}軸</span>
                        <span>{params.poseOffsets[upperKey][axis]}°</span>
                      </label>
                      <input
                        type="range"
                        min={-90}
                        max={90}
                        value={params.poseOffsets[upperKey][axis]}
                        onChange={(e) => updatePoseOffset(upperKey, axis, Number(e.target.value))}
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}

                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>前腕（肘から先）</div>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <div key={`lower-${axis}`}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>前腕 {axis.toUpperCase()}軸</span>
                        <span>{params.poseOffsets[lowerKey][axis]}°</span>
                      </label>
                      <input
                        type="range"
                        min={-90}
                        max={90}
                        value={params.poseOffsets[lowerKey][axis]}
                        onChange={(e) => updatePoseOffset(lowerKey, axis, Number(e.target.value))}
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}

                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>手首</div>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <div key={`hand-${axis}`}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>手首 {axis.toUpperCase()}軸</span>
                        <span>{params.poseOffsets[handKey][axis]}°</span>
                      </label>
                      <input
                        type="range"
                        min={-90}
                        max={90}
                        value={params.poseOffsets[handKey][axis]}
                        onChange={(e) => updatePoseOffset(handKey, axis, Number(e.target.value))}
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>頭（head）</div>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <div key={`head-${axis}`}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>{BODY_AXIS_LABELS[axis]}</span>
                        <span>{params.poseOffsets.head[axis]}°</span>
                      </label>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        value={params.poseOffsets.head[axis]}
                        onChange={(e) => updatePoseOffset('head', axis, Number(e.target.value))}
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}

                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>首（neck）</div>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <div key={`neck-${axis}`}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>{BODY_AXIS_LABELS[axis]}</span>
                        <span>{params.poseOffsets.neck[axis]}°</span>
                      </label>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        value={params.poseOffsets.neck[axis]}
                        onChange={(e) => updatePoseOffset('neck', axis, Number(e.target.value))}
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}

                  <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>腰・上半身（spine）</div>
                  {(['x', 'y', 'z'] as const).map((axis) => (
                    <div key={`spine-${axis}`}>
                      <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>{BODY_AXIS_LABELS[axis]}</span>
                        <span>{params.poseOffsets.spine[axis]}°</span>
                      </label>
                      <input
                        type="range"
                        min={-45}
                        max={45}
                        value={params.poseOffsets.spine[axis]}
                        onChange={(e) => updatePoseOffset('spine', axis, Number(e.target.value))}
                        style={{ width: '100%' }}
                      />
                    </div>
                  ))}
                </>
              )}
            </div>

            <div>
              <label style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>腕の下げ角度（立ち・歩き等）</span>
                <span>{params.armDownDeg}°</span>
              </label>
              <input
                type="range"
                min={20}
                max={82}
                value={params.armDownDeg}
                onChange={(e) => setParams({ ...params, armDownDeg: Number(e.target.value) })}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <label style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>線画の濃さ（低いほど細かい線）</span>
                <span>{params.exportOptions.edgeThreshold}</span>
              </label>
              <input
                type="range"
                min={15}
                max={90}
                value={params.exportOptions.edgeThreshold}
                onChange={(e) =>
                  setParams({
                    ...params,
                    exportOptions: { ...params.exportOptions, edgeThreshold: Number(e.target.value) },
                  })
                }
                style={{ width: '100%' }}
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={params.showSkeleton}
                onChange={(e) => setParams({ ...params, showSkeleton: e.target.checked })}
              />
              ボーン（骨格）を表示する
            </label>
          </div>
        </details>
      </aside>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#22222a',
  padding: 12,
  borderRadius: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const stepTitleStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 'bold',
  color: '#93c5fd',
};

const camBtnStyle: React.CSSProperties = {
  background: '#2e2e38',
  color: '#f8fafc',
  border: '1px solid #475569',
  borderRadius: 999,
  padding: '5px 10px',
  fontSize: 12,
  cursor: 'pointer',
};

const miniBtnStyle: React.CSSProperties = {
  background: '#2e2e38',
  color: '#e2e8f0',
  border: '1px solid #475569',
  borderRadius: 4,
  padding: '2px 6px',
  fontSize: 10,
  cursor: 'pointer',
};

export default App;