import { Component, type ReactNode } from 'react';
import { toKarteiError } from '@kartei/core';
import { ErrorPanel } from './ErrorPanel';
import { setLastError } from './lastError';
import { logger } from './logger';
import { renderFailure } from './renderFailure';

export interface ErrorBoundaryProps {
  /** Area name for the log (`shell`, `decks`, `editor`, `study`, `settings`). */
  scope: string;
  children: ReactNode;
  /** Own fallback per area; the default is `ErrorPanel` with the message for the error code. */
  fallback?: (error: unknown, reset: () => void) => ReactNode;
}

interface State {
  error: unknown;
  failed: boolean;
}

/** Catches render errors of one area, so the rest of the app (navigation) keeps working. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  override state: State = { error: undefined, failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { error, failed: true };
  }

  override componentDidCatch(error: unknown): void {
    setLastError(error);
    renderFailure.report();
    // the component stack is not logged: it is not needed to find the area (`area` field)
    logger.error('render error', {
      err: error,
      area: this.props.scope,
      code: toKarteiError(error).code,
    });
  }

  private readonly reset = (): void => this.setState({ error: undefined, failed: false });

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback ? (
      this.props.fallback(this.state.error, this.reset)
    ) : (
      <ErrorPanel error={this.state.error} onRetry={this.reset} />
    );
  }
}
