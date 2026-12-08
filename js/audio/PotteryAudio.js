/**
 * WheelThrowing3D - Web Audio API 程序化陶藝音效與 Lo-Fi Chill 輕音樂引擎
 * 1. 陶藝環境音效：轉盤馬達嗡鳴、濕土摩擦沙沙聲、噴水聲、窯燒完成陶瓷清脆共鳴聲
 * 2. 原創 Chill 輕音樂：溫暖 Lo-Fi 電鋼琴七和弦進行 + 柔和卡林巴五聲音階點綴 + 慢拍輕鼓
 */

export class PotteryAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.initialized = false;

    // Chill 輕音樂獨立狀態
    this.bgmEnabled = false;
    this.bgmTimer = null;
    this.bgmStep = 0;
  }

  _init() {
    if (this.initialized) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // 1. 拉坯機馬達低頻嗡鳴聲（三角波低通濾波）
    this.motorOsc = this.ctx.createOscillator();
    this.motorOsc.type = "triangle";
    this.motorOsc.frequency.value = 58;

    this.motorFilter = this.ctx.createBiquadFilter();
    this.motorFilter.type = "lowpass";
    this.motorFilter.frequency.value = 140;

    this.motorGain = this.ctx.createGain();
    this.motorGain.gain.value = 0;

    this.motorOsc.connect(this.motorFilter);
    this.motorFilter.connect(this.motorGain);
    this.motorGain.connect(this.ctx.destination);
    this.motorOsc.start();

    // 2. 陶土濕潤摩擦聲（粉紅噪聲經帶通濾波）
    const bufferSize = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.4;
    }

    this.clayNoise = this.ctx.createBufferSource();
    this.clayNoise.buffer = this.noiseBuffer;
    this.clayNoise.loop = true;

    this.clayFilter = this.ctx.createBiquadFilter();
    this.clayFilter.type = "bandpass";
    this.clayFilter.frequency.value = 520;
    this.clayFilter.Q.value = 1.4;

    this.clayGain = this.ctx.createGain();
    this.clayGain.gain.value = 0;

    this.clayNoise.connect(this.clayFilter);
    this.clayFilter.connect(this.clayGain);
    this.clayGain.connect(this.ctx.destination);
    this.clayNoise.start();

    // 3. Chill 輕音樂主匯流排（溫暖低通濾波讓音色具有 Lo-Fi 磁帶溫潤感）
    this.bgmMaster = this.ctx.createGain();
    this.bgmMaster.gain.value = 0.24;

    this.bgmFilter = this.ctx.createBiquadFilter();
    this.bgmFilter.type = "lowpass";
    this.bgmFilter.frequency.value = 1950;

    this.bgmMaster.connect(this.bgmFilter);
    this.bgmFilter.connect(this.ctx.destination);

    this.initialized = true;
  }

  /**
   * 切換陶藝環境音效
   */
  toggle() {
    if (!this.initialized) this._init();
    this.enabled = !this.enabled;
    if (this.ctx && this.ctx.state === "suspended" && this.enabled) {
      this.ctx.resume();
    }
    if (!this.enabled && this.initialized) {
      const now = this.ctx.currentTime;
      this.motorGain.gain.setTargetAtTime(0, now, 0.08);
      this.clayGain.gain.setTargetAtTime(0, now, 0.08);
    }
    return this.enabled;
  }

  /**
   * 切換 Chill 輕音樂
   */
  toggleBgm() {
    if (!this.initialized) this._init();
    this.bgmEnabled = !this.bgmEnabled;

    if (this.bgmEnabled) {
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume();
      }
      this.bgmMaster.gain.setTargetAtTime(0.24, this.ctx.currentTime, 0.25);
      this._startBgmLoop();
    } else {
      this._stopBgmLoop();
      if (this.ctx) {
        this.bgmMaster.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.2);
      }
    }
    return this.bgmEnabled;
  }

  _startBgmLoop() {
    if (this.bgmTimer) return;
    // 72 BPM 的八分音符間隔約 416ms
    const stepMs = 416;
    this._playChillStep();
    this.bgmTimer = setInterval(() => {
      if (this.bgmEnabled) this._playChillStep();
    }, stepMs);
  }

  _stopBgmLoop() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  /**
   * 演奏一個 Lo-Fi Chill 步進（溫暖七和弦 + 柔和旋律 + 輕拍節奏）
   */
  _playChillStep() {
    if (!this.ctx || !this.bgmEnabled) return;
    const now = this.ctx.currentTime;
    const step = this.bgmStep % 32; // 每 32 步為一個完整 4 小節循環
    const bar = Math.floor(step / 8); // 0..3 小節
    const beatInBar = step % 8; // 0..7（每小節 8 個八分音符）

    // 療癒 Lo-Fi 進行：Fmaj7 -> Em7 -> Dm7 -> Cmaj7
    const chords = [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [164.81, 196.0, 246.94, 293.66], // Em7
      [146.83, 174.61, 220.0, 261.63], // Dm7
      [130.81, 196.0, 246.94, 329.63], // Cmaj7
    ];

    // 1. 每小節第 1 拍彈奏溫暖 Lo-Fi 電鋼琴和弦（微幅琶音延遲更自然）
    if (beatInBar === 0) {
      const notes = chords[bar];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.035;
        const osc = this.ctx.createOscillator();
        const sub = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = "sine";
        sub.type = "triangle";
        // 微幅類比走音營造 Lo-Fi 溫暖氛圍
        const detune = (Math.random() - 0.5) * 6;
        osc.frequency.setValueAtTime(freq, start);
        osc.detune.setValueAtTime(detune, start);
        sub.frequency.setValueAtTime(freq * 0.5, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.11, start + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 3.2);

        const subGain = this.ctx.createGain();
        subGain.gain.value = 0.25;

        osc.connect(gain);
        sub.connect(subGain);
        subGain.connect(gain);
        gain.connect(this.bgmMaster);

        osc.start(start);
        sub.start(start);
        osc.stop(start + 3.3);
        sub.stop(start + 3.3);
      });
    }

    // 2. 柔和五聲音階輕盈點綴（C 大調五聲音階高音區）
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    if ((beatInBar === 2 || beatInBar === 5 || beatInBar === 7) && Math.random() < 0.62) {
      const note = pentatonic[Math.floor(Math.random() * pentatonic.length)];
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(note, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.075, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 1.45);

      osc.connect(gain);
      gain.connect(this.bgmMaster);
      osc.start(now);
      osc.stop(now + 1.5);
    }

    // 3. 柔和 Lo-Fi 低音大鼓（第 1 與第 5 半拍）
    if (beatInBar === 0 || beatInBar === 5) {
      const kickOsc = this.ctx.createOscillator();
      const kickGain = this.ctx.createGain();
      kickOsc.type = "sine";
      kickOsc.frequency.setValueAtTime(110, now);
      kickOsc.frequency.exponentialRampToValueAtTime(42, now + 0.12);

      kickGain.gain.setValueAtTime(0.24, now);
      kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      kickOsc.connect(kickGain);
      kickGain.connect(this.bgmMaster);
      kickOsc.start(now);
      kickOsc.stop(now + 0.24);
    }

    // 4. 輕柔沙錘／刷鼓高帽（偶數輕拍）
    if (beatInBar % 2 === 1 && this.noiseBuffer) {
      const hat = this.ctx.createBufferSource();
      hat.buffer = this.noiseBuffer;

      const hatFilter = this.ctx.createBiquadFilter();
      hatFilter.type = "highpass";
      hatFilter.frequency.value = 3400;

      const hatGain = this.ctx.createGain();
      const vol = beatInBar === 3 || beatInBar === 7 ? 0.045 : 0.022;
      hatGain.gain.setValueAtTime(vol, now);
      hatGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.09);

      hat.connect(hatFilter);
      hatFilter.connect(hatGain);
      hatGain.connect(this.bgmMaster);
      hat.start(now);
      hat.stop(now + 0.1);
    }

    this.bgmStep++;
  }

  /**
   * 依據即時轉速、接觸摩擦與是否噴水更新環境音
   */
  update(rpm, isTouching, frictionLevel, isWaterTool = false) {
    if (!this.enabled || !this.initialized) return;

    const now = this.ctx.currentTime;
    const normRpm = Math.min(1, rpm / 240);

    // 馬達聲頻率與音量隨轉速變化
    this.motorOsc.frequency.setTargetAtTime(42 + normRpm * 62, now, 0.08);
    this.motorGain.gain.setTargetAtTime(rpm > 2 ? 0.025 + normRpm * 0.045 : 0, now, 0.1);

    // 陶土接觸摩擦或噴水聲
    if (isTouching) {
      if (isWaterTool) {
        this.clayFilter.frequency.setTargetAtTime(1850, now, 0.05);
        this.clayFilter.Q.setTargetAtTime(0.8, now, 0.05);
        this.clayGain.gain.setTargetAtTime(0.085, now, 0.05);
      } else {
        this.clayFilter.frequency.setTargetAtTime(380 + frictionLevel * 650, now, 0.05);
        this.clayFilter.Q.setTargetAtTime(1.5, now, 0.05);
        this.clayGain.gain.setTargetAtTime(0.03 + frictionLevel * 0.09, now, 0.05);
      }
    } else {
      this.clayGain.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  /**
   * 播放窯燒完成時的清脆陶瓷共鳴聲（瓷器敲擊泛音）
   */
  playCeramicChime() {
    if ((!this.enabled && !this.bgmEnabled) || !this.initialized) return;
    const now = this.ctx.currentTime;
    const freqs = [1046.5, 1567.98, 2093.0];

    freqs.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(f, now + i * 0.04);

      gain.gain.setValueAtTime(0.0001, now + i * 0.04);
      gain.gain.exponentialRampToValueAtTime(0.09 / (i + 1), now + i * 0.04 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.04 + 1.35);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.04);
      osc.stop(now + i * 0.04 + 1.4);
    });
  }
}
