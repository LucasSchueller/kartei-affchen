import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from '@tanstack/react-router';
import { Icon } from '@kartei/ui';
import { HeaderEnd } from '../HeaderBack';
import { openSearch, searchFrom } from './openSearch';

/** Pages without the search: the search itself, and an exam that a tap must not leave. */
const WITHOUT = /^\/(karten|probeklausur)(\/|$)/;

/** Search for cards in the app header, on every page that is not about studying one card. */
export function SearchButton({ path }: { path: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (WITHOUT.test(path)) return null;
  const search = searchFrom(path);
  const label = t(search.stapel ? 'browser.searchDeck' : 'browser.searchAll');
  return (
    <HeaderEnd>
      <Link
        to="/karten"
        search={search}
        aria-label={label}
        aria-keyshortcuts="/"
        title={label}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          openSearch(navigate, path);
        }}
        className="ka-btn ka-btn--glass ka-btn--icon"
      >
        <Icon name="search" />
      </Link>
    </HeaderEnd>
  );
}
