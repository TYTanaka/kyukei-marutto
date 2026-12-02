export type SpotType = 'sapa' | 'sg' | 'report';
/** 表示用のカテゴリ（アイコン・色分け用）。ロジックには使わない */
export type SpotCategory = 'sapa' | 'sg' | 'store' | 'report';
export type Availability = 'best' | 'good' | 'busy' | 'full';

export interface Quality {
  label: string;
  /** 営業時間などの併記（食堂・シャワー・入浴など） */
  hours?: string;
}

export interface Spot {
  id: string;
  name: string;
  type: SpotType;
  /** 表示用カテゴリ（アイコン・色分け） */
  category: SpotCategory;
  /** 初期状態（シミュレーション開始時点）での「到着まで」分数 */
  etaBase: number;
  availability: Availability;
  qualities: Quality[];
  /** 空き予測の根拠の一言（ドライバー報告スポットは reports 側で表現） */
  basis?: string;
  /** ドライバー報告スポットのみ */
  reports?: { count: number; freshness: string };
  /** 本日の休憩プランの行き先 */
  isPlan?: boolean;
}

/** 430休憩ルール: 連続運転4時間（240分）まで */
export const LIMIT_MIN = 240;
/** 430休憩の所要時間 */
export const REST_MIN = 30;
/** 事故渋滞シミュレーションで到着予測が遅れる分数 */
export const CONGESTION_DELAY_MIN = 25;
/** 初期状態の連続運転経過（2時間40分） */
export const INITIAL_ELAPSED_MIN = 160;
/** 出発時刻 21:00（分換算） */
export const DEPARTURE_MIN = 21 * 60;
/** 初期状態の現在時刻（絶対分）: 12/1 23:40 */
export const INITIAL_CLOCK_ABS = DEPARTURE_MIN + INITIAL_ELAPSED_MIN;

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
    qualities: [{ label: 'トイレ' }, { label: '大型車マス' }],
    basis: '金曜深夜は混雑する傾向（実績ベース）',
  },
  {
    id: 'ebina',
    name: '海老名SA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 25,
    availability: 'good',
    qualities: [
      { label: '食堂', hours: '7:00〜22:00' },
      { label: 'シャワー', hours: '24時間' },
      { label: 'トイレ' },
      { label: '大型車マス' },
    ],
    basis: '同時刻の実績では空きあり',
  },
  {
    id: 'sg-atsugi',
    name: 'SG営業所（厚木エリア）',
    type: 'sg',
    category: 'sg',
    etaBase: 35,
    availability: 'best',
    qualities: [
      { label: '仮眠室あり', hours: '24時間' },
      { label: 'シャワー', hours: '24時間' },
      { label: 'トイレ' },
    ],
    basis: '自社拠点のため駐車枠を確保できる想定',
  },
  {
    id: 'nakai',
    name: '中井PA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 40,
    availability: 'full',
    qualities: [{ label: 'トイレ' }],
    basis: '同時刻の実績では満車',
  },
  {
    id: 'report-conveni',
    name: '国道沿いの大型車可コンビニ',
    type: 'report',
    category: 'store',
    etaBase: 50,
    availability: 'good',
    qualities: [{ label: 'トイレ' }, { label: '大型車マス' }],
    reports: { count: 12, freshness: '8分前' },
  },
  {
    id: 'ashigara',
    name: '足柄SA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 60,
    availability: 'best',
    qualities: [
      { label: '仮眠可' },
      { label: '食堂', hours: '24時間' },
      { label: 'シャワー', hours: '6:00〜25:00' },
      { label: '入浴', hours: '10:00〜24:00' },
      { label: 'トイレ' },
    ],
    basis: '先週金曜の同時刻も空きあり（実績ベース）',
    isPlan: true,
  },
  {
    id: 'surugawan',
    name: '駿河湾沼津SA',
    type: 'sapa',
    category: 'sapa',
    etaBase: 95,
    availability: 'best',
    qualities: [
      { label: '食堂', hours: '24時間' },
      { label: 'シャワー', hours: '6:00〜25:00' },
      { label: '静か' },
      { label: 'トイレ' },
    ],
    basis: '同時刻の実績では空きあり',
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
  qualities: [{ label: '静か' }, { label: 'トイレ' }, { label: '大型車マス' }],
  reports: { count: 3, freshness: 'たった今' },
};

/** スポットのルート上の位置（出発からの走行累計分） */
export function spotPosition(
  spot: Spot,
  addedPosById: ReadonlyMap<string, number>,
): number {
  return addedPosById.get(spot.id) ?? INITIAL_ELAPSED_MIN + spot.etaBase;
}

/** 分 → 「◯時間◯分」表記 */
export function formatDuration(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}分`;
  if (m === 0) return `${h}時間`;
  return `${h}時間${m}分`;
}

/**
 * 0:00起点の絶対分 → 日付つき時刻表記。
 * シナリオは 12/1 出発なので day 0 = 12/1、day 1 = 12/2。
 * 例: 1420 → 「12/1 23:40」、1480 → 「12/2 0:40」
 */
export function formatClock(absMin: number): string {
  const day = Math.floor(absMin / 1440);
  const within = absMin - day * 1440;
  const h = Math.floor(within / 60);
  const m = within % 60;
  return `12/${1 + day} ${h}:${String(m).padStart(2, '0')}`;
}

export interface EvaluatedSpot {
  spot: Spot;
  /** ルート上の位置（出発からの走行累計分） */
  pos: number;
  /** 現在位置から到着まで（分）。通過済みは0以下 */
  eta: number;
  /** 到着時刻が現在時刻を過ぎた（通過してしまった）候補 */
  passed: boolean;
  availability: Availability;
  reachable: boolean;
  score: number;
}

/**
 * 候補の評価: 到着までの分数は「スポットの位置 − 現在の走行位置」で決まる。
 * 走行して時間を進めると eta は減り、到着絶対時刻（現在時刻 + eta）は不変。
 * eta が0以下になった候補は「通過済み」として候補外になる。
 *
 * 渋滞遅延 delayMin が有効な間は、通過済みでない候補の到着予測だけが
 * delayMin 分後ろ倒しになる（絶対到着時刻もその分ずれる）。
 * 通過済みの判定は遅延なしの物理的な位置関係で行う。
 *
 * おすすめ判定: 期限内に到着でき、満車でなく、通過してもいない候補の中から
 * 「空き予測の良さ × 10 + 休憩の質タグ数」で最も高いものを選ぶ。
 */
export function evaluateSpots(
  spots: Spot[],
  driveProgress: number,
  fullIds: ReadonlySet<string>,
  addedPosById: ReadonlyMap<string, number>,
  remaining: number,
  delayMin: number = 0,
): EvaluatedSpot[] {
  return spots
    .map((spot) => {
      const pos = spotPosition(spot, addedPosById);
      const rawEta = pos - driveProgress;
      const passed = rawEta <= 0;
      const eta = passed ? rawEta : rawEta + delayMin;
      const availability: Availability = fullIds.has(spot.id)
        ? 'full'
        : spot.availability;
      const reachable = !passed && eta <= remaining;
      const score =
        AVAILABILITY_META[availability].score * 10 + spot.qualities.length;
      return { spot, pos, eta, passed, availability, reachable, score };
    })
    .sort((a, b) => a.pos - b.pos);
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
    q.length > 0
      ? `${q.map((x) => x.label).join('・')}が利用できます`
      : '休憩設備があります';
  return `空き予測${avail.symbol}（${avail.label}）。${qualityText}`;
}

/** 振替メッセージ用の短い理由 */
export function shortReason(e: EvaluatedSpot): string {
  if (e.spot.type === 'sg') return '自社拠点なので確実に停められます';
  if (e.spot.type === 'report')
    return 'ドライバーの報告で空き予測◎が届いています';
  const avail = AVAILABILITY_META[e.availability];
  return `空き予測${avail.symbol}で、${e.spot.qualities.map((x) => x.label).join('・')}が利用できます`;
}
