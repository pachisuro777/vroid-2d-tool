import React, { useEffect, useRef, useState } from 'react';
import { CharacterEngine } from './three/CharacterEngine';
import type { Export2DMode, ModelMetadata, PosePresetId, ViewerParams } from './types/character';

/** VRM標準の表情名を日本語に変換（独自名はそのまま表示） */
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

function getExpressionLabel(name: string): string {
  return EXPRESSION_LABELS[name] ?? name;
}

export function App() {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CharacterEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [metadata, setMetadata] = useState<ModelMetadata | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('まずはキャラクターの .vrm ファイルを入れてください');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preview2D, setPreview2D] = useState<string | null>(null);

  const [params, setParams] = useState<ViewerParams>({
    showSkeleton: false,
    posePreset: 'relaxed',
    armDownDeg: 68,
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

  const loadFile = async (file: File) => {
    if (!engineRef.current) return;
    setErrorMessage(null);

    const lowerName = file.name.toLowerCase();
    // よくある間違い（.vroid編集ファイル）を優しく案内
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
      setStatusMessage(`読み込み中...`);
      const meta = await engineRef.current.loadFromFile(file);
      setMetadata(meta);

      const initialExpressions: Record<string, number> = {};
      meta.expressionNames.forEach((name) => {
        initialExpressions[name] = 0;
      });

      setParams((prev) => ({
        ...prev,
        posePreset: 'relaxed',
        expressionWeights: initialExpressions,
      }));
      setStatusMessage(`読み込み完了：${meta.fileName}`);
    } catch {
      setErrorMessage('ファイルの読み込みに失敗しました。VRoid Studioから書き出した .vrm ファイルか確認してください。');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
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

  const resetExpressions = () => {
    const cleared: Record<string, number> = {};
    metadata?.expressionNames.forEach((n) => {
      cleared[n] = 0;
    });
    setParams((prev) => ({ ...prev, expressionWeights: cleared }));
  };

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      {/* 左側：3Dビューポート */}
      <div
        ref={viewportRef}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        style={{ flex: 1, position: 'relative' }}
      >
        {/* モデル未読み込み時の案内 */}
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

        {/* 初心者向けカメラ操作バー（画面下部中央） */}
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

        {/* 直近の2D出力プレビュー */}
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
          width: 350,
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

        {/* エラー時の優しい日本語案内 */}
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

          <label style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>ポーズ</label>
          <select
            disabled={!metadata?.isVrm}
            value={params.posePreset}
            onChange={(e) => setParams({ ...params, posePreset: e.target.value as PosePresetId })}
            style={{ width: '100%', padding: 6, fontSize: 13, borderRadius: 4 }}
          >
            <option value="relaxed">自然な立ちポーズ</option>
            <option value="walk">歩きポーズ</option>
            <option value="wave">手をふるポーズ</option>
            <option value="tpose">Tポーズ（初期状態）</option>
          </select>

          {metadata && metadata.expressionNames.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 12 }}>表情</span>
                <button onClick={resetExpressions} style={{ fontSize: 11, cursor: 'pointer' }}>
                  表情をリセット
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                {metadata.expressionNames.map((name) => (
                  <div key={name}>
                    <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                      <span>{getExpressionLabel(name)}</span>
                      <span>{Math.round((params.expressionWeights[name] ?? 0) * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={params.expressionWeights[name] ?? 0}
                      onChange={(e) =>
                        setParams({
                          ...params,
                          expressionWeights: {
                            ...params.expressionWeights,
                            [name]: parseFloat(e.target.value),
                          },
                        })
                      }
                      style={{ width: '100%' }}
                    />
                  </div>
                ))}
              </div>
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

          {/* かんたんプリセット */}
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

        {/* 詳細設定（折りたたみ） */}
        <details style={{ fontSize: 12, color: '#cbd5e1', background: '#1e1e26', padding: 10, borderRadius: 6 }}>
          <summary style={{ cursor: 'pointer', fontWeight: 'bold' }}>細かい設定（上級者向け）</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
            <div>
              <label style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>腕の下げ角度</span>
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

export default App;