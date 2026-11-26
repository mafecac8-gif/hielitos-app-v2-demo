import { formatMXN } from './money.js'
import { ACCOUNTS, accountById, rawNet, trialTotals } from './ledger.js'
import { addDays, monthOf } from './periods.js'
import { committedQty, countLine, itemById, lastCount, theoreticalQty } from './inventory.js'
import { deliveredBags } from './ops.js'
import { JOURNEY_GROUPS, groupFor } from '../catalog/groups.js'

function inMonth(date, month) {
  return !month || monthOf(date) === month
}

export function accountBalance(state, id) {
  return rawNet(state, id)
}

export function moneyPosition(state) {
  let consolidated = 0
  let reserved = 0
  const accounts = ACCOUNTS.filter(a => a.physical).map(a => {
    const cents = rawNet(state, a.id)
    consolidated += cents
    if (a.reserve) reserved += cents
    return { ...a, cents }
  })
  return { consolidated, reserved, free: consolidated - reserved, accounts }
}

export function periodFigures(state, month) {
  let sales = 0
  let collected = 0
  let opExpense = 0
  let prod = 0
  let cogs = 0
  let packLoss = 0
  let financial = 0
  let depreciation = 0
  for (const entry of state.journal) {
    if (!inMonth(entry.date, month)) continue
    for (const line of entry.lines) {
      if (line.accountId === 'revenue') sales += line.credit - line.debit
      if (line.accountId === 'expense_op' && entry.kind === 'gasto_devengado') opExpense += line.debit - line.credit
      if (line.accountId === 'expense_op' && entry.kind === 'merma') opExpense += line.debit - line.credit
      if ((line.accountId === 'expense_pack' || line.accountId === 'expense_goods') && entry.kind === 'costo_venta') cogs += line.debit - line.credit
      if (line.accountId === 'financial_income') financial += line.credit - line.debit
      if (line.accountId === 'expense_pack' && entry.kind === 'merma_empaque') packLoss += line.debit - line.credit
      if (line.accountId === 'expense_prod' && entry.kind === 'costo_produccion') prod += line.debit - line.credit
      if (line.accountId === 'expense_dep') depreciation += line.debit - line.credit
      if (entry.kind === 'cobro' && line.debit > 0) collected += line.debit
    }
  }
  return {
    sales,
    collected,
    opExpense,
    prod,
    cogs,
    packLoss,
    pack: cogs + packLoss,
    depreciation,
    financial,
    operating: sales - opExpense - prod - cogs - packLoss,
    afterFinancial: sales - opExpense - prod - cogs - packLoss + financial,
    quality: depreciation > 0 ? 'definitivo_parcial' : 'sin_depreciacion'
  }
}

export function salesSummary(state, month) {
  const own = state.sales.filter(s =>
    monthOf(s.date) === month && !s.cancelled && !s.excluded && s.quality === 'verificado'
  )
  const billed = own.filter(s => !s.donation)
  const generated = billed.reduce((n, s) => n + s.totalCents, 0)
  const bags = billed.reduce((n, s) => n + s.qty, 0)
  const donatedBags = own.filter(s => s.donation).reduce((n, s) => n + s.qty, 0)
  let cashSales = 0
  let transferSales = 0
  let credit = 0
  for (const sale of billed) {
    let cash = 0
    let transfer = 0
    for (const col of state.collections) {
      for (const app of col.applications) {
        if (app.saleId !== sale.id) continue
        if (col.method === 'efectivo') cash += app.cents
        else transfer += app.cents
      }
    }
    cashSales += cash
    transferSales += transfer
    credit += sale.totalCents - sale.collectedCents
  }
  let collected = 0
  let prior = 0
  let ss = 0
  let publicTransfer = 0
  for (const col of state.collections) {
    if (monthOf(col.date) !== month) continue
    collected += col.cents
    const cust = state.customers.find(c => c.id === col.customerId)
    if (cust && cust.group === 'ss' && col.method === 'transferencia') ss += col.cents
    else if (col.method === 'transferencia') publicTransfer += col.cents
    for (const app of col.applications) {
      const sale = state.sales.find(s => s.id === app.saleId)
      if (sale && monthOf(sale.date) < month) prior += app.cents
    }
  }
  return {
    generated,
    bags,
    donatedBags,
    cashSales,
    transferSales,
    credit,
    collected,
    prior,
    ss,
    publicTransfer,
    avg: bags ? Math.round(generated / bags) : null
  }
}

export function bagFund(state, month) {
  const sold = deliveredBags(state, month)
  const required = sold * state.bagCostCents
  let constituted = 0
  for (const entry of state.journal) {
    if (!inMonth(entry.date, month)) continue
    if (entry.kind !== 'traspaso') continue
    for (const line of entry.lines) {
      if (line.accountId === 'cash_bags' && line.debit > 0) constituted += line.debit
    }
  }
  const orders = (state.purchaseOrders || []).filter(p => !month || monthOf(p.date) === month)
  const advances = orders.reduce((n, p) => n + (p.advanceOpen || 0), 0)
  const received = orders.reduce((n, p) => n + (p.receivedQty || 0), 0)
  return {
    sold,
    costCents: state.bagCostCents,
    required,
    constituted,
    pending: Math.max(0, required - constituted),
    balance: rawNet(state, 'cash_bags'),
    orders: orders.length,
    advances,
    received,
    historicalNote: 'La reserva de reposición no sustituye el costo de las bolsas que ya están en inventario.'
  }
}

export function inventoryView(state) {
  return ['fg:cubo', 'fg:cubo-ext', 'fg:cilindro', 'fg:cilindro-ext', 'bag:cubo', 'bag:cilindro'].map(id => {
    const theoretical = theoreticalQty(state, id)
    const committed = committedQty(state, id)
    const count = lastCount(state, id)
    const line = countLine(count, id)
    const pending = line && !line.resolved ? line.difference : 0
    return {
      id,
      name: itemById(id).name,
      theoretical,
      committed,
      available: theoretical - committed,
      lastCount: line ? line.counted : null,
      lastCountDate: count ? count.date : '',
      pendingDifference: pending,
      livePhysical: false
    }
  })
}

export function alertsFor(state) {
  const alerts = []
  const today = state.clock
  for (const sale of state.sales) {
    if (sale.cancelled || sale.excluded || sale.quality !== 'verificado') continue
    if (sale.collectedCents >= sale.totalCents) continue
    if (sale.due && sale.due < today) {
      alerts.push({ audience: 'finance', tone: 'bad', title: 'Cobro vencido', detail: sale.id + ' · ' + customerName(state, sale.customerId) })
    }
  }
  for (const row of inventoryView(state)) {
    if (row.pendingDifference) alerts.push({ audience: 'ops', tone: 'warn', title: 'Diferencia de inventario', detail: row.name + ' · conteo ' + row.lastCountDate })
    const min = (state.thresholds || {})[row.id]
    if (min != null && row.available <= min && row.id.startsWith('fg:')) {
      alerts.push({ audience: 'ops', tone: 'warn', title: 'Stock bajo', detail: row.name })
    }
  }
  const fund = bagFund(state, monthOf(today))
  if (fund.pending > 0) alerts.push({ audience: 'finance', tone: 'warn', title: 'Reserva de bolsas pendiente', detail: formatMXN(fund.pending) })
  const openPo = state.purchaseOrders.filter(p => p.statusOp !== 'recibido' && p.statusOp !== 'cancelado')
  if (openPo.length) alerts.push({ audience: 'ops', tone: 'warn', title: 'Pedido a proveedor pendiente', detail: openPo[0].number })
  for (const asset of state.assets) {
    if (asset.nextService && asset.nextService <= addDays(today, 7)) {
      alerts.push({ audience: 'ops', tone: 'warn', title: 'Mantenimiento próximo', detail: asset.name })
    }
  }
  for (const s of state.sanitary) {
    if (s.outOfSpec && s.status !== 'aprobado') alerts.push({ audience: 'ops', tone: 'bad', title: 'Resultado sanitario fuera de especificación', detail: s.name })
    if (s.nextDue) {
      const days = Math.round((new Date(s.nextDue + 'T00:00:00Z') - new Date(today + 'T00:00:00Z')) / 86400000)
      if ([30, 15, 7, 1, 0].includes(days) || days < 0) {
        alerts.push({ audience: 'ops', tone: days < 0 ? 'bad' : 'warn', title: days < 0 ? 'Obligación sanitaria vencida' : 'Obligación sanitaria próxima', detail: s.name })
      }
    }
  }
  const month = monthOf(today)
  if (!(state.closes || []).some(c => c.month === month && c.status === 'cerrado')) {
    alerts.push({ audience: 'finance', tone: 'warn', title: 'Cierre mensual pendiente', detail: month })
  }
  return alerts
}

export function customerName(state, id) {
  const c = state.customers.find(x => x.id === id)
  return c ? c.name : id
}

export function branchName(state, id) {
  const b = state.branches.find(x => x.id === id)
  return b ? b.name : ''
}

export function series(state) {
  const month = activeMonth(state)
  const map = {}
  for (const entry of state.journal) {
    if (monthOf(entry.date) !== month) continue
    const bucket = map[entry.date] || (map[entry.date] = { date: entry.date, sales: 0, collected: 0 })
    for (const line of entry.lines) {
      if (line.accountId === 'revenue') bucket.sales += line.credit - line.debit
      if (entry.kind === 'cobro' && line.debit > 0) bucket.collected += line.debit
    }
  }
  return Object.keys(map).sort().map(date => map[date]).filter(row => row.sales || row.collected)
}

export function tasksFor(state, profile) {
  const role = profile === 'operator' ? 'Operación' : profile === 'supervisor' ? 'Supervisión' : 'Administración'
  return state.tasks.filter(t => {
    if (profile === 'admin') return true
    if (t.assignee === 'Todos') return true
    return t.assignee.indexOf(role) >= 0
  })
}

export function myDay(state) {
  const mine = tasksFor(state, state.profile)
  const today = state.clock
  return {
    today: mine.filter(t => t.due === today && t.status !== 'aprobado' && t.status !== 'realizado'),
    overdue: mine.filter(t => t.due < today && (t.status === 'pendiente' || t.status === 'vencido')),
    upcoming: mine.filter(t => t.due > today && t.status === 'pendiente').slice(0, 6),
    done: mine.filter(t => t.status === 'realizado' || t.status === 'aprobado' || t.status === 'pendiente_validacion').length,
    total: mine.length
  }
}

export function profitability(state, month) {
  const figs = periodFigures(state, month)
  const runs = state.productions.filter(p => inMonth(p.date, month))
  const produced = runs.reduce((s, p) => s + p.qty, 0)
  const producedValue = runs.reduce((s, p) => s + (p.goodValueCents == null ? p.valueCents : p.goodValueCents), 0)
  const mix = originMix(state, month)
  const soldUnits = mix.ownQty + mix.extQty
  const sold = deliveredBags(state, month)
  const missing = []
  if (!produced) missing.push('unidades producidas')
  if (!state.utilities || state.utilities.kwh == null) missing.push('consumo eléctrico')
  if (!state.utilities || state.utilities.water == null) missing.push('consumo de agua')
  return {
    produced,
    sold,
    producedValue,
    packPerBag: produced ? Math.round(producedValue / produced) : null,
    avgPrice: soldUnits ? Math.round(figs.sales / soldUnits) : null,
    marginPerBag: soldUnits ? Math.round((figs.sales - figs.cogs) / soldUnits) : null,
    cogs: figs.cogs,
    operating: figs.operating,
    missing,
    definitive: false,
    externalQty: mix.extQty,
    externalCost: mix.externalUnit,
    boughtQty: mix.boughtQty,
    gross: figs.sales - figs.cogs,
    marginPct: figs.sales ? Math.round((figs.operating * 10000) / figs.sales) / 100 : null,
    note: 'El empaque por bolsa no es el costo total. Luz, agua y mano de obra no están medidas: el costo de producción se muestra como parcial.'
  }
}

export function accountFlow(state, accountId, month) {
  let opening = 0
  let inn = 0
  let out = 0
  let transfersIn = 0
  let transfersOut = 0
  let yieldIn = 0
  for (const entry of state.journal) {
    const when = monthOf(entry.date)
    for (const line of entry.lines) {
      if (line.accountId !== accountId) continue
      const delta = line.debit - line.credit
      if (when < month) opening += delta
      else if (when === month) {
        if (entry.kind === 'traspaso') {
          if (delta > 0) transfersIn += delta
          else transfersOut += -delta
        } else if (entry.kind === 'rendimiento' && delta > 0) yieldIn += delta
        else if (delta > 0) inn += delta
        else out += -delta
      }
    }
  }
  const expected = opening + inn - out + transfersIn - transfersOut + yieldIn
  const recon = (state.reconciliations || []).filter(r => r.accountId === accountId && monthOf(r.date) === month)
  const last = recon.length ? recon[recon.length - 1] : null
  return {
    opening, inn, out, transfersIn, transfersOut, yieldIn, expected,
    reconciled: last ? last.declaredCents : null,
    difference: last ? last.difference : null,
    reconStatus: last ? last.status : ''
  }
}

export function yieldEstimate(state, accountId, month) {
  const rates = (state.yieldRates || []).filter(r => r.accountId === accountId && r.from <= month + '-31')
  const rate = rates.length ? rates[rates.length - 1] : null
  const flow = accountFlow(state, accountId, month)
  if (!rate) return { annualBps: null, monthly: null, received: flow.yieldIn }
  const monthly = divRound(flow.opening * rate.annualBps, 120000)
  return { annualBps: rate.annualBps, monthly, received: flow.yieldIn, from: rate.from, note: rate.note || '' }
}

function divRound(numerator, denominator) {
  const neg = numerator < 0
  const n = Math.abs(numerator)
  const q = Math.floor(n / denominator)
  const r = n % denominator
  const rounded = q + (r * 2 >= denominator ? 1 : 0)
  return neg ? -rounded : rounded
}

export function originMix(state, month) {
  let ownQty = 0
  let extQty = 0
  let ownSales = 0
  let extSales = 0
  let extCogs = 0
  for (const sale of state.sales) {
    if (sale.cancelled || sale.donation || monthOf(sale.date) !== month) continue
    if (sale.origin === 'externa') {
      extQty += sale.qty
      extSales += sale.totalCents
      extCogs += sale.cogsCents || 0
    } else {
      ownQty += sale.qty
      ownSales += sale.totalCents
    }
  }
  const produced = state.productions.filter(p => monthOf(p.date) === month).reduce((n, p) => n + p.qty, 0)
  const bought = state.purchaseOrders.filter(p => monthOf(p.date) === month && String(p.itemId).indexOf('-ext') >= 0)
  const boughtQty = bought.reduce((n, p) => n + p.receivedQty, 0)
  const boughtCost = bought.reduce((n, p) => n + p.receivedQty * p.unitCents, 0)
  return {
    produced, ownQty, extQty, ownSales, extSales, extCogs, boughtQty,
    externalUnit: boughtQty ? Math.round(boughtCost / boughtQty) : null
  }
}

function taskDone(task) {
  return task.status === 'realizado' || task.status === 'aprobado' || task.status === 'pendiente_validacion'
}

export function journey(state) {
  const mine = tasksFor(state, state.profile)
  const today = state.clock
  const groups = JOURNEY_GROUPS.map(name => ({ name, tasks: [] }))
  const index = Object.fromEntries(groups.map(group => [group.name, group]))
  for (const task of mine) {
    const name = groupFor(task.name) || task.group
    const bucket = index[name]
    if (bucket) bucket.tasks.push(task)
  }
  const rank = task => {
    if (!taskDone(task) && task.due < today) return 0
    if (!taskDone(task) && task.due === today) return 1
    if (!taskDone(task)) return 2
    return 3
  }
  for (const group of groups) {
    group.tasks.sort((a, b) => rank(a) - rank(b) || String(a.due).localeCompare(String(b.due)) || a.name.localeCompare(b.name))
    const focus = group.tasks.filter(task => task.due <= today)
    group.focus = focus
    group.later = group.tasks.length - focus.length
    group.done = focus.filter(taskDone).length
    group.total = focus.length
    group.open = focus.some(task => rank(task) < 2)
  }
  const visible = groups.filter(group => group.tasks.length > 0)
  visible.sort((a, b) => Number(b.open) - Number(a.open) || b.total - a.total)
  const focusAll = visible.flatMap(group => group.focus)
  return {
    done: focusAll.filter(taskDone).length,
    total: focusAll.length,
    groups: visible
  }
}

export function indicatorDetail(state, key) {
  const month = activeMonth(state)
  const figs = periodFigures(state, month)
  const position = moneyPosition(state)
  const fund = bagFund(state, month)
  const verified = state.sales.filter(s => inMonth(s.date, month) && !s.cancelled && !s.excluded && s.quality === 'verificado')
  if (key === 'ventas') {
    return {
      title: 'Ventas generadas',
      formula: 'Suma del ingreso devengado de los folios verificados del mes. No es el dinero que ya entró.',
      rows: verified.map(s => ({
        date: s.date,
        text: s.id + ' · ' + customerName(state, s.customerId) + ' · ' + s.qty + ' × ' + formatMXN(s.priceCents),
        cents: s.totalCents
      })),
      notes: state.sales.filter(s => inMonth(s.date, month) && (s.cancelled || s.excluded || s.quality !== 'verificado'))
        .map(s => s.id + ' no entra a la cifra: ' + (s.cancelled ? 'cancelado' : s.quality) + '.'),
      totalLabel: 'Ventas generadas',
      total: figs.sales
    }
  }
  if (key === 'cobros') {
    return {
      title: 'Dinero cobrado',
      formula: 'Suma de los cobros con fecha de este mes, aunque la venta sea de otro día.',
      rows: state.collections.filter(c => inMonth(c.date, month)).map(c => ({
        date: c.date,
        text: c.id + ' · ' + customerName(state, c.customerId) + ' · ' + c.method + ' · ' +
          (accountById(c.accountId)?.name || c.accountId) +
          (c.reference ? ' · ' + c.reference : '') +
          ' · ' + c.applications.map(a => a.saleId).join(', '),
        cents: c.cents
      })),
      notes: [],
      totalLabel: 'Dinero cobrado',
      total: figs.collected
    }
  }
  if (key === 'gastos') {
    const rows = state.expenses.filter(e => inMonth(e.date, month)).map(e => ({
      date: e.date,
      text: e.id + ' · ' + e.concept,
      cents: e.cents
    }))
    for (const entry of state.journal) {
      if (!inMonth(entry.date, month) || entry.kind !== 'merma') continue
      for (const line of entry.lines) {
        if (line.accountId === 'expense_op' && line.debit) rows.push({ date: entry.date, text: entry.memo, cents: line.debit })
      }
    }
    return {
      title: 'Gastos del mes',
      formula: 'Gastos del periodo. La electricidad no se reparte por bolsa. El empaque vendido es costo de ventas, no este rubro.',
      rows,
      notes: ['La luz permanece aquí completa. No hay kWh para asignarla a la producción.'],
      totalLabel: 'Gastos del mes',
      total: figs.opExpense
    }
  }
  if (key === 'produccion') {
    const rows = state.productions.filter(p => inMonth(p.date, month)).map(p => ({
      date: p.date,
      text: p.id + ' · ' + p.qty + ' bolsas terminadas' + (p.damaged ? ' · ' + p.damaged + ' dañadas' : ''),
      cents: p.goodValueCents == null ? p.valueCents : p.goodValueCents
    }))
    return {
      title: 'Costo de producción',
      formula: 'Empaque que pasa al hielo terminado, al costo histórico. No es el costo de ventas ni usa los $1.65 de reposición. La luz y el agua no entran.',
      rows,
      notes: [
        'Costo de ventas del mes, solo lo entregado: ' + formatMXN(figs.cogs) + '.',
        'Empaque que sigue en inventario de producto terminado no se resta del resultado.'
      ],
      totalLabel: 'Empaque cargado a producción',
      total: rows.reduce((n, row) => n + row.cents, 0)
    }
  }
  if (key === 'rentabilidad') {
    return {
      title: 'Resultado operativo',
      formula: 'Ventas − gastos del mes − costo de ventas − merma de empaque en producción. La depreciación no se resta. El empaque que sigue en inventario tampoco.',
      rows: [
        { date: month, text: 'Ventas generadas', cents: figs.sales },
        { date: month, text: 'Menos gastos del mes', cents: -figs.opExpense },
        { date: month, text: 'Menos costo de ventas', cents: -figs.cogs },
        { date: month, text: 'Menos merma de empaque al producir', cents: -figs.packLoss },
        { date: month, text: 'Depreciación del mes, mostrada y no restada', cents: figs.depreciation }
      ],
      notes: [
        'Ventas menos gastos del mes da ' + formatMXN(figs.sales - figs.opExpense) + '.',
        'El costo de ventas es ' + formatMXN(figs.cogs) + '. No es todo el empaque producido.'
      ],
      totalLabel: 'Resultado operativo',
      total: figs.operating
    }
  }
  if (key === 'cxc') {
    const open = state.sales.filter(s => !s.cancelled && !s.excluded && s.quality === 'verificado' && s.collectedCents < s.totalCents)
    return {
      title: 'Cuentas por cobrar',
      formula: 'Saldo de folios verificados. Es lo vendido que todavía no se ha cobrado, no solo lo de este mes.',
      rows: open.map(s => ({
        date: s.date,
        text: s.id + ' · ' + customerName(state, s.customerId) + ' · vendido ' + formatMXN(s.totalCents) + ' · cobrado ' + formatMXN(s.collectedCents),
        cents: s.totalCents - s.collectedCents
      })),
      notes: state.sales.filter(s => s.excluded || s.quality !== 'verificado').map(s => s.id + ' no entra: ' + s.quality + '.'),
      totalLabel: 'Cuentas por cobrar',
      total: open.reduce((n, s) => n + s.totalCents - s.collectedCents, 0)
    }
  }
  if (key === 'bolsas') {
    const rows = []
    for (const entry of state.journal) {
      if (!inMonth(entry.date, month) || entry.kind !== 'traspaso') continue
      for (const line of entry.lines) {
        if (line.accountId === 'cash_bags' && line.debit > 0) {
          rows.push({ date: entry.date, text: entry.memo || 'Aportación al fondo', cents: line.debit })
        }
      }
    }
    return {
      title: 'Fondo de bolsas',
      formula: 'Reserva del mes = bolsas entregadas × $1.65. El saldo físico ya está dentro de la tesorería y no se suma otra vez.',
      rows,
      notes: [
        'Aportado en el mes: ' + formatMXN(fund.constituted) + '.',
        'Pendiente de apartar: ' + formatMXN(fund.pending) + '.',
        'Saldo físico del fondo: ' + formatMXN(fund.balance) + '.',
        fund.historicalNote
      ],
      totalLabel: 'Reserva requerida del mes',
      total: fund.required
    }
  }
  if (key === 'tesoreria') {
    return {
      title: 'Tesorería',
      formula: 'Disponible consolidado = suma de las cuentas de dinero, una sola vez. Los apartados ya van dentro de esa suma.',
      rows: position.accounts.map(a => ({
        date: state.clock,
        text: a.name + (a.reserve ? ' · apartado' : ''),
        cents: a.cents
      })),
      notes: [
        'Apartado, ya incluido: ' + formatMXN(position.reserved) + '.',
        'Libre: ' + formatMXN(position.free) + '.'
      ],
      totalLabel: 'Disponible consolidado',
      total: position.consolidated
    }
  }
  return null
}

export function activeMonth(state) {
  return state.viewMonth || monthOf(state.clock)
}

export function availableMonths(state) {
  const set = new Set([monthOf(state.clock)])
  for (const entry of state.journal) set.add(monthOf(entry.date))
  return [...set].filter(Boolean).sort()
}

export function viewModel(state) {
  const month = activeMonth(state)
  const figs = periodFigures(state, month)
  const money = moneyPosition(state)
  const alerts = alertsFor(state).filter(a => {
    if (state.profile === 'operator') return a.audience === 'ops'
    if (state.profile === 'supervisor') return a.audience !== 'finance' || a.title.indexOf('Cobro') >= 0 || a.title.indexOf('Reserva') >= 0
    return true
  })
  const base = {
    month,
    figs,
    money: state.profile === 'operator' ? null : money,
    alerts,
    inventory: inventoryView(state),
    bag: state.profile === 'operator' ? null : bagFund(state, month),
    myDay: myDay(state),
    sales: state.sales,
    trial: trialTotals(state),
    profit: state.profile === 'admin' ? profitability(state, month) : null
  }
  return base
}

export function reportCsv(state) {
  const month = activeMonth(state)
  const figs = periodFigures(state, month)
  const money = moneyPosition(state)
  const lines = [
    ['Reporte', 'Hielitos AHH!! Business Control 2.0 DEMO'],
    ['Mes', month],
    ['Ventas generadas', (figs.sales / 100).toFixed(2)],
    ['Cobrado', (figs.collected / 100).toFixed(2)],
    ['Gastos operativos', (figs.opExpense / 100).toFixed(2)],
    ['Empaque consumido', (figs.pack / 100).toFixed(2)],
    ['Resultado operativo', (figs.operating / 100).toFixed(2)],
    ['Disponible consolidado', (money.consolidated / 100).toFixed(2)],
    ['Cuentas por cobrar', (rawNet(state, 'cxc') / 100).toFixed(2)],
    [],
    ['Folio', 'Fecha', 'Cliente', 'Total', 'Cobrado', 'Saldo', 'Estatus pago']
  ]
  for (const sale of state.sales) {
    if (sale.cancelled || sale.excluded) continue
    lines.push([
      sale.id, sale.date, customerName(state, sale.customerId),
      (sale.totalCents / 100).toFixed(2),
      (sale.collectedCents / 100).toFixed(2),
      ((sale.totalCents - sale.collectedCents) / 100).toFixed(2),
      sale.payStatus
    ])
  }
  const debt = state.sales.filter(s => !s.cancelled).reduce((s, x) => s + (x.totalCents - x.collectedCents), 0)
  lines.push(['TOTAL SALDO', '', '', '', '', (debt / 100).toFixed(2), ''])
  return lines.map(row => row.map(cell => '"' + String(cell ?? '').replace(/"/g, '""') + '"').join(',')).join('\n')
}
