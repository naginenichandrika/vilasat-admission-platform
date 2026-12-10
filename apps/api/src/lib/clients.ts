import 'dotenv/config'
import pg from 'pg'
import { createClient } from 'redis'
import { config } from '../config.js'

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  ssl: config.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
})

export const redis = createClient({ url: config.REDIS_URL })
redis.on('error', (error: Error) => console.error('Redis connection error.', error))
