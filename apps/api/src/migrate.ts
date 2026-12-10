import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import pg from 'pg'
import { config } from './config.js'

const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
})

try {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  for (const migrationFile of ['001_initial.sql', '002_team_invitations.sql', '003_auth_email_codes.sql']) {
    const applied = await pool.query('SELECT 1 FROM schema_migrations WHERE version = $1', [migrationFile])
    if (applied.rowCount) continue
    const migration = await readFile(resolve('migrations', migrationFile), 'utf8')
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(migration)
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [migrationFile])
      await client.query('COMMIT')
      console.info(`Database migration ${migrationFile} applied.`)
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
} finally {
  await pool.end()
}
