import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import { z } from 'zod'
import { config } from './config.js'
import { pool, redis } from './lib/clients.js'
import { sendTransactionalEmail } from './lib/mailer.js'
import { canRegisterOrganization } from './lib/registrationGate.js'
import { parseCapturedSubscriptionPayment } from './billing.js'
import { plans, type PlanId } from './plans.js'
import { hashPassword, verifyPassword } from './password.js'
import { enforceWorkingHours } from './services/accessGate.js'
import { registerCollegeRoutes } from './routes/colleges.js'
import { registerCampaignRoutes } from './routes/campaigns.js'
import { registerStudentRoutes } from './routes/students.js'
import { registerScheduleRoutes } from './routes/schedule.js'
import { registerAnalyticsRoutes } from './routes/analytics.js'
import { registerExportRoutes } from './routes/exports.js'
import { registerIntegrationRoutes } from './routes/integrations.js'
import { registerFollowUpRoutes } from './routes/followups.js'
import { registerSystemRoutes } from './routes/system.js'
import { registerRecordingRoutes } from './routes/recordings.js'
import { registerImportRoutes } from './routes/imports.js'
import { registerReassignmentRoutes } from './routes/reassignments.js'
import { registerWhatsAppTemplateRoutes } from './routes/whatsappTemplates.js'
import { startScheduler } from './jobs/scheduler.js'

interface Session {
  userId: string
  organizationId: string | null
  name: string
  email: string
  role: 'owner' | 'admin' | 'admission_manager' | 'counselor' | 'platform_admin'
}

interface OrganizationDetails {
  id: string
  name: string
  kind: 'College' | 'Consultancy' | 'School'
  city: string
  status: 'active' | 'suspended'
  subscriptionPlan: PlanId | null
  createdAt: string
  ownerName: string
  ownerEmail: string
}

declare module 'fastify' {
  interface FastifyRequest {
    session: Session | null
    rawBody: Buffer | null
  }
}

const app = Fastify({ logger: true, bodyLimit: 1_048_576 })
app.decorateRequest('session', null)
app.decorateRequest('rawBody', null)
app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
  request.rawBody = Buffer.from(body)
  try {
    const raw = body.toString('utf8').trim()
    done(null, raw ? JSON.parse(raw) : {})
  } catch (error) {
    done(error as Error, undefined)
  }
})

await app.register(cookie)
await app.register(cors, {
  origin: config.APP_ORIGIN,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
})

const sessionCookie = 'vilasat_session'
const sessionKey = (token: string) => `session:${createHash('sha256').update(token).digest('hex')}`
const invitationTokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
const emailCodeHash = (purpose: 'registration' | 'password_reset', email: string, code: string) =>
  createHmac('sha256', config.EMAIL_CODE_SECRET).update(`${purpose}:${email}:${code}`).digest('hex')
function getRazorpayPlanId(planId: PlanId): string | undefined {
  switch (planId) {
    case 'pilot': return config.RAZORPAY_PLAN_PILOT
    case 'standard': return config.RAZORPAY_PLAN_STANDARD
    case 'professional': return config.RAZORPAY_PLAN_PROFESSIONAL
    case 'enterprise': return undefined
  }
}
const cookieOptions = {
  httpOnly: true,
  secure: config.COOKIE_SECURE || config.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: config.SESSION_TTL_SECONDS,
}

app.addHook('onRequest', async (request, reply) => {
  const token = request.cookies[sessionCookie]
  if (!token) return
  const value = await redis.get(sessionKey(token))
  if (!value) return
  const session = JSON.parse(value) as Session
  const result = await pool.query<{ active: boolean; organization_status: string | null }>(
    `SELECT u.active, o.status AS organization_status
       FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
      WHERE u.id = $1`,
    [session.userId],
  )
  const user = result.rows[0]
  if (!user?.active || user.organization_status === 'suspended') {
    await redis.del(sessionKey(token))
    return
  }
  request.session = session
  if (!await enforceWorkingHours(request, reply)) return
})

function requireSession(request: FastifyRequest, reply: FastifyReply): Session | null {
  if (!request.session) {
    void reply.code(401).send({ error: 'Sign in is required.' })
    return null
  }
  return request.session
}

function requireOrganizationAccess(session: Session, organizationId: string): boolean {
  return session.role === 'platform_admin' || session.organizationId === organizationId
}

async function getOrganizationDetails(organizationId: string): Promise<OrganizationDetails | null> {
  const result = await pool.query<OrganizationDetails>(
    `SELECT o.id, o.name, o.kind, o.city, o.status, o.subscription_plan AS "subscriptionPlan",
            o.created_at AS "createdAt", owner.full_name AS "ownerName", owner.email AS "ownerEmail"
       FROM organizations o
       JOIN LATERAL (
         SELECT full_name, email FROM users WHERE organization_id = o.id AND role = 'owner'
         ORDER BY created_at LIMIT 1
       ) owner ON true
      WHERE o.id = $1`,
    [organizationId],
  )
  return result.rows[0] ?? null
}

async function setSessionCookie(reply: FastifyReply, session: Session): Promise<void> {
  const token = randomBytes(32).toString('base64url')
  await redis.set(sessionKey(token), JSON.stringify(session), { EX: config.SESSION_TTL_SECONDS })
  reply.setCookie(sessionCookie, token, cookieOptions)
}

async function checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const count = await redis.incr(`rate:${key}`)
  if (count === 1) await redis.expire(`rate:${key}`, windowSeconds)
  return count <= limit
}

async function createRazorpaySubscription(planId: PlanId, organizationId: string, email: string) {
  const plan = plans.find((item) => item.id === planId)
  if (!plan || plan.id === 'enterprise') return null

  const razorpayPlanId = getRazorpayPlanId(plan.id)
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET || !razorpayPlanId) {
    throw new Error('Razorpay plan and API credentials must be configured on the server.')
  }

  const response = await fetch('https://api.razorpay.com/v1/subscriptions', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      plan_id: razorpayPlanId,
      total_count: 120,
      quantity: 1,
      customer_notify: true,
      notes: { organization_id: organizationId, plan_id: plan.id, email },
    }),
    signal: AbortSignal.timeout(10_000),
  })
  const result = await response.json() as { id?: string; short_url?: string; error?: { description?: string } }
  if (!response.ok || !result.id) {
    app.log.error({ statusCode: response.status, providerError: result.error?.description }, 'Razorpay subscription creation failed.')
    throw new Error('The payment provider could not create a subscription.')
  }
  return { id: result.id, shortUrl: result.short_url ?? null }
}

function verifyHmac(raw: Buffer, signature: string, secret: string): boolean {
  const expected = createHmac('sha256', secret).update(raw).digest()
  const received = Buffer.from(signature, 'hex')
  return received.length === expected.length && timingSafeEqual(received, expected)
}

const registrationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  kind: z.enum(['College', 'Consultancy', 'School']),
  city: z.string().trim().min(2).max(100),
  ownerName: z.string().trim().min(2).max(100),
  ownerEmail: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
})
const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
})
const invitationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
})
const acceptInvitationSchema = z.object({
  token: z.string().min(32).max(200),
  password: z.string().min(8).max(128),
})
const emailCodeSchema = z.string().regex(/^\d{6}$/)
const verifyRegistrationSchema = z.object({
  email: z.string().trim().email().max(254),
  code: emailCodeSchema,
})
const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
})
const resetPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
  code: emailCodeSchema,
  password: z.string().min(8).max(128),
})
const pendingRegistrationSchema = registrationSchema.extend({
  passwordHash: z.string().min(1),
}).omit({ password: true })

app.get('/healthz', async (_request, reply) => {
  await pool.query('SELECT 1')
  await redis.ping()
  return reply.send({ status: 'ok' })
})

app.get('/v1/plans', async (_request, reply) => reply.send({ plans }))

async function organizationRegistrationEnabled(): Promise<boolean> {
  if (config.ALLOW_ORG_REGISTRATION !== 'bootstrap') {
    return canRegisterOrganization(config.ALLOW_ORG_REGISTRATION, true)
  }
  const existing = await pool.query('SELECT 1 FROM organizations LIMIT 1')
  return canRegisterOrganization('bootstrap', Boolean(existing.rowCount))
}

app.get('/v1/auth/registration-status', async (_request, reply) => {
  return reply.send({ enabled: await organizationRegistrationEnabled() })
})

async function sendCounselorInvitation(input: {
  email: string
  name: string
  organizationName: string
  token: string
}): Promise<void> {
  const invitationUrl = new URL('/', config.APP_ORIGIN)
  invitationUrl.searchParams.set('invite', input.token)
  await sendTransactionalEmail({
    to: input.email,
    subject: `Join ${input.organizationName} on Vilasat`,
    text: `Hello ${input.name},\n\n${input.organizationName} invited you to join its Vilasat counsellor team. Use this link within 48 hours to create your account:\n\n${invitationUrl.toString()}\n\nIf you were not expecting this invitation, you can ignore this email.`,
  })
}

async function sendEmailCode(email: string, code: string, purpose: 'registration' | 'password_reset'): Promise<void> {
  const isRegistration = purpose === 'registration'
  const subject = isRegistration ? 'Verify your Vilasat organization email' : 'Reset your Vilasat password'
  const instruction = isRegistration
    ? 'Enter this code to verify your email and finish registering your organization.'
    : 'Enter this code to reset your Vilasat password.'
  await sendTransactionalEmail({
    to: email,
    subject,
    text: `${instruction}\n\nYour verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not request this, you can ignore this email.`,
  })
}

app.post('/v1/auth/register', async (request, reply) => {
  const parsed = registrationSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Check the organization and account details.', details: parsed.error.flatten() })
  if (!await organizationRegistrationEnabled()) {
    return reply.code(403).send({ error: 'Organization registration is closed. Ask your organization owner for an invitation.' })
  }
  const input = parsed.data
  const normalizedEmail = input.ownerEmail.toLowerCase()
  if (!await checkRateLimit(`register:${request.ip}`, 5, 3600)) {
    return reply.code(429).send({ error: 'Too many registration attempts. Try again later.' })
  }
  const verificationEmailRateKey = `register-email:${normalizedEmail}`
  if (!await checkRateLimit(verificationEmailRateKey, 3, 3600)) {
    return reply.code(429).send({ error: 'Too many verification emails were requested. Try again later.' })
  }
  await pool.query(`DELETE FROM auth_email_codes
    WHERE expires_at < now() OR consumed_at < now() - interval '1 day'`)
  const existing = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1', [normalizedEmail])
  if (existing.rowCount) return reply.code(409).send({ error: 'This email is already linked to an account.' })

  const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
  const codeHash = emailCodeHash('registration', normalizedEmail, code)
  const pendingRegistration = {
    name: input.name,
    kind: input.kind,
    city: input.city,
    ownerName: input.ownerName,
    ownerEmail: normalizedEmail,
    passwordHash: await hashPassword(input.password),
  }
  await pool.query(
    `INSERT INTO auth_email_codes (email, purpose, code_hash, pending_registration, expires_at, attempts, consumed_at)
     VALUES ($1, 'registration', $2, $3, now() + interval '10 minutes', 0, NULL)
     ON CONFLICT (email, purpose) DO UPDATE
       SET code_hash = EXCLUDED.code_hash, pending_registration = EXCLUDED.pending_registration,
           expires_at = EXCLUDED.expires_at, attempts = 0, consumed_at = NULL, created_at = now()`,
    [normalizedEmail, codeHash, JSON.stringify(pendingRegistration)],
  )
  try {
    await sendEmailCode(normalizedEmail, code, 'registration')
  } catch (error) {
    request.log.error({ error }, 'Organization verification email could not be sent.')
    await pool.query(
      `DELETE FROM auth_email_codes WHERE email = $1 AND purpose = 'registration' AND code_hash = $2`,
      [normalizedEmail, codeHash],
    )
    await redis.decr(`rate:${verificationEmailRateKey}`)
    return reply.code(503).send({ error: 'The verification email could not be sent. Check Gmail sender and App Password settings, then try again.' })
  }
  return reply.code(202).send({ message: 'A verification code has been sent to the email address. It expires in 10 minutes.' })
})

app.post('/v1/auth/verify-registration', async (request, reply) => {
  const parsed = verifyRegistrationSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Enter the email address and six-digit verification code.' })
  const email = parsed.data.email.toLowerCase()
  if (!await checkRateLimit(`verify-registration:${request.ip}:${email}`, 10, 900)) {
    return reply.code(429).send({ error: 'Too many verification attempts. Request a new code and try again later.' })
  }

  const client = await pool.connect()
  let session: Session
  let organizationId: string
  try {
    await client.query('BEGIN')
    const verification = await client.query<{
      code_hash: string
      pending_registration: unknown
    }>(
      `SELECT code_hash, pending_registration FROM auth_email_codes
        WHERE email = $1 AND purpose = 'registration' AND consumed_at IS NULL
          AND expires_at > now() AND attempts < 5
        FOR UPDATE`,
      [email],
    )
    const record = verification.rows[0]
    if (!record) {
      await client.query('ROLLBACK')
      return reply.code(400).send({ error: 'The code is invalid or expired. Request a new code and try again.' })
    }
    const actualHash = Buffer.from(emailCodeHash('registration', email, parsed.data.code), 'hex')
    const expectedHash = Buffer.from(record.code_hash, 'hex')
    if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) {
      await client.query(
        `UPDATE auth_email_codes SET attempts = attempts + 1
          WHERE email = $1 AND purpose = 'registration'`,
        [email],
      )
      await client.query('COMMIT')
      return reply.code(400).send({ error: 'The code is invalid or expired. Request a new code and try again.' })
    }
    const pending = pendingRegistrationSchema.safeParse(record.pending_registration)
    if (!pending.success) throw new Error('Pending organization registration data is invalid.')
    if (config.ALLOW_ORG_REGISTRATION !== 'true') {
      // Serialise verification so two pending sign-ups cannot both bootstrap an organization.
      await client.query('SELECT pg_advisory_xact_lock(918273647)')
      const anyOrganization = config.ALLOW_ORG_REGISTRATION === 'false'
        ? true
        : Boolean((await client.query('SELECT 1 FROM organizations LIMIT 1')).rowCount)
      if (!canRegisterOrganization(config.ALLOW_ORG_REGISTRATION, anyOrganization)) {
        await client.query('ROLLBACK')
        return reply.code(403).send({ error: 'Organization registration is closed. Ask your organization owner for an invitation.' })
      }
    }
    const existing = await client.query('SELECT 1 FROM users WHERE lower(email) = $1', [email])
    if (existing.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: 'This email is already linked to an account.' })
    }
    const organization = await client.query<{ id: string }>(
      'INSERT INTO organizations (name, kind, city) VALUES ($1, $2, $3) RETURNING id',
      [pending.data.name, pending.data.kind, pending.data.city],
    )
    organizationId = organization.rows[0].id
    const owner = await client.query<{ id: string }>(
      'INSERT INTO users (organization_id, full_name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [organizationId, pending.data.ownerName, email, pending.data.passwordHash, 'owner'],
    )
    await client.query('INSERT INTO workspaces (organization_id) VALUES ($1)', [organizationId])
    await client.query('INSERT INTO organization_settings (organization_id) VALUES ($1)', [organizationId])
    await client.query(
      `UPDATE auth_email_codes SET consumed_at = now(), pending_registration = NULL
        WHERE email = $1 AND purpose = 'registration'`,
      [email],
    )
    await client.query('COMMIT')
    session = {
      userId: owner.rows[0].id,
      organizationId,
      name: pending.data.ownerName,
      email,
      role: 'owner',
    }
  } catch (error) {
    await client.query('ROLLBACK')
    request.log.error({ error }, 'Organization email verification failed.')
    throw error
  } finally {
    client.release()
  }
  await setSessionCookie(reply, session)
  return reply.code(201).send({ session, organization: await getOrganizationDetails(organizationId) })
})

app.post('/v1/auth/forgot-password', async (request, reply) => {
  const parsed = forgotPasswordSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Enter a valid email address.' })
  const email = parsed.data.email.toLowerCase()
  if (!await checkRateLimit(`forgot-password:${request.ip}`, 10, 900)
    || !await checkRateLimit(`forgot-password-email:${email}`, 3, 3600)) {
    return reply.code(429).send({ error: 'Too many password reset requests. Try again later.' })
  }
  await pool.query(`DELETE FROM auth_email_codes
    WHERE expires_at < now() OR consumed_at < now() - interval '1 day'`)
  const user = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1 AND active = true', [email])
  if (user.rowCount) {
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
    const codeHash = emailCodeHash('password_reset', email, code)
    await pool.query(
      `INSERT INTO auth_email_codes (email, purpose, code_hash, pending_registration, expires_at, attempts, consumed_at)
       VALUES ($1, 'password_reset', $2, NULL, now() + interval '10 minutes', 0, NULL)
       ON CONFLICT (email, purpose) DO UPDATE
         SET code_hash = EXCLUDED.code_hash, pending_registration = NULL,
             expires_at = EXCLUDED.expires_at, attempts = 0, consumed_at = NULL, created_at = now()`,
      [email, codeHash],
    )
    try {
      await sendEmailCode(email, code, 'password_reset')
    } catch (error) {
      request.log.error({ error }, 'Password reset email could not be sent.')
      await pool.query(
        `DELETE FROM auth_email_codes WHERE email = $1 AND purpose = 'password_reset' AND code_hash = $2`,
        [email, codeHash],
      )
      return reply.code(503).send({
        error: 'We could not send a password reset code. Check the API logs and Gmail App Password settings, then try again.',
      })
    }
  }
  return reply.send({
    message: 'If an active account uses this email, a reset code will be sent. Check the spelling and spam folder if it does not arrive. For account security, we cannot confirm whether an email is registered.',
  })
})

app.post('/v1/auth/reset-password', async (request, reply) => {
  const parsed = resetPasswordSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Enter a valid email, six-digit code, and password of at least 8 characters.' })
  const email = parsed.data.email.toLowerCase()
  if (!await checkRateLimit(`reset-password:${request.ip}:${email}`, 10, 900)) {
    return reply.code(429).send({ error: 'Too many password reset attempts. Try again later.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const verification = await client.query<{ code_hash: string }>(
      `SELECT code_hash FROM auth_email_codes
        WHERE email = $1 AND purpose = 'password_reset' AND consumed_at IS NULL
          AND expires_at > now() AND attempts < 5
        FOR UPDATE`,
      [email],
    )
    const record = verification.rows[0]
    if (!record) {
      await client.query('ROLLBACK')
      return reply.code(400).send({ error: 'The code is invalid or expired. Request a new code and try again.' })
    }
    const actualHash = Buffer.from(emailCodeHash('password_reset', email, parsed.data.code), 'hex')
    const expectedHash = Buffer.from(record.code_hash, 'hex')
    if (actualHash.length !== expectedHash.length || !timingSafeEqual(actualHash, expectedHash)) {
      await client.query(
        `UPDATE auth_email_codes SET attempts = attempts + 1
          WHERE email = $1 AND purpose = 'password_reset'`,
        [email],
      )
      await client.query('COMMIT')
      return reply.code(400).send({ error: 'The code is invalid or expired. Request a new code and try again.' })
    }
    const updatedUser = await client.query(
      'UPDATE users SET password_hash = $2 WHERE lower(email) = $1 AND active = true RETURNING id',
      [email, await hashPassword(parsed.data.password)],
    )
    if (!updatedUser.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(400).send({ error: 'The code is invalid or expired. Request a new code and try again.' })
    }
    await client.query(
      `UPDATE auth_email_codes SET consumed_at = now()
        WHERE email = $1 AND purpose = 'password_reset'`,
      [email],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    request.log.error({ error }, 'Password reset failed.')
    throw error
  } finally {
    client.release()
  }
  return reply.send({ message: 'Password reset successfully. You can now sign in with your new password.' })
})

app.post('/v1/auth/login', async (request, reply) => {
  const parsed = loginSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Enter a valid email and password.' })
  const normalizedEmail = parsed.data.email.toLowerCase()
  if (!await checkRateLimit(`login:${request.ip}:${normalizedEmail}`, 10, 900)) {
    return reply.code(429).send({ error: 'Too many sign-in attempts. Try again later.' })
  }
  const result = await pool.query<{
    id: string
    organization_id: string | null
    full_name: string
    email: string
    password_hash: string
    role: Session['role']
    active: boolean
    organization_status: string | null
  }>(
    `SELECT u.id, u.organization_id, u.full_name, u.email, u.password_hash, u.role, u.active,
            o.status AS organization_status
       FROM users u LEFT JOIN organizations o ON o.id = u.organization_id
      WHERE lower(u.email) = $1`,
    [normalizedEmail],
  )
  const user = result.rows[0]
  if (!user || !user.active || !await verifyPassword(parsed.data.password, user.password_hash)) {
    return reply.code(401).send({ error: 'Email or password is incorrect.' })
  }
  if (user.organization_status === 'suspended') return reply.code(403).send({ error: 'This organization is suspended.' })

  const session: Session = {
    userId: user.id,
    organizationId: user.organization_id,
    name: user.full_name,
    email: user.email,
    role: user.role,
  }
  await setSessionCookie(reply, session)
  if (session.organizationId && ['counselor', 'admission_manager'].includes(session.role)) {
    await pool.query(
      `INSERT INTO counsellor_activity_logs (organization_id, user_id, activity, ip_address)
       VALUES ($1,$2,'login',$3)`,
      [session.organizationId, session.userId, request.ip],
    )
  }
  return reply.send({
    session,
    organization: session.organizationId ? await getOrganizationDetails(session.organizationId) : null,
  })
})

app.get('/v1/auth/me', async (request, reply) => {
  const session = requireSession(request, reply)
  return session ? reply.send({
    session,
    organization: session.organizationId ? await getOrganizationDetails(session.organizationId) : null,
  }) : undefined
})

app.post('/v1/auth/logout', async (request, reply) => {
  const token = request.cookies[sessionCookie]
  if (request.session?.organizationId && ['counselor', 'admission_manager'].includes(request.session.role)) {
    await pool.query(
      `INSERT INTO counsellor_activity_logs (organization_id, user_id, activity, ip_address)
       VALUES ($1,$2,'logout',$3)`,
      [request.session.organizationId, request.session.userId, request.ip],
    )
  }
  if (token) await redis.del(sessionKey(token))
  return reply.clearCookie(sessionCookie, { path: '/' }).send({ ok: true })
})

app.post('/v1/auth/accept-invitation', async (request, reply) => {
  const parsed = acceptInvitationSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Use a valid invitation link and a password of at least 8 characters.' })
  if (!await checkRateLimit(`accept-invitation:${request.ip}`, 10, 900)) {
    return reply.code(429).send({ error: 'Too many invitation attempts. Try again later.' })
  }

  const client = await pool.connect()
  let session: Session
  let organizationId = ''
  try {
    await client.query('BEGIN')
    const invitation = await client.query<{
      id: string
      organization_id: string
      full_name: string
      email: string
      organization_status: string
    }>(
      `SELECT i.id, i.organization_id, i.full_name, i.email, o.status AS organization_status
         FROM organization_invitations i
         JOIN organizations o ON o.id = i.organization_id
        WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL
          AND i.expires_at > now()
        FOR UPDATE OF i`,
      [invitationTokenHash(parsed.data.token)],
    )
    const invite = invitation.rows[0]
    if (!invite) {
      await client.query('ROLLBACK')
      return reply.code(400).send({ error: 'This invitation is invalid, expired, or already used.' })
    }
    if (invite.organization_status !== 'active') {
      await client.query('ROLLBACK')
      return reply.code(403).send({ error: 'This organization is not active.' })
    }
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [invite.email.toLowerCase()])
    const existing = await client.query('SELECT 1 FROM users WHERE lower(email) = $1', [invite.email.toLowerCase()])
    if (existing.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: 'This email is already linked to an account. Sign in instead.' })
    }
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO users (organization_id, full_name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, 'counselor') RETURNING id`,
      [invite.organization_id, invite.full_name, invite.email.toLowerCase(), await hashPassword(parsed.data.password)],
    )
    await client.query('UPDATE organization_invitations SET accepted_at = now() WHERE id = $1', [invite.id])
    await client.query(
      `UPDATE organization_invitations SET revoked_at = now()
        WHERE lower(email) = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND id <> $2`,
      [invite.email.toLowerCase(), invite.id],
    )
    await client.query('COMMIT')
    organizationId = invite.organization_id
    session = {
      userId: inserted.rows[0].id,
      organizationId,
      name: invite.full_name,
      email: invite.email.toLowerCase(),
      role: 'counselor',
    }
  } catch (error) {
    await client.query('ROLLBACK')
    request.log.error({ error }, 'Counsellor invitation acceptance failed.')
    throw error
  } finally {
    client.release()
  }
  await setSessionCookie(reply, session)
  return reply.code(201).send({ session, organization: await getOrganizationDetails(organizationId) })
})

app.get('/v1/team', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (!session.organizationId || !['owner', 'admin'].includes(session.role)) {
    return reply.code(403).send({ error: 'Only organization admins can manage the team.' })
  }
  const [members, invitations] = await Promise.all([
    pool.query<{
      id: string
      organization_id: string
      name: string
      email: string
      active: boolean
      created: string
    }>(
      `SELECT id, organization_id AS "organizationId", full_name AS name, email, active,
              created_at::text AS created
         FROM users WHERE organization_id = $1 AND role = 'counselor'
        ORDER BY created_at`,
      [session.organizationId],
    ),
    pool.query<{
      id: string
      name: string
      email: string
      expires_at: string
      created_at: string
    }>(
      `SELECT id, full_name AS name, email, expires_at::text AS expires_at, created_at::text AS created_at
         FROM organization_invitations
        WHERE organization_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL
          AND expires_at > now()
        ORDER BY created_at DESC`,
      [session.organizationId],
    ),
  ])
  return reply.send({
    members: members.rows,
    invitations: invitations.rows.map((invite) => ({
      id: invite.id,
      name: invite.name,
      email: invite.email,
      expiresAt: invite.expires_at,
      createdAt: invite.created_at,
    })),
  })
})

app.post('/v1/organizations/:organizationId/invitations', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  const { organizationId } = request.params as { organizationId: string }
  if (!session.organizationId || session.organizationId !== organizationId || !['owner', 'admin'].includes(session.role)) {
    return reply.code(403).send({ error: 'Only an organization owner or admin can invite counsellors to this organization.' })
  }
  const parsed = invitationSchema.safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Enter a valid counsellor name and email address.' })
  if (!await checkRateLimit(`invite:${session.userId}`, 10, 3600)) {
    return reply.code(429).send({ error: 'Too many invitations. Try again later.' })
  }
  const email = parsed.data.email.toLowerCase()
  const token = randomBytes(32).toString('base64url')
  const client = await pool.connect()
  let invitationId: string
  let organizationName: string
  try {
    await client.query('BEGIN')
    const organization = await client.query<{ name: string }>(
      `SELECT name FROM organizations WHERE id = $1 AND status = 'active'`,
      [organizationId],
    )
    if (!organization.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(404).send({ error: 'Organization not found or inactive.' })
    }
    organizationName = organization.rows[0].name
    const existingUser = await client.query('SELECT 1 FROM users WHERE lower(email) = $1', [email])
    if (existingUser.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: 'This email is already linked to an account.' })
    }
    await client.query(
      `UPDATE organization_invitations SET revoked_at = now()
        WHERE organization_id = $1 AND lower(email) = $2
          AND accepted_at IS NULL AND revoked_at IS NULL`,
      [organizationId, email],
    )
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO organization_invitations
         (organization_id, inviter_user_id, full_name, email, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + interval '48 hours')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [organizationId, session.userId, parsed.data.name, email, invitationTokenHash(token)],
    )
    if (!inserted.rowCount) {
      await client.query('ROLLBACK')
      return reply.code(409).send({ error: 'An invitation could not be created for this email. Try again.' })
    }
    invitationId = inserted.rows[0].id
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    request.log.error({ error }, 'Counsellor invitation could not be created.')
    throw error
  } finally {
    client.release()
  }

  try {
    await sendCounselorInvitation({ email, name: parsed.data.name, organizationName, token })
  } catch (error) {
    request.log.error({ error, invitationId }, 'Counsellor invitation email could not be sent.')
    await pool.query('UPDATE organization_invitations SET revoked_at = now() WHERE id = $1', [invitationId])
    return reply.code(503).send({ error: 'The invitation could not be emailed. Check Gmail sender and App Password settings, then try again.' })
  }
  return reply.code(201).send({ message: `Invitation sent to ${email}.` })
})

app.patch('/v1/team/:memberId', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (!session.organizationId || !['owner', 'admin'].includes(session.role)) {
    return reply.code(403).send({ error: 'Only organization admins can manage the team.' })
  }
  const parsed = z.object({ active: z.boolean() }).safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Choose whether this counsellor account is active.' })
  const { memberId } = request.params as { memberId: string }
  const result = await pool.query(
    `UPDATE users SET active = $3
      WHERE id = $1 AND organization_id = $2 AND role = 'counselor'
      RETURNING id`,
    [memberId, session.organizationId, parsed.data.active],
  )
  if (!result.rowCount) return reply.code(404).send({ error: 'Counsellor account not found.' })
  return reply.send({ ok: true })
})

app.get('/v1/platform/organizations', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (session.role !== 'platform_admin') return reply.code(403).send({ error: 'Platform administrator access is required.' })
  const result = await pool.query<OrganizationDetails>(
    `SELECT o.id, o.name, o.kind, o.city, o.status, o.subscription_plan AS "subscriptionPlan",
            o.created_at AS "createdAt", owner.full_name AS "ownerName", owner.email AS "ownerEmail"
       FROM organizations o
       JOIN LATERAL (
         SELECT full_name, email FROM users WHERE organization_id = o.id AND role = 'owner'
         ORDER BY created_at LIMIT 1
       ) owner ON true
      ORDER BY o.created_at DESC`,
  )
  return reply.send({ organizations: result.rows })
})

app.patch('/v1/platform/organizations/:organizationId/status', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (session.role !== 'platform_admin') return reply.code(403).send({ error: 'Platform administrator access is required.' })
  const parsed = z.object({ status: z.enum(['active', 'suspended']) }).safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Choose a valid organization status.' })
  const { organizationId } = request.params as { organizationId: string }
  const result = await pool.query(
    'UPDATE organizations SET status = $2 WHERE id = $1 RETURNING id',
    [organizationId, parsed.data.status],
  )
  if (!result.rowCount) return reply.code(404).send({ error: 'Organization not found.' })
  return reply.send({ ok: true })
})

app.get('/v1/platform/analytics', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (session.role !== 'platform_admin') return reply.code(403).send({ error: 'Platform administrator access is required.' })
  const [summary, monthlyRevenue] = await Promise.all([
    pool.query<{
      organizations: string
      active_organizations: string
      active_subscriptions: string
      call_attempts: string
      payment_count: string
      collected_revenue_paise: string
      collected_revenue_this_month_paise: string
    }>(
      `SELECT
         (SELECT count(*) FROM organizations) AS organizations,
         (SELECT count(*) FROM organizations WHERE status = 'active') AS active_organizations,
         (SELECT count(*) FROM subscriptions WHERE status = 'active') AS active_subscriptions,
         (SELECT count(*) FROM voice_call_attempts) AS call_attempts,
         (SELECT count(*) FROM billing_payments) AS payment_count,
         (SELECT COALESCE(sum(amount_paise), 0) FROM billing_payments) AS collected_revenue_paise,
         (SELECT COALESCE(sum(amount_paise), 0) FROM billing_payments
           WHERE captured_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')
             AND captured_at < ((date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month') AT TIME ZONE 'Asia/Kolkata')) AS collected_revenue_this_month_paise`,
    ),
    pool.query<{ month: string; amount_paise: string }>(
      `SELECT to_char(months.month, 'YYYY-MM') AS month,
              COALESCE(sum(payments.amount_paise), 0)::text AS amount_paise
         FROM generate_series(
           date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - interval '11 months',
           date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata'),
           interval '1 month'
         ) AS months(month)
         LEFT JOIN billing_payments payments
           ON date_trunc('month', payments.captured_at AT TIME ZONE 'Asia/Kolkata') = months.month
        GROUP BY months.month
        ORDER BY months.month`,
    ),
  ])
  const totals = summary.rows[0]
  return reply.send({
    organizations: Number(totals.organizations),
    activeOrganizations: Number(totals.active_organizations),
    activeSubscriptions: Number(totals.active_subscriptions),
    callAttempts: Number(totals.call_attempts),
    paymentCount: Number(totals.payment_count),
    collectedRevenuePaise: Number(totals.collected_revenue_paise),
    collectedRevenueThisMonthPaise: Number(totals.collected_revenue_this_month_paise),
    monthlyRevenue: monthlyRevenue.rows.map((row) => ({ month: row.month, amountPaise: Number(row.amount_paise) })),
  })
})

app.get('/v1/platform/payments', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (session.role !== 'platform_admin') return reply.code(403).send({ error: 'Platform administrator access is required.' })
  const result = await pool.query<{
    paymentId: string
    organizationName: string
    planId: PlanId
    amountPaise: string
    currency: string
    capturedAt: string
  }>(
    `SELECT payments.provider_payment_id AS "paymentId", organizations.name AS "organizationName",
            subscriptions.plan_id AS "planId", payments.amount_paise::text AS "amountPaise",
            payments.currency, payments.captured_at AS "capturedAt"
       FROM billing_payments payments
       JOIN organizations ON organizations.id = payments.organization_id
       JOIN subscriptions ON subscriptions.id = payments.subscription_id
      ORDER BY payments.captured_at DESC
      LIMIT 200`,
  )
  return reply.send({
    payments: result.rows.map((payment) => ({ ...payment, amountPaise: Number(payment.amountPaise) })),
  })
})

app.get('/v1/workspaces/:organizationId', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  const { organizationId } = request.params as { organizationId: string }
  if (!requireOrganizationAccess(session, organizationId)) {
    return reply.code(403).send({ error: 'You do not have access to this workspace.' })
  }
  const result = await pool.query('SELECT data FROM workspaces WHERE organization_id = $1', [organizationId])
  if (!result.rowCount) return reply.code(404).send({ error: 'Workspace not found.' })
  if (session.role !== 'counselor') return reply.send({ workspace: result.rows[0].data })
  const data = result.rows[0].data as Record<string, unknown>
  const objectRows = (key: string) => Array.isArray(data[key])
    ? (data[key] as unknown[]).filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    : []
  const leads = objectRows('leads').filter((lead) => lead.assignedCounselor === session.name)
  const leadIds = new Set(leads.map((lead) => lead.id))
  const workspace = {
    leads,
    calls: objectRows('calls').filter((call) => leadIds.has(call.leadId)),
    appointments: objectRows('appointments').filter((appointment) => appointment.counselor === session.name),
    campaigns: [],
    knowledge: data.knowledge ?? [],
    compliance: {},
  }
  return reply.send({ workspace })
})

app.put('/v1/workspaces/:organizationId', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  const { organizationId } = request.params as { organizationId: string }
  if (!requireOrganizationAccess(session, organizationId) || !['owner', 'admin', 'platform_admin'].includes(session.role)) {
    return reply.code(403).send({ error: 'You cannot update this workspace.' })
  }
  if (typeof request.body !== 'object' || request.body === null || Array.isArray(request.body)) {
    return reply.code(400).send({ error: 'Workspace data must be a JSON object.' })
  }
  const result = await pool.query(
    `INSERT INTO workspaces (organization_id, data, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (organization_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
     RETURNING updated_at`,
    [organizationId, JSON.stringify(request.body)],
  )
  return reply.send({ updatedAt: result.rows[0].updated_at })
})

app.post('/v1/billing/subscription', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (!session.organizationId || !['owner', 'admin'].includes(session.role)) {
    return reply.code(403).send({ error: 'Only organization admins can manage a subscription.' })
  }
  const parsed = z.object({ planId: z.enum(['pilot', 'standard', 'professional', 'enterprise']) }).safeParse(request.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Choose a valid subscription plan.' })
  if (parsed.data.planId === 'enterprise') {
    return reply.code(409).send({ error: 'Enterprise requires a negotiated quote. Contact sales to continue.' })
  }
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET || !getRazorpayPlanId(parsed.data.planId)) {
    return reply.code(503).send({ error: 'Billing is not configured yet. Contact the administrator.' })
  }
  const existing = await pool.query<{ provider_subscription_id: string; checkout_url: string | null; status: string }>(
    `SELECT provider_subscription_id, checkout_url, status
       FROM subscriptions
      WHERE organization_id = $1 AND status IN ('pending', 'active')
      ORDER BY created_at DESC LIMIT 1`,
    [session.organizationId],
  )
  if (existing.rowCount) {
    const subscription = existing.rows[0]
    if (subscription.status === 'active') {
      return reply.code(409).send({ error: 'This organization already has an active subscription.' })
    }
    if (subscription.checkout_url) {
      return reply.send({ subscriptionId: subscription.provider_subscription_id, shortUrl: subscription.checkout_url })
    }
    return reply.code(409).send({ error: 'A subscription is already pending. Contact support to continue checkout.' })
  }
  const subscription = await createRazorpaySubscription(parsed.data.planId, session.organizationId, session.email)
  if (!subscription) return reply.code(503).send({ error: 'Enterprise billing requires a custom quote.' })

  await pool.query(
    `INSERT INTO subscriptions (organization_id, plan_id, provider_subscription_id, checkout_url, status)
     VALUES ($1, $2, $3, $4, 'pending')`,
    [session.organizationId, parsed.data.planId, subscription.id, subscription.shortUrl],
  )
  return reply.code(201).send({ subscriptionId: subscription.id, shortUrl: subscription.shortUrl })
})

app.get('/v1/billing/usage', async (request, reply) => {
  const session = requireSession(request, reply)
  if (!session) return
  if (!session.organizationId) return reply.code(400).send({ error: 'Select an organization first.' })
  const result = await pool.query<{
    subscription_plan: PlanId | null
    used_seconds: string
    subscription_status: string | null
  }>(
    `SELECT o.subscription_plan,
            COALESCE((SELECT sum(duration_seconds) FROM voice_call_attempts c
              WHERE c.organization_id = o.id
                AND c.created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')
                AND c.created_at < ((date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') + interval '1 month') AT TIME ZONE 'Asia/Kolkata')), 0)::text AS used_seconds,
            s.status AS subscription_status
       FROM organizations o
       LEFT JOIN LATERAL (
         SELECT status FROM subscriptions WHERE organization_id = o.id
         ORDER BY created_at DESC LIMIT 1
       ) s ON true
      WHERE o.id = $1`,
    [session.organizationId],
  )
  const usage = result.rows[0]
  if (!usage) return reply.code(404).send({ error: 'Organization not found.' })
  const plan = plans.find((item) => item.id === usage.subscription_plan)
  const minutesUsed = Math.ceil(Number(usage.used_seconds) / 60)
  const minutesIncluded = plan?.includedMinutes ?? null
  const overageMinutes = minutesIncluded === null ? 0 : Math.max(0, minutesUsed - minutesIncluded)
  return reply.send({
    period: new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }),
    plan: plan ?? null,
    subscriptionStatus: usage.subscription_status,
    minutesUsed,
    overageMinutes,
    estimatedOveragePaise: plan?.overagePaisePerMinute === null || plan?.overagePaisePerMinute === undefined
      ? null
      : overageMinutes * plan.overagePaisePerMinute,
  })
})

app.post('/v1/webhooks/razorpay', async (request, reply) => {
  const signature = request.headers['x-razorpay-signature']
  const eventId = request.headers['x-razorpay-event-id']
  if (typeof signature !== 'string' || typeof eventId !== 'string' || !config.RAZORPAY_WEBHOOK_SECRET || !request.rawBody) {
    return reply.code(400).send({ error: 'Required webhook headers or configuration are missing.' })
  }
  if (!verifyHmac(request.rawBody, signature, config.RAZORPAY_WEBHOOK_SECRET)) {
    return reply.code(401).send({ error: 'Webhook signature is invalid.' })
  }
  const payload = request.body as {
    event?: string
    payload?: {
      subscription?: { entity?: { id?: string; status?: string } }
      payment?: { entity?: unknown }
    }
  }
  const providerSubscriptionId = payload.payload?.subscription?.entity?.id
  const status = payload.payload?.subscription?.entity?.status
  if (!payload.event || !providerSubscriptionId) return reply.code(400).send({ error: 'Webhook payload is missing subscription details.' })
  const capturedPayment = payload.event === 'subscription.charged'
    ? parseCapturedSubscriptionPayment(payload.payload?.payment?.entity)
    : null
  if (payload.event === 'subscription.charged' && !capturedPayment) {
    return reply.code(400).send({ error: 'The subscription charge webhook is missing captured payment details.' })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const inserted = await client.query(
      `INSERT INTO billing_webhook_events (provider_event_id, event_type) VALUES ($1, $2)
       ON CONFLICT (provider_event_id) DO NOTHING RETURNING provider_event_id`,
      [eventId, payload.event],
    )
    if (!inserted.rowCount) {
      await client.query('COMMIT')
      return reply.send({ received: true, duplicate: true })
    }
    const subscriptionStatus = status === 'active' || payload.event === 'subscription.activated' || payload.event === 'subscription.charged'
      ? 'active'
      : status === 'cancelled' || payload.event === 'subscription.cancelled'
        ? 'cancelled'
        : status === 'halted' || payload.event === 'subscription.halted'
          ? 'halted'
          : null
    if (subscriptionStatus) {
      const updated = await client.query<{ organization_id: string; plan_id: PlanId }>(
        `UPDATE subscriptions SET status = $2, updated_at = now()
          WHERE provider_subscription_id = $1
          RETURNING organization_id, plan_id`,
        [providerSubscriptionId, subscriptionStatus],
      )
      if (updated.rowCount && subscriptionStatus === 'active') {
        await client.query('UPDATE organizations SET subscription_plan = $2 WHERE id = $1', [
          updated.rows[0].organization_id,
          updated.rows[0].plan_id,
        ])
      } else if (updated.rowCount) {
        await client.query(
          'UPDATE organizations SET subscription_plan = NULL WHERE id = $1 AND subscription_plan = $2',
          [updated.rows[0].organization_id, updated.rows[0].plan_id],
        )
      }
    }
    if (capturedPayment) {
      await client.query(
        `INSERT INTO billing_payments (
           provider_payment_id, subscription_id, organization_id, amount_paise, currency, captured_at
         )
         SELECT $2, id, organization_id, $3, $4, to_timestamp($5)
           FROM subscriptions
          WHERE provider_subscription_id = $1
         ON CONFLICT (provider_payment_id) DO NOTHING`,
        [
          providerSubscriptionId,
          capturedPayment.id,
          capturedPayment.amountPaise,
          capturedPayment.currency,
          capturedPayment.capturedAtSeconds,
        ],
      )
    }
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK')
    request.log.error({ error }, 'Razorpay webhook processing failed.')
    throw error
  } finally {
    client.release()
  }
  return reply.send({ received: true })
})

await registerCollegeRoutes(app)
await registerCampaignRoutes(app)
await registerStudentRoutes(app)
await registerScheduleRoutes(app)
await registerAnalyticsRoutes(app)
await registerExportRoutes(app)
await registerIntegrationRoutes(app)
await registerFollowUpRoutes(app)
await registerSystemRoutes(app)
await registerRecordingRoutes(app)
await registerImportRoutes(app)
await registerReassignmentRoutes(app)
await registerWhatsAppTemplateRoutes(app)

app.setErrorHandler((error, request, reply) => {
  request.log.error({ err: error }, 'API request failed.')
  return reply.code(500).send({ error: 'The request could not be completed.' })
})

await redis.connect()
await app.listen({ port: config.PORT, host: '0.0.0.0' })
startScheduler(pool, app.log)

const shutdown = async () => {
  await app.close()
  await pool.end()
  await redis.quit()
}
process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())
