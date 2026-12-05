import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { DeckPage } from './decks/DeckPage';
import { DecksPage } from './decks/DecksPage';
import { EditNotePage, NewNotePage } from './notes/NoteEditorPage';
import { PresetPage } from './presets/PresetPage';
import { PresetsPage } from './presets/PresetsPage';
import { StudyPage } from './study/StudyPage';

function NotFound() {
  const { t } = useTranslation();
  return <p>{t('route.notFound')}</p>;
}

const rootRoute = createRootRoute({ component: Outlet, notFoundComponent: NotFound });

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
  component: DecksPage,
});

const deckRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decks/$deckId',
  component: DeckPage,
});

const newNoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decks/$deckId/notes/new',
  component: NewNotePage,
});

const editNoteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/notes/$noteId',
  component: EditNotePage,
});

const studyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/study/$deckId',
  component: StudyPage,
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
