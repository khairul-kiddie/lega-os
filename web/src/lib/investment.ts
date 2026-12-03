// Investment case maths (see pages/Investment.tsx). Pure functions so they can be tested.
// All money in RM, energy in kWh, prices in sen/kWh.

export type AssetType = 'cream' | 'onsite' | 'cress'

export interface Inputs {
  kwp: number
  capexPerKwp: number
  /** extra capex for a battery that makes supply "firm" (CRESS firm only) */
  batteryPerKwp: number
  salePrice: number
  accessCharge: number
  lease: number
  omPerKwp: number
  years: number
  degradation: number
  /** P50 specific yield, kWh/kWp/yr */
  yieldP50: number
  /** year-to-year weather spread (1 sigma, fraction) */
  sigmaWeather: number
  /** model + data uncertainty (1 sigma, fraction): unvalidated simulation, sample roofs */
  sigmaModel: number
  interest: number
  tenor: number
  dscrTarget: number
}

export const Z90 = 1.2816

/** One-year P90 as a fraction of P50, combining weather and model uncertainty. */
export function p90Factor(i: Pick<Inputs, 'sigmaWeather' | 'sigmaModel'>): number {
  return 1 - Z90 * Math.sqrt(i.sigmaWeather ** 2 + i.sigmaModel ** 2)
}

export function capex(i: Inputs): number {
  return i.kwp * (i.capexPerKwp + i.batteryPerKwp)
}

/** Cash flow available each year (before debt), years 1..N. */
export function cashFlows(i: Inputs, yieldPerKwp: number): number[] {
  const margin = (i.salePrice - i.accessCharge - i.lease) / 100 // RM per kWh
  return Array.from({ length: i.years }, (_, t) => i.kwp * (yieldPerKwp * (1 - i.degradation) ** t * margin - i.omPerKwp))
}

export function irr(flows: number[]): number | null {
  const npv = (r: number) => flows.reduce((s, c, t) => s + c / (1 + r) ** t, 0)
  let lo = -0.99
  let hi = 1
  if (npv(lo) * npv(hi) > 0) return null
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2
    if (npv(mid) > 0) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

export function annuity(rate: number, n: number): number {
  return rate === 0 ? 1 / n : rate / (1 - (1 + rate) ** -n)
}

export function payback(capexRm: number, flows: number[]): number | null {
  let cum = -capexRm
  for (let t = 0; t < flows.length; t++) {
    if (cum + flows[t] >= 0) return t + (-cum / flows[t])
    cum += flows[t]
  }
  return null
}

export interface Result {
  capex: number
  p90Factor: number
  yieldP90: number
  cfP50: number[]
  cfP90: number[]
  irrP50: number | null
  irrP90: number | null
  revenueY1P50: number
  revenueY1P90: number
  /** largest loan a bank would size on P90 cash flow at the DSCR target */
  maxDebt: number
  debtShare: number
  debtService: number
  minDscrP90: number | null
  equityIrrP50: number | null
  paybackP50: number | null
}

export function evaluate(i: Inputs): Result {
  const f = p90Factor(i)
  const yP90 = i.yieldP50 * f
  const cfP50 = cashFlows(i, i.yieldP50)
  const cfP90 = cashFlows(i, yP90)
  const c = capex(i)
  const a = annuity(i.interest, i.tenor)
  const tenorCf = cfP90.slice(0, i.tenor)
  const minCf = Math.min(...tenorCf)
  const maxDebt = Math.max(0, Math.min(c, minCf / i.dscrTarget / a))
  const ds = maxDebt * a
  const equityFlows = [-(c - maxDebt), ...cfP50.map((x, t) => x - (t < i.tenor ? ds : 0))]
  return {
    capex: c,
    p90Factor: f,
    yieldP90: yP90,
    cfP50,
    cfP90,
    irrP50: irr([-c, ...cfP50]),
    irrP90: irr([-c, ...cfP90]),
    revenueY1P50: i.kwp * i.yieldP50 * i.salePrice / 100,
    revenueY1P90: i.kwp * yP90 * i.salePrice / 100,
    maxDebt,
    debtShare: c > 0 ? maxDebt / c : 0,
    debtService: ds,
    minDscrP90: ds > 0 ? minCf / ds : null,
    equityIrrP50: maxDebt < c ? irr(equityFlows) : null,
    paybackP50: payback(c, cfP50),
  }
}

export const BASE: Omit<Inputs, 'yieldP50' | 'sigmaWeather'> = {
  kwp: 2000,
  capexPerKwp: 3200,
  batteryPerKwp: 0,
  salePrice: 40,
  accessCharge: 9,
  lease: 4,
  omPerKwp: 40,
  years: 25,
  degradation: 0.005,
  sigmaModel: 0.05,
  interest: 0.05,
  tenor: 10,
  dscrTarget: 1.2,
}

/** Starting assumptions per asset type. Prices, capex and lease are placeholders until SDP shares real figures. */
export const PRESETS: Record<AssetType, Partial<Inputs>> = {
  cream: { kwp: 2000, capexPerKwp: 3200, batteryPerKwp: 0, salePrice: 40, accessCharge: 9, lease: 4 },
  onsite: { kwp: 1000, capexPerKwp: 2400, batteryPerKwp: 0, salePrice: 40, accessCharge: 0, lease: 0 },
  cress: { kwp: 2000, capexPerKwp: 2400, batteryPerKwp: 900, salePrice: 45, accessCharge: 18, lease: 0 },
}
