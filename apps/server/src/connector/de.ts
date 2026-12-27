/**
 * German tool names; Claude shows them when it asks for permission. They live here because the
 * server has no i18n catalogue (ADR 0029 section 6).
 */
export const TOOL_TITLES = {
  list_decks: 'Stapel ansehen',
  search_cards: 'Karten suchen',
  weakest_cards: 'Schwächste Karten ansehen',
  study_overview: 'Lernstand ansehen',
  propose_cards: 'Neue Karten vorschlagen',
  list_proposals: 'Stand der Vorschläge ansehen',
} as const;
