import type { ComponentType } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useAccount } from './useAccount';
import { accountsHidden } from './visibility';

/** Account pages exist only where the server offers accounts; otherwise back to the settings. */
export function guarded(Page: ComponentType): ComponentType {
  return function Guarded() {
    const { state } = useAccount();
    if (state.status === 'signedOut' && state.reason === 'unconfigured' && accountsHidden(state)) {
      return <Navigate to="/einstellungen" replace />;
    }
    return <Page />;
  };
}
