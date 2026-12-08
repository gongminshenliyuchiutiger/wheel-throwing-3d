/**
 * WheelThrowing3D - 手拉坯物理引擎核心
 * 模擬陶土體積守恆、旋轉角動量、離心力、重力下垂、含水量摩擦與偏心搖晃
 */

export class PotteryPhysics {
  constructor(numLayers = 68) {
    this.numLayers = numLayers;

    // 幾何與物理邊界常數（單位：3D 世界單位，1 單位約等於 5 公分）
    this.minOuterR = 0.28;
    this.maxOuterR = 2.45;
    this.minWallThickness = 0.11;
    this.minHeight = 0.85;
    this.maxHeight = 4.6;

    // 轉盤動力學參數
    this.targetRpm = 120;
    this.currentRpm = 120;
    this.wheelAngle = 0;

    // 物理真實感開關
    this.realismEnabled = true;

    // 接觸狀態（用於音效與轉速阻尼）
    this.isTouching = false;
    this.contactPressure = 0;
    this.contactY = 0.5;
    this.stabilityScore = 1.0; // 1.0 = 穩定, < 0.65 = 警告, < 0.38 = 不穩

    // 層狀物理狀態陣列
    this.outerR = new Float32Array(numLayers);
    this.innerR = new Float32Array(numLayers);
    this.wobbleAmp = new Float32Array(numLayers);
    this.wobblePhase = new Float32Array(numLayers);
    this.moisture = new Float32Array(numLayers);
    this.groove = new Float32Array(numLayers);

    // 體積守恆基準體積
    this.targetVolume = 0;
    this.height = 2.1;
    this.floorLayer = 8; // 內部空腔最底層（0..floorLayer 為實心底）

    // Undo / Redo 歷史紀錄
    this.history = [];
    this.historyIndex = -1;
    this.maxHistory = 30;

    // 初始化為標準陶土泥團
    this.loadPreset("cylinder", false);
    this.saveSnapshot();
  }

  /**
   * 計算目前陶坯的總實體體積（積分每層圓環面積 × 層高）
   */
  computeVolume() {
    const dy = this.height / (this.numLayers - 1);
    let vol = 0;
    for (let i = 0; i < this.numLayers; i++) {
      const rOut = this.outerR[i];
      const rIn = i <= this.floorLayer ? 0 : this.innerR[i];
      vol += Math.PI * Math.max(0.01, rOut * rOut - rIn * rIn) * dy;
    }
    return vol;
  }

  /**
   * 載入預設造型範本
   * @param {'cylinder'|'vase'|'bowl'|'mug'} presetName
   * @param {boolean} recordHistory
   */
  loadPreset(presetName = "cylinder", recordHistory = true) {
    const N = this.numLayers;

    for (let i = 0; i < N; i++) {
      const t = i / (N - 1); // 0 (底) -> 1 (頂)
      this.wobbleAmp[i] = 0;
      this.wobblePhase[i] = i * 0.25;
      this.moisture[i] = 0.8;
      this.groove[i] = 0.08 * Math.sin(i * 1.4);

      if (presetName === "cylinder") {
        // 剛定好中心的濕潤陶土塊（上方略微內縮圓潤）
        this.height = 2.15;
        this.floorLayer = Math.floor(N * 0.72);
        const topRound = t > 0.9 ? Math.cos(((t - 0.9) / 0.1) * Math.PI * 0.45) : 1.0;
        const baseBulge = 1.0 + 0.06 * Math.sin(t * Math.PI);
        this.outerR[i] = 1.18 * baseBulge * (0.88 + 0.12 * topRound);
        this.innerR[i] = i <= this.floorLayer ? 0 : Math.max(0, (t - 0.72) * 1.1);
      } else if (presetName === "vase") {
        // 優雅細頸花瓶
        this.height = 3.55;
        this.floorLayer = 6;
        const belly = 0.85 + 0.62 * Math.sin(Math.pow(t, 0.82) * Math.PI);
        const neck = t > 0.62 ? -0.46 * Math.sin(((t - 0.62) / 0.38) * Math.PI * 0.88) : 0;
        const lip = t > 0.88 ? 0.22 * Math.pow((t - 0.88) / 0.12, 1.5) : 0;
        this.outerR[i] = this._clamp(belly + neck + lip, 0.48, 2.0);
        this.innerR[i] = i <= this.floorLayer ? 0 : Math.max(0.18, this.outerR[i] - 0.17);
      } else if (presetName === "bowl") {
        // 敞口茶碗
        this.height = 1.78;
        this.floorLayer = 7;
        const foot = t < 0.1 ? 0.72 : 0.72 + 1.18 * Math.pow((t - 0.1) / 0.9, 0.62);
        this.outerR[i] = this._clamp(foot, 0.65, 2.1);
        this.innerR[i] = i <= this.floorLayer ? 0 : Math.max(0.25, this.outerR[i] - 0.16);
      } else if (presetName === "mug") {
        // 經典馬克陶杯
        this.height = 2.4;
        this.floorLayer = 6;
        const body = 0.92 + 0.12 * Math.sin(t * Math.PI) + (t > 0.88 ? 0.05 * ((t - 0.88) / 0.12) : 0);
        this.outerR[i] = body;
        this.innerR[i] = i <= this.floorLayer ? 0 : Math.max(0.2, body - 0.16);
      }
    }

    this._enforceConstraints();
    this.targetVolume = this.computeVolume();
    this.stabilityScore = 1.0;

    if (recordHistory) {
      this.saveSnapshot();
    }
  }

  /**
   * 儲存目前狀態至 Undo 堆疊
   */
  saveSnapshot() {
    const snap = {
      height: this.height,
      floorLayer: this.floorLayer,
      targetVolume: this.targetVolume,
      outerR: new Float32Array(this.outerR),
      innerR: new Float32Array(this.innerR),
      wobbleAmp: new Float32Array(this.wobbleAmp),
      moisture: new Float32Array(this.moisture),
      groove: new Float32Array(this.groove),
    };

    // 若位於歷史中間，截斷後方的 Redo 分支
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    this.history.push(snap);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    this.historyIndex = this.history.length - 1;
  }

  canUndo() {
    return this.historyIndex > 0;
  }

  canRedo() {
    return this.historyIndex < this.history.length - 1;
  }

  undo() {
    if (!this.canUndo()) return false;
    this.historyIndex--;
    this._restoreSnapshot(this.history[this.historyIndex]);
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.historyIndex++;
    this._restoreSnapshot(this.history[this.historyIndex]);
    return true;
  }

  _restoreSnapshot(snap) {
    this.height = snap.height;
    this.floorLayer = snap.floorLayer;
    this.targetVolume = snap.targetVolume;
    this.outerR.set(snap.outerR);
    this.innerR.set(snap.innerR);
    this.wobbleAmp.set(snap.wobbleAmp);
    this.moisture.set(snap.moisture);
    this.groove.set(snap.groove);
  }

  /**
   * 每個動畫幀更新物理模擬
   * @param {number} dt 時間步長（秒）
   * @param {boolean} isGlazeStage 是否處於上釉階段（上釉時不產生形變）
   */
  step(dt, isGlazeStage = false) {
    const clampedDt = Math.min(dt, 0.05);

    // 1. 轉盤馬達角動量與手部摩擦阻尼
    const frictionDrag = this.isTouching ? this.contactPressure * 24 * (1.25 - this.getAverageMoisture()) : 0;
    const effectiveTarget = Math.max(0, this.targetRpm - frictionDrag);
    const inertiaRate = 4.2;
    this.currentRpm += (effectiveTarget - this.currentRpm) * Math.min(1, inertiaRate * clampedDt);

    const omega = (this.currentRpm * Math.PI * 2) / 60; // rad/s
    this.wheelAngle = (this.wheelAngle + omega * clampedDt) % (Math.PI * 2000);

    if (isGlazeStage) {
      this.stabilityScore = 1.0;
      return;
    }

    // 2. 真實離心力、重力下垂與微幅蒸發
    const N = this.numLayers;
    let worstRisk = 0;

    for (let i = 1; i < N; i++) {
      // 緩慢自然蒸發
      this.moisture[i] = Math.max(0.18, this.moisture[i] - 0.0025 * clampedDt);

      const wall = i <= this.floorLayer ? this.outerR[i] : this.outerR[i] - this.innerR[i];
      const thinness = Math.max(0, 1 - (wall - this.minWallThickness) / 0.24);
      const heightRatio = i / (N - 1);

      // 懸挑度（相對於下方一層的傾斜角）
      const overhang = Math.max(0, this.outerR[i] - this.outerR[i - 1]);

      if (this.realismEnabled && this.currentRpm > 5) {
        // 離心力係數：角速度平方 × 半徑 × 薄度 × 濕度軟化
        const centrifugal = omega * omega * this.outerR[i] * 0.00022;
        const softness = 0.45 + this.moisture[i] * 0.85;

        // 過薄或過快時，離心力向外撐開並累積偏心晃動
        if (this.currentRpm > 145 && (thinness > 0.35 || overhang > 0.045)) {
          const outwardPush = centrifugal * softness * (0.4 + thinness * 1.4) * clampedDt * 8.0;
          this.outerR[i] = Math.min(this.maxOuterR, this.outerR[i] + outwardPush);
          if (i > this.floorLayer) {
            this.innerR[i] = Math.min(this.outerR[i] - this.minWallThickness, this.innerR[i] + outwardPush * 0.92);
          }
          // 累積偏心搖晃
          const wobbleGain = centrifugal * (thinness + overhang * 8) * heightRatio * clampedDt * 2.2;
          this.wobbleAmp[i] = Math.min(0.24, this.wobbleAmp[i] + wobbleGain);
        }

        // 重力下垂：若過濕且大幅外傾，上緣微微下垂外倒
        if (overhang > 0.05 && this.moisture[i] > 0.72 && thinness > 0.4) {
          const slump = overhang * (this.moisture[i] - 0.65) * thinness * clampedDt * 0.35;
          this.outerR[i] = Math.min(this.maxOuterR, this.outerR[i] + slump);
          this.height = Math.max(this.minHeight, this.height - slump * 0.02);
        }
      }

      // 自然輕微阻尼（非接觸時極緩慢衰減過度震盪）
      this.wobblePhase[i] += omega * 0.15 * clampedDt;

      // 評估結構風險
      const layerRisk = this.wobbleAmp[i] * 3.8 + (this.currentRpm > 175 ? thinness * 0.45 : 0);
      if (layerRisk > worstRisk) worstRisk = layerRisk;
    }

    this.stabilityScore = this._clamp(1.0 - worstRisk, 0.1, 1.0);
    this._enforceConstraints();
  }

  /**
   * 施加拉坯工具的物理作用力
   * @param {Object} params
   * @param {string} params.tool 工具類型
   * @param {number} params.normY 接觸點高度比例 [0, 1]
   * @param {number} params.deltaRadial 水平徑向拖曳量（正=向外擴，負=向內壓）
   * @param {number} params.deltaY 垂直拖曳量（正=向上拉，負=向下壓）
   * @param {number} params.force 施力強度 [0.15, 1.0]
   * @param {number} params.brushRadius 筆刷影響半徑（比例）[0.2, 1.0]
   * @param {number} params.dt 時間步長
   * @returns {{ splashIntensity: number, frictionSound: number }}
   */
  applyTool({ tool, normY, deltaRadial, deltaY, force, brushRadius, dt }) {
    const N = this.numLayers;
    const clampedDt = Math.min(dt, 0.05);

    // 轉速過低時塑形效率降低（手拉坯需要旋轉才能均勻塑形）
    const spinFactor = tool === "water" ? 1.0 : this._clamp(0.18 + (this.currentRpm / 100) * 0.85, 0.18, 1.45);
    const centerIdx = this._clamp(normY, 0, 1) * (N - 1);
    const sigma = (tool === "trim" ? 1.8 : 4.2) * (0.45 + brushRadius * 0.95);

    this.isTouching = true;
    this.contactPressure = force;
    this.contactY = normY;

    let splashIntensity = 0;
    let dryFrictionSum = 0;
    let affectedCount = 0;

    // 暫存平滑用副本
    const prevOuter = tool === "smooth" ? new Float32Array(this.outerR) : null;
    const prevInner = tool === "smooth" ? new Float32Array(this.innerR) : null;

    const volBefore = this.computeVolume();

    for (let i = 1; i < N; i++) {
      const dist = Math.abs(i - centerIdx);
      if (dist > sigma * 2.6) continue;

      const weight = Math.exp(-(dist * dist) / (2 * sigma * sigma));
      if (weight < 0.01) continue;

      const moist = this.moisture[i];
      // 濕度越高越滑順，太乾阻力大且容易抖動
      const plasticity = 0.45 + moist * 0.75;
      const eff = weight * force * spinFactor * plasticity;

      affectedCount++;
      dryFrictionSum += (1.1 - moist) * weight;

      if (tool === "shape") {
        // 雙手塑形：水平控制內外半徑，向上拖曳帶動拉高，向下拖曳微壓矮
        const rShift = deltaRadial * eff * 1.45;
        this.outerR[i] += rShift;
        if (i > this.floorLayer) {
          this.innerR[i] += rShift * 0.82;
        }

        // 向上拉時收緊一點壁厚，幫助拉高
        if (deltaY > 0.001 && i > this.floorLayer) {
          const pullThin = deltaY * eff * 0.55;
          this.outerR[i] -= pullThin;
        }

        // 留下真實拉坯手指旋轉環紋
        this.groove[i] = this._clamp(this.groove[i] + Math.sin(i * 1.9 + this.wheelAngle) * weight * 0.03, -0.35, 0.35);
        // 消耗少量水分
        this.moisture[i] = Math.max(0.16, this.moisture[i] - weight * 0.09 * clampedDt);

        // 若太乾又用力壓，會產生輕微偏心抖動
        if (this.realismEnabled && moist < 0.35 && Math.abs(deltaRadial) > 0.015) {
          this.wobbleAmp[i] = Math.min(0.22, this.wobbleAmp[i] + weight * (0.35 - moist) * 0.14);
        }
        splashIntensity = Math.max(splashIntensity, moist * force * 0.35);
      } else if (tool === "pull") {
        // 向上拉高：減薄壁厚並明顯增加高度
        const upMotion = Math.max(0.015, deltaY * 1.6 + 0.018);
        if (i > this.floorLayer) {
          const wall = this.outerR[i] - this.innerR[i];
          if (wall > this.minWallThickness + 0.03) {
            const squeeze = upMotion * eff * 0.55;
            this.outerR[i] -= squeeze * 0.75;
            this.innerR[i] += squeeze * 0.25;
          }
        } else {
          // 實心區往內收束成柱狀拉長
          this.outerR[i] -= upMotion * eff * 0.35;
        }
        this.height = Math.min(this.maxHeight, this.height + upMotion * eff * 0.032);
        this.moisture[i] = Math.max(0.16, this.moisture[i] - weight * 0.11 * clampedDt);
        this.wobbleAmp[i] *= 1 - weight * 0.05;
        splashIntensity = Math.max(splashIntensity, moist * force * 0.45);
      } else if (tool === "hollow") {
        // 開孔掏空：向下挖深內部空腔並擴大內半徑
        const pressDown = Math.max(0.012, -deltaY * 1.8 + 0.015);
        if (normY > 0.45 && this.floorLayer > 4) {
          // 逐步降低空腔底部
          if (Math.random() < pressDown * force * 4.5) {
            this.floorLayer = Math.max(4, this.floorLayer - 1);
          }
        }
        if (i > this.floorLayer) {
          const maxIn = this.outerR[i] - this.minWallThickness;
          const expandIn = pressDown * eff * 0.72;
          this.innerR[i] = Math.min(maxIn, this.innerR[i] + expandIn);
          // 掏空推擠外壁微微外張
          this.outerR[i] += expandIn * 0.28;
        }
        this.moisture[i] = Math.max(0.16, this.moisture[i] - weight * 0.08 * clampedDt);
        splashIntensity = Math.max(splashIntensity, moist * force * 0.3);
      } else if (tool === "expand") {
        // 內撐擴腹：向外飽滿推展
        const expandAmount = (Math.abs(deltaRadial) + 0.016) * eff * 0.85;
        this.outerR[i] += expandAmount;
        if (i > this.floorLayer) {
          this.innerR[i] += expandAmount * 0.96;
        }
        this.moisture[i] = Math.max(0.16, this.moisture[i] - weight * 0.08 * clampedDt);
        splashIntensity = Math.max(splashIntensity, moist * force * 0.3);
      } else if (tool === "smooth") {
        // 海綿修平：鄰域平均、撫平環紋、消除偏心晃動、微補水
        if (i > 1 && i < N - 1) {
          const avgOut = (prevOuter[i - 1] + prevOuter[i] * 2 + prevOuter[i + 1]) * 0.25;
          const avgIn = (prevInner[i - 1] + prevInner[i] * 2 + prevInner[i + 1]) * 0.25;
          const blend = Math.min(0.65, weight * force * 0.65);
          this.outerR[i] += (avgOut - this.outerR[i]) * blend;
          if (i > this.floorLayer) {
            this.innerR[i] += (avgIn - this.innerR[i]) * blend;
          }
        }
        this.groove[i] *= 1 - weight * 0.32;
        this.wobbleAmp[i] *= 1 - weight * 0.35;
        this.moisture[i] = Math.min(0.95, this.moisture[i] + weight * 0.14 * clampedDt);
        splashIntensity = Math.max(splashIntensity, 0.25);
      } else if (tool === "trim") {
        // 修坯刻紋：銳利內凹雕刻線條
        const carveDepth = (Math.abs(deltaRadial) + 0.012) * eff * 0.72;
        this.outerR[i] -= carveDepth;
        this.groove[i] = this._clamp(this.groove[i] - weight * 0.22, -0.5, 0.5);
        this.moisture[i] = Math.max(0.18, this.moisture[i] - weight * 0.05 * clampedDt);
      } else if (tool === "water") {
        // 加水潤滑：大幅補水並噴出水珠
        this.moisture[i] = Math.min(1.0, this.moisture[i] + weight * 1.45 * clampedDt);
        this.groove[i] *= 1 - weight * 0.08;
        splashIntensity = 1.0;
      } else if (tool === "center") {
        // 定心歸位：消除偏心並微微收斂為穩定圓柱
        this.wobbleAmp[i] *= 1 - Math.min(0.85, weight * force * 0.85);
        if (i > 1 && i < N - 1) {
          const avg = (this.outerR[i - 1] + this.outerR[i] + this.outerR[i + 1]) / 3;
          this.outerR[i] += (avg - this.outerR[i]) * weight * 0.22;
        }
        splashIntensity = Math.max(splashIntensity, moist * 0.25);
      }
    }

    // 底部層與轉盤貼合，保持基本支撐半徑
    this.outerR[0] = this._clamp(this.outerR[1] * 0.98, 0.45, this.maxOuterR);
    this.wobbleAmp[0] = 0;

    // 體積守恆修正：當工具擠壓或擴張陶土時，高度隨體積自然伸縮（修坯與加水不觸發體積拉高）
    if (tool === "shape" || tool === "pull" || tool === "hollow" || tool === "expand") {
      this._enforceConstraints();
      const volAfter = this.computeVolume();
      if (volAfter > 0.05 && volBefore > 0.05) {
        // 混合目標體積與當前體積，讓操作自然流暢又不失控
        const ratio = Math.pow(volBefore / volAfter, 0.65);
        this.height = this._clamp(this.height * ratio, this.minHeight, this.maxHeight);
      }
    } else {
      this._enforceConstraints();
    }

    const avgFriction = affectedCount > 0 ? dryFrictionSum / affectedCount : 0;
    return {
      splashIntensity,
      frictionSound: this._clamp(avgFriction * force * (this.currentRpm / 120), 0, 1),
    };
  }

  /**
   * 停止接觸時呼叫
   */
  endTouch() {
    this.isTouching = false;
    this.contactPressure = 0;
  }

  /**
   * 確保每層半徑、壁厚與連續性在合理物理範圍內
   */
  _enforceConstraints() {
    const N = this.numLayers;
    for (let i = 0; i < N; i++) {
      this.outerR[i] = this._clamp(this.outerR[i], this.minOuterR, this.maxOuterR);
      if (i <= this.floorLayer) {
        this.innerR[i] = 0;
      } else {
        const maxIn = Math.max(0.05, this.outerR[i] - this.minWallThickness);
        this.innerR[i] = this._clamp(this.innerR[i], 0.05, maxIn);
      }
      this.wobbleAmp[i] = this._clamp(this.wobbleAmp[i], 0, 0.26);
    }

    // 防止空腔底部與上一層落差過於尖銳
    if (this.floorLayer + 1 < N) {
      this.innerR[this.floorLayer + 1] = Math.min(this.innerR[this.floorLayer + 1], this.outerR[this.floorLayer + 1] * 0.55);
    }
  }

  /**
   * 取得平均含水量（0..1）
   */
  getAverageMoisture() {
    let sum = 0;
    for (let i = 0; i < this.numLayers; i++) sum += this.moisture[i];
    return sum / this.numLayers;
  }

  /**
   * 取得坯體高度（公分顯示用）
   */
  getHeightCm() {
    return (this.height * 5.2).toFixed(1);
  }

  _clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }
}
