import { useLayoutEffect } from 'react';
import {
  Link,
  Outlet,
  useRouterState,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon, TabBar } from '@kartei/ui';
import { useRouteFocus } from './a11y/useRouteFocus';
import { GraphPage } from './links/GraphPage';
import { BrowserPage } from './browser/BrowserPage';
import { validateBrowserSearch, validateFromBrowser, type FromBrowser } from './browser/search';
import { AppearancePage } from './settings/AppearancePage';
import { BackupPage } from './settings/BackupPage';
import { DataSettingsPage } from './settings/DataSettingsPage';
import { LinkKindsPage } from './settings/LinkKindsPage';
import { CardTypeDemoPage } from './demo/CardTypeDemoPage';
import { CardTypesPage } from './demo/CardTypesPage';
import { StudyDayPage } from './settings/StudyDayPage';
import { ReminderPage } from './settings/ReminderPage';
import { SettingsPage } from './settings/SettingsPage';
import { DeckPage } from './decks/DeckPage';
import { ErrorPanel } from './errors/ErrorPanel';
import { setLastError } from './errors/lastError';
import { logger } from './errors/logger';
import { withBoundary } from './errors/withBoundary';
import { ErrorReportPage } from './errors/ErrorReportView';
import { DecksPage } from './decks/DecksPage';
import { EditNotePage, NewNotePage } from './notes/NoteEditorPage';
import { PresetPage } from './presets/PresetPage';
import { PresetsPage } from './presets/PresetsPage';
import { PairPage } from './study/PairPage';
import { StudyPage } from './study/StudyPage';
import { CardViewPage } from './study/CardViewPage';
import { PlanningPage } from './planning/PlanningPage';
import { ExamsPage } from './exams/ExamsPage';
import { MockExamPage } from './exams/MockExamPage';
import { SourcesPage } from './sources/SourcesPage';
import { GlossariesPage } from './glossary/GlossariesPage';
import { GlossaryPage } from './glossary/GlossaryPage';
import { ForgotPasswordPage } from './account/ForgotPasswordPage';
import { InvitationPage } from './account/InvitationPage';
import { ResetPasswordPage } from './account/ResetPasswordPage';
import { guarded } from './account/guard';
import { AppSignInPage } from './account/AppSignInPage';
import { SignInPage } from './account/SignInPage';
import { ClaudeSettingsPage } from './connector/ClaudeSettingsPage';
import { ConnectPage } from './connector/ConnectPage';
import { ProposalPage } from './connector/ProposalPage';
import { ProposalsPage } from './connector/ProposalsPage';
import { AccountSettings } from './account/AccountSettings';
import { AdminPage } from './admin/AdminPage';
import { LegalPage } from './legal/LegalPage';
import { StatsPage } from './stats/StatsPage';
import { AppKeys } from './a11y/AppKeys';
import { SearchButton } from './browser/SearchButton';
import { usePageTitle } from './pageTitle';
import { RewardsPage } from './rewards/RewardsPage';
import { applyArea } from './theme/ThemeChoice';
import { areaName, supportsTransitionTypes, viewTransitionTypes } from './theme/transitions';

function NotFound() {
  const { t } = useTranslation();
  usePageTitle(t('route.notFoundTitle'));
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

/** Pages that belong to an area but do not live below its path; the tab bar marks the area. */
const DECK_PAGES = /^\/(karten|notes|glossar|quellen|verknuepfungen|vorschlaege|sammlung)(\/|$)/;
const PLANNING_PAGES = /^\/(pruefungen|probeklausur)(\/|$)/;
const SETTINGS_PAGES =
  /^\/(presets|daten|konto|admin|verbinden|fehlerbericht|impressum|datenschutz)(\/|$)/;

/** Floating navigation to the areas that exist; the active one is marked with aria-current. */
function RootLayout() {
  const { t } = useTranslation();
  // Focus mode: while studying there is no navigation, only the way back at the top.
  const path = useRouterState({ select: (r) => r.location.pathname });
  // Looking at cards and editing one have their own buttons at the bottom of the screen.
  const studying =
    path.startsWith('/study/') ||
    path.startsWith('/zu-zweit/') ||
    /^\/(notes\/|decks\/[^/]+\/(ansehen|notes\/))/.test(path);
  // The resolved location changes once the new page is there, the other one right on the tap.
  useRouteFocus(useRouterState({ select: (r) => r.resolvedLocation?.pathname }));
  // The matched page, not the address: the colours change together with the content.
  const area = useRouterState({ select: (r) => areaName(r.matches.at(-1)?.pathname ?? '') });
  useLayoutEffect(() => applyArea(area), [area]);
  const mark = (pages: RegExp) => (pages.test(path) ? { 'aria-current': 'page' as const } : {});
  return (
    <>
      <Outlet />
      <AppKeys studying={studying} />
      {!studying && <SearchButton path={path} />}
      {!studying && (
        <TabBar label={t('nav.label')}>
          <Link to="/decks" className="ka-tabbar__item" {...mark(DECK_PAGES)}>
            <Icon name="stacks" />
            {t('nav.decks')}
          </Link>
          <Link to="/planung" className="ka-tabbar__item" {...mark(PLANNING_PAGES)}>
            <Icon name="calendar" />
            {t('nav.planning')}
          </Link>
          <Link to="/statistik" className="ka-tabbar__item">
            <Icon name="chart" />
            {t('nav.stats')}
          </Link>
          <Link to="/einstellungen" className="ka-tabbar__item" {...mark(SETTINGS_PAGES)}>
            <Icon name="settings" />
            {t('nav.settings')}
          </Link>
        </TabBar>
      )}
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
  validateSearch: (search: Record<string, unknown>): { tab?: 'einstellungen' } =>
    search['tab'] === 'einstellungen' ? { tab: 'einstellungen' } : {},
  component: bounded.DeckPage,
});

const browserRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/karten',
  validateSearch: validateBrowserSearch,
  component: withBoundary('decks', BrowserPage),
});

/** `nur=stapel` leaves out the cards of sub-decks, like the card list does. */
const onlyDeck = (search: Record<string, unknown>): { nur?: 'stapel' } =>
  search['nur'] === 'stapel' ? { nur: 'stapel' } : {};
const textParam = (value: unknown): value is string => typeof value === 'string' && value !== '';

const cardViewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decks/$deckId/ansehen',
  // `karte` is a card, or a note for its first card.
  validateSearch: (
    search: Record<string, unknown>,
  ): { karte?: string; nur?: 'stapel' } & FromBrowser => ({
    ...(textParam(search['karte']) ? { karte: search['karte'] } : {}),
    ...onlyDeck(search),
    ...validateFromBrowser(search),
  }),
  component: withBoundary('study', CardViewPage),
});

const newNoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decks/$deckId/notes/new',
  validateSearch: (search: Record<string, unknown>): { typ?: string } =>
    typeof search['typ'] === 'string' ? { typ: search['typ'] } : {},
  component: bounded.NewNotePage,
});

const editNoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/notes/$noteId',
  // Where the editor returns to: the deck `stapel`, with `karte` the view of that
  // card, with only `liste` the card browser.
  validateSearch: (
    search: Record<string, unknown>,
  ): { stapel?: string; karte?: string; nur?: 'stapel' } & FromBrowser => ({
    ...(textParam(search['stapel']) ? { stapel: search['stapel'] } : {}),
    ...(textParam(search['karte']) ? { karte: search['karte'] } : {}),
    ...onlyDeck(search),
    ...validateFromBrowser(search),
  }),
  component: bounded.EditNotePage,
});

const studyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/study/$deckId',
  validateSearch: (
    search: Record<string, unknown>,
  ): { selection?: 'all' | 'mistakes'; list?: string } => ({
    ...(search['selection'] === 'all' || search['selection'] === 'mistakes'
      ? { selection: search['selection'] }
      : {}),
    // `marked` (marked cards of the deck), `note:` plus id (cards of one note) or the card list of a planned session, `exam:`, `prework:` or `mock:` plus id or date (ADR 0019 sections 5 and 6).
    ...(typeof search['list'] === 'string' &&
    /^(marked|(exam|prework|mock|note):[\w-]+)$/.test(search['list'])
      ? { list: search['list'] }
      : {}),
  }),
  component: bounded.StudyPage,
});

const errorReportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fehlerbericht',
  component: bounded.ErrorReportPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/einstellungen',
  component: withBoundary('settings', SettingsPage),
});

const settingsPages = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/aussehen',
    component: withBoundary('settings', AppearancePage),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/lerntag',
    component: withBoundary('settings', StudyDayPage),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/erinnerung',
    component: withBoundary('settings', ReminderPage),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/sicherung',
    component: withBoundary('data', BackupPage),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/verknuepfungsarten',
    component: withBoundary('settings', LinkKindsPage),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/claude',
    component: withBoundary('connector', guarded(ClaudeSettingsPage)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/kartentypen',
    component: withBoundary('settings', CardTypesPage),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/einstellungen/kartentypen/$typeId',
    component: withBoundary('settings', CardTypeDemoPage),
  }),
] as const;

// Connector for Claude (ADR 0029). `/verbinden` is the OAuth authorization endpoint.
const connectorRoutes = [
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/verbinden',
    component: withBoundary('connector', guarded(ConnectPage)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/vorschlaege',
    component: withBoundary('connector', guarded(ProposalsPage)),
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: '/vorschlaege/$proposalId',
    component: withBoundary('connector', guarded(ProposalPage)),
  }),
] as const;

const statsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/statistik',
  component: withBoundary('stats', StatsPage),
});

const rewardsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sammlung',
  component: withBoundary('stats', RewardsPage),
});

const dataRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/daten',
  component: withBoundary('data', DataSettingsPage),
});

const sourcesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/quellen',
  component: withBoundary('sources', SourcesPage),
});

const glossariesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/glossar',
  component: withBoundary('glossary', GlossariesPage),
});

const glossaryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/glossar/$glossaryId',
  component: withBoundary('glossary', GlossaryPage),
});

const presetsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/presets',
  component: withBoundary('presets', PresetsPage),
});

const presetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/presets/$presetId',
  component: withBoundary('presets', PresetPage),
});

const planningRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/planung',
  validateSearch: (search: Record<string, unknown>): { tab?: 'kalender' } =>
    search['tab'] === 'kalender' ? { tab: 'kalender' } : {},
  component: withBoundary('planning', PlanningPage),
});

const examsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/pruefungen',
  component: withBoundary('exams', ExamsPage),
});

const pairRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/zu-zweit/$deckId',
  component: withBoundary('study', PairPage),
});

const mockExamRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/probeklausur',
  validateSearch: (search: Record<string, unknown>): { pruefung?: string } =>
    typeof search['pruefung'] === 'string' ? { pruefung: search['pruefung'] } : {},
  component: withBoundary('exams', MockExamPage),
});

const graphRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/verknuepfungen',
  validateSearch: (search: Record<string, unknown>): { notiz?: string } =>
    typeof search['notiz'] === 'string' && search['notiz'] !== '' ? { notiz: search['notiz'] } : {},
  component: withBoundary('links', GraphPage),
});

const accountRoutes = (
  [
    ['/anmelden', () => <SignInPage />],
    ['/app-anmeldung', AppSignInPage],
    ['/einladung', InvitationPage],
    ['/passwort-vergessen', ForgotPasswordPage],
    ['/passwort-neu', ResetPasswordPage],
  ] as const
).map(([path, component]) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: withBoundary('account', guarded(component)),
  }),
);

const accountManageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/konto',
  component: withBoundary('account', guarded(AccountSettings)),
});

const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  component: withBoundary('admin', AdminPage),
});

// Legal texts are always reachable, with or without accounts (guarded() is not applied).
const legalRoutes = (
  [
    ['/impressum', 'impressum'],
    ['/datenschutz', 'datenschutz'],
  ] as const
).map(([path, page]) =>
  createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: withBoundary('legal', () => <LegalPage page={page} />),
  }),
);

const routeTree = rootRoute.addChildren([
  ...accountRoutes,
  accountManageRoute,
  adminRoute,
  ...legalRoutes,
  errorReportRoute,
  indexRoute,
  decksRoute,
  deckRoute,
  browserRoute,
  cardViewRoute,
  newNoteRoute,
  editNoteRoute,
  studyRoute,
  settingsRoute,
  ...settingsPages,
  ...connectorRoutes,
  statsRoute,
  rewardsRoute,
  dataRoute,
  sourcesRoute,
  glossariesRoute,
  glossaryRoute,
  presetsRoute,
  presetRoute,
  planningRoute,
  examsRoute,
  mockExamRoute,
  pairRoute,
  graphRoute,
]);

/** Browser history by default (the server serves the SPA for unknown paths, ADR 0003). */
export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    // Pages slide in the direction the user goes (docs/design.md, "Bewegung").
    defaultViewTransition: supportsTransitionTypes() && { types: viewTransitionTypes },
    // Whatever escapes the boundaries of the areas (the layout, a guard, a route parameter).
    defaultErrorComponent: ({ error, reset }) => <ErrorPanel error={error} onRetry={reset} />,
    defaultOnCatch: (err) => {
      setLastError(err);
      logger.error('route failed', { err });
    },
    ...(history ? { history } : {}),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

export function AppRouter({ router }: { router: ReturnType<typeof createAppRouter> }) {
  return <RouterProvider router={router} />;
}
