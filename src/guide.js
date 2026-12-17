import { translatePage } from './i18n.js'
import guide from './guide-en.json' with { type: 'json' }

translatePage(document, guide)
