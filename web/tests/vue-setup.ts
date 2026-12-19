import { createRenderer } from 'vue'
import { createPinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import operations from '../src/i18n/locales/operations-en-US'
import history from '../src/i18n/locales/history-en-US'

// Supply Vue setup/injection without rendering a browser or simulating layout.
export function setup<T>(factory: () => T) {
  const renderer = createRenderer({
    createElement: () => ({}),
    createText: () => ({}),
    createComment: () => ({}),
    insert() {},
    remove() {},
    setText() {},
    setElementText() {},
    patchProp() {},
    parentNode: () => null,
    nextSibling: () => null
  })
  let controls!: T
  const app = renderer.createApp({
    setup() {
      controls = factory()
      return () => null
    }
  })
  app.use(createPinia()).use(
    createI18n({
      legacy: false,
      locale: 'en',
      messages: { en: { operations, history } },
      missingWarn: false,
      fallbackWarn: false
    })
  )
  app.mount({})
  return { controls, stop: () => app.unmount() }
}
