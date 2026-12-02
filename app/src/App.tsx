import { useMemo, useState } from 'react';
import {
  AVAILABILITY_META,
  CATEGORY_LABEL,
  CONGESTION_DELAY_MIN,
  INITIAL_CLOCK_ABS,
  INITIAL_ELAPSED_MIN,
  INITIAL_SPOTS,
  LIMIT_MIN,
  REPORT_SPOT,
  REST_MIN,
  evaluateSpots,
  formatClock,
  formatDuration,
  pickBackup,
  pickRecommendation,
  recommendationReason,
  shortReason,
  type EvaluatedSpot,
  type Spot,
  type SpotCategory,
} from './data';

interface SimMessage {
  kind: 'info' | 'warn' | 'success';
  text: string;
  /** プラン変更時にあわせて表示する音声案内のモック文 */
  voice?: string;
}

interface RestState {
  spotId: string;
  spotName: string;
  /** 休憩の残り時間（分） */
  remainingMin: number;
}

interface SimState {
  /** 現在時刻（絶対分） */
  clockAbs: number;
  /** 現在位置（出発からの走行累計分） */
  driveProgress: number;
  /** 前回の休憩からの連続運転経過（分） */
  elapsed430: number;
  fullIds: ReadonlySet<string>;
  reportAdded: boolean;
  /** 途中追加されたスポットのルート上の位置 */
  addedPosById: ReadonlyMap<string, number>;
  message: SimMessage | null;
  rest: RestState | null;
  /** 事故渋滞による到着予測の遅れ（分）。0 = 渋滞なし */
  congestionDelay: number;
  /** 自分がドライバー報告をしたスポットのID */
  userReports: ReadonlySet<string>;
  /** 現在の休憩で報告済みか（1回の休憩につき1回まで） */
  restReportDone: boolean;
}

const INITIAL_STATE: SimState = {
  clockAbs: INITIAL_CLOCK_ABS,
  driveProgress: INITIAL_ELAPSED_MIN,
  elapsed430: INITIAL_ELAPSED_MIN,
  fullIds: new Set(),
  reportAdded: false,
  addedPosById: new Map(),
  message: null,
  rest: null,
  congestionDelay: 0,
  userReports: new Set(),
  restReportDone: false,
};

/** 中継輸送の交替拠点コンセプトの一文（SG拠点に表示） */
const RELAY_NOTE = '中継輸送の交替拠点としても使える想定';

/** 課題の背景（430タイマーカードに表示） */
const BACKGROUND_NOTE =
  '背景：全国のSA・PAの約6割で大型車の駐車マスが飽和状態 — 休憩したくても停められないのが現場の課題です';

/* ---------- Icons (inline SVG, 装飾用) ---------- */

function CategoryIcon({ category }: { category: SpotCategory }) {
  const common = {
    width: 14,
    height: 14,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  };
  switch (category) {
    case 'sapa':
      // パーキングの「P」
      return (
        <svg {...common}>
          <path d="M9 20V5h5.2a4 4 0 0 1 0 8H9" />
        </svg>
      );
    case 'sg':
      // 営業所ビル
      return (
        <svg {...common}>
          <path d="M5 21V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v17" />
          <path d="M15 9h3a1 1 0 0 1 1 1v11" />
          <path d="M3 21h18" />
          <path d="M8.5 7h3M8.5 11h3M8.5 15h3" />
        </svg>
      );
    case 'store':
      // 店舗（屋根＋箱）
      return (
        <svg {...common}>
          <path d="M4 9l1.2-4h13.6L20 9" />
          <path d="M4 9a2.6 2.6 0 0 0 5.2 0A2.6 2.6 0 0 0 14.8 9 2.6 2.6 0 0 0 20 9" />
          <path d="M5.5 12v9h13v-9" />
          <path d="M9.5 21v-5h5v5" />
        </svg>
      );
    case 'report':
      // ドライバーからの報告（吹き出し）
      return (
        <svg {...common}>
          <path d="M20 12a8 8 0 1 0-3.5 6.6L20 20l-.7-3.2c.5-1.4.7-3 .7-4.8z" />
          <path d="M8.5 11h.01M12 11h.01M15.5 11h.01" strokeWidth={2.6} />
        </svg>
      );
  }
}

function TruckIcon() {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable={false}
      className="timeline-truck"
    >
      <path d="M2 6h12v10H2z" />
      <path d="M14 10h4l3 3v3h-7" />
      <circle cx={6.5} cy={18} r={1.8} />
      <circle cx={17} cy={18} r={1.8} />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable={false}
    >
      <path d="M11 5L6 9H3v6h3l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.4 5.6a9 9 0 0 1 0 12.8" />
    </svg>
  );
}

function SwapIcon() {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable={false}
      className="relay-icon"
    >
      <path d="M4 7h13l-3-3" />
      <path d="M20 17H7l3 3" />
    </svg>
  );
}

/* ---------- Header ---------- */

function Header() {
  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            休
          </span>
          <div>
            <h1 className="brand-name">休憩まるっと</h1>
            <p className="brand-sub">
              長距離・路線便ドライバーの休憩候補ナビ
            </p>
          </div>
        </div>
        <p className="demo-badge">
          面接用コンセプトデモ
          <span className="demo-badge-detail">
            空き状況・到着予測・ドライバー報告はすべてダミーデータです
          </span>
        </p>
      </div>
    </header>
  );
}

/* ---------- Plan card ---------- */

function PlanEntry({
  label,
  e,
  clockAbs,
  remaining,
  reason,
  onStartRest,
  restDisabled,
}: {
  label: string;
  e: EvaluatedSpot;
  clockAbs: number;
  remaining: number;
  /** 第1候補のみ: おすすめ理由 */
  reason?: string;
  /** 第1候補のみ: 「ここで休憩する」 */
  onStartRest?: () => void;
  restDisabled?: boolean;
}) {
  const margin = remaining - e.eta;
  return (
    <div className="plan-entry">
      <span className="plan-entry-label">{label}</span>
      <div className="plan-entry-body">
        <p className="plan-entry-name">
          {e.spot.name}
          <span className={`badge badge-cat badge-cat-${e.spot.category}`}>
            <CategoryIcon category={e.spot.category} />
            {CATEGORY_LABEL[e.spot.category]}
          </span>
        </p>
        <p className="plan-entry-meta">
          到着 {formatClock(clockAbs + e.eta)}（あと{e.eta}分）
          {label === '第1候補' &&
            ` ・ 到着後も430期限まで${formatDuration(margin)}の余裕`}
        </p>
        {reason && <p className="plan-entry-reason">{reason}</p>}
        {onStartRest && (
          <button
            type="button"
            className="btn btn-rest"
            onClick={onStartRest}
            disabled={restDisabled}
          >
            ここで休憩する
          </button>
        )}
      </div>
      {e.spot.category === 'sg' && (
        <p className="plan-relay">
          <SwapIcon />
          <span className="plan-relay-text">{RELAY_NOTE}</span>
        </p>
      )}
    </div>
  );
}

function PlanCard({
  planSpot,
  primary,
  backup,
  changed,
  clockAbs,
  remaining,
  onStartRest,
  resting,
}: {
  planSpot: EvaluatedSpot | undefined;
  primary: EvaluatedSpot | null;
  backup: EvaluatedSpot | null;
  changed: boolean;
  clockAbs: number;
  remaining: number;
  onStartRest: (e: EvaluatedSpot) => void;
  resting: boolean;
}) {
  const notifyNote = '（変更は運行管理者にも通知されます）';
  const changeReason = !planSpot
    ? null
    : planSpot.availability === 'full'
      ? `${planSpot.spot.name}が満車予測になったため、プランを変更しました${notifyNote}`
      : planSpot.passed
        ? `${planSpot.spot.name}を通過したため、プランを変更しました${notifyNote}`
        : !planSpot.reachable
          ? `${planSpot.spot.name}が430期限に間に合わなくなったため、プランを変更しました${notifyNote}`
          : null;
  return (
    <section
      className={`card plan-card${changed ? ' plan-card-changed' : ''}`}
      aria-label="今日の休憩プラン"
    >
      <div className="plan-head">
        <h2 className="card-title plan-title">今日の休憩プラン</h2>
        {changed ? (
          <span className="badge badge-plan-changed">プラン変更</span>
        ) : (
          <span className="badge badge-plan-ok">出発前プラン</span>
        )}
      </div>
      <p className="plan-shared">
        <span className="plan-shared-dot" aria-hidden="true" />
        運行管理者と共有中
      </p>
      {changed && changeReason && (
        <p className="plan-change-reason">{changeReason}</p>
      )}
      {primary ? (
        <div className="plan-entries">
          <PlanEntry
            label="第1候補"
            e={primary}
            clockAbs={clockAbs}
            remaining={remaining}
            reason={recommendationReason(primary)}
            onStartRest={() => onStartRest(primary)}
            restDisabled={resting}
          />
          {backup && (
            <PlanEntry
              label="振替"
              e={backup}
              clockAbs={clockAbs}
              remaining={remaining}
            />
          )}
        </div>
      ) : (
        <p className="plan-empty">
          430期限内に到着できる候補がありません。安全な場所で早めに休憩してください。
        </p>
      )}
      <p className="plan-note">
        出発前に休憩場所を運行計画へ組み込む想定です。状況が変われば自動で組み替えます。
      </p>
    </section>
  );
}

/* ---------- Rest card ---------- */

function RestCard({
  rest,
  reported,
  onReport,
}: {
  rest: RestState;
  /** この休憩で報告済みか */
  reported: boolean;
  onReport: () => void;
}) {
  const doneMin = REST_MIN - rest.remainingMin;
  const pct = Math.round((doneMin / REST_MIN) * 100);
  return (
    <section className="card rest-card" aria-label="休憩中">
      <div className="rest-head">
        <h2 className="card-title rest-title">休憩中：{rest.spotName}</h2>
        <span className="badge badge-rest">休憩中</span>
      </div>
      <p className="rest-count">
        休憩の残り時間 <strong>{rest.remainingMin}分</strong>／{REST_MIN}分
      </p>
      <div
        className="rest-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={REST_MIN}
        aria-valuenow={doneMin}
        aria-label={`休憩 ${doneMin}分 経過、残り ${rest.remainingMin}分`}
      >
        <div className="rest-progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="rest-hint">
        {rest.remainingMin > 5
          ? '残り5分になったら、出発準備を始めるのが目安です。'
          : 'まもなく出発の目安です。忘れ物がないか確認しましょう。'}
      </p>
      <p className="rest-note">
        「時間を進める（+30分）」で休憩が進みます。休憩が終わると430タイマーがリセットされます。
      </p>
      <div className="rest-report">
        <button
          type="button"
          className="btn btn-report"
          onClick={onReport}
          disabled={reported}
        >
          {reported ? '報告済みです' : 'この場所を報告する'}
        </button>
        <p className="rest-report-note">
          {reported
            ? '報告ありがとうございます。あなたの報告が候補カードに反映されました。'
            : '停まってみた様子を後続のドライバーへ共有できます（1回の休憩につき1回まで）。'}
        </p>
      </div>
    </section>
  );
}

/* ---------- Operation / timer ring ---------- */

function TimerRing({
  elapsed,
  remaining,
}: {
  elapsed: number;
  remaining: number;
}) {
  const level = remaining > 60 ? 'ok' : remaining > 30 ? 'warn' : 'danger';
  const levelLabel =
    level === 'ok' ? '余裕あり' : level === 'warn' ? '注意' : '警告';
  const size = 176;
  const stroke = 13;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const frac = Math.min(1, elapsed / LIMIT_MIN);
  return (
    <div className="timer">
      <div className="timer-head">
        <p className="timer-label">430休憩まで（連続運転の上限）</p>
        <p className={`timer-level timer-level-${level}`}>{levelLabel}</p>
      </div>
      <p className="timer-note">
        430休憩＝4時間運転ごとに30分の休憩が必要なルール（改善基準告示）
      </p>
      <div
        className="timer-ring-wrap"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={LIMIT_MIN}
        aria-valuenow={elapsed}
        aria-label={`連続運転 ${formatDuration(elapsed)} 経過、残り ${formatDuration(remaining)}`}
      >
        <svg
          className="timer-ring"
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          aria-hidden="true"
        >
          <circle
            className="timer-ring-track"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
          />
          <circle
            className={`timer-ring-fill timer-ring-fill-${level}`}
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - frac)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </svg>
        <div className="timer-ring-center" aria-hidden="true">
          <span className="timer-ring-caption">あと</span>
          <strong className="timer-ring-value">
            {formatDuration(remaining)}
          </strong>
          <span className="timer-ring-sub">で休憩が必要</span>
        </div>
      </div>
      <p className="timer-detail">
        連続運転 {formatDuration(elapsed)} 経過 ／ 上限{' '}
        {formatDuration(LIMIT_MIN)}
      </p>
    </div>
  );
}

function OperationCard({
  elapsed,
  remaining,
  currentClock,
  congestionDelay,
}: {
  elapsed: number;
  remaining: number;
  currentClock: string;
  /** 事故渋滞による到着予測の遅れ（分）。0 = 渋滞なし */
  congestionDelay: number;
}) {
  return (
    <section className="card operation-card" aria-label="運行状況と430タイマー">
      <div className="operation-route">
        <p className="operation-route-main">
          東京IC <span className="route-time">21:00 出発</span>
          <span className="route-arrow" aria-hidden="true">
            →
          </span>
          名古屋方面
          <span className="route-road">（東名高速・下り）</span>
        </p>
        <p className="operation-now">現在 {currentClock}</p>
      </div>
      {congestionDelay > 0 && (
        <p className="operation-congestion" role="status">
          渋滞発生中：到着予測 +{congestionDelay}分
          <span className="operation-congestion-detail">
            事故渋滞のため、この先の候補すべての到着が遅れています
          </span>
        </p>
      )}
      <TimerRing elapsed={elapsed} remaining={remaining} />
      <p className="operation-background">{BACKGROUND_NOTE}</p>
    </section>
  );
}

/* ---------- Route timeline ---------- */

function RouteTimeline({
  evaluated,
  recommendedId,
  currentClock,
}: {
  evaluated: EvaluatedSpot[];
  recommendedId: string | null;
  currentClock: string;
}) {
  const passedItems = evaluated.filter((e) => e.passed);
  const upcomingItems = evaluated.filter((e) => !e.passed);
  const renderSpot = (e: EvaluatedSpot) => {
    const state = e.passed
      ? 'passed'
      : !e.reachable
        ? 'out'
        : e.availability === 'full'
          ? 'full'
          : e.spot.id === recommendedId
            ? 'recommended'
            : 'normal';
    return (
      <li key={e.spot.id} className={`timeline-item timeline-item-${state}`}>
        <span
          className={`timeline-dot timeline-dot-${state} timeline-dot-cat-${e.spot.category}`}
          aria-hidden="true"
        />
        <div className="timeline-body">
          <p className="timeline-name">
            {e.spot.name}
            {e.spot.id === recommendedId && (
              <span className="timeline-rec">おすすめ</span>
            )}
            {e.spot.id === REPORT_SPOT.id && (
              <span className="timeline-new">新着</span>
            )}
          </p>
          <p className="timeline-meta">
            {e.passed ? (
              '通過済み'
            ) : (
              <>
                あと{e.eta}分 ・{' '}
                {!e.reachable
                  ? '期限に間に合わない'
                  : e.availability === 'full'
                    ? '満車予測'
                    : `空き予測 ${AVAILABILITY_META[e.availability].symbol}`}
              </>
            )}
          </p>
        </div>
      </li>
    );
  };
  return (
    <section className="card timeline-card" aria-label="ルート模式図">
      <h2 className="card-title">ルート模式図</h2>
      <ol className="timeline">
        {passedItems.map(renderSpot)}
        <li className="timeline-item timeline-item-now">
          <span className="timeline-dot timeline-dot-now" aria-hidden="true" />
          <div className="timeline-body">
            <p className="timeline-name">
              現在位置
              <TruckIcon />
            </p>
            <p className="timeline-meta">{currentClock} ・ 東名高速を走行中</p>
          </div>
        </li>
        {upcomingItems.map(renderSpot)}
        <li className="timeline-item timeline-item-goal">
          <span className="timeline-dot timeline-dot-goal" aria-hidden="true" />
          <div className="timeline-body">
            <p className="timeline-name">名古屋方面</p>
            <p className="timeline-meta">目的地方面</p>
          </div>
        </li>
      </ol>
    </section>
  );
}

/* ---------- Controls ---------- */

function Controls({
  onAdvance,
  onFull,
  onCongestion,
  onReport,
  onReset,
  canAdvance,
  canFull,
  congestionActive,
  reportDone,
  resting,
}: {
  onAdvance: () => void;
  onFull: () => void;
  onCongestion: () => void;
  onReport: () => void;
  onReset: () => void;
  canAdvance: boolean;
  canFull: boolean;
  congestionActive: boolean;
  reportDone: boolean;
  resting: boolean;
}) {
  return (
    <section className="card controls-card" aria-label="シミュレーション操作">
      <h2 className="card-title">シミュレーション操作</h2>
      <div className="controls">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onAdvance}
          disabled={!canAdvance}
        >
          時間を進める（+30分）
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onFull}
          disabled={!canFull || resting}
        >
          おすすめ候補が満車になった
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onCongestion}
          disabled={congestionActive || resting}
        >
          {congestionActive
            ? `渋滞発生中（到着+${CONGESTION_DELAY_MIN}分）`
            : `事故渋滞が発生（到着+${CONGESTION_DELAY_MIN}分）`}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onReport}
          disabled={reportDone || resting}
        >
          {reportDone ? 'ドライバー報告は到着済み' : 'ドライバー報告が届いた'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onReset}>
          最初に戻す
        </button>
      </div>
      <p className="controls-note">
        面接での説明用に、時間経過・満車・事故渋滞・新しい報告を再現するボタンです。
      </p>
    </section>
  );
}

/* ---------- Spot card ---------- */

function SpotCard({
  e,
  isRecommended,
  isPlanTarget,
  arrivalClock,
  remaining,
  userReported,
}: {
  e: EvaluatedSpot;
  isRecommended: boolean;
  isPlanTarget: boolean;
  arrivalClock: string;
  remaining: number;
  /** 自分がドライバー報告をしたスポットか */
  userReported: boolean;
}) {
  const spot = e.spot;
  const avail = AVAILABILITY_META[e.availability];
  const reportCount = (spot.reports?.count ?? 0) + (userReported ? 1 : 0);
  const className = [
    'spot-card',
    `spot-card-cat-${spot.category}`,
    e.passed ? 'spot-card-passed' : '',
    !e.passed && !e.reachable ? 'spot-card-out' : '',
    e.reachable && e.availability === 'full' ? 'spot-card-full' : '',
    isRecommended ? 'spot-card-recommended' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <article className={className}>
      <div className="spot-head">
        <h3 className="spot-name">{spot.name}</h3>
        <div className="spot-badges">
          {userReported && (
            <span className="badge badge-user-report">あなたの報告</span>
          )}
          {spot.id === REPORT_SPOT.id && (
            <span className="badge badge-new">新着</span>
          )}
          {isPlanTarget && <span className="badge badge-plan">本日のプラン</span>}
          {isRecommended && (
            <span className="badge badge-recommended">おすすめ</span>
          )}
          <span className={`badge badge-cat badge-cat-${spot.category}`}>
            <CategoryIcon category={spot.category} />
            {CATEGORY_LABEL[spot.category]}
          </span>
        </div>
      </div>

      <div className="spot-main">
        {e.passed ? (
          <p className="spot-eta">
            <strong className="spot-passed-label">通過済み</strong>
          </p>
        ) : (
          <p className="spot-eta">
            あと <strong>{e.eta}分</strong>
            <span className="spot-arrival">到着 {arrivalClock}</span>
          </p>
        )}
        <p
          className={`spot-availability spot-availability-${e.availability}`}
        >
          <span className="spot-availability-symbol" aria-hidden="true">
            {avail.symbol}
          </span>
          空き予測：{avail.label}
        </p>
      </div>

      {spot.basis && <p className="spot-basis">根拠：{spot.basis}</p>}
      {(spot.reports || userReported) && (
        <p className="spot-basis spot-basis-report">
          根拠：ドライバー報告 {reportCount}件 ・{' '}
          {userReported ? 'たった今（あなたの報告）' : spot.reports?.freshness}
        </p>
      )}

      <ul className="quality-tags" aria-label="休憩設備・特徴">
        {spot.qualities.map((q) => (
          <li key={q.label} className="quality-tag">
            {q.label}
            {q.hours && <span className="quality-hours">{q.hours}</span>}
          </li>
        ))}
      </ul>

      {spot.category === 'sg' && (
        <p className="spot-relay">
          <SwapIcon />
          {RELAY_NOTE}
        </p>
      )}

      {e.passed && (
        <p className="spot-reason spot-reason-out">通過済みのため候補外です</p>
      )}
      {!e.passed && !e.reachable && (
        <p className="spot-reason spot-reason-out">
          430期限（あと{formatDuration(remaining)}）に間に合わないため候補外
        </p>
      )}
      {e.reachable && e.availability === 'full' && (
        <p className="spot-reason spot-reason-full">
          満車予測のため候補外です
        </p>
      )}
    </article>
  );
}

/* ---------- App ---------- */

export default function App() {
  const [state, setState] = useState<SimState>(INITIAL_STATE);

  const elapsed = state.elapsed430;
  const remaining = LIMIT_MIN - elapsed;
  const currentClock = formatClock(state.clockAbs);

  const spots: Spot[] = useMemo(
    () => (state.reportAdded ? [...INITIAL_SPOTS, REPORT_SPOT] : INITIAL_SPOTS),
    [state.reportAdded],
  );

  const evaluated = useMemo(
    () =>
      evaluateSpots(
        spots,
        state.driveProgress,
        state.fullIds,
        state.addedPosById,
        remaining,
        state.congestionDelay,
      ),
    [
      spots,
      state.driveProgress,
      state.fullIds,
      state.addedPosById,
      remaining,
      state.congestionDelay,
    ],
  );

  const recommendation = useMemo(
    () => pickRecommendation(evaluated),
    [evaluated],
  );

  // 今日の休憩プラン: プラン先が有効な間はそれを第1候補とし、
  // 満車・到達不可・通過になったら現在のおすすめへ自動で組み替える。
  const planSpot = useMemo(
    () => evaluated.find((e) => e.spot.isPlan),
    [evaluated],
  );
  const planValid =
    planSpot !== undefined &&
    !planSpot.passed &&
    planSpot.reachable &&
    planSpot.availability !== 'full';
  const planPrimary = planValid ? planSpot : recommendation;
  const planChanged = !planValid;
  const planBackup = useMemo(
    () => pickBackup(evaluated, planPrimary?.spot.id ?? null),
    [evaluated, planPrimary],
  );

  const handleAdvance = () => {
    setState((s) => {
      // 休憩中: 時計だけが進み、休憩の残り時間が減る
      if (s.rest) {
        const restRemaining = s.rest.remainingMin - 30;
        if (restRemaining <= 0) {
          return {
            ...s,
            clockAbs: s.clockAbs + 30,
            rest: null,
            elapsed430: 0,
            message: {
              kind: 'success',
              text: '休憩が完了しました。430タイマーをリセットします。',
            },
          };
        }
        return {
          ...s,
          clockAbs: s.clockAbs + 30,
          rest: { ...s.rest, remainingMin: restRemaining },
          message: {
            kind: 'info',
            text: `休憩中です。休憩の残り時間はあと${restRemaining}分です。`,
          },
        };
      }
      // 走行中: 時計・現在位置・連続運転がそろって進む
      const nextElapsed = Math.min(LIMIT_MIN, s.elapsed430 + 30);
      const nextRemaining = LIMIT_MIN - nextElapsed;
      return {
        ...s,
        clockAbs: s.clockAbs + 30,
        driveProgress: s.driveProgress + 30,
        elapsed430: nextElapsed,
        message: {
          kind: 'info',
          text:
            nextRemaining <= 0
              ? '430期限に達しました。直ちに休憩が必要です。'
              : `30分進みました。430期限まであと${formatDuration(nextRemaining)}です。`,
        },
      };
    });
  };

  const handleFull = () => {
    if (!recommendation || state.rest) return;
    const oldName = recommendation.spot.name;
    const nextFull = new Set(state.fullIds);
    nextFull.add(recommendation.spot.id);
    const nextEvaluated = evaluateSpots(
      spots,
      state.driveProgress,
      nextFull,
      state.addedPosById,
      remaining,
      state.congestionDelay,
    );
    const nextRec = pickRecommendation(nextEvaluated);
    setState((s) => ({
      ...s,
      fullIds: nextFull,
      message: {
        kind: 'warn',
        text: nextRec
          ? `${oldName}が満車予測になりました。代わりに${nextRec.spot.name}をおすすめします — ${shortReason(nextRec)}`
          : `${oldName}が満車予測になりました。期限内に到着できる空き候補がありません。安全な場所で早めの休憩を検討してください。`,
        ...(nextRec
          ? {
              voice: `プランを変更しました。次の候補は${nextRec.spot.name}です`,
            }
          : {}),
      },
    }));
  };

  const handleCongestion = () => {
    if (state.rest || state.congestionDelay > 0) return;
    // 渋滞を入れた後のプランを先に計算し、組み替えの有無で文言を変える
    const nextEvaluated = evaluateSpots(
      spots,
      state.driveProgress,
      state.fullIds,
      state.addedPosById,
      remaining,
      CONGESTION_DELAY_MIN,
    );
    const nextPlanSpot = nextEvaluated.find((e) => e.spot.isPlan);
    const nextPlanValid =
      nextPlanSpot !== undefined &&
      !nextPlanSpot.passed &&
      nextPlanSpot.reachable &&
      nextPlanSpot.availability !== 'full';
    const nextPrimary = nextPlanValid
      ? nextPlanSpot
      : pickRecommendation(nextEvaluated);
    const oldPrimary = planPrimary;
    const planSwitched =
      (oldPrimary?.spot.id ?? null) !== (nextPrimary?.spot.id ?? null);
    const base = `事故渋滞のため、到着予測が+${CONGESTION_DELAY_MIN}分遅れました。`;
    const text = planSwitched && oldPrimary && nextPrimary
      ? `${base}${oldPrimary.spot.name}は430期限に間に合わなくなったため、プランを${nextPrimary.spot.name}に変更しました（変更は運行管理者にも通知されます）`
      : nextPrimary
        ? `${base}プラン（${nextPrimary.spot.name}）は変更なく、期限内に到着できます`
        : `${base}期限内に到着できる候補がなくなりました。安全な場所で早めの休憩を検討してください。`;
    setState((s) => ({
      ...s,
      congestionDelay: CONGESTION_DELAY_MIN,
      message: {
        kind: 'warn',
        text,
        ...(planSwitched && nextPrimary
          ? {
              voice: `プランを変更しました。次の候補は${nextPrimary.spot.name}です`,
            }
          : {}),
      },
    }));
  };

  const handleUserReport = () => {
    setState((s) => {
      if (!s.rest || s.restReportDone) return s;
      const nextReports = new Set(s.userReports);
      nextReports.add(s.rest.spotId);
      return {
        ...s,
        userReports: nextReports,
        restReportDone: true,
        message: {
          kind: 'success',
          text: '報告ありがとうございます。この場所は、近くを通る「休憩が近い」ドライバーにだけ表示されます',
        },
      };
    });
  };

  const handleReport = () => {
    setState((s) => {
      if (s.reportAdded || s.rest) return s;
      const added = new Map(s.addedPosById);
      // 追加時点の現在位置から etaBase 分先にスポットを置く
      added.set(REPORT_SPOT.id, s.driveProgress + REPORT_SPOT.etaBase);
      return {
        ...s,
        reportAdded: true,
        addedPosById: added,
        message: {
          kind: 'success',
          text: `新しいドライバー報告が届きました：「${REPORT_SPOT.name}」（報告${REPORT_SPOT.reports?.count}件・たった今）。候補に組み込みました。`,
        },
      };
    });
  };

  const handleStartRest = (target: EvaluatedSpot) => {
    setState((s) => {
      if (s.rest) return s;
      // 第1候補まで走行して到着した扱いで休憩に入る
      return {
        ...s,
        clockAbs: s.clockAbs + target.eta,
        driveProgress: target.pos,
        restReportDone: false,
        rest: {
          spotId: target.spot.id,
          spotName: target.spot.name,
          remainingMin: REST_MIN,
        },
        message: {
          kind: 'info',
          text: `「${target.spot.name}」に到着しました。休憩を開始します。`,
        },
      };
    });
  };

  const handleReset = () => setState(INITIAL_STATE);

  return (
    <div className="app">
      <Header />
      <main className="layout">
        {state.rest && (
          <RestCard
            rest={state.rest}
            reported={state.restReportDone}
            onReport={handleUserReport}
          />
        )}
        <div className="layout-left">
          <PlanCard
            planSpot={planSpot}
            primary={planPrimary ?? null}
            backup={planBackup}
            changed={planChanged}
            clockAbs={state.clockAbs}
            remaining={remaining}
            onStartRest={handleStartRest}
            resting={state.rest !== null}
          />
          <OperationCard
            elapsed={elapsed}
            remaining={remaining}
            currentClock={currentClock}
            congestionDelay={state.congestionDelay}
          />
          <Controls
            onAdvance={handleAdvance}
            onFull={handleFull}
            onCongestion={handleCongestion}
            onReport={handleReport}
            onReset={handleReset}
            canAdvance={state.rest !== null || remaining > 0}
            canFull={recommendation !== null}
            congestionActive={state.congestionDelay > 0}
            reportDone={state.reportAdded}
            resting={state.rest !== null}
          />
          <RouteTimeline
            evaluated={evaluated}
            recommendedId={recommendation?.spot.id ?? null}
            currentClock={currentClock}
          />
        </div>

        <div className="layout-right">
          {state.message && (
            <>
              <p
                className={`message message-${state.message.kind}`}
                role="status"
              >
                {state.message.text}
              </p>
              {state.message.voice && (
                <p className="message-voice">
                  <span className="message-voice-label">
                    <SpeakerIcon />
                    音声案内
                  </span>
                  『{state.message.voice}』
                </p>
              )}
            </>
          )}

          <section aria-label="休憩候補の一覧">
            <h2 className="list-title">
              この先の休憩候補
              <span className="list-title-note">
                到着が近い順 ・ 候補は合法的に停められる場所のみ
              </span>
            </h2>
            <p className="list-legend">
              空き予測の凡例：
              <span className="legend-item">◎ 空きに余裕</span>
              <span className="legend-sep" aria-hidden="true">
                ／
              </span>
              <span className="legend-item">○ 空きあり</span>
              <span className="legend-sep" aria-hidden="true">
                ／
              </span>
              <span className="legend-item">△ 混雑</span>
              <span className="legend-sep" aria-hidden="true">
                ／
              </span>
              <span className="legend-item">× 満車予測</span>
            </p>
            <div className="spot-list">
              {evaluated.map((e) => (
                <SpotCard
                  key={e.spot.id}
                  e={e}
                  isRecommended={e.spot.id === recommendation?.spot.id}
                  isPlanTarget={e.spot.id === planPrimary?.spot.id}
                  arrivalClock={formatClock(state.clockAbs + e.eta)}
                  remaining={remaining}
                  userReported={state.userReports.has(e.spot.id)}
                />
              ))}
            </div>
          </section>
        </div>
      </main>

      <footer className="app-footer">
        <p>
          面接用コンセプトデモです。空き状況・到着予測・ドライバー報告はすべてダミーデータであり、実在の施設の状況を示すものではありません。
        </p>
        <p>
          違法駐車エリアは候補に含めない設計です。合法的に停められる選択肢を広げることで、休憩したくても停められない状況を減らすことを目指しています。
        </p>
        <p>
          運転中は画面操作をせず、プラン変更などを音声でお知らせする想定です。
        </p>
        <p>
          制作：React +
          TypeScript（状態遷移でプランを自動再計算するコンセプト実装です）
        </p>
      </footer>
    </div>
  );
}
