export function monthOf(iso) {
  return String(iso || '').slice(0, 7)
}

export function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function lastDayOfMonth(month) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m, 0))
  return d.toISOString().slice(0, 10)
}

export function isoWeekKey(iso) {
  const d = new Date(iso + 'T00:00:00Z')
  const target = new Date(d)
  const day = d.getUTCDay() || 7
  target.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1))
  const week = Math.ceil((((target - yearStart) / 86400000) + 1) / 7)
  return target.getUTCFullYear() + '-W' + String(week).padStart(2, '0')
}

export function periodKey(freq, iso, customDays) {
  if (freq === 'Diaria') return iso
  if (freq === 'Semanal') return isoWeekKey(iso)
  if (freq === 'Mensual') return monthOf(iso)
  if (freq === 'Bimestral') {
    const [y, m] = monthOf(iso).split('-').map(Number)
    const idx = (y * 12 + (m - 1))
    const start = idx - (idx % 2)
    const yy = Math.floor(start / 12)
    const mm = (start % 12) + 1
    return yy + '-B' + String(mm).padStart(2, '0')
  }
  if (freq === 'Trimestral') {
    const [y, m] = monthOf(iso).split('-').map(Number)
    const q = Math.floor((m - 1) / 3) + 1
    return y + '-Q' + q
  }
  if (freq === 'Semestral') {
    const [y, m] = monthOf(iso).split('-').map(Number)
    return y + (m <= 6 ? '-S1' : '-S2')
  }
  if (freq === 'Anual') return iso.slice(0, 4)
  if (freq === 'Personalizada') {
    const n = customDays || 1
    const start = new Date('2026-01-01T00:00:00Z')
    const cur = new Date(iso + 'T00:00:00Z')
    const diff = Math.floor((cur - start) / 86400000)
    const bucket = Math.floor(diff / n)
    return 'C' + n + '-' + bucket
  }
  throw new Error('Frecuencia no reconocida: ' + freq)
}

export function dueDateFor(freq, iso) {
  if (freq === 'Diaria') return iso
  if (freq === 'Semanal') {
    const d = new Date(iso + 'T00:00:00Z')
    const day = d.getUTCDay() || 7
    return addDays(iso, 7 - day)
  }
  if (freq === 'Mensual' || freq === 'Bimestral' || freq === 'Trimestral' || freq === 'Semestral' || freq === 'Anual' || freq === 'Personalizada') {
    return lastDayOfMonth(monthOf(iso))
  }
  return iso
}
