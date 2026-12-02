export type SpotType = 'sapa' | 'sg' | 'report';
/** 表示用のカテゴリ（アイコン・色分け用）。ロジックには使わない */
export type SpotCategory = 'sapa' | 'sg' | 'store' | 'report';
export type Availability = 'best' | 'good' | 'busy' | 'full';

export interface Spot {
  id: string;
  name: string;
  /** カード上の補足表記（仮称など） */
  nameNote?: string;
  type: SpotType;
  /** 表示用カテゴリ（アイコン・色分け） */
  category: SpotCategory;
  /** 初期状態（シミュレーション開始時点）での「到着まで」分数 */
  etaBase: number;
  availability: Availability;
  qualities: string[];
  /** ドライバー報告スポットのみ */
  reports?: { count: number; freshness: string };
  /** 本日の休憩プランの行き先 */
  isPlan?: boolean;
}

/** 430休憩ルール: 連続運転4時間（240分）まで */
export const LIMIT_MIN = 240;
/** 初期状態の連続運転経過（2時間40分） */
export const INITIAL_ELAPSED_MIN = 160;
/** 出発時刻 21:00（分換算） */
export const DEPARTURE_MIN = 21 * 60;

export const TYPE_LABEL: Record<SpotType, string> = {
  sapa: 'SA・PA',
  sg: 'SG営業所',
  report: 'ドライバー報告',
};

export const CATEGORY_LABEL: Record<SpotCategory, string> = {
  sapa: 'SA・PA',
  sg: 'SG営業所',
  store: '大型車OK店舗駐車場',
  report: 'ドライバー報告スポット',
};

export const AVAILABILITY_META: Record<
  Availability,
  { symbol: string; label: string; score: number }
> = {
  best: { symbol: '◎', label: '空きに余裕', score: 3 },
  good: { symbol: '○', label: '空きあり', score: 2 },
  busy: { symbol: '△', label: '混雑', score: 1 },
  full: { symbol: '×', label: '満車予測', score: 0 },
};

export const INITIAL_SPOTS: Spot[] = [
  {
    id: 'kohoku',
    name: '港北PA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 15,
    availability: 'busy',
    qualities: ['トイレ', '大型車マス'],
  },
  {
    id: 'ebina',
    name: '海老名SA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 25,
    availability: 'good',
    qualities: ['食堂', 'シャワー', 'トイレ', '大型車マス'],
  },
  {
    id: 'sg-atsugi',
    name: 'SG営業所（厚木）',
    nameNote: '※仮称',
    type: 'sg',
    category: 'sg',
    etaBase: 35,
    availability: 'best',
    qualities: ['仮眠室あり', 'シャワー', 'トイレ'],
  },
  {
    id: 'nakai',
    name: '中井PA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 40,
    availability: 'full',
    qualities: ['トイレ'],
  },
  {
    id: 'report-conveni',
    name: '国道沿いの大型車可コンビニ',
    type: 'report',
    category: 'store',
    etaBase: 50,
    availability: 'good',
    qualities: ['トイレ', '大型車マス'],
    reports: { count: 12, freshness: '8分前' },
  },
  {
    id: 'ashigara',
    name: '足柄SA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 60,
    availability: 'best',
    qualities: ['仮眠可', '食堂', 'シャワー', 'トイレ'],
    isPlan: true,
  },
  {
    id: 'surugawan',
    name: '駿河湾沼津SA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 95,
    availability: 'best',
    qualities: ['食堂', 'シャワー', '静か', 'トイレ'],
  },
];

/** 「ドライバー報告が届いた」で出現する新スポット */
export const REPORT_SPOT: Spot = {
  id: 'report-oimatsuda',
  name: '大井松田IC近くの大型車可スペース',
  type: 'report',
  category: 'report',
  etaBase: 45,
  availability: 'best',
  qualities: ['静か', 'トイレ', '大型車マス'],
  reports: { count: 3, freshness: 'たった今' },
};

/** 分 → 「◯時間◯分」表記 */
export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}分`;
  if (m === 0) return `${h}時間`;
  return `${h}時間${m}分`;
}

/** 0:00起点の分 → 時刻表記（24時以降は「翌」を付ける） */
export function formatClock(absMin: number): string {
  const day = Math.floor(absMin / 1440);
  const within = absMin % 1440;
  const h = Math.floor(within / 60);
  const m = within % 60;
  const body = `${h}:${String(m).padStart(2, '0')}`;
  return day > 0 ? `翌${body}` : body;
}

export interface EvaluatedSpot {
  spot: Spot;
  eta: number;
  availability: Availability;
  reachable: boolean;
  score: number;
}

/**
 * おすすめ判定: 期限内に到着でき、満車でない候補の中から
 * 「空き予測の良さ × 10 + 休憩の質タグ数」で最も高いものを選ぶ。
 */
export function evaluateSpots(
  spots: Spot[],
  advances: number,
  fullIds: ReadonlySet<string>,
  addedAdvanceById: ReadonlyMap<string, number>,
  remaining: number,
): EvaluatedSpot[] {
  return spots
    .map((spot) => {
      const addedAt = addedAdvanceById.get(spot.id) ?? 0;
      const eta = Math.max(5, spot.etaBase - 30 * (advances - addedAt));
      const availability: Availability = fullIds.has(spot.id)
        ? 'full'
        : spot.availability;
      const reachable = eta <= remaining;
      const score =
        AVAILABILITY_META[availability].score * 10 + spot.qualities.length;
      return { spot, eta, availability, reachable, score };
    })
    .sort((a, b) => a.eta - b.eta);
}

export function pickRecommendation(
  evaluated: EvaluatedSpot[],
): EvaluatedSpot | null {
  const candidates = evaluated.filter(
    (e) => e.reachable && e.availability !== 'full',
  );
  if (candidates.length === 0) return null;
  return candidates.reduce((best, cur) =>
    cur.score > best.score ||
    (cur.score === best.score && cur.eta < best.eta)
      ? cur
      : best,
  );
}

/** プランの振替先: おすすめと同じ基準で、指定した候補以外から最良のものを選ぶ */
export function pickBackup(
  evaluated: EvaluatedSpot[],
  excludeId: string | null,
): EvaluatedSpot | null {
  const candidates = evaluated.filter(
    (e) =>
      e.reachable && e.availability !== 'full' && e.spot.id !== excludeId,
  );
  if (candidates.length === 0) return null;
  return candidates.reduce((best, cur) =>
    cur.score > best.score ||
    (cur.score === best.score && cur.eta < best.eta)
      ? cur
      : best,
  );
}

/** おすすめ理由の一言 */
export function recommendationReason(e: EvaluatedSpot): string {
  const q = e.spot.qualities;
  if (e.spot.type === 'sg') {
    return '自社拠点なので確実に停められます。仮眠室・シャワー・トイレも使えます';
  }
  if (e.spot.id === 'ashigara') {
    return '期限まで余裕があり、空き予測◎。シャワー・仮眠もできます';
  }
  const avail = AVAILABILITY_META[e.availability];
  const qualityText =
    q.length > 0 ? `${q.join('・')}が利用できます` : '休憩設備があります';
  return `空き予測${avail.symbol}（${avail.label}）。${qualityText}`;
}

/** 振替メッセージ用の短い理由 */
export function shortReason(e: EvaluatedSpot): string {
  if (e.spot.type === 'sg') return '自社拠点なので確実に停められます';
  if (e.spot.type === 'report')
    return 'ドライバーの報告で空き予測◎が届いています';
  const avail = AVAILABILITY_META[e.availability];
  return `空き予測${avail.symbol}で、${e.spot.qualities.join('・')}が利用できます`;
}
