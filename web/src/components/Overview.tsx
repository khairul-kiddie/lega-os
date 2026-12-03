import { Link } from 'react-router-dom'
import { useMemo } from 'react'
import { fmt, useJson, type YieldData } from '../lib/data'
import { BASE, PRESETS, evaluate } from '../lib/investment'

interface Backtest { day_ahead_check: { p90_hit_rate: number; p50_mape_pct: number } }

/** Investor headline numbers for one 2 MWp block of leased home roofs (CREAM). Prices are sample values. */
export default function Overview() {
  const { data: y } = useJson<YieldData>('yield.json')
  const { data: bt } = useJson<Backtest>('forecast_backtest.json')

  const r = useMemo(() => {
    if (!y) return null
    const yrs = Object.values(y.annual_by_year)
    const mean = yrs.reduce((s, v) => s + v, 0) / yrs.length
    const sd = Math.sqrt(yrs.reduce((s, v) => s + (v - mean) ** 2, 0) / (yrs.length - 1))
    const recent = Object.entries(y.annual_by_year).sort(([a], [b]) => Number(a) - Number(b)).slice(-3).reduce((s, [, v]) => s + v, 0) / 3
    const inputs = { ...BASE, ...PRESETS.cream, yieldP50: recent, sigmaWeather: sd / mean }
    const res = evaluate(inputs)
    const margin = inputs.salePrice - inputs.accessCharge - inputs.lease - (inputs.omPerKwp / inputs.yieldP50) * 100
    const mwh = (inputs.kwp * inputs.yieldP50) / 1000
    return { res, margin, mwh, co2: mwh * 0.74 }
  }, [y])
  if (!r) return null

  const pct = (x: number | null) => (x == null ? '—' : `${fmt(x * 100, 1)}%`)
  const tile = (to: string, label: string, value: string, hint: string) => (
    <Link to={to} className="card block px-5 py-4 hover:ring-1 hover:ring-primary">
      <div className="text-sm text-muted">{label}</div>
      <div className="mt-1.5 text-[26px] font-medium leading-none num">{value}</div>
      <div className="mt-1.5 text-xs text-muted">{hint}</div>
    </Link>
  )
  return (
    <section aria-label="Investor overview" className="mb-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tile('/investment', 'SDP keeps per kWh', `${fmt(r.margin, 0)} sen`, 'sale price less grid charge, roof lease and upkeep')}
        {tile('/investment', 'Return on a 2 MWp home block', pct(r.res.irrP50), `${pct(r.res.irrP90)} in a bad weather year (P90)`)}
        {tile('/investment', 'Payback', r.res.paybackP50 ? `${fmt(r.res.paybackP50, 1)} yrs` : '—', `${fmt(r.mwh / 1000, 1)} GWh sold a year per block`)}
        {tile('/firming', 'Safe minimum held', bt ? `${Math.round(bt.day_ahead_check.p90_hit_rate * 100)}%` : '—', 'of days, forecast a day ahead (backtest 2024–25)')}
      </div>
      <p className="mt-2 text-xs text-muted">Roofs and weather are real; sale price, lease and costs are sample values until SDP shares its own.</p>
    </section>
  )
}
