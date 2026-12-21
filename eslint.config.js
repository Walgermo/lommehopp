// Correctness only: no style rules (Prettier owns formatting). `npm run lint`.
import globals from 'globals'

const correctness = {
  'no-undef': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-const-assign': 'error',
  'no-func-assign': 'error',
  'no-import-assign': 'error',
  'no-self-assign': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'getter-return': 'error',
  'valid-typeof': 'error',
  'use-isnan': 'error',
  'no-compare-neg-zero': 'error',
  'no-dupe-else-if': 'error',
  'no-setter-return': 'error',
  'no-sparse-arrays': 'error',
  'no-unsafe-optional-chaining': 'error',
  'for-direction': 'error',
  'no-dupe-class-members': 'error',
  'no-obj-calls': 'error',
  'no-invalid-regexp': 'error',
}

export default [
  { ignores: ['dist/', 'node_modules/', 'artifacts/', 'public/', 'model/', 'supabase/', '**/*.min.js'] },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node, __RUSH_ENABLED__: 'readonly' },
    },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: correctness,
  },
  // Code passed to page.evaluate() runs in the page, where these globals exist.
  { files: ['test/**', 'tools/**'], languageOptions: { globals: { __GAME__: 'readonly' } } },
  { files: ['tools/bench-hytta.mjs'], languageOptions: { globals: { drawQueue: 'readonly' } } },
  {
    files: ['tools/check-park-audio.mjs'],
    languageOptions: { globals: { tracks: 'readonly', peak: 'readonly' } },
  },
  {
    files: ['tools/check-workshop.mjs'],
    languageOptions: { globals: { wind: 'readonly', notes: 'readonly' } },
  },
  {
    files: ['tools/render-card.mjs'],
    languageOptions: { globals: { poster: 'readonly', digit: 'readonly' } },
  },
]
