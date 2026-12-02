import { useMemo, useState } from 'react';
import {
  AVAILABILITY_META,
  CATEGORY_LABEL,
  DEPARTURE_MIN,
  INITIAL_ELAPSED_MIN,
  INITIAL_SPOTS,
  LIMIT_MIN,
  REPORT_SPOT,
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
}

interface SimState {
  advances: number;
  fullIds: ReadonlySet<string>;
  reportAdded: boolean;
  addedAdvanceById: ReadonlyMap<string, number>;
  message: SimMessage | null;
}

const INITIAL_STATE: SimState = {
  advances: 0,
  fullIds: new Set(),
  reportAdded: false,
  addedAdvanceById: new Map(),
  message: null,
};

/** 中継輸送の交替拠点コンセプトの一文（SG拠点に表示） */
const RELAY_NOTE = '中継輸送の交替拠点としても使える想定';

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
              トラックドライバーの休憩候補ナビ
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

/* ---------- Plan card (Feature A) ---------- */

function PlanEntry({
  label,
  e,
  currentAbsMin,
  remaining,
}: {
  label: string;
  e: EvaluatedSpot;
  currentAbsMin: number;
  remaining: number;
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
          到着 {formatClock(currentAbsMin + e.eta)}（あと{e.eta}分）
          {label === '第1候補' &&
            ` ・ 到着後も430期限まで${formatDuration(margin)}の余裕`}
        </p>
        {e.spot.category === 'sg' && (
          <p className="plan-relay">
            <SwapIcon />
            {RELAY_NOTE}
          </p>
        )}
      </div>
    </div>
  );
}

function PlanCard({
  planSpot,
  primary,
  backup,
  changed,
  currentAbsMin,
  remaining,
}: {
  planSpot: EvaluatedSpot | undefined;
  primary: EvaluatedSpot | null;
  backup: EvaluatedSpot | null;
  changed: boolean;
  currentAbsMin: number;
  remaining: number;
}) {
  const changeReason =
    planSpot && planSpot.availability === 'full'
      ? `${planSpot.spot.name}が満車予測になったため、プランを変更しました`
      : planSpot
        ? `${planSpot.spot.name}が430期限に間に合わなくなったため、プランを変更しました`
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
      {changed && changeReason && (
        <p className="plan-change-reason">{changeReason}</p>
      )}
      {primary ? (
        <div className="plan-entries">
          <PlanEntry
            label="第1候補"
            e={primary}
            currentAbsMin={currentAbsMin}
            remaining={remaining}
          />
          {backup && (
            <PlanEntry
              label="振替"
              e={backup}
              currentAbsMin={currentAbsMin}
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
}: {
  elapsed: number;
  remaining: number;
  currentClock: string;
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
      <TimerRing elapsed={elapsed} remaining={remaining} />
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
  return (
    <section className="card timeline-card" aria-label="ルート模式図">
      <h2 className="card-title">ルート模式図</h2>
      <ol className="timeline">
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
        {evaluated.map((e) => {
          const state = !e.reachable
            ? 'out'
            : e.availability === 'full'
              ? 'full'
              : e.spot.id === recommendedId
                ? 'recommended'
                : 'normal';
          return (
            <li
              key={e.spot.id}
              className={`timeline-item timeline-item-${state}`}
            >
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
                  あと{e.eta}分 ・{' '}
                  {!e.reachable
                    ? '期限に間に合わない'
                    : e.availability === 'full'
                      ? '満車予測'
                      : `空き予測 ${AVAILABILITY_META[e.availability].symbol}`}
                </p>
              </div>
            </li>
          );
        })}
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
  onReport,
  onReset,
  canAdvance,
  canFull,
  reportDone,
}: {
  onAdvance: () => void;
  onFull: () => void;
  onReport: () => void;
  onReset: () => void;
  canAdvance: boolean;
  canFull: boolean;
  reportDone: boolean;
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
          disabled={!canFull}
        >
          おすすめ候補が満車になった
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onReport}
          disabled={reportDone}
        >
          {reportDone ? 'ドライバー報告は到着済み' : 'ドライバー報告が届いた'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onReset}>
          最初に戻す
        </button>
      </div>
      <p className="controls-note">
        面接での説明用に、時間経過・満車・新しい報告を再現するボタンです。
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
}: {
  e: EvaluatedSpot;
  isRecommended: boolean;
  isPlanTarget: boolean;
  arrivalClock: string;
  remaining: number;
}) {
  const spot = e.spot;
  const avail = AVAILABILITY_META[e.availability];
  const className = [
    'spot-card',
    `spot-card-cat-${spot.category}`,
    !e.reachable ? 'spot-card-out' : '',
    e.reachable && e.availability === 'full' ? 'spot-card-full' : '',
    isRecommended ? 'spot-card-recommended' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <article className={className}>
      <div className="spot-head">
        <h3 className="spot-name">
          {spot.name}
          {spot.nameNote && (
            <span className="spot-name-note">{spot.nameNote}</span>
          )}
        </h3>
        <div className="spot-badges">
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
        <p className="spot-eta">
          あと <strong>{e.eta}分</strong>
          <span className="spot-arrival">到着 {arrivalClock}</span>
        </p>
        <p
          className={`spot-availability spot-availability-${e.availability}`}
        >
          <span className="spot-availability-symbol" aria-hidden="true">
            {avail.symbol}
          </span>
          空き予測：{avail.label}
        </p>
      </div>

      <ul className="quality-tags" aria-label="休憩設備・特徴">
        {spot.qualities.map((q) => (
          <li key={q} className="quality-tag">
            {q}
          </li>
        ))}
      </ul>

      {spot.reports && (
        <p className="spot-reports">
          ドライバー報告 {spot.reports.count}件 ・ {spot.reports.freshness}
        </p>
      )}

      {spot.category === 'sg' && (
        <p className="spot-relay">
          <SwapIcon />
          {RELAY_NOTE}
        </p>
      )}

      {!e.reachable && (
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

  const elapsed = Math.min(
    LIMIT_MIN,
    INITIAL_ELAPSED_MIN + 30 * state.advances,
  );
  const remaining = LIMIT_MIN - elapsed;
  const currentAbsMin = DEPARTURE_MIN + elapsed;
  const currentClock = formatClock(currentAbsMin);

  const spots: Spot[] = useMemo(
    () => (state.reportAdded ? [...INITIAL_SPOTS, REPORT_SPOT] : INITIAL_SPOTS),
    [state.reportAdded],
  );

  const evaluated = useMemo(
    () =>
      evaluateSpots(
        spots,
        state.advances,
        state.fullIds,
        state.addedAdvanceById,
        remaining,
      ),
    [spots, state.advances, state.fullIds, state.addedAdvanceById, remaining],
  );

  const recommendation = useMemo(
    () => pickRecommendation(evaluated),
    [evaluated],
  );

  // 今日の休憩プラン: プラン先が有効な間はそれを第1候補とし、
  // 満車・到達不可になったら現在のおすすめへ自動で組み替える。
  const planSpot = useMemo(
    () => evaluated.find((e) => e.spot.isPlan),
    [evaluated],
  );
  const planValid =
    planSpot !== undefined &&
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
      const nextElapsed = Math.min(
        LIMIT_MIN,
        INITIAL_ELAPSED_MIN + 30 * (s.advances + 1),
      );
      const nextRemaining = LIMIT_MIN - nextElapsed;
      return {
        ...s,
        advances: s.advances + 1,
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
    if (!recommendation) return;
    const oldName = recommendation.spot.name;
    const nextFull = new Set(state.fullIds);
    nextFull.add(recommendation.spot.id);
    const nextEvaluated = evaluateSpots(
      spots,
      state.advances,
      nextFull,
      state.addedAdvanceById,
      remaining,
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
      },
    }));
  };

  const handleReport = () => {
    setState((s) => {
      if (s.reportAdded) return s;
      const added = new Map(s.addedAdvanceById);
      added.set(REPORT_SPOT.id, s.advances);
      return {
        ...s,
        reportAdded: true,
        addedAdvanceById: added,
        message: {
          kind: 'success',
          text: `新しいドライバー報告が届きました：「${REPORT_SPOT.name}」（報告${REPORT_SPOT.reports?.count}件・たった今）。候補に組み込みました。`,
        },
      };
    });
  };

  const handleReset = () => setState(INITIAL_STATE);

  return (
    <div className="app">
      <Header />
      <main className="layout">
        <div className="layout-left">
          <PlanCard
            planSpot={planSpot}
            primary={planPrimary ?? null}
            backup={planBackup}
            changed={planChanged}
            currentAbsMin={currentAbsMin}
            remaining={remaining}
          />
          <OperationCard
            elapsed={elapsed}
            remaining={remaining}
            currentClock={currentClock}
          />
          <RouteTimeline
            evaluated={evaluated}
            recommendedId={recommendation?.spot.id ?? null}
            currentClock={currentClock}
          />
          <Controls
            onAdvance={handleAdvance}
            onFull={handleFull}
            onReport={handleReport}
            onReset={handleReset}
            canAdvance={remaining > 0}
            canFull={recommendation !== null}
            reportDone={state.reportAdded}
          />
        </div>

        <div className="layout-right">
          {state.message && (
            <p
              className={`message message-${state.message.kind}`}
              role="status"
            >
              {state.message.text}
            </p>
          )}

          <section
            className="recommendation"
            aria-label="現在のおすすめ休憩候補"
          >
            <h2 className="recommendation-title">現在のおすすめ</h2>
            {recommendation ? (
              <>
                <p className="recommendation-name">
                  {recommendation.spot.name}
                  <span className="recommendation-type">
                    {CATEGORY_LABEL[recommendation.spot.category]}
                  </span>
                </p>
                <p className="recommendation-meta">
                  あと{recommendation.eta}分 ・ 到着{' '}
                  {formatClock(currentAbsMin + recommendation.eta)} ・ 空き予測{' '}
                  {AVAILABILITY_META[recommendation.availability].symbol}（
                  {AVAILABILITY_META[recommendation.availability].label}）
                </p>
                <p className="recommendation-reason">
                  {recommendationReason(recommendation)}
                </p>
                {recommendation.spot.category === 'sg' && (
                  <p className="recommendation-relay">
                    <SwapIcon />
                    {RELAY_NOTE}
                  </p>
                )}
              </>
            ) : (
              <p className="recommendation-empty">
                430期限内に到着できる空き候補がありません。安全な場所で早めに休憩してください。
              </p>
            )}
          </section>

          <section aria-label="休憩候補の一覧">
            <h2 className="list-title">
              この先の休憩候補
              <span className="list-title-note">
                到着が近い順 ・ 候補は合法的に停められる場所のみ
              </span>
            </h2>
            <div className="spot-list">
              {evaluated.map((e) => (
                <SpotCard
                  key={e.spot.id}
                  e={e}
                  isRecommended={e.spot.id === recommendation?.spot.id}
                  isPlanTarget={e.spot.id === planPrimary?.spot.id}
                  arrivalClock={formatClock(currentAbsMin + e.eta)}
                  remaining={remaining}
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
      </footer>
    </div>
  );
}
