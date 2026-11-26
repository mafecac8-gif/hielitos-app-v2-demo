import { formatMXN } from './engine/money.js'
import { ACCOUNTS } from './engine/ledger.js'
import { monthOf } from './engine/periods.js'
import { availableMonths, bagFund, branchName, customerName, indicatorDetail, journey, series, viewModel } from './engine/selectors.js?v=21'
import { reviewClose, snapshotOf } from './engine/ops.js'
import { canOpen, navItems } from './nav.js?v=21'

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
  if (state.profile === 'operator') return myDay(state)
  const f = vm.figs
  const p = vm.profit
  const months = availableMonths(state).map(key =>
    '<option value="' + esc(key) + '"' + (key === vm.month ? ' selected' : '') + '>' + esc(monthLabel(key)) + '</option>'
  ).join('')
  const cxc = state.sales.filter(s => !s.cancelled && !s.excluded && s.quality === 'verificado')
    .reduce((n, s) => n + (s.totalCents - s.collectedCents), 0)
  const cubo = vm.inventory.find(row => row.id === 'fg:cubo')
  const pendingTasks = state.tasks.filter(t => (t.status === 'pendiente' || t.status === 'vencido') && t.due <= state.clock).length
  const recon = (state.reconciliations || []).some(r => String(r.date || '').slice(0, 7) === vm.month)
  const alerts = vm.alerts.slice(0, 5).map(a =>
    '<a class="item alert ' + esc(a.tone) + '" href="' + (a.audience === 'finance' ? '#/finanzas' : '#/operaciones') + '"><b>' + esc(a.title) + '</b><span>' + esc(a.detail) + '</span></a>'
  )
  if (pendingTasks) alerts.push('<a class="item alert warn" href="#/operaciones/tareas"><b>Actividades pendientes</b><span>' + pendingTasks + ' vencidas o de hoy</span></a>')
  if (!recon) alerts.push('<a class="item alert warn" href="#/finanzas"><b>Conciliación sin registrar</b><span>' + esc(monthLabel(vm.month)) + '. No hay saldo declarado.</span></a>')
  const hero = vm.money
    ? '<a class="hero" href="#/finanzas/desglose/tesoreria"><span>Disponible consolidado</span><strong>' + money(vm.money.consolidated) + '</strong><em>Ver cuentas y apartados</em></a>'
    : ''
  const metric = (href, label, value) => '<a class="metric" href="' + href + '"><span>' + esc(label) + '</span><b>' + value + '</b></a>'
  const unit = (value) => value == null ? 'No disponible' : money(value)
  return '<label class="period">Periodo<select id="period">' + months + '</select></label>' +
    hero +
    '<div class="metrics">' +
    metric('#/finanzas/desglose/ventas', 'Ventas del mes', money(f.sales)) +
    metric('#/finanzas/desglose/cobros', 'Dinero cobrado', money(f.collected)) +
    metric('#/finanzas/desglose/cxc', 'Cuentas por cobrar', money(cxc)) +
    metric('#/finanzas/desglose/gastos', 'Gastos del mes', money(f.opExpense)) +
    '</div>' +
    (p ? '<section class="card"><h2>Rentabilidad</h2><div class="metrics">' +
      metric('#/finanzas/desglose/rentabilidad', 'Resultado operativo', money(p.operating)) +
      metric('#/finanzas/desglose/produccion', 'Costo de producción por bolsa', unit(p.packPerBag)) +
      metric('#/finanzas/desglose/rentabilidad', 'Margen por bolsa', unit(p.marginPerBag)) +
      '</div><p class="muted">' + esc(p.note) + '</p>' + chart(state) + '</section>' : '') +
    '<section class="card"><h2>Control operativo</h2><div class="metrics">' +
    '<a class="metric" href="#/operaciones/conteo"><span>Inventario disponible</span><b>' + (cubo ? cubo.available + ' cubo' : '—') + '</b></a>' +
    (vm.bag ? metric('#/finanzas/desglose/bolsas', 'Fondo de bolsas', money(vm.bag.balance)) : '') +
    '</div><p class="muted">El inventario es el teórico menos lo comprometido. El último conteo no es una medición en vivo.</p></section>' +
    '<h2>Requiere atención</h2><div class="stack">' + (alerts.join('') || '<p class="muted">Nada pendiente en este corte.</p>') + '</div>'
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

function salesPage(state) {
  const rows = state.sales.filter(s => !s.excluded).slice().reverse().map(s => {
    const debt = s.totalCents - s.collectedCents
    return '<a class="item" href="#/ventas/' + esc(s.id) + '"><div class="row"><b>' + esc(customerName(state, s.customerId)) + '</b>' + tag(s.cancelled ? 'cancelado' : s.payStatus, s.payStatus === 'pagado' ? 'ok' : 'warn') + '</div><div class="muted">' + esc(s.id) + ' · ' + esc(shortDate(s.date)) + ' · ' + s.qty + ' bolsas · saldo ' + money(debt) + '</div></a>'
  }).join('')
  return pageHead('Ventas', 'Cada folio se cobra sobre sí mismo. El pago no vuelve a descontar hielo.') +
    '<div class="actions"><a class="btn" href="#/ventas/nueva">Nueva venta</a></div><div class="stack">' + rows + '</div>'
}

function saleForm(state) {
  const cust = state.customers.map(c => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('')
  const branches = state.branches.map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join('')
  return pageHead('Nueva venta', 'Un folio, un producto.') +
    '<label>Fecha</label><input id="f-date" type="date" value="' + esc(state.clock) + '">' +
    '<label>Cliente</label><select id="f-customer">' + cust + '</select>' +
    '<label>Sucursal</label><select id="f-branch"><option value="">Sin sucursal</option>' + branches + '</select>' +
    '<label>Producto</label><select id="f-product"><option value="cubo">Hielo cubo</option><option value="cilindro">Hielo cilindro</option></select>' +
    '<label>Bolsas</label><input id="f-qty" type="number" min="1" value="10">' +
    '<label>Precio unitario, si vas a usar el del catálogo déjalo vacío</label><input id="f-price" inputmode="decimal" placeholder="19.00">' +
    '<label>Entregar ahora</label><select id="f-deliver"><option value="si">Sí</option><option value="no">No</option></select>' +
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
  return pageHead(sale.id, customerName(state, sale.customerId) + ' · ' + branchName(state, sale.branchId)) +
    '<div class="card"><div class="row"><span>Total</span><b>' + money(sale.totalCents) + '</b></div>' +
    '<div class="row"><span>Cobrado</span><b>' + money(sale.collectedCents) + '</b></div>' +
    '<div class="row"><span>Saldo</span><b>' + money(debt) + '</b></div>' +
    '<p>' + tag(sale.delivery) + ' ' + tag(sale.payStatus, sale.payStatus === 'pagado' ? 'ok' : 'warn') + ' ' + tag(sale.admin) + ' ' + tag(sale.quality) + '</p>' +
    '<p class="muted">El método de pago vive en cada cobro, no en el folio. Una venta pendiente no es efectivo.</p></div>' +
    '<div class="stack" style="margin-top:12px">' +
    (sale.delivery !== 'entregado' && !sale.cancelled ? '<button class="btn" type="button" data-action="deliver" data-sale="' + esc(sale.id) + '">Marcar entrega</button>' : '') +
    collect + stages +
    (state.profile === 'admin' && !sale.cancelled ? '<button class="btn-ghost" type="button" data-action="cancel-sale" data-sale="' + esc(sale.id) + '">Cancelar folio</button>' : '') +
    '</div>'
}

function finance(state, vm) {
  if (!vm.money) return pageHead('Finanzas', 'Esta vista no muestra tesorería.')
  const rows = vm.money.accounts.map(a =>
    '<div class="item"><div class="row"><b>' + esc(a.name) + '</b><span>' + money(a.cents) + '</span></div>' +
    '<div class="muted">' + (a.reserve ? 'Apartado. Ya está dentro del consolidado.' : 'Disponible en su cuenta.') + '</div></div>'
  ).join('')
  const fund = bagFund(state, monthOf(state.clock))
  return pageHead('Finanzas', 'El dinero se mueve entre cuentas. Un traspaso no es una venta ni un gasto.') +
    '<div class="grid">' +
    '<a class="card kpi" href="#/finanzas/desglose/tesoreria"><span>Consolidado</span><b>' + money(vm.money.consolidated) + '</b></a>' +
    '<a class="card kpi" href="#/finanzas/desglose/tesoreria"><span>Libre</span><b>' + money(vm.money.free) + '</b></a>' +
    '<a class="card kpi" href="#/finanzas/desglose/tesoreria"><span>Apartado</span><b>' + money(vm.money.reserved) + '</b></a>' +
    '<div class="card kpi"><span>Partida doble</span><b>' + (vm.trial.balanced ? 'Cuadrada' : 'Descuadrada') + '</b></div></div>' +
    '<div class="actions">' +
    '<a class="btn" href="#/finanzas/gasto">Gasto</a>' +
    '<a class="btn secondary" href="#/finanzas/traspaso">Traspaso</a>' +
    '<a class="btn secondary" href="#/finanzas/fondo">Fondo de bolsas</a>' +
    (state.profile === 'admin' ? '<a class="btn secondary" href="#/finanzas/cierre">Cierre</a><a class="btn secondary" href="#/finanzas/rentabilidad">Rentabilidad</a>' : '') +
    '</div>' +
    '<a class="card" href="#/finanzas/desglose/bolsas"><b>Fondo de bolsas de ' + esc(monthOf(state.clock)) + '</b>' +
    '<p class="muted">Vendidas ' + fund.sold + ' × $1.65. Requerida ' + money(fund.required) + '. Aportada en el mes ' + money(fund.constituted) + '. Pendiente ' + money(fund.pending) + '. Saldo físico ' + money(fund.balance) + '.</p></a>' +
    '<div class="stack">' + rows + '</div>'
}

function expenseForm(state) {
  const accounts = ACCOUNTS.filter(a => a.physical).map(a => '<option value="' + a.id + '">' + esc(a.name) + '</option>').join('')
  return pageHead('Registrar gasto', 'Un gasto puede pagarse desde varias cuentas.') +
    '<label>Fecha</label><input id="g-date" type="date" value="' + esc(state.clock) + '">' +
    '<label>Concepto</label><input id="g-concept" placeholder="Electricidad">' +
    '<label>Importe total</label><input id="g-total" inputmode="decimal" placeholder="12500.00">' +
    '<label>Primera cuenta</label><select id="g-a1">' + accounts + '</select>' +
    '<label>Importe de esa cuenta</label><input id="g-c1" inputmode="decimal">' +
    '<label>Segunda cuenta, opcional</label><select id="g-a2"><option value="">Ninguna</option>' + accounts + '</select>' +
    '<label>Importe de la segunda</label><input id="g-c2" inputmode="decimal" placeholder="0">' +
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
  return pageHead('Fondo de bolsas', 'Apartar dinero no es un gasto.') +
    '<div class="card"><p>Requerida en el mes: ' + money(fund.required) + '</p><p>Pendiente de apartar: ' + money(fund.pending) + '</p><p class="muted">' + esc(fund.historicalNote) + '</p></div>' +
    '<label>Importe que sí se aparta en efectivo</label><input id="b-amount" inputmode="decimal" placeholder="1000.00">' +
    '<div class="actions"><button class="btn" type="button" data-action="bag-fund">Apartar</button></div>'
}

function closePage(state) {
  const month = monthOf(state.clock)
  const review = reviewClose(state, month)
  const snap = snapshotOf(state, '2026-10')
  const blockers = review.blockers.map(b => '<div class="card alert warn">' + esc(b) + '</div>').join('')
  return pageHead('Cierre de ' + month, 'No cierra si hay una diferencia crítica.') +
    blockers +
    '<p class="muted">Octubre demo está cerrado con ' + (snap ? snap.journalCount : 0) + ' pólizas. Un cobro posterior no reescribe esa foto.</p>' +
    '<div class="actions">' +
    (review.ok ? '<button class="btn" type="button" data-action="close-month">Cerrar noviembre</button>' : '<button class="btn secondary" type="button" data-action="fix-count">Ajustar la diferencia de inventario</button>') +
    '</div>'
}

function profitPage(state, vm) {
  const p = vm.profit
  if (!p) return pageHead('Rentabilidad', 'Disponible para administración.')
  return pageHead('Rentabilidad', p.note) +
    '<div class="grid">' +
    '<a class="card kpi" href="#/finanzas/desglose/ventas"><span>Precio promedio</span><b>' + (p.avgPrice == null ? 'No disponible' : money(p.avgPrice)) + '</b></a>' +
    '<a class="card kpi" href="#/finanzas/desglose/produccion"><span>Empaque por bolsa producida</span><b>' + (p.packPerBag == null ? 'No disponible' : money(p.packPerBag)) + '</b></a>' +
    '<a class="card kpi" href="#/finanzas/desglose/rentabilidad"><span>Margen por bolsa</span><b>' + (p.marginPerBag == null ? 'No disponible' : money(p.marginPerBag)) + '</b></a>' +
    '<div class="card kpi"><span>Agua y luz por bolsa</span><b>No disponible</b></div></div>' +
    '<p class="muted">Estas cifras salen de los registros del demo. No sustituyen un costo contable definitivo.</p>'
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

function opsHome() {
  const links = [
    ['#/operaciones/producir', 'Producción'],
    ['#/operaciones/merma', 'Merma'],
    ['#/operaciones/conteo', 'Conteo físico'],
    ['#/operaciones/pedido', 'Pedido de bolsas'],
    ['#/operaciones/tareas', 'Tareas'],
    ['#/operaciones/sanitario', 'Cumplimiento sanitario'],
    ['#/operaciones/activos', 'Equipos y conservadores']
  ].map(x => '<a class="item" href="' + x[0] + '"><b>' + x[1] + '</b></a>').join('')
  return pageHead('Operaciones', 'Producción, empaque, tareas y equipos.') + '<div class="stack">' + links + '</div>'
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

function morePage(state) {
  const links = [
    ['#/operaciones/tareas', 'Actividades'],
    ['#/operaciones/sanitario', 'Cumplimiento sanitario'],
    ['#/operaciones/activos', 'Equipos'],
    state.profile === 'admin' ? ['#/finanzas/cierre', 'Cierre del mes'] : null,
    state.profile === 'admin' ? ['#/admin', 'Respaldos y calidad'] : null
  ].filter(Boolean).map(x => '<a class="item" href="' + x[0] + '"><b>' + x[1] + '</b></a>').join('')
  return pageHead('Más', 'Lo que no se usa en cada jornada.') + '<div class="stack">' + links + '</div>'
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
  else if (page === 'ventas' && parts[1]) body = saleDetail(state, parts[1])
  else if (page === 'ventas') body = salesPage(state)
  else if (page === 'finanzas' && parts[1] === 'desglose') body = detailPage(state, parts[2])
  else if (page === 'finanzas' && parts[1] === 'gasto') body = expenseForm(state)
  else if (page === 'finanzas' && parts[1] === 'traspaso') body = transferForm()
  else if (page === 'finanzas' && parts[1] === 'fondo') body = fundForm(state)
  else if (page === 'finanzas' && parts[1] === 'cierre') body = closePage(state)
  else if (page === 'finanzas' && parts[1] === 'rentabilidad') body = profitPage(state, vm)
  else if (page === 'finanzas') body = finance(state, vm)
  else if (page === 'operaciones' && parts[1] === 'producir') body = produceForm()
  else if (page === 'operaciones' && parts[1] === 'merma') body = wasteForm()
  else if (page === 'operaciones' && parts[1] === 'conteo') body = countPage(state, vm)
  else if (page === 'operaciones' && parts[1] === 'pedido') body = purchasePage(state)
  else if (page === 'operaciones' && parts[1] === 'tareas') body = tasksPage(state, vm, parts[2])
  else if (page === 'operaciones' && parts[1] === 'sanitario') body = sanitaryPage(state)
  else if (page === 'operaciones' && parts[1] === 'activos') body = assetsPage(state)
  else if (page === 'operaciones') body = opsHome()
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
    body + '</div><nav class="tabbar">' + nav + '</nav></div>'
}
