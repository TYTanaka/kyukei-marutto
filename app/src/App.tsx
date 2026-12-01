import { useMemo, useState } from 'react';
import {
  AVAILABILITY_META,
  DEPARTURE_MIN,
  INITIAL_ELAPSED_MIN,
  INITIAL_SPOTS,
  LIMIT_MIN,
  REPORT_SPOT,
  TYPE_LABEL,
  evaluateSpots,
  formatClock,
  formatDuration,
  pickRecommendation,
  recommendationReason,
  shortReason,
  type EvaluatedSpot,
  type Spot,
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

function OperationCard({
  elapsed,
  remaining,
  currentClock,
}: {
  elapsed: number;
  remaining: number;
  currentClock: string;
}) {
  const level = remaining > 60 ? 'ok' : remaining > 30 ? 'warn' : 'danger';
  const levelLabel =
    level === 'ok' ? '余裕あり' : level === 'warn' ? '注意' : '警告';
  const pct = Math.min(100, (elapsed / LIMIT_MIN) * 100);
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
      <p className="operation-plan">
        本日の休憩プラン：<strong>足柄SAで30分休憩（予定）</strong>
      </p>

      <div className="timer">
        <div className="timer-head">
          <p className="timer-label">430休憩まで（連続運転の上限）</p>
          <p className={`timer-level timer-level-${level}`}>{levelLabel}</p>
        </div>
        <p className="timer-remaining">
          あと <strong>{formatDuration(remaining)}</strong>
        </p>
        <div
          className="timer-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={LIMIT_MIN}
          aria-valuenow={elapsed}
          aria-label={`連続運転 ${formatDuration(elapsed)} 経過、残り ${formatDuration(remaining)}`}
        >
          <div
            className={`timer-bar-fill timer-bar-fill-${level}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="timer-detail">
          連続運転 {formatDuration(elapsed)} 経過 ／ 上限{' '}
          {formatDuration(LIMIT_MIN)}
        </p>
      </div>
    </section>
  );
}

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
            <p className="timeline-name">現在位置</p>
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
                className={`timeline-dot timeline-dot-${state}`}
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

function SpotCard({
  e,
  isRecommended,
  arrivalClock,
  remaining,
}: {
  e: EvaluatedSpot;
  isRecommended: boolean;
  arrivalClock: string;
  remaining: number;
}) {
  const spot = e.spot;
  const avail = AVAILABILITY_META[e.availability];
  const className = [
    'spot-card',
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
          {spot.isPlan && <span className="badge badge-plan">本日のプラン</span>}
          {isRecommended && (
            <span className="badge badge-recommended">おすすめ</span>
          )}
          <span className={`badge badge-type badge-type-${spot.type}`}>
            {TYPE_LABEL[spot.type]}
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
                    {TYPE_LABEL[recommendation.spot.type]}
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
