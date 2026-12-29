import type { Page } from '@playwright/test'

export type MockRole = 'owner' | 'admission_manager' | 'counselor' | 'platform_admin'

export interface MockUserAccount {
  email: string
  password: string
  role: MockRole
  organizationId: string | null
  name: string
}

export interface MockOrgRecord {
  id: string
  name: string
  kind: 'College' | 'Consultancy' | 'School'
  city: string
  status: 'active' | 'suspended'
  createdAt: string
  ownerName: string
  ownerEmail: string
}

export interface MockStudentRecord {
  id: string
  studentCode: string
  fullName: string
  phone: string
  email: string
  city: string
  educationLevel: string
  preferredCourse: string
  preferredCollege: string
  preferredCity: string
  status: string
  counsellorId: string | null
  counsellorName: string | null
  consent: boolean
  createdAt: string
}

export const API_ORIGIN = 'http://127.0.0.1:8080'

export const QA_ACCOUNTS: Record<string, MockUserAccount> = {
  'owner@alpha.edu': {
    email: 'owner@alpha.edu',
    password: 'Password123!',
    role: 'owner',
    organizationId: 'org-alpha',
    name: 'Ananya Sharma',
  },
  'manager@alpha.edu': {
    email: 'manager@alpha.edu',
    password: 'Password123!',
    role: 'admission_manager',
    organizationId: 'org-alpha',
    name: 'Vikram Nair',
  },
  'counsellor@alpha.edu': {
    email: 'counsellor@alpha.edu',
    password: 'Password123!',
    role: 'counselor',
    organizationId: 'org-alpha',
    name: 'Priya Nair',
  },
  'owner@beta.edu': {
    email: 'owner@beta.edu',
    password: 'Password123!',
    role: 'owner',
    organizationId: 'org-beta',
    name: 'Sonia Kapoor',
  },
  'superadmin@vilasat.ai': {
    email: 'superadmin@vilasat.ai',
    password: 'Password123!',
    role: 'platform_admin',
    organizationId: null,
    name: 'Platform Admin',
  },
}

const ORGS: Record<string, MockOrgRecord> = {
  'org-alpha': {
    id: 'org-alpha',
    name: 'Alpha Institute of Technology',
    kind: 'College',
    city: 'Bengaluru',
    status: 'active',
    createdAt: '2026-10-01T00:00:00.000Z',
    ownerName: 'Ananya Sharma',
    ownerEmail: 'owner@alpha.edu',
  },
  'org-beta': {
    id: 'org-beta',
    name: 'Beta Medical Academy',
    kind: 'College',
    city: 'Hyderabad',
    status: 'active',
    createdAt: '2026-10-05T00:00:00.000Z',
    ownerName: 'Sonia Kapoor',
    ownerEmail: 'owner@beta.edu',
  },
}

function buildAlphaStudents(): MockStudentRecord[] {
  const courses = ['B.Tech CSE', 'MBA', 'BCA AI', 'B.Tech ECE']
  const cities = ['Bengaluru', 'Mysuru', 'Chennai', 'Pune']
  const statuses = ['Interested', 'New', 'Contacted', 'Follow-up']
  return Array.from({ length: 24 }, (_, idx) => {
    const num = idx + 1
    const cName = num % 2 === 1 ? 'Priya Nair' : 'Kiran Rao'
    const cId = num % 2 === 1 ? 'c-alpha-1' : 'c-alpha-2'
    return {
      id: `stu-alpha-${num}`,
      studentCode: `ALP-${String(num).padStart(3, '0')}`,
      fullName: `Alpha Student ${String(num).padStart(2, '0')}`,
      phone: `+91 9800000${String(num).padStart(3, '0')}`,
      email: `alpha${num}@example.edu`,
      city: cities[idx % cities.length],
      educationLevel: '12th Grade · 88%',
      preferredCourse: courses[idx % courses.length],
      preferredCollege: 'Alpha Institute Main Campus',
      preferredCity: cities[idx % cities.length],
      status: statuses[idx % statuses.length],
      counsellorId: cId,
      counsellorName: cName,
      consent: true,
      createdAt: `2026-12-${String((idx % 20) + 1).padStart(2, '0')}T10:00:00.000Z`,
    }
  })
}

const ALPHA_STUDENTS = buildAlphaStudents()

const BETA_STUDENTS: MockStudentRecord[] = [
  {
    id: 'stu-beta-1',
    studentCode: 'BET-001',
    fullName: 'Zoya Beta Candidate',
    phone: '+91 9911110001',
    email: 'zoya.beta@example.edu',
    city: 'Hyderabad',
    educationLevel: 'B.Sc · 84%',
    preferredCourse: 'MBBS',
    preferredCollege: 'Beta Medical Teaching Hospital',
    preferredCity: 'Hyderabad',
    status: 'Interested',
    counsellorId: 'c-beta-1',
    counsellorName: 'Meera Iyer',
    consent: true,
    createdAt: '2026-12-10T09:00:00.000Z',
  },
  {
    id: 'stu-beta-2',
    studentCode: 'BET-002',
    fullName: 'Rohan Beta Applicant',
    phone: '+91 9911110002',
    email: 'rohan.beta@example.edu',
    city: 'Warangal',
    educationLevel: '12th BiPC · 91%',
    preferredCourse: 'BDS',
    preferredCollege: 'Beta Dental Institute',
    preferredCity: 'Hyderabad',
    status: 'New',
    counsellorId: 'c-beta-1',
    counsellorName: 'Meera Iyer',
    consent: true,
    createdAt: '2026-12-12T11:30:00.000Z',
  },
]

export interface MockApiOptions {
  initialUserEmail?: string | null
  forceMeRole?: MockRole
  studentExportBatchSize?: number
}

export async function installMockApi(page: Page, options: MockApiOptions = {}) {
  let currentEmail: string | null = options.initialUserEmail ?? null
  let pendingRegistration: { name: string; kind: 'College' | 'Consultancy' | 'School'; city: string; ownerName: string; ownerEmail: string } | null = null
  const customOrgs: Record<string, MockOrgRecord> = { ...ORGS }
  const customAccounts: Record<string, MockUserAccount> = { ...QA_ACCOUNTS }
  const exportBatchSize = options.studentExportBatchSize ?? 10

  const getCurrentAccount = (): MockUserAccount | null => {
    if (!currentEmail) return null
    return customAccounts[currentEmail] ?? null
  }

  await page.route(`${API_ORIGIN}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()

    // Registration feature-flag check
    if (path === '/v1/auth/registration-status' && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: false }),
      })
    }

    // Notifications bell
    if (path.startsWith('/v1/notifications') && method === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ notifications: [], unreadCount: 0 }),
      })
    }

    // Auth restore
    if (path === '/v1/auth/me' && method === 'GET') {
      if (options.forceMeRole === 'platform_admin') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            session: {
              role: 'platform_admin',
              organizationId: null,
              name: 'Platform Admin',
              email: 'superadmin@vilasat.ai',
            },
            organization: null,
          }),
        })
      }
      const account = getCurrentAccount()
      if (!account) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Not authenticated' }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session: {
            role: account.role,
            organizationId: account.organizationId,
            name: account.name,
            email: account.email,
          },
          organization: account.organizationId ? customOrgs[account.organizationId] ?? null : null,
        }),
      })
    }

    // Login
    if (path === '/v1/auth/login' && method === 'POST') {
      const body = JSON.parse(req.postData() || '{}') as { email?: string; password?: string }
      const email = String(body.email ?? '').trim().toLowerCase()
      const password = String(body.password ?? '')
      const account = customAccounts[email]
      if (!account || account.password !== password) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Invalid email or password.' }),
        })
      }
      if (account.role !== 'platform_admin') {
        currentEmail = account.email
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session: {
            role: account.role,
            organizationId: account.organizationId,
            name: account.name,
            email: account.email,
          },
          organization: account.organizationId ? customOrgs[account.organizationId] ?? null : null,
        }),
      })
    }

    // Logout
    if (path === '/v1/auth/logout' && method === 'POST') {
      currentEmail = null
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      })
    }

    // Registration + OTP verification
    if (path === '/v1/auth/register' && method === 'POST') {
      const body = JSON.parse(req.postData() || '{}') as {
        name?: string
        kind?: 'College' | 'Consultancy' | 'School'
        city?: string
        ownerName?: string
        ownerEmail?: string
      }
      const ownerEmail = String(body.ownerEmail ?? '').trim().toLowerCase()
      pendingRegistration = {
        name: String(body.name ?? 'New Org'),
        kind: body.kind ?? 'College',
        city: String(body.city ?? 'Bengaluru'),
        ownerName: String(body.ownerName ?? 'Owner'),
        ownerEmail,
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ message: `Verification code sent to ${ownerEmail}.` }),
      })
    }

    if (path === '/v1/auth/verify-registration' && method === 'POST') {
      const body = JSON.parse(req.postData() || '{}') as { email?: string; code?: string }
      if (!pendingRegistration || body.code !== '123456') {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Invalid verification code.' }),
        })
      }
      const orgId = 'org-registered'
      customOrgs[orgId] = {
        id: orgId,
        name: pendingRegistration.name,
        kind: pendingRegistration.kind,
        city: pendingRegistration.city,
        status: 'active',
        createdAt: '2026-12-28T00:00:00.000Z',
        ownerName: pendingRegistration.ownerName,
        ownerEmail: pendingRegistration.ownerEmail,
      }
      customAccounts[pendingRegistration.ownerEmail] = {
        email: pendingRegistration.ownerEmail,
        password: 'Password123!',
        role: 'owner',
        organizationId: orgId,
        name: pendingRegistration.ownerName,
      }
      currentEmail = pendingRegistration.ownerEmail
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          session: {
            role: 'owner',
            organizationId: orgId,
            name: pendingRegistration.ownerName,
            email: pendingRegistration.ownerEmail,
          },
          organization: customOrgs[orgId],
        }),
      })
    }

    const activeAccount = getCurrentAccount()
    const orgId = activeAccount?.organizationId ?? 'org-alpha'
    const isBeta = orgId === 'org-beta'
    const orgStudents = isBeta ? BETA_STUDENTS : orgId === 'org-registered' ? [] : ALPHA_STUDENTS

    // Workspace snapshot
    if (path.startsWith('/v1/workspaces/')) {
      if (method === 'PUT') {
        if (!['owner', 'admin'].includes(activeAccount?.role ?? '')) {
          return route.fulfill({
            status: 403,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Forbidden' }),
          })
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) })
      }
      const requestedOrgId = decodeURIComponent(path.replace('/v1/workspaces/', ''))
      const betaMode = requestedOrgId === 'org-beta'
      const workspaceLead = betaMode
        ? {
            id: 'l-beta-1',
            name: 'Zoya Beta Candidate',
            phone: '+91 9911110001',
            assignedCounselor: 'Meera Iyer',
            course: 'MBBS',
            source: 'Website form',
            status: 'Interested',
            consent: true,
            language: 'English',
            city: 'Hyderabad',
            created: '2026-12-10',
          }
        : {
            id: 'l-alpha-1',
            name: 'Alpha Student 01',
            phone: '+91 9800000001',
            assignedCounselor: 'Priya Nair',
            course: 'B.Tech CSE',
            source: 'Meta Ads',
            status: 'Interested',
            consent: true,
            language: 'English',
            city: 'Bengaluru',
            created: '2026-12-10',
          }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          workspace: {
            leads: requestedOrgId === 'org-registered' ? [] : [workspaceLead],
            calls: [],
            appointments: [],
            campaigns: [
              {
                id: `${requestedOrgId}-camp-1`,
                name: betaMode ? 'Beta Medical Intake 2026' : 'Alpha Engineering Drive 2026',
                status: 'Active',
                totalLeads: betaMode ? 40 : 120,
                calls: betaMode ? 24 : 88,
                connected: betaMode ? 18 : 64,
                appointments: betaMode ? 8 : 22,
                language: 'English',
                window: '10:00–19:00 IST',
                updatedAt: '2026-12-20T10:00:00.000Z',
              },
            ],
            knowledge: [],
            compliance: {
              consentRequired: true,
              dndEnabled: true,
              callingWindow: true,
              killSwitch: false,
              recordingDisclosure: true,
            },
          },
        }),
      })
    }

    if (path === '/v1/team') {
      if (!['owner', 'admin'].includes(activeAccount?.role ?? '')) {
        return route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Forbidden' }),
        })
      }
      const members = isBeta
        ? [{ id: 'c-beta-1', organizationId: 'org-beta', name: 'Meera Iyer', email: 'meera@beta.edu', active: true, created: '2026-10-05' }]
        : [
            { id: 'c-alpha-1', organizationId: 'org-alpha', name: 'Priya Nair', email: 'counsellor@alpha.edu', active: true, created: '2026-10-01' },
            { id: 'c-alpha-2', organizationId: 'org-alpha', name: 'Kiran Rao', email: 'kiran@alpha.edu', active: true, created: '2026-10-01' },
          ]
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ members, invitations: [] }) })
    }

    if (path === '/v1/assignable-counsellors') {
      const counsellors = isBeta
        ? [{ id: 'c-beta-1', fullName: 'Meera Iyer', email: 'meera@beta.edu' }]
        : [
            { id: 'c-alpha-1', fullName: 'Priya Nair', email: 'counsellor@alpha.edu' },
            { id: 'c-alpha-2', fullName: 'Kiran Rao', email: 'kiran@alpha.edu' },
          ]
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ counsellors }) })
    }

    if (path === '/v1/colleges') {
      const colleges = isBeta
        ? [
            {
              id: 'col-beta-1',
              name: 'Beta Medical College',
              shortName: 'BMC',
              description: 'Medical and allied health sciences campus.',
              city: 'Hyderabad',
              state: 'Telangana',
              address: 'Banjara Hills, Hyderabad',
              contactPhone: '+91 90000 22001',
              contactEmail: 'admissions@betamed.edu',
              website: 'https://betamed.edu',
              status: 'active',
              courseCount: 1,
              createdAt: '2026-10-05T00:00:00.000Z',
            },
          ]
        : [
            {
              id: 'col-alpha-1',
              name: 'Alpha Tech College',
              shortName: 'ATC',
              description: 'Engineering, computing, and management institute.',
              city: 'Bengaluru',
              state: 'Karnataka',
              address: 'Electronic City Phase 1, Bengaluru',
              contactPhone: '+91 90000 11001',
              contactEmail: 'admissions@alphatech.edu',
              website: 'https://alphatech.edu',
              status: 'active',
              courseCount: 2,
              createdAt: '2026-10-01T00:00:00.000Z',
            },
            {
              id: 'col-alpha-2',
              name: 'Alpha School of Management',
              shortName: 'ASM',
              description: 'Postgraduate management programs.',
              city: 'Mysuru',
              state: 'Karnataka',
              address: 'Hebbal Industrial Estate, Mysuru',
              contactPhone: '+91 90000 11002',
              contactEmail: 'mba@alphatech.edu',
              website: 'https://asm.alphatech.edu',
              status: 'inactive',
              courseCount: 1,
              createdAt: '2026-10-02T00:00:00.000Z',
            },
          ]
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ colleges }) })
    }

    if (path.startsWith('/v1/colleges/')) {
      const colId = path.replace('/v1/colleges/', '')
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          college: {
            id: colId,
            name: colId === 'col-beta-1' ? 'Beta Medical College' : 'Alpha Tech College',
            shortName: colId === 'col-beta-1' ? 'BMC' : 'ATC',
            description: 'Accredited degree programs.',
            city: colId === 'col-beta-1' ? 'Hyderabad' : 'Bengaluru',
            state: colId === 'col-beta-1' ? 'Telangana' : 'Karnataka',
            address: 'Main Campus Road',
            contactPhone: '+91 90000 11001',
            contactEmail: 'admissions@alphatech.edu',
            website: 'https://alphatech.edu',
            status: 'active',
            createdAt: '2026-10-01T00:00:00.000Z',
          },
          courses: [
            {
              id: 'crs-1',
              name: 'B.Tech',
              specialization: 'Computer Science',
              degreeLevel: 'Undergraduate',
              durationYears: 4,
              eligibility: '10+2 PCM 60%',
              entranceExam: 'KCET / JEE Main',
              admissionProcess: 'Counselling + Document Verification',
              tuitionFeePaise: 18000000,
              status: 'active',
            },
          ],
          campaigns: [],
        }),
      })
    }

    if (path === '/v1/integrations/status') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ adapters: { whatsapp: { configured: false, mode: 'demo' } }, providers: {} }),
      })
    }

    if (path === '/v1/integrations') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ integrations: [] }) })
    }

    if (path === '/v1/students/export' && method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const statusParam = url.searchParams.get('status') ?? 'all'
      const courseParam = url.searchParams.get('course') ?? 'all'
      const cityParam = url.searchParams.get('city') ?? 'all'
      const counselorParam = url.searchParams.get('counselorId') ?? url.searchParams.get('counsellorId') ?? 'all'
      const idsParam = (url.searchParams.get('ids') ?? '').split(',').map((id) => id.trim()).filter(Boolean)

      let filtered = [...orgStudents]
      if (activeAccount?.role === 'counselor') {
        filtered = filtered.filter((s) => s.counsellorName === activeAccount.name)
      }
      if (idsParam.length > 0) {
        const idSet = new Set(idsParam)
        filtered = filtered.filter((s) => idSet.has(s.id))
      } else {
        if (q) {
          filtered = filtered.filter((s) =>
            `${s.fullName} ${s.phone} ${s.email} ${s.counsellorName ?? ''}`.toLowerCase().includes(q),
          )
        }
        if (statusParam && statusParam !== 'all') {
          filtered = filtered.filter((s) => s.status.toLowerCase() === statusParam.toLowerCase())
        }
        if (courseParam && courseParam !== 'all') {
          filtered = filtered.filter((s) => s.preferredCourse === courseParam)
        }
        if (cityParam && cityParam !== 'all') {
          filtered = filtered.filter((s) => s.city === cityParam)
        }
        if (counselorParam && counselorParam !== 'all') {
          filtered = filtered.filter((s) => s.counsellorId === counselorParam)
        }
      }

      const escapeCell = (value: string) => `"${String(value).replaceAll('"', '""')}"`
      const headers = [
        'Student Code',
        'Full Name',
        'Phone',
        'Email',
        'City',
        'Qualification',
        'Preferred Course',
        'Preferred College',
        'Preferred City',
        'Status',
        'Counsellor',
        'Consent',
        'Created At',
      ]
      const lines = [
        headers.map(escapeCell).join(','),
        ...filtered.map((s) =>
          [
            s.studentCode,
            s.fullName,
            s.phone,
            s.email,
            s.city,
            s.educationLevel,
            s.preferredCourse,
            s.preferredCollege,
            s.preferredCity,
            s.status,
            s.counsellorName ?? 'Unassigned',
            s.consent ? 'Yes' : 'No',
            s.createdAt,
          ]
            .map(escapeCell)
            .join(','),
        ),
      ]
      const dateStamp = new Date().toISOString().slice(0, 10)
      const filename =
        idsParam.length > 0
          ? `vilasat-students-selected-${dateStamp}.csv`
          : `vilasat-students-${dateStamp}.csv`
      return route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Access-Control-Allow-Origin': req.headers().origin ?? 'http://127.0.0.1:4174',
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Expose-Headers': 'Content-Disposition',
        },
        body: lines.join('\r\n'),
      })
    }

    if (path === '/v1/reports/export' && method === 'GET') {
      const from = url.searchParams.get('from') ?? '2026-11-28'
      const to = url.searchParams.get('to') ?? '2026-12-28'
      const escapeCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`
      const headers = [
        'Section',
        'Name',
        'Range Start',
        'Range End',
        'Total Leads',
        'Total Calls',
        'Connected Calls',
        'Interested',
        'Conversions',
        'Conversion Rate (%)',
      ]
      const rows = [
        ['Summary KPIs', 'Workspace Totals', from, to, isBeta ? 40 : 150, isBeta ? 42 : 120, isBeta ? 31 : 94, isBeta ? 15 : 43, isBeta ? 9 : 30, 20],
        ...(isBeta
          ? [['Counsellor', 'Meera Iyer', from, to, '', 42, 15, 15, 9, 21.4]]
          : [
              ['Counsellor', 'Priya Nair', from, to, '', 65, 24, 24, 17, 26.2],
              ['Counsellor', 'Kiran Rao', from, to, '', 55, 19, 19, 13, 23.6],
            ]),
        ['Campaign', isBeta ? 'Beta Medical Intake 2026' : 'Alpha Engineering Drive 2026', from, to, isBeta ? 40 : 120, isBeta ? 24 : 88, '', '', isBeta ? 9 : 22, ''],
      ]
      const csvBody = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\r\n')
      return route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="vilasat-performance-${from}-to-${to}.csv"`,
          'Access-Control-Allow-Origin': req.headers().origin ?? 'http://127.0.0.1:4174',
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Expose-Headers': 'Content-Disposition',
        },
        body: csvBody,
      })
    }

    if (path === '/v1/students' && method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const statusParam = url.searchParams.get('status') ?? 'all'
      const limit = Number(url.searchParams.get('limit') ?? '20')
      const offset = Number(url.searchParams.get('offset') ?? '0')

      let filtered = [...orgStudents]
      if (activeAccount?.role === 'counselor') {
        filtered = filtered.filter((s) => s.counsellorName === activeAccount.name)
      }
      if (q) {
        filtered = filtered.filter((s) =>
          `${s.fullName} ${s.phone} ${s.email} ${s.counsellorName ?? ''}`.toLowerCase().includes(q),
        )
      }
      if (statusParam && statusParam !== 'all') {
        filtered = filtered.filter((s) => s.status.toLowerCase() === statusParam.toLowerCase())
      }

      const sliceSize = limit === 100 ? Math.min(limit, exportBatchSize) : limit
      const paged = filtered.slice(offset, offset + sliceSize)
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ students: paged, total: filtered.length }),
      })
    }

    if (path.startsWith('/v1/students/') && method === 'GET') {
      const studentId = decodeURIComponent(path.replace('/v1/students/', ''))
      const found = orgStudents.find((s) => s.id === studentId) ?? orgStudents[0]
      if (!found) {
        return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Student not found' }) })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          student: found,
          preferences: [],
          assignment: found.counsellorId
            ? {
                counsellorId: found.counsellorId,
                counsellorName: found.counsellorName ?? 'Unassigned',
                assignmentType: 'manual',
              }
            : null,
          interactions: [],
          followUps: [],
          messages: [],
          consents: [{ channel: 'whatsapp', status: found.consent ? 'opted_in' : 'opted_out', source: 'form', recordedAt: found.createdAt }],
        }),
      })
    }

    if (path === '/api/performance' || path === '/v1/performance') {
      const isCounsellor = activeAccount?.role === 'counselor'
      const counsellorRows = isBeta
        ? [
            {
              counsellorId: 'c-beta-1',
              counsellorName: 'Meera Iyer',
              callsCompleted: 42,
              interestedLeads: 15,
              followUps: 8,
              conversionRate: 21.4,
              admissions: 9,
              callMinutes: 190,
            },
          ]
        : [
            {
              counsellorId: 'c-alpha-1',
              counsellorName: 'Priya Nair',
              callsCompleted: 65,
              interestedLeads: 24,
              followUps: 12,
              conversionRate: 26.2,
              admissions: 17,
              callMinutes: 280,
            },
            ...(isCounsellor
              ? []
              : [
                  {
                    counsellorId: 'c-alpha-2',
                    counsellorName: 'Kiran Rao',
                    callsCompleted: 55,
                    interestedLeads: 19,
                    followUps: 10,
                    conversionRate: 23.6,
                    admissions: 13,
                    callMinutes: 240,
                  },
                ]),
          ]
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          source: 'api',
          filtersApplied: {
            startDate: url.searchParams.get('startDate') ?? '2026-11-28',
            endDate: url.searchParams.get('endDate') ?? '2026-12-28',
            counsellorId: url.searchParams.get('counsellorId') ?? 'all',
            campaignId: url.searchParams.get('campaignId') ?? 'all',
          },
          kpis: {
            totalLeads: isBeta ? 40 : isCounsellor ? 65 : 150,
            totalCalls: isBeta ? 42 : isCounsellor ? 65 : 120,
            connectedCalls: isBeta ? 31 : isCounsellor ? 48 : 94,
            interestedStudents: isBeta ? 15 : isCounsellor ? 24 : 43,
            conversions: isBeta ? 9 : isCounsellor ? 17 : 30,
            totalLeadsDeltaPct: 8,
            totalCallsDeltaPct: 12,
            connectedCallsDeltaPct: 9,
            interestedDeltaPct: 6,
            conversionsDeltaPct: 5,
          },
          dailyCallsTrend: [
            { date: '2026-12-26', label: 'Dec 26', calls: 18, connected: 14 },
            { date: '2026-12-27', label: 'Dec 27', calls: 22, connected: 17 },
          ],
          leadStatusBreakdown: [
            { key: 'connected', label: 'Connected', count: 94, percentage: 63, color: '#138475' },
            { key: 'interested', label: 'Interested', count: 43, percentage: 29, color: '#d58b39' },
            { key: 'converted', label: 'Converted', count: 30, percentage: 20, color: '#4774ac' },
          ],
          campaignPerformance: [
            {
              campaignId: `${orgId}-camp-1`,
              campaignName: isBeta ? 'Beta Medical Intake 2026' : 'Alpha Engineering Drive 2026',
              leads: isBeta ? 40 : 120,
              conversions: isBeta ? 9 : 22,
              calls: isBeta ? 24 : 88,
            },
          ],
          counsellorPerformance: counsellorRows,
          counsellors: counsellorRows.map((c) => ({ id: c.counsellorId, name: c.counsellorName })),
          campaigns: [{ id: `${orgId}-camp-1`, name: isBeta ? 'Beta Medical Intake 2026' : 'Alpha Engineering Drive 2026' }],
          insights: [`API performance dataset active for ${orgId}`],
          lastUpdated: '2026-12-28T10:00:00.000Z',
          isDemoData: false,
        }),
      })
    }

    if (path === '/v1/settings') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          settings: {
            organizationId: orgId,
            timezone: 'Asia/Kolkata',
            workingDays: [1, 2, 3, 4, 5],
            workdayStart: '09:30',
            workdayEnd: '18:30',
            breakStart: '13:00',
            breakEnd: '14:00',
            outsideHoursPolicy: 'read_only',
            reportIntervalMinutes: 60,
            autoAssignmentMode: 'automatic',
            maxCallAttempts: 3,
            retryIntervalsMinutes: [30, 120],
            callingWindowStart: '10:00',
            callingWindowEnd: '19:00',
            leaderboardVisibility: 'all',
            scoringWeights: { calls: 40, connected: 30, conversions: 30 },
          },
        }),
      })
    }

    if (path === '/v1/team/schedules') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ schedules: [] }) })
    }

    if (path === '/v1/me/access') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          allowed: true,
          reason: 'within_working_hours',
          policy: 'read_only',
          localTime: '11:30',
        }),
      })
    }

    if (path === '/v1/reassignments') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ requests: [], counts: {} }) })
    }

    if (path === '/v1/reports/daily' || path === '/v1/reports/hourly') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reports: [] }) })
    }

    if (path === '/v1/reports/reasons') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ total: 0, confirmed: 0, suggested: 0, reasons: [] }),
      })
    }

    if (path === '/v1/reports/review-queue') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ summaries: [], counts: {} }) })
    }

    if (path === '/v1/whatsapp/templates') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ templates: [] }) })
    }

    if (path === '/v1/integrations/crm/jobs' || path === '/v1/students/import/jobs') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs: [] }) })
    }

    if (path === '/v1/campaigns') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ campaigns: [] }) })
    }

    if (path.startsWith('/v1/campaigns/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ students: [], interestSummary: null }) })
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({}),
    })
  })
}
