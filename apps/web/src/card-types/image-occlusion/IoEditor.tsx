import { useEffect, useId, useReducer, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  initialEditorState,
  ioEditorReducer,
  type IoEditorState,
  type IoFields,
} from '@kartei/card-types';
import { newId, type Media } from '@kartei/core';
import { Icon, type IconName } from '@kartei/ui';
import { ImageInput } from '../../media/ImageInput';
import { useMediaUrls } from '../../media/urls';
import type { EditorProps } from '../types';
import { IoCanvas } from './editor/IoCanvas';

const TOOLS: ReadonlyArray<{ tool: IoEditorState['tool']; icon: IconName; key: string }> = [
  { tool: 'select', icon: 'pointer', key: 'select' },
  { tool: 'rect', icon: 'square', key: 'rect' },
  { tool: 'ellipse', icon: 'circle', key: 'ellipse' },
];

const MODES: readonly IoFields['mode'][] = ['explore', 'guessOneHideAll', 'guessOneShowRest'];

function isTextTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/**
 * Image occlusion editor, loaded lazily with Konva as its own chunk (ADR 0010). All state
 * changes go through `ioEditorReducer`; the canvas only reports gestures.
 */
export default function IoEditor({ fields, onChange, issues }: EditorProps<IoFields>) {
  const { t } = useTranslation();
  const id = useId();
  const [state, dispatch] = useReducer(
    (s: IoEditorState, a: Parameters<typeof ioEditorReducer>[1]) => ioEditorReducer(s, a, newId),
    fields,
    initialEditorState,
  );
  // A note that already has fields generates cards; changing the mode changes them.
  const initial = useRef({ mode: fields.mode, existing: fields.masks.length > 0 });
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const parentFields = useRef(fields);
  parentFields.current = fields;

  // Report edits upwards; fields that came from the parent are not echoed back.
  useEffect(() => {
    if (state.fields !== parentFields.current) onChangeRef.current(state.fields);
  }, [state.fields]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isTextTarget(e.target)) {
        e.preventDefault();
        dispatch({ type: 'delete' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const mediaId = state.fields.image.mediaId;
  const urls = useMediaUrls(mediaId ? [mediaId] : []);
  const imageUrl = mediaId ? urls.resolve(mediaId) : undefined;
  const hasImage = mediaId !== '' && state.fields.image.width > 0;

  const onImage = (media: Media): void =>
    dispatch({
      type: 'setImage',
      image: { mediaId: media.id, width: media.width ?? 0, height: media.height ?? 0 },
    });

  const only = state.selected.length === 1 ? state.selected[0] : undefined;
  const mask = state.fields.masks.find((m) => m.id === only);
  const modeChanged = initial.current.existing && state.fields.mode !== initial.current.mode;

  return (
    <div className="flex flex-col gap-4">
      {issues.map((i) => (
        <p key={`${i.path}:${i.messageKey}`} role="alert" className="ka-field-error">
          {t(i.messageKey, i.params ?? {})}
        </p>
      ))}
      <ImageInput onImage={onImage} />
      {hasImage ? (
        <>
          <div
            role="toolbar"
            aria-label={t('cardTypes.image-occlusion.tools.label')}
            className="flex flex-wrap items-center gap-2"
          >
            {TOOLS.map(({ tool, icon, key }) => (
              <button
                key={tool}
                type="button"
                aria-pressed={state.tool === tool}
                aria-label={t(`cardTypes.image-occlusion.tools.${key}`)}
                title={t(`cardTypes.image-occlusion.tools.${key}`)}
                className={`ka-btn ka-btn--icon ${state.tool === tool ? 'ka-btn--primary' : 'ka-btn--secondary'}`}
                onClick={() => dispatch({ type: 'setTool', tool })}
              >
                <Icon name={icon} size={24} />
              </button>
            ))}
            <button
              type="button"
              aria-label={t('cardTypes.image-occlusion.delete')}
              title={t('cardTypes.image-occlusion.delete')}
              disabled={state.selected.length === 0}
              className="ka-btn ka-btn--icon ka-btn--secondary"
              onClick={() => dispatch({ type: 'delete' })}
            >
              <Icon name="trash" size={24} />
            </button>
          </div>
          <div className="flex flex-col gap-4 md:flex-row md:items-start">
            <div className="min-w-0 flex-1">
              <IoCanvas
                imageUrl={imageUrl}
                image={state.fields.image}
                masks={state.fields.masks}
                selected={state.selected}
                tool={state.tool}
                defaultColor={state.fields.style?.color}
                defaultOpacity={state.fields.style?.opacity}
                label={t('cardTypes.image-occlusion.canvas')}
                onDraw={(shape, box) => dispatch({ type: 'addShape', shape, box })}
                onSelect={(ids) => dispatch({ type: 'select', ids })}
                onTransform={(maskId, box) => dispatch({ type: 'transform', id: maskId, box })}
              />
            </div>
            <div className="flex flex-col gap-3 md:w-72">
              {mask ? (
                <>
                  <label htmlFor={`${id}-answer`} className="font-medium">
                    {t('cardTypes.image-occlusion.answer')}
                  </label>
                  <input
                    id={`${id}-answer`}
                    className="ka-input"
                    value={mask.answer ?? ''}
                    onChange={(e) =>
                      dispatch({
                        type: 'setProps',
                        id: mask.id,
                        props: { answer: e.target.value },
                      })
                    }
                  />
                  <label htmlFor={`${id}-hint`} className="font-medium">
                    {t('cardTypes.image-occlusion.hint')}
                  </label>
                  <input
                    id={`${id}-hint`}
                    className="ka-input"
                    value={mask.hint ?? ''}
                    onChange={(e) =>
                      dispatch({ type: 'setProps', id: mask.id, props: { hint: e.target.value } })
                    }
                  />
                </>
              ) : (
                <p className="text-secondary">{t('cardTypes.image-occlusion.pickField')}</p>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${id}-mode`} className="font-medium">
              {t('cardTypes.image-occlusion.mode.label')}
            </label>
            <select
              id={`${id}-mode`}
              className="ka-input"
              value={state.fields.mode}
              onChange={(e) =>
                dispatch({ type: 'setMode', mode: e.target.value as IoFields['mode'] })
              }
            >
              {MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {t(`cardTypes.image-occlusion.mode.${mode}`)}
                </option>
              ))}
            </select>
            {modeChanged ? (
              <p role="status" className="ka-notice ka-notice--warning p-2">
                {t('cardTypes.image-occlusion.modeWarning')}
              </p>
            ) : null}
          </div>
        </>
      ) : (
        <p className="text-secondary">{t('cardTypes.image-occlusion.noImage')}</p>
      )}
    </div>
  );
}
