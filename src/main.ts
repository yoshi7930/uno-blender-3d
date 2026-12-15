// UNO Blender 3D Edition — メインUIコントローラー＆アニメーション付きゲームループ

import './style.css';
import {
  applyCardPlay,
  applyUnoCall,
  applyUnoPenalty,
  canPlayCard,
  chooseCpuCardRandomly,
  chooseCpuColorRandomly,
  createTitleState,
  drawFromDeck,
  getNextPlayerIndex,
  resolveDraw4Challenge,
  sortHand,
  startNewRound,
} from './engine';
import {
  animateDrawCardsToSeat,
  animateFlyingCard,
  clearAllFx,
  flashSeatWarning,
  getDeckRect,
  getDiscardRect,
  getHandCardRect,
  getSeatRect,
  spawnLandingRipple,
  triggerSpecialEffect,
  triggerTableShake,
  type RectBox,
} from './fx';
import { sound } from './sound';
import {
  COLOR_LABELS_JA,
  VALUE_LABELS_JA,
  type Card,
  type CardColor,
  type GameState,
  type Player,
} from './types';

const app = document.getElementById('app')!;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let state: GameState = createTitleState();
let showRulesModal = false;
let showInstallGuideModal = false;
let handWrapMode = false; // 手札が多いときの一覧（折り返し）表示切替
let savedHandScrollLeft = 0; // 再描画時に横スクロール位置を復元するための保存値
let cpuTimer: number | null = null;
let isAnimating = false;
let animSession = 0; // リスタート時に古い非同期アニメーションを中断するための世代番号
let lastRenderedBannerId = 0;
let pendingWildOriginRect: RectBox | null = null;
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let isStandalonePwa = false;

/** スタンドアロンPWAとして起動されているか判定 */
function detectStandaloneMode(): boolean {
  const mq = window.matchMedia?.('(display-mode: standalone)')?.matches ?? false;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mq || iosStandalone;
}

/** PWA（Service Worker登録・インストールイベント監視）を初期化 */
function initPwa() {
  isStandalonePwa = detectStandaloneMode();

  const mq = window.matchMedia?.('(display-mode: standalone)');
  if (mq && 'addEventListener' in mq) {
    mq.addEventListener('change', () => {
      isStandalonePwa = detectStandaloneMode();
      render();
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    render();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    isStandalonePwa = true;
    showInstallGuideModal = false;
    render();
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

/** インストールボタン押下時の処理（対応ブラウザはネイティブダイアログ、非対応環境は手順案内） */
async function handleInstallPwaClick() {
  sound.click();
  if (deferredInstallPrompt) {
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        deferredInstallPrompt = null;
      }
      render();
      return;
    } catch {
      // フォールバックとして手順案内モーダルを表示
    }
  }
  showInstallGuideModal = true;
  render();
}

/** タイトル画面へクリーンに戻る */
function handleBackToTitle() {
  sound.click();
  clearCpuTimer();
  clearAllFx();
  animSession++;
  isAnimating = false;
  handWrapMode = false;
  savedHandScrollLeft = 0;
  pendingWildOriginRect = null;
  setState(createTitleState(), true);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/** CPUタイマーをクリア */
function clearCpuTimer() {
  if (cpuTimer !== null) {
    window.clearTimeout(cpuTimer);
    cpuTimer = null;
  }
}

/** 状態更新＆再描画＆必要ならCPUターン予約 */
function setState(next: GameState, skipCpuSchedule = false) {
  const prevPhase = state.phase;
  state = next;

  if (prevPhase !== 'round_over' && state.phase === 'round_over') {
    clearCpuTimer();
    if (state.winnerId === 0) {
      sound.win();
    } else {
      sound.lose();
    }
  }

  render();
  if (!skipCpuSchedule) {
    scheduleCpuTurnIfNeeded();
  }
}

/** CPUの番なら自然なディレイでランダム思考を実行 */
function scheduleCpuTurnIfNeeded() {
  clearCpuTimer();
  if (isAnimating || state.phase !== 'playing') return;

  const currentPlayer = state.players[state.currentPlayerIndex];
  if (!currentPlayer.isCpu) return;

  // CPUの思考〜プレイのテンポを人間が盤面を追いやすいゆったりスピードに設定
  const delay = 1550 + Math.floor(Math.random() * 550);
  cpuTimer = window.setTimeout(() => {
    void executeCpuTurn();
  }, delay);
}

/** 配布アニメーション中に画面全体を再描画せず該当席だけ差分更新（ちらつき防止） */
function appendDealtCardToDom(
  playerIdx: number,
  card: Card,
  handCount: number,
  deckRemaining: number
) {
  const deckBadge = document.querySelector('#btn-draw-deck .deck-badge');
  if (deckBadge) {
    deckBadge.textContent = `山札 ${deckRemaining}`;
  }

  if (playerIdx === 0) {
    const handCardsEl = document.querySelector('.hand-cards');
    if (handCardsEl) {
      const btn = document.createElement('button');
      btn.className = 'hand-card-btn deal-in';
      btn.dataset.cardId = card.id;
      btn.style.setProperty('--card-overlap', '-14px');
      btn.disabled = true;
      btn.setAttribute(
        'aria-label',
        `${card.color === 'wild' ? '' : COLOR_LABELS_JA[card.color] + 'の'}${VALUE_LABELS_JA[card.value]}`
      );
      const img = document.createElement('img');
      img.src = card.image;
      img.alt = '';
      img.draggable = false;
      btn.appendChild(img);
      handCardsEl.appendChild(btn);
    }
    const myCountEl = document.getElementById('player-hand-count');
    if (myCountEl) {
      myCountEl.textContent = `| 手札 ${handCount}枚`;
    }
    return;
  }

  const seatSelector =
    playerIdx === 1 ? '.seat-left' : playerIdx === 2 ? '.seat-top' : '.seat-right';
  const countEl = document.querySelector(`${seatSelector} .cpu-count`);
  if (countEl) {
    countEl.textContent = `${handCount}枚`;
  }
  const miniWrap = document.querySelector(`${seatSelector} .cpu-mini-cards`);
  if (miniWrap && miniWrap.children.length < 7) {
    const img = document.createElement('img');
    img.className = 'cpu-mini-card deal-mini-in';
    img.src = './assets/cards/back.png';
    img.alt = '裏面カード';
    miniWrap.appendChild(img);
  }
}

/** ゲーム開始／やり直し時のカード配布アニメーション */
async function startGameWithDealAnimation() {
  clearCpuTimer();
  clearAllFx();
  const session = ++animSession;
  isAnimating = true;
  pendingWildOriginRect = null;
  savedHandScrollLeft = 0;

  const targetState = startNewRound();

  // 配布開始前の空テーブル状態を1回だけ描画（配布中は全置換せず差分更新してちらつきを防ぐ）
  const dealingPlayers: Player[] = targetState.players.map((p) => ({
    ...p,
    hand: [],
    calledUno: false,
  }));

  state = {
    ...targetState,
    phase: 'playing',
    players: dealingPlayers,
    deck: new Array(108).fill(targetState.discardPile[0]),
    discardPile: [],
    statusMessage: 'カードを配っています...',
    lastActionBanner: null,
  };
  render();
  await sleep(160);
  if (session !== animSession) return;

  const deckRect = getDeckRect();
  const flyJobs: Promise<void>[] = [];
  let dealStep = 0;
  let deckRemaining = 108;

  // 各プレイヤーへ7枚ずつ人間が配る自然なテンポで順番に配る（計28枚）
  for (let round = 0; round < 7; round++) {
    for (let pIdx = 0; pIdx < 4; pIdx++) {
      if (session !== animSession) return;
      const card = targetState.players[pIdx].hand[round];
      if (!card) continue;

      const seatRect = getSeatRect(pIdx);
      sound.dealCard(dealStep++);
      deckRemaining = Math.max(0, deckRemaining - 1);
      const currentDeckCount = deckRemaining;

      if (deckRect && seatRect) {
        flyJobs.push(
          animateFlyingCard({
            from: deckRect,
            to: seatRect,
            imageSrc: './assets/cards/back.png',
            duration: 420,
            startRotate: -5,
            endRotate: (Math.random() - 0.5) * 14,
            arcHeight: -20,
          }).then(() => {
            if (session !== animSession) return;
            dealingPlayers[pIdx].hand.push(card);
            appendDealtCardToDom(pIdx, card, dealingPlayers[pIdx].hand.length, currentDeckCount);
          })
        );
      } else {
        dealingPlayers[pIdx].hand.push(card);
      }

      await sleep(125);
    }
  }

  await Promise.all(flyJobs);
  if (session !== animSession) return;

  // 一呼吸おいて最初の場札1枚を山札から中央へめくる飛翔演出
  await sleep(220);
  if (session !== animSession) return;

  const firstCard = targetState.discardPile[0];
  const discardRect = getDiscardRect();
  if (deckRect && discardRect && firstCard) {
    sound.drawCard();
    await animateFlyingCard({
      from: deckRect,
      to: discardRect,
      imageSrc: firstCard.image,
      duration: 480,
      startRotate: -14,
      endRotate: firstCard.pileAngle ?? 0,
      arcHeight: -34,
    });
    if (session !== animSession) return;
    sound.playCard();
    spawnLandingRipple(targetState.activeColor);
  }

  // 初期盤面を確定（手札ソート済み）
  isAnimating = false;
  setState(targetState, true);

  // 最初のカードが特殊カードだった場合の演出・英語ボイス
  if (firstCard) {
    if (firstCard.value === 'skip') {
      sound.skip();
      triggerTableShake();
      flashSeatWarning(0);
      triggerSpecialEffect('skip', targetState.activeColor, 'あなたは1回休み');
    } else if (firstCard.value === 'reverse') {
      sound.reverse();
      triggerSpecialEffect('reverse', targetState.activeColor, '反時計回りで開始！');
    } else if (firstCard.value === 'draw2') {
      sound.drawPenalty(2);
      triggerTableShake();
      flashSeatWarning(0);
      triggerSpecialEffect('draw2', targetState.activeColor, 'あなたが2枚ドロー！');
    }
  }

  scheduleCpuTurnIfNeeded();
}

/** カード1枚を場に出す飛翔アニメーション＋特殊演出＆効果音を実行 */
async function playCardWithAnimation(
  playerIndex: number,
  card: Card,
  chosenWildColor?: CardColor,
  originRect?: RectBox | null
) {
  const session = animSession;
  isAnimating = true;
  clearCpuTimer();

  const fromRect =
    originRect ??
    (playerIndex === 0 ? getHandCardRect(card.id) : getSeatRect(playerIndex)) ??
    getSeatRect(playerIndex);
  const discardRect = getDiscardRect();

  // 飛翔開始の瞬間に手札からカードを抜く（テーブル着地後に消える違和感を解消）
  if (playerIndex === 0) {
    const leavingEl = app.querySelector<HTMLElement>(`[data-card-id="${card.id}"]`);
    if (leavingEl) {
      leavingEl.classList.add('is-leaving');
    }
    const myCountEl = document.getElementById('player-hand-count');
    if (myCountEl) {
      const nextCount = Math.max(0, state.players[0].hand.length - 1);
      myCountEl.textContent = `| 手札 ${nextCount}枚`;
    }
  } else {
    const seatSelector =
      playerIndex === 1 ? '.seat-left' : playerIndex === 2 ? '.seat-top' : '.seat-right';
    const countEl = document.querySelector(`${seatSelector} .cpu-count`);
    if (countEl) {
      const nextCount = Math.max(0, state.players[playerIndex].hand.length - 1);
      countEl.textContent = `${nextCount}枚`;
    }
    const lastMini = document.querySelector(`${seatSelector} .cpu-mini-cards .cpu-mini-card:last-child`);
    if (lastMini) {
      lastMini.classList.add('is-leaving');
    }
  }

  // 飛翔アニメーション実行（手札から抜けてテーブルへ飛ぶ自然なスピード・CPUは少しゆったり）
  if (fromRect && discardRect) {
    await animateFlyingCard({
      from: fromRect,
      to: discardRect,
      imageSrc: card.image,
      duration: playerIndex === 0 ? 460 : 560,
      startRotate: playerIndex === 0 ? -5 : (Math.random() - 0.5) * 16,
      endRotate: (Math.random() - 0.5) * 14,
      arcHeight: playerIndex === 0 ? -36 : -26,
    });
    if (session !== animSession) return;
  }

  // 状態遷移を計算
  const prevState = state;
  const nextState = applyCardPlay(prevState, playerIndex, card, chosenWildColor);
  const activeColor = nextState.activeColor;

  // 着地サウンド＋光の波紋
  sound.playCard();
  spawnLandingRipple(activeColor);

  // 盤面を更新（CPUスケジュールは特殊演出後に実行）
  setState(nextState, true);

  // 勝敗が決まった場合はここで終了
  if (nextState.phase === 'round_over') {
    isAnimating = false;
    return;
  }

  // 特殊カード発動時の専用演出＆英語ボイス発音
  const actor = nextState.players[playerIndex];
  const affectedIdx = getNextPlayerIndex(playerIndex, prevState.direction, 1);
  const affectedName = prevState.players[affectedIdx]?.name ?? '';

  if (card.value === 'skip') {
    sound.skip();
    triggerTableShake();
    flashSeatWarning(affectedIdx);
    triggerSpecialEffect('skip', activeColor, `${affectedName} は1回休み`);
    await sleep(980);
  } else if (card.value === 'reverse') {
    sound.reverse();
    triggerSpecialEffect(
      'reverse',
      activeColor,
      nextState.direction === 1 ? '時計回りに反転！' : '反時計回りに反転！'
    );
    await sleep(980);
  } else if (card.value === 'draw2') {
    sound.drawPenalty(2);
    triggerTableShake();
    flashSeatWarning(affectedIdx);
    triggerSpecialEffect('draw2', activeColor, `${affectedName} が2枚ドロー！`);
    await animateDrawCardsToSeat(affectedIdx, 2, (i) => sound.dealCard(i));
    await sleep(480);
  } else if (card.value === 'wild') {
    sound.colorChange(activeColor);
    triggerSpecialEffect('color_change', activeColor, `${actor.name} が色を変更`);
    await sleep(960);
  } else if (card.value === 'wild_draw4') {
    sound.drawPenalty(4, activeColor);
    triggerTableShake();
    flashSeatWarning(affectedIdx);
    triggerSpecialEffect('wild_draw4', activeColor, `${affectedName} へワイルド+4！`);
    await sleep(980);
    if (session !== animSession) return;

    // 被害者が自分ならチャレンジ選択モーダルを表示して入力待ち
    if (nextState.phase === 'draw4_challenge' && nextState.draw4Challenge) {
      if (nextState.draw4Challenge.victimId === 0) {
        isAnimating = false;
        render();
        return;
      }

      // 被害者がCPUの場合は50%の確率でチャレンジ（異議申し立て）を実行
      const cpuChallenges = Math.random() < 0.5;
      if (cpuChallenges) {
        await executeDraw4Challenge();
        return;
      } else {
        await finishDraw4Challenge(false);
        return;
      }
    }
  }

  if (session !== animSession) return;

  // CPUが残り1枚でUNO宣言した場合の演出＆英語ボイス
  if (actor.isCpu && actor.hand.length === 1 && actor.calledUno) {
    sound.uno();
    triggerSpecialEffect('uno', activeColor, `${actor.name} がUNO宣言！`);
    await sleep(850);
  }

  if (session !== animSession) return;
  isAnimating = false;
  render();
  scheduleCpuTurnIfNeeded();
}

/** ワイルド+4のチャレンジを実行（相手の手札全体は非公開のままテーブル上で判定＆進行） */
async function executeDraw4Challenge() {
  if (!state.draw4Challenge) return;
  const session = animSession;
  const info = state.draw4Challenge;
  const offenderName = state.players[info.offenderId]?.name ?? '相手';
  const victimName = state.players[info.victimId]?.name ?? '対象';
  isAnimating = true;

  // テーブル上の選択バーを閉じて判定演出へ
  state = {
    ...state,
    phase: 'playing',
    statusMessage: `${victimName} がチャレンジを宣言！「${COLOR_LABELS_JA[info.previousColor]}」を持っているか確認中...`,
  };
  render();

  sound.challenge();
  await sleep(900);
  if (session !== animSession) return;

  const guilty = info.hadMatchingColor;
  if (guilty) {
    sound.challengeGuilty();
    triggerTableShake();
    flashSeatWarning(info.offenderId);
    triggerSpecialEffect(
      'challenge_guilty',
      info.previousColor,
      `${offenderName} は「${COLOR_LABELS_JA[info.previousColor]}」を所持！反則で4枚ドロー`
    );
  } else {
    sound.challengeSafe();
    triggerTableShake();
    flashSeatWarning(info.victimId);
    triggerSpecialEffect(
      'challenge_safe',
      info.chosenColor,
      `${offenderName} に「${COLOR_LABELS_JA[info.previousColor]}」なし！${victimName} が6枚ドロー`
    );
  }

  await sleep(1200);
  if (session !== animSession) return;

  await finishDraw4Challenge(true);
}

/** ワイルド+4チャレンジ（またはそのまま4枚引く）のドロー飛翔＆状態確定を実行 */
async function finishDraw4Challenge(challenged: boolean) {
  if (!state.draw4Challenge) return;
  const session = animSession;
  const info = state.draw4Challenge;
  isAnimating = true;

  const guilty = challenged && info.hadMatchingColor;
  const drawTargetId = guilty ? info.offenderId : info.victimId;
  const drawCount: 4 | 6 = challenged ? (guilty ? 4 : 6) : 4;

  // モーダルを閉じてからカード飛翔アニメーションを見やすく実行
  state = {
    ...state,
    phase: 'playing',
  };
  render();

  flashSeatWarning(drawTargetId);
  await animateDrawCardsToSeat(drawTargetId, drawCount, (i) => sound.dealCard(i));
  if (session !== animSession) return;

  const resolvedState = resolveDraw4Challenge(state, challenged);
  setState(resolvedState, true);
  await sleep(260);
  if (session !== animSession) return;

  // 反則にならず出したCPUが残り1枚でUNO宣言済みだった場合はUNO演出
  const offender = resolvedState.players[info.offenderId];
  if (!guilty && offender.isCpu && offender.hand.length === 1 && offender.calledUno) {
    sound.uno();
    triggerSpecialEffect('uno', resolvedState.activeColor, `${offender.name} がUNO宣言！`);
    await sleep(650);
    if (session !== animSession) return;
  }

  isAnimating = false;
  render();
  scheduleCpuTurnIfNeeded();
}

/** CPUの1ターン実行（完全ランダム思考＋飛翔アニメーション） */
async function executeCpuTurn() {
  if (isAnimating || state.phase !== 'playing') return;
  const session = animSession;

  // プレイヤーがUNO宣言を忘れたまま次のCPUターンに入ったら、65%の確率でCPUが指摘！
  if (state.unoVulnerablePlayerId === 0 && Math.random() < 0.65) {
    isAnimating = true;
    const caller = state.players[state.currentPlayerIndex];
    sound.penalty();
    triggerTableShake();
    flashSeatWarning(0);
    await animateDrawCardsToSeat(0, 2, (i) => sound.dealCard(i));
    if (session !== animSession) return;
    isAnimating = false;
    setState(applyUnoPenalty(state, 0, caller.name));
    return;
  }

  const cpuIdx = state.currentPlayerIndex;
  const cpu = state.players[cpuIdx];
  if (!cpu.isCpu) return;

  const topCard = state.discardPile[state.discardPile.length - 1];
  const chosen = chooseCpuCardRandomly(cpu.hand, topCard, state.activeColor);

  if (chosen) {
    const chosenColor = chosen.color === 'wild' ? chooseCpuColorRandomly() : undefined;
    await playCardWithAnimation(cpuIdx, chosen, chosenColor);
    return;
  }

  // 出せるカードがない場合は山札から1枚引く飛翔アニメーション
  isAnimating = true;
  sound.drawCard();
  await animateDrawCardsToSeat(cpuIdx, 1);
  if (session !== animSession) return;

  const drawRes = drawFromDeck(state.deck, state.discardPile, 1);
  if (drawRes.drawn.length === 0) {
    isAnimating = false;
    const nextIdx = getNextPlayerIndex(cpuIdx, state.direction, 1);
    setState({
      ...state,
      currentPlayerIndex: nextIdx,
      statusMessage: `${cpu.name} は引けるカードがなくパスしました。`,
    });
    return;
  }

  const drawnCard = drawRes.drawn[0];
  const updatedPlayers = state.players.map((p, i) =>
    i === cpuIdx ? { ...p, hand: [...p.hand, drawnCard], calledUno: false } : p
  );

  const intermediateState: GameState = {
    ...state,
    players: updatedPlayers,
    deck: drawRes.deck,
    discardPile: drawRes.discardPile,
  };

  // 引いたカードが出せるならそのまま飛翔プレイ（標準ルール）
  if (canPlayCard(drawnCard, topCard, state.activeColor)) {
    state = intermediateState;
    render();
    await sleep(680);
    if (session !== animSession) return;
    const chosenColor = drawnCard.color === 'wild' ? chooseCpuColorRandomly() : undefined;
    await playCardWithAnimation(cpuIdx, drawnCard, chosenColor);
  } else {
    isAnimating = false;
    const nextIdx = getNextPlayerIndex(cpuIdx, state.direction, 1);
    setState({
      ...intermediateState,
      currentPlayerIndex: nextIdx,
      turnCount: state.turnCount + 1,
      statusMessage: `${cpu.name} は山札から1枚引いてパスしました。`,
    });
  }
}

/** プレイヤーがカードをクリック／タップしたときの処理 */
function handlePlayerCardClick(cardId: string) {
  if (isAnimating || state.phase !== 'playing' || state.currentPlayerIndex !== 0) return;

  const me = state.players[0];
  const card = me.hand.find((c) => c.id === cardId);
  if (!card) return;

  const topCard = state.discardPile[state.discardPile.length - 1];
  if (!canPlayCard(card, topCard, state.activeColor)) return;

  const originRect = getHandCardRect(card.id);

  if (card.color === 'wild') {
    sound.click();
    pendingWildOriginRect = originRect;
    setState({
      ...state,
      phase: 'choosing_color',
      pendingWildCard: card,
      statusMessage: '変更する色を選んでください。',
    });
    return;
  }

  void playCardWithAnimation(0, card, undefined, originRect);
}

/** ワイルドカードの色選択 */
function handleColorSelect(color: CardColor) {
  if (isAnimating || state.phase !== 'choosing_color') return;

  // 最初の場札がワイルドだったケース
  if (!state.pendingWildCard) {
    sound.colorChange(color, true);
    triggerSpecialEffect('color_change', color, '最初の色が決定！');
    setState({
      ...state,
      phase: 'playing',
      activeColor: color,
      statusMessage: `最初の色は「${COLOR_LABELS_JA[color]}」に決まりました！あなたの番です。`,
    });
    return;
  }

  const wildCard = state.pendingWildCard;
  const origin = pendingWildOriginRect;
  pendingWildOriginRect = null;
  // 色選択モーダルを閉じてから手札→テーブルの飛翔アニメーションを見せる
  state = {
    ...state,
    phase: 'playing',
    pendingWildCard: null,
  };
  render();
  void playCardWithAnimation(0, wildCard, color, origin);
}

/** プレイヤーが山札をクリックして1枚引く */
async function handlePlayerDraw() {
  if (isAnimating || state.phase !== 'playing' || state.currentPlayerIndex !== 0) return;
  const session = animSession;
  isAnimating = true;

  sound.drawCard();
  await animateDrawCardsToSeat(0, 1);
  if (session !== animSession) return;

  const drawRes = drawFromDeck(state.deck, state.discardPile, 1);
  if (drawRes.drawn.length === 0) {
    isAnimating = false;
    const nextIdx = getNextPlayerIndex(0, state.direction, 1);
    setState({
      ...state,
      currentPlayerIndex: nextIdx,
      statusMessage: '山札が空のためパスしました。',
    });
    return;
  }

  const drawnCard = drawRes.drawn[0];
  const players = state.players.map((p, i) =>
    i === 0 ? { ...p, hand: sortHand([...p.hand, drawnCard]), calledUno: false } : p
  );
  const topCard = drawRes.discardPile[drawRes.discardPile.length - 1];

  isAnimating = false;

  // 引いたカードがそのまま出せる場合、「今すぐ出す / パス」を選べる（標準ルール）
  if (canPlayCard(drawnCard, topCard, state.activeColor)) {
    setState({
      ...state,
      phase: 'drawn_decision',
      players,
      deck: drawRes.deck,
      discardPile: drawRes.discardPile,
      drawnCard,
      statusMessage: '引いたカードはすぐに出せます！出しますか？',
    });
  } else {
    const nextIdx = getNextPlayerIndex(0, state.direction, 1);
    setState({
      ...state,
      players,
      deck: drawRes.deck,
      discardPile: drawRes.discardPile,
      currentPlayerIndex: nextIdx,
      turnCount: state.turnCount + 1,
      statusMessage: '1枚引きましたが、出せるカードがないため次の番へ移ります。',
    });
  }
}

/** 引いた直後のカードをそのまま出す */
function handlePlayDrawnCard() {
  if (isAnimating || state.phase !== 'drawn_decision' || !state.drawnCard) return;
  const card = state.drawnCard;
  const originRect = getHandCardRect(card.id);

  if (card.color === 'wild') {
    sound.click();
    pendingWildOriginRect = originRect;
    setState({
      ...state,
      phase: 'choosing_color',
      pendingWildCard: card,
      drawnCard: null,
      statusMessage: '変更する色を選んでください。',
    });
    return;
  }

  void playCardWithAnimation(0, card, undefined, originRect);
}

/** 引いたカードを出さずにパスする */
function handlePassAfterDraw() {
  if (isAnimating || state.phase !== 'drawn_decision') return;
  sound.click();
  const nextIdx = getNextPlayerIndex(0, state.direction, 1);
  setState({
    ...state,
    phase: 'playing',
    drawnCard: null,
    currentPlayerIndex: nextIdx,
    turnCount: state.turnCount + 1,
    statusMessage: 'パスしました。次のプレイヤーの番です。',
  });
}

/** UNO宣言ボタン */
function handleCallUno() {
  sound.uno();
  triggerSpecialEffect('uno', state.activeColor, 'あなたのUNO宣言！');
  setState(applyUnoCall(state, 0));
}

/** CPUのUNO忘れを指摘する */
async function handleCatchUno() {
  if (
    isAnimating ||
    state.unoVulnerablePlayerId === null ||
    state.unoVulnerablePlayerId === 0
  ) {
    return;
  }
  const targetId = state.unoVulnerablePlayerId;
  const session = animSession;
  isAnimating = true;
  sound.penalty();
  triggerTableShake();
  flashSeatWarning(targetId);
  await animateDrawCardsToSeat(targetId, 2, (i) => sound.dealCard(i));
  if (session !== animSession) return;
  isAnimating = false;
  setState(applyUnoPenalty(state, targetId, 'あなた'));
}

/** CPUパネルHTMLを生成 */
function renderCpuPanel(player: Player): string {
  const isActive =
    state.phase === 'playing' &&
    state.discardPile.length > 0 &&
    state.currentPlayerIndex === player.id;
  const visibleMiniCount = Math.min(player.hand.length, 7);
  const minis = Array.from({ length: visibleMiniCount })
    .map(() => `<img class="cpu-mini-card" src="./assets/cards/back.png" alt="裏面カード" />`)
    .join('');

  return `
    <div class="cpu-panel ${isActive ? 'is-active' : ''}">
      ${player.calledUno && player.hand.length === 1 ? `<span class="uno-tag">UNO!</span>` : ''}
      <div class="cpu-header">
        <span class="cpu-name"><span class="turn-dot"></span>${player.name}</span>
        <span class="cpu-count ${player.hand.length <= 2 && player.hand.length > 0 ? 'low' : ''}">${player.hand.length}枚</span>
      </div>
      <div class="cpu-mini-cards">${minis}</div>
    </div>
  `;
}

/** 方向リングSVG */
function renderDirectionRing(): string {
  const dirClass = state.direction === 1 ? 'cw' : 'ccw';
  return `
    <svg class="direction-ring ${dirClass} color-${state.activeColor}" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <marker id="arrowHead" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
        </marker>
      </defs>
      <path d="M 38 100 A 62 62 0 0 1 100 38" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" marker-end="url(#arrowHead)" />
      <path d="M 162 100 A 62 62 0 0 1 100 162" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" marker-end="url(#arrowHead)" />
    </svg>
  `;
}

/** メイン画面レンダリング */
function render() {
  // 再描画前に現在の手札スクロール位置を記憶
  const prevScrollEl = app.querySelector<HTMLElement>('.hand-scroll');
  if (prevScrollEl && !handWrapMode) {
    savedHandScrollLeft = prevScrollEl.scrollLeft;
  }

  const me = state.players[0];
  const cpuLeft = state.players[1];
  const cpuTop = state.players[2];
  const cpuRight = state.players[3];

  // 手札が7枚以下に戻ったら通常の1段表示へ自動復帰
  if (me.hand.length <= 7 && handWrapMode) {
    handWrapMode = false;
  }

  const isDealing = state.phase === 'playing' && state.discardPile.length === 0;
  const isMyTurn =
    !isAnimating && !isDealing && state.phase === 'playing' && state.currentPlayerIndex === 0;
  const topCard = state.discardPile[state.discardPile.length - 1];
  const hasPlayableCard =
    isMyTurn && topCard ? me.hand.some((c) => canPlayCard(c, topCard, state.activeColor)) : false;

  // 捨て札の直近5枚を表示してリアルな山を作る
  const visibleDiscard = state.discardPile.slice(-5);
  const discardHtml = visibleDiscard
    .map((card, idx) => {
      const isLatest = idx === visibleDiscard.length - 1;
      const angle = card.pileAngle ?? 0;
      const dx = card.pileX ?? 0;
      const dy = card.pileY ?? 0;
      return `
        <img
          class="discard-card-img ${isLatest ? 'latest' : ''}"
          src="${card.image}"
          alt="${VALUE_LABELS_JA[card.value]}"
          style="transform: translate(${dx}px, ${dy}px) rotate(${angle}deg);"
        />
      `;
    })
    .join('');

  // 手札枚数に応じて重なり幅とサイズクラスを自動調整（押しやすさを確保しつつ画面内に収める）
  const handLen = me.hand.length;
  const overlapPx = handWrapMode
    ? 0
    : handLen <= 6
      ? -12
      : handLen <= 10
        ? -20
        : handLen <= 15
          ? -26
          : -28;
  const handDensityClass =
    handLen >= 16 ? 'dense-2' : handLen >= 11 ? 'dense-1' : '';
  const showHandWrapToggle = !isDealing && handLen >= 8;

  const handHtml = me.hand
    .map((card) => {
      const playable =
        isMyTurn && topCard ? canPlayCard(card, topCard, state.activeColor) : false;
      const isJustDrawn =
        state.phase === 'drawn_decision' && state.drawnCard?.id === card.id;
      const cls = isDealing
        ? 'deal-in'
        : isJustDrawn
          ? 'just-drawn'
          : isMyTurn
            ? playable
              ? 'playable'
              : 'unplayable'
            : '';
      return `
        <button
          class="hand-card-btn ${cls}"
          data-card-id="${card.id}"
          style="--card-overlap: ${overlapPx}px;"
          aria-label="${card.color === 'wild' ? '' : COLOR_LABELS_JA[card.color] + 'の'}${VALUE_LABELS_JA[card.value]}"
          ${!playable ? 'disabled' : ''}
        >
          <img src="${card.image}" alt="" draggable="false" />
        </button>
      `;
    })
    .join('');

  // UNO宣言ボタンの表示判定
  const showUnoCallBtn =
    !isDealing &&
    (state.phase === 'playing' || state.phase === 'drawn_decision') &&
    ((me.hand.length === 2 && isMyTurn && !me.calledUno) ||
      (me.hand.length === 1 && !me.calledUno));

  // CPUのUNO忘れ指摘ボタン
  const showCatchUnoBtn =
    !isDealing &&
    state.phase === 'playing' &&
    state.unoVulnerablePlayerId !== null &&
    state.unoVulnerablePlayerId !== 0;

  // 通常バナー（特殊演出ポップアップと被らないようにゲーム開始時・勝敗時のみ）
  let bannerHtml = '';
  if (
    state.lastActionBanner &&
    state.lastActionBanner.id !== lastRenderedBannerId &&
    (state.lastActionBanner.text === 'GAME START!' || state.phase === 'round_over')
  ) {
    lastRenderedBannerId = state.lastActionBanner.id;
    bannerHtml = `<div class="action-banner">${state.lastActionBanner.text}</div>`;
  }

  // 引いたカードを出すかパスかの選択バー
  const drawnBarHtml =
    state.phase === 'drawn_decision' && state.drawnCard
      ? `
        <div class="drawn-decision-bar">
          <span style="font-size:0.84rem;font-weight:700;">引いた「${VALUE_LABELS_JA[state.drawnCard.value]}」を出せます</span>
          <button class="btn-primary" id="btn-play-drawn">今すぐ出す</button>
          <button class="btn-secondary" id="btn-pass-drawn">パス</button>
        </div>
      `
      : '';

  // タイトルモーダル
  const titleModalHtml =
    state.phase === 'title'
      ? `
        <div class="modal-backdrop">
          <div class="modal-card">
            <div class="title-hero-cards">
              <img src="./assets/cards/red_7.png" alt="赤の7" />
              <img src="./assets/cards/blue_reverse.png" alt="青のリバース" />
              <img src="./assets/cards/wild_draw4.png" alt="ワイルド+4" />
              <img src="./assets/cards/back.png" alt="UNO裏面" />
            </div>
            <h1 class="modal-title">UNO — Blender 3D Edition</h1>
            <p class="modal-sub">
              Blenderでモデリング＆レンダリングした3Dカードとテーブルで遊ぶ、標準ルールの4人対戦UNO（あなた vs CPU 3人）です。
            </p>
            <div class="feature-chips">
              <span class="feature-chip">標準108枚デッキ</span>
              <span class="feature-chip">完全ランダム配布＆CPU</span>
              <span class="feature-chip">演出＆効果音付き</span>
              <span class="feature-chip">スマホ / PC 対応</span>
            </div>
            <button class="btn-primary" id="btn-start-game" style="width:100%;padding:13px 20px;font-size:1.05rem;">
              ゲームを始める
            </button>
            ${
              !isStandalonePwa
                ? `<button class="btn-install-outline" id="btn-install-pwa-title" type="button">
                    📲 スマホ／PCにインストール
                  </button>`
                : ''
            }
          </div>
        </div>
      `
      : '';

  // ワイルド色選択モーダル
  const colorModalHtml =
    state.phase === 'choosing_color'
      ? `
        <div class="modal-backdrop">
          <div class="modal-card" style="width:min(380px,92vw);">
            <h2 class="modal-title">色を選んでください</h2>
            <p class="modal-sub" style="margin-bottom:12px;">次のプレイヤーが場に出す色を指定します。</p>
            <div class="color-picker-grid">
              <button class="color-choice-btn red" data-choose-color="red">赤<span style="font-size:0.75rem;opacity:0.85;">RED</span></button>
              <button class="color-choice-btn blue" data-choose-color="blue">青<span style="font-size:0.75rem;opacity:0.85;">BLUE</span></button>
              <button class="color-choice-btn green" data-choose-color="green">緑<span style="font-size:0.75rem;opacity:0.85;">GREEN</span></button>
              <button class="color-choice-btn yellow" data-choose-color="yellow">黄<span style="font-size:0.75rem;opacity:0.85;">YELLOW</span></button>
            </div>
          </div>
        </div>
      `
      : '';

  // リザルトモーダル
  const resultModalHtml =
    state.phase === 'round_over'
      ? `
        <div class="modal-backdrop">
          <div class="modal-card">
            <h2 class="modal-title">${state.winnerId === 0 ? '🎉 あなたの勝利！' : `🏆 ${state.players[state.winnerId ?? 0].name} の勝利`}</h2>
            <p class="modal-sub">獲得スコア: <strong style="color:#ffe066;font-size:1.1rem;">${state.winnerScore} pt</strong>（${state.turnCount}ターン）</p>
            <div class="ranking-list">
              ${state.rankings
                .map(
                  (r, i) => `
                  <div class="ranking-row ${i === 0 ? 'winner' : ''}">
                    <span><strong>${i + 1}位</strong> ${r.name}</span>
                    <span>残り ${r.cardsLeft}枚（${r.penaltyPoints}pt）</span>
                  </div>
                `
                )
                .join('')}
            </div>
            <div class="result-actions">
              <button class="btn-primary" id="btn-play-again" style="width:100%;padding:12px 20px;font-size:1rem;">
                もう一度遊ぶ
              </button>
              <button class="btn-secondary" id="btn-back-title" style="width:100%;padding:11px 20px;font-size:0.95rem;">
                タイトルへ戻る
              </button>
            </div>
          </div>
        </div>
      `
      : '';

  // ワイルド+4 チャレンジ選択バー（モーダルではなくテーブル上で直接選択・相手手札は非公開）
  const challengeBarHtml =
    state.phase === 'draw4_challenge' &&
    state.draw4Challenge &&
    state.draw4Challenge.victimId === 0
      ? (() => {
          const info = state.draw4Challenge;
          const offenderName = state.players[info.offenderId]?.name ?? '相手';
          const prevLabel = COLOR_LABELS_JA[info.previousColor];
          return `
            <div class="challenge-decision-bar">
              <div class="challenge-bar-text">
                <span class="challenge-bar-pill">+4</span>
                <span>
                  <strong>${offenderName}</strong> にチャレンジしますか？
                  <span class="challenge-bar-hint">（直前の色 <span class="inline-color-chip ${info.previousColor}">${prevLabel}</span> 所持で反則+4 / 無ければ6枚ドロー）</span>
                </span>
              </div>
              <div class="challenge-bar-actions">
                <button class="btn-challenge-inline" id="btn-challenge-draw4">🔍 チャレンジ！</button>
                <button class="btn-secondary" id="btn-accept-draw4">そのまま4枚引く</button>
              </div>
            </div>
          `;
        })()
      : '';

  // ルール説明モーダル
  const rulesModalHtml = showRulesModal
    ? `
      <div class="modal-backdrop" id="rules-backdrop">
        <div class="modal-card">
          <h2 class="modal-title">UNO 標準ルール</h2>
          <ul class="rules-list">
            <li><strong>デッキ:</strong> 全108枚（各色0×1、1〜9・スキップ・リバース・ドロー2×各2、ワイルド×4、ワイルド+4×4）。</li>
            <li><strong>配布とCPU:</strong> 各プレイヤーに7枚ランダム配布。CPU 3人は出せるカード・色選択を完全ランダムで実行します。</li>
            <li><strong>出し方:</strong> 場の色または数字・記号が一致するカード、もしくはワイルド系を出せます。</li>
            <li><strong>ワイルド+4チャレンジ:</strong> +4を出された次の人は手札確認を要求できます。出した人が直前の場の色を持っていたら反則で出した人が4枚ドロー、持っていなければチャレンジ失敗で6枚ドローになります。</li>
            <li><strong>ドロー:</strong> 出せない場合は山札をタップして1枚引きます。引いたカードが出せる場合はそのまま出すかパスを選べます。</li>
            <li><strong>UNO宣言:</strong> 手札が残り1枚になるときに「UNO!」ボタンを押してください。忘れると指摘されて2枚ペナルティになります。</li>
          </ul>
          <button class="btn-primary" id="btn-close-rules" style="width:100%;">閉じる</button>
        </div>
      </div>
    `
    : '';

  // PWAインストール手順案内モーダル（iOS Safariや手動インストールが必要な環境向け）
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const installGuideModalHtml = showInstallGuideModal
    ? `
      <div class="modal-backdrop" id="install-guide-backdrop">
        <div class="modal-card">
          <h2 class="modal-title">📲 アプリをインストール</h2>
          <p class="modal-sub" style="margin-bottom:12px;">
            ホーム画面に追加すると、ブラウザの枠なしで全画面アプリとして遊べます。
          </p>
          <ul class="rules-list">
            ${
              isIos
                ? `
                  <li><strong>iPhone / iPad (Safari):</strong> 画面下の<strong>共有ボタン（□↑）</strong>をタップし、<strong>「ホーム画面に追加」</strong>を選んでください。</li>
                `
                : `
                  <li><strong>Android (Chrome):</strong> 右上のメニュー（<strong>⋮</strong>）をタップし、<strong>「アプリをインストール」</strong>または<strong>「ホーム画面に追加」</strong>を選んでください。</li>
                  <li><strong>iPhone / iPad (Safari):</strong> 画面下の共有ボタン（<strong>□↑</strong>）→<strong>「ホーム画面に追加」</strong>を選んでください。</li>
                  <li><strong>PC (Chrome / Edge):</strong> アドレスバー右端のインストールアイコン（またはメニュー→アプリをインストール）から追加できます。</li>
                `
            }
          </ul>
          <button class="btn-primary" id="btn-close-install-guide" style="width:100%;">閉じる</button>
        </div>
      </div>
    `
    : '';

  app.innerHTML = `
    <div class="table-stage">
      <header class="top-bar">
        <div class="brand">
          <span class="brand-logo">UNO</span>
          <span class="brand-sub">BLENDER 3D</span>
        </div>
        <div class="top-controls">
          ${
            !isStandalonePwa
              ? `<button class="icon-btn install-btn" id="btn-install-pwa" aria-label="アプリをインストール">
                  📲 インストール
                </button>`
              : ''
          }
          <button class="icon-btn" id="btn-sound" aria-label="効果音の切り替え">
            ${sound.enabled ? '🔊 音ON' : '🔇 音OFF'}
          </button>
          <button class="icon-btn" id="btn-rules">📖 ルール</button>
          ${
            state.phase !== 'title'
              ? `<button class="icon-btn" id="btn-restart">↻ やり直し</button>`
              : ''
          }
        </div>
      </header>

      <main class="board-grid">
        <section class="seat-left">${renderCpuPanel(cpuLeft)}</section>
        <section class="seat-top">${renderCpuPanel(cpuTop)}</section>
        <section class="seat-right">${renderCpuPanel(cpuRight)}</section>

        <section class="center-arena">
          ${bannerHtml}
          <div class="arena-ring-wrap">
            <div class="active-color-aura color-${state.activeColor}"></div>
            ${renderDirectionRing()}

            <button
              class="deck-slot ${isMyTurn && !hasPlayableCard ? 'suggest-draw' : ''}"
              id="btn-draw-deck"
              ${!isMyTurn ? 'disabled' : ''}
              aria-label="山札から1枚引く"
            >
              <img class="deck-stack-layer l3" src="./assets/cards/back.png" alt="" />
              <img class="deck-stack-layer l2" src="./assets/cards/back.png" alt="" />
              <img class="deck-stack-layer l1" src="./assets/cards/back.png" alt="山札" />
              <span class="deck-badge">${isMyTurn && !hasPlayableCard ? '引く！' : `山札 ${state.deck.length}`}</span>
            </button>

            <div class="discard-slot" aria-label="場札">
              ${discardHtml}
            </div>
          </div>

          <div class="center-meta">
            <div class="color-pill">
              <span class="color-swatch ${state.activeColor}"></span>
              <span>${COLOR_LABELS_JA[state.activeColor]}</span>
              <span style="opacity:0.65;font-size:0.75rem;">${state.direction === 1 ? '↻ 時計回り' : '↺ 反時計回り'}</span>
            </div>
            ${
              showUnoCallBtn
                ? `<button class="uno-action-btn" id="btn-call-uno">UNO!</button>`
                : ''
            }
            ${
              showCatchUnoBtn
                ? `<button class="uno-action-btn catch" id="btn-catch-uno">UNO忘れを指摘!</button>`
                : ''
            }
          </div>

          <div class="status-toast">${state.statusMessage}</div>
        </section>
      </main>

      <footer class="player-dock">
        ${drawnBarHtml}
        ${challengeBarHtml}
        <div class="player-info-bar">
          <div class="player-turn-badge ${isMyTurn ? 'my-turn' : ''}">
            <span>${isDealing ? 'カードを配布中...' : isMyTurn ? '★ あなたの番' : `${state.players[state.currentPlayerIndex]?.name ?? ''} の番`}</span>
            <span id="player-hand-count" style="opacity:0.75;">| 手札 ${me.hand.length}枚</span>
          </div>
          ${me.calledUno && me.hand.length <= 2 ? `<span class="uno-tag" style="position:static;">UNO宣言済</span>` : ''}
          ${
            showHandWrapToggle
              ? `<button class="hand-mode-btn" id="btn-toggle-hand-wrap" type="button">
                  ${handWrapMode ? '↔ 1列に戻す' : '▦ 全カード一覧'}
                </button>`
              : ''
          }
        </div>
        <div class="hand-scroll-wrap ${handWrapMode ? 'is-wrap' : ''}">
          ${
            !handWrapMode
              ? `<button class="hand-nav-btn left" id="btn-hand-left" type="button" aria-label="手札を左へスクロール" hidden>◀</button>`
              : ''
          }
          <div class="hand-scroll ${handWrapMode ? 'is-wrap' : ''}">
            <div class="hand-cards ${handDensityClass} ${handWrapMode ? 'is-wrap' : ''}">${handHtml}</div>
          </div>
          ${
            !handWrapMode
              ? `<button class="hand-nav-btn right" id="btn-hand-right" type="button" aria-label="手札を右へスクロール" hidden>▶</button>`
              : ''
          }
        </div>
      </footer>
    </div>

    ${titleModalHtml}
    ${colorModalHtml}
    ${resultModalHtml}
    ${rulesModalHtml}
    ${installGuideModalHtml}
  `;

  bindEvents();
}

/** DOMイベントをバインド */
function bindEvents() {
  document.getElementById('btn-start-game')?.addEventListener('click', () => {
    sound.unlock();
    sound.click();
    void startGameWithDealAnimation();
  });

  document.getElementById('btn-play-again')?.addEventListener('click', () => {
    sound.unlock();
    sound.click();
    void startGameWithDealAnimation();
  });

  document.getElementById('btn-back-title')?.addEventListener('click', handleBackToTitle);

  document.getElementById('btn-install-pwa')?.addEventListener('click', () => {
    void handleInstallPwaClick();
  });

  document.getElementById('btn-install-pwa-title')?.addEventListener('click', () => {
    void handleInstallPwaClick();
  });

  document.getElementById('btn-close-install-guide')?.addEventListener('click', () => {
    sound.click();
    showInstallGuideModal = false;
    render();
  });

  document.getElementById('install-guide-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      showInstallGuideModal = false;
      render();
    }
  });

  document.getElementById('btn-restart')?.addEventListener('click', () => {
    sound.unlock();
    sound.click();
    void startGameWithDealAnimation();
  });

  document.getElementById('btn-sound')?.addEventListener('click', () => {
    sound.setEnabled(!sound.enabled);
    if (sound.enabled) {
      sound.unlock();
      sound.click();
    }
    render();
  });

  document.getElementById('btn-toggle-hand-wrap')?.addEventListener('click', () => {
    sound.click();
    handWrapMode = !handWrapMode;
    render();
  });

  // 手札横スクロールの位置復元・左右ナビボタン制御・ホイール横スクロール対応
  const handScrollEl = app.querySelector<HTMLElement>('.hand-scroll');
  const btnHandLeft = document.getElementById('btn-hand-left') as HTMLButtonElement | null;
  const btnHandRight = document.getElementById('btn-hand-right') as HTMLButtonElement | null;

  if (handScrollEl && !handWrapMode) {
    const updateScrollNav = () => {
      const maxScroll = handScrollEl.scrollWidth - handScrollEl.clientWidth;
      const canScroll = maxScroll > 6;
      if (btnHandLeft) {
        btnHandLeft.hidden = !canScroll || handScrollEl.scrollLeft <= 4;
      }
      if (btnHandRight) {
        btnHandRight.hidden = !canScroll || handScrollEl.scrollLeft >= maxScroll - 4;
      }
    };

    // 前回のスクロール位置を安全範囲内で復元
    const maxInitial = Math.max(0, handScrollEl.scrollWidth - handScrollEl.clientWidth);
    handScrollEl.scrollLeft = Math.min(savedHandScrollLeft, maxInitial);
    updateScrollNav();
    window.requestAnimationFrame(updateScrollNav);

    handScrollEl.addEventListener(
      'scroll',
      () => {
        savedHandScrollLeft = handScrollEl.scrollLeft;
        updateScrollNav();
      },
      { passive: true }
    );

    // PCでのマウスホイール縦回転を手札の横スクロールに変換
    handScrollEl.addEventListener(
      'wheel',
      (e) => {
        if (handScrollEl.scrollWidth <= handScrollEl.clientWidth + 4) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          handScrollEl.scrollLeft += e.deltaY;
        }
      },
      { passive: false }
    );

    btnHandLeft?.addEventListener('click', () => {
      handScrollEl.scrollBy({
        left: -Math.max(180, handScrollEl.clientWidth * 0.55),
        behavior: 'smooth',
      });
    });

    btnHandRight?.addEventListener('click', () => {
      handScrollEl.scrollBy({
        left: Math.max(180, handScrollEl.clientWidth * 0.55),
        behavior: 'smooth',
      });
    });
  }

  document.getElementById('btn-rules')?.addEventListener('click', () => {
    sound.click();
    showRulesModal = true;
    render();
  });

  document.getElementById('btn-close-rules')?.addEventListener('click', () => {
    sound.click();
    showRulesModal = false;
    render();
  });

  document.getElementById('rules-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      showRulesModal = false;
      render();
    }
  });

  document.getElementById('btn-draw-deck')?.addEventListener('click', () => {
    void handlePlayerDraw();
  });
  document.getElementById('btn-play-drawn')?.addEventListener('click', handlePlayDrawnCard);
  document.getElementById('btn-pass-drawn')?.addEventListener('click', handlePassAfterDraw);
  document.getElementById('btn-call-uno')?.addEventListener('click', handleCallUno);
  document.getElementById('btn-catch-uno')?.addEventListener('click', () => {
    void handleCatchUno();
  });

  document.getElementById('btn-challenge-draw4')?.addEventListener('click', () => {
    if (isAnimating) return;
    sound.click();
    void executeDraw4Challenge();
  });

  document.getElementById('btn-accept-draw4')?.addEventListener('click', () => {
    if (isAnimating) return;
    sound.click();
    void finishDraw4Challenge(false);
  });

  app.querySelectorAll<HTMLButtonElement>('[data-card-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.cardId;
      if (id) handlePlayerCardClick(id);
    });
  });

  app.querySelectorAll<HTMLButtonElement>('[data-choose-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const col = btn.dataset.chooseColor as CardColor | undefined;
      if (col) handleColorSelect(col);
    });
  });
}

// PWA初期化＆初期描画
initPwa();
render();
