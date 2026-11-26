/** Importes de póliza en centavos enteros. 1 peso = 100 centavos. */

export function parseMoneyToCents(input) {
  const s = String(input ?? '').trim().replace(/\s/g, '').replace(/\$/g, '').replace(/,/g, '')
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) {
    throw new Error('El importe admite como máximo dos decimales.')
  }
  const neg = s.startsWith('-')
  const body = neg ? s.slice(1) : s
  const parts = body.split('.')
  const whole = parts[0]
  const frac = parts[1] || ''
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2))
  if (!Number.isSafeInteger(cents)) throw new Error('Importe fuera de rango.')
  return neg ? -cents : cents
}

/** 1 peso = 10 000 diezmilésimas. Hasta 4 decimales exactos. */
export function parseUnitToTenThousandths(input) {
  const s = String(input ?? '').trim().replace(/\s/g, '').replace(/\$/g, '')
  if (!/^\d+(\.\d{1,4})?$/.test(s)) throw new Error('Costo unitario inválido.')
  const parts = s.split('.')
  const whole = parts[0]
  const frac = parts[1] || ''
  const units = Number(whole) * 10000 + Number((frac + '0000').slice(0, 4))
  if (!Number.isSafeInteger(units)) throw new Error('Costo fuera de rango.')
  return units
}

export function divRoundHalfAway(numerator, denominator) {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator <= 0) {
    throw new Error('No se puede redondear ese importe.')
  }
  const neg = numerator < 0
  const n = Math.abs(numerator)
  const q = Math.floor(n / denominator)
  const r = n % denominator
  const rounded = q + (r * 2 >= denominator ? 1 : 0)
  return neg ? -rounded : rounded
}

/** Centavos de una línea: cantidad × diezmilésimas / 100, half away from zero. */
export function lineCentsFromUnit(qty, tenThousandths) {
  if (!Number.isInteger(qty) || qty < 0) throw new Error('Cantidad inválida.')
  if (!Number.isInteger(tenThousandths) || tenThousandths < 0) throw new Error('Costo inválido.')
  return divRoundHalfAway(qty * tenThousandths, 100)
}

export function formatMXN(cents) {
  const n = Number.isInteger(cents) ? cents : 0
  const neg = n < 0
  const abs = Math.abs(n)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (neg ? '-$' : '$') + grouped + '.' + frac
}

export function assertCents(n, label) {
  if (!Number.isInteger(n)) throw new Error((label || 'Importe') + ' debe estar en centavos enteros.')
  return n
}
