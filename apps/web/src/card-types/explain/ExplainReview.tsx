import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ExplainFields } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import type { ReviewProps } from '../types';
import { Markdown } from '../free-text/shared';

export function canRecord(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

type RecState = 'idle' | 'recording' | 'denied';

function ExplainReviewInner({
  fields,
  revealed,
  revealSignal,
  onReveal,
  resolveMedia,
}: ReviewProps<ExplainFields>) {
  const { t } = useTranslation();
  const recordable = canRecord();
  const [state, setState] = useState<RecState>('idle');
  const [url, setUrl] = useState<string | undefined>(undefined);
  const recorder = useRef<MediaRecorder | null>(null);
  const urlRef = useRef<string | undefined>(undefined);
  urlRef.current = url;

  const handled = useRef(revealSignal);
  useEffect(() => {
    if (revealSignal === handled.current) return;
    handled.current = revealSignal;
    if (!revealed) onReveal();
  }, [revealSignal, revealed, onReveal]);

  // The recording lives only in this component: stop and release everything on leaving.
  useEffect(
    () => () => {
      const rec = recorder.current;
      if (rec && rec.state !== 'inactive') rec.stop();
      rec?.stream.getTracks().forEach((track) => track.stop());
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        setUrl(URL.createObjectURL(new Blob(chunks, { type: rec.mimeType })));
        setState('idle');
      };
      recorder.current = rec;
      rec.start();
      setState('recording');
    } catch {
      setState('denied');
    }
  }
  function stop() {
    recorder.current?.stop();
  }
  function discard() {
    if (url) URL.revokeObjectURL(url);
    setUrl(undefined);
  }

  const extra = fields.extra.trim();
  return (
    <div className="flex flex-col gap-4" data-testid="explain-card">
      <section aria-label={t('study.front')} className="flex flex-col gap-2">
        <p className="text-sm font-medium text-muted">{t('cardTypes.explain.speakAloud')}</p>
        <div className="text-[26px] leading-snug font-semibold">
          <Markdown source={fields.prompt} resolveMedia={resolveMedia} />
        </div>
      </section>
      {recordable && (
        <div className="flex flex-wrap items-center gap-2">
          {state === 'recording' ? (
            <button type="button" className="ka-btn ka-btn--secondary" onClick={stop}>
              <Icon name="square" size={16} /> {t('cardTypes.explain.stop')}
            </button>
          ) : (
            <button type="button" className="ka-btn ka-btn--secondary" onClick={() => void start()}>
              <Icon name="play" size={16} />{' '}
              {t(url ? 'cardTypes.explain.recordAgain' : 'cardTypes.explain.record')}
            </button>
          )}
          {state === 'denied' && (
            <p role="alert" className="text-danger">
              {t('cardTypes.explain.denied')}
            </p>
          )}
          <p className="text-sm text-muted">{t('cardTypes.explain.notSaved')}</p>
        </div>
      )}
      {revealed && (
        <div className="grid gap-3 sm:grid-cols-2">
          {url && (
            <section
              aria-label={t('cardTypes.explain.yourRecording')}
              data-testid="explain-recording"
              className="ka-notice p-3"
            >
              <h3 className="mb-1 font-medium">{t('cardTypes.explain.yourRecording')}</h3>
              <audio controls src={url} data-testid="explain-audio" />
              <button type="button" className="ka-btn ka-btn--secondary mt-2" onClick={discard}>
                {t('cardTypes.explain.discard')}
              </button>
            </section>
          )}
          <section
            aria-label={t('cardTypes.explain.modelAnswer')}
            data-testid="explain-model"
            className="ka-notice p-3"
          >
            <h3 className="mb-1 font-medium">{t('cardTypes.explain.modelAnswer')}</h3>
            <Markdown source={fields.answer} resolveMedia={resolveMedia} />
            {extra !== '' && <Markdown source={extra} resolveMedia={resolveMedia} />}
          </section>
        </div>
      )}
    </div>
  );
}

/** Review view of the explain card (ADR 0019 section 4); the recording is never stored. */
export function ExplainReview(props: ReviewProps<ExplainFields>) {
  const ids = useRef(new WeakMap<object, number>());
  const counter = useRef(0);
  let n = ids.current.get(props.fields);
  if (n === undefined) {
    n = ++counter.current;
    ids.current.set(props.fields, n);
  }
  return <ExplainReviewInner key={`${props.card.key}-${n}`} {...props} />;
}
