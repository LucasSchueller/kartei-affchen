export { createDb, withUser, checkDatabase, type Db, type Tx } from './client.js';
export {
  runMigrations,
  migrationsFolder,
  scramVerifier,
  APP_ROLE,
  MigrationError,
  type RunMigrationsOptions,
  type MigrationLogger,
} from './migrate.js';
export { ownedByUser, appRole, RLS_EXEMPT, RLS_RIGHTS_EXCEPTIONS } from './rls.js';
export { dbErrorCode, isDbUnavailable } from './errors.js';
export * as schema from './schema/index.js';
