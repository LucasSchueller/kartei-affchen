import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  CATEGORY_IDS,
  PACK_IDS,
  formatIconRef,
  type CategoryId,
  type IconEntry,
  type IconIndex,
  type PackId,
} from '@kartei/icons';
import { Icon, PillTabs } from '@kartei/ui';
import { logger } from '../errors/logger';
import { PackIcon } from './DeckIcon';
import { asOwnText, tileTowards } from './picker';
import { loadIconIndex } from './packs';

const log = logger.child({ scope: 'icons' });

/** Icons drawn at once; more follow while scrolling. */
const PAGE = 180;
const SUGGESTIONS = 14;

interface Section {
  key: 'suggested' | 'all' | 'best' | 'more';
  icons: IconEntry[];
}

export interface IconPickerProps {
  value: string;
  deckName: string;
  onSelect: (value: string) => void;
  onClose: () => void;
}

export function IconPicker({ value, deckName, onSelect, onClose }: IconPickerProps) {
  const { t } = useTranslation();
  const [index, setIndex] = useState<IconIndex | 'loading' | 'failed'>('loading');
  const [query, setQuery] = useState('');
  const [pack, setPack] = useState<PackId | 'all'>('all');
  const [category, setCategory] = useState<CategoryId | 'all'>('all');
  const [limit, setLimit] = useState(PAGE);
  const scroller = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    let live = true;
    loadIconIndex().then(
      (loaded) => live && setIndex(loaded),
      (err: unknown) => {
        log.warn('loading the icon index failed', { err });
        if (live) setIndex('failed');
      },
    );
    return () => {
      live = false;
    };
  }, []);
  useEffect(load, [load]);

  // Typing stays fluent: the list follows as soon as there is time.
  const wanted = useDeferredValue(query);
  const sections = useMemo((): Section[] => {
    if (typeof index === 'string') return [];
    const options = {
      pack: pack === 'all' ? undefined : pack,
      category: category === 'all' ? undefined : category,
    };
    if (wanted.trim() !== '') {
      const { best, more } = index.search(wanted, options);
      return [
        { key: 'best', icons: best },
        { key: 'more', icons: more },
      ];
    }
    const suggested = deckName ? index.search(deckName, options) : { best: [], more: [] };
    return [
      { key: 'suggested', icons: [...suggested.best, ...suggested.more].slice(0, SUGGESTIONS) },
      { key: 'all', icons: index.browse(options) },
    ];
  }, [index, wanted, pack, category, deckName]);

  function filter(change: () => void) {
    change();
    setLimit(PAGE);
    if (scroller.current) scroller.current.scrollTop = 0;
  }

  const total = sections
    .filter((section) => section.key !== 'suggested')
    .reduce((sum, section) => sum + section.icons.length, 0);
  let room = limit;
  const visible = sections.map((section) => {
    const icons = section.icons.slice(0, room);
    room -= icons.length;
    return { ...section, icons };
  });
  const hasMore = sections.some((section, i) => section.icons.length > visible[i]!.icons.length);
  const showMore = useCallback(() => setLimit((n) => n + PAGE), []);

  const ownText = asOwnText(query);

  function onGridKey(event: KeyboardEvent<HTMLDivElement>) {
    const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-icon]')];
    const next = tileTowards(event.key, tiles, document.activeElement);
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="icon-picker-title"
      className="ka-dialog ka-icon-picker"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="icon-picker-title" className="text-lg font-semibold">
          {t('iconPicker.title')}
        </h2>
        <button
          type="button"
          aria-label={t('iconPicker.close')}
          onClick={onClose}
          className="ka-btn ka-btn--secondary ka-btn--icon"
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="relative">
        <input
          data-autofocus
          type="text"
          role="searchbox"
          enterKeyHint="search"
          autoComplete="off"
          aria-label={t('iconPicker.search')}
          placeholder={t('iconPicker.searchPlaceholder')}
          value={query}
          onChange={(e) => filter(() => setQuery(e.target.value))}
          className="ka-input w-full pr-14"
        />
        {query !== '' && (
          <button
            type="button"
            aria-label={t('iconPicker.clear')}
            onClick={(e) => {
              filter(() => setQuery(''));
              e.currentTarget.parentElement?.querySelector('input')?.focus();
            }}
            className="ka-focusable absolute top-0.5 right-0.5 flex size-11 items-center justify-center rounded-full text-secondary"
          >
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      <PillTabs
        label={t('iconPicker.packs')}
        items={[
          { id: 'all', label: t('iconPicker.allPacks') },
          ...PACK_IDS.map((id) => ({ id, label: t(`iconPicker.pack.${id}`) })),
        ]}
        selected={pack}
        onSelect={(id) => filter(() => setPack(id as PackId | 'all'))}
      />
      <div role="group" aria-label={t('iconPicker.categories')} className="ka-icon-picker__chips">
        {(['all', ...CATEGORY_IDS] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={category === id}
            onClick={() => filter(() => setCategory(id))}
            className="ka-icon-picker__chip"
          >
            {id === 'all' ? t('iconPicker.allCategories') : t(`iconPicker.category.${id}`)}
          </button>
        ))}
      </div>
      <div ref={scroller} onKeyDown={onGridKey} className="ka-icon-picker__results">
        {ownText && (
          <button
            type="button"
            onClick={() => onSelect(ownText)}
            className="ka-btn ka-btn--secondary ka-btn--compact mb-3"
          >
            {t('iconPicker.useText', { text: ownText })}
          </button>
        )}
        {index === 'loading' && <p role="status">{t('iconPicker.loading')}</p>}
        {index === 'failed' && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p>{t('iconPicker.loadFailed')}</p>
            <button
              type="button"
              onClick={() => {
                setIndex('loading');
                load();
              }}
              className="ka-btn ka-btn--secondary"
            >
              {t('iconPicker.retry')}
            </button>
          </div>
        )}
        {typeof index !== 'string' && (
          <p role="status" className={total === 0 ? 'text-muted' : 'sr-only'}>
            {total === 0 ? t('iconPicker.nothing') : t('iconPicker.count', { count: total })}
          </p>
        )}
        {visible.map(
          (section) =>
            section.icons.length > 0 && (
              <section key={section.key} aria-labelledby={`icon-picker-${section.key}`}>
                <h3 id={`icon-picker-${section.key}`} className="mb-1 text-sm text-muted">
                  {t(`iconPicker.${section.key}`, { name: deckName })}
                </h3>
                <div className="ka-icon-picker__grid">
                  {section.icons.map((icon) => {
                    const id = formatIconRef(icon);
                    return (
                      <button
                        key={id}
                        type="button"
                        data-icon={id}
                        aria-label={icon.label}
                        aria-pressed={id === value}
                        title={icon.label}
                        onClick={() => onSelect(id)}
                        className="ka-icon-picker__tile"
                      >
                        <PackIcon icon={icon} size={30} />
                      </button>
                    );
                  })}
                </div>
              </section>
            ),
        )}
        {hasMore && <ShowMore key={limit} onShow={showMore} />}
      </div>
      <a href="/icon-lizenzen.txt" target="_blank" rel="noreferrer" className="ka-link text-sm">
        {t('iconPicker.licenses')}
      </a>
    </div>
  );
}

/** Loads the next icons when scrolled into view; a click does the same. */
function ShowMore({ onShow }: { onShow: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (seen) => seen.some((s) => s.isIntersecting) && onShow(),
      { rootMargin: '400px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [onShow]);
  return (
    <button ref={ref} type="button" onClick={onShow} className="ka-btn ka-btn--secondary">
      {t('iconPicker.showMore')}
    </button>
  );
}
