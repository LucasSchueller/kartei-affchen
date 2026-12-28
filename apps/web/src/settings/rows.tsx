import type { ReactNode } from 'react';
import { Link, type LinkProps } from '@tanstack/react-router';
import { Icon, iconHue, type IconName } from '@kartei/ui';

export function IconTile({ name }: { name: IconName }) {
  return (
    <span className="ka-icon-tile" data-hue={iconHue(name)}>
      <Icon name={name} size={20} />
    </span>
  );
}

/** Icon, title and one explaining line; the common look of rows and section heads. */
export function RowText({ title, hint }: { title: ReactNode; hint?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="font-medium">{title}</span>
      {hint && <span className="text-sm text-muted">{hint}</span>}
    </span>
  );
}

/** Row that opens a page. */
export function NavRow({
  to,
  icon,
  title,
  hint,
}: {
  to: NonNullable<LinkProps['to']>;
  icon: IconName;
  title: string;
  hint?: string;
}) {
  return (
    <Link to={to} className="ka-row">
      <IconTile name={icon} />
      <RowText title={title} hint={hint} />
      <Icon name="chevron" size={20} className="flex-none text-muted" />
    </Link>
  );
}

/** Titled list of rows in one card. */
export function RowGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="px-1 font-semibold text-secondary">{title}</h3>
      <div className="ka-card ka-list">{children}</div>
    </section>
  );
}

/** On/off setting; the whole row toggles. */
export function SwitchRow({
  icon,
  title,
  hint,
  checked,
  onChange,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="ka-row cursor-pointer">
      <IconTile name={icon} />
      <RowText title={title} hint={hint} />
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="ka-switch"
      />
    </label>
  );
}

/** Card with an icon, a title and an explanation above its controls. */
export function SettingsCard({
  icon,
  title,
  hint,
  children,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="ka-card flex flex-col gap-4 p-4">
      <div className="flex items-start gap-3">
        <IconTile name={icon} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="font-medium">{title}</h3>
          {hint && <p className="text-sm text-muted">{hint}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}
