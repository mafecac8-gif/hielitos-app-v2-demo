import { TASK_TEMPLATES } from '../catalog/tasks.js'
import { assertAllGrouped, groupFor } from '../catalog/groups.js'
import { postJournal } from './ledger.js'
import { addMovement } from './inventory.js'
import {
  assetService, bagContribute, closeMonth, ensureTasks, expenseCreate, produce, purchaseCreate,
  purchasePay, purchaseReceive, saleCollect, saleCreate, saleDeliver, stockCount, waste, postYield
} from './ops.js'

function groupOf(t) {
  return groupFor(t.name)
}

export function createEmpty(clock = '2026-11-26') {
  return {
    version: 5,
    demo: true,
    clock,
    profile: 'admin',
    seq: {},
    idempotency: {},
    customers: [],
    branches: [],
    products: [
      { id: 'cubo', name: 'Hielo cubo' },
      { id: 'cilindro', name: 'Hielo cilindro' }
    ],
    prices: [],
    bagCostCents: 165,
    bagCostHistory: [{ from: '2026-11-01', cents: 165, note: 'Costo vigente del demo. La fecha real de vigencia queda pendiente.' }],
    sales: [],
    collections: [],
    expenses: [],
    transfers: [],
    purchaseOrders: [],
    productions: [],
    movements: [],
    counts: [],
    journal: [],
    templates: [],
    tasks: [],
    sanitary: [],
    assets: [],
    assetEvents: [],
    reconciliations: [],
    closes: [],
    audit: [],
    quality: [],
    thresholds: { 'fg:cubo': 20, 'fg:cilindro': 8 },
    utilities: { kwh: null, water: null },
    policies: { bagOnExternal: null },
    yieldRates: [],
    yields: [],
    outages: []
  }
}

export function blankState(clock = '2026-11-27') {
  const state = createEmpty(clock)
  assertAllGrouped(TASK_TEMPLATES)
  state.templates = TASK_TEMPLATES.map((t, i) => ({
    id: 'T' + String(i + 1).padStart(2, '0'),
    ...t,
    group: groupOf(t),
    start: '2026-01-01',
    customDays: null
  }))
  ensureTasks(state)
  state.source = null
  return state
}

export function createDemoState(clock = '2026-11-26') {
  const state = createEmpty(clock)
  state.customers = [
    { id: 'CUST-SS', name: 'Súper Sánchez', group: 'ss', credit: true, creditDays: 15, defaultAccount: 'klar_ss' },
    { id: 'CUST-REG', name: 'Abarrotes La Palma', group: 'regular', credit: true, creditDays: 7, defaultAccount: 'klar_2026_11' },
    { id: 'CUST-EVE', name: 'Cliente de mostrador', group: 'mostrador', credit: false, creditDays: 0, defaultAccount: 'cash_free' },
    { id: 'CUST-EVT', name: 'Cliente eventual', group: 'eventual', credit: false, creditDays: 0, defaultAccount: 'cash_free' },
    { id: 'CUST-FAM', name: 'Familia demo', group: 'familia', credit: true, creditDays: 30, defaultAccount: 'cash_free' }
  ]
  state.branches = [
    { id: 'BR-NORTE', customerId: 'CUST-SS', name: 'Sucursal Norte' },
    { id: 'BR-MERCADO', customerId: 'CUST-SS', name: 'Sucursal Mercado' },
    { id: 'BR-CENTRO', customerId: 'CUST-SS', name: 'Sucursal Centro' },
    { id: 'BR-PALMA', customerId: 'CUST-REG', name: 'Mostrador La Palma' }
  ]
  state.prices = [
    { productId: 'cubo', cents: 2500, from: '2026-01-01' },
    { productId: 'cilindro', cents: 3000, from: '2026-01-01' },
    { customerId: 'CUST-SS', productId: 'cubo', cents: 1900, from: '2026-01-01' },
    { customerId: 'CUST-SS', productId: 'cilindro', cents: 1900, from: '2026-01-01' },
    { customerId: 'CUST-SS', branchId: 'BR-NORTE', productId: 'cubo', cents: 1900, from: '2026-01-01' }
  ]
  assertAllGrouped(TASK_TEMPLATES)
  state.templates = TASK_TEMPLATES.map((t, i) => ({
    id: 'T' + String(i + 1).padStart(2, '0'),
    ...t,
    group: groupOf(t),
    start: '2026-01-01',
    customDays: null
  }))
  state.assets = [
    { id: 'MAQ-01', name: 'Máquina de hielo demo', type: 'Máquina', branchId: '', costCents: 0, costPending: true, depreciation: 'no_disponible', usefulMonths: 0, nextService: '2026-11-30', lastService: '2026-10-02' },
    { id: 'CON-01', name: 'Conservador Norte', type: 'Conservador', branchId: 'BR-NORTE', costCents: 2000000, costPending: false, depreciation: 'no', usefulMonths: 0, nextService: '2026-12-05', lastService: '2026-11-01' },
    { id: 'BAS-01', name: 'Báscula de andén', type: 'Equipo', branchId: '', costCents: 120000, costPending: false, depreciation: 'linea_recta', usefulMonths: 12, nextService: '', lastService: '' }
  ]
  state.sanitary = [
    {
      id: 'SAN-01', name: 'Análisis microbiológico de agua',
      basis: 'Pendiente de validación contra la normativa aplicable',
      frequency: 'Trimestral', sampleDate: '2026-08-20', resultDate: '2026-08-28',
      approved: false, outOfSpec: true, parameter: 'Coliformes', value: 'Presentes',
      evidence: true, status: 'no_conforme', nextDue: '2026-11-20'
    },
    {
      id: 'SAN-02', name: 'Análisis físico-químico de agua',
      basis: 'Pendiente de validación contra la normativa aplicable',
      frequency: 'Anual', sampleDate: '', resultDate: '',
      approved: false, outOfSpec: false, parameter: '', value: '',
      evidence: false, status: 'pendiente', nextDue: '2026-12-03'
    }
  ]
  const opening = [
    { accountId: 'cash_free', debit: 1800000, credit: 0 },
    { accountId: 'cash_bags', debit: 200000, credit: 0 },
    { accountId: 'klar_ss', debit: 2500000, credit: 0 },
    { accountId: 'klar_2026_10', debit: 800000, credit: 0 },
    { accountId: 'remnants', debit: 150000, credit: 0 },
    { accountId: 'inv_bag_cubo', debit: 320000, credit: 0 },
    { accountId: 'inv_bag_cil', debit: 12800, credit: 0 },
    { accountId: 'fixed_assets', debit: 2120000, credit: 0 }
  ]
  const debit = opening.reduce((s, l) => s + l.debit, 0)
  opening.push({ accountId: 'capital', debit: 0, credit: debit })
  postJournal(state, {
    date: '2026-10-31', memo: 'Saldo inicial ficticio del demo', kind: 'capital',
    source: { type: 'opening', id: 'open' }, lines: opening
  })
  addMovement(state, { date: '2026-10-31', itemId: 'bag:cubo', qty: 2000, sign: 1, kind: 'inicial', sourceType: 'opening', sourceId: 'bags-cubo' })
  addMovement(state, { date: '2026-10-31', itemId: 'bag:cilindro', qty: 80, sign: 1, kind: 'inicial', sourceType: 'opening', sourceId: 'bags-cil' })
  stockCount(state, {
    date: '2026-10-31',
    lines: [
      { itemId: 'fg:cubo', counted: 0 },
      { itemId: 'fg:cilindro', counted: 0 },
      { itemId: 'bag:cubo', counted: 2000 },
      { itemId: 'bag:cilindro', counted: 80 }
    ]
  })
  produce(state, { date: '2026-10-20', productId: 'cubo', qty: 30, damagedBags: 0, idempotencyKey: 'prod-oct' })
  const octubre = saleCreate(state, {
    date: '2026-10-28', customerId: 'CUST-SS', branchId: 'BR-NORTE', productId: 'cubo', qty: 10,
    deliverNow: true, idempotencyKey: 'ss-oct'
  })
  const fgOct = state.movements.filter(m => m.itemId === 'fg:cubo').reduce((n, m) => n + m.sign * m.qty, 0)
  const bagsOct = state.movements.filter(m => m.itemId === 'bag:cubo').reduce((n, m) => n + m.sign * m.qty, 0)
  stockCount(state, {
    date: '2026-10-31',
    note: 'Conteo de cierre de octubre, sin diferencia.',
    lines: [
      { itemId: 'fg:cubo', counted: fgOct },
      { itemId: 'bag:cubo', counted: bagsOct }
    ]
  })
  closeMonth(state, { month: '2026-10' })
  state.octoberSaleId = octubre.id

  produce(state, { date: '2026-11-01', productId: 'cubo', qty: 900, damagedBags: 0, idempotencyKey: 'prod-nov-1' })
  const mercado = saleCreate(state, {
    date: '2026-11-02', customerId: 'CUST-SS', branchId: 'BR-MERCADO', productId: 'cubo', qty: 300,
    deliverNow: true, idempotencyKey: 'ss-mercado'
  })
  saleCollect(state, {
    date: '2026-11-05', customerId: 'CUST-SS', method: 'transferencia', accountId: 'klar_ss',
    reference: 'SPEI-DEMO-OCT',
    applications: [{ saleId: octubre.id, cents: octubre.totalCents }],
    idempotencyKey: 'ss-cobro-oct'
  })
  saleCollect(state, {
    date: '2026-11-20', customerId: 'CUST-SS', method: 'transferencia', accountId: 'klar_ss',
    reference: 'SPEI-DEMO-2044',
    applications: [{ saleId: mercado.id, cents: mercado.totalCents }],
    idempotencyKey: 'ss-cobro-1'
  })
  saleCreate(state, {
    date: '2026-11-10', customerId: 'CUST-SS', branchId: 'BR-NORTE', productId: 'cubo', qty: 400,
    deliverNow: true, idempotencyKey: 'ss-norte'
  })
  const folioA = saleCreate(state, {
    date: '2026-11-12', customerId: 'CUST-REG', branchId: 'BR-PALMA', productId: 'cubo', qty: 8,
    deliverNow: true, idempotencyKey: 'reg-a'
  })
  saleCollect(state, {
    date: '2026-11-12', customerId: 'CUST-REG', method: 'efectivo', accountId: 'cash_free',
    applications: [{ saleId: folioA.id, cents: 8000 }], idempotencyKey: 'reg-a-parcial'
  })
  const folioB = saleCreate(state, {
    date: '2026-11-14', customerId: 'CUST-REG', branchId: 'BR-PALMA', productId: 'cubo', qty: 5,
    deliverNow: true, idempotencyKey: 'reg-b'
  })
  const folioC = saleCreate(state, {
    date: '2026-11-14', customerId: 'CUST-REG', branchId: 'BR-PALMA', productId: 'cubo', qty: 5,
    deliverNow: true, idempotencyKey: 'reg-c'
  })
  saleCollect(state, {
    date: '2026-11-21', customerId: 'CUST-REG', method: 'transferencia', accountId: 'klar_2026_11',
    reference: 'SPEI-DEMO-7781',
    applications: [
      { saleId: folioB.id, cents: folioB.totalCents },
      { saleId: folioC.id, cents: folioC.totalCents }
    ],
    idempotencyKey: 'reg-liq'
  })
  saleCreate(state, {
    date: '2026-11-19', customerId: 'CUST-FAM', productId: 'cubo', qty: 2, deliverNow: true,
    note: 'Cuenta familiar. El abono no la convierte en venta de contado.',
    idempotencyKey: 'fam-nov'
  })
  saleCreate(state, {
    date: '2026-11-19', customerId: 'CUST-EVE', productId: 'cubo', qty: 4, deliverNow: true,
    donation: true, note: 'Donación ficticia de mostrador.', idempotencyKey: 'don-nov'
  })
  saleCreate(state, {
    date: '2026-11-18', customerId: 'CUST-EVE', productId: 'cubo', qty: 6, deliverNow: true,
    payNow: { method: 'efectivo', accountId: 'cash_free', cents: 6 * 2500 },
    idempotencyKey: 'eve-cash'
  })
  expenseCreate(state, {
    date: '2026-11-16', concept: 'Reparto ficticio de un pago', category: 'operativo', cents: 42000,
    supplier: 'Proveedor demo', period: '2026-11', invoiced: false,
    note: 'Un solo gasto, tres fuentes. La suma coincide con el total.',
    payments: [
      { accountId: 'cash_free', cents: 18000 },
      { accountId: 'remnants', cents: 9000 },
      { accountId: 'klar_2026_10', cents: 15000 }
    ],
    idempotencyKey: 'gasto-tres'
  })
  expenseCreate(state, {
    date: '2026-11-18', concept: 'Electricidad de noviembre', category: 'electricidad', cents: 850000,
    payments: [
      { accountId: 'klar_2026_10', cents: 500000 },
      { accountId: 'klar_ss', cents: 350000 }
    ],
    idempotencyKey: 'luz-nov'
  })
  bagContribute(state, { date: '2026-11-08', from: 'cash_free', cents: 100000, idempotencyKey: 'fondo-parcial' })
  const po = purchaseCreate(state, {
    date: '2026-11-09', number: 'PED-104', supplier: 'Impresos del Golfo', itemId: 'bag:cubo',
    qty: 200, unitCents: 165, extraCents: 0, eta: '2026-11-28'
  })
  purchasePay(state, { date: '2026-11-09', purchaseId: po.id, cents: 10000, accountId: 'cash_bags', idempotencyKey: 'ped-anticipo' })
  purchaseReceive(state, { date: '2026-11-22', purchaseId: po.id, qty: 80, idempotencyKey: 'ped-parcial' })
  waste(state, { date: '2026-11-16', itemId: 'fg:cubo', qty: 2, note: 'Bolsas rotas en andén' })
  const fg = state.movements.filter(m => m.itemId === 'fg:cubo').reduce((s, m) => s + m.sign * m.qty, 0)
  stockCount(state, {
    date: '2026-11-25',
    note: 'Conteo de cierre de día. La diferencia queda pendiente.',
    lines: [{ itemId: 'fg:cubo', counted: fg - 2 }]
  })
  assetService(state, { date: '2026-11-11', assetId: 'CON-01', kind: 'limpieza', note: 'Limpieza de conservador en Sucursal Norte', cents: 0 })
  assetService(state, {
    date: '2026-11-19', assetId: 'CON-01', kind: 'reparacion', note: 'Cambio de empaque de puerta',
    cents: 15000, from: 'cash_free', idempotencyKey: 'mant-con-01'
  })
  state.yieldRates = [
    { accountId: 'klar_ss', annualBps: 800, from: '2026-01-01', note: 'Ejemplo del demo: 8% anual. No es un estado de cuenta.' },
    { accountId: 'klar_2026_11', annualBps: 1500, from: '2026-11-01', note: 'Ejemplo del demo: 15% anual. La tasa se puede cambiar.' }
  ]
  const hielo = purchaseCreate(state, {
    date: '2026-11-06', number: 'PED-HIELO', supplier: 'Hielo del vecino', itemId: 'fg:cubo-ext',
    qty: 20, unitCents: 1600, extraCents: 0, eta: '2026-11-06'
  })
  purchasePay(state, { date: '2026-11-06', purchaseId: hielo.id, cents: hielo.totalCents, accountId: 'cash_free', idempotencyKey: 'hielo-pay' })
  purchaseReceive(state, { date: '2026-11-06', purchaseId: hielo.id, qty: 20, idempotencyKey: 'hielo-rcv' })
  saleCreate(state, {
    date: '2026-11-07', customerId: 'CUST-SS', branchId: 'BR-CENTRO', productId: 'cubo', qty: 10,
    origin: 'externa', deliverNow: true, note: 'Hielo comprado para cubrir un paro ficticio.', idempotencyKey: 'ss-ext'
  })
  postYield(state, { date: '2026-11-25', accountId: 'klar_ss', cents: 5000, memo: 'Rendimiento demo acreditado', idempotencyKey: 'yield-nov' })
  state.outages.push({
    id: 'F-01', assetId: 'MAQ-01', start: '2026-11-03T08:00:00', end: '2026-11-03T16:00:00',
    reason: 'Falla ficticia de la máquina demo.', purchaseIds: [hielo.id], expenseIds: [], ownCostReliable: false
  })
  state.quality.push({
    id: 'Q-01',
    quality: 'inconsistente',
    title: 'Cobro sin método',
    detail: 'Registro ficticio: hay un importe cobrado y no hay evidencia del método. No se clasificó como efectivo ni se creó un movimiento.'
  })
  state.sales.push({
    id: 'V-PEND',
    date: '2026-11-04',
    due: '2026-11-04',
    customerId: 'CUST-EVE',
    branchId: '',
    productId: 'cubo',
    qty: 4,
    priceCents: 2500,
    totalCents: 10000,
    collectedCents: 0,
    delivery: 'pendiente',
    admin: 'registrada',
    payStatus: 'pendiente',
    closed: false,
    cancelled: false,
    quality: 'pendiente_verificar',
    note: 'Demo de calidad: la sucursal no quedó capturada. No entra a los indicadores.',
    excluded: true
  })
  ensureTasks(state)
  state.source = { kind: 'fictional', label: 'Datos ficticios de demostración.' }
  return state
}
