import { useMemo, useState } from 'react'
import { Segmented } from '../components/ui'
import { fmt, useJson, type YieldData } from '../lib/data'
import { BASE, PRESETS, evaluate, type AssetType, type Inputs } from '../lib/investment'

// Investment case: a short dashboard for investors and SDP finance.
// Yield and weather spread: yield.json (NASA POWER + pvlib). Prices, capex, lease, loan terms: sample.

const ASSETS: { id: AssetType; label: string }[] = [
  { id: 'cream', label: 'Homes' },
  { id: 'onsite', label: 'Commercial roofs' },
  { id: 'cress', label: 'Corporate buyer' },
]
const GRID_T_CO2_PER_MWH = 0.74 // Energy Commission 2024, same factor as Energy analysis

const rm = (x: number) => (Math.abs(x) >= 1e6 ? `RM ${fmt(x / 1e6, 1)}m` : `RM ${fmt(Math.round(x / 1000))}k`)
const pct = (x: number | null) => (x === null || !isFinite(x) ? '—' : `${fmt(x * 100, 1)}%`)

function Big({ label, value, sub, tone = 'ink' }: { label: string; value: string; sub: string; tone?: 'ink' | 'green' }) {
  return (
    <div className="card px-6 py-5">
      <div className="text-sm text-muted">{label}</div>
      <div className={`mt-2 text-[36px] font-medium leading-none num ${tone === 'green' ? 'text-primary' : ''}`}>{value}</div>
      <div className="mt-2 text-sm text-muted">{sub}</div>
    </div>
  )
}

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  const id = `inv-${label.replace(/\W+/g, '-')}`
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm">{label}</label>
        <span className="num text-sm">{fmt(value)} <span className="text-muted">{unit}</span></span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-11 w-full accent-[#1F6F57]" />
    </div>
  )
}

export default function Investment() {
  const { data: y, error } = useJson<YieldData>('yield.json')
  const [asset, setAsset] = useState<AssetType>('cream')
  const [over, setOver] = useState<Partial<Inputs>>({})

  const weather = useMemo(() => {
    if (!y) return null
    const yrs = Object.values(y.annual_by_year)
    const mean = yrs.reduce((s, v) => s + v, 0) / yrs.length
    const sd = Math.sqrt(yrs.reduce((s, v) => s + (v - mean) ** 2, 0) / (yrs.length - 1))
    const recent = Object.entries(y.annual_by_year).sort(([a], [b]) => Number(a) - Number(b)).slice(-3).reduce((s, [, v]) => s + v, 0) / 3
    return { recent, sigma: sd / mean }
  }, [y])

  const inputs: Inputs | null = weather && { ...BASE, ...PRESETS[asset], yieldP50: weather.recent, sigmaWeather: weather.sigma, ...over }
  const key = JSON.stringify(inputs)
  const r = useMemo(() => (inputs ? evaluate(inputs) : null), [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const risks = useMemo(() => {
    if (!inputs || !r || r.irrP50 === null) return []
    const base = r.irrP50
    const d = (p: Partial<Inputs>) => (evaluate({ ...inputs, ...p }).irrP50 ?? 0) - base
    const all = [
      asset === 'cream' && { label: 'Grid charge back to 15 sen', delta: d({ accessCharge: 15 }) },
      asset === 'cress' && { label: 'No battery (non-firm supply)', delta: d({ accessCharge: 40, batteryPerKwp: 0 }) },
      { label: 'Sale price 4 sen lower', delta: d({ salePrice: inputs.salePrice - 4 }) },
      { label: 'Cost 10% higher', delta: d({ capexPerKwp: inputs.capexPerKwp * 1.1 }) },
      { label: 'Bad weather every year', delta: d({ yieldP50: inputs.yieldP50 * r.p90Factor }) },
    ].filter(Boolean) as { label: string; delta: number }[]
    return all.sort((a, b) => a.delta - b.delta).slice(0, 3)
  }, [key, asset]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="text-warn">Could not load yield data: {error}</p>
  if (!inputs || !r) return <p className="text-muted">Loading…</p>

  const set = (k: keyof Inputs) => (v: number) => setOver((o) => ({ ...o, [k]: v }))
  const mwh = (inputs.kwp * inputs.yieldP50) / 1000
  // what SDP keeps per kWh sold, before paying back the panels (O&M spread over each kWh)
  const margin = inputs.salePrice - inputs.accessCharge - inputs.lease - (inputs.omPerKwp / inputs.yieldP50) * 100
  const co2 = mwh * GRID_T_CO2_PER_MWH

  // cumulative cash chart
  const W = 640, H = 240, P = { l: 60, r: 24, t: 30, b: 26 }
  const cum = (cf: number[]) => cf.reduce<number[]>((a, c) => [...a, a[a.length - 1] + c], [-r.capex])
  const c50 = cum(r.cfP50), c90 = cum(r.cfP90)
  const lo = Math.min(...c90), hi = Math.max(...c50, 0)
  const x = (t: number) => P.l + (t / inputs.years) * (W - P.l - P.r)
  const yy = (v: number) => P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b)
  const line = (c: number[]) => c.map((v, t) => `${t ? 'L' : 'M'}${x(t).toFixed(1)},${yy(v).toFixed(1)}`).join('')
  const maxAbs = Math.max(0.005, ...risks.map((s) => Math.abs(s.delta)))

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-sm font-medium text-primary">For investors</p>
          <h1 className="text-[28px] font-semibold leading-tight">Investment case</h1>
        </div>
        <Segmented label="Asset type" options={ASSETS} value={asset} onChange={(a) => { setAsset(a); setOver({}) }} />
      </header>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Big label="Return (IRR)" value={pct(r.irrP50)} sub={`Bad year: ${pct(r.irrP90)}`} tone="green" />
        <Big label="SDP keeps per kWh" value={`${fmt(margin, 0)} sen`} sub={`of ${fmt(inputs.salePrice, 0)} sen sold · after grid charge, lease, upkeep`} tone="green" />
        <Big label="Payback" value={r.paybackP50 === null ? '—' : `${fmt(r.paybackP50, 1)} yrs`} sub={`${rm(r.revenueY1P50)} revenue / yr`} />
        <Big label="CO₂ avoided" value={`${fmt(co2 / 1000, 1)} kt`} sub={`per year · ${fmt(mwh, 0)} MWh clean power`} tone="green" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <section className="card p-6" aria-labelledby="cash-h">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="cash-h" className="text-lg font-semibold">Cash over {inputs.years} years</h2>
            <div className="flex gap-4 text-sm">
              <span className="inline-flex items-center gap-2"><span className="h-0.5 w-5 bg-primary" />Expected</span>
              <span className="inline-flex items-center gap-2"><span className="h-0.5 w-5 bg-amber" />Bad year (P90)</span>
            </div>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 w-full" role="img" aria-label={`Ends at ${rm(c50[c50.length - 1])} expected, ${rm(c90[c90.length - 1])} in bad years`}>
            <line x1={P.l} x2={W - P.r} y1={yy(0)} y2={yy(0)} stroke="#15201B" />
            {[0, 5, 10, 15, 20, 25].map((t) => <text key={t} x={x(t)} y={H - 6} textAnchor="middle" className="fill-[#5B655F] text-[11px]">yr {t}</text>)}
            {[lo, 0].map((v, k) => <text key={k} x={P.l - 8} y={yy(v) + 4} textAnchor="end" className="fill-[#5B655F] text-[11px]">{rm(v)}</text>)}
            <path d={line(c90)} fill="none" stroke="#E39B2E" strokeWidth={2.5} />
            <path d={line(c50)} fill="none" stroke="#1F6F57" strokeWidth={3} />
            <circle cx={x(inputs.years)} cy={yy(c50[c50.length - 1])} r={4} fill="#1F6F57" />
            <text x={x(inputs.years) - 8} y={yy(c50[c50.length - 1]) - 10} textAnchor="end" className="fill-[#15201B] text-[13px] font-medium">{rm(c50[c50.length - 1])} profit</text>
          </svg>
        </section>

        <section className="card p-6" aria-labelledby="risk-h">
          <h2 id="risk-h" className="text-lg font-semibold">Biggest risks</h2>
          <p className="text-sm text-muted">Points lost from the return</p>
          <ul className="mt-5 space-y-5">
            {risks.map((s) => (
              <li key={s.label}>
                <div className="flex justify-between text-sm"><span>{s.label}</span><span className="num text-warn">{fmt(s.delta * 100, 1)}</span></div>
                <div className="mt-1.5 h-2.5 rounded bg-page"><div className="h-full rounded bg-warn/80" style={{ width: `${(Math.abs(s.delta) / maxAbs) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <details className="card mt-6 px-6 py-3">
        <summary className="min-h-touch cursor-pointer text-sm font-medium text-primary">Adjust assumptions</summary>
        <div className="mb-3 mt-2 grid gap-6 md:grid-cols-3">
          <Slider label="System size" value={inputs.kwp} min={100} max={asset === 'cream' ? 2000 : 5000} step={100} unit="kWp" onChange={set('kwp')} />
          <Slider label="Sale price" value={inputs.salePrice} min={25} max={55} step={1} unit="sen/kWh" onChange={set('salePrice')} />
          {asset !== 'onsite'
            ? <Slider label="Grid charge" value={inputs.accessCharge} min={0} max={45} step={1} unit="sen/kWh" onChange={set('accessCharge')} />
            : <Slider label="Cost" value={inputs.capexPerKwp} min={1800} max={4200} step={100} unit="RM/kWp" onChange={set('capexPerKwp')} />}
        </div>
      </details>

      <p className="mt-4 text-xs text-muted">Solar output from 11 years of real weather data. Prices, costs and loan terms are sample figures until SDP shares real ones.</p>
    </div>
  )
}
