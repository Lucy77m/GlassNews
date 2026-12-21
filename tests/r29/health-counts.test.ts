import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { getHealthTableCounts } from '../../electron/backend/health-counts'

describe('R29 health telemetry live counts', () => {
  it('counts every eligible table across batches and includes fresh writes and schema changes', () => {
    const db = new DatabaseSync(':memory:')
    try {
      expect({ ...getHealthTableCounts(db) }).toEqual({})
      for (let n = 0; n < 68; n++) db.exec(`CREATE TABLE fixture_${n}(id INTEGER)`)
      db.exec("INSERT INTO fixture_67 VALUES(1),(2); CREATE TABLE \"not-a-metric\"(id INTEGER)")
      const first = getHealthTableCounts(db)
      expect(Object.keys(first)).toHaveLength(68)
      expect(first.fixture_67).toBe(2)
      db.exec('INSERT INTO fixture_0 VALUES(3); DELETE FROM fixture_67')
      const next = getHealthTableCounts(db)
      expect(next.fixture_0).toBe(1)
      expect(next.fixture_67).toBe(0)
      db.exec('DROP TABLE fixture_67; ALTER TABLE fixture_0 RENAME TO renamed_fixture')
      const updated = getHealthTableCounts(db)
      expect(Object.keys(updated)).toHaveLength(67)
      expect(updated.renamed_fixture).toBe(1)
      expect(updated).not.toHaveProperty('fixture_0')
      expect(updated).not.toHaveProperty('fixture_67')
    } finally {
      db.close()
    }
  })
})
