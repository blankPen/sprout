import type { VoicePhase } from '../hooks/useVoiceDictation';
import type { MicProblemKind } from '../lib/micError';

interface Props {
  phase: VoicePhase;
  transcript: string;
  matched: boolean;
  error: string | null;
  errorKind?: MicProblemKind | null;
  errorSteps?: string[];
  issues: string[];
  onStop: () => void;
  onRetry: () => void;
}

/**
 * Chat-style speech bubble that shows the live transcript while the user is
 * dictating a measurement. Parsed values flow straight into the form below.
 */
export function VoiceBubble({ phase, transcript, matched, error, errorKind, errorSteps = [], issues, onStop, onRetry }: Props) {
  const hearing = phase === 'starting' || phase === 'listening' || phase === 'stopping';
  // Once listening has finished, a transcript with no usable measurement is a plain failure.
  const failed = phase === 'idle' && !matched;
  const hint =
    phase === 'starting'
      ? '正在打开麦克风…'
      : phase === 'listening'
        ? '我在听，说说身高、体重、头围…'
        : phase === 'stopping'
          ? '好，正在整理…'
          : '没听清？可以再说一次。';
  return (
    <section className="voice-panel" aria-label="语音记一笔">
      <div className={`voice-bubble${hearing ? ' is-live' : ''}${error || failed ? ' is-error' : ''}`} role="status" aria-live="polite">
        <div className="voice-bubble__meta">
          <span className="voice-bubble__dot" aria-hidden="true" />
          <span>
            {failed
              ? '识别失败'
              : errorKind === 'denied'
                ? '需要麦克风权限'
                : phase === 'listening'
                  ? '正在听'
                  : phase === 'starting'
                    ? '准备中'
                    : phase === 'stopping'
                      ? '收尾中'
                      : '语音'}
          </span>
          {phase === 'listening' && (
            <span className="voice-bubble__waves" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
        {error ? (
          <>
            <p className="voice-bubble__text voice-bubble__text--error">{error}</p>
            {errorSteps.length > 0 && (
              <div className="voice-bubble__help">
                <p className="voice-bubble__help-title">这样重新开启麦克风</p>
                <ol>
                  {errorSteps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}
          </>
        ) : failed ? (
          <p className="voice-bubble__text voice-bubble__text--error">识别失败，可以再说一次，或在下面手动填。</p>
        ) : transcript ? (
          <p className="voice-bubble__text">{transcript}</p>
        ) : (
          <p className="voice-bubble__text voice-bubble__text--hint">{hint}</p>
        )}
      </div>
      {issues.length > 0 && !error && !failed && <p className="voice-panel__issues">{issues.join('；')}</p>}
      <div className="voice-panel__actions">
        {(phase === 'listening' || phase === 'starting') && (
          <button type="button" className="voice-panel__btn voice-panel__btn--primary" onClick={onStop} disabled={phase !== 'listening'}>
            说完了
          </button>
        )}
        {(phase === 'idle' || phase === 'error') && (
          <button type="button" className="voice-panel__btn voice-panel__btn--primary" onClick={onRetry}>
            再说一次
          </button>
        )}
        {phase === 'stopping' && <span className="voice-panel__wait">正在整理…</span>}
      </div>
    </section>
  );
}
