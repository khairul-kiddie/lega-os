import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Kpi, PageHeader, SampleNote, Segmented } from '../components/ui'
import { fmt, useJson } from '../lib/data'

// Energy analysis: how much power the townships' home roofs could sell to local businesses under CREAM.
// CREAM: homeowners lease roofs to SDP (the LEGA); the power goes over TNB's wires to buyers within ~5 km.
// Residents earn lease income; they don't use this power themselves.
// Data: pipeline/lega/energy_balance.py -> energy_balance.json

interface Row {
  id: string
  name: string
  state: string
  parent: string | null
  generation_mwh: number
  generation_by_roof: { homes: number; apartments?: number; business: number; public: number }
  /** landed houses only: the roofs CREAM allows (cl. 8.1) */
  landed_homes?: number
  use_mwh: number
  use: { homes: number; business: number; community: number; lamps: number }
  cover: number
  homes: number
  roofs: number
  facilities: number
  lamps: number
  yield_kwh_kwp: number
  co2_t_yr_if_all_used: number
}
interface Balance {
  note: string
  assumptions: { home_kwh_yr: number; apartment_floors: number; apartment_m2: number; business_kwh_m2: Record<string, number>; grid_t_co2_per_mwh: number }
  townships: Row[]
}

type Scenario = 'plan' | 'full'
type Sort = 'sell' | 'demand' | 'met'

// SDP's announced plan: rooftop solar on 10,000 homes over five years (SDP press release, 2023). ~5 kWp each.
const PLAN_HOMES = 10000
// The pilot comes first: 6,000+ homes in City of Elmina (Elmina Green, Elmina Garden, Ilham Residence, Elmina Valley).
const PILOT_ID = 'elmina'
const PILOT_HOMES = 6000
const KWP_PER_HOME = 5
const SALE_SEN = 40 // sample price to the business buyer, sen/kWh
const LEASE_SEN = 4 // sample roof lease to the homeowner, sen/kWh

const C = { sell: '#C98500', demand: '#2F6CC2', unsold: '#E2E0D8' }
const gwh = (mwh: number, d = 1) => fmt(mwh / 1000, d)
const pct = (x: number) => `${Math.round(x * 100)}%`
const rmM = (rm: number) => (rm >= 1e6 ? `RM ${fmt(rm / 1e6, 1)}m` : `RM ${fmt(rm / 1000)}k`)

interface Calc { r: Row; sell: number; demand: number; sold: number; unsold: number; met: number }

export default function Analysis() {
  const { data, error } = useJson<Balance>('energy_balance.json')
  const [scenario, setScenario] = useState<Scenario>('plan')
  const [sort, setSort] = useState<Sort>('sell')
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null)
  useEffect(() => {
    const hide = () => setTip(null)
    window.addEventListener('scroll', hide, { passive: true })
    return () => window.removeEventListener('scroll', hide)
  }, [])

  const calc = useMemo(() => {
    if (!data) return null
    const T = data.townships
    const homeGen = T.reduce((s, r) => s + r.generation_by_roof.homes, 0)
    const yieldAvg = T.reduce((s, r) => s + r.yield_kwh_kwp * r.generation_by_roof.homes, 0) / homeGen
    const planMwh = (PLAN_HOMES * KWP_PER_HOME * yieldAvg) / 1000
    // SDP's plan: the Elmina pilot first, the rest spread across the other townships by their home-roof potential
    const pilot = T.find((r) => r.id === PILOT_ID)
    const pilotGen = pilot?.generation_by_roof.homes ?? 0
    const pilotMwh = pilot ? Math.min(pilotGen, (PILOT_HOMES * KWP_PER_HOME * pilot.yield_kwh_kwp) / 1000) : 0
    const restMwh = ((PLAN_HOMES - (pilot ? PILOT_HOMES : 0)) * KWP_PER_HOME * yieldAvg) / 1000
    const fRest = Math.min(1, restMwh / Math.max(1, homeGen - pilotGen))
    const sellOf = (r: Row) => (scenario === 'full' ? r.generation_by_roof.homes : r.id === PILOT_ID ? pilotMwh : r.generation_by_roof.homes * fRest)
    // Buyers within ~5 km: a township and its parts (City of Elmina + Elmina Business Park) form one local market
    const market = (r: Row) => r.parent ?? r.id
    const pool = new Map<string, { sell: number; demand: number }>()
    for (const r of T) {
      const m = pool.get(market(r)) ?? { sell: 0, demand: 0 }
      m.sell += sellOf(r)
      m.demand += r.use.business
      pool.set(market(r), m)
    }
    const rows: Calc[] = T.map((r) => {
      const sell = sellOf(r)
      const m = pool.get(market(r))!
      const sold = m.sell > 0 ? Math.min(m.sell, m.demand) * (sell / m.sell) : 0
      const demand = r.use.business
      return { r, sell, demand, sold, unsold: sell - sold, met: m.demand > 0 ? Math.min(m.sell, m.demand) / m.demand : 0 }
    })
    const sum = (k: 'sell' | 'demand' | 'sold' | 'unsold') => rows.reduce((s, x) => s + x[k], 0)
    return { rows, sell: sum('sell'), demand: sum('demand'), sold: sum('sold'), unsold: sum('unsold'), planMwh }
  }, [data, scenario])

  const rows = useMemo(() => {
    if (!calc) return []
    const by: Record<Sort, (x: Calc) => number> = { sell: (x) => -x.sell, demand: (x) => -x.demand, met: (x) => -x.met }
    return [...calc.rows].sort((a, b) => by[sort](a) - by[sort](b))
  }, [calc, sort])

  if (error) return <p className="text-warn">Could not load the energy analysis: {error}</p>
  if (!data || !calc) return <p className="text-muted">Loading…</p>

  const homesLeased = scenario === 'plan' ? PLAN_HOMES : data.townships.reduce((s, r) => s + (r.landed_homes ?? r.homes), 0)
  const revenue = calc.sold * 1000 * (SALE_SEN / 100)
  const lease = calc.sell * 1000 * (LEASE_SEN / 100)
  const co2 = calc.sold * data.assumptions.grid_t_co2_per_mwh
  const max = Math.max(...calc.rows.map((x) => Math.max(x.sell, x.demand)))
  const w = (mwh: number) => `${(mwh / max) * 100}%`
  const show = (e: React.MouseEvent, body: ReactNode) => setTip({ x: e.clientX, y: e.clientY, body })

  return (
    <div onMouseLeave={() => setTip(null)}>
      <PageHeader eyebrow="Data analysis · all SDP townships" title="Energy analysis"
        subtitle="The township as a power plant: residents lease their roofs and earn income, and local businesses buy the power over TNB’s wires (CREAM)."
        right={<Segmented label="Scenario" value={scenario} onChange={setScenario}
          options={[{ id: 'plan', label: `SDP’s plan · ${fmt(PLAN_HOMES)} homes` }, { id: 'full', label: 'Full potential · every roof' }]} />} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Power to sell" value={gwh(calc.sell)} unit="GWh / yr" hint={scenario === 'plan' ? `${fmt(PLAN_HOMES)} homes × ${KWP_PER_HOME} kWp: ${fmt(PILOT_HOMES)} in the Elmina pilot first, then other townships` : 'if every solar-ready home roof were leased'} />
        <Kpi label="Local business demand met" value={pct(calc.sold / calc.demand)} hint={`of ${gwh(calc.demand)} GWh businesses use in these townships`} />
        <Kpi label="Sales revenue" value={rmM(revenue)} unit="/ yr" hint={`at a sample ${SALE_SEN} sen/kWh · ${fmt(co2 / 1000, 1)} kt CO₂ avoided`} />
        <Kpi label="Paid to homeowners" value={rmM(lease)} unit="/ yr" hint={`about RM ${fmt(lease / homesLeased)} per home at a sample ${LEASE_SEN} sen/kWh lease`} />
      </div>

      {calc.unsold > 1 && (
        <p className="mb-6 rounded-card border border-amber/60 bg-amber-soft px-5 py-3 text-[15px]">
          <span className="font-semibold">{gwh(calc.unsold)} GWh a year has no local buyer.</span> Under CREAM, power beyond what the buyer uses isn’t paid for (clause 9.9), so more roofs only pay once SDP signs more buyers within 5 km.
        </p>
      )}

      <section className="card p-6" aria-labelledby="bal-h">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="bal-h" className="text-lg font-semibold">Power to sell vs business demand, by township</h2>
            <p className="text-sm text-muted">GWh a year · top bar: power from leased home roofs · bottom bar: what local businesses use</p>
          </div>
          <Segmented label="Sort by" value={sort} onChange={setSort}
            options={[{ id: 'sell', label: 'Most to sell' }, { id: 'demand', label: 'Most demand' }, { id: 'met', label: 'Demand met' }]} />
        </div>
        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted" aria-label="Legend">
          <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: C.sell }} />Sold to local businesses</li>
          {calc.unsold > 1 && <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border border-line" style={{ background: C.unsold }} />No local buyer</li>}
          <li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: C.demand }} />Business demand</li>
        </ul>

        <ul className="mt-4 space-y-4">
          {rows.map((x) => (
            <li key={x.r.id} className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)_72px] items-center gap-x-3 sm:grid-cols-[200px_minmax(0,1fr)_88px]"
              onMouseLeave={() => setTip(null)}
              onMouseMove={(e) => show(e, <TipRows title={x.r.name} rows={[['Power to sell', `${gwh(x.sell, 2)} GWh`], ['Sold locally', `${gwh(x.sold, 2)} GWh`], ['No local buyer', `${gwh(x.unsold, 2)} GWh`], ['Business demand', `${gwh(x.demand, 2)} GWh`], ['Revenue', rmM(x.sold * 1000 * SALE_SEN / 100)]]} />)}>
              <div className="text-sm">
                <div className="font-semibold leading-tight">{x.r.name}</div>
                <div className="text-xs text-muted">{x.r.parent ? 'part of City of Elmina' : x.r.state}</div>
              </div>
              <div className="space-y-[3px]">
                <div className="flex items-center gap-2">
                  <div className="flex h-3.5" style={{ width: w(x.sell) }}>
                    <div className={x.unsold > 0 ? '' : 'rounded-r-[4px]'} style={{ flexGrow: x.sold, flexBasis: 0, background: C.sell }} />
                    {x.unsold > 0 && <div className="rounded-r-[4px]" style={{ flexGrow: x.unsold, flexBasis: 0, background: C.unsold }} />}
                  </div>
                  <span className="shrink-0 text-xs text-muted num">{gwh(x.sell)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3.5 rounded-r-[4px]" style={{ width: w(x.demand), background: C.demand }} />
                  <span className="shrink-0 text-xs text-muted num">{gwh(x.demand)}</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-base font-semibold num">{pct(x.met)}</div>
                <div className="text-[11px] leading-tight text-muted">demand met</div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card mt-6 overflow-x-auto p-6" aria-labelledby="tbl-h">
        <h2 id="tbl-h" className="text-lg font-semibold">All numbers</h2>
        <table className="mt-3 w-full min-w-[760px] text-[15px]">
          <thead className="border-b border-line text-left text-sm text-muted">
            <tr>
              <th scope="col" className="py-2 pr-3 font-medium">Township</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Power to sell</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Business demand</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Sold locally</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">No local buyer</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Revenue</th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">Demand met</th>
            </tr>
          </thead>
          <tbody className="num">
            {rows.map((x) => (
              <tr key={x.r.id} className="border-b border-line last:border-0">
                <th scope="row" className="py-2 pr-3 text-left font-sans font-medium"><Link to={`/map?t=${x.r.parent ?? x.r.id}`} className="text-primary underline-offset-2 hover:underline">{x.r.name}</Link></th>
                <td className="px-3 py-2 text-right">{fmt(x.sell)}</td>
                <td className="px-3 py-2 text-right">{fmt(x.demand)}</td>
                <td className="px-3 py-2 text-right">{fmt(x.sold)}</td>
                <td className="px-3 py-2 text-right">{fmt(x.unsold)}</td>
                <td className="px-3 py-2 text-right">{rmM(x.sold * 1000 * SALE_SEN / 100)}</td>
                <td className="py-2 pl-3 text-right font-semibold">{pct(x.met)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-ink font-semibold">
              <th scope="row" className="py-2 pr-3 text-left font-sans">All townships</th>
              <td className="px-3 py-2 text-right">{fmt(calc.sell)}</td>
              <td className="px-3 py-2 text-right">{fmt(calc.demand)}</td>
              <td className="px-3 py-2 text-right">{fmt(calc.sold)}</td>
              <td className="px-3 py-2 text-right">{fmt(calc.unsold)}</td>
              <td className="px-3 py-2 text-right">{rmM(revenue)}</td>
              <td className="py-2 pl-3 text-right">{pct(calc.sold / calc.demand)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">MWh a year. Click a township to open its roofs on the Roof map.</p>
      </section>

      <section className="card mt-6 p-6" aria-labelledby="read-h">
        <h2 id="read-h" className="text-lg font-semibold">How to read this</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[15px] text-muted">
          <li><span className="font-medium text-ink">Residents earn, businesses use.</span> Under CREAM, homeowners lease their roofs to SDP and get paid; the power goes to buyers within about 5 km. It doesn’t replace residents’ own electricity.</li>
          <li><span className="font-medium text-ink">SDP’s plan</span> is {fmt(PLAN_HOMES)} homes × {KWP_PER_HOME} kWp (about {gwh(calc.planMwh)} GWh a year): the {fmt(PILOT_HOMES)} Elmina pilot homes first, the rest spread across the other townships by their home roofs. City of Elmina and Elmina Business Park count as one local market. <span className="font-medium text-ink">Full potential</span> is every solar-ready home roof; it is a ceiling, and CREAM only allows landed homes, not flats.</li>
          <li><span className="font-medium text-ink">Business demand</span> uses a sample amount per m² of roof: {Object.entries(data.assumptions.business_kwh_m2).map(([k, v]) => `${k === 'medium' ? 'mid-size' : k === 'parking' ? 'car parks' : k} ${v}`).join(', ')} kWh/m² a year. Real figures come from buyers’ TNB bills.</li>
          <li><span className="font-medium text-ink">Yearly totals.</span> Solar runs in daylight, which suits offices, malls and factories better than homes.</li>
        </ul>
        <div className="mt-4"><SampleNote>Roofs, buildings and weather are real. Business demand, sale price and lease rate are sample values. Kulai is not included: it has no buildings yet.</SampleNote></div>
      </section>

      {tip && (
        <div role="tooltip" className="pointer-events-none fixed z-50 rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-lg"
          style={{ left: Math.min(tip.x + 14, window.innerWidth - 280), top: tip.y + 14 }}>{tip.body}</div>
      )}
    </div>
  )
}

function TipRows({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="min-w-[200px]">
      <div className="mb-1 font-semibold">{title}</div>
      {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><span className="text-muted">{k}</span><span className="num">{v}</span></div>)}
    </div>
  )
}
