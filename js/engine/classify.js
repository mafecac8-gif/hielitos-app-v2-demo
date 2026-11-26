function norm(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function parseQty(text) {
  const match = text.match(/\((\d+)\s*\)/) || text.match(/(\d+)\s*bolsas/)
  if (!match) return null
  const qty = Number(match[1])
  return Number.isInteger(qty) && qty > 0 ? qty : null
}

function row(suggested, confidence, status, reason, qty, unit) {
  return { suggested, confidence, status, reason, qty: qty || null, unit: unit == null ? null : Math.round(unit * 100) / 100 }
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
  if (/oxicorte|valvula expansion/.test(t)) return row('reparacion_extra', 'media', 'pendiente', 'Está cerca de la reparación de la máquina. Falta confirmar si es el mismo evento.', qty, unit)
  if (/instalacion regulador/.test(t)) return row('activo', 'media', 'pendiente', 'Parece instalación de equipo. No se capitalizó sola.', qty, unit)
  if (iceName && qty && unit >= 12 && unit <= 22) {
    return row('hielo_externo', 'alta', 'aplicada', 'Trae cantidad y el costo por bolsa queda entre $12 y $22. No se trató como bolsa vacía.', qty, unit)
  }
  if (iceName && !qty) return row('hielo_externo', 'media', 'pendiente', 'Menciona hielo o Ever, pero no trae una cantidad clara.', null, null)
  if (/mendoza/.test(t) && qty && unit >= 10 && unit <= 22) {
    return row('hielo_externo', 'media', 'pendiente', 'El costo por bolsa parece de hielo terminado, no de empaque. Falta confirmarlo.', qty, unit)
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
    const confirmed = rows.filter(e => e.confidence === 'alta')
    const pending = rows.filter(e => e.confidence !== 'alta')
    return {
      id: 'REP-' + month,
      equipment: 'Máquina de hielo',
      month,
      date: rows.map(e => e.date).sort()[0],
      reason: 'Reparación registrada en los gastos. El detalle de cada pieza está en los movimientos.',
      confirmedCents: confirmed.reduce((n, e) => n + e.cents, 0),
      pendingCents: pending.reduce((n, e) => n + e.cents, 0),
      expenseIds: rows.map(e => e.id),
      spreadMonths: 12,
      simulation: true,
      returned: ''
    }
  })
}
