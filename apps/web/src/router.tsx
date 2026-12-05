import {
  Link,
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { TabBar } from '@kartei/ui';
import { DeckPage } from './decks/DeckPage';
import { withBoundary } from './errors/withBoundary';
import { ErrorReportPage } from './errors/ErrorReportView';
import { DecksPage } from './decks/DecksPage';
import { EditNotePage, NewNotePage } from './notes/NoteEditorPage';
import { PresetPage } from './presets/PresetPage';
import { PresetsPage } from './presets/PresetsPage';
import { StudyPage } from './study/StudyPage';

function NotFound() {
  const { t } = useTranslation();
  return <p>{t('route.notFound')}</p>;
}

// One error boundary per area (ADR 0009): a failing view does not take the navigation down.
const bounded = {
  DecksPage: withBoundary('decks', DecksPage),
  DeckPage: withBoundary('editor', DeckPage),
  NewNotePage: withBoundary('editor', NewNotePage),
  EditNotePage: withBoundary('editor', EditNotePage),
  StudyPage: withBoundary('study', StudyPage),
  ErrorReportPage: withBoundary('report', ErrorReportPage),
};

/** Floating navigation to the areas that exist; the active one is marked with aria-current. */
function RootLayout() {
  const { t } = useTranslation();
  return (
    <>
      <Outlet />
      <TabBar label={t('nav.label')}>
        <Link to="/decks" className="ka-tabbar__item">
          {t('nav.decks')}
        </Link>
        <Link to="/presets" className="ka-tabbar__item">
          {t('nav.presets')}
        </Link>
        <Link to="/fehlerbericht" className="ka-tabbar__item">
          {t('nav.errorReport')}
        </Link>
      </TabBar>
    </>
  );
}

const rootRoute = createRootRoute({ component: RootLayout, notFoundComponent: NotFound });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- TanStack Router redirect contract
    throw redirect({ to: '/decks', replace: true });
  },
});

const decksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decks',
  component: bounded.DecksPage,
});

const deckRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decks/$deckId',
  component: bounded.DeckPage,
});

const newNoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decks/$deckId/notes/new',
  component: bounded.NewNotePage,
});

const editNoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/notes/$noteId',
  component: bounded.EditNotePage,
});

const studyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/study/$deckId',
  validateSearch: (search: Record<string, unknown>): { selection?: 'all' | 'mistakes' } =>
    search['selection'] === 'all' || search['selection'] === 'mistakes'
      ? { selection: search['selection'] }
      : {},
  component: bounded.StudyPage,
});

const errorReportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fehlerbericht',
  component: bounded.ErrorReportPage,
});

const presetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/presets',
  component: PresetsPage,
});

const presetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/presets/$presetId',
  component: PresetPage,
});

const routeTree = rootRoute.addChildren([
  errorReportRoute,
  indexRoute,
  decksRoute,
  deckRoute,
  newNoteRoute,
  editNoteRoute,
  studyRoute,
  presetsRoute,
  presetRoute,
]);

/** Browser history by default (the server serves the SPA for unknown paths, ADR 0003). */
export function createAppRouter(history?: RouterHistory) {
  return createRouter({ routeTree, ...(history ? { history } : {}) });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

export function AppRouter({ router }: { router: ReturnType<typeof createAppRouter> }) {
  return <RouterProvider router={router} />;
}
