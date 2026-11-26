import { createDemoState } from './engine/seed.js'

export const DEMO_KEY = 'hielitos_v2_demo_state_v3'

export function loadState() {
  try {
    const raw = localStorage.getItem(DEMO_KEY)
    if (!raw) return createDemoState()
    const parsed = JSON.parse(raw)
    if (!parsed || parsed.demo !== true || parsed.version !== 3) return createDemoState()
    delete parsed.menuOpen
    return parsed
  } catch (err) {
    return createDemoState()
  }
}

export function saveState(state) {
  localStorage.setItem(DEMO_KEY, JSON.stringify(state))
}

export function resetDemo() {
  localStorage.removeItem(DEMO_KEY)
  return createDemoState()
}
