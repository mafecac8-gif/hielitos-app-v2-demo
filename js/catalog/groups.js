const GROUPS = {
  'Apertura de planta': [
    'Verificación visual máquina',
    'Revisión llantas camioneta (salida)',
    'Nivel de gasolina camioneta (salida)',
    'Revisión luces camioneta (salida)',
    'Revisión fugas en general',
    'Revisión conexiones eléctricas visuales',
    'Revisión bombas agua'
  ],
  'Producción y calidad': [
    'Registro de producción de hielo',
    'Medición de cloro residual libre',
    'Medición de sólidos disueltos totales (TDS)',
    'Medición de pH',
    'Medición de suavidad / dureza del agua',
    'Registro horas trabajadas — máquina de hielo',
    'Reporte inmediato fallas',
    'Verificación producción mensual',
    'Revisión sistema purificación',
    'Revisión rotoplas agua cruda',
    'Revisión aceite / refrigerante máquina de hielo',
    'Revisión estado membrana purificadora',
    'Inventario físico hielo',
    'Inventario bolsas/materiales',
    'Análisis microbiológico / coliformes',
    'Análisis físico-químico agua'
  ],
  'Limpieza y sanitización': [
    'Limpieza área producción',
    'Limpieza exterior máquina hielo',
    'Limpieza profunda producción',
    'Limpieza profunda condensador',
    'Limpieza / cambio filtros purificadora',
    'Limpieza unidad',
    'Fumigación'
  ],
  'Entregas y ruta': [
    'Registro de ventas y entregas',
    'Reportar devoluciones o bolsas rotas',
    'Revisión a fondo llantas (semanal)',
    'Revisión frenos (semanal)',
    'Revisión completa luces (semanal)',
    'Registro kilometraje'
  ],
  'Cierre de jornada': [
    'Auditoría ventas vs efectivo',
    'Reconciliación ventas vs cobros',
    'Revisión cuentas por cobrar',
    'Respaldo información/datos'
  ],
  'Servicios externos y conservadores': [
    'Limpieza conservadores campo',
    'Inspección física conservadores en campo',
    'Revisión estructura conservadores',
    'Fondo mantenimiento conservadores',
    'Servicio mayor máquina hielo',
    'Revisión instalación eléctrica',
    'Renovación seguro camioneta'
  ],
  'Administración del periodo': [
    'Auditoría gastos operativos',
    'Fondo mantenimiento máquinas',
    'Fondo mantenimiento planta',
    'Revisión rentabilidad clientes',
    'Revisión KPI general',
    'Retroalimentación operativa',
    'Revisión desempeño',
    'Revisión horarios/guardias',
    'Pago de luz',
    'Pago de agua',
    'Inventario general activos',
    'Verificación placas/documentos',
    'Presupuesto anual negocio',
    'Evaluación expansión negocio',
    'Auditoría financiera anual'
  ]
}

const BY_NAME = {}
for (const [group, names] of Object.entries(GROUPS)) {
  for (const name of names) BY_NAME[name] = group
}

export const JOURNEY_GROUPS = Object.keys(GROUPS)

export function groupFor(name) {
  return BY_NAME[name] || ''
}

export function assertAllGrouped(templates) {
  const missing = templates.filter(t => !BY_NAME[t.name]).map(t => t.name)
  if (missing.length) throw new Error('Actividades sin grupo: ' + missing.join(' | '))
  if (templates.length !== Object.keys(BY_NAME).length) {
    throw new Error('El agrupamiento no cubre las 62 actividades.')
  }
}
