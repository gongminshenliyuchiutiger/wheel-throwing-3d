/**
 * WheelThrowing3D - Web Audio API 程序化陶藝音效引擎
 * 即時合成轉盤馬達運轉聲、濕土摩擦沙沙聲、噴水聲與窯燒完成陶瓷清脆共鳴聲
 */

export class PotteryAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.initialized = false;
  }

  _init() {
    if (this.initialized) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // 1. 拉坯機馬達低頻嗡鳴聲（正弦波 + 三角波低通濾波）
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
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.4;
    }

    this.clayNoise = this.ctx.createBufferSource();
    this.clayNoise.buffer = noiseBuffer;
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

    this.initialized = true;
  }

  toggle() {
    if (!this.initialized) {
      this._init();
    }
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
    if (!this.enabled || !this.initialized) return;
    const now = this.ctx.currentTime;
    const freqs = [1046.5, 1567.98, 2093.0]; // 清澈 C6-G6-C7 泛音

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
