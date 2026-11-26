function norm(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function parseQty(text) {
  const match = text.match(/\((\d+)\s*\)/) || text.match(/(\d+)\s*bolsas/)
  if (!match) return null
  const qty = Number(match[1])
  return Number.isInteger(qty) && qty > 0 ? qty : null
}

function row(suggested, confidence, status, reason, qty, unit, qtyKind) {
  return {
    suggested,
    confidence,
    status,
    reason,
    qty: qty || null,
    unit: unit == null ? null : Math.round(unit * 100) / 100,
    qtyKind: qty ? (qtyKind || 'confirmada') : null
  }
}

const EVER_PRICES = [1500, 1600, 1700, 1800]

function daysApart(a, b) {
  return Math.abs(Date.parse(a) - Date.parse(b)) / 86400000
}

export function estimateEverQty(amountPesos, date, knownUnits, commentQty) {
  const cents = Math.round(Number(amountPesos) * 100)
  if (!Number.isInteger(cents) || cents <= 0) return null
  if (commentQty && cents % commentQty === 0) {
    const unitCents = cents / commentQty
    if (unitCents >= 1200 && unitCents <= 2200) {
      return {
        qty: commentQty,
        unit: unitCents / 100,
        qtyKind: 'estimada',
        reason: 'La cantidad sale del comentario de inventario de ese día y el importe cuadra.'
      }
    }
  }
  const fits = EVER_PRICES.filter(price => cents % price === 0).map(price => ({
    unit: price / 100,
    qty: cents / price
  }))
  if (!fits.length) {
    return { qty: null, unit: null, qtyKind: null, reason: 'Es hielo Ever, pero el importe no cuadra con un precio de $15 a $18. La cantidad no se estimó.' }
  }
  if (fits.length === 1) {
    return {
      qty: fits[0].qty,
      unit: fits[0].unit,
      qtyKind: 'estimada',
      reason: 'No trae cantidad. El importe cuadra con $' + fits[0].unit.toFixed(2) + ' por bolsa, precio ya registrado en Ever.'
    }
  }
  const nearby = (knownUnits || []).filter(item => item.date && daysApart(item.date, date) <= 21)
  const pool = nearby.length ? nearby : (knownUnits || [])
  const counts = {}
  pool.forEach(item => { counts[item.unit] = (counts[item.unit] || 0) + 1 })
  const ranked = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || Number(a) - Number(b))
  const chosen = fits.find(item => String(item.unit) === ranked[0]) || fits[0]
  return {
    qty: chosen.qty,
    unit: chosen.unit,
    qtyKind: 'estimada',
    reason: 'No trae cantidad y el importe cuadra con más de un precio. Se usó $' + chosen.unit.toFixed(2) + ' por bolsa, el más frecuente en las compras cercanas. Es una estimación.'
  }
}

export function classifyExpense(text, amountPesos) {
  const t = norm(text)
  const amount = Number(amountPesos)
  const qty = parseQty(t)
  const unit = qty && Number.isFinite(amount) ? amount / qty : null
  const iceName = /ever|hielo|leonela/.test(t)
  const bagWord = /bolsas?/.test(t)

  if (/gasolina/.test(t)) return row('gasolina', 'alta', 'aplicada', 'El texto dice gasolina.', qty, unit)
  if (/cfe|pago cfe|\bluz\b|luz local|luz alejo/.test(t) && !/compostura|cables/.test(t)) {
    return row('electricidad', 'alta', 'aplicada', 'Es un pago de luz.', qty, unit)
  }
  if (/pago agua|\bagua\b/.test(t) && !/purik/.test(t)) return row('agua', 'alta', 'aplicada', 'Es un pago de agua.', qty, unit)
  if (/byd|mensualidad carro|pago carro/.test(t)) return row('financiamiento', 'alta', 'aplicada', 'Es la mensualidad del vehículo, no un gasto de la planta.', qty, unit)
  if (/anticipo conservador|conservadores/.test(t)) return row('activo', 'alta', 'aplicada', 'Es un anticipo de equipo. No se cargó como gasto del mes.', qty, unit)
  if (/reparacion icema|material reparacion icema/.test(t)) return row('reparacion_extra', 'alta', 'aplicada', 'El texto la relaciona con la reparación de la máquina.', qty, unit)
  if (/oxicorte|valvula expansion/.test(t)) return row('reparacion_extra', 'alta', 'aplicada', 'Confirmado para el demo: forma parte de la misma reparación de la máquina en octubre.', qty, unit)
  if (/instalacion regulador/.test(t)) return row('activo', 'media', 'pendiente', 'Parece instalación de equipo. Solo el pago del 5 de agosto se suma al activo.', qty, unit)
  if (/ever/.test(t) && qty) {
    return row('hielo_externo', 'alta', 'aplicada', 'Ever es hielo comprado para reventa. La cantidad viene escrita en el gasto.', qty, unit, 'confirmada')
  }
  if (/ever/.test(t)) return row('hielo_externo', 'alta', 'aplicada', 'Ever es hielo comprado para reventa. La cantidad no venía escrita.', null, null)
  if (iceName && qty && unit >= 12 && unit <= 22) {
    return row('hielo_externo', 'alta', 'aplicada', 'Trae cantidad y el costo por bolsa queda entre $12 y $22. No se trató como bolsa vacía.', qty, unit, 'confirmada')
  }
  if (/mendoza/.test(t) && qty && unit >= 10 && unit <= 22) {
    return row('hielo_externo', 'media', 'pendiente', 'Probable hielo de reventa. Sigue pendiente de confirmación definitiva.', qty, unit)
  }
  if (/compra de bolsas|compra bolsas/.test(t)) {
    return row('empaque', 'baja', 'pendiente', 'Falta confirmar si son bolsas vacías y cuántas son. No se inventó la cantidad.', null, null)
  }
  if (/ligas|cloro/.test(t)) return row('insumos', 'alta', 'aplicada', 'Es un insumo de empaque o de planta.', qty, unit)
  if (/laboratorio|analisis/.test(t)) return row('sanitario', 'alta', 'aplicada', 'Es un análisis o laboratorio.', qty, unit)
  if (/herramienta|pala para hielo|sthil/.test(t)) return row('herramienta', 'alta', 'aplicada', 'Es herramienta.', qty, unit)
  if (/plomero|electricista|purik|bomba |membrana|compostura|servicio ing/.test(t)) {
    return row('mant_correctivo', 'media', 'aplicada', 'Es un arreglo o servicio. No se marcó como reparación extraordinaria.', qty, unit)
  }
  if (/mes de |semana |embolsado|nomina|sueldo/.test(t)) return row('mano_obra', 'media', 'aplicada', 'Parece pago de trabajo. El respaldo no trae un recibo de nómina.', qty, unit)
  if (/gas para icema/.test(t)) return row('insumos', 'media', 'aplicada', 'Es gas de la máquina. No se repartió por bolsa.', qty, unit)
  if (bagWord && !/llanta|gasolina|liga|buscar/.test(t) && (unit == null || unit < 8)) {
    return row('empaque', qty ? 'alta' : 'baja', qty ? 'aplicada' : 'pendiente', qty ? 'El costo por bolsa es de empaque, no de hielo terminado.' : 'Dice bolsas, pero no trae cantidad. No se inventó el inventario.', qty, unit)
  }
  if (/pozol|cena|pan a /.test(t)) return row('administrativo', 'baja', 'pendiente', 'Es un gasto menor sin una clase clara.', qty, unit)
  return row('otro', 'baja', 'pendiente', 'El texto no alcanza para clasificarlo.', qty, unit)
}

export function buildRepairEvents(expenses) {
  const related = expenses.filter(e => e.suggested === 'reparacion_extra')
  const groups = new Map()
  related.forEach(e => {
    const key = e.date.slice(0, 7)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(e)
  })
  return Array.from(groups.entries()).map(([month, rows]) => {
    const confirmed = rows.filter(e => e.review === 'aplicada')
    const pending = rows.filter(e => e.review !== 'aplicada')
    return {
      id: 'REP-' + month,
      equipment: 'Máquina de hielo',
      month,
      date: rows.map(e => e.date).sort()[0],
      reason: 'Reparación de la máquina. En octubre incluye los dos oxicortes y la válvula. Las fechas de pago no se movieron.',
      confirmedCents: confirmed.reduce((n, e) => n + e.cents, 0),
      pendingCents: pending.reduce((n, e) => n + e.cents, 0),
      expenseIds: rows.map(e => e.id),
      spreadMonths: 12,
      simulation: true,
      returned: ''
    }
  })
}
