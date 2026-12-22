/**
 * Dev-only QA fixtures for multi-tenant and role checks.
 *
 * These records use reserved `.test` email addresses and synthetic phone
 * numbers. Nothing here may be run against production. `seedQaFixtures`
 * replaces only the two fixture organizations (identified by fixed UUIDs) and
 * leaves every other organization untouched.
 */
import type { Pool, PoolClient } from 'pg'
import { hashPassword } from '../password.js'

export const defaultQaFixturePassword = 'VilasatQa!2026'

export type QaRole = 'owner' | 'admission_manager' | 'counselor'

export interface QaUserFixture {
  id: string
  organizationId: string
  fullName: string
  email: string
  role: QaRole
}

export interface QaStudentFixture {
  id: string
  organizationId: string
  fullName: string
  phone: string
  email: string
  city: string
  status: 'New' | 'Eligible'
  consent: boolean
  assignedCounselorId: string | null
  preferredCourse: string
}

export interface QaOrganizationFixture {
  id: string
  name: string
  kind: 'College' | 'Consultancy'
  city: string
  subscriptionPlan: 'pilot' | 'standard'
  users: QaUserFixture[]
  college: { id: string; name: string; shortName: string; city: string }
  course: { id: string; name: string; specialization: string; degreeLevel: string; durationYears: number }
  students: QaStudentFixture[]
  preference: { id: string; studentId: string }
}

const alphaOrgId = '10000000-0000-4000-8000-000000000001'
const betaOrgId = '20000000-0000-4000-8000-000000000002'

export const qaFixtures: QaOrganizationFixture[] = [
  {
    id: alphaOrgId,
    name: 'Vilasat QA Alpha College',
    kind: 'College',
    city: 'Hyderabad',
    subscriptionPlan: 'pilot',
    users: [
      {
        id: '10000000-0000-4000-8000-000000000101',
        organizationId: alphaOrgId,
        fullName: 'QA Alpha Owner',
        email: 'qa.owner.alpha@vilasat.test',
        role: 'owner',
      },
      {
        id: '10000000-0000-4000-8000-000000000102',
        organizationId: alphaOrgId,
        fullName: 'QA Alpha Manager',
        email: 'qa.manager.alpha@vilasat.test',
        role: 'admission_manager',
      },
      {
        id: '10000000-0000-4000-8000-000000000103',
        organizationId: alphaOrgId,
        fullName: 'QA Alpha Counsellor',
        email: 'qa.counsellor.alpha@vilasat.test',
        role: 'counselor',
      },
    ],
    college: {
      id: '10000000-0000-4000-8000-000000000201',
      name: 'QA Alpha Institute of Technology',
      shortName: 'QA AIT',
      city: 'Hyderabad',
    },
    course: {
      id: '10000000-0000-4000-8000-000000000211',
      name: 'B.Tech Computer Science',
      specialization: 'CSE',
      degreeLevel: 'Undergraduate',
      durationYears: 4,
    },
    students: [
      {
        id: '10000000-0000-4000-8000-000000000301',
        organizationId: alphaOrgId,
        fullName: 'QA Alpha Assigned Student',
        phone: '9000000001',
        email: 'qa.student.assigned.alpha@vilasat.test',
        city: 'Hyderabad',
        status: 'Eligible',
        consent: true,
        assignedCounselorId: '10000000-0000-4000-8000-000000000103',
        preferredCourse: 'B.Tech Computer Science',
      },
      {
        id: '10000000-0000-4000-8000-000000000302',
        organizationId: alphaOrgId,
        fullName: 'QA Alpha Unassigned Student',
        phone: '9000000002',
        email: 'qa.student.unassigned.alpha@vilasat.test',
        city: 'Hyderabad',
        status: 'New',
        consent: false,
        assignedCounselorId: null,
        preferredCourse: 'B.Tech Computer Science',
      },
    ],
    preference: { id: '10000000-0000-4000-8000-000000000401', studentId: '10000000-0000-4000-8000-000000000301' },
  },
  {
    id: betaOrgId,
    name: 'Vilasat QA Beta Consultancy',
    kind: 'Consultancy',
    city: 'Bengaluru',
    subscriptionPlan: 'standard',
    users: [
      {
        id: '20000000-0000-4000-8000-000000000101',
        organizationId: betaOrgId,
        fullName: 'QA Beta Owner',
        email: 'qa.owner.beta@vilasat.test',
        role: 'owner',
      },
      {
        id: '20000000-0000-4000-8000-000000000102',
        organizationId: betaOrgId,
        fullName: 'QA Beta Manager',
        email: 'qa.manager.beta@vilasat.test',
        role: 'admission_manager',
      },
      {
        id: '20000000-0000-4000-8000-000000000103',
        organizationId: betaOrgId,
        fullName: 'QA Beta Counsellor',
        email: 'qa.counsellor.beta@vilasat.test',
        role: 'counselor',
      },
    ],
    college: {
      id: '20000000-0000-4000-8000-000000000201',
      name: 'QA Beta Business School',
      shortName: 'QA BBS',
      city: 'Bengaluru',
    },
    course: {
      id: '20000000-0000-4000-8000-000000000211',
      name: 'Master of Business Administration',
      specialization: 'Finance',
      degreeLevel: 'Postgraduate',
      durationYears: 2,
    },
    students: [
      {
        id: '20000000-0000-4000-8000-000000000301',
        organizationId: betaOrgId,
        fullName: 'QA Beta Assigned Student',
        phone: '9000000003',
        email: 'qa.student.assigned.beta@vilasat.test',
        city: 'Bengaluru',
        status: 'Eligible',
        consent: true,
        assignedCounselorId: '20000000-0000-4000-8000-000000000103',
        preferredCourse: 'Master of Business Administration',
      },
      {
        id: '20000000-0000-4000-8000-000000000302',
        organizationId: betaOrgId,
        fullName: 'QA Beta Unassigned Student',
        phone: '9000000004',
        email: 'qa.student.unassigned.beta@vilasat.test',
        city: 'Bengaluru',
        status: 'New',
        consent: false,
        assignedCounselorId: null,
        preferredCourse: 'Master of Business Administration',
      },
    ],
    preference: { id: '20000000-0000-4000-8000-000000000401', studentId: '20000000-0000-4000-8000-000000000301' },
  },
]

export interface QaSeedSummary {
  organizations: number
  users: number
  colleges: number
  courses: number
  students: number
}

function userByRole(org: QaOrganizationFixture, role: QaRole): QaUserFixture {
  const user = org.users.find((item) => item.role === role)
  if (!user) throw new Error(`Missing ${role} fixture for ${org.name}.`)
  return user
}

async function insertOrganization(client: PoolClient, org: QaOrganizationFixture, passwordHash: string): Promise<number> {
  const owner = userByRole(org, 'owner')
  await client.query(
    `INSERT INTO organizations (id, name, kind, city, status, subscription_plan)
     VALUES ($1,$2,$3,$4,'active',$5)`,
    [org.id, org.name, org.kind, org.city, org.subscriptionPlan],
  )
  for (const user of org.users) {
    await client.query(
      `INSERT INTO users (id, organization_id, full_name, email, password_hash, role, active)
       VALUES ($1,$2,$3,$4,$5,$6,true)`,
      [user.id, user.organizationId, user.fullName, user.email, passwordHash, user.role],
    )
  }
  await client.query(
    `INSERT INTO workspaces (organization_id, data) VALUES ($1, $2::jsonb)`,
    [org.id, JSON.stringify({ leads: [] })],
  )
  // QA orgs use full_access so automated checks do not depend on the time of
  // day. Outside-hours enforcement is covered separately by unit tests.
  await client.query(
    `INSERT INTO organization_settings (organization_id, outside_hours_policy)
     VALUES ($1, 'full_access')`,
    [org.id],
  )
  await client.query(
    `INSERT INTO colleges (id, organization_id, name, short_name, city, state, contact_email, description, created_by)
     VALUES ($1,$2,$3,$4,$5,'QA',$6,$7,$8)`,
    [
      org.college.id, org.id, org.college.name, org.college.shortName, org.college.city,
      `qa.${org.id.slice(0, 1)}.college@vilasat.test`, 'Dev-only QA fixture college (synthetic data).', owner.id,
    ],
  )
  await client.query(
    `INSERT INTO college_courses (id, organization_id, college_id, name, specialization, degree_level,
                                  duration_years, tuition_fee_paise, created_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now(),now())`,
    [
      org.course.id, org.id, org.college.id, org.course.name, org.course.specialization,
      org.course.degreeLevel, org.course.durationYears, 10000000,
    ],
  )
  for (const student of org.students) {
    await client.query(
      `INSERT INTO students (id, organization_id, full_name, phone, email, city, source, status,
                             follow_up_status, consent, consent_source, consent_recorded_at,
                             assigned_counselor_id, preferred_course, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,'qa_fixture',$7,'none',$8,$9,$10,$11,$12,$13)`,
      [
        student.id, student.organizationId, student.fullName, student.phone, student.email, student.city,
        student.status, student.consent, student.consent ? 'QA fixture consent' : null,
        student.consent ? new Date() : null, student.assignedCounselorId, student.preferredCourse, owner.id,
      ],
    )
    if (student.assignedCounselorId) {
      await client.query(
        `INSERT INTO counsellor_assignments (organization_id, student_id, counsellor_id, assigned_by, assignment_type, reason)
         VALUES ($1,$2,$3,$4,'manual','QA fixture')`,
        [org.id, student.id, student.assignedCounselorId, owner.id],
      )
    }
  }
  await client.query(
    `INSERT INTO student_college_preferences (id, organization_id, student_id, college_id, course_id,
                                              priority, interest_level, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,1,'high','QA fixture preference',$6)`,
    [org.preference.id, org.id, org.preference.studentId, org.college.id, org.course.id, owner.id],
  )
  return org.users.length
}

export async function seedQaFixtures(pool: Pool, password: string): Promise<QaSeedSummary> {
  if (password.length < 8 || password.length > 128) {
    throw new Error('QA fixture password must be 8-128 characters.')
  }
  const passwordHash = await hashPassword(password)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    // Fixed fixture UUIDs make the seed idempotent; cascade removes only the
    // previous fixture rows and nothing from real organizations.
    await client.query(
      'DELETE FROM organizations WHERE id = ANY($1::uuid[])',
      [qaFixtures.map((org) => org.id)],
    )
    let users = 0
    for (const org of qaFixtures) {
      users += await insertOrganization(client, org, passwordHash)
    }
    await client.query('COMMIT')
    return {
      organizations: qaFixtures.length,
      users,
      colleges: qaFixtures.length,
      courses: qaFixtures.length,
      students: qaFixtures.reduce((total, org) => total + org.students.length, 0),
    }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
