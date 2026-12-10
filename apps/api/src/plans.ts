export const plans = [
  { id: 'pilot', name: 'Pilot', monthlyPricePaise: 499_900, monthlyPrice: '₹4,999', includedMinutes: 500, overagePaisePerMinute: 400, overageRate: '₹4/min' },
  { id: 'standard', name: 'Standard', monthlyPricePaise: 999_900, monthlyPrice: '₹9,999', includedMinutes: 1_500, overagePaisePerMinute: 350, overageRate: '₹3.50/min' },
  { id: 'professional', name: 'Professional', monthlyPricePaise: 1_999_900, monthlyPrice: '₹19,999', includedMinutes: 4_000, overagePaisePerMinute: 300, overageRate: '₹3/min' },
  { id: 'enterprise', name: 'Enterprise', monthlyPricePaise: null, monthlyPrice: 'Custom', includedMinutes: null, overagePaisePerMinute: null, overageRate: 'Negotiated rate' },
] as const

export type PlanId = typeof plans[number]['id']
