import {
  createContext,
  useContext,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react';
import { deckStyleVars } from '../deckStyle.js';

/** Joins class names, skipping falsy values. */
export function cx(...parts: readonly (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export type ButtonVariant = 'primary' | 'secondary' | 'glass' | 'danger';

export interface ButtonStyleOptions {
  variant?: ButtonVariant;
  /** 52 px high main action instead of 44 px. */
  large?: boolean;
  /** Round 44 px icon button. */
  icon?: boolean;
  /** Narrow horizontal padding and 14 px text for rows with many buttons. */
  compact?: boolean;
}

/** Class names of a button; also usable on links that look like buttons. */
export function buttonClass({
  variant = 'secondary',
  large = false,
  icon = false,
  compact = false,
}: ButtonStyleOptions = {}): string {
  return cx(
    'ka-btn',
    `ka-btn--${variant}`,
    large && 'ka-btn--l',
    icon && 'ka-btn--icon',
    compact && 'ka-btn--compact',
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, ButtonStyleOptions {}

export function Button({
  variant,
  large,
  icon,
  compact,
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  const style: ButtonStyleOptions = {};
  if (variant) style.variant = variant;
  if (large) style.large = large;
  if (icon) style.icon = icon;
  if (compact) style.compact = compact;
  return <button type={type} className={cx(buttonClass(style), className)} {...rest} />;
}

export type NoticeTone = 'info' | 'warning' | 'error';

export interface NoticeProps extends HTMLAttributes<HTMLDivElement> {
  tone?: NoticeTone;
}

/** Hint or error message. Pass `role="alert"` for errors and `role="status"` for hints. */
export function Notice({ tone = 'info', className, ...rest }: NoticeProps) {
  return (
    <div
      className={cx('ka-notice', tone !== 'info' && `ka-notice--${tone}`, className)}
      {...rest}
    />
  );
}

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  /** Deck colour (user data): the pill is tinted and its text uses the derived ink. */
  deckColor?: string | undefined;
}

export function Pill({ deckColor, className, style, ...rest }: PillProps) {
  const merged: CSSProperties = { ...(deckColor ? deckStyleVars(deckColor) : {}), ...style };
  return (
    <span
      className={cx('ka-pill', deckColor && 'ka-pill--deck', className)}
      style={merged}
      {...rest}
    />
  );
}

export interface DeckDotProps {
  color: string | null | undefined;
  className?: string;
}

/** Square colour tile of a deck. Decorative, carries no text. */
export function DeckDot({ color, className }: DeckDotProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('ka-deck-dot', className)}
      style={color ? deckStyleVars(color) : undefined}
    />
  );
}

export interface PillTabItem {
  id: string;
  label: ReactNode;
}

export interface PillTabsProps {
  /** Accessible name of the tab list (from i18n). */
  label: string;
  items: readonly PillTabItem[];
  selected: string;
  onSelect: (id: string) => void;
}

export function PillTabs({ label, items, selected, onSelect }: PillTabsProps) {
  return (
    <div role="tablist" aria-label={label} className="ka-tabs">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={item.id === selected}
          className="ka-tab"
          onClick={() => onSelect(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export interface TabBarProps extends HTMLAttributes<HTMLElement> {
  /** Accessible name of the navigation (from i18n). */
  label: string;
}

/** Floating glass navigation bar; children are links or buttons with class `ka-tabbar__item`. */
export function TabBar({ label, className, ...rest }: TabBarProps) {
  return <nav aria-label={label} className={cx('ka-tabbar', className)} {...rest} />;
}

export type RatingTone = 'again' | 'hard' | 'neutral' | 'good' | 'easy';

/**
 * Colour roles of the rating buttons by scheme size (canvas): 2 steps again/good, 4 steps
 * again/hard/good/easy, 5 steps again/hard/neutral/good/easy.
 */
export function ratingTones(count: number): readonly RatingTone[] {
  switch (count) {
    case 2:
      return ['again', 'good'];
    case 4:
      return ['again', 'hard', 'good', 'easy'];
    case 5:
      return ['again', 'hard', 'neutral', 'good', 'easy'];
    default:
      return Array.from({ length: count }, () => 'neutral' as const);
  }
}

interface RatingGroupContextValue {
  recommended: number | undefined;
  recommendedDescription: string | undefined;
}

/** Passes the recommended rating from the group to its buttons. */
const RatingGroupContext = createContext<RatingGroupContextValue>({
  recommended: undefined,
  recommendedDescription: undefined,
});

export interface RatingButtonViewProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'value'
> {
  tone: RatingTone;
  name: string;
  /** Rating value; compared with the `recommended` value of the enclosing group. */
  value?: number | undefined;
  /** Interval preview such as "10 Min."; may be empty. */
  interval?: string;
  children?: ReactNode;
}

export function RatingButtonView({
  tone,
  name,
  value,
  interval,
  className,
  children,
  type = 'button',
  ...rest
}: RatingButtonViewProps) {
  const group = useContext(RatingGroupContext);
  const isRecommended = value !== undefined && group.recommended === value;
  const description = isRecommended ? group.recommendedDescription : undefined;
  return (
    <button
      type={type}
      value={value}
      className={cx(
        'ka-rate',
        `ka-rate--${tone}`,
        isRecommended && 'ka-rate--recommended',
        className,
      )}
      aria-description={description}
      {...rest}
    >
      <span>{name}</span>
      {interval ? <span className="ka-rate__interval">{interval}</span> : null}
      {children}
    </button>
  );
}

export interface RatingGroupProps extends HTMLAttributes<HTMLDivElement> {
  count: number;
  label: string;
  /** Rating value to highlight; the button with this `value` gets the recommended ring. */
  recommended?: number | undefined;
  /** Accessible description of the recommended button (from i18n). */
  recommendedDescription?: string | undefined;
}

export function RatingGroup({
  count,
  label,
  recommended,
  recommendedDescription,
  className,
  children,
  ...rest
}: RatingGroupProps) {
  return (
    <RatingGroupContext.Provider value={{ recommended, recommendedDescription }}>
      <div
        role="group"
        aria-label={label}
        data-count={count}
        className={cx('ka-rates', className)}
        {...rest}
      >
        {children}
      </div>
    </RatingGroupContext.Provider>
  );
}

export interface ProgressProps {
  /** Accessible name (from i18n). */
  label: string;
  done: number;
  total: number;
}

/** Up to 20 cards as segments, above that one continuous bar (canvas rule). */
export function Progress({ label, done, total }: ProgressProps) {
  const aria = {
    role: 'progressbar',
    'aria-label': label,
    'aria-valuenow': done,
    'aria-valuemin': 0,
    'aria-valuemax': total,
  } as const;
  if (total > 20) {
    const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    return (
      <div className="ka-progress--bar" {...aria}>
        <span className="ka-progress__fill" style={{ width: `${percent}%` }} />
      </div>
    );
  }
  return (
    <div className="ka-progress" {...aria}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className="ka-progress__seg"
          data-state={i < done ? 'done' : i === done ? 'current' : 'todo'}
        />
      ))}
    </div>
  );
}

export interface DialogProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  role?: 'dialog' | 'alertdialog';
  labelledBy: string;
}

/** Dialog panel on its own surface. In pages without a scrim it is shown inline. */
export function Dialog({ role = 'dialog', labelledBy, className, ...rest }: DialogProps) {
  return (
    <div
      role={role}
      aria-labelledby={labelledBy}
      className={cx('ka-dialog', className)}
      {...rest}
    />
  );
}
