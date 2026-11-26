import { blankState, createDemoState } from './engine/seed.js'

export const DEMO_KEY = 'hielitos_v2_demo_state_v4'
export const PRIVATE_KEY = 'hielitos_v2_private_v5'
const DB_NAME = 'hielitos_v2_private'

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('kv')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function savePrivateFile(text) {
  return idbPut('raw', text)
}

export function loadPrivateFile() {
  return db().then(base => new Promise((resolve, reject) => {
    const tx = base.transaction('kv', 'readonly')
    const req = tx.objectStore('kv').get('raw')
    req.onsuccess = () => resolve(req.result || '')
    req.onerror = () => reject(req.error)
  }))
}

function idbPut(key, value) {
  return db().then(base => new Promise((resolve, reject) => {
    const tx = base.transaction('kv', 'readwrite')
    tx.objectStore('kv').put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  }))
}

function idbGet(key) {
  return db().then(base => new Promise((resolve, reject) => {
    const tx = base.transaction('kv', 'readonly')
    const req = tx.objectStore('kv').get(key)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}

export function loadState() {
  try {
    const raw = localStorage.getItem(PRIVATE_KEY)
    if (!raw || raw === 'idb') return blankState()
    const parsed = JSON.parse(raw)
    if (!parsed || parsed.version !== 5) return blankState()
    delete parsed.menuOpen
    return parsed
  } catch (err) {
    return blankState()
  }
}

export function loadStateAsync() {
  if (localStorage.getItem(PRIVATE_KEY) !== 'idb') return Promise.resolve(loadState())
  return idbGet('state').then(parsed => {
    if (!parsed || parsed.version !== 5) return blankState()
    delete parsed.menuOpen
    return parsed
  }).catch(() => blankState())
}

export function saveState(state) {
  const raw = JSON.stringify(state)
  try {
    localStorage.setItem(PRIVATE_KEY, raw)
    return Promise.resolve()
  } catch (err) {
    localStorage.setItem(PRIVATE_KEY, 'idb')
    return idbPut('state', JSON.parse(raw)).catch(() => {
      throw new Error('Este navegador no pudo guardar la copia. El archivo original no se modificó.')
    })
  }
}

export function resetDemo() {
  localStorage.removeItem(DEMO_KEY)
  return createDemoState()
}
