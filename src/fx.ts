// カード飛翔・配布アニメーションおよび特殊カード演出モジュール
// #app の再描画に影響されない専用オーバーレイ層 (#fx-layer) 上で動作する

import { COLOR_LABELS_JA, type CardColor } from './types';

const COLOR_HEX: Record<CardColor, string> = {
  red: '#ff3842',
  blue: '#2986ff',
  green: '#24d65e',
  yellow: '#ffd230',
};

let fxLayerEl: HTMLDivElement | null = null;

/** body直下に独立したFXオーバーレイ層を確保する */
export function ensureFxLayer(): HTMLDivElement {
  if (fxLayerEl && document.body.contains(fxLayerEl)) {
    return fxLayerEl;
  }
  const el = document.createElement('div');
  el.id = 'fx-layer';
  el.className = 'fx-layer';
  document.body.appendChild(el);
  fxLayerEl = el;
  return el;
}

/** 進行中のFX要素をすべてクリアする（リスタート時など） */
export function clearAllFx() {
  if (fxLayerEl) {
    fxLayerEl.innerHTML = '';
  }
}

export interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 山札の現在座標を取得 */
export function getDeckRect(): RectBox | null {
  const el = document.getElementById('btn-draw-deck');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** 捨て札の現在座標を取得 */
export function getDiscardRect(): RectBox | null {
  const el = document.querySelector('.discard-slot');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** 指定プレイヤー席の飛翔先／飛翔元座標を取得 */
export function getSeatRect(playerIndex: number): RectBox | null {
  if (playerIndex === 0) {
    const dock = document.querySelector('.hand-cards') ?? document.querySelector('.player-dock');
    if (!dock) return null;
    const r = dock.getBoundingClientRect();
    const w = Math.min(92, Math.max(66, window.innerWidth * 0.14));
    const h = w * 1.4;
    return {
      left: r.left + r.width / 2 - w / 2,
      top: r.top + Math.max(0, r.height / 2 - h / 2),
      width: w,
      height: h,
    };
  }

  const selector =
    playerIndex === 1
      ? '.seat-left .cpu-panel'
      : playerIndex === 2
        ? '.seat-top .cpu-panel'
        : '.seat-right .cpu-panel';
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const w = 54;
  const h = w * 1.4;
  return {
    left: r.left + r.width / 2 - w / 2,
    top: r.top + r.height / 2 - h / 2,
    width: w,
    height: h,
  };
}

/** 手札内特定カードの現在座標を取得 */
export function getHandCardRect(cardId: string): RectBox | null {
  const el = document.querySelector(`[data-card-id="${cardId}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export interface FlyCardOptions {
  from: RectBox;
  to: RectBox;
  imageSrc: string;
  duration?: number;
  startRotate?: number;
  endRotate?: number;
  arcHeight?: number;
}

/** カード1枚が座標Aから座標Bへ滑らかに飛ぶアニメーション */
export function animateFlyingCard(opts: FlyCardOptions): Promise<void> {
  const layer = ensureFxLayer();
  const duration = opts.duration ?? 440;
  const startRotate = opts.startRotate ?? -6;
  const endRotate = opts.endRotate ?? (Math.random() - 0.5) * 14;
  const arcY = opts.arcHeight ?? -26;

  const img = document.createElement('img');
  img.src = opts.imageSrc;
  img.alt = '';
  img.className = 'fx-flying-card';
  img.style.width = `${opts.to.width}px`;
  img.style.height = `${opts.to.height}px`;
  img.style.left = `${opts.to.left}px`;
  img.style.top = `${opts.to.top}px`;
  layer.appendChild(img);

  const dx = opts.from.left + opts.from.width / 2 - (opts.to.left + opts.to.width / 2);
  const dy = opts.from.top + opts.from.height / 2 - (opts.to.top + opts.to.height / 2);
  const startScale = Math.max(0.45, Math.min(1.25, opts.from.width / Math.max(1, opts.to.width)));

  const anim = img.animate(
    [
      {
        transform: `translate3d(${dx}px, ${dy}px, 0) scale(${startScale}) rotate(${startRotate}deg)`,
        opacity: 0.92,
      },
      {
        transform: `translate3d(${dx * 0.42}px, ${dy * 0.42 + arcY}px, 0) scale(${Math.max(startScale, 1.08)}) rotate(${(startRotate + endRotate) * 0.5}deg)`,
        opacity: 1,
        offset: 0.52,
      },
      {
        transform: `translate3d(0px, 0px, 0) scale(1) rotate(${endRotate}deg)`,
        opacity: 1,
      },
    ],
    {
      duration,
      easing: 'cubic-bezier(0.22, 0.82, 0.32, 1)',
      fill: 'forwards',
    }
  );

  return anim.finished
    .then(() => {})
    .catch(() => {})
    .finally(() => {
      img.remove();
    });
}

/** 場札着地時の光の波紋エフェクト */
export function spawnLandingRipple(color: CardColor | 'wild') {
  const discard = getDiscardRect();
  if (!discard) return;
  const layer = ensureFxLayer();

  const ripple = document.createElement('div');
  ripple.className = 'fx-landing-ripple';
  const cx = discard.left + discard.width / 2;
  const cy = discard.top + discard.height / 2;
  const hex = color === 'wild' ? '#ffe066' : COLOR_HEX[color];
  ripple.style.left = `${cx}px`;
  ripple.style.top = `${cy}px`;
  ripple.style.setProperty('--fx-color', hex);
  layer.appendChild(ripple);

  window.setTimeout(() => ripple.remove(), 550);
}

/** テーブル全体を一瞬軽く揺らす（+2 / +4 / スキップのインパクト用） */
export function triggerTableShake() {
  const stage = document.querySelector('.table-stage');
  if (!stage) return;
  stage.classList.remove('fx-shake');
  void (stage as HTMLElement).offsetWidth;
  stage.classList.add('fx-shake');
  window.setTimeout(() => stage.classList.remove('fx-shake'), 380);
}

/** スキップ対象のプレイヤーパネルを赤く揺らす */
export function flashSeatWarning(playerIndex: number) {
  const selector =
    playerIndex === 0
      ? '.player-turn-badge'
      : playerIndex === 1
        ? '.seat-left .cpu-panel'
        : playerIndex === 2
          ? '.seat-top .cpu-panel'
          : '.seat-right .cpu-panel';
  const el = document.querySelector(selector);
  if (!el) return;
  el.classList.remove('fx-seat-hit');
  void (el as HTMLElement).offsetWidth;
  el.classList.add('fx-seat-hit');
  window.setTimeout(() => el.classList.remove('fx-seat-hit'), 650);
}

/** 特殊カード発動時のリッチな中央オーバーレイ演出 */
export function triggerSpecialEffect(
  kind:
    | 'skip'
    | 'reverse'
    | 'color_change'
    | 'draw2'
    | 'wild_draw4'
    | 'uno'
    | 'challenge_guilty'
    | 'challenge_safe',
  color: CardColor,
  subtitle?: string
) {
  const layer = ensureFxLayer();
  const hex = COLOR_HEX[color];

  // 色チェンジ・ワイルド+4時は画面全体に広がるカラーウェーブを発動
  if (kind === 'color_change' || kind === 'wild_draw4') {
    const wave = document.createElement('div');
    wave.className = 'fx-color-wave';
    wave.style.setProperty('--fx-color', hex);
    layer.appendChild(wave);
    window.setTimeout(() => wave.remove(), 950);
  }

  // リバース時は中央に光る回転リング演出
  if (kind === 'reverse') {
    const spin = document.createElement('div');
    spin.className = 'fx-reverse-burst';
    spin.style.setProperty('--fx-color', hex);
    spin.innerHTML = `
      <svg viewBox="0 0 120 120" class="fx-reverse-svg">
        <circle cx="60" cy="60" r="46" fill="none" stroke="currentColor" stroke-width="5" stroke-dasharray="90 36" stroke-linecap="round"/>
        <path d="M 60 6 L 74 18 L 58 26 Z" fill="currentColor"/>
        <path d="M 60 114 L 46 102 L 62 94 Z" fill="currentColor"/>
      </svg>
    `;
    layer.appendChild(spin);
    window.setTimeout(() => spin.remove(), 950);
  }

  // 中央のインパクトバッジ
  const badge = document.createElement('div');
  badge.className = `fx-special-popup fx-${kind}`;
  badge.style.setProperty('--fx-color', hex);

  let icon = '';
  let mainText = '';
  let subText = subtitle ?? '';

  if (kind === 'skip') {
    icon = '⊘';
    mainText = 'SKIP!';
  } else if (kind === 'reverse') {
    icon = '⇄';
    mainText = 'REVERSE!';
  } else if (kind === 'color_change') {
    icon = '✦';
    mainText = `${COLOR_LABELS_JA[color]} に変更！`;
  } else if (kind === 'draw2') {
    icon = '+2';
    mainText = 'DRAW TWO!';
  } else if (kind === 'wild_draw4') {
    icon = '+4';
    mainText = `DRAW FOUR → ${COLOR_LABELS_JA[color]}`;
  } else if (kind === 'uno') {
    icon = '★';
    mainText = 'UNO!!';
  } else if (kind === 'challenge_guilty') {
    icon = '⚖';
    mainText = 'GUILTY! +4';
  } else if (kind === 'challenge_safe') {
    icon = '+6';
    mainText = 'NO BLUFF! +6';
  }

  badge.innerHTML = `
    <div class="fx-popup-icon">${icon}</div>
    <div class="fx-popup-title">${mainText}</div>
    ${subText ? `<div class="fx-popup-sub">${subText}</div>` : ''}
  `;
  layer.appendChild(badge);
  window.setTimeout(() => badge.remove(), 1450);
}

/** 複数枚のドローカード（+2 / +4 / 1枚引き）を山札から対象席へ連続飛翔 */
export async function animateDrawCardsToSeat(
  targetPlayerIndex: number,
  count: number,
  onEachLaunch?: (idx: number) => void
): Promise<void> {
  const from = getDeckRect();
  const to = getSeatRect(targetPlayerIndex);
  if (!from || !to) return;

  const jobs: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    onEachLaunch?.(i);
    const spreadX = (i - (count - 1) / 2) * 14;
    jobs.push(
      animateFlyingCard({
        from,
        to: { ...to, left: to.left + spreadX },
        imageSrc: './assets/cards/back.png',
        duration: 400,
        startRotate: 0,
        endRotate: (i - (count - 1) / 2) * 10,
        arcHeight: -24,
      })
    );
    if (i < count - 1) {
      await new Promise((r) => window.setTimeout(r, 180));
    }
  }
  await Promise.all(jobs);
}
