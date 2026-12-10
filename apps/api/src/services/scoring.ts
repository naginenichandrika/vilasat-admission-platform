export interface ScoringWeights {
  connectedCall: number
  qualifiedInterest: number
  followUpCompleted: number
  appointment: number
  admission: number
  dataAccuracy: number
}

export interface CounsellorMetrics {
  callsAttempted: number
  callsConnected: number
  qualifiedInterests: number
  followUpsCompleted: number
  followUpsPending: number
  appointments: number
  admissions: number
  accurateRecords: number
  auditedRecords: number
}

export interface ScoredCounsellor {
  counsellorId: string
  score: number
  rank: number
  rates: Record<string, number>
  workload: number
}

export const DEFAULT_WEIGHTS: ScoringWeights = {
  connectedCall: 20,
  qualifiedInterest: 25,
  followUpCompleted: 15,
  appointment: 15,
  admission: 20,
  dataAccuracy: 5,
}

/**
 * Empirical-Bayes smoothing: a counsellor with 2 calls and 2 connections is not
 * ranked above one with 200 calls and 120 connections. Low-volume rates are
 * pulled toward the team prior, which is the "avoid unfair rankings" guard.
 */
export function smoothedRate(success: number, total: number, prior: number, priorWeight = 10): number {
  if (total < 0 || success < 0) throw new Error('Counts cannot be negative.')
  if (total === 0) return prior
  const boundedPrior = Math.min(Math.max(prior, 0), 1)
  const boundedSuccess = Math.min(success, total)
  return (boundedSuccess + boundedPrior * priorWeight) / (total + priorWeight)
}

export function validateWeights(weights: ScoringWeights): void {
  const entries = Object.entries(weights)
  if (entries.some(([, value]) => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
    throw new Error('Scoring weights must be non-negative numbers.')
  }
  if (entries.every(([, value]) => value === 0)) {
    throw new Error('At least one scoring weight must be positive.')
  }
}

export function scoreCounsellors(
  input: Array<{ counsellorId: string; metrics: CounsellorMetrics }>,
  weights: ScoringWeights = DEFAULT_WEIGHTS,
): ScoredCounsellor[] {
  validateWeights(weights)
  const totalWeight = Object.values(weights).reduce((sum, value) => sum + value, 0)

  const team = input.reduce(
    (accumulator, item) => {
      const metrics = item.metrics
      accumulator.attempted += metrics.callsAttempted
      accumulator.connected += metrics.callsConnected
      accumulator.qualified += metrics.qualifiedInterests
      accumulator.followCompleted += metrics.followUpsCompleted
      accumulator.followPending += metrics.followUpsPending
      accumulator.appointments += metrics.appointments
      accumulator.admissions += metrics.admissions
      accumulator.accurate += metrics.accurateRecords
      accumulator.audited += metrics.auditedRecords
      return accumulator
    },
    {
      attempted: 0, connected: 0, qualified: 0, followCompleted: 0, followPending: 0,
      appointments: 0, admissions: 0, accurate: 0, audited: 0,
    },
  )

  const prior = {
    connectedCall: team.attempted ? team.connected / team.attempted : 0,
    qualifiedInterest: team.connected ? team.qualified / team.connected : 0,
    followUpCompleted: team.followCompleted + team.followPending
      ? team.followCompleted / (team.followCompleted + team.followPending)
      : 0,
    appointment: team.qualified ? team.appointments / team.qualified : 0,
    admission: team.appointments ? team.admissions / team.appointments : 0,
    dataAccuracy: team.audited ? team.accurate / team.audited : 0,
  }

  const scored = input.map((item) => {
    const m = item.metrics
    const rates = {
      connectedCall: smoothedRate(m.callsConnected, m.callsAttempted, prior.connectedCall),
      qualifiedInterest: smoothedRate(m.qualifiedInterests, m.callsConnected, prior.qualifiedInterest),
      followUpCompleted: smoothedRate(
        m.followUpsCompleted,
        m.followUpsCompleted + m.followUpsPending,
        prior.followUpCompleted,
      ),
      appointment: smoothedRate(m.appointments, m.qualifiedInterests, prior.appointment),
      admission: smoothedRate(m.admissions, m.appointments, prior.admission),
      dataAccuracy: smoothedRate(m.accurateRecords, m.auditedRecords, prior.dataAccuracy),
    }
    const score = Object.entries(weights).reduce(
      (sum, [key, weight]) => sum + (rates[key as keyof typeof rates] ?? 0) * weight,
      0,
    ) / totalWeight * 100
    return {
      counsellorId: item.counsellorId,
      score: Math.round(score * 100) / 100,
      rank: 0,
      rates,
      workload: m.callsAttempted,
    }
  })

  scored.sort((a, b) => b.score - a.score || b.workload - a.workload)
  scored.forEach((entry, index) => {
    entry.rank = index + 1
  })
  return scored
}
