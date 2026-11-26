import { assertCents, divRoundHalfAway } from './money.js'
import { addDays, dueDateFor, monthOf, periodKey } from './periods.js'
import {
  ACCOUNTS, accountById, assertCan, assertPeriodOpen, audit, nextId, postJournal, rawNet, trialTotals
} from './ledger.js'
import {
  addMovement, bagItemForProduct, consumeBagValue, finishedItem, itemById, stockItemForSale, theoreticalQty
} from './inventory.js'

function customer(state, id) {
  const row = state.customers.find(c => c.id === id)
  if (!row) throw new Error('El cliente no está en el catálogo.')
  return row
}

function saleOf(state, id) {
  const row = state.sales.find(s => s.id === id)
  if (!row) throw new Error('No se encontró el folio.')
  return row
}

export function resolvePrice(state, { customerId, branchId, productId, date }) {
  const rows = state.prices.filter(p => {
    if (p.productId !== productId) return false
    if (p.from && date < p.from) return false
    if (p.to && date > p.to) return false
    if (p.customerId && p.customerId !== customerId) return false
    if (p.branchId && p.branchId !== branchId) return false
    return true
  })
  rows.sort((a, b) => scorePrice(b) - scorePrice(a))
  return rows[0] ? rows[0].cents : null
}

function scorePrice(p) {
  return (p.customerId ? 4 : 0) + (p.branchId ? 2 : 0)
}

function syncPayStatus(sale) {
  if (sale.donation) {
    sale.payStatus = 'donacion'
    return
  }
  if (sale.cancelled) {
    sale.payStatus = 'pendiente'
    return
  }
  if (sale.collectedCents <= 0) sale.payStatus = 'pendiente'
  else if (sale.collectedCents < sale.totalCents) sale.payStatus = 'parcial'
  else sale.payStatus = 'pagado'
}

function maybeClose(sale, cust) {
  if (sale.cancelled) return
  if (sale.donation && sale.delivery === 'entregado') {
    sale.admin = 'cerrado'
    sale.closed = true
    return
  }
  const paid = sale.payStatus === 'pagado'
  const delivered = sale.delivery === 'entregado'
  const adminOk = cust.group !== 'ss' || sale.admin === 'transferencia_recibida' || sale.admin === 'cerrado'
  if (paid && delivered && adminOk) {
    sale.admin = 'cerrado'
    sale.closed = true
  }
}

function taken(state, key) {
  if (key && state.idempotency[key]) return state.idempotency[key]
  return null
}

export function saleCreate(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return saleOf(state, prior.id)
  assertCan(state, 'sale.create')
  assertPeriodOpen(state, input.date)
  const cust = customer(state, input.customerId)
  const qty = input.qty
  if (!Number.isInteger(qty) || qty <= 0) throw new Error('Indica las bolsas.')
  if (input.donation) {
    const sale = {
      id: nextId(state, 'V'),
      date: input.date,
      due: input.date,
      customerId: cust.id,
      branchId: input.branchId || '',
      productId: input.productId,
      qty,
      priceCents: 0,
      totalCents: 0,
      collectedCents: 0,
      donation: true,
      origin: 'propia',
      delivery: 'pendiente',
      admin: 'registrada',
      payStatus: 'donacion',
      closed: false,
      cancelled: false,
      quality: 'verificado',
      note: input.note || 'Donación. Sale inventario y se reconoce el costo. No hay ingreso ni cuenta por cobrar.'
    }
    state.sales.push(sale)
    audit(state, 'donacion', sale.id, null, { qty, customerId: cust.id })
    if (input.deliverNow) saleDeliver(state, { saleId: sale.id, date: input.date, idempotencyKey: 'deliver:' + sale.id })
    if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'sale', id: sale.id }
    return sale
  }
  const listPrice = resolvePrice(state, input)
  let price = input.priceCents == null ? listPrice : input.priceCents
  assertCents(price, 'Precio')
  if (price == null || price < 0) throw new Error('No hay precio vigente para esa venta.')
  if (listPrice != null && price !== listPrice && state.profile !== 'admin') {
    throw new Error('Ese precio no está en el catálogo vigente.')
  }
  const total = price * qty
  if (cust.group === 'ss' && input.payNow && input.payNow.method !== 'transferencia') {
    throw new Error('Súper Sánchez se cobra solo por transferencia.')
  }
  if (state.profile === 'operator' && cust.credit && input.payNow) {
    throw new Error('El cobro de un crédito lo registra supervisión.')
  }
  const sale = {
    id: nextId(state, 'V'),
    date: input.date,
    due: addDays(input.date, cust.credit ? cust.creditDays : 0),
    customerId: cust.id,
    branchId: input.branchId || '',
    productId: input.productId,
    qty,
    priceCents: price,
    totalCents: total,
    collectedCents: 0,
    delivery: 'pendiente',
    admin: cust.group === 'ss' ? 'pedido' : 'registrada',
    payStatus: 'pendiente',
    closed: false,
    cancelled: false,
    quality: 'verificado',
    origin: input.origin === 'externa' ? 'externa' : 'propia',
    note: input.note || ''
  }
  const accrual = postJournal(state, {
    date: input.date,
    memo: 'Venta ' + sale.id,
    kind: 'ingreso_devengado',
    source: { type: 'sale', id: sale.id },
    lines: [
      { accountId: 'cxc', debit: total, credit: 0 },
      { accountId: 'revenue', debit: 0, credit: total }
    ]
  })
  sale.accrualId = accrual.id
  state.sales.push(sale)
  audit(state, 'crear_venta', sale.id, null, { total, customerId: cust.id })
  if (input.deliverNow) saleDeliver(state, { saleId: sale.id, date: input.date, idempotencyKey: 'deliver:' + sale.id })
  if (input.payNow && input.payNow.cents > 0) {
    saleCollect(state, {
      date: input.date,
      customerId: cust.id,
      method: input.payNow.method,
      accountId: input.payNow.accountId,
      reference: input.payNow.reference || '',
      applications: [{ saleId: sale.id, cents: input.payNow.cents }],
      idempotencyKey: input.payNow.idempotencyKey || ('pay:' + sale.id),
      internal: state.profile === 'operator'
    })
  }
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'sale', id: sale.id }
  return sale
}

export function saleDeliver(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return saleOf(state, prior.id)
  assertCan(state, 'sale.deliver')
  const sale = saleOf(state, input.saleId)
  if (sale.cancelled) throw new Error('El folio está cancelado.')
  if (sale.delivery === 'entregado') return sale
  assertPeriodOpen(state, input.date || sale.date)
  const itemId = stockItemForSale(sale)
  const cogs = consumeBagValue(state, itemId, sale.qty)
  const cogsAccount = sale.origin === 'externa' ? 'expense_goods' : 'expense_pack'
  if (cogs > 0) {
    postJournal(state, {
      date: input.date || sale.date,
      memo: 'Costo de ventas ' + sale.id,
      kind: 'costo_venta',
      source: { type: 'sale', id: sale.id },
      lines: [
        { accountId: cogsAccount, debit: cogs, credit: 0 },
        { accountId: itemById(itemId).valueAccount, debit: 0, credit: cogs }
      ]
    })
  }
  sale.cogsCents = cogs
  sale.cogsAccount = cogsAccount
  addMovement(state, {
    date: input.date || sale.date,
    itemId,
    qty: sale.qty,
    sign: -1,
    kind: 'entrega',
    sourceType: 'sale',
    sourceId: sale.id,
    idempotencyKey: 'stock-deliver:' + sale.id,
    allowNegative: false
  })
  sale.delivery = 'entregado'
  sale.deliveredOn = input.date || sale.date
  if (sale.admin === 'pedido' || sale.admin === 'registrada') sale.admin = 'entregado'
  maybeClose(sale, customer(state, sale.customerId))
  audit(state, 'entregar', sale.id, { delivery: 'pendiente' }, { delivery: 'entregado' })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'sale', id: sale.id }
  return sale
}

export function saleAdvanceAdmin(state, input) {
  assertCan(state, 'sale.admin')
  const sale = saleOf(state, input.saleId)
  const order = ['pedido', 'entregado', 'docs_preparados', 'docs_presentados', 'en_pago', 'transferencia_recibida', 'cerrado']
  const next = input.admin
  if (!order.includes(next)) throw new Error('Etapa no reconocida.')
  const before = sale.admin
  sale.admin = next
  maybeClose(sale, customer(state, sale.customerId))
  audit(state, 'etapa_ss', sale.id, { admin: before }, { admin: sale.admin })
  return sale
}

export function saleCollect(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return state.collections.find(c => c.id === prior.id)
  if (!input.internal) assertCan(state, 'sale.collect')
  assertPeriodOpen(state, input.date)
  const apps = input.applications || []
  if (!apps.length) throw new Error('Indica qué folios cubre el cobro.')
  let total = 0
  const cust = customer(state, input.customerId)
  if (cust.group === 'ss') {
    if (input.method !== 'transferencia') throw new Error('Súper Sánchez se cobra solo por transferencia.')
    if (input.accountId !== cust.defaultAccount) throw new Error('Ese cobro entra al apartado Klar de Súper Sánchez.')
  }
  if (input.method === 'efectivo' && accountById(input.accountId)?.pool !== 'efectivo') {
    throw new Error('Un cobro en efectivo entra a una caja, no a Klar.')
  }
  if (!input.method) throw new Error('El cobro necesita un método. Pendiente no es efectivo.')
  for (const app of apps) {
    assertCents(app.cents, 'Cobro')
    if (app.cents <= 0) throw new Error('El cobro debe ser mayor a cero.')
    const sale = saleOf(state, app.saleId)
    if (sale.donation) throw new Error('Una donación no se cobra.')
    if (sale.cancelled) throw new Error('No se cobra un folio cancelado.')
    if (sale.excluded || sale.quality !== 'verificado') throw new Error('Ese folio no está verificado. No se registra un cobro inventado.')
    if (sale.customerId !== cust.id) throw new Error('Los folios de un mismo cobro son del mismo cliente.')
    const debt = sale.totalCents - sale.collectedCents
    if (app.cents > debt) throw new Error('El cobro rebasa el saldo del folio ' + sale.id + '.')
    total += app.cents
  }
  const entry = postJournal(state, {
    date: input.date,
    memo: 'Cobro ' + cust.name,
    kind: 'cobro',
    source: { type: 'collection', id: 'pendiente' },
    lines: [
      { accountId: input.accountId, debit: total, credit: 0 },
      { accountId: 'cxc', debit: 0, credit: total }
    ]
  })
  const col = {
    id: nextId(state, 'C'),
    date: input.date,
    customerId: cust.id,
    method: input.method,
    accountId: input.accountId,
    reference: input.reference || '',
    cents: total,
    applications: apps.map(a => ({ saleId: a.saleId, cents: a.cents })),
    entryId: entry.id
  }
  entry.source.id = col.id
  state.collections.push(col)
  for (const app of apps) {
    const sale = saleOf(state, app.saleId)
    sale.collectedCents += app.cents
    syncPayStatus(sale)
    if (cust.group === 'ss' && sale.payStatus === 'pagado') sale.admin = 'transferencia_recibida'
    maybeClose(sale, cust)
  }
  audit(state, 'cobrar', col.id, null, { cents: total, method: input.method, accountId: input.accountId })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'collection', id: col.id }
  return col
}

export function expenseCreate(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return state.expenses.find(e => e.id === prior.id)
  assertCan(state, 'expense.create')
  assertPeriodOpen(state, input.date)
  assertCents(input.cents, 'Gasto')
  if (input.cents <= 0) throw new Error('El gasto debe ser mayor a cero.')
  const payments = input.payments || []
  let paid = 0
  for (const p of payments) {
    assertCents(p.cents, 'Pago')
    if (p.cents <= 0) throw new Error('Cada pago debe ser mayor a cero.')
    if (!accountById(p.accountId) || !accountById(p.accountId).physical) throw new Error('El pago sale de una cuenta de dinero.')
    paid += p.cents
  }
  if (payments.length && paid !== input.cents) throw new Error('La suma de los pagos no coincide con el total.')
  const klass = input.klass || 'operativo'
  if (klass === 'compra') throw new Error('Una compra de bolsas o de hielo se registra como pedido de inventario, no como gasto.')
  if (klass === 'interno') throw new Error('Un traspaso entre cuentas no es un gasto.')
  const period = input.period || monthOf(input.date)
  const otherPeriod = period !== monthOf(input.date)
  let expenseAccount = 'expense_op'
  let kind = otherPeriod ? 'gasto_otro_periodo' : 'gasto_devengado'
  if (klass === 'productivo') {
    expenseAccount = 'expense_prod'
    kind = otherPeriod ? 'gasto_otro_periodo' : 'costo_produccion'
  }
  if (klass === 'financiamiento') {
    expenseAccount = 'financing'
    kind = otherPeriod ? 'gasto_otro_periodo' : 'financiamiento'
  }
  const exp = {
    id: nextId(state, 'G'),
    date: input.date,
    payDate: input.payDate || (paid ? input.date : ''),
    period,
    supplier: input.supplier || '',
    concept: input.concept || 'Gasto',
    category: input.category || klass,
    klass,
    invoiced: !!input.invoiced,
    note: input.note || '',
    evidence: !!input.evidence,
    cents: input.cents,
    paidCents: paid,
    payments: payments.map(p => ({ accountId: p.accountId, cents: p.cents })),
    assetId: input.assetId || '',
    entryIds: []
  }
  const accrual = postJournal(state, {
    date: input.date,
    memo: exp.concept,
    kind,
    source: { type: 'expense', id: exp.id },
    lines: [
      { accountId: input.expenseAccount || expenseAccount, debit: input.cents, credit: 0 },
      { accountId: 'cxp', debit: 0, credit: input.cents }
    ]
  })
  exp.entryIds.push(accrual.id)
  if (paid > 0) {
    const lines = [{ accountId: 'cxp', debit: paid, credit: 0 }]
    for (const p of payments) lines.push({ accountId: p.accountId, debit: 0, credit: p.cents })
    const pay = postJournal(state, {
      date: exp.payDate || input.date,
      memo: 'Pago ' + exp.concept,
      kind: 'pago',
      source: { type: 'expense', id: exp.id },
      lines
    })
    exp.entryIds.push(pay.id)
  }
  state.expenses.push(exp)
  audit(state, 'gasto', exp.id, null, { cents: exp.cents, paid })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'expense', id: exp.id }
  return exp
}

export function transferInternal(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return state.transfers.find(t => t.id === prior.id)
  assertCan(state, 'transfer')
  assertPeriodOpen(state, input.date)
  assertCents(input.cents, 'Traspaso')
  if (input.cents <= 0) throw new Error('El traspaso debe ser mayor a cero.')
  if (input.from === input.to) throw new Error('Elige dos cuentas distintas.')
  const from = accountById(input.from)
  const to = accountById(input.to)
  if (!from?.physical || !to?.physical) throw new Error('Un traspaso mueve dinero entre cuentas propias.')
  const beforeRevenue = rawNet(state, 'revenue')
  const entry = postJournal(state, {
    date: input.date,
    memo: input.memo || 'Traspaso interno',
    kind: 'traspaso',
    source: { type: 'transfer', id: 'pendiente' },
    lines: [
      { accountId: input.to, debit: input.cents, credit: 0 },
      { accountId: input.from, debit: 0, credit: input.cents }
    ]
  })
  if (rawNet(state, 'revenue') !== beforeRevenue) throw new Error('Un traspaso no puede alterar ingresos.')
  const row = { id: nextId(state, 'T'), date: input.date, from: input.from, to: input.to, cents: input.cents, entryId: entry.id }
  entry.source.id = row.id
  state.transfers.push(row)
  audit(state, 'traspaso', row.id, null, { from: input.from, to: input.to, cents: input.cents })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'transfer', id: row.id }
  return row
}

export function bagContribute(state, input) {
  return transferInternal(state, {
    date: input.date,
    from: input.from || 'cash_free',
    to: 'cash_bags',
    cents: input.cents,
    memo: 'Aportación al fondo de bolsas',
    idempotencyKey: input.idempotencyKey
  })
}

export function purchaseCreate(state, input) {
  assertCan(state, 'purchase.create')
  assertPeriodOpen(state, input.date)
  if (!Number.isInteger(input.qty) || input.qty <= 0) throw new Error('Indica la cantidad del pedido.')
  assertCents(input.unitCents, 'Precio')
  const extra = input.extraCents || 0
  assertCents(extra, 'Extra')
  const po = {
    id: nextId(state, 'OC'),
    number: input.number || nextId(state, 'PED'),
    supplier: input.supplier || 'Proveedor demo',
    date: input.date,
    itemId: input.itemId,
    qty: input.qty,
    unitCents: input.unitCents,
    extraCents: extra,
    totalCents: input.qty * input.unitCents + extra,
    paidCents: 0,
    receivedQty: 0,
    advanceOpen: 0,
    recognizedExtra: 0,
    statusOp: 'solicitado',
    statusFin: 'pendiente',
    eta: input.eta || '',
    evidence: input.evidence || ''
  }
  state.purchaseOrders.push(po)
  audit(state, 'pedido', po.id, null, { qty: po.qty, total: po.totalCents })
  return po
}

export function purchasePay(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return state.purchaseOrders.find(p => p.id === prior.id)
  assertCan(state, 'purchase.pay')
  const po = state.purchaseOrders.find(p => p.id === input.purchaseId)
  if (!po) throw new Error('No se encontró el pedido.')
  assertPeriodOpen(state, input.date)
  assertCents(input.cents, 'Anticipo')
  if (input.cents <= 0) throw new Error('El pago debe ser mayor a cero.')
  if (po.paidCents + input.cents > po.totalCents) throw new Error('El pago rebasa el total del pedido.')
  const account = input.accountId || 'cash_bags'
  postJournal(state, {
    date: input.date,
    memo: 'Anticipo ' + po.number,
    kind: 'anticipo',
    source: { type: 'purchase', id: po.id },
    lines: [
      { accountId: 'advances', debit: input.cents, credit: 0 },
      { accountId: account, debit: 0, credit: input.cents }
    ]
  })
  po.paidCents += input.cents
  po.advanceOpen += input.cents
  po.statusFin = po.paidCents >= po.totalCents ? 'liquidado' : 'parcial'
  if (po.statusOp === 'solicitado') po.statusOp = 'confirmado'
  audit(state, 'anticipo', po.id, null, { cents: input.cents })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'purchase', id: po.id }
  return po
}

export function purchaseReceive(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return state.purchaseOrders.find(p => p.id === prior.id)
  assertCan(state, 'purchase.receive')
  const po = state.purchaseOrders.find(p => p.id === input.purchaseId)
  if (!po) throw new Error('No se encontró el pedido.')
  assertPeriodOpen(state, input.date)
  const qty = input.qty
  if (!Number.isInteger(qty) || qty <= 0) throw new Error('Indica cuántas bolsas llegaron.')
  if (po.receivedQty + qty > po.qty) throw new Error('La recepción supera lo pedido.')
  const extraSlice = po.qty === 0 ? 0 : divRoundHalfAway(po.extraCents * qty, po.qty)
  const value = qty * po.unitCents + extraSlice
  const fromAdvance = Math.min(po.advanceOpen, value)
  const toCxp = value - fromAdvance
  const lines = [{ accountId: itemById(po.itemId).valueAccount, debit: value, credit: 0 }]
  if (fromAdvance) lines.push({ accountId: 'advances', debit: 0, credit: fromAdvance })
  if (toCxp) lines.push({ accountId: 'cxp', debit: 0, credit: toCxp })
  postJournal(state, {
    date: input.date,
    memo: 'Recepción ' + po.number,
    kind: 'recepcion',
    source: { type: 'purchase', id: po.id + ':' + (po.receivedQty + qty) },
    lines
  })
  addMovement(state, {
    date: input.date,
    itemId: po.itemId,
    qty,
    sign: 1,
    kind: 'recepcion',
    sourceType: 'purchase',
    sourceId: po.id + ':' + String(po.receivedQty + qty),
    idempotencyKey: input.idempotencyKey ? input.idempotencyKey + ':stock' : ''
  })
  po.receivedQty += qty
  po.advanceOpen -= fromAdvance
  po.recognizedExtra += extraSlice
  po.statusOp = po.receivedQty >= po.qty ? 'recibido' : 'parcial'
  audit(state, 'recibir_bolsas', po.id, null, { qty, value })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'purchase', id: po.id }
  return po
}

export function produce(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return state.productions.find(p => p.id === prior.id)
  assertCan(state, 'produce')
  assertPeriodOpen(state, input.date)
  const qty = input.qty
  if (!Number.isInteger(qty) || qty <= 0) throw new Error('Indica las bolsas producidas.')
  const damaged = input.damagedBags || 0
  if (!Number.isInteger(damaged) || damaged < 0) throw new Error('Las bolsas dañadas no son válidas.')
  const bag = bagItemForProduct(input.productId)
  const finished = finishedItem(input.productId)
  const consumeQty = qty + damaged
  const value = consumeBagValue(state, bag, consumeQty)
  const row = { id: nextId(state, 'PR'), date: input.date, productId: input.productId, qty, damaged, valueCents: value }
  addMovement(state, {
    date: input.date, itemId: finished, qty, sign: 1, kind: 'produccion',
    sourceType: 'production', sourceId: row.id
  })
  addMovement(state, {
    date: input.date, itemId: bag, qty: consumeQty, sign: -1, kind: 'consumo',
    sourceType: 'production', sourceId: row.id
  })
  if (value > 0) {
    const goodValue = consumeQty === qty ? value : divRoundHalfAway(value * qty, consumeQty)
    const damagedValue = value - goodValue
    const finishedAccount = itemById(finished).valueAccount
    const bagAccount = itemById(bag).valueAccount
    if (goodValue > 0) {
      postJournal(state, {
        date: input.date,
        memo: 'Empaque pasa a producto terminado ' + row.id,
        kind: 'inventario_pt',
        source: { type: 'production', id: row.id },
        lines: [
          { accountId: finishedAccount, debit: goodValue, credit: 0 },
          { accountId: bagAccount, debit: 0, credit: goodValue }
        ]
      })
    }
    if (damagedValue > 0) {
      postJournal(state, {
        date: input.date,
        memo: 'Merma de empaque en producción ' + row.id,
        kind: 'merma_empaque',
        source: { type: 'production', id: row.id },
        lines: [
          { accountId: 'expense_pack', debit: damagedValue, credit: 0 },
          { accountId: bagAccount, debit: 0, credit: damagedValue }
        ]
      })
    }
    row.goodValueCents = goodValue
    row.damagedValueCents = damagedValue
  }
  state.productions.push(row)
  audit(state, 'producir', row.id, null, { qty, damaged, value })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'production', id: row.id }
  return row
}

export function waste(state, input) {
  assertCan(state, 'waste')
  assertPeriodOpen(state, input.date)
  if (!Number.isInteger(input.qty) || input.qty <= 0) throw new Error('Indica la merma.')
  const rowId = nextId(state, 'ME')
  const item = itemById(input.itemId)
  const value = item && item.valueAccount ? consumeBagValue(state, input.itemId, input.qty) : 0
  addMovement(state, {
    date: input.date,
    itemId: input.itemId,
    qty: input.qty,
    sign: -1,
    kind: 'merma',
    sourceType: 'waste',
    sourceId: rowId,
    note: input.note || ''
  })
  if (value > 0) {
    postJournal(state, {
      date: input.date,
      memo: 'Merma de empaque',
      kind: 'merma',
      source: { type: 'waste', id: rowId },
      lines: [
        { accountId: 'expense_op', debit: value, credit: 0 },
        { accountId: item.valueAccount, debit: 0, credit: value }
      ]
    })
  }
  audit(state, 'merma', rowId, null, { itemId: input.itemId, qty: input.qty, value })
  return rowId
}

export function saleAmend(state, input) {
  assertCan(state, 'sale.amend')
  const sale = saleOf(state, input.saleId)
  if (sale.cancelled) throw new Error('El folio está cancelado.')
  assertPeriodOpen(state, sale.date)
  const before = { qty: sale.qty, priceCents: sale.priceCents, totalCents: sale.totalCents }
  const qty = input.qty == null ? sale.qty : input.qty
  const price = input.priceCents == null ? sale.priceCents : input.priceCents
  if (!Number.isInteger(qty) || qty <= 0) throw new Error('La cantidad debe ser mayor a cero.')
  assertCents(price, 'Precio')
  const total = qty * price
  if (sale.collectedCents > total) throw new Error('El nuevo importe no cubre lo ya cobrado.')
  const delta = total - sale.totalCents
  if (delta !== 0) {
    postJournal(state, {
      date: sale.date,
      memo: 'Ajuste de venta ' + sale.id,
      kind: 'reversion',
      source: { type: 'sale', id: sale.id },
      lines: delta > 0
        ? [{ accountId: 'cxc', debit: delta, credit: 0 }, { accountId: 'revenue', debit: 0, credit: delta }]
        : [{ accountId: 'revenue', debit: -delta, credit: 0 }, { accountId: 'cxc', debit: 0, credit: -delta }]
    })
  }
  if (sale.delivery === 'entregado' && qty !== sale.qty) {
    const diff = qty - sale.qty
    addMovement(state, {
      date: state.clock,
      itemId: stockItemForSale(sale),
      qty: Math.abs(diff),
      sign: diff > 0 ? -1 : 1,
      kind: 'reversion',
      sourceType: 'sale-amend',
      sourceId: sale.id + ':' + state.audit.length
    })
  }
  sale.qty = qty
  sale.priceCents = price
  sale.totalCents = total
  syncPayStatus(sale)
  maybeClose(sale, customer(state, sale.customerId))
  audit(state, 'editar_venta', sale.id, before, { qty, priceCents: price, totalCents: total })
  return sale
}

export function saleCancel(state, input) {
  assertCan(state, 'sale.cancel')
  const sale = saleOf(state, input.saleId)
  if (sale.cancelled) return sale
  assertPeriodOpen(state, input.date || state.clock)
  const cust = customer(state, sale.customerId)
  const apps = []
  for (const col of state.collections) {
    for (const app of col.applications) {
      if (app.saleId === sale.id) apps.push({ accountId: col.accountId, cents: app.cents, date: col.date })
    }
  }
  const paid = apps.reduce((s, a) => s + a.cents, 0)
  const debt = sale.totalCents - paid
  const lines = [{ accountId: 'revenue', debit: sale.totalCents, credit: 0 }]
  if (debt > 0) lines.push({ accountId: 'cxc', debit: 0, credit: debt })
  const byAccount = {}
  for (const a of apps) byAccount[a.accountId] = (byAccount[a.accountId] || 0) + a.cents
  Object.keys(byAccount).forEach(id => {
    lines.push({ accountId: id, debit: 0, credit: byAccount[id] })
  })
  postJournal(state, {
    date: input.date || state.clock,
    memo: 'Cancelación ' + sale.id,
    kind: 'reversion',
    source: { type: 'sale', id: sale.id },
    lines
  })
  if (sale.delivery === 'entregado') {
    const cogs = sale.cogsCents || 0
    if (cogs > 0) {
      postJournal(state, {
        date: input.date || state.clock,
        memo: 'Reversa de costo ' + sale.id,
        kind: 'reversion',
        source: { type: 'sale', id: sale.id },
        lines: [
          { accountId: itemById(stockItemForSale(sale)).valueAccount, debit: cogs, credit: 0 },
          { accountId: sale.cogsAccount || 'expense_pack', debit: 0, credit: cogs }
        ]
      })
    }
    addMovement(state, {
      date: input.date || state.clock,
      itemId: stockItemForSale(sale),
      qty: sale.qty,
      sign: 1,
      kind: 'reversion',
      sourceType: 'sale-cancel',
      sourceId: sale.id
    })
  }
  sale.cancelled = true
  sale.closed = false
  sale.admin = 'cancelado'
  audit(state, 'cancelar_venta', sale.id, { total: sale.totalCents }, { cancelled: true })
  return sale
}

export function saleReturn(state, input) {
  assertCan(state, 'sale.return')
  const sale = saleOf(state, input.saleId)
  if (sale.cancelled) throw new Error('El folio está cancelado.')
  if (sale.delivery !== 'entregado') throw new Error('Solo se devuelve producto entregado.')
  const qty = input.qty
  if (!Number.isInteger(qty) || qty <= 0 || qty > sale.qty) throw new Error('Cantidad de devolución inválida.')
  assertPeriodOpen(state, input.date)
  const amount = sale.priceCents * qty
  const cogs = sale.cogsCents ? divRoundHalfAway(sale.cogsCents * qty, sale.qty) : 0
  const debt = sale.totalCents - sale.collectedCents
  const againstDebt = Math.min(debt, amount)
  const refund = amount - againstDebt
  const lines = [{ accountId: 'revenue', debit: amount, credit: 0 }]
  if (againstDebt) lines.push({ accountId: 'cxc', debit: 0, credit: againstDebt })
  if (refund) {
    const account = input.accountId || 'cash_free'
    lines.push({ accountId: account, debit: 0, credit: refund })
  }
  postJournal(state, {
    date: input.date,
    memo: 'Devolución ' + sale.id,
    kind: 'reversion',
    source: { type: 'return', id: sale.id },
    lines
  })
  if (cogs > 0) {
    postJournal(state, {
      date: input.date,
      memo: 'Reversa de costo por devolución ' + sale.id,
      kind: 'reversion',
      source: { type: 'return', id: sale.id },
      lines: [
        { accountId: itemById(stockItemForSale(sale)).valueAccount, debit: cogs, credit: 0 },
        { accountId: sale.cogsAccount || 'expense_pack', debit: 0, credit: cogs }
      ]
    })
    sale.cogsCents -= cogs
  }
  addMovement(state, {
    date: input.date,
    itemId: finishedItem(sale.productId),
    qty,
    sign: 1,
    kind: 'devolucion',
    sourceType: 'return',
    sourceId: sale.id + ':' + input.date + ':' + qty
  })
  sale.qty -= qty
  sale.totalCents -= amount
  if (refund) sale.collectedCents -= refund
  syncPayStatus(sale)
  audit(state, 'devolucion', sale.id, null, { qty, amount })
  return sale
}

export function stockCount(state, input) {
  assertCan(state, 'count')
  const lines = (input.lines || []).map(l => {
    const theoretical = theoreticalQty(state, l.itemId)
    return {
      itemId: l.itemId,
      theoretical,
      counted: l.counted,
      difference: theoretical - l.counted,
      resolved: theoretical === l.counted
    }
  })
  const row = {
    id: nextId(state, 'CF'),
    date: input.date,
    lines,
    note: input.note || '',
    actor: state.profile,
    movementMark: state.movements.length
  }
  state.counts.push(row)
  audit(state, 'conteo', row.id, null, { lines: lines.map(l => ({ itemId: l.itemId, difference: l.difference })) })
  return row
}

export function stockAdjust(state, input) {
  assertCan(state, 'count.adjust')
  const count = state.counts.find(c => c.id === input.countId)
  if (!count) throw new Error('No se encontró el conteo.')
  const line = count.lines.find(l => l.itemId === input.itemId)
  if (!line || line.resolved) throw new Error('Esa diferencia ya estaba resuelta.')
  if (state.movements.length !== count.movementMark) {
    throw new Error('Hubo movimientos después del conteo. Hay que contar de nuevo.')
  }
  if (!input.reason) throw new Error('El ajuste necesita un motivo.')
  const diff = line.counted - line.theoretical
  if (diff === 0) {
    line.resolved = true
    return count
  }
  addMovement(state, {
    date: input.date || count.date,
    itemId: line.itemId,
    qty: Math.abs(diff),
    sign: diff > 0 ? 1 : -1,
    kind: 'ajuste',
    sourceType: 'count',
    sourceId: count.id + ':' + line.itemId,
    note: input.reason,
    allowNegative: false
  })
  line.resolved = true
  audit(state, 'ajuste_inventario', count.id, { difference: line.difference }, { reason: input.reason })
  return count
}

export function ensureTasks(state) {
  const existing = new Set(state.tasks.map(t => t.templateId + '|' + t.period))
  for (const tpl of state.templates) {
    const dates = [state.clock]
    if (tpl.frequency === 'Diaria') dates.push(addDays(state.clock, -1))
    for (const date of dates) {
      const period = periodKey(tpl.frequency, date, tpl.customDays)
      const key = tpl.id + '|' + period
      if (existing.has(key)) continue
      existing.add(key)
      state.tasks.push({
        id: nextId(state, 'TK'),
        templateId: tpl.id,
        name: tpl.name,
        category: tpl.category,
        group: tpl.group,
        frequency: tpl.frequency,
        assignee: tpl.assignee,
        period,
        due: dueDateFor(tpl.frequency, date),
        evidenceRequired: !!tpl.evidence,
        measures: !!tpl.measures,
        approval: !!tpl.approval,
        acceptance: tpl.acceptance,
        status: 'pendiente',
        note: '',
        measured: '',
        evidence: false,
        result: ''
      })
    }
  }
}

export function taskComplete(state, input) {
  assertCan(state, 'task.complete')
  const task = state.tasks.find(t => t.id === input.taskId)
  if (!task) throw new Error('No se encontró la actividad.')
  if (task.evidenceRequired && !input.evidence) {
    throw new Error('Esta actividad pide evidencia antes de completarse.')
  }
  const before = task.status
  task.result = input.result || 'realizado'
  task.note = input.note || ''
  task.measured = input.measured || ''
  task.evidence = !!input.evidence
  task.doneOn = input.date || state.clock
  task.doneBy = state.profile
  task.status = task.approval ? 'pendiente_validacion' : 'realizado'
  if (input.assetId) {
    assetService(state, {
      assetId: input.assetId,
      date: task.doneOn,
      kind: 'limpieza',
      note: task.name,
      cents: input.costCents || 0,
      from: input.from,
      idempotencyKey: 'asset-task:' + task.id
    })
  }
  audit(state, 'completar_tarea', task.id, { status: before }, { status: task.status })
  return task
}

export function taskApprove(state, input) {
  assertCan(state, 'task.approve')
  const task = state.tasks.find(t => t.id === input.taskId)
  if (!task) throw new Error('No se encontró la actividad.')
  if (task.evidenceRequired && !task.evidence) throw new Error('No se aprueba sin la evidencia requerida.')
  if (task.status === 'pendiente') throw new Error('La actividad todavía no se realiza.')
  task.status = 'aprobado'
  task.approvedBy = state.profile
  audit(state, 'aprobar_tarea', task.id, null, { status: 'aprobado' })
  return task
}

export function sanitaryRecord(state, input) {
  assertCan(state, 'sanitary.record')
  const row = {
    id: nextId(state, 'SA'),
    name: input.name,
    basis: input.basis || 'Pendiente de validación normativa',
    sampleDate: input.sampleDate || '',
    resultDate: input.resultDate || '',
    approved: false,
    outOfSpec: !!input.outOfSpec,
    parameter: input.parameter || '',
    value: input.value || '',
    evidence: !!input.evidence,
    status: input.outOfSpec ? 'no_conforme' : (input.evidence ? 'pendiente_validacion' : 'pendiente')
  }
  if (row.evidence === false && input.approve) {
    throw new Error('Un análisis no queda aprobado sin evidencia ni revisión.')
  }
  state.sanitary.push(row)
  audit(state, 'sanitario', row.id, null, { status: row.status, outOfSpec: row.outOfSpec })
  return row
}

export function assetService(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return state.assetEvents.find(e => e.id === prior.id)
  const cents = input.cents || 0
  if (cents > 0) assertCan(state, 'asset.service')
  else assertCan(state, 'task.complete')
  const asset = state.assets.find(a => a.id === input.assetId)
  if (!asset) throw new Error('No se encontró el equipo.')
  let expenseId = ''
  if (cents > 0) {
    const exp = expenseCreate(state, {
      date: input.date,
      concept: 'Mantenimiento ' + asset.name,
      category: 'mantenimiento',
      cents,
      payments: input.from ? [{ accountId: input.from, cents }] : [],
      assetId: asset.id,
      idempotencyKey: input.idempotencyKey ? input.idempotencyKey + ':gasto' : ''
    })
    expenseId = exp.id
  }
  const ev = {
    id: nextId(state, 'AE'),
    assetId: asset.id,
    date: input.date,
    kind: input.kind || 'servicio',
    note: input.note || '',
    expenseId
  }
  state.assetEvents.push(ev)
  asset.lastService = input.date
  audit(state, 'servicio_activo', ev.id, null, { expenseId, kind: ev.kind })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'assetEvent', id: ev.id }
  return ev
}

export function postRecoveryReserve(state, input) {
  assertCan(state, 'transfer')
  return transferInternal(state, {
    date: input.date,
    from: input.from || 'cash_free',
    to: 'cash_recovery',
    cents: input.cents,
    memo: 'Apartado para recuperar inversión',
    idempotencyKey: input.idempotencyKey
  })
}

export function postDepreciation(state, input) {
  assertCan(state, 'depreciation')
  const asset = state.assets.find(a => a.id === input.assetId)
  if (!asset) throw new Error('No se encontró el activo.')
  if (asset.depreciation !== 'linea_recta' || !asset.usefulMonths) {
    throw new Error('No hay datos suficientes para depreciar este equipo. El indicador queda no disponible.')
  }
  const key = 'dep:' + asset.id + ':' + input.month
  const prior = taken(state, key)
  if (prior) return prior
  const amount = Math.floor(asset.costCents / asset.usefulMonths)
  if (amount <= 0) throw new Error('La depreciación de ese equipo es cero.')
  const date = input.month + '-28'
  assertPeriodOpen(state, date)
  const entry = postJournal(state, {
    date,
    memo: 'Depreciación ' + asset.name,
    kind: 'depreciacion',
    source: { type: 'depreciation', id: asset.id },
    lines: [
      { accountId: 'expense_dep', debit: amount, credit: 0 },
      { accountId: 'accum_dep', debit: 0, credit: amount }
    ]
  })
  state.idempotency[key] = { type: 'journal', id: entry.id }
  audit(state, 'depreciar', asset.id, null, { month: input.month, amount })
  return { type: 'journal', id: entry.id, amount }
}

export function postYield(state, input) {
  const prior = taken(state, input.idempotencyKey)
  if (prior) return prior
  assertCan(state, 'reconcile')
  assertPeriodOpen(state, input.date)
  assertCents(input.cents, 'Rendimiento')
  if (input.cents <= 0) throw new Error('El rendimiento recibido debe ser mayor a cero.')
  const account = accountById(input.accountId)
  if (!account || !account.physical) throw new Error('El rendimiento entra a una cuenta de dinero.')
  const entry = postJournal(state, {
    date: input.date,
    memo: input.memo || 'Rendimiento acreditado',
    kind: 'rendimiento',
    source: { type: 'yield', id: input.accountId },
    lines: [
      { accountId: input.accountId, debit: input.cents, credit: 0 },
      { accountId: 'financial_income', debit: 0, credit: input.cents }
    ]
  })
  const row = { id: entry.id, date: input.date, accountId: input.accountId, cents: input.cents, estimated: false }
  state.yields = state.yields || []
  state.yields.push(row)
  audit(state, 'rendimiento', entry.id, null, { cents: input.cents, accountId: input.accountId })
  if (input.idempotencyKey) state.idempotency[input.idempotencyKey] = { type: 'yield', id: entry.id }
  return row
}

export function reconcileDeclare(state, input) {
  assertCan(state, 'reconcile')
  assertCents(input.declaredCents, 'Saldo declarado')
  const book = rawNet(state, input.accountId)
  const row = {
    id: nextId(state, 'RC'),
    date: input.date,
    accountId: input.accountId,
    frequency: input.frequency || 'mensual',
    bookCents: book,
    declaredCents: input.declaredCents,
    difference: book - input.declaredCents,
    actor: state.profile,
    evidence: input.evidence || '',
    status: book === input.declaredCents ? 'cuadrado' : 'diferencia',
    adjustmentId: ''
  }
  state.reconciliations.push(row)
  audit(state, 'conciliar', row.id, null, { difference: row.difference })
  return row
}

export function reconcileAdjust(state, input) {
  assertCan(state, 'reconcile.adjust')
  const row = state.reconciliations.find(r => r.id === input.reconciliationId)
  if (!row || row.status !== 'diferencia') throw new Error('No hay una diferencia pendiente.')
  if (!input.reason) throw new Error('El ajuste necesita autorización y motivo.')
  assertPeriodOpen(state, input.date || row.date)
  const diff = row.difference
  const lines = diff > 0
    ? [{ accountId: 'recon_diff', debit: diff, credit: 0 }, { accountId: row.accountId, debit: 0, credit: diff }]
    : [{ accountId: row.accountId, debit: -diff, credit: 0 }, { accountId: 'recon_diff', debit: 0, credit: -diff }]
  const entry = postJournal(state, {
    date: input.date || row.date,
    memo: 'Ajuste de conciliación autorizado',
    kind: 'ajuste_conciliacion',
    source: { type: 'reconciliation', id: row.id },
    lines,
    allowNegative: !!input.allowNegative
  })
  row.adjustmentId = entry.id
  row.status = 'ajustado'
  audit(state, 'ajuste_conciliacion', row.id, { difference: diff }, { reason: input.reason })
  return row
}

export function reviewClose(state, month) {
  const blockers = []
  const totals = trialTotals(state)
  if (!totals.balanced) blockers.push('Las pólizas no están balanceadas.')
  for (const acc of ACCOUNTS) {
    if (acc.physical && rawNet(state, acc.id) < 0) blockers.push('Hay una cuenta de dinero en negativo.')
  }
  const openRecon = state.reconciliations.filter(r => r.status === 'diferencia' && monthOf(r.date) === month)
  if (openRecon.length) blockers.push('Hay una conciliación con diferencia sin ajuste autorizado.')
  const openCount = state.counts.filter(c => monthOf(c.date) === month && c.lines.some(l => !l.resolved && l.difference !== 0))
  if (openCount.length) blockers.push('Hay una diferencia de inventario sin investigar o ajustar.')
  return { ok: blockers.length === 0, blockers }
}

export function closeMonth(state, input) {
  assertCan(state, 'close')
  const month = input.month
  if ((state.closes || []).some(c => c.month === month && c.status === 'cerrado')) {
    throw new Error('Ese mes ya está cerrado.')
  }
  const review = reviewClose(state, month)
  if (!review.ok) {
    const err = new Error(review.blockers[0])
    err.code = 'CLOSE_BLOCKED'
    err.blockers = review.blockers
    throw err
  }
  const balances = {}
  for (const entry of state.journal) {
    for (const line of entry.lines) {
      balances[line.accountId] = (balances[line.accountId] || 0) + line.debit - line.credit
    }
  }
  const ar = state.sales.filter(s => !s.cancelled && !s.donation && s.collectedCents < s.totalCents).map(s => ({
    saleId: s.id, debt: s.totalCents - s.collectedCents, date: s.date
  }))
  let generated = 0
  let collectedInMonth = 0
  for (const sale of state.sales) {
    if (sale.cancelled || sale.donation || monthOf(sale.date) !== month) continue
    generated += sale.totalCents
  }
  for (const col of state.collections) {
    if (monthOf(col.date) === month) collectedInMonth += col.cents
  }
  const inventory = {}
  for (const m of state.movements) inventory[m.itemId] = theoreticalQty(state, m.itemId)
  const snap = {
    month,
    status: 'cerrado',
    at: state.clock,
    by: state.profile,
    balances: JSON.parse(JSON.stringify(balances)),
    ar: JSON.parse(JSON.stringify(ar)),
    inventory,
    journalCount: state.journal.length,
    revenueNet: -rawNet(state, 'revenue'),
    expenseOp: rawNet(state, 'expense_op'),
    cut: { generated, collectedInMonth }
  }
  state.closes.push(snap)
  audit(state, 'cerrar_mes', month, null, { journalCount: snap.journalCount })
  return snap
}

export function reopenMonth(state, input) {
  assertCan(state, 'close')
  if (!input.reason) throw new Error('Reabrir exige un motivo.')
  const snap = state.closes.find(c => c.month === input.month && c.status === 'cerrado')
  if (!snap) throw new Error('Ese mes no está cerrado.')
  snap.status = 'reabierto'
  snap.reopenReason = input.reason
  audit(state, 'reabrir_mes', input.month, { status: 'cerrado' }, { reason: input.reason })
  return snap
}

export function deliveredBags(state, month) {
  let n = 0
  for (const sale of state.sales) {
    if (sale.cancelled || sale.donation || sale.delivery !== 'entregado') continue
    if (sale.origin === 'externa' && !(state.policies && state.policies.bagOnExternal === true)) continue
    if (month && monthOf(sale.deliveredOn || sale.date) !== month) continue
    n += sale.qty
  }
  return n
}

export function snapshotOf(state, month) {
  return (state.closes || []).find(c => c.month === month) || null
}
