import 'dotenv/config'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import pg from 'pg'

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
})

const migrationDirectory = resolve('migrations')
const args = process.argv.slice(2)
const downMode = args.includes('--down')
const requestedVersion = args.find((argument) => /^\d{3}_.*\.sql$/.test(argument))

async function listMigrations(): Promise<string[]> {
  const files = await readdir(migrationDirectory)
  return files
    .filter((file) => /^\d{3}_.*\.sql$/.test(file) && !file.endsWith('.down.sql'))
    .sort()
}

async function applyUp(): Promise<void> {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  )
  // Acquire a transaction-scoped advisory lock so two deploys cannot race.
  const client = await pool.connect()
  try {
    await client.query('SELECT pg_advisory_lock(918273645)')
    for (const migrationFile of await listMigrations()) {
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [migrationFile])
      if (applied.rowCount) continue
      const migration = await readFile(resolve(migrationDirectory, migrationFile), 'utf8')
      try {
        await client.query('BEGIN')
        await client.query(migration)
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [migrationFile])
        await client.query('COMMIT')
        console.info(`Database migration ${migrationFile} applied.`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(918273645)').catch(() => undefined)
    client.release()
  }
}

async function applyDown(): Promise<void> {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  )
  let version = requestedVersion
  if (!version) {
    const latest = await pool.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
    )
    version = latest.rows[0]?.version
  }
  if (!version) {
    console.info('No applied migrations to revert.')
    return
  }
  const downFile = version.replace(/\.sql$/, '.down.sql')
  let sql: string
  try {
    sql = await readFile(resolve(migrationDirectory, downFile), 'utf8')
  } catch {
    throw new Error(`No reversible down migration found for ${version} (${downFile}). Revert manually and document it.`)
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(sql)
    await client.query('DELETE FROM schema_migrations WHERE version = $1', [version])
    await client.query('COMMIT')
    console.info(`Database migration ${version} reverted.`)
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

try {
  if (downMode) await applyDown()
  else await applyUp()
} finally {
  await pool.end()
}
