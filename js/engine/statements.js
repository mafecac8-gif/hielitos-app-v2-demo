import { ACCOUNTS, rawNet } from './ledger.js'
import { periodFigures } from './selectors.js'

const PHYSICAL = ACCOUNTS.filter(a => a.physical).map(a => a.id)

function monthIndex(month) {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
}

export function repairShare(event, month, months) {
  if (!event || !event.simulation) return 0
  const index = monthIndex(month) - monthIndex(event.date.slice(0, 7))
  const span = months || event.spreadMonths || 12
  if (index < 0 || index >= span) return 0
  const base = Math.floor(event.confirmedCents / span)
  const remainder = event.confirmedCents - base * span
  return index === 0 ? base + remainder : base
}

function cashAt(state, beforeMonth) {
  let total = 0
  for (const id of PHYSICAL) {
    let net = 0
    for (const entry of state.journal) {
      if (beforeMonth && entry.date.slice(0, 7) >= beforeMonth) continue
      for (const line of entry.lines) {
        if (line.accountId === id) net += line.debit - line.credit
      }
    }
    total += net
  }
  return total
}

export function monthStatement(state, month) {
  const figs = periodFigures(state, month)
  const rows = (state.expenses || []).filter(e => (e.period || String(e.date).slice(0, 7)) === month)
  const of = (name) => rows.filter(e => e.suggested === name).reduce((n, e) => n + e.cents, 0)
  const applied = (name) => rows.filter(e => e.suggested === name && e.review === 'aplicada')
  const repair = (state.repairEvents || []).reduce((n, event) => n + (event.month === month ? event.confirmedCents : 0), 0)
  const repairPending = (state.repairEvents || []).reduce((n, event) => n + (event.month === month ? event.pendingCents : 0), 0)
  const span = state.policies && state.policies.repairMonths
  const spread = (state.repairEvents || []).reduce((n, event) => n + repairShare(event, month, span), 0)
  const pending = rows.filter(e => e.review === 'pendiente')
  const operating = figs.operating
  const adjusted = operating - spread
  const salesQty = (state.sales || []).filter(s => !s.excluded && !s.cancelled && !s.donation && String(s.date).slice(0, 7) === month)
    .reduce((n, s) => n + s.qty, 0)
  const ownQty = (state.sales || []).filter(s => !s.excluded && !s.cancelled && !s.donation && s.origin !== 'externa' && String(s.date).slice(0, 7) === month)
    .reduce((n, s) => n + s.qty, 0)
  const produced = (state.movements || []).filter(m => m.kind === 'produccion' && !m.capturedPurchase && String(m.date).slice(0, 7) === month)
    .reduce((n, m) => n + m.qty * m.sign, 0)
  const iceRows = applied('hielo_externo')
  const bought = iceRows.filter(e => e.qtyKind !== 'estimada').reduce((n, e) => n + (e.qty || 0), 0)
  const boughtEstimated = iceRows.filter(e => e.qtyKind === 'estimada').reduce((n, e) => n + (e.qty || 0), 0)
  const boughtCents = iceRows.reduce((n, e) => n + e.cents, 0)
  const opening = cashAt(state, month)
  const closing = cashAt(state, nextMonth(month))
  const paid = rows.filter(e => e.paidCents > 0).reduce((n, e) => n + e.paidCents, 0)
  return {
    month,
    sales: figs.sales,
    collected: figs.collected,
    cogs: figs.cogs,
    gross: figs.sales - figs.cogs,
    operatingExpenses: figs.opExpense,
    operating,
    repair,
    repairPending,
    spread,
    adjusted,
    electricity: of('electricidad'),
    water: of('agua'),
    fuel: of('gasolina'),
    labor: of('mano_obra'),
    admin: of('administrativo'),
    maintenance: of('mant_correctivo') + of('mant_preventivo'),
    sanitary: of('sanitario'),
    financing: of('financiamiento'),
    tools: of('herramienta'),
    bags: applied('empaque').reduce((n, e) => n + e.cents, 0),
    externalIce: boughtCents,
    externalQty: bought,
    externalQtyEstimated: boughtEstimated,
    pendingCount: pending.length,
    pendingCents: pending.reduce((n, e) => n + e.cents, 0),
    salesQty,
    ownQty,
    produced,
    opening,
    closing,
    paid,
    cashNet: figs.collected - paid,
    partial: true,
    note: 'El costo del hielo vendido está incompleto: el empaque comprado quedó en inventario y el hielo de reventa no se asignó a folios.'
  }
}

function nextMonth(month) {
  const index = monthIndex(month) + 1
  const year = Math.floor((index - 1) / 12)
  const m = index - year * 12
  return String(year) + '-' + String(m).padStart(2, '0')
}

export function compareMonths(state) {
  const set = new Set()
  ;(state.sales || []).forEach(s => s.date && set.add(String(s.date).slice(0, 7)))
  ;(state.expenses || []).forEach(e => e.date && set.add(String(e.date).slice(0, 7)))
  return Array.from(set).filter(m => /^\d{4}-\d{2}$/.test(m)).sort().map(month => monthStatement(state, month))
}

export function cashNow(state) {
  return PHYSICAL.reduce((n, id) => n + rawNet(state, id), 0)
}

export const HINTS = {
  ventas: 'Lo vendido en el mes, aunque el cliente todavía no pague.',
  cobros: 'Dinero que sí entró en el mes, de ventas de este mes o de meses anteriores.',
  cobrar: 'Lo que los clientes todavía deben.',
  gastos: 'Gastos del mes. No incluye el hielo comprado ni el empaque que quedó en inventario.',
  resultado: 'Ventas del mes menos gastos y el costo del hielo vendido. Aquí el costo del hielo está incompleto.',
  ajustado: 'El mismo resultado, repartiendo la reparación grande en 12 meses. Es una simulación.',
  flujo: 'Lo que entró de dinero menos lo que se pagó. No es la utilidad.',
  equilibrio: 'Con el costo por bolsa incompleto no se puede decir cuántas bolsas faltan para cubrir los gastos.'
}
