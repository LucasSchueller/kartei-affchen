import type { ApiResult } from './api';

/** Runs an action and, after `403 REAUTH_REQUIRED`, asks the person to confirm and repeats it. */
export type ReauthRun = <T>(action: () => Promise<ApiResult<T>>) => Promise<ApiResult<T>>;
