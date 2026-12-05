import { createElement, type ComponentType, type ReactNode } from 'react';
import { useRouterState } from '@tanstack/react-router';
import { ErrorBoundary } from './ErrorBoundary';

/** Wraps a route component in an error boundary for its area. */
export function withBoundary<P extends object>(
  scope: string,
  Wrapped: ComponentType<P>,
): (props: P) => ReactNode {
  function Bounded(props: P): ReactNode {
    // a new path (including parameters) starts with a fresh boundary: /study/A to /study/B
    const path = useRouterState({ select: (s) => s.location.pathname });
    return createElement(ErrorBoundary, {
      key: path,
      scope,
      children: createElement(Wrapped, props),
    });
  }
  Bounded.displayName = `Bounded(${scope})`;
  return Bounded;
}
