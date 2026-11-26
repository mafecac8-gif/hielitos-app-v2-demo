import { postJournal } from './ledger.js'
import { addMovement } from './inventory.js'
import { blankState } from './seed.js'
import { buildRepairEvents, classifyExpense, estimateEverQty } from './classify.js?v=27'

function pesosToCents(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return Math.round(n * 100)
}

function day(value) {
  const s = String(value || '')
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''
}

function parseQtyText(text) {
  const t = String(text || '').toLowerCase()
  const match = t.match(/\((\d+)\s*\)/) || t.match(/(\d+)\s*bolsas/)
  if (!match) return null
  const qty = Number(match[1])
  return Number.isInteger(qty) && qty > 0 ? qty : null
}

function commentQtyFor(movements, date, cents) {
  let found = null
  ;(movements || []).forEach(row => {
    if (day(row.date) !== date) return
    if (!/ever|compr/i.test(String(row.comment || ''))) return
    const named = String(row.comment || '').match(/compr(?:aron|amos)\s+(\d+)/i)
    const qty = named ? Number(named[1]) : Number(row.qty)
    if (!qty || cents % qty !== 0) return
    const unit = cents / qty
    if (unit >= 1200 && unit <= 2200) found = qty
  })
  return found
}

function isSuperSanchez(name) {
  const text = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  return text.includes('sanchez') || /^ss\b/.test(text.trim())
}

function productId(tipo) {
  if (tipo === 'Cubo') return 'cubo'
  if (tipo === 'Cilindro') return 'cilindro'
  return ''
}

function payAccount(method) {
  const m = String(method || '').trim()
  if (m === 'Efectivo') return { accountId: 'cash_free', method: 'efectivo', open: false }
  if (m === 'Apartado Klar Sánchez') return { accountId: 'klar_ss', method: 'transferencia', open: false }
  if (m === 'Apartado Klar') return { accountId: 'klar_open', method: 'transferencia', open: true }
  if (m === 'Transferencia') return { accountId: 'transfer_open', method: 'transferencia', open: true }
  return null
}

function bump(issues, code) {
  issues[code] = (issues[code] || 0) + 1
}

export function importV7(raw, clock = '2026-11-27') {
  if (!raw || !Array.isArray(raw.sales) || !Array.isArray(raw.expenses)) {
    throw new Error('Ese archivo no tiene ventas y gastos del respaldo.')
  }
  const dates = []
  raw.sales.forEach(s => { const d = day(s.date); if (d) dates.push(d) })
  raw.expenses.forEach(s => { const d = day(s.date); if (d) dates.push(d) })
  dates.sort()
  const state = blankState(dates.length ? dates[dates.length - 1] : clock)
  state.clock = dates.length ? dates[dates.length - 1] : clock
  state.viewMonth = state.clock.slice(0, 7)
  const issues = {}
  const customers = new Map()
  function customerFor(name) {
    const label = String(name || '').trim()
    if (!label) {
      bump(issues, 'venta-sin-cliente')
      return null
    }
    if (!customers.has(label)) {
      const id = 'C-' + String(customers.size + 1).padStart(4, '0')
      const ss = isSuperSanchez(label)
      customers.set(label, {
        id,
        name: label,
        group: ss ? 'ss' : 'regular',
        credit: true,
        creditDays: ss ? 15 : 0,
        defaultAccount: ss ? 'klar_ss' : 'cash_free',
        v7Name: label
      })
    }
    return customers.get(label)
  }
  state.customers = []
  const sales = raw.sales.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.ts).localeCompare(String(b.ts)))
  sales.forEach(src => {
    const cust = customerFor(src.client)
    const date = day(src.date)
    const product = productId(src.tipo)
    const qty = Number(src.qty)
    const total = pesosToCents(src.total)
    const price = pesosToCents(src.price)
    const id = 'V7-' + String(src.ts)
    if (!date || !cust || !product || !Number.isInteger(qty) || qty <= 0 || total == null) {
      bump(issues, 'venta-incompleta')
      state.quality.push({ title: 'Venta incompleta', quality: 'pendiente', detail: id + ' se conservó y no entró a los totales.' })
      return
    }
    const donation = String(src.pay || '').trim() === 'Donación' || total === 0
    if (price != null && price * qty !== total) bump(issues, 'importe-distinto')
    const sale = {
      id,
      v7ts: src.ts,
      date,
      due: date,
      customerId: cust.id,
      branchId: '',
      productId: product,
      qty,
      priceCents: donation ? 0 : (price == null ? 0 : price),
      totalCents: donation ? 0 : total,
      collectedCents: 0,
      donation,
      origin: 'propia',
      delivery: 'entregado',
      deliveredOn: date,
      admin: 'registrada',
      payStatus: donation ? 'donacion' : 'pendiente',
      closed: false,
      cancelled: false,
      excluded: false,
      quality: 'verificado',
      note: src.comment ? String(src.comment) : '',
      v7Pay: String(src.pay || '').trim(),
      v7Status: String(src.status || '').trim()
    }
    state.sales.push(sale)
    if (!donation && total > 0) {
      postJournal(state, {
        date,
        memo: 'Venta ' + id,
        kind: 'venta',
        allowNegative: true,
        source: { type: 'sale', id },
        lines: [
          { accountId: 'cxc', debit: total, credit: 0 },
          { accountId: 'revenue', debit: 0, credit: total }
        ]
      })
    }
    addMovement(state, {
      date,
      itemId: 'fg:' + product,
      qty,
      sign: -1,
      kind: 'entrega',
      sourceType: 'sale',
      sourceId: id,
      allowNegative: true,
      note: donation ? 'Donación del respaldo. Sin ingreso.' : 'Entrega del respaldo. El costo de empaque no venía en el archivo.'
    })
    const payments = Array.isArray(src.payments) ? src.payments : []
    payments.forEach((p, index) => {
      const cents = pesosToCents(p.amount)
      const payDate = day(p.date)
      const dest = payAccount(p.method)
      if (!cents || cents <= 0 || !payDate || !dest) {
        bump(issues, 'cobro-incompleto')
        return
      }
      if (donation) {
        bump(issues, 'cobro-en-donacion')
        return
      }
      if (sale.v7Pay !== 'Transferencia' && sale.v7Pay !== 'Apartado Klar Sánchez' && dest.method === 'efectivo' && cust.group === 'ss') {
        bump(issues, 'ss-con-efectivo')
      }
      postJournal(state, {
        date: payDate,
        memo: 'Cobro ' + id,
        kind: 'cobro',
        allowNegative: true,
        source: { type: 'collection', id: id + ':' + index },
        lines: [
          { accountId: dest.accountId, debit: cents, credit: 0 },
          { accountId: 'cxc', debit: 0, credit: cents }
        ]
      })
      state.collections.push({
        id: 'C7-' + id + '-' + index,
        date: payDate,
        customerId: cust.id,
        method: dest.method,
        accountId: dest.accountId,
        reference: p.note ? String(p.note) : '',
        cents,
        applications: [{ saleId: id, cents }],
        unclassified: dest.open
      })
      sale.collectedCents += cents
    })
    if (sale.donation) sale.payStatus = 'donacion'
    else if (sale.collectedCents <= 0) sale.payStatus = 'pendiente'
    else if (sale.collectedCents < sale.totalCents) sale.payStatus = 'parcial'
    else sale.payStatus = 'pagado'
    if (cust.group === 'ss' && sale.payStatus === 'pagado') sale.admin = 'transferencia_recibida'
    const paidField = pesosToCents(src.paid)
    if (paidField != null && paidField !== sale.collectedCents) bump(issues, 'pagado-distinto-de-cobros')
  })
  state.customers = Array.from(customers.values())
  raw.expenses.forEach(src => {
    const date = day(src.date)
    const cents = pesosToCents(src.amount)
    const id = 'G7-' + String(src.ts)
    if (!date || cents == null || cents === 0) {
      bump(issues, 'gasto-incompleto')
      state.quality.push({ title: 'Gasto incompleto', quality: 'pendiente', detail: id + ' se conservó fuera de los totales.' })
      return
    }
    if (cents < 0) {
      bump(issues, 'gasto-negativo')
      state.quality.push({ title: 'Gasto negativo', quality: 'pendiente', detail: id + ' no se convirtió en un ajuste.' })
      return
    }
    const dest = payAccount(src.method)
    const found = classifyExpense(src.provider, cents / 100)
    if (found.suggested === 'hielo_externo' && !found.qty) {
      const known = raw.expenses.filter(row => /ever/i.test(String(row.provider || '')) && parseQtyText(row.provider)).map(row => ({
        date: day(row.date),
        unit: Math.round((pesosToCents(row.amount) / parseQtyText(row.provider))) / 100
      }))
      const commentQty = commentQtyFor(raw.movements, date, cents)
      const estimate = estimateEverQty(cents / 100, date, known, commentQty)
      if (estimate && estimate.qty) {
        found.qty = estimate.qty
        found.unit = estimate.unit
        found.qtyKind = 'estimada'
        found.reason = estimate.reason
      }
    }
    const provider = String(src.provider || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    if (/instalacion regulador/.test(provider) && date === '2026-08-05' && cents === 750000) {
      found.suggested = 'activo'
      found.status = 'aplicada'
      found.confidence = 'alta'
      found.capital = true
      found.reason = 'Instalación inicial del regulador. En el demo se suma al activo y queda sujeta a validación contable.'
    }
    const applied = found.status === 'aplicada'
    let account = 'expense_op'
    let kind = 'gasto_devengado'
    if (applied && found.suggested === 'hielo_externo') account = 'inv_ext_cubo'
    else if (applied && found.suggested === 'empaque') account = 'inv_bag_cubo'
    else if (applied && found.suggested === 'financiamiento') { account = 'financing'; kind = 'financiamiento' }
    else if (applied && found.suggested === 'activo') account = found.capital ? 'fixed_assets' : 'advances'
    else if (applied && found.suggested === 'reparacion_extra') { account = 'expense_repair'; kind = 'reparacion' }
    const exp = {
      id,
      v7ts: src.ts,
      date,
      payDate: dest ? date : '',
      period: date.slice(0, 7),
      supplier: src.provider ? String(src.provider) : '',
      concept: src.provider ? String(src.provider) : 'Gasto del respaldo',
      original: src.provider ? String(src.provider) : '',
      category: found.suggested,
      suggested: found.suggested,
      confidence: found.confidence,
      reason: found.reason,
      review: found.status,
      qty: found.qty,
      unit: found.unit,
      qtyKind: found.qtyKind || (found.qty ? 'confirmada' : null),
      klass: account === 'expense_op' ? 'operativo' : found.suggested,
      invoiced: !!src.invoice,
      note: src.invoice ? String(src.invoice) : '',
      evidence: false,
      cents,
      paidCents: dest ? cents : 0,
      payments: dest ? [{ accountId: dest.accountId, cents }] : [],
      unclassified: !dest || dest.open,
      entryIds: []
    }
    if (applied && found.suggested === 'hielo_externo' && found.qty) {
      exp.stockNote = found.qtyKind === 'estimada'
        ? 'Cantidad estimada. No se sumó otra existencia: la captura original ya metió esas bolsas en producción.'
        : 'Cantidad confirmada en el gasto. No se sumó otra existencia porque la captura original ya la metió en producción.'
    }
    if (applied && found.suggested === 'empaque' && found.qty) {
      addMovement(state, {
        date, itemId: 'bag:cubo', qty: found.qty, sign: 1, kind: 'compra',
        sourceType: 'expense', sourceId: id, allowNegative: true,
        note: 'Empaque comprado. No se cargó al gasto del mes.'
      })
    }
    const accrual = postJournal(state, {
      date,
      memo: exp.concept,
      kind,
      allowNegative: true,
      source: { type: 'expense', id },
      lines: [
        { accountId: account, debit: cents, credit: 0 },
        { accountId: 'cxp', debit: 0, credit: cents }
      ]
    })
    exp.entryIds.push(accrual.id)
    if (dest) {
      const pay = postJournal(state, {
        date,
        memo: 'Pago ' + exp.concept,
        kind: 'pago',
        allowNegative: true,
        source: { type: 'expense', id },
        lines: [
          { accountId: 'cxp', debit: cents, credit: 0 },
          { accountId: dest.accountId, debit: 0, credit: cents }
        ]
      })
      exp.entryIds.push(pay.id)
    }
    state.expenses.push(exp)
  })
  ;(raw.movements || []).forEach(src => {
    const date = day(src.date)
    const product = productId(src.tipo)
    const qty = Number(src.qty)
    const id = 'M7-' + String(src.ts)
    if (!date || !product || !Number.isInteger(qty) || qty <= 0) {
      bump(issues, 'movimiento-incompleto')
      return
    }
    const production = src.mov === 'Producción'
    const purchasedCapture = production && /ever|se compraron|compramos|compradas/i.test(String(src.comment || ''))
    const movement = addMovement(state, {
      date,
      itemId: 'fg:' + product,
      qty,
      sign: production ? 1 : -1,
      kind: production ? 'produccion' : 'merma',
      sourceType: 'v7',
      sourceId: id,
      allowNegative: true,
      note: production ? 'Producción del respaldo. Sin costo de empaque porque el archivo no lo trae.' : 'El respaldo junta merma y donación. No se reclasificó.'
    })
    if (purchasedCapture) movement.capturedPurchase = true
    if (!production) bump(issues, 'merma-o-donacion-sin-separar')
  })
  state.assets = (raw.activos || []).map(a => ({
    id: String(a.id || ''),
    name: String(a.nombre || 'Activo'),
    type: String(a.categoria || ''),
    branchId: '',
    customer: a.cliente ? String(a.cliente) : '',
    costCents: a.costoPorConfirmar ? 0 : (pesosToCents(a.costo) || 0),
    costPending: !!a.costoPorConfirmar || pesosToCents(a.costo) == null,
    depreciation: 'no_disponible',
    usefulMonths: 0,
    nextService: '',
    lastService: '',
    note: a.notas ? String(a.notas) : ''
  }))
  state.assetEvents = (raw.maintenance || []).map(m => ({
    id: 'MT7-' + String(m.ts),
    date: day(m.date),
    asset: m.equipo ? String(m.equipo) : '',
    detail: m.desc ? String(m.desc) : '',
    cents: pesosToCents(m.cost) || 0,
    posted: false
  }))
  state.repairEvents = buildRepairEvents(state.expenses)
  state.policies.repairMonths = 12
  state.assetPayments = (raw.pagosActivos || []).map(p => ({
    id: String(p.id || p.ts || ''),
    assetId: p.activoId ? String(p.activoId) : '',
    date: day(p.fecha),
    cents: pesosToCents(p.monto) || 0,
    kind: p.tipo ? String(p.tipo) : '',
    posted: false
  }))
  state.reportedCloses = Array.isArray(raw.reportedCloses) ? raw.reportedCloses : []
  state.v7Checks = raw.checks ? Object.keys(raw.checks) : []
  const deleted = raw.__deletedRecords || {}
  state.importReport = {
    sales: raw.sales.length,
    expenses: raw.expenses.length,
    movements: (raw.movements || []).length,
    checks: state.v7Checks.length,
    assets: state.assets.length,
    maintenance: state.assetEvents.length,
    deletedSales: Array.isArray(deleted.sales) ? deleted.sales.length : 0,
    stockCubo: raw.stock ? Number(raw.stock.Cubo) : null,
    stockCilindro: raw.stock ? Number(raw.stock.Cilindro) : null,
    klarInitialCents: raw.settings && raw.settings.klarInitial != null ? pesosToCents(raw.settings.klarInitial) : null,
    issues
  }
  state.quality.push({
    title: 'Costo de producción parcial',
    quality: 'pendiente',
    detail: 'Luz, agua y mano de obra siguen como gastos del mes. El empaque con costo de bolsa vacía quedó en inventario. No se calculó un costo completo por bolsa.'
  })
  state.quality.push({
    title: 'Hielo comprado sin venta asignada',
    quality: 'pendiente',
    detail: 'Las compras con cantidad y costo de hielo terminado entraron al inventario. No se asignaron a folios porque el respaldo no dice cuáles ventas fueron de ese hielo.'
  })
  state.quality.push({
    title: 'Saldo inicial de Klar',
    quality: 'pendiente',
    detail: 'El archivo trae un saldo inicial de Klar. No se sumó al dinero: en los cierres ese saldo se reinicia cada mes y no es un acumulado confirmado.'
  })
  state.source = {
    kind: 'v7-local',
    at: state.clock,
    label: 'Copia local. No se envió a ningún servidor ni a la aplicación vigente.'
  }
  state.version = 5
  state.demo = true
  return state
}
