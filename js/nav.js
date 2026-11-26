export function navItems(profile) {
  const items = [
    { id: 'inicio', label: 'Inicio', href: '#/inicio' },
    { id: 'ventas', label: 'Ventas', href: '#/ventas' },
    { id: 'finanzas', label: 'Finanzas', href: '#/finanzas' },
    { id: 'operaciones', label: 'Operaciones', href: '#/operaciones' },
    { id: 'admin', label: 'Administración', href: '#/admin' }
  ]
  if (profile === 'operator') return items.filter(i => i.id === 'inicio' || i.id === 'ventas' || i.id === 'operaciones')
  if (profile === 'supervisor') return items.filter(i => i.id !== 'admin')
  return items
}

export function canOpen(profile, route) {
  const id = String(route || 'inicio').replace(/^#/, '').split('/').filter(Boolean)[0] || 'inicio'
  return navItems(profile).some(item => item.id === id)
}
