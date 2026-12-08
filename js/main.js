/**
 * WheelThrowing3D - 主應用程式控制器
 * 串接手拉坯物理引擎、3D PBR 場景、程序化音效、上釉窯燒與響應式互動
 */

import * as THREE from "three";
import { PotteryPhysics } from "./physics/PotteryPhysics.js";
import { PotteryScene, CLAY_PRESETS, GLAZE_PRESETS } from "./scene/PotteryScene.js";
import { PotteryAudio } from "./audio/PotteryAudio.js";
import { MascotController } from "./ui/MascotController.js";

class WheelThrowingApp {
  constructor() {
    this.container = document.getElementById("canvas-container");
    this.physics = new PotteryPhysics(68);
    this.scene3d = new PotteryScene(this.container, this.physics);
    this.audio = new PotteryAudio();
    this.mascot = new MascotController(document.getElementById("mascot-widget"));

    // 互動狀態
    this.stage = "throwing"; // 'throwing' | 'glazing'
    this.activeTool = "shape";
    this.paintMode = false;
    this.paintColor = "#1e3a8a";
    this.orbitMode = false;
    this.isFiringKiln = false;

    this.force = 0.6;
    this.brushRadius = 0.5;

    // 指標拉坯狀態
    this.isPointerDown = false;
    this.activePointerId = null;
    this.lastPointer = new THREE.Vector2();
    this.lastRadialDist = null;
    this.lastNormY = 0.5;
    this.didModifyThisStroke = false;
    this.lastFrictionSound = 0;

    // Raycaster 與投影輔助平面
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.dragPlane = new THREE.Plane();
    this.intersectPt = new THREE.Vector3();

    this._cacheElements();
    this._bindUI();
    this._bindCanvasInteraction();
    this._updateUndoRedoButtons();

    // 關閉載入遮罩並啟動主迴圈
    setTimeout(() => {
      const overlay = document.getElementById("loading-overlay");
      if (overlay) overlay.classList.add("fade-out");
    }, 350);

    this.clock = new THREE.Clock();
    this._animate();
  }

  _cacheElements() {
    this.elHudRpm = document.getElementById("hud-rpm");
    this.elHudMoisture = document.getElementById("hud-moisture");
    this.elHudHeight = document.getElementById("hud-height");
    this.elHudStability = document.getElementById("hud-stability");
    this.elHudStabilityPill = this.elHudStability.closest(".hud-pill");

    this.btnUndo = document.getElementById("btn-undo");
    this.btnRedo = document.getElementById("btn-redo");
    this.btnCameraMode = document.getElementById("btn-camera-mode");
    this.btnAudio = document.getElementById("btn-audio");
    this.btnPaintMode = document.getElementById("btn-paint-mode");
    this.btnFireKiln = document.getElementById("btn-fire-kiln");
    this.elKilnStatus = document.getElementById("kiln-status");
    this.elKilnTempText = document.getElementById("kiln-temp-text");

    this.leftPanel = document.getElementById("left-panel");
    this.rightPanel = document.getElementById("right-panel");
    this.throwingTools = document.getElementById("throwing-tools");
    this.glazingTools = document.getElementById("glazing-tools");
    this.toastContainer = document.getElementById("toast-container");
  }

  _bindUI() {
    // 1. 創作階段切換（拉坯塑形 / 上釉窯燒）
    document.querySelectorAll(".stage-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.isFiringKiln) return;
        const nextStage = btn.dataset.stage;
        if (nextStage === this.stage) return;

        this.stage = nextStage;
        document.querySelectorAll(".stage-btn").forEach((b) => b.classList.toggle("active", b === btn));

        if (this.stage === "glazing") {
          this.throwingTools.classList.add("hidden");
          this.glazingTools.classList.remove("hidden");
          this.scene3d.setStage("glazing");
          // 上釉模式放慢轉速以便觀賞與彩繪
          this._setSpeedUI(35);
          this.showToast("fa-solid fa-fire-flame-curved", "已進入上釉窯燒模式，選擇釉色或彩繪後即可入窯！");
        } else {
          this.glazingTools.classList.add("hidden");
          this.throwingTools.classList.remove("hidden");
          this.paintMode = false;
          this.btnPaintMode.classList.remove("active");
          this.scene3d.setStage("throwing");
          this._setSpeedUI(120);
          this.showToast("fa-solid fa-hand-sparkles", "已切回拉坯塑形模式");
        }
      });
    });

    // 2. 拉坯工具選擇
    document.querySelectorAll(".tool-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeTool = btn.dataset.tool;
        document.querySelectorAll(".tool-btn").forEach((b) => b.classList.toggle("active", b === btn));
        // 若剛才在視角模式，點擊工具自動切回塑形模式
        if (this.orbitMode) this._setOrbitMode(false);
      });
    });

    // 3. 快速範本按鈕
    document.querySelectorAll(".chip-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.isFiringKiln) return;
        const preset = btn.dataset.preset;
        this.physics.loadPreset(preset, true);
        this.scene3d.syncMeshFromPhysics();
        this._updateUndoRedoButtons();
        this.showToast("fa-solid fa-shapes", `已套用範本：${btn.textContent.trim()}`);
      });
    });

    // 4. 釉色選擇
    document.querySelectorAll(".glaze-swatch").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.isFiringKiln) return;
        const glazeKey = btn.dataset.glaze;
        document.querySelectorAll(".glaze-swatch").forEach((b) => b.classList.toggle("active", b === btn));
        this.scene3d.applyGlazeMaterial(glazeKey, this.scene3d.isFired);
        this.showToast("fa-solid fa-palette", `已上釉：${GLAZE_PRESETS[glazeKey].name}`);
      });
    });

    // 5. 彩繪開關與色票
    this.btnPaintMode.addEventListener("click", () => {
      this.paintMode = !this.paintMode;
      this.btnPaintMode.classList.toggle("active", this.paintMode);
      this.btnPaintMode.innerHTML = this.paintMode
        ? '<i class="fa-solid fa-brush"></i><span>彩繪中（拖曳坯體繪製）</span>'
        : '<i class="fa-solid fa-brush"></i><span>開啟環帶彩繪</span>';
      if (this.paintMode && this.orbitMode) {
        this._setOrbitMode(false);
      }
    });

    document.getElementById("paint-color").addEventListener("input", (e) => {
      this.paintColor = e.target.value;
    });

    document.getElementById("btn-clear-paint").addEventListener("click", () => {
      this.scene3d.clearPaint();
      this.showToast("fa-solid fa-eraser", "已清除手繪彩繪紋飾");
    });

    // 6. 入窯高溫燒製按鈕
    this.btnFireKiln.addEventListener("click", () => this._startKilnFiring());

    // 7. 物理與機台滑桿
    const sliderSpeed = document.getElementById("slider-speed");
    sliderSpeed.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      this.physics.targetRpm = val;
      document.getElementById("val-speed").textContent = `${val} RPM`;
    });

    const sliderForce = document.getElementById("slider-force");
    sliderForce.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      this.force = val / 100;
      document.getElementById("val-force").textContent = `${val}%`;
    });

    const sliderRadius = document.getElementById("slider-radius");
    sliderRadius.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      this.brushRadius = val / 100;
      document.getElementById("val-radius").textContent = `${val}%`;
    });

    document.getElementById("toggle-physics-realism").addEventListener("change", (e) => {
      this.physics.realismEnabled = e.target.checked;
      this.showToast(
        "fa-solid fa-atom",
        e.target.checked ? "已開啟真實離心力與重力模擬" : "已切換為輕鬆輔助物理模式"
      );
    });

    // 8. 陶土原料選擇
    document.querySelectorAll(".clay-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const clayKey = btn.dataset.clay;
        document.querySelectorAll(".clay-btn").forEach((b) => b.classList.toggle("active", b === btn));
        this.scene3d.setClayType(clayKey);
        this.showToast("fa-solid fa-mountain", `已更換原料：${CLAY_PRESETS[clayKey].name}`);
      });
    });

    // 9. 頂部快捷鍵
    this.btnUndo.addEventListener("click", () => {
      if (this.physics.undo()) {
        this.scene3d.syncMeshFromPhysics();
        this._updateUndoRedoButtons();
      }
    });

    this.btnRedo.addEventListener("click", () => {
      if (this.physics.redo()) {
        this.scene3d.syncMeshFromPhysics();
        this._updateUndoRedoButtons();
      }
    });

    this.btnCameraMode.addEventListener("click", () => {
      this._setOrbitMode(!this.orbitMode);
    });

    document.getElementById("btn-reset-view").addEventListener("click", () => {
      this.scene3d.resetCamera();
    });

    this.btnAudio.addEventListener("click", () => {
      const on = this.audio.toggle();
      this.btnAudio.classList.toggle("active", on);
      this.btnAudio.innerHTML = on
        ? '<i class="fa-solid fa-volume-high"></i>'
        : '<i class="fa-solid fa-volume-xmark"></i>';
      this.showToast(on ? "fa-solid fa-volume-high" : "fa-solid fa-volume-xmark", on ? "陶藝環境音效已開啟" : "音效已靜音");
    });

    // 說明彈窗
    const helpModal = document.getElementById("help-modal");
    document.getElementById("btn-help").addEventListener("click", () => helpModal.classList.remove("hidden"));
    document.getElementById("btn-close-help").addEventListener("click", () => helpModal.classList.add("hidden"));
    helpModal.addEventListener("click", (e) => {
      if (e.target === helpModal) helpModal.classList.add("hidden");
    });

    // 手機版工具抽屜切換
    const btnTogglePanels = document.getElementById("btn-toggle-panels");
    btnTogglePanels.addEventListener("click", () => {
      const isOpen = this.leftPanel.classList.toggle("mobile-open");
      this.rightPanel.classList.toggle("mobile-open", isOpen);
      btnTogglePanels.classList.toggle("active", isOpen);
    });

    // 10. 作品管理：截圖、OBJ 匯出、重取新泥團
    document.getElementById("btn-snapshot").addEventListener("click", () => {
      const dataUrl = this.scene3d.captureSnapshot();
      const link = document.createElement("a");
      link.download = `WheelThrowing3D_${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      this.showToast("fa-solid fa-camera", "已儲存高畫質作品照片 (PNG)");
    });

    document.getElementById("btn-export-obj").addEventListener("click", () => {
      const objText = this.scene3d.exportOBJ();
      const blob = new Blob([objText], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = `WheelThrowing3D_${Date.now()}.obj`;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.showToast("fa-solid fa-cube", "已匯出 3D 模型檔案 (.obj)");
    });

    document.getElementById("btn-reset-clay").addEventListener("click", () => {
      if (this.isFiringKiln) return;
      this.physics.loadPreset("cylinder", true);
      this.scene3d.clearPaint();
      this.scene3d.setStage(this.stage);
      this.scene3d.syncMeshFromPhysics();
      this._updateUndoRedoButtons();
      this.showToast("fa-solid fa-arrows-rotate", "已重新放置全新的濕潤陶土團");
    });

    // 鍵盤快捷鍵
    window.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        this.btnUndo.click();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        this.btnRedo.click();
      }
    });
  }

  _setSpeedUI(rpm) {
    this.physics.targetRpm = rpm;
    const slider = document.getElementById("slider-speed");
    if (slider) slider.value = rpm;
    const label = document.getElementById("val-speed");
    if (label) label.textContent = `${rpm} RPM`;
  }

  _setOrbitMode(enabled) {
    this.orbitMode = enabled;
    this.scene3d.setOrbitOnlyMode(enabled);
    this.btnCameraMode.classList.toggle("active", enabled);
    if (enabled) {
      this.scene3d.updateHoverRing(false);
      this.showToast("fa-solid fa-video", "已切換為「旋轉視角模式」，拖曳可 360° 欣賞");
    } else {
      this.showToast("fa-solid fa-hand", "已切回「互動塑形模式」");
    }
  }

  _updateUndoRedoButtons() {
    this.btnUndo.disabled = !this.physics.canUndo();
    this.btnRedo.disabled = !this.physics.canRedo();
  }

  /**
   * 綁定 3D 畫布指標事件（精準 3D Raycasting 塑形與環帶彩繪）
   */
  _bindCanvasInteraction() {
    const dom = this.scene3d.renderer.domElement;

    dom.addEventListener("pointerdown", (e) => {
      // 僅處理左鍵或單指觸控；右鍵留給 OrbitControls 旋轉鏡頭
      if (e.button !== 0 || this.orbitMode || this.isFiringKiln) return;
      if (this.stage === "glazing" && !this.paintMode) return;

      const hit = this._raycastClay(e.clientX, e.clientY);
      if (!hit) return;

      this.isPointerDown = true;
      this.activePointerId = e.pointerId;
      this.didModifyThisStroke = false;
      this.lastPointer.set(e.clientX, e.clientY);

      // 建立面向鏡頭且通過中心軸的虛擬拖曳平面，確保任何視角下拖曳都精準直覺
      const camDir = new THREE.Vector3();
      this.scene3d.camera.getWorldDirection(camDir);
      camDir.y = 0;
      camDir.normalize();
      this.dragPlane.setFromNormalAndCoplanarPoint(camDir, new THREE.Vector3(0, hit.point.y, 0));

      const worldPt = this._projectToDragPlane(e.clientX, e.clientY) || hit.point;
      this.lastRadialDist = Math.hypot(worldPt.x, worldPt.z);
      this.lastNormY = Math.max(0, Math.min(1, worldPt.y / this.physics.height));

      if (this.stage === "glazing" && this.paintMode) {
        this.scene3d.paintBand(this.lastNormY, this.paintColor, this.brushRadius);
      }

      if (dom.setPointerCapture) {
        try {
          dom.setPointerCapture(e.pointerId);
        } catch (_) {}
      }
    });

    dom.addEventListener("pointermove", (e) => {
      if (this.orbitMode || this.isFiringKiln) return;

      // 未按下時更新懸停指示環
      if (!this.isPointerDown) {
        if (this.stage === "throwing" || this.paintMode) {
          const hit = this._raycastClay(e.clientX, e.clientY);
          if (hit) {
            const normY = Math.max(0, Math.min(1, hit.point.y / this.physics.height));
            this.scene3d.updateHoverRing(true, normY, this.stage === "glazing" ? "trim" : this.activeTool);
          } else {
            this.scene3d.updateHoverRing(false);
          }
        }
        return;
      }

      if (e.pointerId !== this.activePointerId) return;

      const worldPt = this._projectToDragPlane(e.clientX, e.clientY);
      if (!worldPt) return;

      const currRadial = Math.hypot(worldPt.x, worldPt.z);
      const currNormY = Math.max(0, Math.min(1, worldPt.y / this.physics.height));
      const deltaRadial = currRadial - (this.lastRadialDist ?? currRadial);
      const deltaY = currNormY - this.lastNormY;

      this.lastRadialDist = currRadial;
      this.lastNormY = currNormY;
      this.lastPointer.set(e.clientX, e.clientY);

      this.scene3d.updateHoverRing(true, currNormY, this.stage === "glazing" ? "trim" : this.activeTool);

      if (this.stage === "glazing" && this.paintMode) {
        this.scene3d.paintBand(currNormY, this.paintColor, this.brushRadius);
        return;
      }

      // 拉坯物理作用
      const result = this.physics.applyTool({
        tool: this.activeTool,
        normY: currNormY,
        deltaRadial,
        deltaY,
        force: this.force,
        brushRadius: this.brushRadius,
        dt: 0.016,
      });

      this.didModifyThisStroke = true;
      this.lastFrictionSound = result.frictionSound;
      this.scene3d.syncMeshFromPhysics();

      if (result.splashIntensity > 0.12 && this.physics.currentRpm > 12) {
        this.scene3d.emitSplash(currNormY, result.splashIntensity, this.activeTool === "water");
      }
    });

    const endStroke = (e) => {
      if (!this.isPointerDown || (e.pointerId !== undefined && e.pointerId !== this.activePointerId)) return;
      this.isPointerDown = false;
      this.activePointerId = null;
      this.physics.endTouch();
      this.lastFrictionSound = 0;

      if (this.didModifyThisStroke && this.stage === "throwing") {
        this.physics.saveSnapshot();
        this._updateUndoRedoButtons();
      }
    };

    dom.addEventListener("pointerup", endStroke);
    dom.addEventListener("pointercancel", endStroke);
    dom.addEventListener("pointerleave", () => {
      if (!this.isPointerDown) this.scene3d.updateHoverRing(false);
    });
  }

  _raycastClay(clientX, clientY) {
    const rect = this.scene3d.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.scene3d.camera);

    const hits = this.raycaster.intersectObject(this.scene3d.clayMesh, false);
    return hits.length > 0 ? hits[0] : null;
  }

  _projectToDragPlane(clientX, clientY) {
    const rect = this.scene3d.renderer.domElement.getBoundingClientRect();
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.scene3d.camera);

    if (this.raycaster.ray.intersectPlane(this.dragPlane, this.intersectPt)) {
      return this.intersectPt;
    }
    return null;
  }

  /**
   * 執行高溫入窯燒製特效動畫（25°C -> 1280°C -> 晶瑩釉面出窯）
   */
  _startKilnFiring() {
    if (this.isFiringKiln) return;
    this.isFiringKiln = true;
    this.btnFireKiln.disabled = true;
    this.elKilnStatus.classList.remove("hidden");
    this._setSpeedUI(18);

    const duration = 4200; // 4.2 秒完成升溫與降溫出窯
    const startTime = performance.now();

    const stepKiln = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      let heat = 0;
      let tempC = 25;

      if (t < 0.6) {
        // 升溫階段：25°C -> 1280°C
        const p = t / 0.6;
        heat = Math.pow(p, 1.35);
        tempC = Math.round(25 + heat * 1255);
        this.elKilnTempText.textContent = `高溫窯燒升溫中 ${tempC}°C`;
      } else {
        // 降溫出窯階段，切換為晶瑩釉光材質
        if (!this.scene3d.isFired) {
          this.scene3d.applyGlazeMaterial(this.scene3d.currentGlaze, true);
        }
        const p = (t - 0.6) / 0.4;
        heat = Math.max(0, 1 - Math.pow(p, 0.85));
        tempC = Math.round(25 + heat * 1255);
        this.elKilnTempText.textContent = `退火冷卻定釉中 ${tempC}°C`;
      }

      this.scene3d.setKilnGlow(heat);

      if (t < 1) {
        requestAnimationFrame(stepKiln);
      } else {
        this.scene3d.setKilnGlow(0);
        this.isFiringKiln = false;
        this.btnFireKiln.disabled = false;
        this.elKilnTempText.textContent = "窯燒完成！1280°C 精品瓷器已出窯";
        this.audio.playCeramicChime();
        this.showToast("fa-solid fa-award", "1280°C 窯燒完成！歡迎旋轉視角欣賞釉面光澤或拍攝作品照");
      }
    };

    requestAnimationFrame(stepKiln);
  }

  /**
   * 主動畫與物理更新迴圈
   */
  _animate() {
    requestAnimationFrame(() => this._animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);

    // 若持續按住「加水／向上拉高／開孔掏空／定心／海綿」，即使滑鼠停住也持續施加平滑物理作用
    if (
      this.isPointerDown &&
      this.stage === "throwing" &&
      ["water", "pull", "hollow", "smooth", "center", "expand"].includes(this.activeTool)
    ) {
      const res = this.physics.applyTool({
        tool: this.activeTool,
        normY: this.lastNormY,
        deltaRadial: 0,
        deltaY: this.activeTool === "pull" ? 0.014 : this.activeTool === "hollow" ? -0.014 : 0,
        force: this.force * 0.72,
        brushRadius: this.brushRadius,
        dt,
      });
      this.didModifyThisStroke = true;
      this.lastFrictionSound = res.frictionSound;
      if (res.splashIntensity > 0.15 && (this.activeTool === "water" || this.physics.currentRpm > 12)) {
        this.scene3d.emitSplash(this.lastNormY, res.splashIntensity * 0.65, this.activeTool === "water");
      }
    }

    // 更新物理引擎
    this.physics.step(dt, this.stage === "glazing");
    this.scene3d.syncMeshFromPhysics();

    // 更新音效
    this.audio.update(
      this.physics.currentRpm,
      this.isPointerDown && this.stage === "throwing",
      this.lastFrictionSound,
      this.activeTool === "water"
    );

    // 更新即時 HUD 數值
    this._updateHUD();

    // 渲染 3D 場景
    this.scene3d.render(dt);
  }

  _updateHUD() {
    this.elHudRpm.textContent = `${Math.round(this.physics.currentRpm)} RPM`;
    const moistPct = Math.round(this.physics.getAverageMoisture() * 100);
    this.elHudMoisture.textContent = `${moistPct}%`;
    this.elHudHeight.textContent = `${this.physics.getHeightCm()} cm`;

    const s = this.physics.stabilityScore;
    this.elHudStabilityPill.classList.remove("warn", "danger");
    if (s >= 0.7) {
      this.elHudStability.textContent = "穩定";
    } else if (s >= 0.42) {
      this.elHudStability.textContent = "輕微偏心";
      this.elHudStabilityPill.classList.add("warn");
    } else {
      this.elHudStability.textContent = "離心危險";
      this.elHudStabilityPill.classList.add("danger");
    }
  }

  /**
   * 顯示底部提示吐司（使用 Font Awesome 圖示）
   */
  showToast(iconClass, message) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.innerHTML = `<i class="${iconClass}"></i><span>${message}</span>`;
    this.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.3s ease";
      setTimeout(() => toast.remove(), 320);
    }, 2600);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new WheelThrowingApp();
});
