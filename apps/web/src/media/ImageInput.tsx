import { useCallback, useEffect, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { isKarteiError, type Media } from '@kartei/core';
import { Icon } from '@kartei/ui';
import { logActionError } from '../errors/logAction';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { ingestImage, type IngestDeps } from './ingest';

export interface ImageInputProps {
  /** Called with the stored media after a file, photo or clipboard image was added. */
  onImage: (media: Media) => void;
  /** Element whose paste events (image data) are taken, typically the text field. */
  pasteTarget?: RefObject<HTMLElement | null>;
  /** Small buttons with short labels for the toolbar of a text field (`ka-toolbar`). */
  compact?: boolean;
  /** Replaceable encoder (tests). */
  deps?: IngestDeps;
}

function errorKey(e: unknown): string {
  if (isKarteiError(e) && e.code === 'validation') {
    const reason = e.details?.['reason'];
    if (reason === 'type' || reason === 'size' || reason === 'decode') {
      return `media.error.${reason}`;
    }
  }
  return 'media.error.generic';
}

/** Buttons for "insert image": file, camera and clipboard; shows rejections as text. */
export function ImageInput({ onImage, pasteTarget, compact = false, deps }: ImageInputProps) {
  const { t } = useTranslation();
  const store = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const onImageRef = useRef(onImage);
  onImageRef.current = onImage;

  const add = useCallback(
    async (file: Blob & { name?: string }) => {
      setBusy(true);
      setError(null);
      try {
        onImageRef.current(await ingestImage(store, file, deps, { log: logger }));
      } catch (e) {
        logActionError('media.ingest', e);
        setError(errorKey(e));
      } finally {
        setBusy(false);
      }
    },
    [store, deps],
  );

  useEffect(() => {
    const target = pasteTarget?.current;
    if (!target) return;
    const onPaste = (e: Event): void => {
      const items = (e as ClipboardEvent).clipboardData?.files;
      const file = items ? Array.from(items).find((f) => f.type.startsWith('image/')) : undefined;
      if (!file) return; // plain text keeps its normal paste behaviour
      e.preventDefault();
      void add(file);
    };
    target.addEventListener('paste', onPaste);
    return () => target.removeEventListener('paste', onPaste);
  }, [pasteTarget, add]);

  const pick = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be chosen again
    if (file) void add(file);
  };

  const pasteFromClipboard = async (): Promise<void> => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((x) => x.startsWith('image/'));
        if (type) return void (await add(await item.getType(type)));
      }
      setError('media.error.noClipboardImage');
    } catch (e) {
      logActionError('media.clipboard', e);
      setError('media.error.clipboard');
    }
  };

  const button = compact ? 'ka-tool' : 'ka-btn ka-btn--secondary';
  const size = compact ? 20 : 16;
  return (
    <div className={compact ? 'contents' : 'flex flex-wrap items-center gap-2'}>
      <button
        type="button"
        className={button}
        aria-label={t('media.insert')}
        title={t('media.insert')}
        disabled={busy}
        onClick={() => fileRef.current?.click()}
      >
        <Icon name="imagePlus" size={size} />
        {t(compact ? 'media.short.insert' : 'media.insert')}
      </button>
      <button
        type="button"
        className={button}
        aria-label={t('media.camera')}
        title={t('media.camera')}
        disabled={busy}
        onClick={() => cameraRef.current?.click()}
      >
        <Icon name="camera" size={size} />
        {t(compact ? 'media.short.camera' : 'media.camera')}
      </button>
      {typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function' ? (
        <button
          type="button"
          className={button}
          aria-label={t(compact ? 'media.pasteImage' : 'media.paste')}
          title={t(compact ? 'media.pasteImage' : 'media.paste')}
          disabled={busy}
          onClick={() => void pasteFromClipboard()}
        >
          <Icon name="clipboardPaste" size={size} />
          {t(compact ? 'media.short.paste' : 'media.paste')}
        </button>
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        data-testid="image-file-input"
        onChange={pick}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={pick}
      />
      {busy ? (
        <span role="status" className="ka-toolbar__wide">
          {t('media.busy')}
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="ka-toolbar__wide">
          {t(error)}
        </span>
      ) : null}
    </div>
  );
}
