export function navItems(profile) {
  const items = [
    { id: 'inicio', label: 'Inicio', href: '#/inicio', icon: 'home' },
    { id: 'ventas', label: 'Ventas', href: '#/ventas', icon: 'bag' },
    { id: 'finanzas', label: 'Finanzas', href: '#/finanzas', icon: 'wallet' },
    { id: 'operaciones', label: 'Operación', href: '#/operaciones', icon: 'box' },
    { id: 'mas', label: 'Más', href: '#/mas', icon: 'more' }
  ]
  if (profile === 'operator') return items
  return items
}

export function canOpen(profile, route) {
  const id = String(route || 'inicio').replace(/^#/, '').split('/').filter(Boolean)[0] || 'inicio'
  if (id === 'admin') return profile === 'admin'
  return id === 'inicio' || id === 'ventas' || id === 'finanzas' || id === 'operaciones' || id === 'mas'
}
