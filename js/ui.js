import { formatMXN } from './engine/money.js'
import { ACCOUNTS } from './engine/ledger.js'
import { monthOf } from './engine/periods.js'
import { accountFlow, availableMonths, bagFund, branchName, customerName, indicatorDetail, journey, originMix, periodFigures, profitability, salesSummary, series, viewModel, yieldEstimate } from './engine/selectors.js?v=27'
import { HINTS, compareMonths, monthStatement } from './engine/statements.js?v=27'
import { reviewClose, snapshotOf } from './engine/ops.js'
import { canOpen, navItems } from './nav.js?v=23'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MONTH_FULL = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

function icon(name) {
  const paths = {
    home: '<path d="M4 10.5 12 4l8 6.5"/><path d="M7 10v9h10v-9"/>',
    bag: '<path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><path d="M16 15h2"/>',
    box: '<path d="M3 8l9-4 9 4-9 4-9-4z"/><path d="M3 8v8l9 4 9-4V8"/><path d="M12 12v8"/>',
    more: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
    user: '<circle cx="12" cy="8" r="3"/><path d="M5 19c1.5-3 4-4.5 7-4.5S17.5 16 19 19"/>'
  }
  return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || '') + '</svg>'
}

function monthLabel(key) {
  const parts = String(key || '').split('-')
  const name = MONTH_FULL[Number(parts[1]) - 1] || key
  return name + ' ' + (parts[0] || '')
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}

function shortDate(iso) {
  if (!iso) return ''
  const parts = iso.split('-')
  return Number(parts[2]) + ' ' + MONTHS[Number(parts[1]) - 1]
}

function money(cents) {
  return esc(formatMXN(cents || 0))
}

function routeParts() {
  const raw = (location.hash || '#/inicio').replace(/^#/, '')
  return raw.split('/').filter(Boolean)
}

function pageHead(title, text) {
  return '<h1>' + esc(title) + '</h1>' + (text ? '<p class="lead">' + esc(text) + '</p>' : '')
}

function tag(text, tone) {
  return '<span class="tag ' + (tone || '') + '">' + esc(text) + '</span>'
}

function chart(state) {
  const rows = series(state)
  if (!rows.length) return '<p class="muted">No hay ventas ni cobros en este periodo.</p>'
  const max = Math.max(1, ...rows.map(r => Math.max(r.sales, r.collected)))
  const w = 320
  const h = 120
  const step = w / rows.length
  const bars = rows.map((r, i) => {
    const hs = Math.round((r.sales / max) * (h - 16))
    const hc = Math.round((r.collected / max) * (h - 16))
    const x = i * step
    return '<rect x="' + (x + 2) + '" y="' + (h - hs) + '" width="' + (step / 2 - 3) + '" height="' + hs + '" fill="#003882"></rect>' +
      '<rect x="' + (x + step / 2) + '" y="' + (h - hc) + '" width="' + (step / 2 - 3) + '" height="' + hc + '" fill="#7fd2e0"></rect>'
  }).join('')
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Ventas y cobros del periodo">' + bars + '</svg>' +
    '<p class="muted">Azul: ventas. Hielo: cobros. Solo días con movimiento.</p>'
}

function home(state, vm) {
  if (!state.source) return pageHead('Inicio', 'Noviembre 2026') + importPanel()
  if (state.profile === 'operator') return myDay(state)
  const f = vm.figs
  const p = vm.profit
  const months = availableMonths(state).map(key =>
    '<option value="' + esc(key) + '"' + (key === vm.month ? ' selected' : '') + '>' + esc(monthLabel(key)) + '</option>'
  ).join('')
  const closed = (state.closes || []).find(c => c.month === vm.month && c.status === 'cerrado')
  const cxc = closed
    ? (closed.ar || []).reduce((n, row) => n + row.debt, 0)
    : state.sales.filter(s => !s.cancelled && !s.excluded && !s.donation && s.quality === 'verificado')
      .reduce((n, s) => n + (s.totalCents - s.collectedCents), 0)
  const cubo = vm.inventory.find(row => row.id === 'fg:cubo')
  const pendingTasks = state.tasks.filter(t => (t.status === 'pendiente' || t.status === 'vencido') && t.due <= state.clock).length
  const recon = (state.reconciliations || []).some(r => String(r.date || '').slice(0, 7) === vm.month)
  const alerts = vm.alerts.slice(0, 5).map(a =>
    '<a class="item alert ' + esc(a.tone) + '" href="' + (a.audience === 'finance' ? '#/finanzas' : '#/operaciones') + '"><b>' + esc(a.title) + '</b><span>' + esc(a.detail) + '</span></a>'
  )
  if (pendingTasks) alerts.push('<a class="item alert warn" href="#/operaciones/tareas"><b>Actividades pendientes</b><span>' + pendingTasks + ' vencidas o de hoy</span></a>')
  if (!recon) alerts.push('<a class="item alert warn" href="#/finanzas"><b>Conciliación sin registrar</b><span>' + esc(monthLabel(vm.month)) + '. No hay saldo declarado.</span></a>')
  const cutCash = closed ? ACCOUNTS.filter(a => a.physical).reduce((n, a) => n + (closed.balances[a.id] || 0), 0) : null
  const privateCopy = state.source && state.source.kind === 'v7-local'
  const hero = vm.money
    ? '<a class="hero" href="#/finanzas/tesoreria"><span>' + (privateCopy ? 'Dinero reconstruido' : 'Disponible hoy') + '</span><strong>' + money(vm.money.consolidated) + '</strong><em>' + (privateCopy ? 'Sale de los movimientos importados. No es el efectivo contado.' : (closed ? 'Al cierre de ' + monthLabel(vm.month) + ' había ' + money(cutCash) : 'Ver cuentas y apartados')) + '</em></a>'
    : ''
  const metric = (href, label, value) => '<a class="metric" href="' + href + '"><span>' + esc(label) + '</span><b>' + value + '</b></a>'
  const unit = (value) => value == null ? 'No disponible' : money(value)
  return '<label class="period">Periodo<select id="period">' + months + '</select></label>' +
    hero +
    '<div class="metrics">' +
    metric('#/ventas', 'Ventas generadas', money(f.sales)) +
    metric('#/ventas', 'Cobros del periodo', money(f.collected)) +
    metric('#/ventas', closed ? 'Por cobrar al corte' : 'Cuentas por cobrar', money(cxc)) +
    metric('#/finanzas/gastos', 'Gastos del mes', money(f.opExpense)) +
    metric('#/finanzas/tesoreria', 'Dinero libre', money(vm.money.free)) +
    metric('#/finanzas/tesoreria', 'Reservado', money(vm.money.reserved)) +
    '</div>' +
    (privateCopy ? '<p class="muted">Ventas: lo vendido en el mes, aunque no se haya cobrado. Cobros: dinero que entró en el mes. Por cobrar: lo que aún deben. Gastos: no incluyen el hielo comprado ni las bolsas que quedaron en inventario. El resultado completo está en Finanzas.</p>' : '') +
    (p ? '<section class="card"><h2>Rentabilidad</h2><div class="metrics">' +
      metric('#/finanzas/desglose/rentabilidad', 'Resultado operativo', money(p.operating)) +
      metric('#/finanzas/rentabilidad', 'Empaque por bolsa', unit(p.packPerBag)) +
      metric('#/finanzas/rentabilidad', 'Margen bruto por bolsa', unit(p.marginPerBag)) +
      metric('#/finanzas/rentabilidad', 'Margen bruto', money(p.gross)) +
      metric('#/finanzas/rentabilidad', 'Hielo comprado', p.externalCost == null ? 'Sin compras' : money(p.externalCost)) +
      '</div><p class="muted">' + esc(p.note) + '</p>' + chart(state) + '</section>' : '') +
    '<section class="card"><h2>Control operativo</h2><div class="metrics">' +
    '<a class="metric" href="#/operaciones/conteo"><span>Inventario disponible</span><b>' + (cubo ? cubo.available + ' cubo' : '—') + '</b></a>' +
    (vm.bag ? metric('#/finanzas/desglose/bolsas', 'Fondo de bolsas', money(vm.bag.balance)) : '') +
    '</div><p class="muted">El inventario es el teórico menos lo comprometido. El último conteo no es una medición en vivo.</p></section>' +
    '<details class="block" open><summary><span>Requiere atención</span></summary><div class="stack">' + (alerts.join('') || '<p class="muted">Nada pendiente en este corte.</p>') + '</div></details>'
}

function myDay(state) {
  const day = journey(state)
  const pct = day.total ? Math.round(day.done / day.total * 100) : 0
  return pageHead('Mi jornada', 'Pendientes y vencidas primero. Un grupo completo queda cerrado.') +
    '<div class="card kpi"><span>Avance de tus actividades</span><b>' + day.done + ' de ' + day.total + '</b><div class="meter"><span style="width:' + pct + '%"></span></div></div>' +
    day.groups.map(group => groupBlock(group, state.clock)).join('') +
    '<div class="actions"><a class="btn" href="#/operaciones/producir">Registrar producción</a><a class="btn secondary" href="#/operaciones/conteo">Conteo físico</a></div>'
}

function groupBlock(group, today) {
  const pct = group.total ? Math.round(group.done / group.total * 100) : 0
  const visible = group.open ? group.focus : group.tasks
  const rows = visible.map(task => taskCard(task, today)).join('')
  const extra = group.later ? ' · ' + group.later + ' próximas' : ''
  const label = group.total ? group.done + ' de ' + group.total + extra : group.tasks.length + ' próximas'
  return '<details class="block"' + (group.open ? ' open' : '') + '><summary><span>' + esc(group.name) + '</span><small>' + esc(label) + '</small></summary>' +
    '<div class="meter"><span style="width:' + pct + '%"></span></div><div class="stack">' + rows + '</div></details>'
}

function taskCard(t, today) {
  const late = today && t.due < today && (t.status === 'pendiente' || t.status === 'vencido')
  return '<a class="item" href="#/operaciones/tareas/' + esc(t.id) + '"><div class="row"><b>' + esc(t.name) + '</b>' + tag(late ? 'vencida' : t.status, late ? 'bad' : t.status === 'pendiente' ? 'warn' : 'ok') + '</div><div class="muted">' + esc(t.frequency) + ' · vence ' + esc(shortDate(t.due)) + '</div></a>'
}

function optionList(items, selected) {
  return items.map(item => '<option value="' + esc(item.value) + '"' + (item.value === selected ? ' selected' : '') + '>' + esc(item.label) + '</option>').join('')
}

function salesPage(state) {
  const month = state.viewMonth || monthOf(state.clock)
  const sum = salesSummary(state, month)
  const filters = state.filters || {}
  const snap = snapshotOf(state, month)
  const q = (filters.q || '').toLowerCase()
  const rows = state.sales.filter(s => {
    if (s.excluded) return false
    if (monthOf(s.date) !== month) return false
    if (q && (s.id + ' ' + customerName(state, s.customerId)).toLowerCase().indexOf(q) < 0) return false
    if (filters.customer && s.customerId !== filters.customer) return false
    if (filters.branch && s.branchId !== filters.branch) return false
    if (filters.product && s.productId !== filters.product) return false
    if (filters.status && s.payStatus !== filters.status && s.delivery !== filters.status) return false
    if (filters.method) {
      const methods = state.collections.filter(c => c.applications.some(a => a.saleId === s.id)).map(c => c.method)
      if (filters.method === 'credito' && s.collectedCents > 0) return false
      if (filters.method !== 'credito' && methods.indexOf(filters.method) < 0 && !(s.donation && filters.method === 'donacion')) return false
    }
    return true
  }).slice().reverse()
  const history = rows.map(s => {
    const debt = s.totalCents - s.collectedCents
    const later = snap && (snap.ar || []).some(a => a.saleId === s.id) && debt === 0
    return '<a class="item" href="#/ventas/' + esc(s.id) + '"><div class="row"><b>' + esc(s.id) + ' · ' + esc(customerName(state, s.customerId)) + '</b>' +
      tag(s.donation ? 'donación' : s.payStatus, s.payStatus === 'pagado' || s.donation ? 'ok' : 'warn') + '</div>' +
      '<div class="muted">' + esc(shortDate(s.date)) + ' · ' + esc(branchName(state, s.branchId) || 'Sin sucursal') + ' · ' + esc(s.productId) + ' · ' + s.qty + ' · ' + money(s.totalCents) + '</div>' +
      '<div class="muted">Cobrado ' + money(s.collectedCents) + ' · Saldo ' + money(debt) + (later ? ' · cobrado después del corte' : '') + '</div></a>'
  }).join('') || '<p class="muted">No hay folios con esos filtros.</p>'
  const open = state.sales.filter(s => !s.cancelled && !s.excluded && !s.donation && s.quality === 'verificado' && s.collectedCents < s.totalCents && monthOf(s.date) <= month)
  const family = open.filter(s => (state.customers.find(c => c.id === s.customerId) || {}).group === 'familia')
  const kpi = (label, value) => '<div class="metric"><span>' + esc(label) + '</span><b>' + value + '</b></div>'
  const customers = '<option value="">Todos</option>' + state.customers.map(c => '<option value="' + esc(c.id) + '"' + (filters.customer === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('')
  const branches = '<option value="">Todas</option>' + state.branches.map(b => '<option value="' + esc(b.id) + '"' + (filters.branch === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('')
  const openOptions = open.map(s => '<option value="' + esc(s.id) + '">' + esc(s.id) + ' · ' + esc(customerName(state, s.customerId)) + ' · ' + money(s.totalCents - s.collectedCents) + '</option>').join('')
  return pageHead('Ventas', monthLabel(month)) +
    '<div class="actions"><a class="btn" href="#/ventas/nueva">Nueva venta</a><a class="btn secondary" href="#/ventas/cobro">Registrar cobro</a></div>' +
    '<details class="block" open><summary><span>Resumen del mes</span><small>' + money(sum.generated) + '</small></summary>' +
    '<div class="metrics">' +
    kpi('Ventas generadas', money(sum.generated)) +
    kpi('Bolsas vendidas', String(sum.bags)) +
    kpi('Efectivo', money(sum.cashSales)) +
    kpi('Transferencia', money(sum.transferSales)) +
    kpi('A crédito', money(sum.credit)) +
    kpi('Cobros del periodo', money(sum.collected)) +
    kpi('De meses anteriores', money(sum.prior)) +
    kpi('Súper Sánchez', money(sum.ss)) +
    kpi('Público general', money(sum.publicTransfer)) +
    kpi('Donaciones', sum.donatedBags + ' bolsas') +
    kpi('Precio promedio', sum.avg == null ? '—' : money(sum.avg)) +
    '</div></details>' +
    '<details class="block" open><summary><span>Cobranza</span><small>' + open.length + ' pendientes</small></summary>' +
    '<p class="muted">El saldo de hoy puede ser menor que el del cierre. Un cobro posterior no cambia la foto del mes.</p>' +
    (snap && snap.cut ? '<div class="item"><b>Foto del cierre</b><div class="muted">Generado ' + money(snap.cut.generated) + ' · Cobrado hasta el corte ' + money(snap.cut.collectedInMonth) + ' · Pendiente en esa fecha ' + money((snap.ar || []).reduce((n, a) => n + a.debt, 0)) + '</div></div>' : '') +
    '<div class="item"><b>Familia</b><div class="muted">' + (family.length ? family.map(s => esc(s.id) + ' · ' + money(s.totalCents - s.collectedCents)).join(' · ') : 'Sin saldo familiar') + '</div></div>' +
    '<div class="stack">' + open.slice(0, 8).map(s => '<a class="item" href="#/ventas/' + esc(s.id) + '"><b>' + esc(customerName(state, s.customerId)) + '</b><div class="muted">' + esc(s.id) + ' · venta ' + esc(shortDate(s.date)) + ' · saldo ' + money(s.totalCents - s.collectedCents) + '</div></a>').join('') + '</div></details>' +
    '<details class="block" open><summary><span>Historial</span><small>' + rows.length + '</small></summary>' +
    '<label>Folio o cliente</label><input id="flt-q" value="' + esc(filters.q || '') + '" placeholder="V-0001">' +
    '<label>Cliente</label><select id="flt-customer">' + customers + '</select>' +
    '<label>Sucursal</label><select id="flt-branch">' + branches + '</select>' +
    '<label>Producto</label><select id="flt-product"><option value="">Todos</option><option value="cubo"' + (filters.product === 'cubo' ? ' selected' : '') + '>Cubo</option><option value="cilindro"' + (filters.product === 'cilindro' ? ' selected' : '') + '>Cilindro</option></select>' +
    '<label>Método</label><select id="flt-method"><option value="">Todos</option>' + optionList([
      { value: 'efectivo', label: 'Efectivo' },
      { value: 'transferencia', label: 'Transferencia' },
      { value: 'credito', label: 'Sin cobro' },
      { value: 'donacion', label: 'Donación' }
    ], filters.method || '') + '</select>' +
    '<label>Estatus</label><select id="flt-status"><option value="">Todos</option>' + optionList([
      { value: 'pendiente', label: 'Pendiente' },
      { value: 'parcial', label: 'Parcial' },
      { value: 'pagado', label: 'Pagado' },
      { value: 'donacion', label: 'Donación' },
      { value: 'entregado', label: 'Entregado' }
    ], filters.status || '') + '</select>' +
    '<div class="stack">' + history + '</div></details>' +
    '<div class="hidden-folios" hidden>' + openOptions + '</div>'
}

function saleForm(state) {
  const cust = state.customers.map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('')
  const branches = state.branches.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join('')
  return pageHead('Nueva venta', 'Un folio, un producto. La donación no genera ingreso.') +
    '<label>Fecha</label><input id="f-date" type="date" value="' + esc(state.clock) + '">' +
    '<label>Tipo</label><select id="f-kind"><option value="venta">Venta</option><option value="donacion">Donación</option></select>' +
    '<label>Cliente</label><select id="f-customer">' + cust + '</select>' +
    '<label>Sucursal</label><select id="f-branch"><option value="">Sin sucursal</option>' + branches + '</select>' +
    '<label>Producto</label><select id="f-product"><option value="cubo">Hielo cubo</option><option value="cilindro">Hielo cilindro</option></select>' +
    '<label>Bolsas</label><input id="f-qty" type="number" min="1" value="10">' +
    '<label>Precio unitario, si vas a usar el del catálogo déjalo vacío</label><input id="f-price" inputmode="decimal" placeholder="19.00">' +
    '<label>Entregar ahora</label><select id="f-deliver"><option value="si">Sí</option><option value="no">No</option></select>' +
    '<label>Origen del hielo</label><select id="f-origin"><option value="propia">Producción propia</option><option value="externa">Comprado a un tercero</option></select>' +
    '<label>Cobrar ahora</label><select id="f-pay"><option value="no">No, queda a crédito</option><option value="efectivo">Sí, efectivo</option><option value="transferencia">Sí, transferencia</option></select>' +
    '<div class="actions"><button class="btn" type="button" data-action="sale-create">Guardar folio</button><a class="btn-ghost" href="#/ventas">Volver</a></div>'
}

function saleDetail(state, id) {
  const sale = state.sales.find(s => s.id === id)
  if (!sale) return pageHead('Folio', 'No está en el demo.')
  const cust = state.customers.find(c => c.id === sale.customerId)
  const debt = sale.totalCents - sale.collectedCents
  const ss = cust && cust.group === 'ss'
  const accounts = ACCOUNTS.filter(a => a.physical && (!ss || a.id === 'klar_ss')).map(a =>
    '<option value="' + a.id + '"' + (cust && a.id === cust.defaultAccount ? ' selected' : '') + '>' + esc(a.name) + '</option>'
  ).join('')
  const methods = ss
    ? '<option value="transferencia">Transferencia</option>'
    : '<option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option>'
  const collect = !sale.cancelled && !sale.excluded && debt > 0 && state.profile !== 'operator'
    ? '<label>Cobro de este folio</label><input id="c-date" type="date" value="' + esc(state.clock) + '">' +
      '<label>Importe</label><input id="c-amount" inputmode="decimal" value="' + (debt / 100).toFixed(2) + '">' +
      '<label>Método</label><select id="c-method">' + methods + '</select>' +
      '<label>Cuenta que recibe</label><select id="c-account">' + accounts + '</select>' +
      '<label>Referencia</label><input id="c-ref" placeholder="Folio bancario">' +
      '<button class="btn" type="button" data-action="collect-one" data-sale="' + esc(sale.id) + '">Registrar cobro</button>'
    : ''
  const stages = cust && cust.group === 'ss' && !sale.closed
    ? '<label>Etapa administrativa</label><select id="c-admin">' +
      ['pedido', 'entregado', 'docs_preparados', 'docs_presentados', 'en_pago', 'transferencia_recibida'].map(s =>
        '<option ' + (sale.admin === s ? 'selected' : '') + '>' + s + '</option>').join('') +
      '</select><button class="btn secondary" type="button" data-action="stage" data-sale="' + esc(sale.id) + '">Guardar etapa</button>'
    : ''
  const cols = state.collections.filter(c => c.applications.some(a => a.saleId === sale.id))
  const history = cols.map(c => {
    const part = c.applications.find(a => a.saleId === sale.id)
    return '<div class="item"><b>' + money(part.cents) + ' · ' + esc(c.method) + '</b><div class="muted">' + esc(shortDate(c.date)) + ' · ' + esc((ACCOUNTS.find(a => a.id === c.accountId) || {}).name || '') + (c.reference ? ' · ' + esc(c.reference) : '') + '</div></div>'
  }).join('') || '<p class="muted">Todavía no hay cobros de este folio.</p>'
  const after = (state.closes || []).filter(c => c.status === 'cerrado' && (c.ar || []).some(a => a.saleId === sale.id) && debt === 0)
  return pageHead(sale.id, customerName(state, sale.customerId) + ' · ' + (branchName(state, sale.branchId) || 'Sin sucursal')) +
    '<div class="card"><div class="row"><span>Total</span><b>' + money(sale.totalCents) + '</b></div>' +
    '<div class="row"><span>Cobrado</span><b>' + money(sale.collectedCents) + '</b></div>' +
    '<div class="row"><span>Saldo</span><b>' + money(debt) + '</b></div>' +
    '<div class="row"><span>Precio</span><b>' + money(sale.priceCents) + '</b></div>' +
    '<p>' + tag(sale.delivery) + ' ' + tag(sale.payStatus, sale.payStatus === 'pagado' || sale.donation ? 'ok' : 'warn') + ' ' + tag(sale.admin) + '</p>' +
    (sale.note ? '<p class="muted">' + esc(sale.note) + '</p>' : '') +
    (after.length ? '<p class="muted">Este folio seguía pendiente en un cierre y se cobró después. La foto de ese cierre no cambió.</p>' : '') +
    '</div><h2>Cobros</h2><div class="stack">' + history + '</div>' +
    '<div class="stack" style="margin-top:12px">' +
    (sale.delivery !== 'entregado' && !sale.cancelled ? '<button class="btn" type="button" data-action="deliver" data-sale="' + esc(sale.id) + '">Marcar entrega</button>' : '') +
    collect + stages +
    (state.profile === 'admin' && !sale.cancelled ? '<button class="btn-ghost" type="button" data-action="cancel-sale" data-sale="' + esc(sale.id) + '">Cancelar folio</button>' : '') +
    '</div>'
}

function explain(label, value, hint, body) {
  return '<details class="block"><summary><span>' + esc(label) + '</span><b>' + value + '</b></summary><p class="muted">' + esc(hint) + '</p>' + body + '</details>'
}

function financeReal(state, vm) {
  const s = monthStatement(state, vm.month)
  const link = (href, title, text) => '<a class="item" href="' + href + '"><b>' + title + '</b><div class="muted">' + text + '</div></a>'
  return pageHead('Finanzas', monthLabel(vm.month)) +
    explain('Resultado del mes', money(s.operating), HINTS.resultado, '<p class="muted">Ventas ' + money(s.sales) + ' · Gastos ' + money(s.operatingExpenses) + ' · Costo del hielo vendido ' + money(s.cogs) + '. ' + esc(s.note) + '</p>') +
    explain('Flujo del mes', money(s.cashNet), HINTS.flujo, '<p class="muted">Entró ' + money(s.collected) + ' · Se pagó ' + money(s.paid) + '.</p>') +
    explain('Resultado ajustado', money(s.adjusted), HINTS.ajustado, '<p class="muted">La reparación completa del mes es ' + money(s.repair) + '. La simulación de 12 meses carga ' + money(s.spread) + '.</p>') +
    '<div class="stack" style="margin-top:12px">' +
    link('#/finanzas/comparativo', 'Comparativo', 'Desde el primer mes del respaldo') +
    link('#/finanzas/gastos', 'Gastos', 'Del mes ' + money(s.operatingExpenses)) +
    link('#/finanzas/pendientes', 'Por revisar', s.pendingCount + ' movimientos') +
    link('#/finanzas/reparaciones', 'Reparaciones', 'Confirmado ' + money(s.repair)) +
    link('#/finanzas/tesoreria', 'Cuentas', 'Dinero reconstruido ' + money(vm.money.consolidated)) +
    '</div>'
}

function comparePage(state) {
  const rows = compareMonths(state).map(s =>
    '<details class="block"><summary><span>' + esc(monthLabel(s.month)) + '</span><b>' + money(s.operating) + '</b></summary>' +
    '<p class="muted">Ventas ' + money(s.sales) + ' · ' + s.salesQty + ' bolsas · Cobros ' + money(s.collected) + '</p>' +
    '<p class="muted">Producción ' + s.produced + ' · Hielo comprado ' + s.externalQty + ' bolsas confirmadas' +
    (s.externalQtyEstimated ? ' y ' + s.externalQtyEstimated + ' estimadas' : '') + ' · ' + money(s.externalIce) + '</p>' +
    '<p class="muted">Gastos ' + money(s.operatingExpenses) + ' · Reparación ' + money(s.repair) + ' · Ajustado ' + money(s.adjusted) + '</p>' +
    '<p class="muted">Flujo ' + money(s.cashNet) + '. ' + esc(s.note) + '</p>' +
    (reportedLine(state, s) ) +
    '</details>'
  ).join('')
  return pageHead('Comparativo', 'Cada mes usa sus propios movimientos.') + rows
}

function reportedLine(state, statement) {
  const row = (state.reportedCloses || []).find(r => r.month === statement.month)
  if (!row) return '<p class="muted">Sin cierre de Excel importado para este mes.</p>'
  const salesDiff = statement.sales - row.sales
  const expenseDiff = statement.operatingExpenses - row.expenses
  return '<p class="muted">Cierre original: ventas ' + money(row.sales) + ', cobrado ' + money(row.collected) + ', gastos ' + money(row.expenses) + ', resultado ' + money(row.result) + '.</p>' +
    '<p class="muted">Diferencia de ventas ' + money(salesDiff) + '. Diferencia de gastos ' + money(expenseDiff) + '. El cierre original resta lo cobrado, no lo vendido.</p>'
}

function pendingPage(state, vm) {
  const rows = state.expenses.filter(e => e.review === 'pendiente' && (!vm.month || e.period === vm.month || !e.period))
  const list = rows.map(e =>
    '<div class="item"><b>' + esc(e.original || e.concept) + '</b><div class="muted">' + money(e.cents) + ' · ' + esc(e.date) + '</div><div class="muted">' + esc(e.reason || '') + '</div></div>'
  ).join('') || '<p class="muted">Nada pendiente en este mes.</p>'
  return pageHead('Por revisar', 'Estas clasificaciones no se aplicaron solas.') + '<div class="stack">' + list + '</div>'
}

function repairPage(state) {
  const events = state.repairEvents || []
  if (!events.length) return pageHead('Reparaciones', 'No hay una reparación extraordinaria confirmada.')
  const body = events.map(event =>
    '<div class="item"><b>' + esc(event.equipment) + ' · ' + esc(monthLabel(event.month)) + '</b>' +
    '<div class="muted">Confirmado ' + money(event.confirmedCents) + ' · Por confirmar ' + money(event.pendingCents) + '</div>' +
    '<div class="muted">Simulación de ' + event.spreadMonths + ' meses. No cambia la fecha en que salió el dinero.</div></div>'
  ).join('')
  return pageHead('Reparaciones', 'Lo confirmado se ve aparte de los gastos del mes.') + '<div class="stack">' + body + '</div>'
}

function finance(state, vm) {
  if (state.source && state.source.kind === 'v7-local') return financeReal(state, vm)
  if (!vm.money) return pageHead('Finanzas', 'Esta vista no muestra importes.')
  const link = (href, title, text) => '<a class="item" href="' + href + '"><b>' + title + '</b><div class="muted">' + text + '</div></a>'
  const fund = bagFund(state, vm.month)
  return pageHead('Finanzas', monthLabel(vm.month)) +
    '<a class="hero" href="#/finanzas/tesoreria"><span>Disponible</span><strong>' + money(vm.money.consolidated) + '</strong><em>Efectivo y apartados Klar</em></a>' +
    '<div class="stack" style="margin-top:12px">' +
    link('#/finanzas/tesoreria', 'Tesorería', 'Libre ' + money(vm.money.free) + ' · Apartado ' + money(vm.money.reserved)) +
    link('#/finanzas/gastos', 'Gastos', 'Del mes ' + money(vm.figs.opExpense)) +
    link('#/finanzas/fondo', 'Fondo de bolsas', 'Saldo ' + money(fund.balance) + ' · Falta apartar ' + money(fund.pending)) +
    link('#/finanzas/rentabilidad', 'Rentabilidad', 'Resultado ' + money(vm.figs.operating)) +
    link('#/finanzas/conciliacion', 'Conciliación', 'Efectivo, Klar e inventario') +
    '</div>'
}

function treasuryPage(state, vm) {
  if (!vm.money) return pageHead('Tesorería', 'Sin importes en esta vista.')
  const klar = vm.money.accounts.filter(a => a.pool === 'klar')
  const cash = vm.money.accounts.filter(a => a.pool === 'efectivo')
  const line = a => {
    const flow = accountFlow(state, a.id, vm.month)
    const est = a.pool === 'klar' ? yieldEstimate(state, a.id, vm.month) : null
    return '<div class="item"><div class="row"><b>' + esc(a.name) + '</b><span>' + money(a.cents) + '</span></div>' +
      '<div class="muted">' + (a.reserve ? 'Reserva' : 'Dinero separado') + ' · Inicial ' + money(flow.opening) + ' · Entradas ' + money(flow.inn) + ' · Salidas ' + money(flow.out) + '</div>' +
      (est && est.annualBps ? '<div class="muted">Tasa ejemplo ' + (est.annualBps / 100) + '% anual · proyección del mes ' + money(est.monthly) + ' · acreditado ' + money(est.received) + '</div>' : '') +
      (flow.reconciled == null ? '' : '<div class="muted">Contado ' + money(flow.reconciled) + ' · diferencia ' + money(flow.difference) + '</div>') +
      '</div>'
  }
  return pageHead('Tesorería', 'Cada apartado es dinero separado. El total ya los incluye. La proyección de Klar no entra al saldo.') +
    '<div class="metrics"><div class="metric"><span>Disponible</span><b>' + money(vm.money.consolidated) + '</b></div><div class="metric"><span>Libre</span><b>' + money(vm.money.free) + '</b></div></div>' +
    '<h2>Efectivo</h2><div class="stack">' + cash.map(line).join('') + '</div>' +
    '<h2>Klar</h2><div class="stack">' + klar.map(line).join('') + '</div>' +
    (vm.money.accounts.some(a => a.pool === 'otro') ? '<h2>Sin apartado confirmado</h2><div class="stack">' + vm.money.accounts.filter(a => a.pool === 'otro').map(line).join('') + '</div>' : '') +
    '<div class="actions"><a class="btn" href="#/finanzas/traspaso">Mover entre cuentas</a></div>'
}

function expensesPage(state) {
  const month = state.viewMonth || monthOf(state.clock)
  const rows = state.expenses.filter(e => monthOf(e.date) === month || e.period === month)
  const ofMonth = rows.filter(e => (e.period || monthOf(e.date)) === month && (e.klass || 'operativo') === 'operativo')
  const other = rows.filter(e => e.period && e.period !== monthOf(e.date))
  const pending = rows.filter(e => e.paidCents < e.cents)
  const paid = rows.filter(e => e.paidCents >= e.cents)
  const byAccount = {}
  rows.forEach(e => (e.payments || []).forEach(p => { byAccount[p.accountId] = (byAccount[p.accountId] || 0) + p.cents }))
  const sources = Object.keys(byAccount).map(id => '<div class="item"><div class="row"><b>' + esc((ACCOUNTS.find(a => a.id === id) || {}).name || id) + '</b><span>' + money(byAccount[id]) + '</span></div></div>').join('')
  const list = rows.slice().reverse().map(e => {
    const sourcesText = (e.payments || []).map(p => (ACCOUNTS.find(a => a.id === p.accountId) || {}).name || p.accountId).join(' + ')
    return '<div class="item"><div class="row"><b>' + esc(e.concept) + '</b><span>' + money(e.cents) + '</span></div><div class="muted">' +
      esc(shortDate(e.date)) + (e.payDate ? ' · pago ' + esc(shortDate(e.payDate)) : '') + ' · periodo ' + esc(e.period || monthOf(e.date)) +
      (e.qty ? ' · ' + esc(String(e.qty)) + ' bolsas ' + (e.qtyKind === 'estimada' ? 'estimadas' : 'confirmadas') : '') +
      (e.supplier ? ' · ' + esc(e.supplier) : '') + '</div><div class="muted">' + esc(e.klass || e.category) + ' · ' + (e.invoiced ? 'Facturado' : 'Sin factura') +
      (sourcesText ? ' · ' + esc(sourcesText) : ' · pendiente de pago') + '</div></div>'
  }).join('') || '<p class="muted">No hay gastos en este periodo.</p>'
  return pageHead('Gastos', monthLabel(month)) +
    '<div class="actions"><a class="btn" href="#/finanzas/gasto">Nuevo gasto</a></div>' +
    '<div class="metrics">' +
    '<div class="metric"><span>Operativos del mes</span><b>' + money(ofMonth.reduce((n, e) => n + e.cents, 0)) + '</b></div>' +
    '<div class="metric"><span>Pagados</span><b>' + money(paid.reduce((n, e) => n + e.paidCents, 0)) + '</b></div>' +
    '<div class="metric"><span>Pendientes</span><b>' + money(pending.reduce((n, e) => n + e.cents - e.paidCents, 0)) + '</b></div>' +
    '<div class="metric"><span>De otros meses</span><b>' + money(other.reduce((n, e) => n + e.cents, 0)) + '</b></div>' +
    '</div><h2>Por fuente de pago</h2><div class="stack">' + (sources || '<p class="muted">Sin pagos.</p>') + '</div>' +
    '<h2>Historial</h2><div class="stack">' + list + '</div>'
}

function expenseForm(state) {
  const accounts = ACCOUNTS.filter(a => a.physical).map(a => '<option value="' + a.id + '">' + esc(a.name) + '</option>').join('')
  return pageHead('Nuevo gasto', 'Si indicas pagos, tienen que sumar el total.') +
    '<label>Fecha del gasto</label><input id="g-date" type="date" value="' + esc(state.clock) + '">' +
    '<label>Fecha del pago</label><input id="g-pay" type="date" value="' + esc(state.clock) + '">' +
    '<label>Periodo al que corresponde</label><input id="g-period" type="month" value="' + esc(monthOf(state.clock)) + '">' +
    '<label>Proveedor</label><input id="g-supplier" placeholder="Nombre">' +
    '<label>Concepto</label><input id="g-concept" placeholder="Electricidad">' +
    '<label>Qué es</label><select id="g-klass"><option value="operativo">Gasto del mes</option><option value="inventario">Compra de hielo</option><option value="empaque">Compra de bolsas vacías</option><option value="reparacion">Reparación extraordinaria</option><option value="activo">Anticipo o equipo</option><option value="financiamiento">Mensualidad de un crédito</option></select>' +
    '<label>Bolsas, si es una compra</label><input id="g-qty" type="number" placeholder="Solo si compraste hielo o bolsas">' +
    '<label>Importe total</label><input id="g-total" inputmode="decimal" placeholder="420.00">' +
    '<label>Facturado</label><select id="g-invoice"><option value="no">No</option><option value="si">Sí</option></select>' +
    '<label>Comentario</label><input id="g-note" placeholder="Opcional">' +
    '<label>Primera cuenta</label><select id="g-a1">' + accounts + '</select>' +
    '<label>Importe</label><input id="g-c1" inputmode="decimal">' +
    '<label>Segunda cuenta</label><select id="g-a2"><option value="">Ninguna</option>' + accounts + '</select>' +
    '<label>Importe</label><input id="g-c2" inputmode="decimal" placeholder="0">' +
    '<label>Tercera cuenta</label><select id="g-a3"><option value="">Ninguna</option>' + accounts + '</select>' +
    '<label>Importe</label><input id="g-c3" inputmode="decimal" placeholder="0">' +
    '<div class="actions"><button class="btn" type="button" data-action="expense">Guardar gasto</button></div>'
}

function transferForm() {
  const accounts = ACCOUNTS.filter(a => a.physical).map(a => '<option value="' + a.id + '">' + esc(a.name) + '</option>').join('')
  return pageHead('Traspaso', 'Mueve dinero entre cuentas propias.') +
    '<label>Fecha</label><input id="t-date" type="date">' +
    '<label>Desde</label><select id="t-from">' + accounts + '</select>' +
    '<label>Hacia</label><select id="t-to">' + accounts + '</select>' +
    '<label>Importe</label><input id="t-amount" inputmode="decimal">' +
    '<div class="actions"><button class="btn" type="button" data-action="transfer">Transferir</button></div>'
}

function fundForm(state) {
  const fund = bagFund(state, monthOf(state.clock))
  const line = (label, value) => '<div class="row"><span>' + label + '</span><b>' + value + '</b></div>'
  return pageHead('Fondo de bolsas', 'Es una reserva de dinero. No es un gasto.') +
    '<div class="card">' +
    line('Bolsas vendidas', String(fund.sold)) +
    line('Costo de reposición', money(fund.costCents)) +
    line('Reserva requerida', money(fund.required)) +
    line('Apartado en el mes', money(fund.constituted)) +
    line('Diferencia pendiente', money(fund.pending)) +
    line('Saldo del fondo', money(fund.balance)) +
    line('Anticipos abiertos', money(fund.advances)) +
    line('Bolsas recibidas en pedidos del mes', String(fund.received)) +
    '</div><p class="muted">' + esc(fund.historicalNote) + '</p>' +
    '<label>Importe que se aparta en efectivo</label><input id="b-amount" inputmode="decimal" placeholder="1000.00">' +
    '<div class="actions"><button class="btn" type="button" data-action="bag-fund">Apartar</button><a class="btn secondary" href="#/operaciones/pedido">Pedidos</a></div>'
}

function closePage(state) {
  const month = monthOf(state.clock)
  const review = reviewClose(state, month)
  const snap = snapshotOf(state, '2026-10')
  const sum = salesSummary(state, month)
  const fund = bagFund(state, month)
  const steps = [
    ['Ventas y entregas', money(sum.generated) + ' · ' + sum.bags + ' bolsas'],
    ['Efectivo', 'Se compara el saldo de caja con el conteo. Una diferencia no se borra sola.'],
    ['Transferencias del público', money(sum.publicTransfer)],
    ['Súper Sánchez', money(sum.ss) + ' por transferencia a su apartado'],
    ['Cuentas por cobrar', money(sum.credit) + ' de las ventas de este mes'],
    ['Gastos', 'Revisa periodo, fuente y que los pagos sumen el total'],
    ['Apartados Klar', 'Súper Sánchez, mes corriente y remanentes van separados'],
    ['Efectivo acumulado', 'La bolsa física se cuenta. El sistema muestra la diferencia.'],
    ['Fondo de bolsas', 'Falta apartar ' + money(fund.pending)],
    ['Inventario físico', review.blockers.some(b => b.indexOf('inventario') >= 0) ? 'Hay diferencia pendiente' : 'Sin diferencia abierta de este mes'],
    ['Resultado', money(periodFigures(state, month).operating)],
    ['Reportes', 'Excel de Ventas, Gastos y Resumen']
  ]
  const body = steps.map((step, i) => '<div class="item"><b>' + (i + 1) + '. ' + step[0] + '</b><div class="muted">' + esc(step[1]) + '</div></div>').join('')
  const blockers = review.blockers.map(b => '<div class="item alert warn"><b>Diferencia abierta</b><div class="muted">' + esc(b) + '</div></div>').join('')
  const photo = snap && snap.cut
    ? '<div class="card"><b>Foto de octubre</b><p class="muted">Al corte: ventas ' + money(snap.cut.generated) + ' y cobros ' + money(snap.cut.collectedInMonth) + '. Lo cobrado en noviembre no modifica esa foto.</p></div>'
    : ''
  return pageHead('Cierre de ' + monthLabel(month), 'Doce pasos. Una diferencia crítica sigue visible.') +
    photo + blockers + '<div class="stack">' + body + '</div>' +
    '<p class="muted">Los cortes reales de agosto, septiembre y octubre siguen pendientes. Este demo no los carga ni los corrige.</p>' +
    '<div class="actions">' +
    (review.ok ? '<button class="btn" type="button" data-action="close-month">Cerrar noviembre</button>' : '<button class="btn secondary" type="button" data-action="fix-count">Registrar ajuste de inventario</button>') +
    '<button class="btn secondary" type="button" data-action="excel">Descargar Excel</button></div>'
}

function profitPage(state, vm) {
  const p = vm.profit
  if (!p) return pageHead('Rentabilidad', 'Disponible para administración.')
  const f = vm.figs
  const row = (label, value, note) => '<div class="item"><div class="row"><b>' + label + '</b><span>' + value + '</span></div>' + (note ? '<div class="muted">' + note + '</div>' : '') + '</div>'
  return pageHead('Rentabilidad', monthLabel(vm.month)) +
    '<div class="stack">' +
    row('Ventas', money(f.sales), '') +
    row('Costo de empaque en lo vendido', money(f.cogs), 'Solo el hielo ya entregado') +
    row('Margen bruto', money(f.sales - f.cogs), 'Ventas menos ese empaque') +
    row('Gastos operativos', money(f.opExpense), 'Luz y agua siguen aquí: no hay medición por bolsa') +
    row('Costos productivos asignados', money(f.prod || 0), f.prod ? '' : 'Estimado pendiente. No se inventa un costo por bolsa.') +
    row('Resultado operativo', money(f.operating), f.sales ? 'Margen operativo ' + (p.marginPct == null ? '—' : p.marginPct + '%') : '') +
    row('Rendimientos acreditados', money(f.financial || 0), 'Solo lo que ya entró a la cuenta. La proyección no se suma.') +
    row('Después de rendimientos', money(f.afterFinancial || f.operating), '') +
    row('Costo de hielo comprado', p.externalCost == null ? 'Sin compras en el periodo' : money(p.externalCost) + ' por bolsa', 'Se reconoce al vender. No vuelve a ser gasto operativo.') +
    row('Empaque por bolsa producida', p.packPerBag == null ? '—' : money(p.packPerBag), 'No es la utilidad de la bolsa') +
    row('Depreciación', money(f.depreciation), 'Se muestra y no se resta otra vez') +
    '</div>'
}

function detailPage(state, key) {
  const detail = indicatorDetail(state, key)
  if (!detail) return pageHead('Indicador', 'Ese desglose no existe.')
  const rows = detail.rows.map(row =>
    '<div class="item"><div class="row"><b>' + esc(row.text) + '</b><span>' + money(row.cents) + '</span></div><div class="muted">' + esc(shortDate(row.date)) + '</div></div>'
  ).join('') || '<p class="muted">Sin registros en este corte.</p>'
  const notes = detail.notes.map(note => '<p class="muted">' + esc(note) + '</p>').join('')
  return pageHead(detail.title, detail.formula) +
    '<div class="card kpi"><span>' + esc(detail.totalLabel) + '</span><b>' + money(detail.total) + '</b></div>' +
    notes + '<div class="stack">' + rows + '</div>'
}

function opsHome(state, vm) {
  const cubo = vm.inventory.find(r => r.id === 'fg:cubo')
  const empty = vm.inventory.find(r => r.id === 'bag:cubo')
  const day = journey(state)
  const links = [
    ['#/operaciones/producir', 'Registrar producción'],
    ['#/operaciones/conteo', 'Inventario y conteo'],
    ['#/operaciones/tareas', 'Mi jornada'],
    ['#/operaciones/merma', 'Merma'],
    ['#/operaciones/pedido', 'Pedido de bolsas'],
    ['#/operaciones/sanitario', 'Control sanitario'],
    ['#/operaciones/activos', 'Conservadores']
  ].map(x => '<a class="item" href="' + x[0] + '"><b>' + x[1] + '</b></a>').join('')
  return pageHead('Operaciones', 'Producción, inventario y jornada.') +
    '<div class="metrics">' +
    '<a class="metric" href="#/operaciones/conteo"><span>Hielo cubo disponible</span><b>' + (cubo ? cubo.available : 0) + '</b></a>' +
    '<a class="metric" href="#/operaciones/conteo"><span>Bolsas vacías cubo</span><b>' + (empty ? empty.theoretical : 0) + '</b></a>' +
    '<a class="metric" href="#/operaciones/tareas"><span>Jornada</span><b>' + day.done + '/' + day.total + '</b></a>' +
    '<a class="metric" href="#/operaciones/conteo"><span>Diferencias</span><b>' + vm.inventory.filter(r => r.pendingDifference).length + '</b></a>' +
    '</div><div class="actions"><a class="btn" href="#/operaciones/producir">Producir</a><a class="btn secondary" href="#/operaciones/conteo">Contar</a></div>' +
    '<div class="stack">' + links + '</div>'
}

function collectPage(state) {
  const open = state.sales.filter(s => !s.cancelled && !s.donation && !s.excluded && s.collectedCents < s.totalCents && s.quality === 'verificado')
  const options = '<option value="">Ninguno</option>' + open.map(s => '<option value="' + esc(s.id) + '">' + esc(s.id) + ' · ' + esc(customerName(state, s.customerId)) + ' · ' + money(s.totalCents - s.collectedCents) + '</option>').join('')
  const accounts = ACCOUNTS.filter(a => a.physical).map(a => '<option value="' + a.id + '">' + esc(a.name) + '</option>').join('')
  return pageHead('Registrar cobro', 'Un depósito puede liquidar varios folios. No crea una venta nueva.') +
    '<label>Fecha en que llegó el dinero</label><input id="m-date" type="date" value="' + esc(state.clock) + '">' +
    '<label>Método</label><select id="m-method"><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option></select>' +
    '<label>Cuenta que recibe</label><select id="m-account">' + accounts + '</select>' +
    '<label>Referencia</label><input id="m-ref" placeholder="Folio bancario">' +
    '<label>Folio 1</label><select id="m1">' + options + '</select>' +
    '<label>Folio 2</label><select id="m2">' + options + '</select>' +
    '<label>Folio 3</label><select id="m3">' + options + '</select>' +
    '<div class="actions"><button class="btn" type="button" data-action="collect-many">Aplicar el cobro</button></div>'
}

function reconcilePage(state) {
  const rows = (state.reconciliations || []).slice().reverse().map(r =>
    '<div class="item"><b>' + esc((ACCOUNTS.find(a => a.id === r.accountId) || {}).name || r.accountId) + '</b><div class="muted">' +
    esc(shortDate(r.date)) + ' · libro ' + money(r.bookCents) + ' · contado ' + money(r.declaredCents) + ' · diferencia ' + money(r.difference) + '</div>' +
    tag(r.status, r.status === 'diferencia' ? 'warn' : 'ok') + '</div>'
  ).join('') || '<p class="muted">Todavía no hay un conteo de efectivo en este demo.</p>'
  const accounts = ACCOUNTS.filter(a => a.physical).map(a => '<option value="' + a.id + '">' + esc(a.name) + '</option>').join('')
  return pageHead('Conciliación', 'La diferencia permanece hasta un ajuste con motivo.') +
    '<label>Cuenta</label><select id="r-account">' + accounts + '</select>' +
    '<label>Saldo contado o confirmado</label><input id="r-amount" inputmode="decimal" placeholder="0.00">' +
    '<label>Observación</label><input id="r-note" placeholder="Conteo de caja">' +
    '<div class="actions"><button class="btn" type="button" data-action="reconcile">Guardar conteo</button></div>' +
    '<div class="stack">' + rows + '</div>' +
    '<p class="muted">Los importes y porcentajes de los Excel reales que aún no tienen significado confirmado siguen pendientes. No se ajustan solos.</p>' +
    '<div class="actions"><a class="btn" href="#/finanzas/cierre">Ir al cierre</a><a class="btn secondary" href="#/operaciones/conteo">Conteo de inventario</a></div>'
}

function produceForm() {
  return pageHead('Producción', 'Al producir se suma hielo y se descuentan bolsas vacías una sola vez.') +
    '<label>Producto</label><select id="p-product"><option value="cubo">Cubo</option><option value="cilindro">Cilindro</option></select>' +
    '<label>Bolsas buenas</label><input id="p-qty" type="number" value="20">' +
    '<label>Bolsas dañadas</label><input id="p-bad" type="number" value="0">' +
    '<div class="actions"><button class="btn" type="button" data-action="produce">Registrar</button></div>'
}

function wasteForm() {
  return pageHead('Merma', 'La merma no es una venta ni una devolución.') +
    '<label>Artículo</label><select id="w-item"><option value="fg:cubo">Hielo cubo</option><option value="fg:cilindro">Hielo cilindro</option><option value="bag:cubo">Bolsa vacía cubo</option></select>' +
    '<label>Cantidad</label><input id="w-qty" type="number" value="1">' +
    '<label>Motivo</label><input id="w-note" placeholder="Bolsa rota">' +
    '<div class="actions"><button class="btn" type="button" data-action="waste">Registrar merma</button></div>'
}

function countPage(state, vm) {
  const rows = vm.inventory.map(r =>
    '<div class="item"><b>' + esc(r.name) + '</b><div class="muted">Teórico ' + r.theoretical +
    ' · Comprometido ' + r.committed + ' · Disponible para venta ' + r.available + '</div>' +
    '<div class="muted">Último conteo: ' + (r.lastCount == null ? 'sin conteo' : r.lastCount + ' el ' + shortDate(r.lastCountDate)) +
    '. No es una medición en vivo.</div>' +
    (r.pendingDifference ? '<div>' + tag('Diferencia pendiente ' + r.pendingDifference, 'warn') + '</div>' : '') +
    '</div>'
  ).join('')
  return pageHead('Inventario', 'El saldo no se edita. Un conteo deja la diferencia a la vista.') +
    '<div class="stack">' + rows + '</div>' +
    '<label>Contar hielo cubo ahora</label><input id="k-cubo" type="number">' +
    '<div class="actions"><button class="btn" type="button" data-action="count">Guardar conteo</button></div>'
}

function purchasePage(state) {
  const rows = state.purchaseOrders.map(p =>
    '<div class="item"><b>' + esc(p.number) + ' · ' + esc(p.supplier) + '</b><div class="muted">' +
    p.receivedQty + ' de ' + p.qty + ' · ' + tag(p.statusOp) + ' ' + tag(p.statusFin) + '</div>' +
    '<div class="actions"><button class="btn secondary" type="button" data-action="receive" data-po="' + esc(p.id) + '">Recibir 40</button></div></div>'
  ).join('') || '<p class="muted">No hay pedidos.</p>'
  return pageHead('Pedidos de bolsas', 'El anticipo no mete bolsas al inventario. Entran al recibirlas.') +
    '<div class="stack">' + rows + '</div>' +
    '<div class="actions"><button class="btn" type="button" data-action="new-po">Crear pedido de 200 bolsas</button></div>'
}

function tasksPage(state, vm, id) {
  if (id) {
    const task = state.tasks.find(t => t.id === id)
    if (!task) return pageHead('Actividad', 'No está.')
    return pageHead(task.name, task.acceptance) +
      '<p>' + tag(task.status) + ' ' + tag(task.frequency) + '</p>' +
      '<label>Resultado</label><input id="tk-result" placeholder="Hecho">' +
      '<label>Valor medido</label><input id="tk-value" placeholder="' + (task.measures ? 'Obligatorio si aplica' : 'Opcional') + '">' +
      '<label>¿Hay evidencia?</label><select id="tk-evidence"><option value="no">No</option><option value="si">Sí, queda registrada en el demo</option></select>' +
      '<div class="actions"><button class="btn" type="button" data-action="complete-task" data-task="' + esc(task.id) + '">Completar</button>' +
      (state.profile !== 'operator' ? '<button class="btn secondary" type="button" data-action="approve-task" data-task="' + esc(task.id) + '">Aprobar</button>' : '') +
      '</div>'
  }
  const day = journey(state)
  const html = day.groups.map(group => groupBlock(group, state.clock)).join('')
  return pageHead('Tareas y cumplimiento', 'Están las 62 actividades. Aquí ves el periodo actual y el de ayer.') +
    '<p class="muted">Avance ' + day.done + ' de ' + day.total + '. Completar no borra el historial.</p>' + html
}

function sanitaryPage(state) {
  const rows = state.sanitary.map(s =>
    '<div class="item"><b>' + esc(s.name) + '</b><div class="muted">Fundamento: ' + esc(s.basis) + '</div>' +
    '<div>' + tag(s.status, s.outOfSpec ? 'bad' : '') + '</div>' +
    '<p class="muted">Toma ' + esc(s.sampleDate || '—') + ' · Resultado ' + esc(s.resultDate || '—') + ' · Aprobado: no</p></div>'
  ).join('')
  return pageHead('Cumplimiento sanitario', 'Haber hecho el análisis no lo aprueba.') + '<div class="stack">' + rows + '</div>'
}

function assetsPage(state) {
  const rows = state.assets.map(a => {
    const branch = branchName(state, a.branchId)
    const reserved = a.id === 'CON-01' ? 'El efectivo apartado para recuperar inversión está en su cuenta, no se resta dos veces.' : ''
    return '<div class="item"><b>' + esc(a.name) + '</b><div class="muted">' + esc(a.type) + (branch ? ' · ' + esc(branch) : '') +
      ' · inversión ' + (a.costPending ? 'pendiente de verificar' : money(a.costCents)) + '</div>' +
      '<div class="muted">Último servicio ' + esc(a.lastService || 'sin registro') + '. Próximo ' + esc(a.nextService || 'sin fecha') + '.</div>' +
      (reserved ? '<p class="muted">' + reserved + '</p>' : '') +
      '<button class="btn secondary" type="button" data-action="clean-asset" data-asset="' + esc(a.id) + '">Registrar limpieza</button></div>'
  }).join('')
  return pageHead('Equipos', 'Cada pieza tiene su expediente. La limpieza no crea un gasto si no hubo costo.') +
    '<div class="stack">' + rows + '</div>'
}

function adminPage(state) {
  const quality = (state.quality || []).map(q =>
    '<div class="item"><b>' + esc(q.title) + '</b> ' + tag(q.quality, 'bad') + '<div class="muted">' + esc(q.detail) + '</div></div>'
  ).join('')
  const pending = state.sales.filter(s => s.quality !== 'verificado').map(s =>
    '<div class="item"><b>' + esc(s.id) + '</b> ' + tag(s.quality, 'warn') + '<div class="muted">' + esc(s.note) + '</div></div>'
  ).join('')
  return pageHead('Administración', 'El cambio de perfil solo cambia la vista de este demo.') +
    '<div class="actions"><button class="btn" type="button" data-action="export">Exportar CSV</button>' +
    '<button class="btn secondary" type="button" data-action="backup">Descargar respaldo demo</button>' +
    '<button class="btn-ghost" type="button" data-action="reset-demo">Reiniciar datos ficticios</button></div>' +
    '<h2>Calidad de datos</h2><div class="stack">' + quality + pending + '</div>' +
    '<p class="muted">Restaurar un respaldo reemplaza solo la clave del demo.</p>' +
    '<input id="restore-file" type="file" accept="application/json">' +
    '<button class="btn secondary" type="button" data-action="restore">Restaurar respaldo demo</button>'
}

function importPanel() {
  return '<section class="card"><h2>Copia de tu respaldo</h2><p class="muted">El archivo se lee en este navegador y no se envía a ningún servidor. La aplicación vigente no se modifica.</p>' +
    '<div class="actions"><button class="btn" type="button" data-action="import-v7">Importar respaldo</button>' +
    '<button class="btn secondary" type="button" data-action="restore-import">Restaurar copia importada</button></div></section>'
}

function morePage(state) {
  const links = [
    ['#/operaciones/tareas', 'Actividades'],
    ['#/operaciones/sanitario', 'Cumplimiento sanitario'],
    ['#/operaciones/activos', 'Equipos'],
    state.profile === 'admin' ? ['#/finanzas/cierre', 'Cierre del mes'] : null,
    state.profile === 'admin' ? ['#/admin', 'Respaldos y calidad'] : null,
    state.profile === 'admin' ? ['#/finanzas/gastos', 'Gastos'] : null
  ].filter(Boolean).map(x => '<a class="item" href="' + x[0] + '"><b>' + x[1] + '</b></a>').join('')
  return pageHead('Más', 'Respaldos, cierres y configuración.') + importPanel() + '<div class="stack">' + links + '</div>'
}

export function renderApp(state, flash) {
  let parts = routeParts()
  let page = parts[0] || 'inicio'
  if (!canOpen(state.profile, page)) {
    location.hash = '#/inicio'
    parts = ['inicio']
    page = 'inicio'
  }
  const vm = viewModel(state)
  let body = ''
  if (page === 'inicio') body = home(state, vm)
  else if (page === 'ventas' && parts[1] === 'nueva') body = saleForm(state)
  else if (page === 'ventas' && parts[1] === 'cobro') body = collectPage(state)
  else if (page === 'ventas' && parts[1]) body = saleDetail(state, parts[1])
  else if (page === 'ventas') body = salesPage(state)
  else if (page === 'finanzas' && parts[1] === 'tesoreria') body = treasuryPage(state, vm)
  else if (page === 'finanzas' && parts[1] === 'gastos') body = expensesPage(state)
  else if (page === 'finanzas' && parts[1] === 'conciliacion') body = reconcilePage(state)
  else if (page === 'finanzas' && parts[1] === 'desglose') body = detailPage(state, parts[2])
  else if (page === 'finanzas' && parts[1] === 'gasto') body = expenseForm(state)
  else if (page === 'finanzas' && parts[1] === 'traspaso') body = transferForm()
  else if (page === 'finanzas' && parts[1] === 'fondo') body = fundForm(state)
  else if (page === 'finanzas' && parts[1] === 'cierre') body = closePage(state)
  else if (page === 'finanzas' && parts[1] === 'rentabilidad') body = profitPage(state, vm)
  else if (page === 'finanzas' && parts[1] === 'comparativo') body = comparePage(state)
  else if (page === 'finanzas' && parts[1] === 'pendientes') body = pendingPage(state, vm)
  else if (page === 'finanzas' && parts[1] === 'reparaciones') body = repairPage(state)
  else if (page === 'finanzas') body = finance(state, vm)
  else if (page === 'operaciones' && parts[1] === 'producir') body = produceForm()
  else if (page === 'operaciones' && parts[1] === 'merma') body = wasteForm()
  else if (page === 'operaciones' && parts[1] === 'conteo') body = countPage(state, vm)
  else if (page === 'operaciones' && parts[1] === 'pedido') body = purchasePage(state)
  else if (page === 'operaciones' && parts[1] === 'tareas') body = tasksPage(state, vm, parts[2])
  else if (page === 'operaciones' && parts[1] === 'sanitario') body = sanitaryPage(state)
  else if (page === 'operaciones' && parts[1] === 'activos') body = assetsPage(state)
  else if (page === 'operaciones') body = opsHome(state, vm)
  else if (page === 'mas') body = morePage(state)
  else if (page === 'admin') body = adminPage(state)
  else body = home(state, vm)
  const nav = navItems(state.profile).map(item =>
    '<a href="' + item.href + '" class="' + (page === item.id || (page === 'admin' && item.id === 'mas') ? 'active' : '') + '">' +
    icon(item.icon) + '<span>' + esc(item.label) + '</span></a>'
  ).join('')
  const profiles = ['admin:Administración', 'supervisor:Supervisión', 'operator:Operación'].map(pair => {
    const bits = pair.split(':')
    return '<option value="' + bits[0] + '"' + (state.profile === bits[0] ? ' selected' : '') + '>' + bits[1] + '</option>'
  }).join('')
  const menu = state.menuOpen
    ? '<div class="menu"><p>Vista de demostración</p><select id="profile">' + profiles + '</select><p class="muted">Cambiar la vista no es un permiso del servidor.</p></div>'
    : ''
  return '<div class="shell"><aside class="side"><nav>' + nav + '</nav></aside>' +
    '<div class="main"><header class="topbar"><div class="brand">HIELITOS AHH!!</div><span class="demo-pill">DEMO</span>' +
    '<button class="user" type="button" data-action="user-menu" aria-label="Usuario">' + icon('user') + '</button></header>' +
    menu +
    (flash ? '<div class="flash">' + esc(flash) + '</div>' : '') +
    body + '</div><nav class="tabbar">' + nav + '</nav>' +
    '<input id="import-file" type="file" accept="application/json,.json" hidden></div>'
}
