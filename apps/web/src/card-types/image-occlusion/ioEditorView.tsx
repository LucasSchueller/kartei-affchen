import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { IoFields } from '@kartei/card-types';
import { logger } from '../../errors/logger';
import type { CardTypeView, EditorProps } from '../types';

/** The editor (with Konva) is its own chunk; the study view never loads it. */
const IoEditor = lazy(() => import('./IoEditor'));

function Loading() {
  const { t } = useTranslation();
  return <p role="status">{t('cardTypes.image-occlusion.loading')}</p>;
}

function LoadFailed() {
  const { t } = useTranslation();
  return (
    <p role="alert" className="ka-notice ka-notice--error text-danger">
      {t('cardTypes.image-occlusion.loadFailed')}
    </p>
  );
}

/** A chunk that cannot be fetched (offline before first use) must not take the page down. */
class ChunkBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    logger.error('image occlusion editor chunk failed', {
      err: error,
      stack: info.componentStack ?? '',
    });
  }
  override render(): ReactNode {
    return this.state.failed ? <LoadFailed /> : this.props.children;
  }
}

function IoEditorLoader(props: EditorProps<IoFields>) {
  return (
    <ChunkBoundary>
      <Suspense fallback={<Loading />}>
        <IoEditor {...props} />
      </Suspense>
    </ChunkBoundary>
  );
}

/** Editor part of the image occlusion view; the review part is registered separately. */
export const imageOcclusionEditorView: Pick<CardTypeView<IoFields>, 'Editor'> = {
  Editor: IoEditorLoader,
};
