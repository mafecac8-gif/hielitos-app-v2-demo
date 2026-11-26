import { parseMoneyToCents } from './engine/money.js'
import {
  bagContribute, expenseCreate, produce, purchaseCreate, purchaseReceive, saleAdvanceAdmin,
  saleCancel, saleCollect, saleCreate, saleDeliver, stockAdjust, stockCount, taskApprove,
  taskComplete, transferInternal, waste, assetService, closeMonth
} from './engine/ops.js'
import { loadState, resetDemo, saveState } from './store.js'
import { reportCsv } from './engine/selectors.js'
import { renderApp } from './ui.js?v=22'

let state = loadState()
let flash = ''

function persist() {
  saveState(state)
  render()
}

function render() {
  document.getElementById('app').innerHTML = renderApp(state, flash)
  const date = document.getElementById('t-date')
  if (date && !date.value) date.value = state.clock
}

function val(id) {
  const el = document.getElementById(id)
  return el ? el.value.trim() : ''
}

function fail(err) {
  flash = err && err.message ? err.message : 'No se pudo completar.'
  render()
}

function download(filename, text, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const actions = {
  'sale-create'() {
    const pay = val('f-pay')
    const price = val('f-price')
    const input = {
      date: val('f-date') || state.clock,
      customerId: val('f-customer'),
      branchId: val('f-branch'),
      productId: val('f-product'),
      qty: Number(val('f-qty')),
      deliverNow: val('f-deliver') !== 'no',
      idempotencyKey: 'ui-sale-' + Date.now()
    }
    if (price) input.priceCents = parseMoneyToCents(price)
    const cust = state.customers.find(c => c.id === input.customerId)
    if (pay === 'efectivo' && cust && cust.group === 'ss') {
      throw new Error('Súper Sánchez se cobra solo por transferencia.')
    }
    if (state.profile === 'operator' && pay !== 'no' && cust && cust.credit) {
      throw new Error('El cobro de un crédito lo registra supervisión.')
    }
    if (pay !== 'no') {
      const total = (input.priceCents || 0)
      input.payNow = {
        method: pay,
        accountId: pay === 'efectivo' ? 'cash_free' : (val('f-customer') === 'CUST-SS' ? 'klar_ss' : 'klar_2026_11'),
        cents: 0
      }
    }
    const sale = saleCreate(state, input.payNow ? { ...input, payNow: undefined } : input)
    if (pay !== 'no') {
      saleCollect(state, {
        date: input.date,
        customerId: sale.customerId,
        method: pay,
        accountId: pay === 'efectivo' ? 'cash_free' : (sale.customerId === 'CUST-SS' ? 'klar_ss' : 'klar_2026_11'),
        applications: [{ saleId: sale.id, cents: sale.totalCents }],
        idempotencyKey: 'ui-pay-' + sale.id
      })
    }
    flash = 'Folio ' + sale.id + ' registrado.'
    location.hash = '#/ventas/' + sale.id
  },
  'collect-one'(el) {
    saleCollect(state, {
      date: val('c-date') || state.clock,
      customerId: state.sales.find(s => s.id === el.dataset.sale).customerId,
      method: val('c-method'),
      accountId: val('c-account'),
      reference: val('c-ref'),
      applications: [{ saleId: el.dataset.sale, cents: parseMoneyToCents(val('c-amount')) }],
      idempotencyKey: 'ui-col-' + Date.now()
    })
    flash = 'Cobro registrado sobre el mismo folio.'
  },
  deliver(el) {
    saleDeliver(state, { saleId: el.dataset.sale, date: state.clock })
    flash = 'Entrega registrada. El inventario se descontó una vez.'
  },
  stage(el) {
    saleAdvanceAdmin(state, { saleId: el.dataset.sale, admin: val('c-admin') })
    flash = 'Etapa actualizada.'
  },
  'cancel-sale'(el) {
    saleCancel(state, { saleId: el.dataset.sale, date: state.clock })
    flash = 'Folio cancelado. Quedó el rastro, no se borró.'
  },
  expense() {
    const payments = []
    const first = parseMoneyToCents(val('g-c1') || '0')
    if (first > 0) payments.push({ accountId: val('g-a1'), cents: first })
    if (val('g-a2') && val('g-c2')) {
      const second = parseMoneyToCents(val('g-c2'))
      if (second > 0) payments.push({ accountId: val('g-a2'), cents: second })
    }
    expenseCreate(state, {
      date: val('g-date') || state.clock,
      concept: val('g-concept') || 'Gasto',
      cents: parseMoneyToCents(val('g-total')),
      payments,
      idempotencyKey: 'ui-exp-' + Date.now()
    })
    flash = 'Gasto registrado.'
    location.hash = '#/finanzas'
  },
  transfer() {
    transferInternal(state, {
      date: val('t-date') || state.clock,
      from: val('t-from'),
      to: val('t-to'),
      cents: parseMoneyToCents(val('t-amount')),
      idempotencyKey: 'ui-tr-' + Date.now()
    })
    flash = 'Traspaso hecho. Los ingresos no cambiaron.'
    location.hash = '#/finanzas'
  },
  'bag-fund'() {
    bagContribute(state, { date: state.clock, cents: parseMoneyToCents(val('b-amount')), idempotencyKey: 'ui-bag-' + Date.now() })
    flash = 'El fondo aumentó. No se registró como gasto.'
  },
  produce() {
    produce(state, {
      date: state.clock,
      productId: val('p-product'),
      qty: Number(val('p-qty')),
      damagedBags: Number(val('p-bad') || 0),
      idempotencyKey: 'ui-prod-' + Date.now()
    })
    flash = 'Producción registrada.'
    location.hash = '#/operaciones'
  },
  waste() {
    waste(state, { date: state.clock, itemId: val('w-item'), qty: Number(val('w-qty')), note: val('w-note') })
    flash = 'Merma registrada.'
  },
  count() {
    const counted = Number(val('k-cubo'))
    stockCount(state, { date: state.clock, lines: [{ itemId: 'fg:cubo', counted }] })
    flash = 'Conteo guardado. El teórico no se modificó.'
  },
  'fix-count'() {
    const count = [...state.counts].reverse().find(c => c.lines.some(l => l.itemId === 'fg:cubo' && !l.resolved))
    if (!count) throw new Error('No hay una diferencia abierta.')
    stockAdjust(state, { countId: count.id, itemId: 'fg:cubo', reason: 'Ajuste autorizado en el demo', date: state.clock })
    flash = 'Diferencia ajustada con motivo. Ya se puede intentar el cierre.'
  },
  'close-month'() {
    closeMonth(state, { month: '2026-11' })
    flash = 'Noviembre quedó cerrado.'
  },
  'new-po'() {
    purchaseCreate(state, {
      date: state.clock, supplier: 'Bolsas del Sureste', itemId: 'bag:cubo', qty: 200, unitCents: 165, extraCents: 0
    })
    flash = 'Pedido creado.'
  },
  receive(el) {
    purchaseReceive(state, { date: state.clock, purchaseId: el.dataset.po, qty: 40, idempotencyKey: 'ui-rcv-' + Date.now() })
    flash = 'Recepción registrada. El inventario de bolsas subió.'
  },
  'complete-task'(el) {
    taskComplete(state, {
      taskId: el.dataset.task,
      result: val('tk-result') || 'realizado',
      measured: val('tk-value'),
      evidence: val('tk-evidence') === 'si',
      date: state.clock
    })
    flash = 'Actividad actualizada. El historial sigue ahí.'
  },
  'approve-task'(el) {
    taskApprove(state, { taskId: el.dataset.task })
    flash = 'Actividad aprobada.'
  },
  'clean-asset'(el) {
    assetService(state, { date: state.clock, assetId: el.dataset.asset, kind: 'limpieza', note: 'Limpieza registrada en el demo', cents: 0 })
    flash = 'Limpieza registrada, sin gasto.'
  },
  export() {
    download('hielitos-demo-' + state.clock + '.csv', '\ufeff' + reportCsv(state), 'text/csv')
    flash = 'CSV del demo descargado.'
  },
  backup() {
    download('hielitos-v2-demo-backup.json', JSON.stringify(state), 'application/json')
    flash = 'Respaldo del demo descargado.'
  },
  'reset-demo'() {
    state = resetDemo()
    flash = 'Volvieron los datos ficticios de origen. La aplicación actual no se tocó.'
    location.hash = '#/inicio'
  },
  restore() {
    const input = document.getElementById('restore-file')
    if (input) input.click()
  },
  'user-menu'() {
    state.menuOpen = !state.menuOpen
  },
  goto(el) {
    location.hash = el.dataset.href
  }
}

document.body.addEventListener('click', event => {
  const el = event.target.closest('[data-action]')
  if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return
  const run = actions[el.dataset.action]
  if (typeof run !== 'function') {
    fail(new Error('Esa acción no está conectada.'))
    return
  }
  flash = ''
  try {
    run(el)
    const quiet = el.dataset.action === 'export' || el.dataset.action === 'backup' || el.dataset.action === 'restore'
    if (!quiet) persist()
    else if (el.dataset.action !== 'restore') render()
  } catch (err) {
    fail(err)
  }
})

document.body.addEventListener('change', event => {
  if (event.target.id === 'period') {
    state.viewMonth = event.target.value
    persist()
    return
  }
  if (event.target.id !== 'profile') return
  state.profile = event.target.value
  state.menuOpen = false
  flash = 'Vista de demostración: ' + state.profile + '. No es un permiso de servidor.'
  if (!location.hash || location.hash === '#/') location.hash = '#/inicio'
  persist()
})

document.body.addEventListener('change', event => {
  if (event.target.id !== 'restore-file' || !event.target.files[0]) return
  const file = event.target.files[0]
  const reader = new FileReader()
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result))
      if (!data || data.demo !== true) throw new Error('Ese archivo no es un respaldo del demo.')
      state = data
      flash = 'Respaldo del demo restaurado.'
      persist()
    } catch (err) {
      fail(err)
    }
  }
  reader.readAsText(file)
})

window.addEventListener('hashchange', () => {
  state.menuOpen = false
  render()
})
if (!location.hash) location.hash = '#/inicio'
render()
