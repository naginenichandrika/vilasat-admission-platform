import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import {
  Activity, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, CalendarPlus, CheckCircle2, Clock3, CreditCard,
  Building2, Download, Eye, EyeOff, FileText, GraduationCap, Handshake, LayoutDashboard, LockKeyhole, LogOut, Megaphone,
  MessageSquareText, Phone, PhoneCall, Plus, RefreshCw, Search, Settings2, ShieldAlert, ShieldCheck,
  Sparkles, Upload, UserRoundPlus, UsersRound, Volume2, X, type LucideIcon,
} from 'lucide-react'
import { API_MODE, apiRequest } from './apiClient'
import { CollegesPage } from './pages/CollegesPage'
import { PerformancePage } from './pages/PerformancePage'
import { StudentsPage } from './pages/StudentsPage'
import { SchedulePage } from './pages/SchedulePage'
import { IntegrationsPage } from './pages/IntegrationsPage'

// Frontend: React 18 + TypeScript, built by Vite; page styles live in style.css.
// Backend: Node.js + TypeScript + Fastify lives in apps/api/src; this file calls it over HTTP.
// Local demo data stays in browser storage; API-backed data and authentication belong to the server.
// To find a feature, search for its page component below; App wires it to state and API actions.

// Shared domain types for workspace data, account roles, and page navigation.
type LeadStatus = 'New' | 'Eligible' | 'Contacted' | 'Interested' | 'Callback requested' | 'Not interested' | 'Opted out'
type Outcome = 'Callback requested' | 'Interested' | 'Needs information' | 'Not interested' | 'No conversation' | 'Opted out' | 'Transferred'
type PageKey = 'overview' | 'leads' | 'students' | 'colleges' | 'campaigns' | 'calls' | 'appointments' | 'knowledge' | 'compliance' | 'analytics' | 'performance' | 'schedule' | 'integrations' | 'platform-analytics' | 'payments' | 'revenue' | 'settings' | 'operations' | 'organizations' | 'team' | 'plans'
type UserRole = 'Super Admin' | 'Admin' | 'Counselor'
type OrganizationKind = 'College' | 'Consultancy' | 'School'
type SubscriptionPlanId = 'pilot' | 'standard' | 'professional' | 'enterprise'
type OrganizationStatus = 'Approved' | 'Suspended'

// Shared plan options and the scripts used by simulated calls.
const subscriptionPlans: {
  id: SubscriptionPlanId
  name: string
  includedMinutes: number | null
  monthlyPrice: string
  extraUsageRate: number | null
}[] = [
  { id: 'pilot', name: 'Pilot', includedMinutes: 500, monthlyPrice: '₹4,999', extraUsageRate: 4 },
  { id: 'standard', name: 'Standard', includedMinutes: 1500, monthlyPrice: '₹9,999', extraUsageRate: 3.5 },
  { id: 'professional', name: 'Professional', includedMinutes: 4000, monthlyPrice: '₹19,999', extraUsageRate: 3 },
  { id: 'enterprise', name: 'Enterprise', includedMinutes: null, monthlyPrice: 'Custom', extraUsageRate: null },
]

const callLanguages = [
  { name: 'English', locale: 'en-IN' },
  { name: 'Telugu', locale: 'te-IN' },
  { name: 'Hindi', locale: 'hi-IN' },
  { name: 'Kannada', locale: 'kn-IN' },
  { name: 'Tamil', locale: 'ta-IN' },
  { name: 'Malayalam', locale: 'ml-IN' },
] as const

const callScripts: Record<string, { studentLabel: string; parentLabel: string; speakerReply: string; opening: string; answer: string; close: string }> = {
  English: {
    studentLabel: 'student',
    parentLabel: 'parent or guardian',
    speakerReply: 'I am the {caller}. Please speak in English.',
    opening: 'Hello, I am Asha, the AI assistant from {organization}. You enquired about {course}. Is this a good time to talk?',
    answer: 'I can share verified information and arrange a call with a counsellor for more details. Would you like a counsellor to call you?',
    close: 'Yes, please ask a counsellor to call me.',
  },
  Telugu: {
    studentLabel: 'విద్యార్థి',
    parentLabel: 'తల్లిదండ్రులు లేదా సంరక్షకులు',
    speakerReply: 'నేను {caller}ను. దయచేసి తెలుగులో మాట్లాడండి.',
    opening: 'నమస్కారం, నేను {organization} నుండి ఆశ, AI అసిస్టెంట్‌ని. మీరు {course} గురించి అడిగారు. ఇప్పుడు మాట్లాడవచ్చా?',
    answer: 'ధృవీకరించిన సమాచారాన్ని పంచుకుని, మరిన్ని వివరాల కోసం కౌన్సెలర్ కాల్ ఏర్పాటు చేయగలను. కౌన్సెలింగ్ కాల్ కావాలా?',
    close: 'అవును, కౌన్సెలర్ కాల్ చేయమని చెప్పండి.',
  },
  Hindi: {
    studentLabel: 'विद्यार्थी',
    parentLabel: 'अभिभावक',
    speakerReply: 'मैं {caller} हूँ। कृपया हिंदी में बात कीजिए।',
    opening: 'नमस्ते, मैं {organization} से आशा, AI सहायक बोल रही हूँ। आपने {course} के बारे में जानकारी माँगी थी। क्या अभी बात करना ठीक है?',
    answer: 'मैं सत्यापित जानकारी साझा कर सकती हूँ और अधिक जानकारी के लिए काउंसलर की कॉल की व्यवस्था कर सकती हूँ। क्या आप काउंसलर से बात करना चाहेंगे?',
    close: 'हाँ, कृपया काउंसलर से कॉल करने को कहिए।',
  },
  Kannada: {
    studentLabel: 'ವಿದ್ಯಾರ್ಥಿ',
    parentLabel: 'ಪೋಷಕರು',
    speakerReply: 'ನಾನು {caller}. ದಯವಿಟ್ಟು ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ.',
    opening: 'ನಮಸ್ಕಾರ, ನಾನು {organization} ನಿಂದ ಆಶಾ, AI ಸಹಾಯಕಿ. ನೀವು {course} ಬಗ್ಗೆ ವಿಚಾರಿಸಿದ್ದೀರಿ. ಈಗ ಮಾತನಾಡಲು ಅನುಕೂಲವೇ?',
    answer: 'ಪರಿಶೀಲಿಸಿದ ಮಾಹಿತಿಯನ್ನು ಹಂಚಿಕೊಳ್ಳಬಹುದು ಮತ್ತು ಹೆಚ್ಚಿನ ವಿವರಗಳಿಗಾಗಿ ಸಲಹೆಗಾರರ ಕರೆ ಏರ್ಪಡಿಸಬಹುದು. ಸಲಹೆಗಾರರು ಕರೆ ಮಾಡಬೇಕೇ?',
    close: 'ಹೌದು, ದಯವಿಟ್ಟು ಸಲಹೆಗಾರರಿಗೆ ಕರೆ ಮಾಡಲು ತಿಳಿಸಿ.',
  },
  Tamil: {
    studentLabel: 'மாணவர்',
    parentLabel: 'பெற்றோர் அல்லது பாதுகாவலர்',
    speakerReply: 'நான் {caller}. தயவுசெய்து தமிழில் பேசுங்கள்.',
    opening: 'வணக்கம், நான் {organization} நிறுவனத்திலிருந்து ஆஷா, AI உதவியாளர். நீங்கள் {course} பற்றி விசாரித்தீர்கள். இப்போது பேசலாமா?',
    answer: 'சரிபார்க்கப்பட்ட தகவல்களைப் பகிர்ந்து, கூடுதல் விவரங்களுக்கு ஆலோசகரின் அழைப்பை ஏற்பாடு செய்யலாம். ஆலோசகர் உங்களை அழைக்க வேண்டுமா?',
    close: 'ஆம், ஆலோசகரை அழைக்கச் சொல்லுங்கள்.',
  },
  Malayalam: {
    studentLabel: 'വിദ്യാർത്ഥി',
    parentLabel: 'രക്ഷിതാവ്',
    speakerReply: 'ഞാൻ {caller} ആണ്. ദയവായി മലയാളത്തിൽ സംസാരിക്കൂ.',
    opening: 'നമസ്കാരം, ഞാൻ {organization}-ൽ നിന്നുള്ള ആശ, AI അസിസ്റ്റന്റാണ്. നിങ്ങൾ {course}-നെക്കുറിച്ച് അന്വേഷിച്ചിരുന്നു. ഇപ്പോൾ സംസാരിക്കാൻ സൗകര്യമുണ്ടോ?',
    answer: 'പരിശോധിച്ച വിവരങ്ങൾ പങ്കുവെക്കാനും കൂടുതൽ വിവരങ്ങൾക്ക് ഒരു കൗൺസിലറുടെ കോൾ ക്രമീകരിക്കാനും കഴിയും. കൗൺസിലർ വിളിക്കണോ?',
    close: 'അതെ, കൗൺസിലറോട് വിളിക്കാൻ പറയൂ.',
  },
}

interface Organization {
  id: string
  name: string
  kind: OrganizationKind
  subscriptionPlan?: SubscriptionPlanId
  city: string
  ownerName: string
  ownerEmail: string
  status: OrganizationStatus
  created: string
}

interface TeamMember {
  id: string
  organizationId: string
  name: string
  email: string
  active: boolean
  created: string
}

interface TeamInvitation {
  id: string
  name: string
  email: string
  expiresAt: string
  createdAt: string
}

interface DemoSession {
  role: UserRole
  organizationId: string
  name: string
  email: string
}

interface ApiSession {
  role: 'owner' | 'admin' | 'admission_manager' | 'counselor' | 'platform_admin'
  organizationId: string | null
  name: string
  email: string
}

interface ApiOrganization {
  id: string
  name: string
  kind: OrganizationKind
  city: string
  status: 'active' | 'suspended'
  subscriptionPlan: SubscriptionPlanId | null
  createdAt: string
  ownerName: string
  ownerEmail: string
}

interface ApiUsage {
  period: string
  subscriptionStatus: string | null
  minutesUsed: number
  overageMinutes: number
  estimatedOveragePaise: number | null
}

interface PlatformAnalytics {
  organizations: number
  activeOrganizations: number
  activeSubscriptions: number
  callAttempts: number
  paymentCount: number
  collectedRevenuePaise: number
  collectedRevenueThisMonthPaise: number
  monthlyRevenue: { month: string; amountPaise: number }[]
}

interface PlatformPayment {
  paymentId: string
  organizationName: string
  planId: SubscriptionPlanId
  amountPaise: number
  currency: string
  capturedAt: string
}

interface OrganizationRegistration {
  name: string
  kind: OrganizationKind
  city: string
  ownerName: string
  ownerEmail: string
  password: string
}

interface Lead {
  id: string
  name: string
  phone: string
  assignedCounselor?: string
  course: string
  source: string
  status: LeadStatus
  consent: boolean
  language: string
  city: string
  created: string
  note?: string
}

interface CallRecord {
  id: string
  leadId: string
  leadName: string
  outcome: Outcome
  duration: string
  language: string
  summary: string
  created: string
  campaign: string
}

interface Appointment {
  id: string
  leadId: string
  leadName: string
  course: string
  date: string
  time: string
  counselor: string
  type: 'Counselling call' | 'Campus visit'
  status: 'Confirmed' | 'Pending' | 'Completed' | 'Cancelled'
}

interface Campaign {
  id: string
  name: string
  audience: string
  language: string
  status: 'Draft' | 'Scheduled' | 'Demo complete' | 'Paused'
  calls: number
  connected: number
  appointments: number
}

interface KnowledgeItem {
  id: string
  title: string
  category: string
  detail: string
  status: 'Approved' | 'Needs review' | 'Draft'
  updated: string
}

interface ComplianceSettings {
  consentRequired: boolean
  dndEnabled: boolean
  callingWindow: boolean
  killSwitch: boolean
  recordingDisclosure: boolean
}

interface WorkspaceData {
  leads: Lead[]
  calls: CallRecord[]
  appointments: Appointment[]
  campaigns: Campaign[]
  knowledge: KnowledgeItem[]
  compliance: ComplianceSettings
}

// API configuration, request handling, and server response mapping.
const STORAGE_KEY = 'vilasat-local-workspace-v1'
const SESSION_KEY = 'vilasat-local-session-v1'
const ORGANIZATIONS_KEY = 'vilasat-local-organizations-v1'
const TEAM_KEY = 'vilasat-local-team-v1'
const WORKSPACES_KEY = 'vilasat-local-tenant-workspaces-v1'
const DEMO_ORGANIZATION_ID = 'org-demo'

async function loadApiTeam(): Promise<{ members: TeamMember[]; invitations: TeamInvitation[] }> {
  const result = await apiRequest<{ members: TeamMember[]; invitations: TeamInvitation[] }>('/v1/team')
  return result
}

function mapApiOrganization(organization: ApiOrganization): Organization {
  return {
    id: organization.id,
    name: organization.name,
    kind: organization.kind,
    city: organization.city,
    ownerName: organization.ownerName,
    ownerEmail: organization.ownerEmail,
    status: organization.status === 'suspended' ? 'Suspended' : 'Approved',
    subscriptionPlan: organization.subscriptionPlan ?? undefined,
    created: organization.createdAt.slice(0, 10),
  }
}

function mapApiSession(session: ApiSession): DemoSession {
  const role: UserRole = session.role === 'platform_admin'
    ? 'Super Admin'
    : session.role === 'counselor'
      ? 'Counselor'
      : session.role === 'admission_manager'
        ? 'Admin'
        : 'Admin'
  return {
    role,
    organizationId: session.organizationId ?? DEMO_ORGANIZATION_ID,
    name: session.name,
    email: session.email,
  }
}

// Seed data for the local demo and role-specific navigation options.
const initialLeads: Lead[] = [
  { id: 'l-101', name: 'Rohit Sharma', phone: '+91 98765 43210', assignedCounselor: 'Priya Nair', course: 'B.Tech Computer Science', source: 'Website form', status: 'Callback requested', consent: true, language: 'Telugu', city: 'Bangalore', created: '2026-10-29' },
  { id: 'l-102', name: 'Divya Srinivas', phone: '+91 98765 43211', assignedCounselor: 'Kiran Rao', course: 'MBBS', source: 'Meta Ads', status: 'Interested', consent: true, language: 'English', city: 'Bangalore', created: '2026-10-29' },
  { id: 'l-103', name: 'Lakshmi Narayan', phone: '+91 98765 43212', assignedCounselor: 'Priya Nair', course: 'BCA with AI', source: 'Intermediate college', status: 'Contacted', consent: true, language: 'Telugu', city: 'Hyderabad', created: '2026-10-28' },
  { id: 'l-104', name: 'Manoj Gupta', phone: '+91 98765 43213', assignedCounselor: 'Priya Nair', course: 'B.Tech EEE', source: 'Google Ads', status: 'Eligible', consent: true, language: 'English', city: 'Kurnool', created: '2026-10-28' },
  { id: 'l-105', name: 'Harini Varma', phone: '+91 98765 43214', assignedCounselor: 'Kiran Rao', course: 'B.Sc Nursing', source: 'Website form', status: 'Not interested', consent: true, language: 'English', city: 'Bangalore', created: '2026-10-27' },
  { id: 'l-106', name: 'Sanjay Kumar', phone: '+91 98765 43215', assignedCounselor: 'Priya Nair', course: 'MBA', source: 'College referral', status: 'New', consent: true, language: 'Telugu', city: 'Pune', created: '2026-10-27' },
  { id: 'l-107', name: 'Anjali Reddy', phone: '+91 98765 43216', assignedCounselor: 'Kiran Rao', course: 'B.Tech Computer Science', source: 'Meta Ads', status: 'Opted out', consent: false, language: 'Telugu', city: 'Hyderabad', created: '2026-10-26' },
  { id: 'l-108', name: 'Kavya Rao', phone: '+91 98765 43217', assignedCounselor: 'Priya Nair', course: 'Study in Canada (MS)', source: 'Website form', status: 'Eligible', consent: true, language: 'English', city: 'Bangalore', created: '2026-10-26' },
  { id: 'l-109', name: 'Arjun Reddy', phone: '+91 98765 43218', assignedCounselor: 'Priya Nair', course: 'B.Tech Mechanical', source: 'Intermediate college', status: 'Interested', consent: true, language: 'Telugu', city: 'Kurnool', created: '2026-10-25' },
  { id: 'l-110', name: 'Meera Patel', phone: '+91 98765 43219', assignedCounselor: 'Kiran Rao', course: 'MBA', source: 'Google Ads', status: 'New', consent: false, language: 'English', city: 'Pune', created: '2026-10-25' },
  { id: 'l-111', name: 'Suresh Reddy', phone: '+91 98765 43220', assignedCounselor: 'Priya Nair', course: 'B.Sc Nursing', source: 'College referral', status: 'Eligible', consent: true, language: 'Telugu', city: 'Hyderabad', created: '2026-10-24' },
  { id: 'l-112', name: 'Neha Kulkarni', phone: '+91 98765 43221', assignedCounselor: 'Kiran Rao', course: 'Study in UK (MBA)', source: 'Website form', status: 'Contacted', consent: true, language: 'Telugu', city: 'Bangalore', created: '2026-10-24' },
]

const initialCalls: CallRecord[] = [
  { id: 'c-201', leadId: 'l-102', leadName: 'Divya Srinivas', outcome: 'Interested', duration: '3:12', language: 'English', summary: 'Interested in MBBS in Bangalore; requested a counsellor visit to discuss admission options.', created: '2026-10-31T10:42:00', campaign: 'October admissions follow-up' },
  { id: 'c-202', leadId: 'l-103', leadName: 'Lakshmi Narayan', outcome: 'Needs information', duration: '2:41', language: 'Telugu', summary: 'Asked about BCA with AI, fee range and hostel details. Counsellor follow-up recommended.', created: '2026-10-31T10:18:00', campaign: 'October admissions follow-up' },
  { id: 'c-203', leadId: 'l-101', leadName: 'Rohit Sharma', outcome: 'Callback requested', duration: '4:05', language: 'Telugu', summary: 'B.Tech Mechanical enquiry. Counselling call requested for the next available slot.', created: '2026-10-31T09:54:00', campaign: 'Engineering enquiries' },
  { id: 'c-204', leadId: 'l-105', leadName: 'Harini Varma', outcome: 'Not interested', duration: '0:48', language: 'English', summary: 'Student has already enrolled elsewhere. No further follow-up requested.', created: '2026-10-30T16:27:00', campaign: 'October admissions follow-up' },
  { id: 'c-205', leadId: 'l-109', leadName: 'Arjun Reddy', outcome: 'Transferred', duration: '3:30', language: 'Telugu', summary: 'Asked to speak with a counsellor about engineering options in Andhra Pradesh.', created: '2026-10-30T14:12:00', campaign: 'Engineering enquiries' },
]

const initialAppointments: Appointment[] = [
  { id: 'a-301', leadId: 'l-101', leadName: 'Rohit Sharma', course: 'B.Tech Mechanical', date: '2026-11-02', time: '10:30', counselor: 'Priya Nair', type: 'Counselling call', status: 'Confirmed' },
  { id: 'a-302', leadId: 'l-102', leadName: 'Divya Srinivas', course: 'MBBS', date: '2026-11-02', time: '15:00', counselor: 'Kiran Rao', type: 'Campus visit', status: 'Pending' },
  { id: 'a-303', leadId: 'l-103', leadName: 'Lakshmi Narayan', course: 'BCA with AI', date: '2026-11-03', time: '11:00', counselor: 'Priya Nair', type: 'Counselling call', status: 'Confirmed' },
]

const initialCampaigns: Campaign[] = [
  { id: 'ca-1', name: 'October admissions follow-up', audience: 'Website + Meta enquiries', language: 'English, Telugu', status: 'Scheduled', calls: 18, connected: 14, appointments: 3 },
  { id: 'ca-2', name: 'Engineering enquiries', audience: 'Intermediate college referrals', language: 'Telugu, English', status: 'Demo complete', calls: 11, connected: 9, appointments: 2 },
  { id: 'ca-3', name: 'Study abroad interest', audience: 'Website form', language: 'English', status: 'Draft', calls: 0, connected: 0, appointments: 0 },
]

const initialKnowledge: KnowledgeItem[] = [
  { id: 'k-1', title: 'B.Tech Computer Science', category: 'Program & fees', detail: 'Bangalore · eligibility: 12th with PCM, 60% or above · ₹1.8L–₹3.2L per year', status: 'Approved', updated: 'Oct 28, 2026' },
  { id: 'k-2', title: 'MBA admissions', category: 'Program & fees', detail: 'Bangalore and Pune · graduation required · entrance score may be required', status: 'Approved', updated: 'Oct 28, 2026' },
  { id: 'k-3', title: 'Hostel and accommodation', category: 'Student services', detail: 'Counsellors can share nearby accommodation options for selected colleges.', status: 'Approved', updated: 'Oct 26, 2026' },
  { id: 'k-4', title: 'Scholarship eligibility', category: 'Policy', detail: 'Confirm current scholarship criteria with the admissions team before quoting.', status: 'Needs review', updated: 'Oct 24, 2026' },
]

const initialCompliance: ComplianceSettings = {
  consentRequired: true,
  dndEnabled: true,
  callingWindow: true,
  killSwitch: false,
  recordingDisclosure: true,
}

const defaultWorkspace: WorkspaceData = {
  leads: initialLeads,
  calls: initialCalls,
  appointments: initialAppointments,
  campaigns: initialCampaigns,
  knowledge: initialKnowledge,
  compliance: initialCompliance,
}

const initialOrganizations: Organization[] = [{
  id: DEMO_ORGANIZATION_ID,
  name: 'Hari Educational Consultancy',
  kind: 'Consultancy',
  city: 'Bangalore, Karnataka',
  ownerName: 'Ananya Sharma',
  ownerEmail: 'admin@vilasat.ai',
  status: 'Approved',
  created: '2026-10-01',
}]

const initialTeam: TeamMember[] = [
  { id: 'team-priya', organizationId: DEMO_ORGANIZATION_ID, name: 'Priya Nair', email: 'counselor@vilasat.ai', active: true, created: '2026-10-01' },
  { id: 'team-kiran', organizationId: DEMO_ORGANIZATION_ID, name: 'Kiran Rao', email: 'kiran@vilasat.ai', active: true, created: '2026-10-01' },
]

const navigation: { key: PageKey; label: string; icon: LucideIcon; group: string }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Workspace' },
  { key: 'leads', label: 'Leads', icon: UsersRound, group: 'Workspace' },
  { key: 'students', label: 'Students', icon: UsersRound, group: 'Workspace' },
  { key: 'colleges', label: 'Colleges', icon: Building2, group: 'Workspace' },
  { key: 'campaigns', label: 'Campaigns', icon: Megaphone, group: 'Workspace' },
  { key: 'calls', label: 'Calls', icon: PhoneCall, group: 'Workspace' },
  { key: 'appointments', label: 'Appointments', icon: CalendarDays, group: 'Workspace' },
  { key: 'knowledge', label: 'Knowledge', icon: BookOpen, group: 'Workspace' },
  { key: 'compliance', label: 'Compliance', icon: ShieldCheck, group: 'Manage' },
  { key: 'analytics', label: 'Analytics', icon: Activity, group: 'Manage' },
  { key: 'performance', label: 'Performance', icon: Activity, group: 'Manage' },
  { key: 'schedule', label: 'Working hours', icon: Clock3, group: 'Manage' },
  { key: 'integrations', label: 'Integrations', icon: ShieldCheck, group: 'Manage' },
  { key: 'settings', label: 'Settings', icon: Settings2, group: 'Manage' },
  { key: 'plans', label: 'Plans & usage', icon: CreditCard, group: 'Manage' },
  { key: 'operations', label: 'Operations', icon: ShieldAlert, group: 'Manage' },
  { key: 'organizations', label: 'Organizations', icon: Building2, group: 'Platform' },
  { key: 'platform-analytics', label: 'Analytics', icon: Activity, group: 'Platform' },
  { key: 'payments', label: 'Payments', icon: CreditCard, group: 'Platform' },
  { key: 'revenue', label: 'Revenue', icon: ArrowUpRight, group: 'Platform' },
  { key: 'team', label: 'Team', icon: UsersRound, group: 'Manage' },
]

const counselorNavigation = navigation.filter(({ key }) =>
  ['overview', 'leads', 'students', 'performance', 'calls', 'appointments', 'knowledge'].includes(key),
)
const adminNavigation = navigation.filter(({ key }) => !['operations', 'organizations', 'payments', 'revenue'].includes(key))
const organizationWorkspace = (): WorkspaceData => ({
  leads: [],
  calls: [],
  appointments: [],
  campaigns: [],
  knowledge: [],
  compliance: initialCompliance,
})

async function loadApiOrganizationData(organizationId: string): Promise<{ workspace: WorkspaceData; usage: ApiUsage }> {
  const [workspaceResult, usage] = await Promise.all([
    apiRequest<{ workspace: Partial<WorkspaceData> }>(`/v1/workspaces/${encodeURIComponent(organizationId)}`),
    apiRequest<ApiUsage>(`/v1/billing/usage`),
  ])
  const data = workspaceResult.workspace
  return {
    workspace: {
      leads: Array.isArray(data.leads) ? data.leads : [],
      calls: Array.isArray(data.calls) ? data.calls : [],
      appointments: Array.isArray(data.appointments) ? data.appointments : [],
      campaigns: Array.isArray(data.campaigns) ? data.campaigns : [],
      knowledge: Array.isArray(data.knowledge) ? data.knowledge : [],
      compliance: data.compliance ?? initialCompliance,
    },
    usage,
  }
}

const outcomeColors: Record<Outcome, string> = {
  'Callback requested': '#0e766d',
  Interested: '#d18438',
  'Needs information': '#4774ac',
  'Not interested': '#7654a8',
  'No conversation': '#c65142',
  'Opted out': '#a83232',
  Transferred: '#9a795f',
}

// Restore saved demo workspaces, organizations, teams, and sessions from browser storage.
function readWorkspace(): WorkspaceData {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return defaultWorkspace
    const value = JSON.parse(stored) as Partial<WorkspaceData>
    return {
      leads: Array.isArray(value.leads) ? value.leads.map((lead) => {
        const sample = initialLeads.find((item) => item.id === lead.id)
        return {
          ...lead,
          assignedCounselor: sample?.assignedCounselor ?? lead.assignedCounselor,
          language: sample?.language ?? lead.language,
        }
      }) : initialLeads,
      calls: Array.isArray(value.calls) ? value.calls.map((call) => call.id === 'c-203' ? { ...call, language: 'Telugu' } : call) : initialCalls,
      appointments: Array.isArray(value.appointments) ? value.appointments : initialAppointments,
      campaigns: Array.isArray(value.campaigns) ? value.campaigns.map((campaign) => campaign.id === 'ca-1' ? { ...campaign, language: 'English, Telugu' } : campaign) : initialCampaigns,
      knowledge: Array.isArray(value.knowledge) ? value.knowledge : initialKnowledge,
      compliance: value.compliance ?? initialCompliance,
    }
  } catch (error) {
    console.error('Unable to load saved demo workspace.', error)
    return defaultWorkspace
  }
}

function readOrganizations(): Organization[] {
  try {
    const saved = localStorage.getItem(ORGANIZATIONS_KEY)
    if (!saved) return initialOrganizations
    const organizations = JSON.parse(saved) as (Omit<Organization, 'status'> & { status: string })[]
    if (!Array.isArray(organizations)) throw new Error('Stored organizations are not a list.')
    const activeOrganizations: Organization[] = organizations.map((organization) => ({
      ...organization,
      status: organization.status === 'Suspended' ? 'Suspended' : 'Approved',
    }))
    return activeOrganizations.some((organization) => organization.id === DEMO_ORGANIZATION_ID)
      ? activeOrganizations
      : [...initialOrganizations, ...activeOrganizations]
  } catch (error) {
    console.error('Unable to load local organizations.', error)
    return initialOrganizations
  }
}

function readTeam(): TeamMember[] {
  try {
    const saved = localStorage.getItem(TEAM_KEY)
    if (!saved) return initialTeam
    const team = JSON.parse(saved) as TeamMember[]
    if (!Array.isArray(team)) throw new Error('Stored team members are not a list.')
    return [...initialTeam.filter((member) => !team.some((item) => item.id === member.id)), ...team]
  } catch (error) {
    console.error('Unable to load local team members.', error)
    return initialTeam
  }
}

function readWorkspaces(): Record<string, WorkspaceData> {
  try {
    const saved = localStorage.getItem(WORKSPACES_KEY)
    if (!saved) return { [DEMO_ORGANIZATION_ID]: readWorkspace() }
    const workspaces = JSON.parse(saved) as Record<string, WorkspaceData>
    if (!workspaces || typeof workspaces !== 'object' || Array.isArray(workspaces)) {
      throw new Error('Stored tenant workspaces are invalid.')
    }
    return { ...workspaces, [DEMO_ORGANIZATION_ID]: workspaces[DEMO_ORGANIZATION_ID] ?? readWorkspace() }
  } catch (error) {
    console.error('Unable to load local tenant workspaces.', error)
    return { [DEMO_ORGANIZATION_ID]: readWorkspace() }
  }
}

function readSession(): DemoSession | null {
  try {
    const saved = localStorage.getItem(SESSION_KEY)
    if (!saved) return null
    if (saved === 'Super Admin') return { role: 'Super Admin', organizationId: DEMO_ORGANIZATION_ID, name: 'Platform team', email: 'superadmin@vilasat.ai' }
    if (saved === 'Admin') return { role: 'Admin', organizationId: DEMO_ORGANIZATION_ID, name: 'Ananya Sharma', email: 'admin@vilasat.ai' }
    if (saved === 'Counselor') return { role: 'Counselor', organizationId: DEMO_ORGANIZATION_ID, name: 'Priya Nair', email: 'counselor@vilasat.ai' }
    const value: unknown = JSON.parse(saved)
    if (value && typeof value === 'object') {
      const session = value as DemoSession
      if (['Super Admin', 'Admin', 'Counselor'].includes(session.role)
        && typeof session.organizationId === 'string'
        && typeof session.name === 'string'
        && typeof session.email === 'string') return session
    }
    return null
  } catch (error) {
    console.error('Unable to load local demo session.', error)
    return null
  }
}

// Small formatting, identity, status, and CSV helpers shared across screens.
function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function today(): string {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function initials(name: string): string {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase()
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return `+91 ••••• ${digits.slice(-4)}`
}

function statusClass(status: string): string {
  if (['Interested', 'Eligible', 'Confirmed', 'Approved', 'Callback requested'].includes(status)) return 'badge-green'
  if (['Contacted', 'Needs information', 'Pending', 'Scheduled'].includes(status)) return 'badge-blue'
  if (['Not interested', 'Opted out', 'Cancelled'].includes(status)) return 'badge-red'
  if (['Draft', 'Demo complete', 'Needs review'].includes(status)) return 'badge-gold'
  return 'badge-gray'
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        value += '"'
        index += 1
      } else if (char === '"') quoted = false
      else value += char
    } else if (char === '"' && value.length === 0) quoted = true
    else if (char === ',') {
      row.push(value.trim())
      value = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      row.push(value.trim())
      if (row.some(Boolean)) rows.push(row)
      row = []
      value = ''
    } else value += char
  }
  row.push(value.trim())
  if (row.some(Boolean)) rows.push(row)
  return rows
}

function parseConsent(value: string | undefined): boolean {
  return ['yes', 'y', 'true', '1', 'consented', 'opted-in', 'opted in'].includes((value ?? '').trim().toLowerCase())
}

// Reusable dialog, badge, and workspace data-entry components.
function Badge({ children }: { children: ReactNode }) {
  return <span className={`badge ${statusClass(typeof children === 'string' ? children : '')}`}>{children}</span>
}

function Modal({ title, subtitle, onClose, wide, children }: {
  title: string
  subtitle?: string
  onClose: () => void
  wide?: boolean
  children: ReactNode
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose}><X size={17} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  )
}

function LeadForm({ counselors, onClose, onSave }: {
  counselors: string[]
  onClose: () => void
  onSave: (lead: Omit<Lead, 'id' | 'created'>) => void
}) {
  const [consent, setConsent] = useState(false)
  const [error, setError] = useState('')
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '').trim()
    const phone = String(form.get('phone') ?? '').trim()
    if (phone.replace(/\D/g, '').length < 10) {
      setError('Enter a valid phone number with at least 10 digits.')
      return
    }
    onSave({
      name,
      phone,
      assignedCounselor: String(form.get('counselor') ?? '') || undefined,
      course: String(form.get('course') ?? 'Not specified'),
      source: String(form.get('source') ?? 'Manual entry'),
      status: consent ? 'Eligible' : 'New',
      consent,
      language: String(form.get('language') ?? 'English'),
      city: String(form.get('city') ?? ''),
    })
  }
  return (
    <Modal title="Add a student lead" subtitle="Leads without documented consent will not be eligible for outreach." onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="field"><label htmlFor="lead-name">Student / parent name</label><input id="lead-name" name="name" required placeholder="e.g. Ananya Rao" /></div>
          <div className="field"><label htmlFor="lead-phone">Phone number</label><input id="lead-phone" name="phone" required inputMode="tel" placeholder="+91 98765 00000" /></div>
          <div className="field"><label htmlFor="lead-course">Course interest</label><input id="lead-course" name="course" placeholder="B.Tech Computer Science" /></div>
          <div className="field"><label htmlFor="lead-source">Lead source</label>
            <select id="lead-source" name="source"><option>Website form</option><option>Google Ads</option><option>Meta Ads</option><option>Intermediate college</option><option>College referral</option><option>Manual entry</option></select>
          </div>
          <div className="field"><label htmlFor="lead-language">Preferred language</label>
            <select id="lead-language" name="language"><option>Telugu</option><option>English</option></select>
          </div>
          <div className="field"><label htmlFor="lead-city">City</label><input id="lead-city" name="city" placeholder="Bangalore" /></div>
          <div className="field"><label htmlFor="lead-counselor">Assigned counsellor</label>
            <select id="lead-counselor" name="counselor"><option value="">Unassigned</option>{counselors.map((counselor) => <option key={counselor}>{counselor}</option>)}</select>
          </div>
          <div className="field full">
            <label className="check-field"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              <span>I have verified that this person consented to receive admission-related calls. Keep unchecked if consent is missing.</span>
            </label>
          </div>
        </div>
        {error && <div className="login-error">{error}</div>}
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary">Save lead</button></div>
      </form>
    </Modal>
  )
}

function CampaignForm({ onClose, onSave }: { onClose: () => void; onSave: (campaign: Campaign) => void }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSave({
      id: makeId('ca'),
      name: String(form.get('name') ?? '').trim(),
      audience: String(form.get('audience') ?? 'Consented eligible leads'),
      language: String(form.get('language') ?? 'English'),
      status: 'Draft',
      calls: 0,
      connected: 0,
      appointments: 0,
    })
  }
  return (
    <Modal title="Create campaign" subtitle="Create a draft and review its eligible audience before running a demo." onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="field full"><label htmlFor="campaign-name">Campaign name</label><input id="campaign-name" name="name" required placeholder="November admissions follow-up" /></div>
          <div className="field"><label htmlFor="campaign-audience">Audience</label>
            <select id="campaign-audience" name="audience"><option>Consented eligible leads</option><option>Engineering enquiries</option><option>Study abroad interest</option><option>Website form leads</option></select>
          </div>
          <div className="field"><label htmlFor="campaign-language">Call language</label>
            <select id="campaign-language" name="language"><option>Telugu</option><option>English</option><option>English, Telugu</option></select>
          </div>
          <div className="field full"><label className="check-field"><input type="checkbox" required /><span>I understand this local demo will not place real phone calls.</span></label></div>
        </div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary">Create draft</button></div>
      </form>
    </Modal>
  )
}

function AppointmentForm({ leads, counselors, counselor, onClose, onSave }: {
  leads: Lead[]
  counselors: string[]
  counselor?: string
  onClose: () => void
  onSave: (appointment: Appointment) => void
}) {
  const validLeads = leads.filter((lead) => lead.consent && lead.status !== 'Opted out')
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const lead = validLeads.find((item) => item.id === form.get('lead'))
    if (!lead) return
    onSave({
      id: makeId('a'),
      leadId: lead.id,
      leadName: lead.name,
      course: lead.course,
      date: String(form.get('date') ?? today()),
      time: String(form.get('time') ?? '10:00'),
      counselor: counselor ?? String(form.get('counselor') ?? 'Priya Nair'),
      type: String(form.get('type') ?? 'Counselling call') as Appointment['type'],
      status: 'Confirmed',
    })
  }
  return (
    <Modal title="Book counselling" subtitle="Create a follow-up appointment for a consented lead." onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="field full"><label htmlFor="appointment-lead">Student</label>
            <select id="appointment-lead" name="lead" required defaultValue={validLeads[0]?.id ?? ''}>
              {validLeads.map((lead) => <option key={lead.id} value={lead.id}>{lead.name} · {lead.course}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="appointment-date">Date</label><input id="appointment-date" name="date" type="date" min={today()} defaultValue={today()} required /></div>
          <div className="field"><label htmlFor="appointment-time">Time</label><input id="appointment-time" name="time" type="time" defaultValue="11:00" required /></div>
          <div className="field"><label htmlFor="appointment-counselor">Counsellor</label>{counselor ? <><input id="appointment-counselor" value={counselor} readOnly /><input type="hidden" name="counselor" value={counselor} /></> : <select id="appointment-counselor" name="counselor">{counselors.map((member) => <option key={member}>{member}</option>)}</select>}</div>
          <div className="field"><label htmlFor="appointment-type">Appointment type</label><select id="appointment-type" name="type"><option>Counselling call</option><option>Campus visit</option></select></div>
        </div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={validLeads.length === 0}><CalendarPlus size={15} />Book appointment</button></div>
      </form>
    </Modal>
  )
}

function KnowledgeForm({ onClose, onSave }: { onClose: () => void; onSave: (item: KnowledgeItem) => void }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSave({
      id: makeId('k'),
      title: String(form.get('title') ?? '').trim(),
      category: String(form.get('category') ?? 'FAQ'),
      detail: String(form.get('detail') ?? '').trim(),
      status: 'Needs review',
      updated: 'Today',
    })
  }
  return (
    <Modal title="Add verified information" subtitle="New information starts in review and is not used by the assistant until approved." onClose={onClose}>
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="field full"><label htmlFor="knowledge-title">Title or question</label><input id="knowledge-title" name="title" required placeholder="Hostel availability" /></div>
          <div className="field"><label htmlFor="knowledge-category">Category</label><select id="knowledge-category" name="category"><option>FAQ</option><option>Program & fees</option><option>Student services</option><option>Policy</option></select></div>
          <div className="field full"><label htmlFor="knowledge-detail">Verified answer or fact</label><textarea id="knowledge-detail" name="detail" required placeholder="Add the exact information a counsellor has verified." /></div>
        </div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary">Submit for review</button></div>
      </form>
    </Modal>
  )
}

// Simulated call flow; it records a demo conversation without placing a real call.
function CallSimulator({ lead, campaign, organizationName, onClose, onComplete }: {
  lead: Lead
  campaign: string
  organizationName: string
  onClose: () => void
  onComplete: (record: CallRecord) => void
}) {
  const [running, setRunning] = useState(false)
  const [step, setStep] = useState(-1)
  const [finished, setFinished] = useState(false)
  const [voiceState, setVoiceState] = useState<'checking' | 'ready' | 'unavailable' | 'unsupported'>('checking')
  const [voiceMessage, setVoiceMessage] = useState('')
  const [speaker, setSpeaker] = useState<'Student' | 'Parent / guardian'>('Student')
  const [language, setLanguage] = useState<string>(callLanguages.find((item) => item.name === lead.language)?.name ?? 'English')
  const completedRef = useRef(false)
  const onCompleteRef = useRef(onComplete)
  onCompleteRef.current = onComplete
  const selectedLanguage = callLanguages.find((item) => item.name === language) ?? callLanguages[0]
  const turns = useMemo(() => {
    const script = callScripts[language] ?? callScripts.English
    const caller = speaker === 'Student' ? script.studentLabel : script.parentLabel
    const fillScript = (text: string) => text
      .replaceAll('{caller}', caller)
      .replaceAll('{organization}', organizationName)
      .replaceAll('{course}', lead.course)
    return [
      `Hello, I am Asha, an AI assistant calling from ${organizationName}. Am I speaking with the student or a parent/guardian? Which language would you prefer?`,
      fillScript(script.speakerReply),
      fillScript(script.opening),
      fillScript(script.answer),
      fillScript(script.close),
    ]
  }, [language, lead.course, organizationName, speaker])

  useEffect(() => {
    if (!('speechSynthesis' in window)) {
      setVoiceState('unsupported')
      return
    }
    const updateVoiceState = () => {
      const voices = window.speechSynthesis.getVoices()
      if (!voices.length) return
      setVoiceState('ready')
    }
    updateVoiceState()
    window.speechSynthesis.addEventListener('voiceschanged', updateVoiceState)
    const voiceTimeout = window.setTimeout(() => {
      setVoiceState((current) => current === 'checking' ? 'unavailable' : current)
    }, 1200)
    return () => {
      window.clearTimeout(voiceTimeout)
      window.speechSynthesis.removeEventListener('voiceschanged', updateVoiceState)
    }
  }, [])

  useEffect(() => {
    if (!running || finished) return
    if (step < 0) {
      setStep(0)
      return
    }
    if (step >= turns.length) {
      setFinished(true)
      if (!completedRef.current) {
        completedRef.current = true
        onCompleteRef.current({
          id: makeId('c'),
          leadId: lead.id,
          leadName: lead.name,
          outcome: 'Callback requested',
          duration: '1:26',
          language,
          summary: `${speaker} chose ${language}, showed interest in ${lead.course}, and requested a counsellor follow-up. No unverified admissions or fee claims were made.`,
          created: new Date().toISOString(),
          campaign,
        })
      }
      return
    }
    if (voiceState === 'checking') return

    let advanced = false
    let advanceTimer = 0
    let watchdogTimer = 0
    const advance = () => {
      if (advanced) return
      advanced = true
      window.clearTimeout(watchdogTimer)
      advanceTimer = window.setTimeout(() => setStep(step + 1), 450)
    }

    if (step % 2 === 1) {
      advanceTimer = window.setTimeout(advance, 1100)
    } else if (voiceState === 'ready') {
      const locale = step === 0 ? 'en-IN' : selectedLanguage.locale
      const voice = window.speechSynthesis.getVoices()
        .find((candidate) => candidate.lang.toLowerCase().startsWith(locale.split('-')[0]))
      if (!voice) {
        setVoiceMessage(`No ${step === 0 ? 'English' : language} voice is installed. The transcript will continue without audio.`)
        advanceTimer = window.setTimeout(advance, 2600)
      } else {
        setVoiceMessage('')
        const utterance = new SpeechSynthesisUtterance(turns[step])
        utterance.lang = locale
        utterance.rate = 0.9
        utterance.voice = voice
        utterance.onend = advance
        utterance.onerror = () => {
          setVoiceMessage(`${step === 0 ? 'English' : language} voice playback stopped unexpectedly. The transcript will continue.`)
          advance()
        }
        watchdogTimer = window.setTimeout(() => {
          setVoiceMessage('Voice playback took too long and was stopped. The transcript will continue.')
          window.speechSynthesis.cancel()
          advance()
        }, 20000)
        window.speechSynthesis.speak(utterance)
      }
    } else {
      setVoiceMessage(voiceState === 'unsupported'
        ? 'This browser does not support voice playback. The transcript will continue.'
        : 'No browser voices are installed. The transcript will continue without audio.')
      advanceTimer = window.setTimeout(advance, 2600)
    }

    return () => {
      window.clearTimeout(advanceTimer)
      window.clearTimeout(watchdogTimer)
      if (voiceState === 'ready' && !advanced) window.speechSynthesis.cancel()
    }
  }, [campaign, finished, language, lead.course, lead.id, lead.name, running, selectedLanguage, speaker, step, turns, voiceState])

  return (
    <Modal title={finished ? 'Demo call complete' : 'Test a call'} subtitle="Simulated conversation · no phone number is dialled" onClose={onClose} wide>
      <div className="call-stage">
        <div className="call-profile">
          <div className="call-avatar"><PhoneCall size={22} /></div>
          <strong style={{ display: 'block', fontSize: 12 }}>{lead.name}</strong>
          <div className="muted" style={{ fontSize: 10, marginTop: 4 }}>{lead.course}</div>
          <div style={{ marginTop: 10 }}><Badge>{language}</Badge></div>
          <div className="muted" style={{ fontSize: 9, marginTop: 9 }}>{maskPhone(lead.phone)}</div>
          {!running && <div className="call-preferences">
            <label className="field"><span>Who answered?</span><select value={speaker} onChange={(event) => setSpeaker(event.target.value as typeof speaker)}><option>Student</option><option>Parent / guardian</option></select></label>
            <label className="field"><span>Preferred language</span><select value={language} onChange={(event) => setLanguage(event.target.value)}>{callLanguages.map((item) => <option key={item.name}>{item.name}</option>)}</select></label>
          </div>}
        </div>
        <div className="call-transcript" aria-live="polite">
          {!running && <div className="empty-state"><Phone size={20} /><strong>Ready to preview the script</strong><span>First, the AI clearly identifies itself. The consent status for this test lead is recorded.</span></div>}
          {running && turns.slice(0, step + 1).map((line, index) => (
            <div key={index} className={`transcript-line ${index % 2 === 1 ? 'student' : ''}`}>
              <small>{index % 2 === 0 ? 'Asha · AI assistant' : lead.name}</small>{line}
            </div>
          ))}
          {running && !finished && <div className="muted" style={{ fontSize: 10 }}>{step % 2 === 0 && voiceState === 'ready' ? `Playing ${step === 0 ? 'English introduction' : `${language} voice`}…` : 'Conversation simulation running…'}</div>}
          {voiceMessage && <div className="call-footer" role="status">{voiceMessage}</div>}
          {finished && <Badge>Callback requested</Badge>}
        </div>
        <div className="call-footer"><strong>Safety:</strong> The first AI line asks whether the student or parent answered and which language they prefer. The selected reply and voice are simulated in this browser; this does not connect to telephony, record audio, or contact anyone.</div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>{finished ? 'Done' : 'Close'}</button>
        {!running && <button type="button" className="button button-primary" onClick={() => { setRunning(true); setStep(-1) }}><Volume2 size={15} />Start language test</button>}
      </div>
    </Modal>
  )
}

// Sign-in, organization registration, invitation acceptance, and password recovery.
function Login({ onLogin, onRegister, onVerifyRegistration, onRequestPasswordReset, onResetPassword, onAcceptInvitation }: {
  onLogin: (email: string, password: string) => Promise<string | undefined>
  onRegister: (registration: OrganizationRegistration) => Promise<string>
  onVerifyRegistration: (email: string, code: string) => Promise<void>
  onRequestPasswordReset: (email: string) => Promise<string>
  onResetPassword: (email: string, code: string, password: string) => Promise<string>
  onAcceptInvitation: (token: string, password: string) => Promise<void>
}) {
  const [email, setEmail] = useState(API_MODE ? '' : 'admin@vilasat.ai')
  const [password, setPassword] = useState(API_MODE ? '' : 'demo-access')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [error, setError] = useState('')
  const [registering, setRegistering] = useState(false)
  const [registrationEmail, setRegistrationEmail] = useState('')
  const [registrationCode, setRegistrationCode] = useState('')
  const [invitationToken, setInvitationToken] = useState(() => new URLSearchParams(window.location.search).get('invite') ?? '')
  const [registrationMessage, setRegistrationMessage] = useState('')
  const [resettingPassword, setResettingPassword] = useState(false)
  const [resetCodeSent, setResetCodeSent] = useState(false)
  const [resetCode, setResetCode] = useState('')
  const [resetMessage, setResetMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const submitInvitation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await onAcceptInvitation(invitationToken, String(form.get('password') ?? ''))
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Invitation could not be accepted. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!email.trim() || !password.trim()) {
      setError('Enter an email and password to sign in.')
      return
    }
    setBusy(true)
    setError('')
    try {
      setError(await onLogin(email, password) ?? '')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Sign-in failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const submitRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setBusy(true)
    try {
      const message = await onRegister({
        name: String(form.get('organization') ?? ''),
        kind: String(form.get('kind') ?? 'College') as OrganizationKind,
        city: String(form.get('city') ?? ''),
        ownerName: String(form.get('owner') ?? ''),
        ownerEmail: String(form.get('ownerEmail') ?? ''),
        password: String(form.get('password') ?? ''),
      })
      setRegistrationMessage(message)
      if (API_MODE) {
        setRegistrationEmail(String(form.get('ownerEmail') ?? '').trim().toLowerCase())
        formElement.reset()
      } else if (message.startsWith('Registration complete')) {
        formElement.reset()
      }
    } catch (requestError) {
      setRegistrationMessage(requestError instanceof Error ? requestError.message : 'Registration failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const submitRegistrationCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onVerifyRegistration(registrationEmail, registrationCode)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Email verification failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const submitResetRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setResetMessage('')
    try {
      setResetMessage(await onRequestPasswordReset(email))
      setResetCodeSent(true)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not request a password reset. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const submitPasswordReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      setResetMessage(await onResetPassword(email, resetCode, String(form.get('newPassword') ?? '')))
      setResettingPassword(false)
      setResetCodeSent(false)
      setResetCode('')
      setPassword('')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Password reset failed. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login-screen">
      <section className="login-story">
        <div className="brand"><div className="brand-mark"><GraduationCap size={23} /></div><div><div className="brand-name">Vilasat</div><div className="brand-caption">Admission assistant</div></div></div>
        <div className="login-story-content">
          <div className="login-kicker">Admission outreach, responsibly automated</div>
          <h1 className="login-headline">Every enquiry answered.<br /><em>Every consent respected.</em></h1>
          <p className="login-desc">Bring your admissions desk together. Qualify student enquiries, share approved course information, and connect interested families with a human counsellor.</p>
          <div className="login-points">
            <div className="login-point"><b>01</b><span><strong>Lead files in, clean leads out.</strong> CSV import keeps consent and source visible.</span></div>
            <div className="login-point"><b>02</b><span><strong>Compliance before every dial.</strong> Consent, DND, calling windows and opt-outs matter.</span></div>
            <div className="login-point"><b>03</b><span><strong>People take the next step.</strong> Interested students move to your counsellors.</span></div>
          </div>
        </div>
        <div style={{ color: '#91b7aa', fontSize: 10, position: 'relative', zIndex: 1 }}>{API_MODE ? 'SECURE ORGANIZATION WORKSPACE' : 'LOCAL DEMO WORKSPACE · NO LIVE CALLS'}</div>
      </section>
      <section className="login-form-wrap">
        <div className="login-form">
          <div className="eyebrow">{invitationToken ? 'Counsellor account' : 'Organization workspace'}</div>
          <h1>{registering ? registrationEmail ? 'Verify your email' : 'Register organization' : invitationToken ? 'Accept invitation' : resettingPassword ? 'Reset password' : 'Sign in'}</h1>
          <p>{registering ? registrationEmail ? `Enter the six-digit code sent to ${registrationEmail}.` : API_MODE ? 'Create a workspace for your college, consultancy, or school. Verify the owner email to activate the account.' : 'Create a local demo workspace for your college, consultancy, or school.' : invitationToken ? 'Set a password to join your organization’s counsellor team.' : resettingPassword ? resetCodeSent ? `If an active account uses ${email}, a reset code will be sent. Check that the address is spelled correctly and check your spam folder. For account security, we can’t confirm whether an email is registered.` : 'We’ll email a one-time code to the address registered with your account.' : API_MODE ? 'Sign in with your organization, counsellor, or Vilasat admin account.' : 'Use a demo account or sign in with your organization account.'}</p>
          {registering && registrationEmail ? (
            <form key="organization-email-verification" onSubmit={submitRegistrationCode}>
              <div className="field"><label htmlFor="registration-code">Email verification code</label><input id="registration-code" inputMode="numeric" autoComplete="one-time-code" value={registrationCode} onChange={(event) => setRegistrationCode(event.target.value.replace(/\D/g, '').slice(0, 6))} minLength={6} maxLength={6} required /></div>
              {registrationMessage && <div className="registration-success" role="status">{registrationMessage}</div>}
              {error && <div className="login-error" role="alert">{error}</div>}
              <button className="button button-primary login-submit" type="submit" disabled={busy || registrationCode.length !== 6}>{busy ? 'Verifying…' : 'Verify email and create workspace'} <ArrowRight size={16} /></button>
              <button className="link-button" type="button" onClick={() => { setRegistrationEmail(''); setRegistrationCode(''); setRegistrationMessage(''); setError('') }}>Back to registration details</button>
            </form>
          ) : registering ? (
            <form key="organization-registration" onSubmit={submitRegistration}>
              <div className="field"><label htmlFor="register-organization">Organization name</label><input id="register-organization" name="organization" required maxLength={100} placeholder="e.g. Sunrise Degree College" /></div>
              <div className="field"><label htmlFor="register-kind">Organization type</label><select id="register-kind" name="kind"><option>College</option><option>Consultancy</option><option>School</option></select></div>
              <div className="field"><label htmlFor="register-city">City and state</label><input id="register-city" name="city" required maxLength={100} placeholder="Hyderabad, Telangana" /></div>
              <div className="field"><label htmlFor="register-owner">Owner / admin name</label><input id="register-owner" name="owner" required maxLength={100} placeholder="Your name" /></div>
              <div className="field"><label htmlFor="register-owner-email">Owner email</label><input id="register-owner-email" name="ownerEmail" type="email" required maxLength={254} placeholder="you@organization.in" /></div>
              <div className="field"><label htmlFor="register-password">Password</label><input id="register-password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required placeholder="At least 8 characters" /></div>
              {registrationMessage && <div className={registrationMessage.startsWith('Registration complete') ? 'registration-success' : 'login-error'} role="status">{registrationMessage}</div>}
              <button className="button button-primary login-submit" type="submit" disabled={busy}><Building2 size={16} />{busy ? API_MODE ? 'Sending code…' : 'Creating workspace…' : API_MODE ? 'Verify email to continue' : 'Create workspace'}</button>
              <button className="link-button" type="button" onClick={() => { setRegistering(false); setRegistrationMessage('') }}>Back to sign in</button>
            </form>
          ) : invitationToken ? <form key="counsellor-invitation" onSubmit={submitInvitation}>
            <div className="field"><label htmlFor="invitation-password">Create password</label><input id="invitation-password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required placeholder="At least 8 characters" /></div>
            {error && <div className="login-error" role="alert">{error}</div>}
            <button className="button button-primary login-submit" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Accept invitation'} <ArrowRight size={16} /></button>
            <button type="button" className="link-button" onClick={() => {
              setInvitationToken('')
              window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`)
            }}>Back to sign in</button>
          </form> : resettingPassword ? <form key="password-reset" onSubmit={resetCodeSent ? submitPasswordReset : submitResetRequest}>
          {!resetCodeSent ? <>
            <div className="field"><label htmlFor="reset-email">Registered email</label><input id="reset-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
          </> : <>
            <div className="field"><label htmlFor="reset-code">Password reset code</label><input id="reset-code" inputMode="numeric" autoComplete="one-time-code" value={resetCode} onChange={(event) => setResetCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required minLength={6} maxLength={6} /></div>
            <div className="field"><label htmlFor="reset-new-password">New password</label><input id="reset-new-password" name="newPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required placeholder="At least 8 characters" /></div>
          </>}
          {resetMessage && <div className="registration-success" role="status">{resetMessage}</div>}
          {error && <div className="login-error" role="alert">{error}</div>}
          <button className="button button-primary login-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : resetCodeSent ? 'Reset password' : 'Send reset code'} <ArrowRight size={16} /></button>
          {resetCodeSent && <button type="button" className="link-button" onClick={() => { setResetCodeSent(false); setResetCode(''); setResetMessage(''); setError('') }}>Use a different email</button>}
          <button type="button" className="link-button" onClick={() => { setResettingPassword(false); setResetCodeSent(false); setResetMessage(''); setError('') }}>Back to sign in</button>
          </form> : <form key="demo-sign-in" onSubmit={submit}>
          <div className="field"><label htmlFor="login-email">Work email</label><input id="login-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
          <div className="field"><label htmlFor="login-password">Password</label><div className="password-input-wrap"><input id="login-password" type={passwordVisible ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button className="password-visibility" type="button" aria-label={passwordVisible ? 'Hide password' : 'Show password'} aria-pressed={passwordVisible} onClick={() => setPasswordVisible((visible) => !visible)}><span>{passwordVisible ? 'Hide' : 'Show'}</span>{passwordVisible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></div>
          {resetMessage && <div className="registration-success" role="status">{resetMessage}</div>}
          {error && <div className="login-error">{error}</div>}
          <button className="button button-primary login-submit" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Enter workspace'} <ArrowRight size={16} /></button>
          {API_MODE && <button type="button" className="link-button" onClick={() => { setResettingPassword(true); setResetCodeSent(false); setResetMessage(''); setError('') }}>Forgot password?</button>}
          {!API_MODE && <div className="demo-accounts">
            <span>Demo accounts</span>
            <div className="demo-account-grid">
              <button type="button" className="demo-account" onClick={async () => { setEmail('superadmin@vilasat.ai'); setPassword('demo-access'); setError(await onLogin('superadmin@vilasat.ai', 'demo-access') ?? '') }}><strong>Super Admin</strong><small>Platform operations</small></button>
              <button type="button" className="demo-account" onClick={async () => { setEmail('admin@vilasat.ai'); setPassword('demo-access'); setError(await onLogin('admin@vilasat.ai', 'demo-access') ?? '') }}><strong>Admin</strong><small>Ananya · owner</small></button>
              <button type="button" className="demo-account" onClick={async () => { setEmail('counselor@vilasat.ai'); setPassword('demo-access'); setError(await onLogin('counselor@vilasat.ai', 'demo-access') ?? '') }}><strong>Counsellor</strong><small>Priya · callbacks</small></button>
            </div>
          </div>}
          <button type="button" className="button button-secondary register-button" onClick={() => { setRegistering(true); setError('') }}><Building2 size={15} />Register your organization</button>
          <div className="privacy-note"><LockKeyhole size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />{API_MODE ? 'Your account is authenticated by the organization API.' : 'Local demo only: accounts and organization data are stored in this browser, not authenticated or shared through a server.'}</div>
          </form>}
        </div>
      </section>
    </main>
  )
}

// Shared page header and platform organization-management screens.
function PageIntro({ eyebrow, title, description, actions }: {
  eyebrow?: string
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <div className="page-intro">
      <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1><p>{description}</p></div>
      {actions && <div className="intro-actions">{actions}</div>}
    </div>
  )
}

function OrganizationsPage({ organizations, team, workspaces, onStatusChange }: {
  organizations: Organization[]
  team: TeamMember[]
  workspaces: Record<string, WorkspaceData>
  onStatusChange: (id: string, status: OrganizationStatus) => void
}) {
  const approved = organizations.filter((organization) => organization.status === 'Approved').length
  const suspended = organizations.filter((organization) => organization.status === 'Suspended').length
  return (
    <>
      <PageIntro eyebrow="Platform administration" title="Organizations" description="View college, consultancy, and school workspaces and manage their access." />
      <div className="demo-banner"><ShieldAlert size={16} /><span><strong>Local demo administration.</strong> Organization registration creates access in this browser only. It does not verify an institution, create hosted accounts, or send an email.</span></div>
      <div className="grid kpi-grid">
        <Kpi label="All organizations" value={organizations.length} sub="Registered in this browser" color="#138475" soft="#e3f2ea" icon={Building2} />
        <Kpi label="Active organizations" value={approved} sub="Ready to use the workspace" color="#5881b2" soft="#e8effa" icon={CheckCircle2} />
        <Kpi label="Suspended" value={suspended} sub="Access currently disabled" color="#d58b39" soft="#fbf0d9" icon={ShieldAlert} />
        <Kpi label="Counsellor accounts" value={team.length} sub="Across registered organizations" color="#7654a8" soft="#f0eafa" icon={UsersRound} />
      </div>
      <div className="table-panel"><div className="table-wrap">
        <table><thead><tr><th>Organization</th><th>Type</th><th>Subscription</th><th>Owner / email</th><th>City</th><th>Leads</th><th>Team</th><th>Registered</th><th>Status / action</th></tr></thead>
          <tbody>{organizations.map((organization) => {
            const workspace = workspaces[organization.id] ?? organizationWorkspace()
            const members = team.filter((member) => member.organizationId === organization.id)
            return <tr key={organization.id}>
              <td><strong>{organization.name}</strong></td><td>{organization.kind}</td>
              <td>{organization.subscriptionPlan
                ? <>{subscriptionPlans.find((plan) => plan.id === organization.subscriptionPlan)?.name ?? 'Unknown'}<br /><span className="muted">{subscriptionPlans.find((plan) => plan.id === organization.subscriptionPlan)?.monthlyPrice ?? ''}/month</span></>
                : <span className="muted">Not subscribed</span>}</td>
              <td>{organization.ownerName}<br /><span className="muted">{organization.ownerEmail}</span></td>
              <td>{organization.city}</td><td>{workspace.leads.length}</td><td>{members.length}</td><td>{organization.created}</td>
              <td><div className="organization-actions"><Badge>{organization.status}</Badge>
                {organization.status === 'Approved' && <button type="button" className="button button-danger button-small" onClick={() => onStatusChange(organization.id, 'Suspended')}>Suspend</button>}
                {organization.status === 'Suspended' && <button type="button" className="button button-secondary button-small" onClick={() => onStatusChange(organization.id, 'Approved')}>Reactivate</button>}
              </div></td>
            </tr>
          })}</tbody>
        </table>
      </div>
        {!organizations.length && <EmptyState title="No organizations registered" detail="Registered workspaces will appear here." />}
      </div>
    </>
  )
}

// Subscription usage and organization team-management screens.
function PlansUsagePage({ organization, calls, onSelectPlan, onTestCall, apiMode, apiUsage }: {
  organization: Organization
  calls: CallRecord[]
  onSelectPlan: (planId: SubscriptionPlanId) => void | Promise<void>
  onTestCall: () => void
  apiMode: boolean
  apiUsage: ApiUsage | null
}) {
  const activePlan = subscriptionPlans.find((plan) => plan.id === organization.subscriptionPlan)
  const now = new Date()
  const periodLabel = apiUsage?.period ?? now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
  const usedSeconds = calls
    .filter((call) => {
      const callDate = new Date(call.created)
      return callDate.getFullYear() === now.getFullYear() && callDate.getMonth() === now.getMonth()
    })
    .reduce((total, call) => {
      const [minutes, seconds] = call.duration.split(':').map(Number)
      return total + minutes * 60 + (seconds || 0)
    }, 0)
  const usedMinutes = apiUsage?.minutesUsed ?? Math.ceil(usedSeconds / 60)
  const overageMinutes = apiUsage?.overageMinutes ?? (activePlan?.includedMinutes === null || activePlan?.includedMinutes === undefined
    ? 0
    : Math.max(0, usedMinutes - activePlan.includedMinutes))
  const estimatedOverage = apiUsage
    ? apiUsage.estimatedOveragePaise === null ? null : apiUsage.estimatedOveragePaise / 100
    : activePlan?.extraUsageRate === null || activePlan?.extraUsageRate === undefined
    ? null
    : overageMinutes * activePlan.extraUsageRate

  return (
    <>
      <PageIntro eyebrow="Calling services" title="Plans & usage" description="Review monthly calling allowances and choose a plan when you are ready to use calling services." />
      <div className="demo-banner"><CreditCard size={16} /><span><strong>{apiMode ? 'Razorpay subscription billing.' : 'Demo billing only.'}</strong> {apiMode ? 'Subscription status updates after the verified payment-provider webhook. Call usage and overage are estimates until real telephony usage is connected.' : 'Plan choice and minute totals are stored in this browser. Payments, subscriptions, provider call metering, and overage billing are not connected.'}</span></div>
      <section className="panel plan-usage-panel">
        <div className="panel-heading"><div><h2>{activePlan ? `${activePlan.name} plan` : 'No calling plan selected'}</h2><p>{periodLabel} · {activePlan ? activePlan.monthlyPrice + (activePlan.includedMinutes === null ? '' : ' / month') : 'Choose a plan to enable calling'}</p></div><Badge>{activePlan ? apiUsage?.subscriptionStatus ?? (apiMode ? 'Active' : 'Selected for demo') : 'Not subscribed'}</Badge></div>
        <div className="plan-usage-stats">
          <div><span>Minutes used</span><strong>{usedMinutes}</strong></div>
          <div><span>Included minutes</span><strong>{activePlan?.includedMinutes?.toLocaleString('en-IN') ?? (activePlan ? 'Custom' : '—')}</strong></div>
          <div><span>Minutes over allowance</span><strong>{!activePlan ? '—' : activePlan.includedMinutes === null ? 'Custom' : overageMinutes}</strong></div>
          <div><span>Estimated extra usage</span><strong>{estimatedOverage === null ? (activePlan ? 'Negotiated' : '—') : `₹${estimatedOverage.toFixed(2)}`}</strong></div>
        </div>
        {activePlan?.includedMinutes !== null && activePlan?.includedMinutes !== undefined && <div className="usage-meter" aria-label={`${Math.min(100, Math.round(usedMinutes / activePlan.includedMinutes * 100))}% of included minutes used`}><span style={{ width: `${Math.min(100, usedMinutes / activePlan.includedMinutes * 100)}%` }} /></div>}
        <p className="field-hint">{apiMode ? 'Usage is based on persisted call records. Live telephony metering and collection of overage charges are not yet connected.' : 'Usage is calculated from this browser’s saved demo call records. It is not a bill or a live provider usage meter.'}</p>
        {activePlan && !apiMode && <button className="button button-primary" type="button" onClick={onTestCall}><PhoneCall size={15} />Test a call</button>}
      </section>
      <div className="plan-card-grid">
        {subscriptionPlans.map((plan) => {
          const isCurrent = organization.subscriptionPlan === plan.id
          const allowance = plan.includedMinutes === null ? 'Custom volume' : `${plan.includedMinutes.toLocaleString('en-IN')} minutes`
          const overageRate = plan.extraUsageRate === null ? 'Negotiated rate' : `₹${plan.extraUsageRate.toFixed(plan.extraUsageRate % 1 ? 2 : 0)}/min`
          return (
            <section className={`panel plan-card${isCurrent ? ' current' : ''}`} key={plan.id}>
              {isCurrent && <Badge>Current plan</Badge>}
              <h2>{plan.name}</h2>
              <div className="plan-price">{plan.monthlyPrice}<small>{plan.monthlyPrice === 'Custom' ? '' : ' / month'}</small></div>
              <dl className="plan-details"><dt>Included calls</dt><dd>{allowance}</dd><dt>Additional usage</dt><dd>{overageRate}</dd></dl>
              <button type="button" className={`button ${isCurrent ? 'button-secondary' : 'button-primary'}`} disabled={isCurrent} onClick={() => void onSelectPlan(plan.id)}>{isCurrent ? 'Selected' : plan.id === 'enterprise' ? 'Contact sales' : apiMode ? 'Subscribe' : 'Select for demo'}</button>
            </section>
          )
        })}
      </div>
    </>
  )
}

function TeamPage({ members, invitations, workspace, onAdd, onToggle, apiMode }: {
  members: TeamMember[]
  invitations: TeamInvitation[]
  workspace: WorkspaceData
  onAdd: (name: string, email: string) => Promise<string | undefined>
  onToggle: (memberId: string) => void
  apiMode: boolean
}) {
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setBusy(true)
    setFormError('')
    setNotice('')
    try {
      const error = await onAdd(String(form.get('name') ?? ''), String(form.get('email') ?? ''))
      setFormError(error ?? '')
      if (!error) {
        formElement.reset()
        setNotice(apiMode ? 'Invitation email sent. It expires in 48 hours.' : 'Counsellor added to the local demo.')
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <PageIntro eyebrow="Organization team" title="Counsellors" description={apiMode ? 'Invite counsellors by email, manage their access, and review assigned-lead and follow-up activity.' : 'Add counsellor demo accounts, activate or deactivate access, and review their assigned-lead and follow-up activity.'} />
      {apiMode
        ? <div className="demo-banner"><LockKeyhole size={16} /><span><strong>Invitation-only access.</strong> Counsellors receive a secure, single-use registration link by email. It expires after 48 hours.</span></div>
        : <div className="demo-banner"><LockKeyhole size={16} /><span><strong>Account provisioning is local.</strong> New counsellors can sign into this browser using their email and any non-empty demo password. No invitation or password is sent, and this is not production authentication.</span></div>}
      <div className="grid dashboard-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Team activity</h2><p>Workload in this organization's workspace</p></div><Badge>{members.filter((member) => member.active).length} active</Badge></div>
          <div className="table-wrap">
            <table><thead><tr><th>Counsellor</th><th>Access</th><th>Assigned leads</th><th>Calls</th><th>Appointments</th><th>Manage</th></tr></thead>
              <tbody>{members.map((member) => {
                const leadIds = new Set(workspace.leads.filter((lead) => lead.assignedCounselor === member.name).map((lead) => lead.id))
                const calls = workspace.calls.filter((call) => leadIds.has(call.leadId)).length
                const appointments = workspace.appointments.filter((appointment) => appointment.counselor === member.name).length
                return <tr key={member.id}>
                  <td><strong>{member.name}</strong><br /><span className="muted">{member.email}</span></td>
                  <td><Badge>{member.active ? 'Active' : 'Inactive'}</Badge></td>
                  <td>{leadIds.size}</td><td>{calls}</td><td>{appointments}</td>
                  <td><button type="button" className={`button button-small ${member.active ? 'button-danger' : 'button-secondary'}`} onClick={() => onToggle(member.id)}>{member.active ? 'Deactivate' : 'Activate'}</button></td>
                </tr>
              })}</tbody>
            </table>
          </div>
          {!members.length && <EmptyState title="No counsellors added" detail="Add team members using the form." />}
          {apiMode && invitations.length > 0 && <div style={{ marginTop: 20 }}>
            <h3>Pending invitations</h3>
            <div className="table-wrap">
              <table><thead><tr><th>Counsellor</th><th>Email</th><th>Expires</th></tr></thead>
                <tbody>{invitations.map((invite) => <tr key={invite.id}>
                  <td>{invite.name}</td><td>{invite.email}</td><td>{new Date(invite.expiresAt).toLocaleString()}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </div>}
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>{apiMode ? 'Invite a counsellor' : 'Add a counsellor'}</h2><p>{apiMode ? 'They will set their own password using the emailed link.' : 'Provision access to this organization'}</p></div><UserRoundPlus size={18} color="var(--green)" /></div>
          <form onSubmit={submit}>
            <div className="form-grid">
              <div className="field full"><label htmlFor="team-name">Counsellor name</label><input id="team-name" name="name" required maxLength={100} placeholder="e.g. Riya Kumar" /></div>
              <div className="field full"><label htmlFor="team-email">Work email</label><input id="team-email" name="email" type="email" required maxLength={254} placeholder="riya@college.in" /></div>
            </div>
            {apiMode && <p className="muted" style={{ fontSize: 12 }}>Sending another invitation to the same address replaces the previous link.</p>}
            {formError && <div className="login-error">{formError}</div>}
            {notice && <div className="registration-success" role="status">{notice}</div>}
            <button type="submit" className="button button-primary" style={{ marginTop: 14 }} disabled={busy}><Plus size={15} />{busy ? 'Sending invitation…' : apiMode ? 'Send invitation' : 'Add counsellor'}</button>
          </form>
        </section>
      </div>
    </>
  )
}

// Main application state, role-scoped workspace selection, and page lifecycle.
function App() {
  const [workspaces, setWorkspaces] = useState<Record<string, WorkspaceData>>(() => API_MODE ? {} : readWorkspaces())
  const [organizations, setOrganizations] = useState<Organization[]>(() => API_MODE ? [] : readOrganizations())
  const [team, setTeam] = useState<TeamMember[]>(() => API_MODE ? [] : readTeam())
  const [invitations, setInvitations] = useState<TeamInvitation[]>([])
  const [session, setSession] = useState<DemoSession | null>(() => API_MODE ? null : readSession())
  const [apiUsage, setApiUsage] = useState<ApiUsage | null>(null)
  const [platformAnalytics, setPlatformAnalytics] = useState<PlatformAnalytics | null>(null)
  const [platformPayments, setPlatformPayments] = useState<PlatformPayment[]>([])
  const [platformLoading, setPlatformLoading] = useState(false)
  const [platformError, setPlatformError] = useState('')
  const [apiReady, setApiReady] = useState(!API_MODE)
  const [selectedOrganizationId, setSelectedOrganizationId] = useState(
    () => readOrganizations().find((organization) => organization.status === 'Approved')?.id ?? DEMO_ORGANIZATION_ID,
  )
  const user = session?.role ?? null
  const activeOrganizationId = user === 'Super Admin'
    ? selectedOrganizationId
    : session?.organizationId ?? DEMO_ORGANIZATION_ID
  const activeOrganization = organizations.find((organization) => organization.id === activeOrganizationId) ?? initialOrganizations[0]
  const workspace = workspaces[activeOrganizationId] ?? organizationWorkspace()
  const setWorkspace = (update: WorkspaceData | ((previous: WorkspaceData) => WorkspaceData)) => {
    setWorkspaces((previous) => ({
      ...previous,
      [activeOrganizationId]: typeof update === 'function' ? update(previous[activeOrganizationId] ?? organizationWorkspace()) : update,
    }))
  }
  const [page, setPage] = useState<PageKey>(() => {
    const key = window.location.hash.replace('#/', '') as PageKey
    return navigation.some((item) => item.key === key) ? key : 'overview'
  })
  const [toast, setToast] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('All statuses')
  const [sourceFilter, setSourceFilter] = useState('All sources')
  const [modal, setModal] = useState<'lead' | 'campaign' | 'appointment' | 'knowledge' | 'call' | 'lead-detail' | null>(null)
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null)
  const [callCampaign, setCallCampaign] = useState('Manual test call')
  const [knowledgeQuery, setKnowledgeQuery] = useState('')
  const [knowledgeAnswer, setKnowledgeAnswer] = useState<KnowledgeItem | null | undefined>(undefined)
  const [callSearch, setCallSearch] = useState('')
  const [appointmentFilter, setAppointmentFilter] = useState('All')
  const fileInput = useRef<HTMLInputElement>(null)

  // Load platform metrics, persist demo data, restore sessions, and sync navigation.
  useEffect(() => {
    if (!API_MODE || user !== 'Super Admin' || !['platform-analytics', 'payments', 'revenue'].includes(page)) return
    let cancelled = false
    const load = async () => {
      setPlatformLoading(true)
      setPlatformError('')
      try {
        if (page === 'payments') {
          const result = await apiRequest<{ payments: PlatformPayment[] }>('/v1/platform/payments')
          if (!cancelled) setPlatformPayments(result.payments)
        } else {
          const result = await apiRequest<PlatformAnalytics>('/v1/platform/analytics')
          if (!cancelled) setPlatformAnalytics(result)
        }
      } catch (error) {
        if (!cancelled) setPlatformError(error instanceof Error ? error.message : 'Platform information could not be loaded.')
      } finally {
        if (!cancelled) setPlatformLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [page, user])

  useEffect(() => {
    if (API_MODE) return
    try {
      localStorage.setItem(WORKSPACES_KEY, JSON.stringify(workspaces))
      if (workspaces[DEMO_ORGANIZATION_ID]) localStorage.setItem(STORAGE_KEY, JSON.stringify(workspaces[DEMO_ORGANIZATION_ID]))
    } catch (error) {
      console.error('Unable to save tenant workspaces to local storage.', error)
      setToast('Could not save this update in browser storage. Export important data before closing.')
    }
  }, [workspaces])

  useEffect(() => {
    if (API_MODE) return
    try {
      localStorage.setItem(ORGANIZATIONS_KEY, JSON.stringify(organizations))
    } catch (error) {
      console.error('Unable to save local organizations.', error)
      setToast('Could not save organization changes in browser storage.')
    }
  }, [organizations])

  useEffect(() => {
    if (API_MODE) return
    try {
      localStorage.setItem(TEAM_KEY, JSON.stringify(team))
    } catch (error) {
      console.error('Unable to save local team members.', error)
      setToast('Could not save team changes in browser storage.')
    }
  }, [team])

  useEffect(() => {
    if (API_MODE || !session || session.role === 'Super Admin') return
    const organization = organizations.find((item) => item.id === session.organizationId)
    const member = session.role === 'Counselor' ? team.find((item) => item.email.toLowerCase() === session.email.toLowerCase()) : undefined
    if (organization?.status === 'Approved' && (session.role !== 'Counselor' || member?.active)) return
    setSession(null)
    try {
      localStorage.removeItem(SESSION_KEY)
    } catch (error) {
      console.error('Unable to clear inactive local demo session.', error)
    }
  }, [organizations, session, team])

  useEffect(() => {
    if (!API_MODE) return
    let active = true
    const restoreSession = async () => {
      try {
        const result = await apiRequest<{ session: ApiSession; organization: ApiOrganization | null }>('/v1/auth/me')
        if (result.session.role === 'platform_admin') {
          const platformResult = await apiRequest<{ organizations: ApiOrganization[] }>('/v1/platform/organizations')
          if (!active) return
          const platformOrganizations = platformResult.organizations.map(mapApiOrganization)
          setSession(mapApiSession(result.session))
          setOrganizations(platformOrganizations)
          setSelectedOrganizationId(platformOrganizations.find((organization) => organization.status === 'Approved')?.id ?? DEMO_ORGANIZATION_ID)
          setPage('organizations')
          if (window.location.hash !== '#/organizations') window.location.hash = '/organizations'
          return
        }
        if (!result.organization) throw new Error('Your account is not linked to an organization.')
        const tenant = mapApiOrganization(result.organization)
        const data = await loadApiOrganizationData(tenant.id)
        const apiTeam = result.session.role === 'counselor' ? null : await loadApiTeam()
        if (!active) return
        setSession(mapApiSession(result.session))
        setOrganizations([tenant])
        setWorkspaces((previous) => ({ ...previous, [tenant.id]: data.workspace }))
        setApiUsage(data.usage)
        setTeam(apiTeam?.members ?? [])
        setInvitations(apiTeam?.invitations ?? [])
      } catch (error) {
        if (active && !(error instanceof Error && error.message === 'Sign in is required.')) {
          setToast(error instanceof Error ? error.message : 'Unable to restore the organization session.')
        }
      } finally {
        if (active) setApiReady(true)
      }
    }
    void restoreSession()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!API_MODE || !apiReady || !session?.organizationId || session.role === 'Super Admin' || session.role === 'Counselor') return
    const tenantId = session.organizationId
    const timer = window.setTimeout(() => {
      void apiRequest(`/v1/workspaces/${encodeURIComponent(tenantId)}`, {
        method: 'PUT',
        body: JSON.stringify(workspaces[tenantId] ?? organizationWorkspace()),
      }).catch((error: unknown) => {
        setToast(error instanceof Error ? `Workspace save failed: ${error.message}` : 'Workspace save failed.')
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [apiReady, session, workspaces])

  useEffect(() => {
    const onHashChange = () => {
      const key = window.location.hash.replace('#/', '') as PageKey
      const roleNavigation = user === 'Counselor' ? counselorNavigation : user === 'Super Admin' ? navigation : adminNavigation
      const allowedNavigation = API_MODE && user === 'Super Admin'
        ? roleNavigation.filter((item) => ['organizations', 'platform-analytics', 'payments', 'revenue'].includes(item.key))
        : roleNavigation
      if (allowedNavigation.some((item) => item.key === key)) setPage(key)
      else {
        setPage('overview')
        window.location.hash = '/overview'
      }
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [user])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 3500)
    return () => window.clearTimeout(timer)
  }, [toast])

  // Build role-scoped lists and metrics consumed by the screens below.
  const counselorName = session?.name ?? 'Priya Nair'
  const roleLeads = useMemo(
    () => user === 'Counselor'
      ? workspace.leads.filter((lead) => lead.assignedCounselor === counselorName)
      : workspace.leads,
    [counselorName, user, workspace.leads],
  )
  const consentedLeads = useMemo(() => roleLeads.filter((lead) => lead.consent && !['Opted out', 'Not interested'].includes(lead.status)), [roleLeads])
  const filteredLeads = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return roleLeads.filter((lead) => {
      const matchesQuery = !normalized || [lead.name, lead.course, lead.source, lead.city].some((value) => value.toLowerCase().includes(normalized)) || lead.phone.includes(normalized)
      const matchesStatus = statusFilter === 'All statuses' || lead.status === statusFilter
      const matchesSource = sourceFilter === 'All sources' || lead.source === sourceFilter
      return matchesQuery && matchesStatus && matchesSource
    })
  }, [query, roleLeads, sourceFilter, statusFilter])
  const connectedCount = workspace.calls.filter((call) => call.outcome !== 'No conversation').length
  const connectRate = workspace.calls.length ? Math.round((connectedCount / workspace.calls.length) * 100) : 0

  // Keep the selected page and browser URL aligned with the user's allowed navigation.
  const navigate = (next: PageKey) => {
    const roleNavigation = user === 'Counselor' ? counselorNavigation : user === 'Super Admin' ? navigation : adminNavigation
    const allowedNavigation = API_MODE && user === 'Super Admin'
      ? roleNavigation.filter((item) => ['organizations', 'platform-analytics', 'payments', 'revenue'].includes(item.key))
      : roleNavigation
    if (!allowedNavigation.some((item) => item.key === next)) {
      setPage('overview')
      window.location.hash = '/overview'
      return
    }
    setPage(next)
    if (window.location.hash !== `#/${next}`) window.location.hash = `/${next}`
  }

  // Authentication actions: apply sessions, sign in/out, register, and recover accounts.
  const applyApiSession = async (result: { session: ApiSession; organization: ApiOrganization | null }) => {
    if (result.session.role === 'platform_admin') {
      const platformResult = await apiRequest<{ organizations: ApiOrganization[] }>('/v1/platform/organizations')
      const platformOrganizations = platformResult.organizations.map(mapApiOrganization)
      setSession(mapApiSession(result.session))
      setOrganizations(platformOrganizations)
      setTeam([])
      setInvitations([])
      setSelectedOrganizationId(platformOrganizations.find((organization) => organization.status === 'Approved')?.id ?? DEMO_ORGANIZATION_ID)
      setApiReady(true)
      setPage('organizations')
      if (window.location.hash !== '#/organizations') window.location.hash = '/organizations'
      return
    }
    if (!result.organization) throw new Error('Your account is not linked to an organization.')
    const tenant = mapApiOrganization(result.organization)
    const data = await loadApiOrganizationData(tenant.id)
    const apiTeam = result.session.role === 'counselor' ? null : await loadApiTeam()
    setOrganizations([tenant])
    setWorkspaces((previous) => ({ ...previous, [tenant.id]: data.workspace }))
    setApiUsage(data.usage)
    setSession(mapApiSession(result.session))
    setTeam(apiTeam?.members ?? [])
    setInvitations(apiTeam?.invitations ?? [])
    setApiReady(true)
    setPage('overview')
    if (window.location.hash !== '#/overview') window.location.hash = '/overview'
  }

  const signIn = async (email: string, password: string): Promise<string | undefined> => {
    if (API_MODE) {
      const result = await apiRequest<{ session: ApiSession; organization: ApiOrganization | null }>('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      await applyApiSession(result)
      return undefined
    }
    const normalizedEmail = email.trim().toLowerCase()
    let nextSession: DemoSession | undefined
    if (normalizedEmail === 'superadmin@vilasat.ai') {
      nextSession = { role: 'Super Admin', organizationId: DEMO_ORGANIZATION_ID, name: 'Platform team', email: normalizedEmail }
    } else {
    const organization = organizations.find((item) => item.ownerEmail.toLowerCase() === normalizedEmail)
    if (organization && organization.status !== 'Approved') {
      return `This organization is ${organization.status.toLowerCase()}. Contact support for assistance.`
    }
      if (organization?.status === 'Approved') {
        nextSession = { role: 'Admin', organizationId: organization.id, name: organization.ownerName, email: normalizedEmail }
      } else {
        const member = team.find((item) => item.email.toLowerCase() === normalizedEmail)
        const memberOrganization = organizations.find((item) => item.id === member?.organizationId)
        if (member && !member.active) return 'This counsellor account is inactive. Ask your organization owner for help.'
        if (member && memberOrganization?.status === 'Approved') {
          nextSession = { role: 'Counselor', organizationId: member.organizationId, name: member.name, email: normalizedEmail }
        }
      }
    }
    if (!nextSession) return 'No active demo account matches this email. Register an organization or use a demo account.'
    setSession(nextSession)
    if (nextSession.role === 'Super Admin') {
      setSelectedOrganizationId(organizations.find((item) => item.status === 'Approved')?.id ?? DEMO_ORGANIZATION_ID)
    }
    setPage('overview')
    if (window.location.hash !== '#/overview') window.location.hash = '/overview'
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession))
    } catch (error) {
      console.error('Unable to save local demo session.', error)
    }
    return undefined
  }

  const signOut = () => {
    if (API_MODE) {
      void apiRequest('/v1/auth/logout', { method: 'POST' }).catch((error: unknown) => {
        setToast(error instanceof Error ? `Sign-out failed: ${error.message}` : 'Sign-out failed.')
      })
    }
    setSession(null)
    setApiUsage(null)
    setTeam([])
    setInvitations([])
    setPage('overview')
    try {
      localStorage.removeItem(SESSION_KEY)
    } catch (error) {
      console.error('Unable to clear local demo session.', error)
    }
  }

  const registerOrganization = async (registration: OrganizationRegistration): Promise<string> => {
    if (API_MODE) {
      const result = await apiRequest<{ message: string }>('/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify(registration),
      })
      return result.message
    }
    if (!registration.name.trim() || !registration.city.trim() || !registration.ownerName.trim() || !registration.ownerEmail.trim()) {
      return 'Complete each organization and owner field before submitting.'
    }
    if (organizations.some((organization) => organization.name.trim().toLowerCase() === registration.name.trim().toLowerCase())) {
      return 'An organization with this name is already registered.'
    }
    if (organizations.some((organization) => organization.ownerEmail.toLowerCase() === registration.ownerEmail.trim().toLowerCase())
      || team.some((member) => member.email.toLowerCase() === registration.ownerEmail.trim().toLowerCase())) {
      return 'This email is already linked to an account.'
    }
    const organization: Organization = {
      ...registration,
      id: makeId('org'),
      ownerEmail: registration.ownerEmail.trim().toLowerCase(),
      name: registration.name.trim(),
      ownerName: registration.ownerName.trim(),
      city: registration.city.trim(),
      status: 'Approved',
      created: today(),
    }
    setOrganizations((previous) => [organization, ...previous])
    setWorkspaces((previous) => ({ ...previous, [organization.id]: organizationWorkspace() }))
    const nextSession: DemoSession = {
      role: 'Admin',
      organizationId: organization.id,
      name: organization.ownerName,
      email: organization.ownerEmail,
    }
    setSession(nextSession)
    setPage('overview')
    if (window.location.hash !== '#/overview') window.location.hash = '/overview'
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession))
    } catch (error) {
      console.error('Unable to save local demo session.', error)
    }
    return 'Registration complete. Your organization workspace is ready.'
  }

  const verifyOrganizationEmail = async (email: string, code: string): Promise<void> => {
    const result = await apiRequest<{ session: ApiSession; organization: ApiOrganization }>('/v1/auth/verify-registration', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    })
    await applyApiSession(result)
  }

  const requestPasswordReset = async (email: string): Promise<string> => {
    const result = await apiRequest<{ message: string }>('/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
    return result.message
  }

  const resetPassword = async (email: string, code: string, password: string): Promise<string> => {
    const result = await apiRequest<{ message: string }>('/v1/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, code, password }),
    })
    return result.message
  }

  const acceptCounselorInvitation = async (token: string, password: string): Promise<void> => {
    const result = await apiRequest<{ session: ApiSession; organization: ApiOrganization }>('/v1/auth/accept-invitation', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    })
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`)
    await applyApiSession(result)
  }

  // Organization, subscription, and team administration actions.
  const updateOrganizationStatus = async (id: string, status: OrganizationStatus) => {
    if (API_MODE) {
      try {
        await apiRequest(`/v1/platform/organizations/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: status === 'Suspended' ? 'suspended' : 'active' }),
        })
        const result = await apiRequest<{ organizations: ApiOrganization[] }>('/v1/platform/organizations')
        const updatedOrganizations = result.organizations.map(mapApiOrganization)
        setOrganizations(updatedOrganizations)
        if (status === 'Suspended' && selectedOrganizationId === id) {
          setSelectedOrganizationId(updatedOrganizations.find((organization) => organization.status === 'Approved')?.id ?? DEMO_ORGANIZATION_ID)
        }
        setToast(`Organization status updated to ${status.toLowerCase()}.`)
      } catch (error) {
        setToast(error instanceof Error ? `Organization update failed: ${error.message}` : 'Organization update failed.')
      }
      return
    }
    setOrganizations((previous) => previous.map((organization) => organization.id === id ? { ...organization, status } : organization))
    if (status !== 'Approved' && selectedOrganizationId === id) {
      setSelectedOrganizationId(organizations.find((organization) => organization.id !== id && organization.status === 'Approved')?.id ?? DEMO_ORGANIZATION_ID)
    }
    setToast(`Organization status updated to ${status.toLowerCase()}.`)
  }

  const selectSubscriptionPlan = async (planId: SubscriptionPlanId) => {
    if (!subscriptionPlans.some((plan) => plan.id === planId)) {
      setToast('Choose a valid calling plan.')
      return
    }
    if (API_MODE) {
      try {
        if (planId === 'enterprise') {
          setToast('Enterprise pricing requires a negotiated quote. Contact your account representative.')
          return
        }
        const result = await apiRequest<{ subscriptionId: string; shortUrl: string | null }>('/v1/billing/subscription', {
          method: 'POST',
          body: JSON.stringify({ planId }),
        })
        if (!result.shortUrl) {
          setToast('Subscription created, but the payment provider did not return a checkout link. Contact support.')
          return
        }
        window.location.assign(result.shortUrl)
      } catch (error) {
        setToast(error instanceof Error ? `Subscription could not be started: ${error.message}` : 'Subscription could not be started.')
      }
      return
    }
    setOrganizations((previous) => previous.map((organization) =>
      organization.id === activeOrganizationId ? { ...organization, subscriptionPlan: planId } : organization,
    ))
    setToast('Plan saved for this local demo organization. No payment was collected.')
  }

  const addTeamMember = async (name: string, email: string): Promise<string | undefined> => {
    if (!name.trim() || !email.trim()) return 'Enter the counsellor name and work email.'
    const normalizedEmail = email.trim().toLowerCase()
    if (API_MODE) {
      if (!session?.organizationId) return 'Your account is not linked to an organization.'
      try {
        await apiRequest(`/v1/organizations/${encodeURIComponent(session.organizationId)}/invitations`, {
          method: 'POST',
          body: JSON.stringify({ name: name.trim(), email: normalizedEmail }),
        })
        let refreshFailed = false
        try {
          const apiTeam = await loadApiTeam()
          setTeam(apiTeam.members)
          setInvitations(apiTeam.invitations)
        } catch (error) {
          refreshFailed = true
          setToast(error instanceof Error
            ? `Invitation sent, but the team list could not refresh: ${error.message}`
            : 'Invitation sent, but the team list could not refresh.')
        }
        if (!refreshFailed) setToast(`Invitation sent to ${normalizedEmail}.`)
        return undefined
      } catch (error) {
        return error instanceof Error ? error.message : 'Counsellor invitation could not be sent.'
      }
    }
    if (team.some((member) => member.email.toLowerCase() === normalizedEmail)
      || organizations.some((organization) => organization.ownerEmail.toLowerCase() === normalizedEmail)) {
      return 'This email is already used by an account.'
    }
    setTeam((previous) => [...previous, {
      id: makeId('team'),
      organizationId: activeOrganizationId,
      name: name.trim(),
      email: normalizedEmail,
      active: true,
      created: today(),
    }])
    setToast(`${name.trim()} added to the organization team.`)
    return undefined
  }

  const toggleTeamMember = async (memberId: string) => {
    if (API_MODE) {
      const member = team.find((item) => item.id === memberId)
      if (!member) return
      try {
        await apiRequest(`/v1/team/${encodeURIComponent(memberId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ active: !member.active }),
        })
        try {
          const apiTeam = await loadApiTeam()
          setTeam(apiTeam.members)
          setInvitations(apiTeam.invitations)
        } catch (error) {
          setToast(error instanceof Error
            ? `Counsellor access updated, but the team list could not refresh: ${error.message}`
            : 'Counsellor access updated, but the team list could not refresh.')
        }
      } catch (error) {
        setToast(error instanceof Error ? `Counsellor update failed: ${error.message}` : 'Counsellor update failed.')
      }
      return
    }
    setTeam((previous) => previous.map((member) => member.id === memberId && member.organizationId === activeOrganizationId
      ? { ...member, active: !member.active }
      : member))
  }

  const resetActiveWorkspace = () => {
    setWorkspace(activeOrganizationId === DEMO_ORGANIZATION_ID ? defaultWorkspace : organizationWorkspace())
    setToast('Organization workspace reset to its starting data.')
  }

  // Guard and run the local call simulation, then save its follow-up records.
  const showCallDemo = (lead?: Lead, campaign = 'Manual test call'): boolean => {
    if (API_MODE) {
      setToast('Live voice calling is not connected yet. No call was placed.')
      return false
    }
    if (!activeOrganization.subscriptionPlan) {
      setToast('Choose a calling plan before using the demo calling service.')
      navigate('plans')
      return false
    }
    const target = lead ?? consentedLeads[0]
    if (!target) {
      setToast('There is no consented lead available for a demo call. Add or import a lead with consent first.')
      return false
    }
    if (!target.consent || ['Opted out', 'Not interested'].includes(target.status)) {
      setToast('This lead has no active consent and cannot be selected for a demo call.')
      return false
    }
    if (workspace.compliance.killSwitch) {
      setToast('The global calling kill switch is on. Turn it off before running the demo.')
      return false
    }
    setSelectedLead(target)
    setCallCampaign(campaign)
    setModal('call')
    return true
  }

  const completeCall = (record: CallRecord) => {
    const assignedCounselor = session?.role === 'Counselor'
      ? session.name
      : activeCounselors[0]?.name ?? 'Unassigned'
    setWorkspace((previous) => ({
      ...previous,
      calls: [record, ...previous.calls],
      campaigns: previous.campaigns.map((campaign) => campaign.name === record.campaign
        ? { ...campaign, status: 'Demo complete', calls: campaign.calls + 1, connected: campaign.connected + 1, appointments: campaign.appointments + 1 }
        : campaign),
      leads: previous.leads.map((lead) => lead.id === record.leadId ? { ...lead, status: 'Callback requested' } : lead),
      appointments: [{
        id: makeId('a'),
        leadId: record.leadId,
        leadName: record.leadName,
        course: workspace.leads.find((lead) => lead.id === record.leadId)?.course ?? 'Course enquiry',
        date: '2026-11-03',
        time: '11:00',
        counselor: assignedCounselor,
        type: 'Counselling call',
        status: 'Pending',
      }, ...previous.appointments],
    }))
    setToast('Demo completed. A callback follow-up was added; no phone call was placed.')
  }

  const saveLead = (value: Omit<Lead, 'id' | 'created'>) => {
    const lead: Lead = { ...value, id: makeId('l'), created: today() }
    setWorkspace((previous) => ({ ...previous, leads: [lead, ...previous.leads] }))
    setModal(null)
    setToast(lead.consent ? 'Lead saved and marked eligible for review.' : 'Lead saved. It will not be called without documented consent.')
  }

  const saveCampaign = (campaign: Campaign) => {
    setWorkspace((previous) => ({ ...previous, campaigns: [campaign, ...previous.campaigns] }))
    setModal(null)
    setToast('Campaign draft created. Review eligible leads and compliance before use.')
  }

  const saveAppointment = (appointment: Appointment) => {
    setWorkspace((previous) => ({ ...previous, appointments: [appointment, ...previous.appointments] }))
    setModal(null)
    setToast('Counselling appointment saved.')
  }

  const saveKnowledge = (item: KnowledgeItem) => {
    setWorkspace((previous) => ({ ...previous, knowledge: [item, ...previous.knowledge] }))
    setModal(null)
    setToast('Information submitted for review. It is not available to the assistant until approved.')
  }

  const updateLead = (id: string, changes: Partial<Lead>) => {
    setWorkspace((previous) => ({ ...previous, leads: previous.leads.map((lead) => lead.id === id ? { ...lead, ...changes } : lead) }))
  }

  // Import and export lead lists as CSV, preserving consent and rejecting duplicates.
  const handleImport = async (file: File | undefined) => {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setToast('Please choose a CSV file. Excel and PDF parsing are not included in this local MVP.')
      return
    }
    try {
      const rows = parseCsv(await file.text())
      if (rows.length < 2) {
        setToast('This CSV has no lead rows to import.')
        return
      }
      const headers = rows[0].map((header) => header.toLowerCase().replace(/[\s-]+/g, '_'))
      const indexOf = (...names: string[]) => headers.findIndex((header) => names.includes(header))
      const nameIndex = indexOf('name', 'student_name', 'parent_name', 'full_name')
      const phoneIndex = indexOf('phone', 'mobile', 'phone_number', 'mobile_number')
      if (nameIndex < 0 || phoneIndex < 0) {
        setToast('CSV needs name and phone columns. Consent must be in a separate consent column.')
        return
      }
      const consentIndex = indexOf('consent', 'has_consent', 'consent_recorded')
      const courseIndex = indexOf('course', 'program', 'course_interest')
      const sourceIndex = indexOf('source', 'lead_source')
      const languageIndex = indexOf('language', 'preferred_language')
      const cityIndex = indexOf('city', 'location')
      const counselorIndex = indexOf('assigned_counselor', 'counselor')
      const existing = new Set(workspace.leads.map((lead) => lead.phone.replace(/\D/g, '')))
      const imported: Lead[] = []
      let rejected = 0
      for (const row of rows.slice(1)) {
        const phone = (row[phoneIndex] ?? '').trim()
        const normalizedPhone = phone.replace(/\D/g, '')
        const name = (row[nameIndex] ?? '').trim()
        if (!name || normalizedPhone.length < 10 || existing.has(normalizedPhone)) {
          rejected += 1
          continue
        }
        existing.add(normalizedPhone)
        const consent = consentIndex >= 0 && parseConsent(row[consentIndex])
        imported.push({
          id: makeId('l'),
          name,
          phone,
          assignedCounselor: counselorIndex >= 0 ? row[counselorIndex] || undefined : undefined,
          course: courseIndex >= 0 ? row[courseIndex] || 'Not specified' : 'Not specified',
          source: sourceIndex >= 0 ? row[sourceIndex] || 'CSV import' : 'CSV import',
          status: consent ? 'Eligible' : 'New',
          consent,
          language: languageIndex >= 0 ? row[languageIndex] || 'English' : 'English',
          city: cityIndex >= 0 ? row[cityIndex] || '' : '',
          created: today(),
        })
      }
      if (imported.length) setWorkspace((previous) => ({ ...previous, leads: [...imported, ...previous.leads] }))
      setToast(`${imported.length} lead${imported.length === 1 ? '' : 's'} imported; ${rejected} invalid or duplicate row${rejected === 1 ? '' : 's'} skipped. Missing consent remains ineligible.`)
    } catch (error) {
      console.error('Unable to read lead CSV.', error)
      setToast('The CSV could not be read. Confirm it is a valid UTF-8 CSV and try again.')
    } finally {
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const exportLeads = () => {
    const values = [
      ['name', 'phone', 'course', 'source', 'status', 'consent', 'language', 'city', 'assigned_counselor'],
      ...workspace.leads.map((lead) => [lead.name, lead.phone, lead.course, lead.source, lead.status, lead.consent ? 'yes' : 'no', lead.language, lead.city, lead.assignedCounselor ?? '']),
    ]
    const csv = values.map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'vilasat-leads.csv'
    link.click()
    URL.revokeObjectURL(url)
    setToast('Lead list exported as CSV.')
  }

  const newCampaignButton = <button type="button" className="button button-primary top-new" onClick={() => setModal('campaign')}><Plus size={16} />New campaign</button>

  // Refresh current organization data or platform billing data from the API.
  const refreshWorkspace = async () => {
    if (API_MODE && user === 'Super Admin' && ['platform-analytics', 'payments', 'revenue'].includes(page)) {
      try {
        if (page === 'payments') {
          const result = await apiRequest<{ payments: PlatformPayment[] }>('/v1/platform/payments')
          setPlatformPayments(result.payments)
        } else {
          const result = await apiRequest<PlatformAnalytics>('/v1/platform/analytics')
          setPlatformAnalytics(result)
        }
        setToast('Platform data refreshed from the server.')
      } catch (error) {
        setToast(error instanceof Error ? `Refresh failed: ${error.message}` : 'Platform data refresh failed.')
      }
      return
    }
    if (!API_MODE || !session?.organizationId) {
      setToast('Workspace refreshed from local demo data.')
      return
    }
    try {
      const data = await loadApiOrganizationData(session.organizationId)
      setWorkspaces((previous) => ({ ...previous, [session.organizationId]: data.workspace }))
      setApiUsage(data.usage)
      setToast('Workspace refreshed from the server.')
    } catch (error) {
      setToast(error instanceof Error ? `Refresh failed: ${error.message}` : 'Workspace refresh failed.')
    }
  }

  // Show authentication until signed in; then derive page navigation and view data.
  if (!user) return <Login
    onLogin={signIn}
    onRegister={registerOrganization}
    onVerifyRegistration={verifyOrganizationEmail}
    onRequestPasswordReset={requestPasswordReset}
    onResetPassword={resetPassword}
    onAcceptInvitation={acceptCounselorInvitation}
  />

  const roleNavigation = user === 'Counselor' ? counselorNavigation : user === 'Super Admin' ? navigation : adminNavigation
  const visibleNavigation = API_MODE && user === 'Super Admin'
    ? roleNavigation.filter((item) => ['organizations', 'platform-analytics', 'payments', 'revenue'].includes(item.key))
    : roleNavigation
  const activePage = visibleNavigation.some((item) => item.key === page) ? page : 'overview'
  const currentNav = visibleNavigation.find((item) => item.key === activePage)
  const assignedLeadIds = new Set(roleLeads.map((lead) => lead.id))
  const roleCalls = user === 'Counselor'
    ? workspace.calls.filter((call) => assignedLeadIds.has(call.leadId))
    : workspace.calls
  const roleAppointments = user === 'Counselor'
    ? workspace.appointments.filter((appointment) => appointment.counselor === counselorName)
    : workspace.appointments
  const activeCounselors = team.filter((member) => member.organizationId === activeOrganizationId && member.active)
  const localPlatformAnalytics: PlatformAnalytics = {
    organizations: organizations.length,
    activeOrganizations: organizations.filter((organization) => organization.status === 'Approved').length,
    activeSubscriptions: organizations.filter((organization) => organization.subscriptionPlan !== undefined).length,
    callAttempts: Object.values(workspaces).reduce((total, item) => total + item.calls.length, 0),
    paymentCount: 0,
    collectedRevenuePaise: 0,
    collectedRevenueThisMonthPaise: 0,
    monthlyRevenue: Array.from({ length: 12 }, (_, index) => {
      const month = new Date()
      month.setDate(1)
      month.setMonth(month.getMonth() - 11 + index)
      return { month: `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`, amountPaise: 0 }
    }),
  }

  // Main signed-in layout: sidebar, toolbar, routed page content, and modal dialogs.
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><GraduationCap size={23} /></div><div className="brand-copy"><div className="brand-name">Vilasat</div><div className="brand-caption">Admission assistant</div></div></div>
        {(user === 'Counselor' ? ['My desk'] : user === 'Super Admin' ? ['Workspace', 'Manage', 'Platform'] : ['Workspace', 'Manage']).map((group) => (
          <div key={group}>
            <div className="side-label">{group}</div>
            <nav className="nav-list" aria-label={`${group} navigation`}>
              {visibleNavigation.filter((item) => user === 'Counselor' || item.group === group).map(({ key, label, icon: Icon }) => (
                <button key={key} type="button" className={`nav-item ${activePage === key ? 'active' : ''}`} onClick={() => navigate(key)} aria-label={label} aria-current={activePage === key ? 'page' : undefined}>
                  <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{key === 'leads' && <span className="nav-count">{workspace.leads.length}</span>}
                </button>
              ))}
            </nav>
          </div>
        ))}
        <div className="side-spacer" />
        <div className="runtime-card">
          <div className="runtime-title">Voice runtime</div>
          <div className="runtime-line"><span className="runtime-dot" />Simulated · mock</div>
          <div className="runtime-note">No provider connected<br />Calling window 10:00–19:00 IST</div>
        </div>
        <button type="button" className="profile-button" onClick={signOut} title={API_MODE ? 'Sign out' : 'Sign out of local demo'}>
          <span className="avatar">{user === 'Super Admin' ? 'SA' : initials(session?.name ?? '')}</span><span className="profile-copy"><span className="profile-name">{session?.name}</span><span className="profile-role">{user === 'Super Admin' ? 'Super admin' : user === 'Admin' ? 'Organization owner' : 'Counsellor'} · Sign out</span></span><LogOut className="profile-more" size={15} style={{ marginLeft: 'auto', color: '#91b7aa' }} />
        </button>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div><div className="eyebrow">{user === 'Counselor' ? 'Counsellor workspace' : user === 'Super Admin' ? 'Platform operations' : 'Workspace'}</div><div className="top-title">{user === 'Counselor' && activePage === 'overview' ? 'My desk' : currentNav?.label ?? 'Overview'}</div></div>
          <div className="top-actions">
            <select
              className="select-control institution-select"
              aria-label="Institution"
              value={activeOrganizationId}
              disabled={user !== 'Super Admin'}
              onChange={(event) => setSelectedOrganizationId(event.target.value)}
            >
              {(user === 'Super Admin' ? organizations.filter((organization) => organization.status === 'Approved') : [activeOrganization]).map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
            </select>
            <select className="select-control date-select" aria-label="Date range"><option>Last 14 days</option><option>Last 30 days</option><option>This month</option></select>
            <button type="button" className="icon-button refresh-button" title="Refresh workspace" aria-label="Refresh workspace" onClick={() => void refreshWorkspace()}><RefreshCw size={17} /></button>
            {user !== 'Counselor' && newCampaignButton}
          </div>
        </header>
        <main className="page">
          <div className="demo-banner"><Sparkles size={16} /><span><strong>{API_MODE ? 'Server-backed workspace.' : 'Local demo mode.'}</strong> {API_MODE ? 'Accounts, counsellor access, and workspace data are stored on the server. Live calling, telephony metering, and automated overage collection are not connected.' : 'Calls are simulated, and sample data is saved in this browser only. No students are contacted and no information is sent to a server.'}</span></div>
          {activePage === 'overview' && (user === 'Counselor'
            ? <CounselorOverview counselorName={counselorName} leads={roleLeads} calls={roleCalls} appointments={roleAppointments} onNavigate={navigate} onTestCall={() => showCallDemo()} onBook={() => setModal('appointment')} />
            : <Overview workspace={workspace} connectRate={connectRate} isSuperAdmin={user === 'Super Admin'} greeting={session?.name ?? activeOrganization.ownerName} onNavigate={navigate} onImport={() => fileInput.current?.click()} onTestCall={() => showCallDemo()} onNewCampaign={() => setModal('campaign')} onBook={() => setModal('appointment')} />)}
          {activePage === 'leads' && <LeadsPage leads={filteredLeads} total={roleLeads.length} sources={Array.from(new Set(roleLeads.map((lead) => lead.source)))} counselors={activeCounselors.map((member) => member.name)} query={query} setQuery={setQuery} statusFilter={statusFilter} setStatusFilter={setStatusFilter} sourceFilter={sourceFilter} setSourceFilter={setSourceFilter} canManage={user !== 'Counselor'} onAssign={(id, name) => updateLead(id, { assignedCounselor: name || undefined })} onAdd={() => setModal('lead')} onImport={() => fileInput.current?.click()} onExport={exportLeads} onSelect={(lead) => { setSelectedLead(lead); setModal('lead-detail') }} />}
          {activePage === 'campaigns' && <CampaignsPage campaigns={workspace.campaigns} eligibleCount={consentedLeads.length} onNew={() => setModal('campaign')} onRun={(campaign) => showCallDemo(undefined, campaign.name)} />}
          {activePage === 'calls' && <CallsPage calls={roleCalls.filter((call) => !callSearch || `${call.leadName} ${call.summary} ${call.outcome}`.toLowerCase().includes(callSearch.toLowerCase()))} query={callSearch} setQuery={setCallSearch} onTestCall={() => showCallDemo()} />}
          {activePage === 'appointments' && <AppointmentsPage appointments={roleAppointments.filter((item) => appointmentFilter === 'All' || item.status === appointmentFilter)} filter={appointmentFilter} setFilter={setAppointmentFilter} onNew={() => setModal('appointment')} onStatus={(id, status) => setWorkspace((previous) => ({ ...previous, appointments: previous.appointments.map((item) => item.id === id ? { ...item, status } : item) }))} />}
          {activePage === 'knowledge' && <KnowledgePage items={workspace.knowledge} query={knowledgeQuery} setQuery={setKnowledgeQuery} answer={knowledgeAnswer} setAnswer={setKnowledgeAnswer} canManage={user !== 'Counselor'} onNew={() => setModal('knowledge')} onApprove={(id) => { setWorkspace((previous) => ({ ...previous, knowledge: previous.knowledge.map((item) => item.id === id ? { ...item, status: 'Approved' } : item) })); setToast('Information approved for the demo knowledge base.') }} />}
          {activePage === 'compliance' && user !== 'Counselor' && <CompliancePage settings={workspace.compliance} leads={workspace.leads} onToggle={(key) => setWorkspace((previous) => ({ ...previous, compliance: { ...previous.compliance, [key]: !previous.compliance[key] } }))} onOptOut={(id) => { updateLead(id, { consent: false, status: 'Opted out' }); setToast('Lead added to the local do-not-call suppression list.') }} />}
          {activePage === 'platform-analytics' && user === 'Super Admin' && <PlatformAnalyticsPage analytics={API_MODE ? platformAnalytics : localPlatformAnalytics} loading={platformLoading} error={platformError} demo={!API_MODE} onNavigate={navigate} />}
          {activePage === 'analytics' && user !== 'Counselor' && <AnalyticsPage workspace={workspace} connectRate={connectRate} />}
          {activePage === 'students' && <StudentsPage apiMode={API_MODE} canManage={user !== 'Counselor'} />}
          {activePage === 'colleges' && user !== 'Counselor' && <CollegesPage apiMode={API_MODE} canManage />}
          {activePage === 'performance' && <PerformancePage apiMode={API_MODE} canManage={user !== 'Counselor'} />}
          {activePage === 'schedule' && user !== 'Counselor' && <SchedulePage apiMode={API_MODE} canManage />}
          {activePage === 'integrations' && user !== 'Counselor' && <IntegrationsPage apiMode={API_MODE} canManage />}
          {activePage === 'payments' && user === 'Super Admin' && <PlatformPaymentsPage payments={platformPayments} loading={platformLoading} error={platformError} demo={!API_MODE} />}
          {activePage === 'revenue' && user === 'Super Admin' && <PlatformRevenuePage analytics={API_MODE ? platformAnalytics : localPlatformAnalytics} loading={platformLoading} error={platformError} demo={!API_MODE} onNavigate={navigate} />}
          {activePage === 'settings' && user !== 'Counselor' && <SettingsPage onReset={resetActiveWorkspace} user={user} organization={activeOrganization} />}
          {activePage === 'plans' && user !== 'Counselor' && <PlansUsagePage organization={activeOrganization} calls={workspace.calls} onSelectPlan={selectSubscriptionPlan} onTestCall={() => showCallDemo()} apiMode={API_MODE} apiUsage={apiUsage} />}
          {activePage === 'operations' && user === 'Super Admin' && <OperationsPage workspace={workspace} onReset={resetActiveWorkspace} />}
          {activePage === 'organizations' && user === 'Super Admin' && <OrganizationsPage organizations={organizations} team={team} workspaces={workspaces} onStatusChange={updateOrganizationStatus} />}
          {activePage === 'team' && user !== 'Counselor' && <TeamPage members={team.filter((member) => member.organizationId === activeOrganizationId)} invitations={invitations} workspace={workspace} onAdd={addTeamMember} onToggle={toggleTeamMember} apiMode={API_MODE} />}
        </main>
      </div>
      <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={(event) => void handleImport(event.target.files?.[0])} />
      {toast && <div role="status" className="toast">{toast}</div>}
      {modal === 'lead' && <LeadForm counselors={activeCounselors.map((member) => member.name)} onClose={() => setModal(null)} onSave={saveLead} />}
      {modal === 'campaign' && <CampaignForm onClose={() => setModal(null)} onSave={saveCampaign} />}
      {modal === 'appointment' && <AppointmentForm leads={user === 'Counselor' ? roleLeads : workspace.leads} counselors={activeCounselors.map((member) => member.name)} counselor={user === 'Counselor' ? counselorName : undefined} onClose={() => setModal(null)} onSave={saveAppointment} />}
      {modal === 'knowledge' && user !== 'Counselor' && <KnowledgeForm onClose={() => setModal(null)} onSave={saveKnowledge} />}
      {modal === 'call' && selectedLead && <CallSimulator lead={selectedLead} campaign={callCampaign} organizationName={activeOrganization.name} onClose={() => setModal(null)} onComplete={completeCall} />}
      {modal === 'lead-detail' && selectedLead && <LeadDetail lead={workspace.leads.find((lead) => lead.id === selectedLead.id) ?? selectedLead} onClose={() => setModal(null)} onCall={() => showCallDemo(selectedLead)} onOptOut={() => { updateLead(selectedLead.id, { consent: false, status: 'Opted out' }); setModal(null); setToast('Lead opted out and suppressed from future outreach.') }} />}
    </div>
  )
}

// Admin and platform overview dashboard.
function Overview({ workspace, connectRate, isSuperAdmin, greeting, onNavigate, onImport, onTestCall, onNewCampaign, onBook }: {
  workspace: WorkspaceData
  connectRate: number
  isSuperAdmin: boolean
  greeting: string
  onNavigate: (page: PageKey) => void
  onImport: () => void
  onTestCall: () => void
  onNewCampaign: () => void
  onBook: () => void
}) {
  const interested = workspace.calls.filter((call) => ['Interested', 'Callback requested'].includes(call.outcome)).length
  const outcomes = (Object.keys(outcomeColors) as Outcome[]).map((outcome) => ({ outcome, count: workspace.calls.filter((call) => call.outcome === outcome).length })).filter((item) => item.count > 0)
  const maxOutcome = Math.max(1, ...outcomes.map((item) => item.count))
  const callBars = [2, 4, 3, 5, 6, 4, 7, 5, 3, 6, 8, 5, 7, Math.max(2, Math.min(9, workspace.calls.length))]
  const recent = workspace.calls.slice(0, 4)
  return (
    <>
      <PageIntro eyebrow={isSuperAdmin ? 'Platform operations · 14 day snapshot' : 'Admissions desk · 14 day snapshot'} title={`Welcome, ${greeting}`} description="Here is how the admission desk is performing. The AI assistant discloses itself on every call and shares only verified information." actions={<>{onImport && <button className="button button-primary" type="button" onClick={onImport}><Upload size={15} />Import lead file</button>}<button className="button button-secondary" type="button" onClick={onTestCall}><Phone size={15} />Test a call</button></>} />
      <div className="grid kpi-grid">
        <Kpi label="Total leads" value={workspace.leads.length} sub={`${workspace.leads.filter((lead) => lead.consent).length} with consent`} color="#138475" soft="#e3f2ea" icon={UsersRound} />
        <Kpi label="Calls placed" value={workspace.calls.length} sub={`${workspace.calls.filter((call) => call.outcome !== 'No conversation').length} conversations`} color="#5881b2" soft="#e8effa" icon={PhoneCall} />
        <Kpi label="Connect rate" value={`${connectRate}%`} sub="Demo data · no telephony costs" color="#49a078" soft="#e3f2ea" icon={Activity} />
        <Kpi label="Appointments" value={workspace.appointments.length} sub={`${workspace.appointments.filter((item) => item.date === today()).length} today`} color="#d58b39" soft="#fbf0d9" icon={CalendarDays} />
      </div>
      <div className="grid dashboard-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Call volume</h2><p>Demo conversations · last 14 days</p></div><div className="chart-legend"><span className="legend-dot" />Connected conversations</div></div>
          <div className="bar-chart" role="img" aria-label="Bar chart showing simulated connected conversations over fourteen days">
            {callBars.map((value, index) => <div key={index} className="bar-column"><div className={`bar ${index === 13 ? 'today' : ''}`} style={{ height: `${Math.min(100, 15 + value * 10)}%` }} /></div>)}
          </div>
          <div className="bar-labels">{['18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31'].map((day, index) => <span key={day}>{index % 2 === 0 ? day : ''}</span>)}</div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Call outcomes</h2><p>{workspace.calls.length} demo calls</p></div><button className="link-button" type="button" onClick={() => onNavigate('calls')}>View calls <ArrowUpRight size={13} /></button></div>
          {outcomes.length ? <div className="outcome-list">
            {outcomes.map(({ outcome, count }) => <div className="outcome-row" key={outcome}><span>{outcome}</span><div className="outcome-track"><div className="outcome-fill" style={{ width: `${Math.max(8, (count / maxOutcome) * 100)}%`, background: outcomeColors[outcome] }} /></div><span className="outcome-count">{count}</span></div>)}
          </div> : <EmptyState title="No calls yet" detail="Run a test call to preview the workflow." />}
          <div style={{ marginTop: 18, paddingTop: 13, borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', fontSize: 11 }}><span className="muted">Interested / callbacks</span><strong>{interested}</strong></div>
        </section>
      </div>
      <div className="grid recent-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Recent call activity</h2><p>Latest student conversations</p></div><button className="link-button" type="button" onClick={() => onNavigate('calls')}>View all <ArrowUpRight size={13} /></button></div>
          {recent.length ? <div className="activity-list">{recent.map((call) => <div className="activity" key={call.id}><div className="activity-icon"><PhoneCall size={15} /></div><div><div className="activity-name">{call.leadName}</div><div className="activity-desc">{call.summary}</div></div><div className="activity-time">{call.duration}<br /><Badge>{call.outcome}</Badge></div></div>)}</div> : <EmptyState title="No call activity yet" detail="Your call results will appear here." />}
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Quick actions</h2><p>Continue where your team left off</p></div></div>
          <div className="quick-actions">
            <button type="button" className="quick-action" onClick={onNewCampaign}><span className="quick-icon"><Megaphone size={16} /></span><span><strong>Create a campaign</strong><small>Build a consented audience</small></span><ArrowRight size={15} style={{ marginLeft: 'auto', color: 'var(--muted)' }} /></button>
            <button type="button" className="quick-action" onClick={onBook}><span className="quick-icon"><CalendarPlus size={16} /></span><span><strong>Book counselling</strong><small>Connect a student with your team</small></span><ArrowRight size={15} style={{ marginLeft: 'auto', color: 'var(--muted)' }} /></button>
            <button type="button" className="quick-action" onClick={() => onNavigate('leads')}><span className="quick-icon"><UsersRound size={16} /></span><span><strong>Review eligible leads</strong><small>{workspace.leads.filter((lead) => lead.consent && lead.status !== 'Opted out').length} have documented consent</small></span><ArrowRight size={15} style={{ marginLeft: 'auto', color: 'var(--muted)' }} /></button>
          </div>
        </section>
      </div>
    </>
  )
}

// Counselor dashboard with assigned leads, callbacks, and appointments.
function CounselorOverview({ counselorName, leads, calls, appointments, onNavigate, onTestCall, onBook }: {
  counselorName: string
  leads: Lead[]
  calls: CallRecord[]
  appointments: Appointment[]
  onNavigate: (page: PageKey) => void
  onTestCall: () => void
  onBook: () => void
}) {
  const callbacks = leads.filter((lead) => lead.status === 'Callback requested')
  const interested = leads.filter((lead) => lead.status === 'Interested')
  const followUps = leads.filter((lead) => ['Callback requested', 'Interested', 'Contacted'].includes(lead.status))
  const upcoming = appointments.filter((appointment) => ['Confirmed', 'Pending'].includes(appointment.status))
    .sort((left, right) => `${left.date}T${left.time}`.localeCompare(`${right.date}T${right.time}`))
  const recentCalls = calls.slice(0, 3)

  return (
    <>
      <PageIntro
        eyebrow="Your counselling desk"
        title={`Welcome, ${counselorName}`}
        description="Here are the student callbacks and appointments assigned to you. Focus on the next follow-up and keep each conversation personal."
        actions={<><button className="button button-secondary" type="button" onClick={onBook}><CalendarPlus size={15} />Book counselling</button><button className="button button-primary" type="button" onClick={onTestCall}><Phone size={15} />Test a call</button></>}
      />
      <div className="grid kpi-grid">
        <Kpi label="My assigned leads" value={leads.length} sub="Only your assigned students" color="#138475" soft="#e3f2ea" icon={UsersRound} />
        <Kpi label="Callbacks to make" value={callbacks.length} sub="Students asked for a counsellor" color="#d58b39" soft="#fbf0d9" icon={PhoneCall} />
        <Kpi label="Interested students" value={interested.length} sub="Ready for a personal follow-up" color="#5881b2" soft="#e8effa" icon={Handshake} />
        <Kpi label="My appointments" value={upcoming.length} sub="Confirmed or awaiting confirmation" color="#7654a8" soft="#f0eafa" icon={CalendarDays} />
      </div>
      <div className="grid dashboard-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Follow-up queue</h2><p>Callbacks and interested students assigned to you</p></div><button className="link-button" type="button" onClick={() => onNavigate('leads')}>My leads <ArrowUpRight size={13} /></button></div>
          {followUps.length ? <div className="activity-list">{followUps.map((lead) => {
            const lastCall = calls.find((call) => call.leadId === lead.id)
            return <div className="activity" key={lead.id}><div className="activity-icon"><PhoneCall size={15} /></div><div><div className="activity-name">{lead.name}</div><div className="activity-desc">{lead.course} · {lastCall?.summary ?? 'Follow up with this interested student.'}</div></div><div className="activity-time"><Badge>{lead.status}</Badge><div>{lead.language}</div></div></div>
          })}</div> : <EmptyState title="Your follow-up queue is clear" detail="New assigned callbacks will appear here." />}
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>My upcoming appointments</h2><p>Next counselling calls and campus visits</p></div><button className="link-button" type="button" onClick={() => onNavigate('appointments')}>View calendar <ArrowUpRight size={13} /></button></div>
          {upcoming.length ? <div className="activity-list">{upcoming.slice(0, 4).map((appointment) => <div className="activity" key={appointment.id}><div className="activity-icon"><CalendarDays size={15} /></div><div><div className="activity-name">{appointment.leadName}</div><div className="activity-desc">{appointment.course} · {appointment.type}</div></div><div className="activity-time">{new Date(`${appointment.date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}<div>{appointment.time}</div></div></div>)}</div> : <EmptyState title="No upcoming appointments" detail="Book a counselling call when a student is ready." />}
          <button type="button" className="button button-secondary button-small" style={{ marginTop: 12 }} onClick={onBook}><CalendarPlus size={13} />Book an appointment</button>
        </section>
      </div>
      <section className="panel" style={{ marginTop: 15 }}>
        <div className="panel-heading"><div><h2>My recent calls</h2><p>Conversation summaries for your assigned students</p></div><button className="link-button" type="button" onClick={() => onNavigate('calls')}>View call history <ArrowUpRight size={13} /></button></div>
        {recentCalls.length ? <div className="activity-list">{recentCalls.map((call) => <div className="activity" key={call.id}><div className="activity-icon"><MessageSquareText size={15} /></div><div><div className="activity-name">{call.leadName}</div><div className="activity-desc">{call.summary}</div></div><div className="activity-time">{call.duration}<br /><Badge>{call.outcome}</Badge></div></div>)}</div> : <EmptyState title="No recent calls" detail="Calls for your assigned students will show here." />}
      </section>
      <div className="call-footer" style={{ marginTop: 15 }}>You are signed in as a counsellor. This workspace shows your assigned students; campaign, compliance, analytics and institute settings are admin-only.</div>
    </>
  )
}

// Shared KPI card and empty-list state used by dashboard and page views.
function Kpi({ label, value, sub, color, soft, icon: Icon }: {
  label: string
  value: string | number
  sub: string
  color: string
  soft: string
  icon: LucideIcon
}) {
  return <section className="kpi-card" style={{ '--kpi-color': color, '--kpi-soft': soft } as CSSProperties}><div className="kpi-head"><span>{label}</span><span className="kpi-icon"><Icon size={15} /></span></div><div className="kpi-value">{value}</div><div className="kpi-sub">{sub}</div></section>
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><FileText size={22} /><strong>{title}</strong><span>{detail}</span></div>
}

// Lead and campaign workflows.
function LeadsPage({ leads, total, sources, counselors, query, setQuery, statusFilter, setStatusFilter, sourceFilter, setSourceFilter, canManage, onAssign, onAdd, onImport, onExport, onSelect }: {
  leads: Lead[]
  total: number
  sources: string[]
  counselors: string[]
  canManage: boolean
  query: string
  setQuery: (value: string) => void
  statusFilter: string
  setStatusFilter: (value: string) => void
  sourceFilter: string
  setSourceFilter: (value: string) => void
  onAssign: (id: string, counselor: string) => void
  onAdd: () => void
  onImport: () => void
  onExport: () => void
  onSelect: (lead: Lead) => void
}) {
  return (
    <>
      <PageIntro eyebrow="Lead management" title="Student leads" description={canManage ? 'Review enquiries, consent status and counsellor assignments before creating an outreach campaign.' : 'Review only the student leads assigned to your counselling desk.'} actions={canManage ? <><button type="button" className="button button-secondary" onClick={onExport}><Download size={15} />Export CSV</button><button type="button" className="button button-secondary" onClick={onAdd}><Plus size={15} />Add lead</button><button type="button" className="button button-primary" onClick={onImport}><Upload size={15} />Import CSV</button></> : undefined} />
      <div className="table-toolbar">
        <div className="toolbar-group"><div className="searchbox"><Search size={15} /><input aria-label="Search leads" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, course or source" /></div>
          <select className="filter-select" aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option>All statuses</option>{(['New', 'Eligible', 'Contacted', 'Interested', 'Callback requested', 'Not interested', 'Opted out'] as LeadStatus[]).map((status) => <option key={status}>{status}</option>)}</select>
          <select className="filter-select" aria-label="Filter by source" value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}><option>All sources</option>{sources.map((source) => <option key={source}>{source}</option>)}</select>
        </div>
        <span className="muted" style={{ fontSize: 11 }}>Showing {leads.length} of {total}</span>
      </div>
      <div className="table-panel"><div className="table-wrap">
        <table><thead><tr><th>Student / parent</th><th>Course</th><th>Source</th><th>Language</th><th>Consent</th><th>Status</th><th>Added</th>{canManage && <th>Assigned counsellor</th>}</tr></thead>
          <tbody>{leads.map((lead) => <tr key={lead.id} onClick={() => onSelect(lead)} style={{ cursor: 'pointer' }}>
            <td><div className="lead-cell"><span className="mini-avatar">{initials(lead.name)}</span><span><span className="lead-name">{lead.name}</span><span className="lead-phone">{maskPhone(lead.phone)}</span></span></div></td>
            <td>{lead.course}</td><td>{lead.source}</td><td>{lead.language}</td>
            <td><span className={lead.consent ? 'consent-yes' : 'consent-no'}>{lead.consent ? '✓ Recorded' : '○ Missing'}</span></td><td><Badge>{lead.status}</Badge></td><td>{lead.created}</td>{canManage && <td><select className="filter-select assignment-select" aria-label={`Assign ${lead.name}`} value={lead.assignedCounselor ?? ''} onClick={(event) => event.stopPropagation()} onChange={(event) => onAssign(lead.id, event.target.value)}><option value="">Unassigned</option>{counselors.map((counselor) => <option key={counselor}>{counselor}</option>)}</select></td>}
          </tr>)}</tbody>
        </table>
        {!leads.length && <EmptyState title="No leads match these filters" detail="Clear your search or import a consented student lead." />}
      </div><div className="table-foot"><span>Phone numbers are masked in the lead list.</span><span>CSV import supports name, phone and consent columns.</span></div></div>
    </>
  )
}

function CampaignsPage({ campaigns, eligibleCount, onNew, onRun }: {
  campaigns: Campaign[]
  eligibleCount: number
  onNew: () => void
  onRun: (campaign: Campaign) => void
}) {
  return (
    <>
      <PageIntro eyebrow="Outbound outreach" title="Calling campaigns" description="Prepare a targeted follow-up. Every live campaign should use consented leads, approved information and configured calling hours." actions={<button type="button" className="button button-primary" onClick={onNew}><Plus size={15} />New campaign</button>} />
      <div className="demo-banner"><ShieldCheck size={16} /><span>Campaign actions on this page are previews only. Running a demo adds one simulated call to the call history; it does not dial the selected lead.</span></div>
      <div className="grid campaign-grid">
        {campaigns.map((campaign) => {
          const progress = campaign.calls ? Math.min(100, Math.round((campaign.connected / campaign.calls) * 100)) : 0
          return <section className="panel campaign-card" key={campaign.id}>
            <div className="campaign-top"><div><h3>{campaign.name}</h3><p>{campaign.audience}</p></div><Badge>{campaign.status}</Badge></div>
            <div className="muted" style={{ fontSize: 10 }}>Languages: {campaign.language}</div>
            <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>
            <div className="muted" style={{ fontSize: 10 }}>{campaign.calls ? `${campaign.connected} of ${campaign.calls} connected · ${progress}%` : 'Not started'}</div>
            <div className="campaign-metrics"><div className="campaign-metric"><strong>{campaign.calls}</strong><span>Demo attempts</span></div><div className="campaign-metric"><strong>{campaign.connected}</strong><span>Connected</span></div><div className="campaign-metric"><strong>{campaign.appointments}</strong><span>Appointments</span></div></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 8 }}><span className="muted" style={{ fontSize: 10 }}><CheckCircle2 size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />{eligibleCount} consented leads available</span><button type="button" className="button button-secondary button-small" disabled={eligibleCount === 0} onClick={() => onRun(campaign)}><PhoneCall size={13} />Run one demo</button></div>
          </section>
        })}
      </div>
      {!campaigns.length && <EmptyState title="No campaigns created" detail="Create a draft to organize student follow-up." />}
    </>
  )
}

// Call history and appointment management.
function CallsPage({ calls, query, setQuery, onTestCall }: {
  calls: CallRecord[]
  query: string
  setQuery: (value: string) => void
  onTestCall: () => void
}) {
  const [selected, setSelected] = useState<CallRecord | null>(null)
  return (
    <>
      <PageIntro eyebrow="Conversation history" title="Calls" description="Review conversation outcomes and counsellor handoffs. Transcripts and summaries below are generated from sample demo scripts." actions={<button className="button button-primary" type="button" onClick={onTestCall}><PhoneCall size={15} />Test a call</button>} />
      <div className="table-toolbar"><div className="searchbox"><Search size={15} /><input aria-label="Search calls" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search student, outcome or summary" /></div><span className="muted" style={{ fontSize: 11 }}>{calls.length} calls</span></div>
      <div className="table-panel"><div className="table-wrap"><table><thead><tr><th>Student</th><th>Campaign</th><th>Outcome</th><th>Language</th><th>Duration</th><th>Summary</th><th>Time</th></tr></thead>
        <tbody>{calls.map((call) => <tr key={call.id} onClick={() => setSelected(call)} style={{ cursor: 'pointer' }}><td><strong>{call.leadName}</strong></td><td>{call.campaign}</td><td><Badge>{call.outcome}</Badge></td><td>{call.language}</td><td>{call.duration}</td><td style={{ maxWidth: 310 }}>{call.summary}</td><td>{new Date(call.created).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</td></tr>)}</tbody>
      </table>{!calls.length && <EmptyState title="No calls to show" detail="Use Test a call to run a local simulated conversation." />}</div></div>
      {selected && <Modal title={selected.leadName} subtitle={`Call summary · ${selected.duration} · ${selected.language}`} onClose={() => setSelected(null)}>
        <div style={{ display: 'grid', gap: 13 }}><div><Badge>{selected.outcome}</Badge></div><p style={{ fontSize: 12, lineHeight: 1.7, margin: 0 }}>{selected.summary}</p><div className="call-footer">AI identity disclosure: included in simulated script.<br />Unanswered questions: none recorded in this sample.<br />Audio recording: not available in local demo.</div></div>
        <div className="modal-actions"><button className="button button-secondary" type="button" onClick={() => setSelected(null)}>Close</button></div>
      </Modal>}
    </>
  )
}

function AppointmentsPage({ appointments, filter, setFilter, onNew, onStatus }: {
  appointments: Appointment[]
  filter: string
  setFilter: (value: string) => void
  onNew: () => void
  onStatus: (id: string, status: Appointment['status']) => void
}) {
  return (
    <>
      <PageIntro eyebrow="Counsellor follow-up" title="Appointments" description="Keep interested students moving with a clear next step and a named counsellor." actions={<button type="button" className="button button-primary" onClick={onNew}><CalendarPlus size={15} />Book appointment</button>} />
      <div className="table-toolbar"><div className="toolbar-group"><select className="filter-select" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter appointment status">{['All', 'Confirmed', 'Pending', 'Completed', 'Cancelled'].map((item) => <option key={item}>{item}</option>)}</select></div><span className="muted" style={{ fontSize: 11 }}>{appointments.length} appointments</span></div>
      <div className="appointment-list">{appointments.map((appointment) => {
        const date = new Date(`${appointment.date}T12:00:00`)
        return <article className="appointment-row" key={appointment.id}>
          <div className="date-tile"><strong>{date.getDate()}</strong><small>{date.toLocaleDateString('en-IN', { month: 'short' })}</small></div>
          <div><div className="appointment-title">{appointment.leadName} · {appointment.course}</div><div className="appointment-meta"><Clock3 size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />{appointment.time} · {appointment.type} · {appointment.counselor}</div></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><Badge>{appointment.status}</Badge><select className="filter-select" value={appointment.status} aria-label={`Update appointment for ${appointment.leadName}`} onChange={(event) => onStatus(appointment.id, event.target.value as Appointment['status'])}><option>Confirmed</option><option>Pending</option><option>Completed</option><option>Cancelled</option></select></div>
        </article>
      })}</div>
      {!appointments.length && <EmptyState title="No appointments found" detail="Try another status or book a counselling appointment." />}
    </>
  )
}

// Knowledge approval and compliance controls.
function KnowledgePage({ items, query, setQuery, answer, setAnswer, canManage, onNew, onApprove }: {
  items: KnowledgeItem[]
  query: string
  setQuery: (value: string) => void
  answer: KnowledgeItem | null | undefined
  setAnswer: (value: KnowledgeItem | null | undefined) => void
  canManage: boolean
  onNew: () => void
  onApprove: (id: string) => void
}) {
  const ask = () => {
    const text = query.toLowerCase()
    const found = items.find((item) => item.status === 'Approved' && `${item.title} ${item.category} ${item.detail}`.toLowerCase().split(/\W+/).filter((word) => word.length > 3).some((word) => text.includes(word)))
    setAnswer(found ?? null)
  }
  return (
    <>
      <PageIntro eyebrow="Approved information only" title="Knowledge base" description={canManage ? 'Keep program, fee and policy information verified. Only approved items are available to the AI assistant.' : 'Browse approved program information to help answer student questions accurately.'} actions={canManage ? <button className="button button-primary" type="button" onClick={onNew}><Plus size={15} />Add information</button> : undefined} />
      <div className="grid knowledge-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Verified institute information</h2><p>{items.filter((item) => item.status === 'Approved').length} approved · {items.filter((item) => item.status !== 'Approved').length} need review</p></div><Badge>Hari Educational Consultancy</Badge></div>
          <div>{items.filter((item) => canManage || item.status === 'Approved').map((item) => <div className="knowledge-item" key={item.id}><div className="doc-icon"><FileText size={17} /></div><div className="knowledge-copy"><strong>{item.title}</strong><p>{item.detail}</p><span className="muted" style={{ fontSize: 9 }}>{item.category} · Updated {item.updated}</span></div><div style={{ display: 'grid', justifyItems: 'end', gap: 7 }}><Badge>{item.status}</Badge>{canManage && item.status !== 'Approved' && <button type="button" className="button button-secondary button-small" onClick={() => onApprove(item.id)} disabled={item.status === 'Draft'}>Approve</button>}</div></div>)}</div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2><Sparkles size={16} style={{ verticalAlign: '-3px', marginRight: 5, color: 'var(--gold)' }} />Ask the AI</h2><p>Test retrieval from approved information</p></div></div>
          <div className="field"><label htmlFor="knowledge-query">Student question</label><textarea id="knowledge-query" value={query} onChange={(event) => { setQuery(event.target.value); setAnswer(undefined) }} placeholder="What are the B.Tech eligibility requirements?" /></div>
          <button type="button" className="button button-primary" style={{ marginTop: 11 }} onClick={ask} disabled={!query.trim()}><MessageSquareText size={15} />Find verified answer</button>
          {answer !== undefined && <div style={{ marginTop: 15, padding: 13, borderRadius: 11, background: answer ? '#eaf5ee' : '#fcf4df', fontSize: 11, lineHeight: 1.65 }}>
            {answer ? <><strong>{answer.title}</strong><p style={{ margin: '5px 0' }}>{answer.detail}</p><Badge>Source: {answer.category}</Badge></> : <><strong>Needs counsellor review</strong><p style={{ margin: '5px 0 0' }}>No exact approved answer was found. The assistant should not guess fees, eligibility or admissions details.</p></>}
          </div>}
          <div className="call-footer" style={{ marginTop: 14 }}>This local keyword demo is not a production AI or vector search service.</div>
        </section>
      </div>
    </>
  )
}

function CompliancePage({ settings, leads, onToggle, onOptOut }: {
  settings: ComplianceSettings
  leads: Lead[]
  onToggle: (key: keyof ComplianceSettings) => void
  onOptOut: (id: string) => void
}) {
  const controls: { key: keyof ComplianceSettings; title: string; detail: string; danger?: boolean }[] = [
    { key: 'consentRequired', title: 'Require documented consent', detail: 'A lead cannot be selected for outreach unless consent is recorded.' },
    { key: 'dndEnabled', title: 'Check DND and suppression list', detail: 'Honor do-not-call requests before any outbound call.' },
    { key: 'callingWindow', title: 'Enforce calling hours', detail: 'Use the configured 10:00–19:00 IST window before live calls.' },
    { key: 'recordingDisclosure', title: 'Disclose recording policy', detail: 'Tell the caller about recording before capturing any audio.' },
    { key: 'killSwitch', title: 'Global calling kill switch', detail: 'Block all outbound campaigns and simulated test calls.', danger: true },
  ]
  const suppressed = leads.filter((lead) => lead.status === 'Opted out')
  return (
    <>
      <PageIntro eyebrow="Safety and calling controls" title="Compliance center" description="Consent, do-not-call, calling windows and clear AI disclosure are core requirements—not optional enhancements." />
      <div className="compliance-alert"><ShieldAlert size={16} style={{ verticalAlign: '-4px', marginRight: 6 }} />This demo has no telephony service or DND registry connection. These settings are local controls only and do not establish legal compliance.</div>
      <div className="grid compliance-grid" style={{ marginTop: 15 }}>
        <section className="panel">
          <div className="panel-heading"><div><h2>Outbound safeguards</h2><p>Demo controls · persisted in this browser</p></div><Badge>Local only</Badge></div>
          <div className="setting-list">{controls.map((control) => <div className="setting-row" key={control.key}><div><strong style={{ color: control.danger ? 'var(--red)' : undefined }}>{control.title}</strong><small>{control.detail}</small></div><button className={`switch ${settings[control.key] ? 'on' : ''}`} type="button" role="switch" aria-checked={settings[control.key]} aria-label={control.title} onClick={() => onToggle(control.key)}><span /></button></div>)}</div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Do-not-call suppression</h2><p>Opt-outs are excluded from future outreach</p></div><Badge>{suppressed.length} suppressed</Badge></div>
          {suppressed.length ? <div className="activity-list">{suppressed.map((lead) => <div className="activity" key={lead.id}><div className="activity-icon" style={{ color: 'var(--red)', background: 'var(--red-soft)' }}><X size={15} /></div><div><div className="activity-name">{lead.name}</div><div className="activity-desc">{maskPhone(lead.phone)} · {lead.source}</div></div><Badge>Opted out</Badge></div>)}</div> : <EmptyState title="No suppressed leads" detail="Opt-out requests will appear here and remain excluded." />}
        </section>
      </div>
      <section className="panel" style={{ marginTop: 15 }}>
        <div className="panel-heading"><div><h2>Consent audit</h2><p>Sample data only · consent evidence is not attached in this local build</p></div></div>
        <div className="table-wrap"><table><thead><tr><th>Lead</th><th>Source</th><th>Consent</th><th>Outreach status</th><th>Action</th></tr></thead><tbody>{leads.slice(0, 7).map((lead) => <tr key={lead.id}><td>{lead.name}</td><td>{lead.source}</td><td><span className={lead.consent ? 'consent-yes' : 'consent-no'}>{lead.consent ? 'Recorded (demo)' : 'Not recorded'}</span></td><td><Badge>{lead.status}</Badge></td><td>{lead.status !== 'Opted out' && <button className="button button-secondary button-small" type="button" onClick={() => onOptOut(lead.id)}>Mark opt-out</button>}</td></tr>)}</tbody></table></div>
      </section>
    </>
  )
}

// Workspace analytics from lead, call, and appointment data.
function AnalyticsPage({ workspace, connectRate }: { workspace: WorkspaceData; connectRate: number }) {
  const callCount = workspace.calls.length
  const booked = workspace.appointments.length
  const qualified = workspace.leads.filter((lead) => ['Interested', 'Callback requested'].includes(lead.status)).length
  const stats = [
    { label: 'Contact rate', value: `${connectRate}%`, note: 'Sample calls with a recorded conversation' },
    { label: 'Qualified interest', value: qualified, note: 'Leads marked interested or callback requested' },
    { label: 'Appointments booked', value: booked, note: 'Counselling calls and campus visits' },
    { label: 'Manual calls replaced', value: 0, note: 'Not measured in local demo' },
  ]
  const funnel = [
    ['Total leads', workspace.leads.length],
    ['Consent recorded', workspace.leads.filter((lead) => lead.consent).length],
    ['Conversation complete', callCount],
    ['Interested / callback', workspace.calls.filter((call) => ['Interested', 'Callback requested'].includes(call.outcome)).length],
    ['Appointment', booked],
  ] as const
  const max = Math.max(1, ...funnel.map((item) => item[1]))
  return (
    <>
      <PageIntro eyebrow="Success metrics" title="Analytics" description="Use this sample dashboard to review contact rate, qualified interest and booked counselling. Figures are illustrative demo data." />
      <div className="grid kpi-grid">{stats.map((item, index) => <Kpi key={item.label} label={item.label} value={item.value} sub={item.note} color={['#138475', '#d58b39', '#5881b2', '#7654a8'][index]} soft={['#e3f2ea', '#fbf0d9', '#e8effa', '#f0eafa'][index]} icon={[PhoneCall, Handshake, CalendarDays, UsersRound][index]} />)}</div>
      <section className="panel">
        <div className="panel-heading"><div><h2>Lead qualification funnel</h2><p>Local workspace totals · not live provider metrics</p></div><Badge>Sample data</Badge></div>
        <div className="funnel">{funnel.map(([label, count], index) => <div className="f-row" key={label} style={{ display: 'grid', gridTemplateColumns: '145px minmax(0, 1fr) 40px', gap: 12, alignItems: 'center', marginTop: 11, fontSize: 11 }}><span>{label}</span><div className="f-bar" style={{ height: 17, background: '#efede6', borderRadius: 5, overflow: 'hidden' }}><div className="f-fill" style={{ width: `${Math.max(count ? 8 : 0, count / max * 100)}%`, height: '100%', background: index === funnel.length - 1 ? '#d58b39' : '#138475', borderRadius: 5 }} /></div><strong style={{ textAlign: 'right' }}>{count}</strong></div>)}</div>
      </section>
      <div className="call-footer" style={{ marginTop: 15 }}>This local MVP does not calculate cost per qualified lead, attribution accuracy or counsellor workload reduction.</div>
    </>
  )
}

function formatPaise(amountPaise: number, currency = 'INR'): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amountPaise / 100)
}

// Cross-organization adoption and verified revenue metrics.
function PlatformAnalyticsPage({ analytics, loading, error, demo, onNavigate }: {
  analytics: PlatformAnalytics | null
  loading: boolean
  error: string
  demo: boolean
  onNavigate: (page: PageKey) => void
}) {
  const data = analytics ?? {
    organizations: 0,
    activeOrganizations: 0,
    activeSubscriptions: 0,
    callAttempts: 0,
    paymentCount: 0,
    collectedRevenuePaise: 0,
    collectedRevenueThisMonthPaise: 0,
    monthlyRevenue: [],
  }
  const maxRevenue = Math.max(1, ...data.monthlyRevenue.map((item) => item.amountPaise))
  return (
    <>
      <PageIntro eyebrow="Platform metrics" title="Analytics" description="A cross-organization view of platform adoption, subscription activity, call records, and verified payment collections." actions={<button type="button" className="button button-secondary" onClick={() => onNavigate('revenue')}><ArrowUpRight size={15} />View revenue</button>} />
      {demo && <div className="demo-banner"><ShieldAlert size={16} /><span><strong>Local demo metrics.</strong> Organization and call counts come from this browser. Revenue and payments are zero because the demo does not process payments.</span></div>}
      {error && <div className="login-error" role="alert">{error}</div>}
      {(analytics || demo) && <div className="grid kpi-grid">
        <Kpi label="Organizations" value={data.organizations} sub={`${data.activeOrganizations} active`} color="#138475" soft="#e3f2ea" icon={Building2} />
        <Kpi label="Active subscriptions" value={data.activeSubscriptions} sub="Currently active plans" color="#5881b2" soft="#e8effa" icon={CreditCard} />
        <Kpi label="Call attempts" value={data.callAttempts.toLocaleString('en-IN')} sub="Persisted platform records" color="#7654a8" soft="#f0eafa" icon={PhoneCall} />
        <Kpi label="Collected this month" value={formatPaise(data.collectedRevenueThisMonthPaise)} sub="Verified Razorpay charges" color="#d58b39" soft="#fbf0d9" icon={Activity} />
      </div>}
      <section className="panel">
        <div className="panel-heading"><div><h2>Collected revenue · last 12 months</h2><p>Revenue is counted only after a verified captured-payment webhook.</p></div><button className="link-button" type="button" onClick={() => onNavigate('payments')}>Payment records <ArrowUpRight size={13} /></button></div>
        {loading && <div className="call-footer">Loading platform metrics…</div>}
        {!loading && !error && data.monthlyRevenue.length > 0 ? <div className="revenue-chart" aria-label="Monthly collected revenue">
          {data.monthlyRevenue.map((item) => <div className="revenue-column" key={item.month} title={`${item.month}: ${formatPaise(item.amountPaise)}`}>
            <strong>{formatPaise(item.amountPaise)}</strong>
            <div className="revenue-bar-track"><span style={{ height: `${item.amountPaise ? Math.max(5, item.amountPaise / maxRevenue * 100) : 0}%` }} /></div>
            <small>{new Date(`${item.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })}</small>
          </div>)}
        </div> : !loading && !error && <EmptyState title={demo ? 'No collected revenue in demo mode' : 'No payment history yet'} detail={demo ? 'Payment collection is not enabled for local demo accounts.' : 'Verified subscription charge events will appear here after billing is configured.'} />}
      </section>
      <div className="call-footer" style={{ marginTop: 14 }}>{demo ? 'Demo amounts are intentionally not invented.' : 'Payment history begins when the payment-record migration is deployed; older Razorpay charges are not backfilled.'}</div>
    </>
  )
}

// Verified subscription payment records.
function PlatformPaymentsPage({ payments, loading, error, demo }: {
  payments: PlatformPayment[]
  loading: boolean
  error: string
  demo: boolean
}) {
  return (
    <>
      <PageIntro eyebrow="Platform billing" title="Payments" description="Review successful Razorpay subscription charges recorded from verified webhooks." actions={<Badge>{payments.length} records</Badge>} />
      {demo && <div className="demo-banner"><ShieldAlert size={16} /><span><strong>Demo mode.</strong> No payments have been processed. The rows here will populate only in the server-backed platform admin.</span></div>}
      {error && <div className="login-error" role="alert">{error}</div>}
      <div className="table-panel"><div className="table-wrap">
        <table><thead><tr><th>Payment ID</th><th>Organization</th><th>Plan</th><th>Amount</th><th>Currency</th><th>Captured at</th><th>Status</th></tr></thead>
          <tbody>{payments.map((payment) => <tr key={payment.paymentId}>
            <td><strong>{payment.paymentId}</strong></td><td>{payment.organizationName}</td>
            <td>{subscriptionPlans.find((plan) => plan.id === payment.planId)?.name ?? payment.planId}</td>
            <td>{formatPaise(payment.amountPaise, payment.currency)}</td><td>{payment.currency}</td>
            <td>{new Date(payment.capturedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}</td>
            <td><Badge>Captured</Badge></td>
          </tr>)}</tbody>
        </table>
        {!loading && !error && !payments.length && <EmptyState title={demo ? 'No demo payments' : 'No captured payments yet'} detail={demo ? 'Local demo subscriptions do not charge a payment method.' : 'Successful subscription charges will appear after Razorpay sends a verified webhook.'} />}
        {loading && <div className="call-footer">Loading payment records…</div>}
      </div><div className="table-foot"><span>Only verified captured charges are shown.</span><span>Showing the latest 200 records.</span></div></div>
      <div className="call-footer" style={{ marginTop: 14 }}>Refunds, chargebacks, and historical transactions are not included in this payment feed yet.</div>
    </>
  )
}

// Revenue overview and billing history.
function PlatformRevenuePage({ analytics, loading, error, demo, onNavigate }: {
  analytics: PlatformAnalytics | null
  loading: boolean
  error: string
  demo: boolean
  onNavigate: (page: PageKey) => void
}) {
  const total = analytics?.collectedRevenuePaise ?? 0
  const month = analytics?.collectedRevenueThisMonthPaise ?? 0
  return (
    <>
      <PageIntro eyebrow="Platform billing" title="Revenue" description="Revenue totals are based on captured payments received from verified Razorpay subscription webhooks—not plan prices or projected recurring charges." actions={<button type="button" className="button button-secondary" onClick={() => onNavigate('payments')}><CreditCard size={15} />View payments</button>} />
      {demo && <div className="demo-banner"><ShieldAlert size={16} /><span><strong>Local demo mode.</strong> No payment provider is connected, so collected revenue remains ₹0.</span></div>}
      {error && <div className="login-error" role="alert">{error}</div>}
      {(analytics || demo) && <div className="grid kpi-grid">
        <Kpi label="All-time collected" value={formatPaise(total)} sub="Captured payment records" color="#138475" soft="#e3f2ea" icon={CreditCard} />
        <Kpi label="Collected this month" value={formatPaise(month)} sub="Current calendar month" color="#d58b39" soft="#fbf0d9" icon={Activity} />
        <Kpi label="Active subscriptions" value={analytics?.activeSubscriptions ?? 0} sub="Not counted as revenue until charged" color="#5881b2" soft="#e8effa" icon={CheckCircle2} />
        <Kpi label="Payment records" value={loading ? '…' : analytics?.paymentCount ?? 0} sub="Captured charges recorded" color="#7654a8" soft="#f0eafa" icon={FileText} />
      </div>}
      <section className="panel">
        <div className="panel-heading"><div><h2>Monthly collections</h2><p>Based on the provider capture timestamp.</p></div></div>
        {loading && <div className="call-footer">Loading revenue totals…</div>}
        {!loading && !error && analytics?.monthlyRevenue.length ? <div className="revenue-chart" aria-label="Monthly collected revenue">
          {analytics.monthlyRevenue.map((item) => {
            const max = Math.max(1, ...analytics.monthlyRevenue.map((entry) => entry.amountPaise))
            return <div className="revenue-column" key={item.month} title={`${item.month}: ${formatPaise(item.amountPaise)}`}>
              <strong>{formatPaise(item.amountPaise)}</strong>
              <div className="revenue-bar-track"><span style={{ height: `${item.amountPaise ? Math.max(5, item.amountPaise / max * 100) : 0}%` }} /></div>
              <small>{new Date(`${item.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })}</small>
            </div>
          })}
        </div> : !loading && !error && <EmptyState title="No collections recorded" detail="Verified captured payments will be included as Razorpay charge webhooks arrive." />}
      </section>
      <div className="call-footer" style={{ marginTop: 14 }}>The payments migration does not import historical charges. Totals start with verified payment events received after deployment.</div>
    </>
  )
}

// Operational tools for resetting the active workspace.
function OperationsPage({ workspace, onReset }: { workspace: WorkspaceData; onReset: () => void }) {
  const browserVoiceAvailable = 'speechSynthesis' in window && window.speechSynthesis.getVoices().length > 0
  return (
    <>
      <PageIntro eyebrow="Platform operations" title="Super Admin" description="Monitor this demo instance and run local maintenance actions. Super Admin includes all institute-admin permissions." />
      <div className="demo-banner"><ShieldAlert size={16} /><span><strong>Demo-only access.</strong> This role is stored in this browser and is not protected by server authentication. It cannot manage a deployed service or other users' devices.</span></div>
      <div className="grid operations-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Application status</h2><p>Current browser instance</p></div><Badge>Running</Badge></div>
          <div className="setting-list">
            <div className="setting-row"><div><strong>Application</strong><small>Frontend is active in this browser</small></div><Badge>Online</Badge></div>
            <div className="setting-row"><div><strong>Workspace storage</strong><small>Browser local storage · this device only</small></div><Badge>Local</Badge></div>
            <div className="setting-row"><div><strong>Browser voice playback</strong><small>{browserVoiceAvailable ? 'Installed language voices are available' : 'Language voice availability is checked during playback'}</small></div><Badge>{browserVoiceAvailable ? 'Ready' : 'Check on playback'}</Badge></div>
            <div className="setting-row"><div><strong>Telephony / integrations</strong><small>No providers or live calls are connected</small></div><Badge>Offline</Badge></div>
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Workspace inventory</h2><p>Records currently stored in this browser</p></div><Badge>Local demo</Badge></div>
          <dl className="detail-list">
            <dt>Student leads</dt><dd>{workspace.leads.length}</dd>
            <dt>Call records</dt><dd>{workspace.calls.length}</dd>
            <dt>Campaigns</dt><dd>{workspace.campaigns.length}</dd>
            <dt>Appointments</dt><dd>{workspace.appointments.length}</dd>
            <dt>Knowledge items</dt><dd>{workspace.knowledge.length}</dd>
          </dl>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Maintenance</h2><p>Actions affect only this browser's demo data</p></div></div>
          <p className="muted" style={{ fontSize: 11, lineHeight: 1.7 }}>Reload the local application or restore the original sample workspace. Export any data you need before resetting.</p>
          <div className="intro-actions" style={{ marginTop: 12 }}>
            <button type="button" className="button button-secondary" onClick={() => window.location.reload()}><RefreshCw size={14} />Reload application</button>
            <button type="button" className="button button-danger" onClick={() => {
              if (window.confirm('Restore the original sample data? Current local demo changes will be replaced.')) onReset()
            }}><RefreshCw size={14} />Reset workspace</button>
          </div>
        </section>
      </div>
    </>
  )
}

// Account and organization settings.
function SettingsPage({ onReset, user, organization }: { onReset: () => void; user: UserRole; organization: Organization }) {
  return (
    <>
      <PageIntro eyebrow="Workspace preferences" title="Settings" description="Local demo account and organization configuration. Server authentication, shared tenancy, and production integrations are not connected." />
      <div className="grid knowledge-grid">
        <section className="panel">
          <div className="panel-heading"><div><h2>Institute profile</h2><p>Used in simulated AI introductions</p></div><Badge>Demo profile</Badge></div>
          <dl className="detail-list"><dt>Organization</dt><dd>{organization.name}</dd><dt>Type</dt><dd>{organization.kind}</dd><dt>City</dt><dd>{organization.city}</dd><dt>Owner</dt><dd>{organization.ownerName}</dd><dt>Default language</dt><dd>Telugu · English</dd><dt>Current role</dt><dd>{user === 'Super Admin' ? 'Super admin · Platform team' : user === 'Admin' ? 'Organization owner' : 'Counsellor · Priya Nair'}</dd><dt>Timezone</dt><dd>Asia/Kolkata (IST)</dd></dl>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Integrations</h2><p>Provider connections for production setup</p></div></div>
          <div className="setting-list">{[
            ['Telephony provider', 'Not connected'], ['Voice AI provider', 'Not connected'], ['Calendar sync', 'Demo calendar only'], ['WhatsApp / SMS', 'Not connected'],
          ].map(([label, value]) => <div className="setting-row" key={label}><div><strong>{label}</strong><small>{value}</small></div><Badge>Setup required</Badge></div>)}</div>
        </section>
        <section className="panel">
          <div className="panel-heading"><div><h2>Local workspace data</h2><p>Saved to browser local storage on this device only</p></div><Badge>Browser only</Badge></div>
          <p className="muted" style={{ fontSize: 11, lineHeight: 1.7 }}>Clear the workspace to restore the original sample students, calls and appointments. This action does not affect exported CSV files.</p>
          <button type="button" className="button button-danger" style={{ marginTop: 10 }} onClick={onReset}><RefreshCw size={14} />Reset sample data</button>
        </section>
      </div>
    </>
  )
}

// Lead detail view and opt-out controls.
function LeadDetail({ lead, onClose, onCall, onOptOut }: {
  lead: Lead
  onClose: () => void
  onCall: () => void
  onOptOut: () => void
}) {
  return (
    <Modal title={lead.name} subtitle="Lead profile · phone number visible only in this demo detail view" onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 11, marginBottom: 17 }}><span className="mini-avatar" style={{ width: 42, height: 42, fontSize: 13 }}>{initials(lead.name)}</span><div><Badge>{lead.status}</Badge><div className={lead.consent ? 'consent-yes' : 'consent-no'} style={{ marginTop: 7, fontSize: 10 }}>{lead.consent ? 'Consent recorded in demo data' : 'No active consent'}</div></div></div>
      <dl className="detail-list"><dt>Phone</dt><dd>{lead.phone}</dd><dt>Course interest</dt><dd>{lead.course}</dd><dt>Source</dt><dd>{lead.source}</dd><dt>Language</dt><dd>{lead.language}</dd><dt>City</dt><dd>{lead.city || 'Not provided'}</dd><dt>Added</dt><dd>{lead.created}</dd></dl>
      <div className="call-footer" style={{ marginTop: 16 }}>No consent evidence, recordings or third-party CRM data are connected in this local prototype.</div>
      <div className="modal-actions">{lead.status !== 'Opted out' && <button type="button" className="button button-danger" onClick={onOptOut}>Mark opted out</button>}<button type="button" className="button button-secondary" onClick={onClose}>Close</button><button type="button" className="button button-primary" disabled={!lead.consent || ['Opted out', 'Not interested'].includes(lead.status)} onClick={onCall}><PhoneCall size={14} />Test call</button></div>
    </Modal>
  )
}

export default App
