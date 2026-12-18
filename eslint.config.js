// ESLint 9 flat config（需先执行 npm install 安装 devDependencies）
const browserGlobals = {
  window: 'readonly', document: 'readonly', navigator: 'readonly', chrome: 'readonly',
  localStorage: 'readonly', sessionStorage: 'readonly', console: 'readonly', CSS: 'readonly', Intl: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', queueMicrotask: 'readonly',
  fetch: 'readonly', URL: 'readonly', URLSearchParams: 'readonly', Blob: 'readonly',
  FileReader: 'readonly', Image: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly',
  AbortController: 'readonly', btoa: 'readonly', atob: 'readonly', structuredClone: 'readonly',
  OffscreenCanvas: 'readonly', createImageBitmap: 'readonly', crypto: 'readonly', performance: 'readonly',
  globalThis: 'readonly', Response: 'readonly', Headers: 'readonly', Request: 'readonly', indexedDB: 'readonly',
  MutationObserver: 'readonly', ResizeObserver: 'readonly', getComputedStyle: 'readonly', ImageData: 'readonly', Event: 'readonly'
};

export default [
  {
    ignores: ['node_modules/**', 'dist/**', '.workbuddy-ai/**', 'js/bookmarks-data.js']
  },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: browserGlobals
    },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-redeclare': 'error'
    }
  },
  {
    files: ['tests/**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...browserGlobals, process: 'readonly', HTMLElement: 'readonly', NodeFilter: 'readonly' }
    },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-redeclare': 'error'
    }
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...browserGlobals, process: 'readonly', Buffer: 'readonly' }
    },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-redeclare': 'error'
    }
  }
];
