import { useRouter } from '@tanstack/react-router';

/** The app router, or null where a component is rendered on its own (tests, embedded views). */
export function useOptionalRouter(): ReturnType<typeof useRouter> | null {
  return useRouter({ warn: false }) as ReturnType<typeof useRouter> | null;
}
