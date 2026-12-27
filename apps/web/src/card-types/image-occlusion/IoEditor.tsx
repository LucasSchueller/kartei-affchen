import { useEffect, useId, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  hitTest,
  imageOcclusionType,
  initialEditorState,
  ioEditorReducer,
  subItemIdOf,
  subItemsOf,
  type IoEditorState,
  type IoFields,
} from '@kartei/card-types';
import { newId, type Media } from '@kartei/core';
import { Icon, type IconName } from '@kartei/ui';
import { ImageInput } from '../../media/ImageInput';
import { useMediaUrls } from '../../media/urls';
import type { EditorProps } from '../types';
import { EditorOptions } from '../writing/EditorOptions';
import { IoCanvas } from './editor/IoCanvas';
import { useFoundFields } from './editor/useFoundFields';
import { IoReview } from './IoReview';

const TOOLS: ReadonlyArray<{ tool: IoEditorState['tool']; icon: IconName; key: string }> = [
  { tool: 'select', icon: 'pointer', key: 'select' },
  { tool: 'rect', icon: 'square', key: 'rect' },
  { tool: 'ellipse', icon: 'circle', key: 'ellipse' },
  { tool: 'polygon', icon: 'pentagon', key: 'polygon' },
  { tool: 'pan', icon: 'hand', key: 'pan' },
];

const SHORTCUTS: Readonly<Record<string, IoEditorState['tool']>> = {
  v: 'select',
  r: 'rect',
  e: 'ellipse',
  p: 'polygon',
  h: 'pan',
};

const DEFAULT_COLOR = '#f59e0b';
const DEFAULT_OPACITY = 0.6;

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
      if (isTextTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        dispatch({ type: 'delete' });
      } else if (key === 'escape') {
        dispatch({ type: 'polygonCancel' });
      } else if (key === 'enter') {
        dispatch({ type: 'polygonClose' });
      } else if ((e.ctrlKey || e.metaKey) && key === 'g') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'ungroup' : 'group' });
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && SHORTCUTS[key]) {
        dispatch({ type: 'setTool', tool: SHORTCUTS[key] });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [multi, setMulti] = useState(false);
  const [preview, setPreview] = useState(false);
  const [signal, setSignal] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [round, setRound] = useState(0);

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
  const iconButton = (
    key: string,
    icon: IconName,
    onClick: () => void,
    opts: { disabled?: boolean; pressed?: boolean } = {},
  ) => (
    <button
      type="button"
      aria-label={t(`cardTypes.image-occlusion.${key}`)}
      title={t(`cardTypes.image-occlusion.${key}`)}
      disabled={opts.disabled ?? false}
      {...(opts.pressed === undefined ? {} : { 'aria-pressed': opts.pressed })}
      className="ka-row-tool"
      onClick={onClick}
    >
      <Icon name={icon} size={24} />
    </button>
  );

  const selectedMasks = state.fields.masks.filter((m) => state.selected.includes(m.id));
  const firstSelected = selectedMasks[0];
  const canUngroup = selectedMasks.some((m) => m.group);
  const styleDefaults = state.fields.style;
  const setSelectedProps = (props: {
    color?: string | undefined;
    opacity?: number | undefined;
  }) => {
    for (const m of selectedMasks) dispatch({ type: 'setProps', id: m.id, props });
  };
  const found = useFoundFields(state.fields, imageUrl, mask);
  const ordering = state.tool === 'order';
  const numbers = new Map(subItemsOf(state.fields).map((item, i) => [item.id, i + 1]));

  // A tap means what lies there: a field, else a box of the picture that becomes one.
  const onTap = ({ x, y }: { x: number; y: number }): void => {
    const hit = hitTest(state.fields, x, y);
    const field = hit === undefined ? found.fieldAt(x, y) : undefined;
    if (field) dispatch({ type: 'addFields', fields: [field] });
    else {
      const ids = state.fields.masks.filter((m) => subItemIdOf(m) === hit).map((m) => m.id);
      dispatch({ type: 'select', ids: ids.slice(0, 1), additive: multi && ids.length > 0 });
    }
  };
  const previewCard = imageOcclusionType.generateCards(state.fields)[0];
  const modeChanged = initial.current.existing && state.fields.mode !== initial.current.mode;

  return (
    <div className="flex flex-col gap-4">
      {issues.map((i) => (
        <p key={`${i.path}:${i.messageKey}`} role="alert" className="ka-field-error">
          {t(i.messageKey, i.params ?? {})}
        </p>
      ))}
      {hasImage ? (
        <EditorOptions>
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t('cardTypes.image-occlusion.otherImage')}</p>
            <ImageInput onImage={onImage} />
          </div>
        </EditorOptions>
      ) : (
        <ImageInput onImage={onImage} />
      )}
      {hasImage ? (
        <>
          <div
            role="toolbar"
            aria-label={t('cardTypes.image-occlusion.tools.label')}
            className="flex flex-wrap items-center"
          >
            {preview
              ? null
              : TOOLS.map(({ tool, icon, key }) => (
                  <button
                    key={tool}
                    type="button"
                    aria-pressed={state.tool === tool}
                    aria-label={t(`cardTypes.image-occlusion.tools.${key}`)}
                    title={t(`cardTypes.image-occlusion.tools.${key}`)}
                    className="ka-row-tool"
                    onClick={() => dispatch({ type: 'setTool', tool })}
                  >
                    <Icon name={icon} size={24} />
                  </button>
                ))}
            {preview ? null : (
              // Only of use once there are fields; the row is kept free, so the picture stays put.
              <span
                className={`order-1 flex basis-full${state.fields.masks.length === 0 ? ' invisible' : ''}`}
              >
                {iconButton('multi', 'check', () => setMulti((v) => !v), { pressed: multi })}
                {iconButton('group', 'group', () => dispatch({ type: 'group' }), {
                  disabled: state.selected.length < 2,
                })}
                {iconButton('ungroup', 'ungroup', () => dispatch({ type: 'ungroup' }), {
                  disabled: !canUngroup,
                })}
                {iconButton(
                  'order',
                  'listOrdered',
                  () => dispatch({ type: 'setTool', tool: ordering ? 'select' : 'order' }),
                  { disabled: numbers.size < 2, pressed: ordering },
                )}
                {iconButton('delete', 'trash', () => dispatch({ type: 'delete' }), {
                  disabled: state.selected.length === 0,
                })}
              </span>
            )}
            <button
              type="button"
              aria-pressed={preview}
              disabled={previewCard === undefined}
              aria-label={t('cardTypes.image-occlusion.preview.toggle')}
              title={t('cardTypes.image-occlusion.preview.toggle')}
              className="ka-row-tool ml-auto"
              onClick={() => {
                setPreview((v) => !v);
                setRevealed(false);
                setRound((n) => n + 1);
              }}
            >
              <Icon name={preview ? 'eyeOff' : 'eye'} size={24} />
            </button>
          </div>
          {preview && previewCard ? (
            <div className="flex flex-col gap-3">
              <IoReview
                key={round}
                fields={state.fields}
                card={previewCard}
                mode="scheduled"
                revealed={revealed}
                revealSignal={signal}
                onReveal={() => setRevealed(true)}
                previousFailedSubItems={[]}
                resolveMedia={urls.resolve}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary"
                  disabled={revealed}
                  onClick={() => setSignal((n) => n + 1)}
                >
                  {t('cardTypes.image-occlusion.preview.reveal')}
                </button>
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary"
                  onClick={() => {
                    setRevealed(false);
                    setRound((n) => n + 1);
                  }}
                >
                  {t('cardTypes.image-occlusion.preview.restart')}
                </button>
              </div>
            </div>
          ) : (
            <div className="io-desk">
              {/* Above the picture on a phone, so the text stands close to the tapped field. */}
              <div className="io-desk__text">
                {mask && !ordering ? (
                  <>
                    <label htmlFor={`${id}-answer`} className="font-medium">
                      {t('cardTypes.image-occlusion.answer')}
                    </label>
                    <textarea
                      id={`${id}-answer`}
                      rows={1}
                      className="ka-input io-desk__answer"
                      value={mask.answer ?? ''}
                      onChange={(e) =>
                        dispatch({
                          type: 'setProps',
                          id: mask.id,
                          props: { answer: e.target.value },
                        })
                      }
                    />
                    {found.lines.length > 1 && (
                      <button
                        type="button"
                        className="ka-add-row"
                        onClick={() => dispatch({ type: 'split', id: mask.id, boxes: found.lines })}
                      >
                        <Icon name="list" size={20} />
                        {t('cardTypes.image-occlusion.splitLines', { count: found.lines.length })}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-secondary">
                      {t(
                        ordering
                          ? 'cardTypes.image-occlusion.orderHint'
                          : found.free.length > 0
                            ? 'cardTypes.image-occlusion.tapBox'
                            : 'cardTypes.image-occlusion.pickField',
                      )}
                    </p>
                    {!ordering && found.free.length > 1 && (
                      <button
                        type="button"
                        className="ka-btn ka-btn--secondary self-start"
                        onClick={() => dispatch({ type: 'addFields', fields: found.free })}
                      >
                        {t(
                          state.fields.masks.length === 0
                            ? 'cardTypes.image-occlusion.coverAll'
                            : 'cardTypes.image-occlusion.coverRest',
                          { count: found.free.length },
                        )}
                      </button>
                    )}
                  </>
                )}
              </div>
              <div className="io-desk__picture">
                <IoCanvas
                  imageUrl={imageUrl}
                  image={state.fields.image}
                  masks={state.fields.masks}
                  selected={state.selected}
                  tool={state.tool}
                  draftPoints={state.draft?.points ?? []}
                  multi={multi}
                  defaultColor={styleDefaults?.color}
                  defaultOpacity={styleDefaults?.opacity}
                  label={t('cardTypes.image-occlusion.canvas')}
                  foundColors={found.colors}
                  order={{ numbers, placed: state.placed }}
                  onTap={onTap}
                  onPlace={(subItemId) => dispatch({ type: 'placeNext', id: subItemId })}
                  onDraw={(shape, box) => dispatch({ type: 'addShape', shape, box })}
                  onSelect={(ids, additive) => dispatch({ type: 'select', ids, additive })}
                  onTransform={(maskId, box, points) =>
                    dispatch({
                      type: 'transform',
                      id: maskId,
                      box,
                      ...(points ? { points } : {}),
                    })
                  }
                  onPolygonPoint={(point) => dispatch({ type: 'polygonPoint', point })}
                  onPolygonClose={() => dispatch({ type: 'polygonClose' })}
                />
                {state.tool === 'polygon' ? (
                  <p className="text-secondary mt-1">
                    {t('cardTypes.image-occlusion.polygonHint')}
                  </p>
                ) : null}
              </div>
              <div className="io-desk__more">
                {mask && !ordering ? (
                  <>
                    <label htmlFor={`${id}-hint`} className="font-medium">
                      {t('cardTypes.image-occlusion.hint')}
                    </label>
                    <input
                      id={`${id}-hint`}
                      className="ka-input"
                      value={mask.hint ?? ''}
                      onChange={(e) =>
                        dispatch({
                          type: 'setProps',
                          id: mask.id,
                          props: { hint: e.target.value },
                        })
                      }
                    />
                  </>
                ) : null}
                {firstSelected ? (
                  <fieldset className="flex flex-col gap-2">
                    <legend className="font-medium">{t('cardTypes.image-occlusion.look')}</legend>
                    <label htmlFor={`${id}-color`}>{t('cardTypes.image-occlusion.color')}</label>
                    <input
                      id={`${id}-color`}
                      type="color"
                      value={
                        firstSelected.color ??
                        styleDefaults?.color ??
                        found.colors.get(firstSelected.id) ??
                        DEFAULT_COLOR
                      }
                      onChange={(e) => setSelectedProps({ color: e.target.value })}
                    />
                    <label htmlFor={`${id}-opacity`}>
                      {t('cardTypes.image-occlusion.opacity')}
                    </label>
                    <input
                      id={`${id}-opacity`}
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={firstSelected.opacity ?? styleDefaults?.opacity ?? DEFAULT_OPACITY}
                      onChange={(e) => setSelectedProps({ opacity: Number(e.target.value) })}
                    />
                    <button
                      type="button"
                      className="ka-btn ka-btn--secondary"
                      onClick={() => setSelectedProps({ color: undefined, opacity: undefined })}
                    >
                      {t('cardTypes.image-occlusion.useDefault')}
                    </button>
                  </fieldset>
                ) : null}
              </div>
            </div>
          )}
          <EditorOptions>
            {preview ? null : (
              <fieldset className="flex flex-col gap-2">
                <legend className="font-medium">{t('cardTypes.image-occlusion.noteStyle')}</legend>
                <label htmlFor={`${id}-note-color`}>{t('cardTypes.image-occlusion.color')}</label>
                <input
                  id={`${id}-note-color`}
                  type="color"
                  value={styleDefaults?.color ?? DEFAULT_COLOR}
                  onChange={(e) => dispatch({ type: 'setStyle', style: { color: e.target.value } })}
                />
                <label htmlFor={`${id}-note-opacity`}>
                  {t('cardTypes.image-occlusion.opacity')}
                </label>
                <input
                  id={`${id}-note-opacity`}
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={styleDefaults?.opacity ?? DEFAULT_OPACITY}
                  onChange={(e) =>
                    dispatch({ type: 'setStyle', style: { opacity: Number(e.target.value) } })
                  }
                />
              </fieldset>
            )}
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
            </div>
          </EditorOptions>
          {modeChanged ? (
            <p role="status" className="ka-notice ka-notice--warning p-2">
              {t('cardTypes.image-occlusion.modeWarning')}
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-secondary">{t('cardTypes.image-occlusion.noImage')}</p>
      )}
    </div>
  );
}
