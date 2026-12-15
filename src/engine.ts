// UNO 標準ルールエンジン（108枚デッキ・完全ランダム配布・ランダムCPU思考）

import {
  CARD_COLORS,
  COLOR_LABELS_JA,
  VALUE_LABELS_JA,
  type Card,
  type CardColor,
  type CardValue,
  type Draw4ChallengeInfo,
  type GameState,
  type Player,
  type RankingEntry,
} from './types';

let bannerSeq = 1;

/** カード画像パスを生成 */
export function getCardImagePath(color: CardColor | 'wild', value: CardValue): string {
  if (value === 'wild') return './assets/cards/wild.png';
  if (value === 'wild_draw4') return './assets/cards/wild_draw4.png';
  return `./assets/cards/${color}_${value}.png`;
}

/** Fisher-Yates アルゴリズムによる完全ランダムシャッフル */
export function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** 標準UNO 108枚デッキを生成 */
export function createStandardDeck(): Card[] {
  const deck: Card[] = [];
  let seq = 1;

  for (const color of CARD_COLORS) {
    // 0 は各色1枚
    deck.push({
      id: `c_${seq++}`,
      color,
      value: '0',
      image: getCardImagePath(color, '0'),
    });

    // 1〜9、Skip、Reverse、Draw2 は各色2枚ずつ
    const doubles: CardValue[] = [
      '1', '2', '3', '4', '5', '6', '7', '8', '9',
      'skip', 'reverse', 'draw2',
    ];
    for (const value of doubles) {
      for (let copy = 0; copy < 2; copy++) {
        deck.push({
          id: `c_${seq++}`,
          color,
          value,
          image: getCardImagePath(color, value),
        });
      }
    }
  }

  // ワイルド × 4枚、ワイルドドロー4 × 4枚
  for (let i = 0; i < 4; i++) {
    deck.push({
      id: `c_${seq++}`,
      color: 'wild',
      value: 'wild',
      image: getCardImagePath('wild', 'wild'),
    });
    deck.push({
      id: `c_${seq++}`,
      color: 'wild',
      value: 'wild_draw4',
      image: getCardImagePath('wild', 'wild_draw4'),
    });
  }

  return shuffle(deck);
}

/** カードに場札用のランダムな角度・ズレを付与 */
export function stampPileTransform(card: Card): Card {
  return {
    ...card,
    pileAngle: (Math.random() - 0.5) * 24, // -12° 〜 +12°
    pileX: (Math.random() - 0.5) * 14,
    pileY: (Math.random() - 0.5) * 10,
  };
}

/** カード1枚の標準UNOペナルティ点数を計算 */
export function getCardPoints(card: Card): number {
  if (card.value === 'wild' || card.value === 'wild_draw4') return 50;
  if (card.value === 'skip' || card.value === 'reverse' || card.value === 'draw2') return 20;
  return parseInt(card.value, 10);
}

/** 手札を見やすくソート（色順→数字/記号順、ワイルドは右端） */
export function sortHand(hand: Card[]): Card[] {
  const colorOrder: Record<string, number> = {
    red: 0,
    blue: 1,
    green: 2,
    yellow: 3,
    wild: 4,
  };
  const valueOrder: Record<CardValue, number> = {
    '0': 0, '1': 1, '2': 2, '3': 3, '4': 4,
    '5': 5, '6': 6, '7': 7, '8': 8, '9': 9,
    skip: 10, reverse: 11, draw2: 12,
    wild: 13, wild_draw4: 14,
  };
  return [...hand].sort((a, b) => {
    const cd = colorOrder[a.color] - colorOrder[b.color];
    if (cd !== 0) return cd;
    return valueOrder[a.value] - valueOrder[b.value];
  });
}

/** 指定カードが現在の場にプレイ可能か判定（標準ルール） */
export function canPlayCard(card: Card, topCard: Card, activeColor: CardColor): boolean {
  if (card.color === 'wild') return true;
  if (card.color === activeColor) return true;
  if (card.value === topCard.value) return true;
  return false;
}

/** 次のプレイヤーのインデックスを計算 */
export function getNextPlayerIndex(current: number, direction: 1 | -1, steps = 1): number {
  return (((current + direction * steps) % 4) + 4) % 4;
}

/** 山札から指定枚数を安全に引く（尽きた場合は捨て札をランダム再シャッフル） */
export function drawFromDeck(
  deck: Card[],
  discardPile: Card[],
  count: number
): { drawn: Card[]; deck: Card[]; discardPile: Card[] } {
  let curDeck = [...deck];
  let curDiscard = [...discardPile];
  const drawn: Card[] = [];

  for (let i = 0; i < count; i++) {
    if (curDeck.length === 0) {
      if (curDiscard.length <= 1) break; // これ以上引けるカードがない
      const top = curDiscard[curDiscard.length - 1];
      const recycle = curDiscard.slice(0, -1).map((c) => ({
        ...c,
        pileAngle: undefined,
        pileX: undefined,
        pileY: undefined,
      }));
      curDeck = shuffle(recycle);
      curDiscard = [top];
    }
    const card = curDeck.pop();
    if (card) drawn.push(card);
  }

  return { drawn, deck: curDeck, discardPile: curDiscard };
}

/** CPUのランダム思考：出せるカードの中から完全ランダムに1枚選ぶ */
export function chooseCpuCardRandomly(
  hand: Card[],
  topCard: Card,
  activeColor: CardColor
): Card | null {
  const playable = hand.filter((c) => canPlayCard(c, topCard, activeColor));
  if (playable.length === 0) return null;
  const idx = Math.floor(Math.random() * playable.length);
  return playable[idx];
}

/** CPUのワイルド色選択：4色から完全ランダムに選ぶ */
export function chooseCpuColorRandomly(): CardColor {
  return CARD_COLORS[Math.floor(Math.random() * CARD_COLORS.length)];
}

/** タイトル画面用の初期状態を作成 */
export function createTitleState(): GameState {
  return {
    phase: 'title',
    players: [
      { id: 0, name: 'あなた', isCpu: false, seat: 'bottom', hand: [], calledUno: false },
      { id: 1, name: 'CPU 1', isCpu: true, seat: 'left', hand: [], calledUno: false },
      { id: 2, name: 'CPU 2', isCpu: true, seat: 'top', hand: [], calledUno: false },
      { id: 3, name: 'CPU 3', isCpu: true, seat: 'right', hand: [], calledUno: false },
    ],
    deck: [],
    discardPile: [],
    currentPlayerIndex: 0,
    direction: 1,
    activeColor: 'red',
    pendingWildCard: null,
    drawnCard: null,
    statusMessage: 'ゲームを開始してください',
    lastActionBanner: null,
    winnerId: null,
    winnerScore: 0,
    rankings: [],
    turnCount: 0,
    unoVulnerablePlayerId: null,
    draw4Challenge: null,
  };
}

/** 新しいラウンドを標準ルールで開始する */
export function startNewRound(): GameState {
  let deck = createStandardDeck();

  const players: Player[] = [
    { id: 0, name: 'あなた', isCpu: false, seat: 'bottom', hand: [], calledUno: false },
    { id: 1, name: 'CPU 1', isCpu: true, seat: 'left', hand: [], calledUno: false },
    { id: 2, name: 'CPU 2', isCpu: true, seat: 'top', hand: [], calledUno: false },
    { id: 3, name: 'CPU 3', isCpu: true, seat: 'right', hand: [], calledUno: false },
  ];

  // 各プレイヤーに7枚ずつランダム配布
  for (let r = 0; r < 7; r++) {
    for (const p of players) {
      const c = deck.pop();
      if (c) p.hand.push(c);
    }
  }
  // 自分の手札はプレイしやすいよう整列
  players[0].hand = sortHand(players[0].hand);

  // 最初の場札をめくる（標準ルール：Wild+4なら山札に戻して再シャッフル）
  let firstCard = deck.pop()!;
  while (firstCard.value === 'wild_draw4') {
    deck.unshift(firstCard);
    deck = shuffle(deck);
    firstCard = deck.pop()!;
  }

  const discardPile: Card[] = [stampPileTransform(firstCard)];
  let direction: 1 | -1 = 1;
  let currentPlayerIndex = 0; // 自分からスタート
  let activeColor: CardColor =
    firstCard.color === 'wild' ? chooseCpuColorRandomly() : firstCard.color;
  let phase: GameState['phase'] = 'playing';
  let statusMessage = 'あなたの番です！カードを出してください。';
  let banner: GameState['lastActionBanner'] = {
    text: 'GAME START!',
    color: activeColor,
    id: bannerSeq++,
  };

  // 最初の場札が特殊カードだった場合の標準ルール適用
  if (firstCard.value === 'wild') {
    phase = 'choosing_color';
    statusMessage = '最初のカードがワイルドです！好きな色を選んでください。';
    banner = { text: '最初の色を選択！', color: 'wild', id: bannerSeq++ };
  } else if (firstCard.value === 'skip') {
    currentPlayerIndex = getNextPlayerIndex(0, direction, 1);
    statusMessage = '最初のカードがスキップ！あなたの番はスキップされました。';
    banner = { text: 'SKIP!', color: activeColor, id: bannerSeq++ };
  } else if (firstCard.value === 'reverse') {
    direction = -1;
    currentPlayerIndex = 3; // ディーラー側（右のCPU 3）から逆回り
    statusMessage = '最初のカードがリバース！反時計回りで CPU 3 から開始します。';
    banner = { text: 'REVERSE!', color: activeColor, id: bannerSeq++ };
  } else if (firstCard.value === 'draw2') {
    const res = drawFromDeck(deck, discardPile, 2);
    deck = res.deck;
    players[0].hand = sortHand([...players[0].hand, ...res.drawn]);
    currentPlayerIndex = getNextPlayerIndex(0, direction, 1);
    statusMessage = '最初のカードがドロー2！あなたは2枚引いてスキップされました。';
    banner = { text: '+2 DRAW!', color: activeColor, id: bannerSeq++ };
  }

  return {
    phase,
    players,
    deck,
    discardPile,
    currentPlayerIndex,
    direction,
    activeColor,
    pendingWildCard: null,
    drawnCard: null,
    statusMessage,
    lastActionBanner: banner,
    winnerId: null,
    winnerScore: 0,
    rankings: [],
    turnCount: 1,
    unoVulnerablePlayerId: null,
    draw4Challenge: null,
  };
}

/** 勝敗確定時のランキング＆点数計算 */
function buildRoundOverState(state: GameState, winnerIndex: number): GameState {
  const winner = state.players[winnerIndex];
  const rankings: RankingEntry[] = state.players
    .map((p) => ({
      playerId: p.id,
      name: p.name,
      isCpu: p.isCpu,
      cardsLeft: p.hand.length,
      penaltyPoints: p.hand.reduce((sum, c) => sum + getCardPoints(c), 0),
    }))
    .sort((a, b) => a.cardsLeft - b.cardsLeft || a.penaltyPoints - b.penaltyPoints);

  const winnerScore = rankings.reduce((sum, r) => sum + r.penaltyPoints, 0);

  return {
    ...state,
    phase: 'round_over',
    winnerId: winner.id,
    winnerScore,
    rankings,
    drawnCard: null,
    pendingWildCard: null,
    unoVulnerablePlayerId: null,
    draw4Challenge: null,
    statusMessage: winner.isCpu
      ? `${winner.name} の勝利！`
      : 'あなたの勝利です！おめでとうございます！',
    lastActionBanner: {
      text: winner.isCpu ? `${winner.name} WIN!` : 'YOU WIN!',
      color: state.activeColor,
      id: bannerSeq++,
    },
  };
}

/** カードを1枚プレイし、特殊効果・ターン進行を適用した新しい状態を返す */
export function applyCardPlay(
  state: GameState,
  playerIndex: number,
  card: Card,
  chosenWildColor?: CardColor
): GameState {
  const players = state.players.map((p) => ({ ...p, hand: [...p.hand] }));
  const actor = players[playerIndex];

  // 手札からカードを取り除く
  const cardIdx = actor.hand.findIndex((c) => c.id === card.id);
  if (cardIdx === -1) return state;
  actor.hand.splice(cardIdx, 1);

  // 捨て札へ追加
  const discardPile = [...state.discardPile, stampPileTransform(card)];
  let deck = [...state.deck];
  let direction = state.direction;
  const nextActiveColor: CardColor =
    card.color === 'wild' ? (chosenWildColor ?? chooseCpuColorRandomly()) : card.color;

  // 手札が0枚なら即勝利！
  if (actor.hand.length === 0) {
    return buildRoundOverState(
      {
        ...state,
        players,
        deck,
        discardPile,
        activeColor: nextActiveColor,
      },
      playerIndex
    );
  }

  // UNO宣言チェック（残り1枚になった場合）
  let unoVulnerablePlayerId: number | null = null;
  if (actor.hand.length === 1) {
    if (actor.isCpu) {
      // CPUは85%の確率でしっかりUNO宣言、15%でうっかり忘れる（プレイヤーが指摘できる！）
      if (Math.random() < 0.85) {
        actor.calledUno = true;
      } else {
        actor.calledUno = false;
        unoVulnerablePlayerId = actor.id;
      }
    } else if (!actor.calledUno) {
      unoVulnerablePlayerId = actor.id;
    }
  } else {
    actor.calledUno = false;
  }

  // 特殊カードの効果を適用
  let steps = 1;
  let bannerText = '';
  let bannerColor: CardColor | 'wild' = nextActiveColor;
  let statusMessage = `${actor.name} が ${COLOR_LABELS_JA[nextActiveColor]}の${VALUE_LABELS_JA[card.value]} を出しました。`;

  if (card.value === 'reverse') {
    direction = (direction === 1 ? -1 : 1) as 1 | -1;
    bannerText = 'REVERSE!';
    statusMessage = `${actor.name} がリバース！順番が${direction === 1 ? '時計回り' : '反時計回り'}に反転しました。`;
  } else if (card.value === 'skip') {
    const skippedIdx = getNextPlayerIndex(playerIndex, direction, 1);
    steps = 2;
    bannerText = 'SKIP!';
    statusMessage = `${actor.name} がスキップ！${players[skippedIdx].name} は1回休みです。`;
  } else if (card.value === 'draw2') {
    const victimIdx = getNextPlayerIndex(playerIndex, direction, 1);
    const res = drawFromDeck(deck, discardPile, 2);
    deck = res.deck;
    discardPile.splice(0, discardPile.length, ...res.discardPile);
    players[victimIdx].hand =
      victimIdx === 0
        ? sortHand([...players[victimIdx].hand, ...res.drawn])
        : [...players[victimIdx].hand, ...res.drawn];
    players[victimIdx].calledUno = false;
    steps = 2;
    bannerText = '+2 DRAW!';
    statusMessage = `${actor.name} がドロー2！${players[victimIdx].name} が2枚引いてスキップされました。`;
  } else if (card.value === 'wild') {
    bannerText = `WILD → ${COLOR_LABELS_JA[nextActiveColor]}`;
    statusMessage = `${actor.name} がワイルド！色は「${COLOR_LABELS_JA[nextActiveColor]}」に変更されました。`;
  } else if (card.value === 'wild_draw4') {
    // 公式標準ルール：ワイルド+4は次のプレイヤーに「チャレンジ（手札確認）」の選択権を与える
    const victimIdx = getNextPlayerIndex(playerIndex, direction, 1);
    const previousColor = state.activeColor;
    const hadMatchingColor = actor.hand.some((c) => c.color === previousColor);
    const challengeInfo: Draw4ChallengeInfo = {
      offenderId: playerIndex,
      victimId: victimIdx,
      previousColor,
      chosenColor: nextActiveColor,
      hadMatchingColor,
      offenderHandSnapshot: sortHand([...actor.hand]),
    };

    return {
      ...state,
      phase: 'draw4_challenge',
      players,
      deck,
      discardPile,
      direction,
      activeColor: nextActiveColor,
      currentPlayerIndex: victimIdx,
      pendingWildCard: null,
      drawnCard: null,
      statusMessage: `${actor.name} がワイルド+4！色は「${COLOR_LABELS_JA[nextActiveColor]}」に！${players[victimIdx].name} はチャレンジできます。`,
      lastActionBanner: {
        text: `+4 → ${COLOR_LABELS_JA[nextActiveColor]}`,
        color: nextActiveColor,
        id: bannerSeq++,
      },
      turnCount: state.turnCount + 1,
      unoVulnerablePlayerId,
      draw4Challenge: challengeInfo,
    };
  }

  if (actor.hand.length === 1 && actor.calledUno && !bannerText) {
    bannerText = `${actor.name}: UNO!`;
  }

  const nextPlayerIndex = getNextPlayerIndex(playerIndex, direction, steps);

  return {
    ...state,
    phase: 'playing',
    players,
    deck,
    discardPile,
    direction,
    activeColor: nextActiveColor,
    currentPlayerIndex: nextPlayerIndex,
    pendingWildCard: null,
    drawnCard: null,
    statusMessage,
    lastActionBanner: bannerText
      ? { text: bannerText, color: bannerColor, id: bannerSeq++ }
      : state.lastActionBanner,
    turnCount: state.turnCount + 1,
    unoVulnerablePlayerId,
    draw4Challenge: null,
  };
}

/** ワイルド+4のチャレンジ（またはそのまま4枚引く）を確定適用する */
export function resolveDraw4Challenge(state: GameState, challenge: boolean): GameState {
  const info = state.draw4Challenge;
  if (!info) return state;

  const players = state.players.map((p) => ({ ...p, hand: [...p.hand] }));
  const offender = players[info.offenderId];
  const victim = players[info.victimId];

  // チャレンジして反則あり（出した人が直前の場の色を持っていた）
  const guilty = challenge && info.hadMatchingColor;
  const drawTargetId = guilty ? info.offenderId : info.victimId;
  const drawCount: 4 | 6 = challenge ? (guilty ? 4 : 6) : 4;

  const res = drawFromDeck(state.deck, state.discardPile, drawCount);
  const drawTarget = players[drawTargetId];
  drawTarget.hand =
    drawTargetId === 0
      ? sortHand([...drawTarget.hand, ...res.drawn])
      : [...drawTarget.hand, ...res.drawn];
  drawTarget.calledUno = false;

  // 反則ありなら被害者がドローを免れて自分の番、それ以外は被害者が1回休みで次の人へ
  const nextPlayerIndex = guilty
    ? info.victimId
    : getNextPlayerIndex(info.offenderId, state.direction, 2);

  // 反則ありで出した人が4枚引いた場合、UNO忘れ状態も解除
  const nextUnoVulnerable =
    guilty && state.unoVulnerablePlayerId === info.offenderId
      ? null
      : state.unoVulnerablePlayerId;

  let statusMessage: string;
  let bannerText: string;

  if (!challenge) {
    statusMessage = `${victim.name} は4枚引いてスキップされました。色は「${COLOR_LABELS_JA[info.chosenColor]}」です。`;
    bannerText = `+4 DRAW!`;
  } else if (guilty) {
    statusMessage = `チャレンジ成功！${offender.name} は「${COLOR_LABELS_JA[info.previousColor]}」を持っていたため反則で4枚引き、${victim.name} の番になります！`;
    bannerText = `反則 +4!`;
  } else {
    statusMessage = `チャレンジ失敗！${offender.name} は「${COLOR_LABELS_JA[info.previousColor]}」を持っていませんでした。${victim.name} がペナルティで6枚引きます！`;
    bannerText = `チャレンジ失敗 +6!`;
  }

  return {
    ...state,
    phase: 'playing',
    players,
    deck: res.deck,
    discardPile: res.discardPile,
    currentPlayerIndex: nextPlayerIndex,
    unoVulnerablePlayerId: nextUnoVulnerable,
    draw4Challenge: null,
    statusMessage,
    lastActionBanner: {
      text: bannerText,
      color: info.chosenColor,
      id: bannerSeq++,
    },
  };
}

/** プレイヤーがUNO宣言ボタンを押したときの処理 */
export function applyUnoCall(state: GameState, playerIndex: number): GameState {
  const players = state.players.map((p) => ({ ...p }));
  const p = players[playerIndex];
  if (p.hand.length > 2) return state;

  p.calledUno = true;
  const clearedVulnerable =
    state.unoVulnerablePlayerId === p.id ? null : state.unoVulnerablePlayerId;

  return {
    ...state,
    players,
    unoVulnerablePlayerId: clearedVulnerable,
    statusMessage: `${p.name} が「UNO!」と宣言しました！`,
    lastActionBanner: {
      text: 'UNO!!',
      color: state.activeColor,
      id: bannerSeq++,
    },
  };
}

/** UNO宣言忘れのペナルティ（2枚ドロー）を適用 */
export function applyUnoPenalty(state: GameState, targetPlayerId: number, callerName: string): GameState {
  const players = state.players.map((p) => ({ ...p, hand: [...p.hand] }));
  const target = players.find((p) => p.id === targetPlayerId);
  if (!target || target.hand.length !== 1 || target.calledUno) return state;

  const res = drawFromDeck(state.deck, state.discardPile, 2);
  target.hand =
    target.id === 0
      ? sortHand([...target.hand, ...res.drawn])
      : [...target.hand, ...res.drawn];
  target.calledUno = false;

  return {
    ...state,
    players,
    deck: res.deck,
    discardPile: res.discardPile,
    unoVulnerablePlayerId: null,
    statusMessage: `${callerName} がUNO忘れを指摘！${target.name} はペナルティで2枚引きました。`,
    lastActionBanner: {
      text: 'UNO忘れ +2!',
      color: 'red',
      id: bannerSeq++,
    },
  };
}
