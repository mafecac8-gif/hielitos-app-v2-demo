import { formatMXN } from './money.js'
import { monthOf } from './periods.js'
import { accountById } from './ledger.js'
import { activeMonth, salesSummary } from './selectors.js'

function xml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function cell(value, type) {
  const kind = type || (typeof value === 'number' ? 'Number' : 'String')
  const body = kind === 'Number' ? (Number.isFinite(value) ? value : 0) : xml(value)
  return '<Cell><Data ss:Type="' + kind + '">' + body + '</Data></Cell>'
}

function formula(ref, fallback) {
  return '<Cell ss:Formula="' + xml(ref) + '"><Data ss:Type="Number">' + fallback + '</Data></Cell>'
}

function row(cells) {
  return '<Row>' + cells + '</Row>'
}

function sheet(name, rows) {
  return '<Worksheet ss:Name="' + xml(name) + '"><Table>' + rows.join('') + '</Table></Worksheet>'
}

export function workbookXml(state) {
  const month = activeMonth(state)
  const sales = state.sales.filter(s => !s.excluded && monthOf(s.date) === month)
  const saleRows = [
    row(cell('HIELITOS AHH!! — Ventas del demo')),
    row(cell('Periodo ' + month + '. Datos ficticios. El resumen de abajo sale de las filas.')),
    row(''),
    row(['Fecha', 'Folio', 'Cliente', 'Sucursal', 'Producto', 'Bolsas', 'Precio', 'Total', 'Cobrado', 'Saldo', 'Método', 'Fecha de cobro', 'Entrega', 'Estatus', 'Comentario'].map(h => cell(h)).join(''))
  ]
  sales.forEach(sale => {
    const cust = state.customers.find(c => c.id === sale.customerId)
    const branch = state.branches.find(b => b.id === sale.branchId)
    const cols = state.collections.filter(c => c.applications.some(a => a.saleId === sale.id))
    const method = sale.donation ? 'Donación' : (cols.map(c => c.method).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'Pendiente')
    const when = cols.map(c => c.date).join(', ')
    saleRows.push(row(
      cell(sale.date) + cell(sale.id) + cell(cust ? cust.name : sale.customerId) + cell(branch ? branch.name : '') +
      cell(sale.productId) + cell(sale.qty) + cell(sale.priceCents / 100) + cell(sale.totalCents / 100) +
      cell(sale.collectedCents / 100) + cell((sale.totalCents - sale.collectedCents) / 100) +
      cell(method) + cell(when) + cell(sale.delivery) + cell(sale.payStatus) + cell(sale.note || '')
    ))
  })
  const first = 5
  const last = Math.max(first, sales.length + 4)
  const summary = salesSummary(state, month)
  saleRows.push(row(''))
  saleRows.push(row(cell('Resumen automático') + cell('') + cell('') + cell('') + cell('') +
    formula('=SUM(R' + first + 'C6:R' + last + 'C6)', summary.bags) + cell('') +
    formula('=SUM(R' + first + 'C8:R' + last + 'C8)', summary.generated / 100) +
    formula('=SUM(R' + first + 'C9:R' + last + 'C9)', 0)))
  saleRows.push(row(cell('Ventas generadas') + cell(summary.generated / 100)))
  saleRows.push(row(cell('Cobros del periodo') + cell(summary.collected / 100)))
  saleRows.push(row(cell('Cobros de meses anteriores') + cell(summary.prior / 100)))
  saleRows.push(row(cell('Transferencias Súper Sánchez') + cell(summary.ss / 100)))
  saleRows.push(row(cell('Transferencias del público') + cell(summary.publicTransfer / 100)))
  saleRows.push(row(cell('Bolsas donadas') + cell(summary.donatedBags)))

  const expenses = state.expenses.filter(e => monthOf(e.date) === month || e.period === month)
  const expRows = [
    row(cell('HIELITOS AHH!! — Gastos del demo')),
    row(cell('Periodo ' + month + '. Una fila es un gasto. El pago puede salir de varias cuentas.')),
    row(''),
    row(['Fecha', 'Pago', 'Periodo', 'Proveedor', 'Concepto', 'Clase', 'Importe', 'Facturado', 'Cuentas', 'Comentario'].map(h => cell(h)).join(''))
  ]
  expenses.forEach(exp => {
    const sources = (exp.payments || []).map(p => (accountById(p.accountId)?.name || p.accountId) + ' ' + formatMXN(p.cents)).join(' + ')
    expRows.push(row(
      cell(exp.date) + cell(exp.payDate || '') + cell(exp.period || monthOf(exp.date)) + cell(exp.supplier || '') +
      cell(exp.concept) + cell(exp.klass || exp.category || '') + cell(exp.cents / 100) +
      cell(exp.invoiced ? 'Sí' : 'No') + cell(sources) + cell(exp.note || '')
    ))
  })
  const eFirst = 5
  const eLast = Math.max(eFirst, expenses.length + 4)
  const total = expenses.reduce((n, e) => n + e.cents, 0) / 100
  expRows.push(row(''))
  expRows.push(row(cell('Total de la hoja') + cell('') + cell('') + cell('') + cell('') + cell('') +
    formula('=SUM(R' + eFirst + 'C7:R' + eLast + 'C7)', total)))

  const sum = salesSummary(state, month)
  const resume = [
    row(cell('Resumen del periodo ' + month)),
    row(cell('Estas cifras usan las mismas ventas y cobros que la pantalla.')),
    row(''),
    row(cell('Concepto') + cell('Importe')),
    row(cell('Ventas generadas') + cell(sum.generated / 100)),
    row(cell('Cobros recibidos en el periodo') + cell(sum.collected / 100)),
    row(cell('De ellos, ventas de meses anteriores') + cell(sum.prior / 100)),
    row(cell('Saldo pendiente de las ventas del mes') + cell(sum.credit / 100))
  ]
  return '<?xml version="1.0"?>' +
    '<?mso-application progid="Excel.Sheet"?>' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    sheet('Ventas', saleRows) + sheet('Gastos', expRows) + sheet('Resumen', resume) +
    '</Workbook>'
}
