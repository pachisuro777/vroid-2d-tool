import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import type {
  BoneOffset,
  CameraState,
  Export2DMode,
  Export2DOptions,
  LightingOptions,
  ModelMetadata,
  PoseOffsets,
  PosePresetId,
  ViewerParams,
} from '../types/character';
import { renderTo2DDataURL } from './export2D';

export class CharacterEngine {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;
  private gridHelper: THREE.GridHelper;
  private hemiLight: THREE.HemisphereLight;
  private dirLight: THREE.DirectionalLight;
  private clock = new THREE.Clock();
  private animationFrameId = 0;

  private characterRoot: THREE.Object3D | null = null;
  private currentVrm: VRM | null = null;
  private skeletonHelper: THREE.SkeletonHelper | null = null;
  private loader = new GLTFLoader();

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#22242c');

    this.loader.register((parser) => new VRMLoaderPlugin(parser));

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    this.camera = new THREE.PerspectiveCamera(35, width / height, 0.05, 100);
    this.camera.position.set(0, 1.2, 3.0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.9, 0);
    this.controls.enableDamping = true;
    this.controls.update();

    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0x888899, 1.1);
    this.hemiLight.position.set(0, 5, 0);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
    this.dirLight.position.set(1.5, 3.0, 2.5);
    this.scene.add(this.dirLight);

    this.gridHelper = new THREE.GridHelper(6, 12, 0x555566, 0x333340);
    this.scene.add(this.gridHelper);

    window.addEventListener('resize', this.handleResize);
    this.animate();
  }

  public async loadFromFile(file: File): Promise<ModelMetadata> {
    const arrayBuffer = await file.arrayBuffer();
    return new Promise((resolve, reject) => {
      this.loader.parse(
        arrayBuffer,
        '',
        (gltf) => {
          const vrm = (gltf.userData.vrm as VRM | undefined) ?? null;
          if (vrm) {
            VRMUtils.rotateVRM0(vrm);
            vrm.scene.traverse((obj) => {
              obj.frustumCulled = false;
            });
            const meta = this.setCharacterModel(vrm.scene, vrm, file.name);
            resolve(meta);
          } else {
            const meta = this.setCharacterModel(gltf.scene, null, file.name);
            resolve(meta);
          }
        },
        (error) => reject(error)
      );
    });
  }

  private setCharacterModel(object: THREE.Object3D, vrm: VRM | null, fileName: string): ModelMetadata {
    if (this.characterRoot) {
      this.scene.remove(this.characterRoot);
      if (this.currentVrm) {
        VRMUtils.deepDispose(this.currentVrm.scene);
      }
    }
    if (this.skeletonHelper) {
      this.scene.remove(this.skeletonHelper);
      this.skeletonHelper = null;
    }

    this.currentVrm = vrm;
    this.characterRoot = object;
    this.scene.add(this.characterRoot);

    const morphSet = new Set<string>();
    let meshCount = 0;
    let boneCount = 0;

    this.characterRoot.traverse((child) => {
      if ((child as THREE.Bone).isBone) boneCount++;
      if ((child as THREE.Mesh).isMesh) {
        meshCount++;
        const mesh = child as THREE.Mesh;
        if (mesh.morphTargetDictionary) {
          Object.keys(mesh.morphTargetDictionary).forEach((name) => morphSet.add(name));
        }
      }
    });

    if (boneCount > 0) {
      this.skeletonHelper = new THREE.SkeletonHelper(this.characterRoot);
      this.skeletonHelper.visible = false;
      this.scene.add(this.skeletonHelper);
    }

    const expressionNames = vrm?.expressionManager
      ? vrm.expressionManager.expressions.map((e) => e.expressionName)
      : [];

    this.focusCamera('full');

    return {
      fileName,
      isVrm: Boolean(vrm),
      meshCount,
      boneCount,
      expressionNames,
      morphNames: Array.from(morphSet),
    };
  }

  public getCameraState(): CameraState {
    return {
      position: [
        Number(this.camera.position.x.toFixed(4)),
        Number(this.camera.position.y.toFixed(4)),
        Number(this.camera.position.z.toFixed(4)),
      ],
      target: [
        Number(this.controls.target.x.toFixed(4)),
        Number(this.controls.target.y.toFixed(4)),
        Number(this.controls.target.z.toFixed(4)),
      ],
    };
  }

  public setCameraState(state: CameraState): void {
    this.camera.position.set(state.position[0], state.position[1], state.position[2]);
    this.controls.target.set(state.target[0], state.target[1], state.target[2]);
    this.controls.update();
  }

  public focusCamera(targetMode: 'full' | 'face'): void {
    if (!this.characterRoot) return;

    const box = new THREE.Box3().setFromObject(this.characterRoot);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const height = Math.max(size.y, 0.5);

    if (targetMode === 'face') {
      const faceY = box.max.y - height * 0.12;
      this.controls.target.set(center.x, faceY, center.z);
      this.camera.position.set(center.x, faceY, center.z + height * 0.55);
    } else {
      const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
      const dist = (height / (2 * Math.tan(fovRad / 2))) * 1.25;
      this.controls.target.set(center.x, center.y, center.z);
      this.camera.position.set(center.x, center.y + height * 0.05, center.z + dist);
    }
    this.controls.update();
  }

  public rotateCamera(deltaDeg: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(deltaDeg));
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  public zoomCamera(scaleFactor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const nextLength = THREE.MathUtils.clamp(offset.length() * scaleFactor, 0.4, 10.0);
    offset.setLength(nextLength);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
  }

  private applyLighting(lighting: LightingOptions): void {
    this.hemiLight.intensity = lighting.ambientIntensity;
    this.dirLight.intensity = lighting.dirIntensity;

    const rad = THREE.MathUtils.degToRad(lighting.lightAzimuthDeg);
    const radius = 3.0;
    this.dirLight.position.set(Math.sin(rad) * radius, 3.0, Math.cos(rad) * radius);
  }

  /**
   * VRM 1.0 座標系（+Z正面 / +X左 / +Y上）を基準にボーン回転を適用。
   * VRM 0.x モデルの場合はローカルの X軸・Z軸 が反転しているため自動で符号補正を行う。
   */
  private setBoneRotation(boneName: VRMHumanBoneName, xDeg: number, yDeg: number, zDeg: number): void {
    const node = this.currentVrm?.humanoid?.getNormalizedBoneNode(boneName);
    if (!node) return;

    const isVrm0 = this.currentVrm?.meta?.metaVersion === '0';
    const signXZ = isVrm0 ? -1 : 1;

    node.rotation.set(
      THREE.MathUtils.degToRad(xDeg * signXZ),
      THREE.MathUtils.degToRad(yDeg),
      THREE.MathUtils.degToRad(zDeg * signXZ)
    );
  }

  private addBoneRotationOffset(boneName: VRMHumanBoneName, offset: BoneOffset): void {
    if (offset.x === 0 && offset.y === 0 && offset.z === 0) return;
    const node = this.currentVrm?.humanoid?.getNormalizedBoneNode(boneName);
    if (!node) return;

    const isVrm0 = this.currentVrm?.meta?.metaVersion === '0';
    const signXZ = isVrm0 ? -1 : 1;

    node.rotation.x += THREE.MathUtils.degToRad(offset.x * signXZ);
    node.rotation.y += THREE.MathUtils.degToRad(offset.y);
    node.rotation.z += THREE.MathUtils.degToRad(offset.z * signXZ);
  }

  private applyPose(preset: PosePresetId, armDownDeg: number, poseOffsets: PoseOffsets): void {
    if (!this.currentVrm?.humanoid) return;
    this.currentVrm.humanoid.resetNormalizedPose();

    switch (preset) {
      case 'tpose':
        break;

      case 'relaxed':
        // 自然な立ちポーズ（脚をわずかに外へ開く）
        this.setBoneRotation('leftUpperArm', 0, 0, -armDownDeg);
        this.setBoneRotation('rightUpperArm', 0, 0, armDownDeg);
        this.setBoneRotation('leftLowerArm', 0, -10, -5);
        this.setBoneRotation('rightLowerArm', 0, 10, 5);
        this.setBoneRotation('leftUpperLeg', 0, 0, 2);
        this.setBoneRotation('rightUpperLeg', 0, 0, -2);
        break;

      case 'walk':
        // 歩きポーズ（左脚前・右腕前／右脚後・左腕後）
        this.setBoneRotation('leftUpperArm', 0, 22, -armDownDeg);
        this.setBoneRotation('rightUpperArm', 0, 22, armDownDeg);
        this.setBoneRotation('leftLowerArm', 0, -15, 0);
        this.setBoneRotation('rightLowerArm', 0, 25, 0);
        this.setBoneRotation('leftUpperLeg', -18, 0, 0);
        this.setBoneRotation('leftLowerLeg', 15, 0, 0);
        this.setBoneRotation('rightUpperLeg', 18, 0, 0);
        this.setBoneRotation('rightLowerLeg', 22, 0, 0);
        this.setBoneRotation('spine', 4, 0, 0);
        break;

      case 'wave':
        // 手をふるポーズ（右腕を上げて手のひらを正面に向ける）
        this.setBoneRotation('leftUpperArm', 0, 0, -armDownDeg);
        this.setBoneRotation('leftLowerArm', 0, -10, -5);
        this.setBoneRotation('rightUpperArm', -35, 25, -20);
        this.setBoneRotation('rightLowerArm', 15, 100, -10);
        this.setBoneRotation('rightHand', -25, 10, -10);
        this.setBoneRotation('head', 0, 6, -6);
        break;

      case 'armsCrossed':
        // 腕組みポーズ（左右の前後・上下差を広げて貫通を軽減、脚は外へ開く）
        this.setBoneRotation('leftUpperArm', 22, -38, -48);
        this.setBoneRotation('leftLowerArm', 0, -102, 18);
        this.setBoneRotation('leftHand', 0, 0, -15);
        this.setBoneRotation('rightUpperArm', 10, 38, 56);
        this.setBoneRotation('rightLowerArm', 0, 108, -26);
        this.setBoneRotation('rightHand', 0, 0, 15);
        this.setBoneRotation('chest', -3, 0, 0);
        this.setBoneRotation('leftUpperLeg', 0, 0, 3);
        this.setBoneRotation('rightUpperLeg', 0, 0, -3);
        break;

      case 'handsOnHips':
        // 腰に手を当てる（手首を外側へ返して体への刺さりを軽減、脚は外へ開く）
        this.setBoneRotation('leftUpperArm', -10, -12, -38);
        this.setBoneRotation('leftLowerArm', 0, -68, -18);
        this.setBoneRotation('leftHand', 0, 0, 35);
        this.setBoneRotation('rightUpperArm', -10, 12, 38);
        this.setBoneRotation('rightLowerArm', 0, 68, 18);
        this.setBoneRotation('rightHand', 0, 0, -35);
        this.setBoneRotation('chest', -4, 0, 0);
        this.setBoneRotation('leftUpperLeg', 0, 0, 4);
        this.setBoneRotation('rightUpperLeg', 0, 0, -4);
        break;

      case 'guts':
        // ガッツポーズ（肘を立てて親指も含めしっかり拳を握る）
        this.setBoneRotation('leftUpperArm', 0, 0, -armDownDeg);
        this.setBoneRotation('leftLowerArm', 0, -15, 0);
        this.setBoneRotation('rightUpperArm', -35, 35, 45);
        this.setBoneRotation('rightLowerArm', 25, 115, -15);
        this.setBoneRotation('rightHand', -20, 15, -10);
        this.setBoneRotation('spine', 0, -8, 0);
        this.setBoneRotation('head', -4, 8, 0);
        this.setBoneRotation('rightIndexProximal', 0, 0, 75);
        this.setBoneRotation('rightIndexIntermediate', 0, 0, 75);
        this.setBoneRotation('rightMiddleProximal', 0, 0, 80);
        this.setBoneRotation('rightMiddleIntermediate', 0, 0, 80);
        this.setBoneRotation('rightRingProximal', 0, 0, 80);
        this.setBoneRotation('rightRingIntermediate', 0, 0, 80);
        this.setBoneRotation('rightLittleProximal', 0, 0, 80);
        this.setBoneRotation('rightLittleIntermediate', 0, 0, 80);
        this.setBoneRotation('rightThumbProximal', 0, -40, 40);
        this.setBoneRotation('rightThumbDistal', 0, 0, 35);
        break;

      case 'bow':
        // お辞儀ポーズ
        this.setBoneRotation('spine', 18, 0, 0);
        this.setBoneRotation('chest', 14, 0, 0);
        this.setBoneRotation('neck', 8, 0, 0);
        this.setBoneRotation('leftUpperArm', 0, -14, -armDownDeg);
        this.setBoneRotation('rightUpperArm', 0, 14, armDownDeg);
        this.setBoneRotation('leftLowerArm', 0, -12, 0);
        this.setBoneRotation('rightLowerArm', 0, 12, 0);
        break;

      case 'lookBack':
        // 振り返りポーズ
        this.setBoneRotation('hips', 0, -28, 0);
        this.setBoneRotation('spine', 0, 14, 0);
        this.setBoneRotation('chest', 0, 14, 0);
        this.setBoneRotation('neck', 0, 14, 0);
        this.setBoneRotation('head', 0, 16, -4);
        this.setBoneRotation('leftUpperArm', 0, 0, -armDownDeg);
        this.setBoneRotation('rightUpperArm', 0, 0, armDownDeg);
        this.setBoneRotation('leftLowerArm', 0, -15, 0);
        this.setBoneRotation('rightLowerArm', 0, 15, 0);
        break;

      case 'peace':
        // ピースポーズ（肘を下げて顔の横に手を立て、手のひらを正面に向ける）
        this.setBoneRotation('leftUpperArm', 0, 0, -armDownDeg);
        this.setBoneRotation('leftLowerArm', 0, -10, -5);
        this.setBoneRotation('rightUpperArm', -30, 32, 42);
        this.setBoneRotation('rightLowerArm', 20, 105, -20);
        this.setBoneRotation('rightHand', -35, 10, -15);
        this.setBoneRotation('head', 0, -6, 6);
        this.setBoneRotation('rightIndexProximal', 0, 12, 0);
        this.setBoneRotation('rightMiddleProximal', 0, -12, 0);
        this.setBoneRotation('rightRingProximal', 0, 0, 80);
        this.setBoneRotation('rightRingIntermediate', 0, 0, 80);
        this.setBoneRotation('rightLittleProximal', 0, 0, 80);
        this.setBoneRotation('rightLittleIntermediate', 0, 0, 80);
        this.setBoneRotation('rightThumbProximal', 0, -35, 35);
        this.setBoneRotation('rightThumbDistal', 0, 0, 25);
        break;
    }

    this.addBoneRotationOffset('rightUpperArm', poseOffsets.rightUpperArm);
    this.addBoneRotationOffset('rightLowerArm', poseOffsets.rightLowerArm);
    this.addBoneRotationOffset('rightHand', poseOffsets.rightHand);
    this.addBoneRotationOffset('leftUpperArm', poseOffsets.leftUpperArm);
    this.addBoneRotationOffset('leftLowerArm', poseOffsets.leftLowerArm);
    this.addBoneRotationOffset('leftHand', poseOffsets.leftHand);
    this.addBoneRotationOffset('head', poseOffsets.head);
    this.addBoneRotationOffset('neck', poseOffsets.neck);
    this.addBoneRotationOffset('spine', poseOffsets.spine);
  }

  public applyParams(params: ViewerParams): void {
    this.applyLighting(params.lighting);

    if (!this.characterRoot) return;

    if (this.skeletonHelper) {
      this.skeletonHelper.visible = params.showSkeleton;
    }

    this.applyPose(params.posePreset, params.armDownDeg, params.poseOffsets);

    if (this.currentVrm?.expressionManager) {
      for (const [name, weight] of Object.entries(params.expressionWeights)) {
        this.currentVrm.expressionManager.setValue(name, weight);
      }
    }
  }

  public export2D(mode: Export2DMode, options: Export2DOptions): string {
    const prevGrid = this.gridHelper.visible;
    const prevSkel = this.skeletonHelper?.visible ?? false;

    this.gridHelper.visible = false;
    if (this.skeletonHelper) this.skeletonHelper.visible = false;

    try {
      return renderTo2DDataURL(this.renderer, this.scene, this.camera, mode, options);
    } finally {
      this.gridHelper.visible = prevGrid;
      if (this.skeletonHelper) this.skeletonHelper.visible = prevSkel;
    }
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private animate = (): void => {
    this.animationFrameId = requestAnimationFrame(this.animate);
    const delta = this.clock.getDelta();

    if (this.currentVrm) {
      this.currentVrm.update(delta);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    cancelAnimationFrame(this.animationFrameId);
    window.removeEventListener('resize', this.handleResize);
    if (this.currentVrm) {
      VRMUtils.deepDispose(this.currentVrm.scene);
    }
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}