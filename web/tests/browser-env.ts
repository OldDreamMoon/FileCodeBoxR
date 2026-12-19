import { beforeEach, afterEach, mock } from 'node:test'

export const storage = new Map<string, string>()
export const originalCrypto = globalThis.crypto

// Restore an existing stub before replacing it. Stacking mock.method on the
// same property can restore an earlier stub instead of the original method.
export const mockMethod: typeof mock.method = (target, name, ...args) => {
  const current = target[name] as { mock?: { restore: () => void } }
  current?.mock?.restore()
  return mock.method(target, name, ...args)
}
Object.assign(globalThis, {
  window: {
    isSecureContext: true,
    performance: globalThis.performance,
    location: new URL('https://front.test/box/'),
    dispatchEvent() {},
    open() {}
  },
  document: {
    baseURI: 'https://front.test/box/',
    // Vue initializes a template container even when a strategy test only
    // uses refs/watch. This fixture does not implement DOM rendering.
    createElement(tag: string) {
      if (tag !== 'template') throw new Error('DOM rendering is not available in strategy tests')
      return {}
    }
  },
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
    removeItem: (key: string) => {
      storage.delete(key)
    }
  }
})

beforeEach(() => {
  storage.clear()
  Object.defineProperty(globalThis, 'crypto', { value: originalCrypto, configurable: true })
  window.isSecureContext = true
})
afterEach(() => {
  mock.restoreAll()
})
