import { divRoundHalfAway } from './money.js'
import { nextId } from './ledger.js'

export const ITEMS = [
  { id: 'fg:cubo', name: 'Hielo cubo', kind: 'finished', valueAccount: 'inv_fg_cubo' },
  { id: 'fg:cilindro', name: 'Hielo cilindro', kind: 'finished', valueAccount: 'inv_fg_cil' },
  { id: 'fg:cubo-ext', name: 'Hielo cubo comprado', kind: 'finished', origin: 'externa', valueAccount: 'inv_ext_cubo' },
  { id: 'fg:cilindro-ext', name: 'Hielo cilindro comprado', kind: 'finished', origin: 'externa', valueAccount: 'inv_ext_cil' },
  { id: 'bag:cubo', name: 'Bolsa vacía cubo', kind: 'bag', valueAccount: 'inv_bag_cubo' },
  { id: 'bag:cilindro', name: 'Bolsa vacía cilindro', kind: 'bag', valueAccount: 'inv_bag_cil' }
]

export function itemById(id) {
  return ITEMS.find(i => i.id === id) || null
}

export function bagItemForProduct(productId) {
  return productId === 'cilindro' ? 'bag:cilindro' : 'bag:cubo'
}

export function finishedItem(productId) {
  return productId === 'cilindro' ? 'fg:cilindro' : 'fg:cubo'
}

export function stockItemForSale(sale) {
  if (sale && sale.origin === 'externa') return sale.productId === 'cilindro' ? 'fg:cilindro-ext' : 'fg:cubo-ext'
  return finishedItem(sale.productId)
}

export function theoreticalQty(state, itemId) {
  let n = 0
  for (const m of state.movements) {
    if (m.itemId === itemId && !m.voided) n += m.sign * m.qty
  }
  return n
}

export function addMovement(state, spec) {
  const dup = state.movements.find(m =>
    !m.voided &&
    m.sourceType === spec.sourceType &&
    m.sourceId === spec.sourceId &&
    m.kind === spec.kind &&
    m.itemId === spec.itemId &&
    spec.kind !== 'ajuste' &&
    spec.kind !== 'reversion'
  )
  if (dup) {
    const err = new Error('Ese movimiento de inventario ya estaba registrado.')
    err.code = 'DUPLICATE_STOCK'
    throw err
  }
  if (spec.idempotencyKey && state.idempotency[spec.idempotencyKey]) {
    return state.movements.find(m => m.id === state.idempotency[spec.idempotencyKey].id)
  }
  const row = {
    id: nextId(state, 'M'),
    date: spec.date,
    itemId: spec.itemId,
    qty: spec.qty,
    sign: spec.sign,
    kind: spec.kind,
    sourceType: spec.sourceType,
    sourceId: spec.sourceId,
    note: spec.note || ''
  }
  if (!Number.isInteger(row.qty) || row.qty <= 0) throw new Error('La cantidad de inventario debe ser un entero mayor a cero.')
  if (row.sign !== 1 && row.sign !== -1) throw new Error('Sentido de inventario inválido.')
  const next = theoreticalQty(state, row.itemId) + row.sign * row.qty
  if (next < 0 && !spec.allowNegative) {
    throw new Error('No hay existencia suficiente de ' + (itemById(row.itemId)?.name || 'ese artículo') + '.')
  }
  state.movements.push(row)
  if (spec.idempotencyKey) state.idempotency[spec.idempotencyKey] = { type: 'movement', id: row.id }
  return row
}

export function consumeBagValue(state, itemId, qty) {
  const item = itemById(itemId)
  if (!item || !item.valueAccount) throw new Error('Ese artículo no tiene valor de inventario.')
  const onHand = theoreticalQty(state, itemId)
  if (qty > onHand) throw new Error('No hay existencia suficiente.')
  let value = 0
  for (const entry of state.journal) {
    for (const line of entry.lines) {
      if (line.accountId === item.valueAccount) value += line.debit - line.credit
    }
  }
  if (onHand === 0) return 0
  if (qty === onHand) return value
  return divRoundHalfAway(value * qty, onHand)
}

export function committedQty(state, itemId) {
  if (!String(itemId).startsWith('fg:')) return 0
  const external = itemId.endsWith('-ext')
  const productId = itemId.indexOf('cilindro') >= 0 ? 'cilindro' : 'cubo'
  let n = 0
  for (const sale of state.sales) {
    if (sale.cancelled || sale.excluded || sale.quality !== 'verificado') continue
    if (sale.productId !== productId) continue
    if ((sale.origin === 'externa') !== external) continue
    if (sale.delivery === 'entregado') continue
    n += sale.qty
  }
  return n
}

export function lastCount(state, itemId) {
  const rows = state.counts.filter(c => c.lines.some(l => l.itemId === itemId))
  return rows.length ? rows[rows.length - 1] : null
}

export function countLine(count, itemId) {
  if (!count) return null
  return count.lines.find(l => l.itemId === itemId) || null
}
