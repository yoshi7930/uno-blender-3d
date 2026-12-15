// UNO ゲームの型定義

export type CardColor = 'red' | 'blue' | 'green' | 'yellow';
export type CardColorOrWild = CardColor | 'wild';

export type NumberValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type ActionValue = 'skip' | 'reverse' | 'draw2';
export type WildValue = 'wild' | 'wild_draw4';
export type CardValue = NumberValue | ActionValue | WildValue;

export interface Card {
  id: string;
  color: CardColorOrWild;
  value: CardValue;
  image: string;
  // 捨て札に置かれたときの自然なランダム角度・位置ズレ
  pileAngle?: number;
  pileX?: number;
  pileY?: number;
}

export interface Player {
  id: number;
  name: string;
  isCpu: boolean;
  seat: 'bottom' | 'left' | 'top' | 'right';
  hand: Card[];
  calledUno: boolean;
}

export type GamePhase =
  | 'title'
  | 'playing'
  | 'choosing_color'
  | 'drawn_decision'
  | 'draw4_challenge'
  | 'draw4_challenge_result'
  | 'round_over';

/** ワイルドドロー4のチャレンジ（異議申し立て）状態 */
export interface Draw4ChallengeInfo {
  offenderId: number; // +4を出したプレイヤーID
  victimId: number; // チャレンジ権を持つ次のプレイヤーID
  previousColor: CardColor; // +4が出される直前の場の色（反則判定の基準色）
  chosenColor: CardColor; // +4で指定された新しい色
  hadMatchingColor: boolean; // 出した人が基準色のカードを持っていたか（反則あり）
  offenderHandSnapshot: Card[]; // チャレンジ時に公開する、出した人の手札スナップショット
  resolution?: {
    challenged: boolean;
    guilty: boolean;
    drawTargetId: number;
    drawCount: 4 | 6;
  };
}

export interface RankingEntry {
  playerId: number;
  name: string;
  isCpu: boolean;
  cardsLeft: number;
  penaltyPoints: number;
}

export interface GameState {
  phase: GamePhase;
  players: Player[];
  deck: Card[];
  discardPile: Card[];
  currentPlayerIndex: number;
  direction: 1 | -1; // 1: 時計回り (下->左->上->右), -1: 反時計回り
  activeColor: CardColor;
  pendingWildCard: Card | null;
  drawnCard: Card | null; // 引いた直後に出すかパスか選べるカード
  statusMessage: string;
  lastActionBanner: { text: string; color?: CardColor | 'wild'; id: number } | null;
  winnerId: number | null;
  winnerScore: number;
  rankings: RankingEntry[];
  turnCount: number;
  unoVulnerablePlayerId: number | null; // UNO宣言を忘れているプレイヤーID
  draw4Challenge: Draw4ChallengeInfo | null; // ワイルド+4チャレンジ中の情報
}

export const CARD_COLORS: readonly CardColor[] = ['red', 'blue', 'green', 'yellow'] as const;

export const COLOR_LABELS_JA: Record<CardColor, string> = {
  red: '赤',
  blue: '青',
  green: '緑',
  yellow: '黄',
};

export const VALUE_LABELS_JA: Record<CardValue, string> = {
  '0': '0',
  '1': '1',
  '2': '2',
  '3': '3',
  '4': '4',
  '5': '5',
  '6': '6',
  '7': '7',
  '8': '8',
  '9': '9',
  skip: 'スキップ',
  reverse: 'リバース',
  draw2: 'ドロー2',
  wild: 'ワイルド',
  wild_draw4: 'ワイルド+4',
};
