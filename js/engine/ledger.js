import { assertCents } from './money.js'
import { monthOf } from './periods.js'

export const ACCOUNTS = [
  { id: 'cash_free', name: 'Caja disponible', kind: 'asset', physical: true, reserve: false, pool: 'efectivo' },
  { id: 'cash_bags', name: 'Fondo de bolsas en efectivo', kind: 'asset', physical: true, reserve: true, pool: 'efectivo' },
  { id: 'cash_maint', name: 'Fondo de mantenimiento en efectivo', kind: 'asset', physical: true, reserve: true, pool: 'efectivo' },
  { id: 'cash_recovery', name: 'Efectivo apartado para recuperar inversión', kind: 'asset', physical: true, reserve: true, pool: 'efectivo' },
  { id: 'klar_ss', name: 'Klar Súper Sánchez', kind: 'asset', physical: true, reserve: false, pool: 'klar' },
  { id: 'klar_2026_10', name: 'Klar Octubre 2026', kind: 'asset', physical: true, reserve: false, pool: 'klar' },
  { id: 'klar_2026_11', name: 'Klar Noviembre 2026', kind: 'asset', physical: true, reserve: false, pool: 'klar' },
  { id: 'klar_2026_12', name: 'Klar Diciembre 2026', kind: 'asset', physical: true, reserve: false, pool: 'klar' },
  { id: 'remnants', name: 'Remanentes de meses anteriores', kind: 'asset', physical: true, reserve: false, pool: 'klar' },
  { id: 'klar_open', name: 'Apartado Klar sin destino', kind: 'asset', physical: true, reserve: false, pool: 'klar' },
  { id: 'transfer_open', name: 'Transferencias sin apartado', kind: 'asset', physical: true, reserve: false, pool: 'otro' },
  { id: 'cxc', name: 'Cuentas por cobrar', kind: 'asset', physical: false },
  { id: 'advances', name: 'Anticipos a proveedores', kind: 'asset', physical: false },
  { id: 'inv_bag_cubo', name: 'Bolsas vacías cubo', kind: 'asset', physical: false },
  { id: 'inv_bag_cil', name: 'Bolsas vacías cilindro', kind: 'asset', physical: false },
  { id: 'inv_fg_cubo', name: 'Empaque en hielo cubo terminado', kind: 'asset', physical: false },
  { id: 'inv_fg_cil', name: 'Empaque en hielo cilindro terminado', kind: 'asset', physical: false },
  { id: 'inv_ext_cubo', name: 'Hielo cubo comprado', kind: 'asset', physical: false },
  { id: 'inv_ext_cil', name: 'Hielo cilindro comprado', kind: 'asset', physical: false },
  { id: 'fixed_assets', name: 'Activos', kind: 'asset', physical: false },
  { id: 'accum_dep', name: 'Depreciación acumulada', kind: 'contra', physical: false },
  { id: 'cxp', name: 'Cuentas por pagar', kind: 'liability', physical: false },
  { id: 'capital', name: 'Capital', kind: 'equity', physical: false },
  { id: 'revenue', name: 'Ingresos por ventas', kind: 'income', physical: false },
  { id: 'financial_income', name: 'Ingresos financieros', kind: 'income', physical: false },
  { id: 'expense_op', name: 'Gastos operativos', kind: 'expense', physical: false },
  { id: 'expense_repair', name: 'Reparaciones extraordinarias', kind: 'expense', physical: false },
  { id: 'expense_prod', name: 'Costos productivos', kind: 'expense', physical: false },
  { id: 'financing', name: 'Financiamiento', kind: 'expense', physical: false },
  { id: 'expense_pack', name: 'Costo de empaque consumido', kind: 'expense', physical: false },
  { id: 'expense_goods', name: 'Costo del hielo comprado', kind: 'expense', physical: false },
  { id: 'expense_dep', name: 'Depreciación', kind: 'expense', physical: false },
  { id: 'recon_diff', name: 'Diferencias de conciliación', kind: 'expense', physical: false }
]

const PERMS = {
  operator: ['sale.create', 'sale.deliver', 'produce', 'waste', 'count', 'task.complete', 'sale.return'],
  supervisor: ['sale.create', 'sale.deliver', 'sale.collect', 'sale.admin', 'sale.amend', 'expense.create', 'produce', 'waste', 'count', 'count.adjust', 'task.complete', 'task.approve', 'purchase.create', 'purchase.pay', 'purchase.receive', 'asset.service', 'sale.return', 'sanitary.record'],
  admin: null
}

export function accountById(id) {
  return ACCOUNTS.find(a => a.id === id) || null
}

export function nextId(state, prefix) {
  state.seq[prefix] = (state.seq[prefix] || 0) + 1
  return prefix + '-' + String(state.seq[prefix]).padStart(4, '0')
}

export function actorName(profile) {
  if (profile === 'supervisor') return 'Supervisión'
  if (profile === 'operator') return 'Operación'
  return 'Administración'
}

export function assertCan(state, action) {
  const allowed = PERMS[state.profile] === undefined ? PERMS.admin : PERMS[state.profile]
  if (allowed == null) return
  if (!allowed.includes(action)) {
    const err = new Error('Esta vista no puede hacer esa operación.')
    err.code = 'FORBIDDEN'
    throw err
  }
}

export function isMonthClosed(state, isoDate) {
  const month = monthOf(isoDate)
  return (state.closes || []).some(c => c.month === month && c.status === 'cerrado')
}

export function assertPeriodOpen(state, isoDate) {
  if (isMonthClosed(state, isoDate)) {
    const err = new Error('Ese mes está cerrado. Solo se reabre con autorización.')
    err.code = 'PERIOD_LOCKED'
    throw err
  }
}

export function rawNet(state, accountId) {
  let n = 0
  for (const entry of state.journal) {
    for (const line of entry.lines) {
      if (line.accountId === accountId) n += line.debit - line.credit
    }
  }
  return n
}

export function trialTotals(state) {
  let debit = 0
  let credit = 0
  for (const entry of state.journal) {
    for (const line of entry.lines) {
      debit += line.debit
      credit += line.credit
    }
  }
  return { debit, credit, balanced: debit === credit }
}

export function postJournal(state, spec) {
  const lines = spec.lines || []
  if (!lines.length) throw new Error('La póliza no tiene movimientos.')
  let debit = 0
  let credit = 0
  for (const line of lines) {
    assertCents(line.debit, 'Débito')
    assertCents(line.credit, 'Crédito')
    if (line.debit < 0 || line.credit < 0) throw new Error('Un movimiento no puede tener importe negativo.')
    if (line.debit > 0 && line.credit > 0) throw new Error('Una línea no puede ser débito y crédito a la vez.')
    if (line.debit === 0 && line.credit === 0) throw new Error('Hay una línea en cero.')
    if (!accountById(line.accountId)) throw new Error('Cuenta desconocida.')
    debit += line.debit
    credit += line.credit
  }
  if (debit !== credit) {
    const err = new Error('La póliza no está balanceada.')
    err.code = 'UNBALANCED'
    throw err
  }
  if (!spec.allowNegative) {
    for (const line of lines) {
      if (line.credit <= 0) continue
      const acc = accountById(line.accountId)
      if (!acc || !acc.physical) continue
      const next = rawNet(state, line.accountId) + line.debit - line.credit
      if (next < 0) {
        const err = new Error('La cuenta «' + acc.name + '» quedaría en negativo. Hace falta una excepción autorizada.')
        err.code = 'NEGATIVE'
        throw err
      }
    }
  }
  const entry = {
    id: nextId(state, 'P'),
    date: spec.date,
    memo: spec.memo || '',
    source: spec.source || { type: 'manual', id: '' },
    kind: spec.kind || 'otro',
    lines: lines.map(l => ({ accountId: l.accountId, debit: l.debit, credit: l.credit })),
    actor: actorName(state.profile),
    at: state.clock
  }
  state.journal.push(entry)
  return entry
}

export function remember(state, key, ref) {
  if (!key) return false
  if (state.idempotency[key]) return state.idempotency[key]
  state.idempotency[key] = ref
  return false
}

export function audit(state, action, entity, before, after) {
  state.audit.push({
    id: nextId(state, 'A'),
    at: state.clock,
    actor: actorName(state.profile),
    action, entity, before, after
  })
}
