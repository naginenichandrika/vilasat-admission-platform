import pg from 'pg'
import { z } from 'zod'
import { config } from './config.js'
import { hashPassword } from './password.js'

const email = process.env.PLATFORM_ADMIN_EMAIL?.trim().toLowerCase()
const name = process.env.PLATFORM_ADMIN_NAME?.trim()
const password = process.env.PLATFORM_ADMIN_PASSWORD

if (!email || !z.string().email().safeParse(email).success || !email.endsWith('@vilasatai.com')
  || !name || !password || password.length < 8 || password.length > 128) {
  console.error('Set PLATFORM_ADMIN_EMAIL (@vilasatai.com), PLATFORM_ADMIN_NAME, and a 12-128 character PLATFORM_ADMIN_PASSWORD before running this command.')
  process.exitCode = 1
} else {
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    ssl: config.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
  })
  try {
    const existing = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1', [email])
    if (existing.rowCount) throw new Error('An account already exists for this email.')
    await pool.query(
      `INSERT INTO users (organization_id, full_name, email, password_hash, role)
       VALUES (NULL, $1, $2, $3, 'platform_admin')`,
      [name, email, await hashPassword(password)],
    )
    console.info(`Platform administrator ${email} created.`)
  } catch (error) {
    console.error('Platform administrator provisioning failed.', error)
    process.exitCode = 1
  } finally {
    process.env.PLATFORM_ADMIN_PASSWORD = ''
    await pool.end()
  }
}
