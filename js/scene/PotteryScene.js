/**
 * WheelThrowing3D - 3D 陶藝工作室場景、PBR 材質與動態網格渲染
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// 陶土原料色彩與材質設定
export const CLAY_PRESETS = {
  terracotta: { name: "赤陶紅土", color: "#b86244", darkColor: "#8a422b", roughness: 0.52, metalness: 0.02 },
  stoneware:  { name: "粗陶石器", color: "#9e8f7e", darkColor: "#75685a", roughness: 0.62, metalness: 0.02 },
  porcelain:  { name: "高嶺白瓷", color: "#e3dcd2", darkColor: "#bfb6a8", roughness: 0.42, metalness: 0.01 },
  blackclay:  { name: "火山黑陶", color: "#43403e", darkColor: "#292726", roughness: 0.56, metalness: 0.06 },
};

// 傳統名窯釉色設定
export const GLAZE_PRESETS = {
  celadon:   { name: "天青青瓷", color: "#7ca595", rimColor: "#a8c7b8", roughness: 0.14, metalness: 0.05, clearcoat: 1.0 },
  tenmoku:   { name: "黑釉天目", color: "#211814", rimColor: "#734224", roughness: 0.12, metalness: 0.18, clearcoat: 1.0 },
  cobalt:    { name: "鈷藍青花", color: "#224687", rimColor: "#4f7ec9", roughness: 0.13, metalness: 0.08, clearcoat: 1.0 },
  ivory:     { name: "象牙白釉", color: "#eee7d8", rimColor: "#d9ccb4", roughness: 0.18, metalness: 0.02, clearcoat: 0.92 },
  amber:     { name: "琥珀赤釉", color: "#c46224", rimColor: "#e69a45", roughness: 0.14, metalness: 0.06, clearcoat: 1.0 },
  crimson:   { name: "郎窯紅釉", color: "#8c1e27", rimColor: "#c94b4b", roughness: 0.12, metalness: 0.08, clearcoat: 1.0 },
  turquoise: { name: "孔雀藍釉", color: "#238894", rimColor: "#5bc4c7", roughness: 0.15, metalness: 0.06, clearcoat: 1.0 },
  gold:      { name: "鎏金釉彩", color: "#c79a3b", rimColor: "#f0cc73", roughness: 0.22, metalness: 0.72, clearcoat: 0.9 },
};

export class PotteryScene {
  constructor(container, physics) {
    this.container = container;
    this.physics = physics;

    // 幾何解析度設定
    this.radialSegments = 80;
    this.numLayers = physics.numLayers;
    // 截面總點數：外底中心(1) + 外壁(N) + 頂部圓唇(2) + 內壁(N) + 內底中心(1)
    this.profileCount = 1 + this.numLayers + 2 + this.numLayers + 1;

    // 狀態
    this.currentClay = "terracotta";
    this.currentGlaze = "celadon";
    this.isGlazed = false;
    this.isFired = false;

    this._initRenderer();
    this._initSceneAndLights();
    this._initCameraAndControls();
    this._initStudioWheel();
    this._initProceduralTextures();
    this._initClayMesh();
    this._initHoverRing();
    this._initSplashParticles();

    // 初始同步網格
    this.syncMeshFromPhysics();

    window.addEventListener("resize", () => this.resize());
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true, // 允許隨時拍攝高清作品照
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);
  }

  _initSceneAndLights() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#181310");
    this.scene.fog = new THREE.FogExp2("#181310", 0.032);

    // 工作室環境反射貼圖（提升濕土與釉面高光真實度）
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 半球柔和環境光
    const hemiLight = new THREE.HemisphereLight("#fff4e6", "#2a1f1a", 0.55);
    this.scene.add(hemiLight);

    // 主工作室柔光箱（帶柔和陰影）
    this.keyLight = new THREE.DirectionalLight("#fff1df", 2.2);
    this.keyLight.position.set(5.5, 9.5, 6.2);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 26;
    const d = 5.5;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    // 左側暖琥珀補光
    const fillLight = new THREE.DirectionalLight("#f2b885", 0.95);
    fillLight.position.set(-6.0, 4.2, 3.0);
    this.scene.add(fillLight);

    // 後方輪廓邊光（突顯陶坯優雅剪影）
    const rimLight = new THREE.SpotLight("#9ec5ff", 1.8, 22, Math.PI / 3.5, 0.55, 1.2);
    rimLight.position.set(-2.0, 6.8, -6.5);
    this.scene.add(rimLight);

    // 窯燒專用暖橘點光源（平常關閉，燒製時點亮）
    this.kilnLight = new THREE.PointLight("#ff5500", 0, 14, 1.6);
    this.kilnLight.position.set(0, 2.2, 0);
    this.scene.add(this.kilnLight);
  }

  _initCameraAndControls() {
    const aspect = this.container.clientWidth / this.container.clientHeight;
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 80);
    this._updateDefaultCameraForAspect(aspect);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.defaultTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 3.6;
    this.controls.maxDistance = 16.5;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minPolarAngle = 0.12;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.panSpeed = 0.85;

    // 預設塑形模式下：左鍵保留給手拉坯，右鍵平移畫面、滾輪縮放
    this.setOrbitOnlyMode(false);
    this.controls.update();
  }

  /**
   * 依據螢幕長寬比（桌面橫式 vs 手機直式）自動計算最佳預設鏡頭距離
   */
  _updateDefaultCameraForAspect(aspect) {
    if (aspect < 0.85) {
      // 直式手機螢幕：拉遠鏡頭讓整個拉坯機轉盤與高瓶身完整呈現且不切邊
      const pullBack = Math.min(4.2, (0.85 - aspect) * 7.8);
      this.defaultCamPos = new THREE.Vector3(0, 4.4 + pullBack * 0.35, 9.8 + pullBack);
      this.defaultTarget = new THREE.Vector3(0, 1.35, 0);
    } else {
      this.defaultCamPos = new THREE.Vector3(0, 3.8, 8.8);
      this.defaultTarget = new THREE.Vector3(0, 1.55, 0);
    }
  }

  /**
   * 切換是否為「純視角模式」（左鍵／單指可旋轉鏡頭）
   */
  setOrbitOnlyMode(enabled) {
    this.orbitOnlyMode = enabled;
    if (enabled) {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      this.container.classList.add("orbit-mode");
    } else {
      this.controls.mouseButtons = {
        LEFT: null,
        MIDDLE: THREE.MOUSE.ROTATE,
        RIGHT: THREE.MOUSE.PAN,
      };
      this.controls.touches = {
        ONE: null,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      this.container.classList.remove("orbit-mode");
    }
  }

  resetCamera() {
    this.camera.position.copy(this.defaultCamPos);
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();
  }

  /**
   * 建構擬真拉坯機與陶藝木桌臺
   */
  _initStudioWheel() {
    this.wheelGroup = new THREE.Group();
    this.scene.add(this.wheelGroup);

    // 1. 金屬鋁合金轉盤貼圖（同心定心刻度）
    const wheelCanvas = document.createElement("canvas");
    wheelCanvas.width = 512;
    wheelCanvas.height = 512;
    const wctx = wheelCanvas.getContext("2d");

    const grad = wctx.createRadialGradient(256, 256, 8, 256, 256, 256);
    grad.addColorStop(0, "#cfd4d8");
    grad.addColorStop(0.55, "#b5bcc2");
    grad.addColorStop(1, "#8c9399");
    wctx.fillStyle = grad;
    wctx.fillRect(0, 0, 512, 512);

    // 細緻車削同心圓與定心線
    for (let r = 18; r < 252; r += 4) {
      wctx.beginPath();
      wctx.arc(256, 256, r, 0, Math.PI * 2);
      wctx.strokeStyle = r % 36 === 0 ? "rgba(40,45,50,0.45)" : "rgba(255,255,255,0.09)";
      wctx.lineWidth = r % 36 === 0 ? 2 : 1;
      wctx.stroke();
    }
    // 轉動參考定位點（讓轉速肉眼清晰可見）
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      wctx.beginPath();
      wctx.arc(256 + Math.cos(a) * 212, 256 + Math.sin(a) * 212, 7, 0, Math.PI * 2);
      wctx.fillStyle = "#5c6268";
      wctx.fill();
    }

    const wheelTex = new THREE.CanvasTexture(wheelCanvas);
    wheelTex.colorSpace = THREE.SRGBColorSpace;
    wheelTex.anisotropy = 8;

    const wheelHeadMat = new THREE.MeshStandardMaterial({
      map: wheelTex,
      roughness: 0.34,
      metalness: 0.78,
    });

    // 轉盤圓盤（頂面剛好位於 y = 0）
    const wheelHeadGeo = new THREE.CylinderGeometry(2.65, 2.6, 0.24, 64);
    this.wheelHeadMesh = new THREE.Mesh(wheelHeadGeo, wheelHeadMat);
    this.wheelHeadMesh.position.y = -0.12;
    this.wheelHeadMesh.receiveShadow = true;
    this.wheelHeadMesh.castShadow = true;
    this.wheelGroup.add(this.wheelHeadMesh);

    // 中心金屬軸柱
    const shaftGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.9, 24);
    const shaftMat = new THREE.MeshStandardMaterial({ color: "#4e5358", metalness: 0.85, roughness: 0.3 });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.y = -0.65;
    this.scene.add(shaft);

    // 2. 飛濺防護盆（Splash Pan）
    const panPoints = [
      new THREE.Vector2(1.9, -0.78),
      new THREE.Vector2(3.15, -0.72),
      new THREE.Vector2(3.38, -0.22),
      new THREE.Vector2(3.34, 0.16),
      new THREE.Vector2(3.22, 0.16),
      new THREE.Vector2(3.18, -0.25),
      new THREE.Vector2(2.96, -0.62),
      new THREE.Vector2(1.9, -0.66),
    ];
    const panGeo = new THREE.LatheGeometry(panPoints, 64);
    const panMat = new THREE.MeshStandardMaterial({
      color: "#2c2826",
      roughness: 0.45,
      metalness: 0.12,
    });
    const splashPan = new THREE.Mesh(panGeo, panMat);
    splashPan.receiveShadow = true;
    splashPan.castShadow = true;
    this.scene.add(splashPan);

    // 3. 溫潤原木工作室桌面
    const tableGeo = new THREE.CylinderGeometry(9.5, 9.5, 0.4, 64);
    const tableMat = new THREE.MeshStandardMaterial({
      color: "#2d221b",
      roughness: 0.84,
      metalness: 0.04,
    });
    const tableMesh = new THREE.Mesh(tableGeo, tableMat);
    tableMesh.position.y = -0.98;
    tableMesh.receiveShadow = true;
    this.scene.add(tableMesh);
  }

  /**
   * 建立程序化陶土顏色貼圖、彩繪圖層與法線凹凸貼圖
   */
  _initProceduralTextures() {
    // 顏色/釉彩合成畫布
    this.albedoCanvas = document.createElement("canvas");
    this.albedoCanvas.width = 512;
    this.albedoCanvas.height = 512;
    this.albedoCtx = this.albedoCanvas.getContext("2d");

    // 玩家手繪彩繪獨立圖層（透明底）
    this.paintCanvas = document.createElement("canvas");
    this.paintCanvas.width = 512;
    this.paintCanvas.height = 512;
    this.paintCtx = this.paintCanvas.getContext("2d");

    // 細緻凹凸貼圖（拉坯微紋與礦物粒）
    this.bumpCanvas = document.createElement("canvas");
    this.bumpCanvas.width = 512;
    this.bumpCanvas.height = 512;
    const bctx = this.bumpCanvas.getContext("2d");
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, 512, 512);

    // 水平拉坯微螺旋線
    for (let y = 0; y < 512; y += 2) {
      const shade = 120 + Math.floor(Math.sin(y * 0.55) * 20 + (Math.random() - 0.5) * 14);
      bctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      bctx.fillRect(0, y, 512, 2);
    }
    // 細微礦物顆粒噪點
    for (let i = 0; i < 6500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 95 + Math.floor(Math.random() * 65);
      bctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      bctx.fillRect(x, y, 2, 1.5);
    }

    this.albedoTexture = new THREE.CanvasTexture(this.albedoCanvas);
    this.albedoTexture.colorSpace = THREE.SRGBColorSpace;
    this.albedoTexture.wrapS = THREE.RepeatWrapping;
    this.albedoTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.albedoTexture.anisotropy = 8;

    this.bumpTexture = new THREE.CanvasTexture(this.bumpCanvas);
    this.bumpTexture.wrapS = THREE.RepeatWrapping;
    this.bumpTexture.wrapT = THREE.ClampToEdgeWrapping;

    this._redrawAlbedoTexture();
  }

  /**
   * 重繪基礎陶土或釉色底圖，並疊加玩家手繪彩繪圖層
   */
  _redrawAlbedoTexture() {
    const ctx = this.albedoCtx;
    const w = this.albedoCanvas.width;
    const h = this.albedoCanvas.height;

    if (this.isGlazed) {
      const g = GLAZE_PRESETS[this.currentGlaze] || GLAZE_PRESETS.celadon;
      // 自然流釉垂直漸層（口緣略微呈現窯變暈散色）
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, g.rimColor);
      grad.addColorStop(0.18, g.color);
      grad.addColorStop(0.85, g.color);
      grad.addColorStop(1.0, g.rimColor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 細微窯變斑點質感
      for (let i = 0; i < 2400; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        ctx.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.06)";
        ctx.fillRect(x, y, 3, 2);
      }
    } else {
      const c = CLAY_PRESETS[this.currentClay] || CLAY_PRESETS.terracotta;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, c.color);
      grad.addColorStop(0.7, c.color);
      grad.addColorStop(1, c.darkColor);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 橫向拉坯水痕與泥漿色差
      for (let y = 0; y < h; y += 3) {
        const alpha = 0.03 + Math.random() * 0.05;
        ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,245,235,${alpha})` : `rgba(30,15,5,${alpha})`;
        ctx.fillRect(0, y, w, 2);
      }
      // 陶土天然礦物細點
      for (let i = 0; i < 3500; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        ctx.fillStyle = Math.random() > 0.4 ? "rgba(40,25,15,0.12)" : "rgba(255,240,220,0.1)";
        ctx.fillRect(x, y, 2, 2);
      }
    }

    // 疊加手繪彩繪圖層
    ctx.drawImage(this.paintCanvas, 0, 0);
    this.albedoTexture.needsUpdate = true;
  }

  /**
   * 在旋轉坯體上繪製彩繪環帶
   * @param {number} normY 高度比例 [0, 1]
   * @param {string} colorHex 十六進位色碼
   * @param {number} brushSize 筆刷粗細比例
   */
  paintBand(normY, colorHex, brushSize = 0.5) {
    const ctx = this.paintCtx;
    const w = this.paintCanvas.width;
    const h = this.paintCanvas.height;
    const py = (1 - Math.max(0, Math.min(1, normY))) * h;
    const thickness = 6 + brushSize * 26;

    const grad = ctx.createLinearGradient(0, py - thickness * 0.5, 0, py + thickness * 0.5);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(0.25, colorHex);
    grad.addColorStop(0.75, colorHex);
    grad.addColorStop(1, "rgba(0,0,0,0)");

    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = grad;
    ctx.fillRect(0, py - thickness * 0.5, w, thickness);
    ctx.restore();

    this._redrawAlbedoTexture();
  }

  clearPaint() {
    this.paintCtx.clearRect(0, 0, this.paintCanvas.width, this.paintCanvas.height);
    this._redrawAlbedoTexture();
  }

  /**
   * 建立高解析度雙面封閉水密陶坯幾何體與 PBR 材質
   */
  _initClayMesh() {
    const segs = this.radialSegments;
    const cols = segs + 1;
    const rows = this.profileCount;

    const vertexCount = rows * cols;
    const positions = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);
    const indices = [];

    for (let r = 0; r < rows; r++) {
      // 計算合理的垂直 UV（讓外壁與內壁都對齊 0..1）
      let vCoord = 0;
      if (r === 0) {
        vCoord = 0;
      } else if (r <= this.numLayers) {
        vCoord = (r - 1) / (this.numLayers - 1);
      } else if (r <= this.numLayers + 2) {
        vCoord = 1;
      } else if (r <= this.numLayers * 2 + 2) {
        vCoord = 1 - (r - (this.numLayers + 3)) / (this.numLayers - 1);
      } else {
        vCoord = 0;
      }

      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        uvs[idx * 2] = c / segs;
        uvs[idx * 2 + 1] = vCoord;
      }
    }

    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < segs; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = (r + 1) * cols + c;
        const e = d + 1;
        // 逆時針繞序（CCW）使外壁法線朝外、內壁法線朝內
        indices.push(a, d, b);
        indices.push(b, d, e);
      }
    }

    this.clayGeometry = new THREE.BufferGeometry();
    this.clayGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.clayGeometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    this.clayGeometry.setIndex(indices);

    this.clayMaterial = new THREE.MeshPhysicalMaterial({
      map: this.albedoTexture,
      bumpMap: this.bumpTexture,
      bumpScale: 0.028,
      roughness: 0.44,
      metalness: 0.02,
      clearcoat: 0.35, // 濕潤陶土表面微水光
      clearcoatRoughness: 0.32,
      emissive: new THREE.Color("#000000"),
      emissiveIntensity: 0,
    });

    this.clayMesh = new THREE.Mesh(this.clayGeometry, this.clayMaterial);
    this.clayMesh.castShadow = true;
    this.clayMesh.receiveShadow = true;
    this.wheelGroup.add(this.clayMesh);
  }

  /**
   * 建構 3D 接觸高度指示環（滑鼠懸停在陶坯上時顯示）
   */
  _initHoverRing() {
    const geo = new THREE.TorusGeometry(1.2, 0.018, 12, 64);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: "#ff9b5e",
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.hoverRing = new THREE.Mesh(geo, mat);
    this.hoverRing.visible = false;
    this.scene.add(this.hoverRing);
  }

  updateHoverRing(visible, normY = 0.5, tool = "shape") {
    if (!visible) {
      this.hoverRing.visible = false;
      return;
    }
    const idx = Math.max(0, Math.min(this.numLayers - 1, Math.round(normY * (this.numLayers - 1))));
    const r = this.physics.outerR[idx] + 0.06;
    const y = normY * this.physics.height;

    this.hoverRing.visible = true;
    this.hoverRing.position.set(0, y, 0);
    this.hoverRing.scale.set(r / 1.2, 1, r / 1.2);

    // 依工具切換指示環色調
    const colorMap = {
      water: "#4cc9f0",
      smooth: "#72efdd",
      trim: "#f72585",
      hollow: "#ffd166",
      center: "#80ed99",
    };
    this.hoverRing.material.color.set(colorMap[tool] || "#ff9b5e");
  }

  /**
   * 建構 3D 水花與泥漿飛濺粒子系統
   */
  _initSplashParticles() {
    this.maxParticles = 160;
    const positions = new Float32Array(this.maxParticles * 3);
    this.particleVel = new Float32Array(this.maxParticles * 3);
    this.particleLife = new Float32Array(this.maxParticles);

    for (let i = 0; i < this.maxParticles; i++) {
      positions[i * 3 + 1] = -10;
      this.particleLife[i] = 0;
    }

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    this.particleMat = new THREE.PointsMaterial({
      color: "#e6f6ff",
      size: 0.085,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });

    this.particlePoints = new THREE.Points(this.particleGeo, this.particleMat);
    this.scene.add(this.particlePoints);
    this.particleCursor = 0;
  }

  /**
   * 沿轉盤切線發射水珠或泥漿粒子
   */
  emitSplash(normY, intensity = 0.5, isWater = false) {
    const count = Math.ceil(intensity * (isWater ? 8 : 3));
    const pos = this.particleGeo.attributes.position.array;
    const idx = Math.max(0, Math.min(this.numLayers - 1, Math.round(normY * (this.numLayers - 1))));
    const r = this.physics.outerR[idx];
    const y = normY * this.physics.height;
    const speed = Math.max(1.2, (this.physics.currentRpm / 60) * 1.4);

    this.particleMat.color.set(isWater ? "#b8ecff" : "#d9b69a");

    for (let k = 0; k < count; k++) {
      const p = this.particleCursor;
      this.particleCursor = (this.particleCursor + 1) % this.maxParticles;

      const angle = Math.random() * Math.PI * 2;
      pos[p * 3] = Math.cos(angle) * (r + 0.04);
      pos[p * 3 + 1] = y + (Math.random() - 0.5) * 0.2;
      pos[p * 3 + 2] = Math.sin(angle) * (r + 0.04);

      // 切線 + 徑向外拋速度
      const tx = -Math.sin(angle) * speed;
      const tz = Math.cos(angle) * speed;
      this.particleVel[p * 3] = tx + Math.cos(angle) * (0.7 + Math.random() * 0.9);
      this.particleVel[p * 3 + 1] = 0.6 + Math.random() * 1.3;
      this.particleVel[p * 3 + 2] = tz + Math.sin(angle) * (0.7 + Math.random() * 0.9);

      this.particleLife[p] = 0.45 + Math.random() * 0.45;
    }
    this.particleGeo.attributes.position.needsUpdate = true;
  }

  _updateParticles(dt) {
    const pos = this.particleGeo.attributes.position.array;
    let active = false;

    for (let i = 0; i < this.maxParticles; i++) {
      if (this.particleLife[i] > 0) {
        active = true;
        this.particleLife[i] -= dt;
        this.particleVel[i * 3 + 1] -= 6.8 * dt; // 重力加速度
        pos[i * 3] += this.particleVel[i * 3] * dt;
        pos[i * 3 + 1] += this.particleVel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += this.particleVel[i * 3 + 2] * dt;

        if (this.particleLife[i] <= 0 || pos[i * 3 + 1] < -0.65) {
          this.particleLife[i] = 0;
          pos[i * 3 + 1] = -10;
        }
      }
    }

    if (active) {
      this.particleGeo.attributes.position.needsUpdate = true;
    }
  }

  /**
   * 將物理引擎的每層內外半徑、高度、偏心搖晃與拉坯紋路即時同步到 3D 頂點
   */
  syncMeshFromPhysics() {
    const p = this.physics;
    const N = this.numLayers;
    const segs = this.radialSegments;
    const cols = segs + 1;
    const pos = this.clayGeometry.attributes.position.array;

    const dy = p.height / (N - 1);

    // 寫入一整圈頂點的輔助函式
    const writeRing = (rowIdx, y, radius, wobbleAmp, wobblePhase, grooveOffset) => {
      for (let c = 0; c < cols; c++) {
        const theta = (c / segs) * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        // 偏心搖晃位移 + 細微拉坯螺旋紋
        const spiral = grooveOffset * 0.018 * Math.sin(theta * 1 + rowIdx * 0.5);
        const effR = Math.max(0, radius + spiral);
        const wx = wobbleAmp * Math.cos(wobblePhase);
        const wz = wobbleAmp * Math.sin(wobblePhase);

        const vIdx = (rowIdx * cols + c) * 3;
        pos[vIdx] = cosT * effR + wx;
        pos[vIdx + 1] = y;
        pos[vIdx + 2] = sinT * effR + wz;
      }
    };

    let row = 0;

    // 1. 底部中心點 (y = 0)
    writeRing(row++, 0, 0, 0, 0, 0);

    // 2. 外壁（從底層 0 到頂層 N-1）
    for (let i = 0; i < N; i++) {
      writeRing(row++, i * dy, p.outerR[i], p.wobbleAmp[i], p.wobblePhase[i], p.groove[i]);
    }

    // 3. 圓潤頂部口緣（2 個圓弧過渡層，消除尖銳邊角）
    const topOut = p.outerR[N - 1];
    const topIn = p.innerR[N - 1];
    const lipMid = (topOut + topIn) * 0.5;
    const lipHalf = Math.max(0.02, (topOut - topIn) * 0.5);
    const topWobble = p.wobbleAmp[N - 1];
    const topPhase = p.wobblePhase[N - 1];

    writeRing(row++, p.height + lipHalf * 0.42, lipMid + lipHalf * 0.45, topWobble, topPhase, 0);
    writeRing(row++, p.height + lipHalf * 0.42, lipMid - lipHalf * 0.45, topWobble, topPhase, 0);

    // 4. 內壁（從頂層 N-1 往下到空腔底層）
    const floorY = p.floorLayer * dy;
    for (let i = N - 1; i >= 0; i--) {
      if (i > p.floorLayer) {
        writeRing(row++, i * dy, p.innerR[i], p.wobbleAmp[i] * 0.85, p.wobblePhase[i], p.groove[i] * 0.5);
      } else {
        // 縮回空腔底面中心附近，保持拓撲平順
        const ratio = p.floorLayer > 0 ? i / p.floorLayer : 0;
        const bottomR = p.innerR[Math.min(N - 1, p.floorLayer + 1)] * ratio * 0.7;
        writeRing(row++, floorY, bottomR, 0, 0, 0);
      }
    }

    // 5. 內部空腔底面正中心
    writeRing(row++, floorY, 0, 0, 0, 0);

    this.clayGeometry.attributes.position.needsUpdate = true;
    this.clayGeometry.computeVertexNormals();

    // 依據表面含水量即時調整濕潤反光（拉坯階段）
    if (!this.isGlazed) {
      const clay = CLAY_PRESETS[this.currentClay] || CLAY_PRESETS.terracotta;
      const avgMoist = p.getAverageMoisture();
      // 含水高：粗糙度降低、水光 clearcoat 提高
      this.clayMaterial.roughness = clay.roughness + (1 - avgMoist) * 0.34 - avgMoist * 0.14;
      this.clayMaterial.clearcoat = avgMoist * 0.58;
      this.clayMaterial.clearcoatRoughness = 0.55 - avgMoist * 0.35;
    }
  }

  /**
   * 切換陶土原料
   */
  setClayType(clayKey) {
    if (!CLAY_PRESETS[clayKey]) return;
    this.currentClay = clayKey;
    if (!this.isGlazed) {
      this._redrawAlbedoTexture();
      const clay = CLAY_PRESETS[clayKey];
      this.clayMaterial.metalness = clay.metalness;
      this.clayMaterial.bumpScale = 0.028;
    }
  }

  /**
   * 切換為拉坯階段（生坯狀態）或上釉階段
   */
  setStage(stage) {
    if (stage === "glazing") {
      this.isGlazed = true;
      this.applyGlazeMaterial(this.currentGlaze, this.isFired);
    } else {
      this.isGlazed = false;
      this.isFired = false;
      this.clayMaterial.emissive.set("#000000");
      this.clayMaterial.emissiveIntensity = 0;
      this.clayMaterial.bumpScale = 0.028;
      this.kilnLight.intensity = 0;
      this._redrawAlbedoTexture();
    }
  }

  /**
   * 套用指定釉色（未燒製前呈啞光釉漿感，窯燒後呈晶瑩玻璃釉光）
   */
  applyGlazeMaterial(glazeKey, fired = false) {
    if (!GLAZE_PRESETS[glazeKey]) return;
    this.currentGlaze = glazeKey;
    this.isGlazed = true;
    this.isFired = fired;

    const g = GLAZE_PRESETS[glazeKey];
    this._redrawAlbedoTexture();

    if (fired) {
      this.clayMaterial.roughness = g.roughness;
      this.clayMaterial.metalness = g.metalness;
      this.clayMaterial.clearcoat = g.clearcoat;
      this.clayMaterial.clearcoatRoughness = 0.06;
      this.clayMaterial.bumpScale = 0.008;
    } else {
      // 上釉未燒（生釉粉感）
      this.clayMaterial.roughness = 0.58;
      this.clayMaterial.metalness = g.metalness * 0.3;
      this.clayMaterial.clearcoat = 0.12;
      this.clayMaterial.clearcoatRoughness = 0.45;
      this.clayMaterial.bumpScale = 0.018;
    }
  }

  /**
   * 設定窯燒高溫發光進度 [0, 1]
   */
  setKilnGlow(heatRatio) {
    if (heatRatio <= 0.01) {
      this.clayMaterial.emissive.set("#000000");
      this.clayMaterial.emissiveIntensity = 0;
      this.kilnLight.intensity = 0;
      return;
    }
    // 模擬黑體高溫輻射：暗紅 -> 亮橘 -> 金黃
    const color = new THREE.Color().setHSL(0.03 + heatRatio * 0.075, 1.0, 0.38 + heatRatio * 0.25);
    this.clayMaterial.emissive.copy(color);
    this.clayMaterial.emissiveIntensity = heatRatio * 2.4;
    this.kilnLight.color.copy(color);
    this.kilnLight.intensity = heatRatio * 6.5;
  }

  /**
   * 每幀渲染更新
   */
  render(dt) {
    // 轉盤與陶坯同步旋轉
    this.wheelGroup.rotation.y = this.physics.wheelAngle;
    this._updateParticles(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * 在拍照或錄影畫布下方繪製低調浮水印（FB 粉絲專頁與 Copyright 分開獨立控制）
   */
  _drawOverlayWatermark(ctx, width, height, { showFb = true, showCopyright = true } = {}) {
    if (!showFb && !showCopyright) return;

    const scale = Math.max(0.75, Math.min(width, height) / 1080);
    const bottomPad = Math.round(24 * scale);
    const lineGap = Math.round(22 * scale);

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 6 * scale;

    let currentY = height - bottomPad;

    // 1. Copyright © Liyuchiutiger Gongminshen（最下方）
    if (showCopyright) {
      ctx.font = `500 ${Math.round(16 * scale)}px "Noto Sans TC", sans-serif`;
      ctx.fillStyle = "rgba(214, 200, 186, 0.62)";
      ctx.fillText("Copyright © Liyuchiutiger Gongminshen", width * 0.5, currentY);
      currentY -= lineGap;
    }

    // 2. FB 粉絲專頁 ICON + 快樂鯉魚秋老虎（在 Copyright 上方）
    if (showFb) {
      const fontSize = Math.round(18 * scale);
      ctx.font = `500 ${fontSize}px "Noto Sans TC", sans-serif`;
      const label = "快樂鯉魚秋老虎";
      const textW = ctx.measureText(label).width;
      const iconR = 9 * scale;
      const gap = 8 * scale;
      const totalW = iconR * 2 + gap + textW;
      const startX = width * 0.5 - totalW * 0.5;

      // 低調圓形 Facebook 圖示
      ctx.beginPath();
      ctx.arc(startX + iconR, currentY, iconR, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(205, 194, 182, 0.68)";
      ctx.fill();

      ctx.font = `700 ${Math.round(14 * scale)}px sans-serif`;
      ctx.fillStyle = "rgba(24, 20, 17, 0.92)";
      ctx.fillText("f", startX + iconR + 0.5 * scale, currentY + 1 * scale);

      // 粉絲專頁名稱
      ctx.font = `500 ${fontSize}px "Noto Sans TC", sans-serif`;
      ctx.fillStyle = "rgba(222, 210, 198, 0.72)";
      ctx.textAlign = "left";
      ctx.fillText(label, startX + iconR * 2 + gap, currentY);
    }

    ctx.restore();
  }

  /**
   * 依指定尺寸與可選取景範圍拍攝高畫質作品照，並回傳 PNG Data URL
   * @param {number} targetW 輸出寬度
   * @param {number} targetH 輸出高度
   * @param {{ showFb?: boolean, showCopyright?: boolean }} overlayOptions
   * @param {{ x: number, y: number, w: number, h: number } | null} cropNorm 正規化取景框範圍 [0..1]
   */
  captureSnapshot(targetW, targetH, overlayOptions = {}, cropNorm = null) {
    const prevRing = this.hoverRing.visible;
    this.hoverRing.visible = false;

    const origW = this.container.clientWidth;
    const origH = this.container.clientHeight;
    const origPixelRatio = this.renderer.getPixelRatio();

    const w = Math.max(256, Math.min(3840, Math.round(targetW || origW)));
    const h = Math.max(256, Math.min(3840, Math.round(targetH || origH)));

    const outCanvas = document.createElement("canvas");
    outCanvas.width = w;
    outCanvas.height = h;
    const ctx = outCanvas.getContext("2d");

    if (cropNorm) {
      // 有自訂取景框：使用 2x 超取樣渲染原視角畫面，再精準裁切取景範圍輸出，畫質銳利且所見即所得
      this.renderer.setPixelRatio(Math.min(2, Math.max(origPixelRatio, 2)));
      this.renderer.setSize(origW, origH, false);
      this.renderer.render(this.scene, this.camera);

      const src = this.renderer.domElement;
      const sx = cropNorm.x * src.width;
      const sy = cropNorm.y * src.height;
      const sw = cropNorm.w * src.width;
      const sh = cropNorm.h * src.height;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    } else {
      // 無取景框：暫時切換為指定輸出解析度直接渲染高畫質 3D 畫面
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      ctx.drawImage(this.renderer.domElement, 0, 0, w, h);
    }

    this._drawOverlayWatermark(ctx, w, h, overlayOptions);
    const dataUrl = outCanvas.toDataURL("image/png");

    // 立即還原原本視窗尺寸與相機長寬比
    this.renderer.setPixelRatio(origPixelRatio);
    this.renderer.setSize(origW, origH, false);
    this.camera.aspect = origW / origH;
    this.camera.updateProjectionMatrix();
    this.hoverRing.visible = prevRing;
    this.renderer.render(this.scene, this.camera);

    return dataUrl;
  }

  /**
   * 供錄影時每幀將 3D 畫布（或自訂取景框範圍）繪製至指定尺寸的錄影畫布
   */
  renderFrameToCanvas(targetCanvas, targetCtx, overlayOptions = {}, cropNorm = null) {
    const src = this.renderer.domElement;
    const sw = src.width;
    const sh = src.height;
    const dw = targetCanvas.width;
    const dh = targetCanvas.height;

    if (cropNorm) {
      const sx = cropNorm.x * sw;
      const sy = cropNorm.y * sh;
      const cw = cropNorm.w * sw;
      const ch = cropNorm.h * sh;
      targetCtx.drawImage(src, sx, sy, cw, ch, 0, 0, dw, dh);
    } else {
      const srcAspect = sw / sh;
      const dstAspect = dw / dh;

      let sx = 0;
      let sy = 0;
      let sWidth = sw;
      let sHeight = sh;

      if (srcAspect > dstAspect) {
        sWidth = sh * dstAspect;
        sx = (sw - sWidth) * 0.5;
      } else if (srcAspect < dstAspect) {
        sHeight = sw / dstAspect;
        sy = (sh - sHeight) * 0.5;
      }

      targetCtx.drawImage(src, sx, sy, sWidth, sHeight, 0, 0, dw, dh);
    }

    this._drawOverlayWatermark(targetCtx, dw, dh, overlayOptions);
  }

  /**
   * 匯出標準 Wavefront .OBJ 3D 模型字串
   */
  exportOBJ() {
    const pos = this.clayGeometry.attributes.position;
    const index = this.clayGeometry.index;
    const lines = ["# WheelThrowing3D Exported Ceramic Mesh", "o WheelThrowing3D_Pottery"];

    for (let i = 0; i < pos.count; i++) {
      lines.push(`v ${pos.getX(i).toFixed(4)} ${pos.getY(i).toFixed(4)} ${pos.getZ(i).toFixed(4)}`);
    }
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i) + 1;
      const b = index.getX(i + 1) + 1;
      const c = index.getX(i + 2) + 1;
      lines.push(`f ${a} ${b} ${c}`);
    }
    return lines.join("\n");
  }

  resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    const prevPortrait = this.camera.aspect < 0.85;
    const nextAspect = w / h;
    const nextPortrait = nextAspect < 0.85;

    this.camera.aspect = nextAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this._updateDefaultCameraForAspect(nextAspect);

    // 裝置旋轉（橫式↔直式）時自動調整至最適合該方向的鏡頭距離
    if (prevPortrait !== nextPortrait) {
      this.resetCamera();
    }
  }
}
