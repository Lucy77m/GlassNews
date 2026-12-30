import type { DatabaseSync } from 'node:sqlite'

export const CURRENT_SCHEMA_VERSION = 25

export type SchemaVersionProblem = 'SCHEMA_NEWER_THAN_SUPPORTED' | 'SCHEMA_VERSION_INVALID'

/** The file is intact but this build must not touch it. Not a reason to restore a backup over it. */
export class IncompatibleSchemaError extends Error {
  constructor(readonly problem: SchemaVersionProblem, readonly found: string) {
    super(`${problem}: ${found || '(empty)'}`)
    this.name = 'IncompatibleSchemaError'
  }
}

/** Reads the version without writing. A database that has no marker yet is version 0. */
export function readSupportedSchemaVersion(db: DatabaseSync): number {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_meta'").get()) return 0
  const row = db.prepare("SELECT value FROM schema_meta WHERE key = 'version'").get()
  if (!row) return 0
  const found = String(row.value ?? '')
  if (!/^\d{1,9}$/.test(found)) throw new IncompatibleSchemaError('SCHEMA_VERSION_INVALID', found)
  if (Number(found) > CURRENT_SCHEMA_VERSION) throw new IncompatibleSchemaError('SCHEMA_NEWER_THAN_SUPPORTED', found)
  return Number(found)
}
