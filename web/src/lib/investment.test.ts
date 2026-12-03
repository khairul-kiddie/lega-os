import { describe, expect, it } from 'vitest'
import { BASE, PRESETS, evaluate, irr, p90Factor, type Inputs } from './investment'

const res: Inputs = { ...BASE, ...PRESETS.cream, yieldP50: 1250, sigmaWeather: 0, sigmaModel: 0 } as Inputs

describe('investment case', () => {
  it('reproduces the mentor-summary residential IRR (~7.4%)', () => {
    expect(evaluate(res).irrP50!).toBeCloseTo(0.0736, 3)
  })
  it('drops to ~4.2% when the access charge goes back to 15 sen', () => {
    expect(evaluate({ ...res, accessCharge: 15 }).irrP50!).toBeCloseTo(0.0424, 3)
  })
  it('combines weather and model spread into one P90 factor', () => {
    expect(p90Factor({ sigmaWeather: 0.023, sigmaModel: 0.05 })).toBeCloseTo(0.9295, 3)
  })
  it('sizes debt so the P90 year still covers 1.2x debt service', () => {
    const r = evaluate({ ...res, sigmaWeather: 0.023, sigmaModel: 0.05 })
    expect(r.minDscrP90!).toBeGreaterThanOrEqual(1.199)
  })
  it('irr handles a simple case', () => {
    expect(irr([-100, 110])!).toBeCloseTo(0.1, 6)
  })
})
