// Web Audio API 効果音 + Web Speech API 英語ボイスアナウンスモジュール
// カード配布音・プレイ音は自然な紙質感サウンド、特殊カードやUNO宣言は英語ボイスでかっこよく発音する

import type { CardColor } from './types';

const COLOR_VOICE_EN: Record<CardColor, string> = {
  red: 'Red',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
};

class SoundManager {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private voiceInitDone = false;
  public enabled = true;

  constructor() {
    this.initVoices();
  }

  /** 利用可能な英語音声から自然でかっこいい声（en-US / en-GB）を優先選択 */
  private initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || voices.length === 0) return;

      const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
      if (enVoices.length === 0) return;

      // クールで聴き取りやすい英語アナウンサー風の声を優先ランキング
      const priorityKeywords = [
        'google us english',
        'microsoft guy',
        'microsoft davis',
        'microsoft christopher',
        'microsoft andrew',
        'microsoft mark',
        'microsoft david',
        'daniel',
        'alex',
        'aaron',
        'samantha',
        'natural',
        'en-us',
        'en-gb',
      ];

      let bestVoice = enVoices[0];
      let bestScore = -1;

      for (const v of enVoices) {
        const hay = `${v.name} ${v.lang}`.toLowerCase();
        let score = v.lang.toLowerCase() === 'en-us' ? 10 : 5;
        priorityKeywords.forEach((kw, idx) => {
          if (hay.includes(kw)) {
            score += (priorityKeywords.length - idx) * 10;
          }
        });
        if (score > bestScore) {
          bestScore = score;
          bestVoice = v;
        }
      }

      this.preferredVoice = bestVoice;
      this.voiceInitDone = true;
    };

    pickVoice();
    if ('onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = pickVoice;
    }
  }

  /** ユーザー操作時にAudioContextとSpeechSynthesisをアンロック（スマホ対策） */
  unlock() {
    this.ensureContext();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (!this.voiceInitDone) this.initVoices();
      // iOS Safari等で初回発話をスムーズにするための無音ウォームアップ
      try {
        window.speechSynthesis.resume();
      } catch {
        // 無視
      }
    }
  }

  /** 音のON/OFF切り替え（OFF時は発話も即停止） */
  setEnabled(value: boolean) {
    this.enabled = value;
    if (!value && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  /** 英語ボイスをかっこよく発音（利用不可環境ではfalseを返す） */
  private speakEnglish(
    text: string,
    opts?: { rate?: number; pitch?: number; volume?: number }
  ): boolean {
    if (!this.enabled) return true;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }

    try {
      const synth = window.speechSynthesis;
      if (!this.voiceInitDone) this.initVoices();

      // 前の発話が溜まらないようにキャンセルして即座に発声
      synth.cancel();

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = this.preferredVoice?.lang || 'en-US';
      if (this.preferredVoice) {
        utter.voice = this.preferredVoice;
      }
      utter.rate = opts?.rate ?? 1.04;
      utter.pitch = opts?.pitch ?? 0.88;
      utter.volume = opts?.volume ?? 1.0;

      synth.speak(utter);
      return true;
    } catch {
      return false;
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** カードの紙擦れ・スナップ音用のホワイトノイズバッファを生成（再利用） */
  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.35);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.14,
    delay = 0,
    endFreq?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** フィルタ付きノイズ（シュッ・パシッというカード質感音） */
  private playNoiseBurst(
    duration: number,
    filterFreq: number,
    q = 1.6,
    volume = 0.14,
    delay = 0,
    endFreq?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(100, endFreq), now + duration);
    }
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + duration + 0.02);
  }

  /** カードを配るときの「シュッ・パッ」という軽快な音 */
  dealCard(stepIndex = 0) {
    const pitchBoost = 1 + (stepIndex % 7) * 0.035;
    this.playNoiseBurst(0.065, 2200 * pitchBoost, 1.8, 0.11, 0, 1200 * pitchBoost);
    this.playTone(320 * pitchBoost, 0.045, 'triangle', 0.06, 0.008, 190 * pitchBoost);
  }

  /** カードを場に出すときの「シュッ→パシッ！」音 */
  playCard() {
    this.playNoiseBurst(0.085, 1900, 1.4, 0.16, 0, 800);
    this.playTone(240, 0.08, 'triangle', 0.16, 0.015, 95);
    this.playTone(580, 0.045, 'sine', 0.07, 0.02, 340);
  }

  /** 山札から1枚引く音 */
  drawCard() {
    this.playNoiseBurst(0.095, 1400, 1.5, 0.13, 0, 2800);
    this.playTone(340, 0.085, 'sine', 0.09, 0, 540);
  }

  /** スキップ発動（英語ボイス: "Skip!"） */
  skip() {
    if (this.speakEnglish('Skip!', { rate: 1.06, pitch: 0.86 })) return;
    // SpeechSynthesis非対応環境用フォールバック
    this.playTone(620, 0.09, 'square', 0.08, 0, 420);
    this.playTone(310, 0.18, 'sawtooth', 0.1, 0.08, 175);
  }

  /** リバース発動（英語ボイス: "Reverse!"） */
  reverse() {
    if (this.speakEnglish('Reverse!', { rate: 1.04, pitch: 0.9 })) return;
    this.playTone(280, 0.24, 'triangle', 0.13, 0, 740);
    this.playTone(740, 0.22, 'sine', 0.11, 0.11, 440);
  }

  /** 色チェンジ発動（英語ボイス: "Wild! Red!" など） */
  colorChange(color?: CardColor, isFirstWild = false) {
    const colorWord = color ? COLOR_VOICE_EN[color] : '';
    const phrase = isFirstWild
      ? `${colorWord}!`
      : colorWord
        ? `Wild! ${colorWord}!`
        : 'Wild!';
    if (this.speakEnglish(phrase, { rate: 1.02, pitch: 0.9 })) return;
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      this.playTone(freq, 0.3, 'sine', 0.09, idx * 0.045);
    });
  }

  /** ドロー2 / ワイルド+4 発動（英語ボイス: "Draw Two!" / "Draw Four! Red!"） */
  drawPenalty(count: 2 | 4, color?: CardColor) {
    const phrase =
      count === 4
        ? color
          ? `Draw Four! ${COLOR_VOICE_EN[color]}!`
          : 'Draw Four!'
        : 'Draw Two!';
    if (this.speakEnglish(phrase, { rate: 1.0, pitch: 0.82 })) return;
    this.playTone(150, 0.22, 'sawtooth', 0.13, 0, 65);
    const notes = count === 4 ? [440, 523.25, 622.25, 783.99] : [440, 587.33];
    notes.forEach((f, idx) => {
      this.playTone(f, 0.13, 'triangle', 0.13, 0.08 + idx * 0.075);
    });
  }

  /** UNO宣言（英語ボイス: "Uno!"） */
  uno() {
    if (this.speakEnglish('Uno!', { rate: 1.05, pitch: 0.98 })) return;
    this.playTone(523.25, 0.14, 'triangle', 0.17, 0);
    this.playTone(659.25, 0.14, 'triangle', 0.17, 0.085);
    this.playTone(783.99, 0.16, 'triangle', 0.18, 0.17);
    this.playTone(1046.5, 0.36, 'triangle', 0.19, 0.25);
  }

  /** UNO忘れ指摘ペナルティ（英語ボイス: "Penalty! Draw Two!"） */
  penalty() {
    if (this.speakEnglish('Penalty! Draw Two!', { rate: 1.04, pitch: 0.84 })) return;
    this.playTone(230, 0.16, 'sawtooth', 0.11, 0, 155);
    this.playTone(175, 0.24, 'sawtooth', 0.11, 0.13, 110);
  }

  /** ワイルド+4チャレンジ宣言（英語ボイス: "Challenge!"） */
  challenge() {
    if (this.speakEnglish('Challenge!', { rate: 1.06, pitch: 0.92 })) return;
    this.playTone(440, 0.12, 'triangle', 0.15, 0, 660);
  }

  /** チャレンジ成功・反則あり（英語ボイス: "Guilty! Draw Four!"） */
  challengeGuilty() {
    if (this.speakEnglish('Guilty! Draw Four!', { rate: 1.0, pitch: 0.84 })) return;
    this.playTone(587.33, 0.14, 'triangle', 0.16, 0);
    this.playTone(880, 0.26, 'triangle', 0.18, 0.12);
  }

  /** チャレンジ失敗・反則なし（英語ボイス: "No Bluff! Draw Six!"） */
  challengeSafe() {
    if (this.speakEnglish('No Bluff! Draw Six!', { rate: 0.98, pitch: 0.8 })) return;
    this.playTone(260, 0.18, 'sawtooth', 0.13, 0, 140);
    this.playTone(180, 0.26, 'sawtooth', 0.13, 0.14, 95);
  }

  /** 勝利ジングル */
  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, idx) => {
      this.playTone(n, idx === notes.length - 1 ? 0.5 : 0.15, 'triangle', 0.16, idx * 0.1);
    });
  }

  /** 敗北ジングル */
  lose() {
    const notes = [392.0, 349.23, 311.13, 261.63];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.24, 'sine', 0.12, idx * 0.14);
    });
  }

  /** UIタップ音 */
  click() {
    this.playTone(640, 0.04, 'sine', 0.08, 0, 780);
  }
}

export const sound = new SoundManager();
