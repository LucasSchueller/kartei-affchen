import { createElement, type ComponentType, type ReactNode } from 'react';
import { ErrorBoundary } from './ErrorBoundary';

/** Wraps a route component in an error boundary for its area. */
export function withBoundary<P extends object>(
  scope: string,
  Wrapped: ComponentType<P>,
): (props: P) => ReactNode {
  function Bounded(props: P): ReactNode {
    return createElement(ErrorBoundary, { scope, children: createElement(Wrapped, props) });
  }
  Bounded.displayName = `Bounded(${scope})`;
  return Bounded;
}
