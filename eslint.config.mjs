import globals from 'globals';

// Errores reales (variables no definidas en el Worker, código inalcanzable, duplicados…).
// El frontend son scripts clásicos que comparten variables globales entre archivos, por eso allí no se exige no-undef.
const common = {
  'no-dupe-keys': 'error',
  'no-dupe-else-if': 'error',
  'no-unreachable': 'error',
  'no-unsafe-finally': 'error',
  'no-self-assign': 'error',
  'no-cond-assign': ['error', 'except-parens'],
  'no-func-assign': 'error',
  'no-const-assign': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error'
};

export default [
  { ignores: ['node_modules/**', 'dist/**', '.playwright-cli/**'] },
  {
    files: ['backend/src/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.worker } },
    rules: { ...common, 'no-undef': 'error', 'no-unused-vars': ['warn', { args: 'none' }] }
  },
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs', 'server.mjs', 'eslint.config.mjs'],
    // e2e.mjs ejecuta código dentro del navegador (page.evaluate), por eso también declara globales de browser.
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node, ...globals.browser } },
    rules: { ...common, 'no-undef': 'error' }
  },
  {
    files: ['*.js', 'assets/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.browser, ...globals.serviceworker } },
    rules: common
  }
];
