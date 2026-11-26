import { parseMoneyToCents } from './engine/money.js'
import {
  bagContribute, expenseCreate, produce, purchaseCreate, purchaseReceive, saleAdvanceAdmin,
  saleCancel, saleCollect, saleCreate, saleDeliver, stockAdjust, stockCount, taskApprove, reconcileDeclare,
  taskComplete, transferInternal, waste, assetService, closeMonth
} from './engine/ops.js'
import { importV7 } from './engine/importV7.js?v=27'
import { addMovement } from './engine/inventory.js'
import { loadPrivateFile, loadState, loadStateAsync, resetDemo, savePrivateFile, saveState } from './store.js'
import { reportCsv } from './engine/selectors.js'
import { workbookXml } from './engine/excel.js'
import { renderApp } from './ui.js?v=27'

let state = loadState()
let flash = ''

function persist() {
  Promise.resolve(saveState(state)).then(() => render()).catch(err => fail(err))
}

loadStateAsync().then(saved => {
  state = saved
  render()
})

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
    if (val('f-kind') === 'donacion') input.donation = true
    if (val('f-origin') === 'externa') input.origin = 'externa'
    const cust = state.customers.find(c => c.id === input.customerId)
    if (input.donation) {
      const sale = saleCreate(state, input)
      flash = 'Donación ' + sale.id + ' registrada. No hay ingreso.'
      location.hash = '#/ventas/' + sale.id
      return
    }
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
    if (val('g-a3') && val('g-c3')) {
      const third = parseMoneyToCents(val('g-c3'))
      if (third > 0) payments.push({ accountId: val('g-a3'), cents: third })
    }
    const choice = val('g-klass') || 'operativo'
    const account = { inventario: 'inv_ext_cubo', empaque: 'inv_bag_cubo', reparacion: 'expense_repair', activo: 'advances' }[choice]
    const qty = Number(val('g-qty') || 0)
    if ((choice === 'inventario' || choice === 'empaque') && (!Number.isInteger(qty) || qty <= 0)) {
      throw new Error('Indica cuántas bolsas entran.')
    }
    expenseCreate(state, {
      date: val('g-date') || state.clock,
      payDate: val('g-pay') || val('g-date') || state.clock,
      period: val('g-period') || (val('g-date') || state.clock).slice(0, 7),
      supplier: val('g-supplier'),
      concept: val('g-concept') || 'Gasto',
      klass: choice === 'financiamiento' ? 'financiamiento' : 'operativo',
      expenseAccount: account,
      invoiced: val('g-invoice') === 'si',
      note: val('g-note'),
      cents: parseMoneyToCents(val('g-total')),
      payments,
      idempotencyKey: 'ui-exp-' + Date.now()
    })
    if (choice === 'inventario' || choice === 'empaque') {
      addMovement(state, {
        date: val('g-date') || state.clock,
        itemId: choice === 'inventario' ? 'fg:cubo-ext' : 'bag:cubo',
        qty,
        sign: 1,
        kind: 'compra',
        sourceType: 'ui',
        sourceId: 'ui-stock-' + Date.now(),
        allowNegative: true
      })
    }
    flash = 'Gasto registrado.'
    location.hash = '#/finanzas/gastos'
  },
  'collect-many'() {
    const ids = [...new Set([val('m1'), val('m2'), val('m3')].filter(Boolean))]
    if (!ids.length) throw new Error('Elige al menos un folio.')
    const sales = ids.map(id => state.sales.find(s => s.id === id))
    if (sales.some(s => !s)) throw new Error('No se encontró un folio.')
    const customerId = sales[0].customerId
    if (sales.some(s => s.customerId !== customerId)) throw new Error('Los folios de un mismo cobro son del mismo cliente.')
    const cust = state.customers.find(c => c.id === customerId)
    const method = cust && cust.group === 'ss' ? 'transferencia' : val('m-method')
    const accountId = cust && cust.group === 'ss' ? 'klar_ss' : val('m-account')
    saleCollect(state, {
      date: val('m-date') || state.clock,
      customerId,
      method,
      accountId,
      reference: val('m-ref'),
      applications: sales.map(s => ({ saleId: s.id, cents: s.totalCents - s.collectedCents })),
      idempotencyKey: 'ui-many-' + Date.now()
    })
    flash = 'Cobro aplicado. No se creó otra venta.'
    location.hash = '#/ventas'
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
  reconcile() {
    reconcileDeclare(state, {
      date: state.clock,
      accountId: val('r-account'),
      declaredCents: parseMoneyToCents(val('r-amount') || '0'),
      evidence: val('r-note')
    })
    flash = 'Conteo guardado. Si hay diferencia, sigue visible.'
  },
  excel() {
    download('Hielitos_AHH_Demo_' + (state.viewMonth || state.clock.slice(0, 7)) + '.xls', workbookXml(state), 'application/vnd.ms-excel')
    flash = 'Excel del demo descargado. Lleva Ventas, Gastos y Resumen.'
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
  'import-v7'() {
    const input = document.getElementById('import-file')
    if (input) input.click()
  },
  'restore-import'() {
    loadPrivateFile().then(text => {
      if (!text) throw new Error('En este navegador no hay una copia importada.')
      state = importV7(JSON.parse(text))
      flash = 'Volvió la copia importada. Las pruebas hechas después se descartaron.'
      location.hash = '#/inicio'
      persist()
    }).catch(err => fail(err))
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
    const quiet = el.dataset.action === 'export' || el.dataset.action === 'excel' || el.dataset.action === 'backup' || el.dataset.action === 'restore' || el.dataset.action === 'import-v7' || el.dataset.action === 'restore-import'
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
  if (event.target.id && event.target.id.indexOf('flt-') === 0) {
    state.filters = state.filters || {}
    state.filters[event.target.id.slice(4)] = event.target.value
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
  if (event.target.id === 'import-file' && event.target.files[0]) {
    const file = event.target.files[0]
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const text = String(reader.result)
        const data = JSON.parse(text)
        if (Array.isArray(data.reportedCloses) && !Array.isArray(data.sales)) {
          state.reportedCloses = data.reportedCloses
          flash = 'Cierres de Excel cargados en este navegador.'
          persist()
          return
        }
        state = importV7(data)
        savePrivateFile(text).catch(() => {})
        flash = 'Copia lista en este navegador. La aplicación vigente no se modificó.'
        location.hash = '#/inicio'
        persist()
      } catch (err) {
        fail(err)
      }
    }
    reader.readAsText(file)
    event.target.value = ''
    return
  }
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
