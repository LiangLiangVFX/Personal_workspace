/* 内联 SVG 图标库（Phosphor 风格 1.5px 描边 + Simple Icons 品牌兜底，<15KB） */

const S = (body) => body;

const ICONS = {
  home: S('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>'),
  robot: S('<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 14h.01M15 14h.01M9.5 17h5"/><circle cx="12" cy="3" r="1"/>'),
  game: S('<path d="M7 8h10a5 5 0 0 1 4.6 7l-1 2a2.5 2.5 0 0 1-4.2.6L15 16H9l-1.4 1.6a2.5 2.5 0 0 1-4.2-.6l-1-2A5 5 0 0 1 7 8Z"/><path d="M8 11v4M6 13h4"/><circle cx="15.5" cy="12" r="1"/><circle cx="17.5" cy="14" r="1"/>'),
  film: S('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>'),
  package: S('<path d="M12 3 3 7.5v9L12 21l9-4.5v-9L12 3Z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>'),
  wrench: S('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.2-.5-.5-2.2 2.2-2.8Z"/>'),
  bolt: S('<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>'),
  sparkle: S('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>'),
  lightbulb: S('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2h5c.1-.8.5-1.5 1.1-2A6 6 0 0 0 12 3Z"/>'),
  inbox: S('<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5l2-8Z"/>'),
  upload: S('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),
  download: S('<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>'),
  star: S('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z"/>'),
  clock: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'),
  calendar: S('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
  'book-open': S('<path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2ZM12 6v14"/>'),
  search: S('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
  globe: S('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18-3-3-3-15 0-18Z"/>'),
  diamond: S('<path d="m12 3 9 9-9 9-9-9 9-9Z"/>'),
  bag: S('<path d="M5 8h14l1 12H4L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>'),
  cart: S('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M3 4h2l2.4 11h11L21 7H6"/>'),
  palette: S('<path d="M12 3a9 9 0 0 0 0 18c1.5 0 2.5-1 2.5-2.2 0-.7-.3-1.2-.7-1.7-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4-4-7-9-7Z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/>'),
  sun: S('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: S('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z"/>'),
  warning: S('<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/>'),
  'x-circle': S('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'),
  'check-circle': S('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
  clipboard: S('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4"/>'),
  note: S('<path d="M5 3h14v18H5zM8 8h8M8 12h8M8 16h5"/>'),
  image: S('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5L5 20"/>'),
  timer: S('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6"/>'),
  refresh: S('<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>'),
  lock: S('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
  unlock: S('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2"/>'),
  brain: S('<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-1 5.8V16a3 3 0 0 0 4 2.8V4ZM15 4a3 3 0 0 1 3 3 3 3 0 0 1 1 5.8V16a3 3 0 0 1-4 2.8V4Z"/>'),
  cube: S('<path d="m12 2 8 4.5v11L12 22l-8-4.5v-11L12 2Z"/><path d="m4 6.5 8 4.5 8-4.5M12 11v11"/>'),
  flag: S('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  flame: S('<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9Z"/>'),
  scissors: S('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8.5 20 20M8.5 15.5 20 4"/>'),
  toolbox: S('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18M10 13v2h4v-2"/>'),
  laptop: S('<rect x="4" y="4" width="16" height="11" rx="2"/><path d="M2 19h20"/>'),
  'arrow-up-right': S('<path d="M7 17 17 7M8 7h9v9"/>'),
  'arrow-up': S('<path d="M12 20V4M6 10l6-6 6 6"/>'),
  'arrow-down': S('<path d="M12 4v16M6 14l6 6 6-6"/>'),
  'arrow-right': S('<path d="M4 12h16M14 6l6 6-6 6"/>'),
  'arrow-left': S('<path d="M20 12H4M10 6l-6 6 6 6"/>'),
  folder: S('<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z"/>'),
  'folder-open': S('<path d="M3 7V5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v2"/><path d="M3 9h18l-2 9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9Z"/>'),
  pencil: S('<path d="M4 20h4L20 8l-4-4L4 16v4ZM14 6l4 4"/>'),
  trash: S('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
  undo: S('<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>'),
  shield: S('<path d="M12 3 4 6v6c0 4.5 3 7.8 8 9 5-1.2 8-4.5 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/>'),
  shuffle: S('<path d="M3 7h3c4 0 6 10 10 10h5M18 14l3 3-3 3M3 17h3c1.5 0 2.7-1.4 3.8-3.2M14.2 9.2C15 8 16 7 18 7h3M18 4l3 3-3 3"/>'),
  broom: S('<path d="m14 4 6 6M11 7l6 6-6 8H4l4-8 3-6Z"/>'),
  compass: S('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>'),
  copy: S('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  cloud: S('<path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 9.5 4.5 4.5 0 0 0 7 18Z"/>'),
  'cloud-up': S('<path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 9.5 4.5 4.5 0 0 0 7 18Z"/><path d="M12 16v-5M9.5 13.5 12 11l2.5 2.5"/>'),
  'cloud-down': S('<path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 9.5 4.5 4.5 0 0 0 7 18Z"/><path d="M12 11v5M9.5 13.5 12 16l2.5-2.5"/>'),
  stethoscope: S('<path d="M6 3v6a4 4 0 0 0 8 0V3M10 13v2a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="10" r="2"/>'),
  bookmark: S('<path d="M6 3h12v18l-6-4-6 4V3Z"/>'),
  tag: S('<path d="M3 12V4h8l10 10-8 8L3 12Z"/><circle cx="8" cy="8" r="1.5"/>'),
  keyboard: S('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>'),
  stop: S('<rect x="5" y="5" width="14" height="14" rx="2"/>'),
  pause: S('<path d="M8 5v14M16 5v14"/>'),
  hourglass: S('<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 0M7 21c0-5 10-5 10 0"/>'),
  check: S('<path d="m5 12 4.5 4.5L19 7"/>'),
  x: S('<path d="M6 6l12 12M18 6 6 18"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  camera: S('<path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.5"/>'),
  sunrise: S('<path d="M3 18h18M6 14a6 6 0 0 1 12 0M12 4v4M5 8l1.5 1.5M19 8l-1.5 1.5"/>'),
  coffee: S('<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8ZM17 9h2a2.5 2.5 0 0 1 0 5h-2M6 3v2M10 3v2M14 3v2"/>'),
  'cloud-sun': S('<path d="M7 18h9a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 6.5 10 4 4 0 0 0 7 18Z"/><path d="M17 4v2M21 8h-2M19.5 5.5 18 7"/>'),
  fog: S('<path d="M4 10h16M3 14h18M5 18h14M7 6h10"/>'),
  'cloud-rain': S('<path d="M7 15h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 6.5 4.5 4.5 0 0 0 7 15Z"/><path d="M8 18v2M12 18v3M16 18v2"/>'),
  'cloud-snow': S('<path d="M7 15h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 6.5 4.5 4.5 0 0 0 7 15Z"/><path d="M8 19h.01M12 21h.01M16 19h.01"/>'),
  'cloud-lightning': S('<path d="M7 15h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 6.5 4.5 4.5 0 0 0 7 15Z"/><path d="m12 15-2 4h3l-2 4"/>'),
  save: S('<path d="M5 3h11l4 4v14H5V3Z"/><path d="M8 3v6h7V3M8 21v-7h8v7"/>'),
  'map-pin': S('<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/>'),
  music: S('<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  command: S('<path d="M8 8h8v8H8z"/><path d="M8 8a2.5 2.5 0 1 0-2.5 2.5H8M16 8a2.5 2.5 0 1 1 2.5 2.5H16M8 16a2.5 2.5 0 1 1-2.5-2.5H8M16 16a2.5 2.5 0 1 0 2.5-2.5H16"/>'),
  'panel-right': S('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>'),
  drag: S('<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>'),
  link: S('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>'),
  chart: S('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  circle: S('<circle cx="12" cy="12" r="8"/>')
};

const BRAND_ICONS = {
  github: '<path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/>',
  google: '<path d="M12 11v2.4h5.7c-.2 1.5-1.8 4.4-5.7 4.4a6.2 6.2 0 1 1 0-12.4c1.8 0 3 .8 3.7 1.4l2-1.9A9.3 9.3 0 1 0 12 21.3c5.4 0 8.9-3.8 8.9-9.1 0-.6-.1-1.1-.2-1.2H12Z"/>',
  bilibili: '<path d="M4 6h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm2-4 3 4h6l3-4 1.5 1-2.3 3H4.8L2.5 3 4 2Zm2 8a1 1 0 0 0-1 1v3a1 1 0 0 0 2 0v-3a1 1 0 0 0-1-1Zm8 0a1 1 0 0 0-1 1v3a1 1 0 0 0 2 0v-3a1 1 0 0 0-1-1Z"/>'
};

export const EMOJI_TO_ICON = {
  '🏠': 'home', '🤖': 'robot', '🎮': 'game', '🎬': 'film', '📦': 'package', '🛠': 'wrench',
  '⚡': 'bolt', '✨': 'sparkle', '💡': 'lightbulb', '📥': 'inbox', '📤': 'upload', '⭐': 'star', '☆': 'star',
  '🕒': 'clock', '📚': 'book-open', '🔍': 'search', '🔎': 'search', '🌍': 'globe', '🌐': 'globe', '💠': 'diamond',
  '🐙': 'github', '📺': 'bilibili', '🛍': 'bag', '🐶': 'cart', '🎨': 'palette', '☀': 'sun', '🌙': 'moon',
  '⚠': 'warning', '❌': 'x-circle', '✅': 'check-circle', '🎉': 'sparkle', '📋': 'clipboard', '📝': 'note',
  '🖼': 'image', '⏱': 'timer', '🔄': 'refresh', '🔐': 'lock', '🧠': 'brain', '🧊': 'cube', '🏴': 'flag',
  '🔥': 'flame', '✂': 'scissors', '🧰': 'toolbox', '💻': 'laptop', '🚀': 'arrow-up-right', '🗂': 'folder-open',
  '📁': 'folder', '📂': 'folder-open', '✏': 'pencil', '🗑': 'trash', '↩': 'undo', '🔓': 'unlock',
  '🛡': 'shield', '🔀': 'shuffle', '⬆': 'arrow-up', '⬇': 'arrow-down', '↑': 'arrow-up', '→': 'arrow-right',
  '🧹': 'broom', '🧭': 'compass', '📑': 'copy', '☁': 'cloud', '🩺': 'stethoscope', '🔖': 'bookmark',
  '🔭': 'compass', '🏷': 'tag', '⌨': 'keyboard', '⏹': 'stop', '⏸': 'pause', '⏳': 'hourglass', '✓': 'check',
  '✕': 'x', '＋': 'plus', '↗': 'arrow-up-right', '🌅': 'sunrise', '🍱': 'coffee', '🌆': 'sunrise', '⛅': 'cloud-sun',
  '🌫': 'fog', '🌧': 'cloud-rain', '❄': 'cloud-snow', '🌦': 'cloud-sun', '⛈': 'cloud-lightning', '🌤': 'cloud-sun',
  '📷': 'camera', '🧨': 'sparkle', '📍': 'map-pin', '🎵': 'music', '💾': 'save', '📊': 'chart', '🔒': 'lock',
  '⌘': 'command', '◧': 'panel-right', '⠿': 'drag', '▾': 'arrow-down', '↕': 'drag', '⇄': 'shuffle'
};

const EMOJI_CHAR = '[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u{2B00}-\\u{2BFF}\\u{2300}-\\u{23FF}\\u{2190}-\\u{21FF}]';
const EMOJI_CLUSTER_RE = new RegExp(`${EMOJI_CHAR}(?:\\uFE0F|\\u200D${EMOJI_CHAR})*`, 'gu');

export function normalizeIconName(name) {
  if (!name) return 'circle';
  if (ICONS[name] || BRAND_ICONS[name]) return name;
  const stripped = String(name).replace(/\uFE0F/g, '');
  if (EMOJI_TO_ICON[stripped]) return EMOJI_TO_ICON[stripped];
  if (EMOJI_TO_ICON[name]) return EMOJI_TO_ICON[name];
  return 'circle';
}

export function icon(name, opts = {}) {
  const key = normalizeIconName(name);
  const brand = !!BRAND_ICONS[key];
  const body = brand ? BRAND_ICONS[key] : ICONS[key] || ICONS.circle;
  const fill = opts.fill || brand;
  const cls = opts.class ? ` class="${opts.class}"` : '';
  const weight = opts.weight || 1.5;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${cls}>${body}</svg>`;
}

export function iconForEmoji(ch) {
  const clean = String(ch || '').replace(/\uFE0F|\u200D/g, '');
  if (EMOJI_TO_ICON[clean]) return EMOJI_TO_ICON[clean];
  if (clean.startsWith('🏴')) return 'flag';
  return 'circle';
}

/** 分离字符串开头的 Emoji 前缀，返回 { icon, text } */
export function splitEmojiPrefix(str) {
  const raw = String(str || '');
  const m = raw.match(new RegExp(`^(${EMOJI_CHAR}(?:\\uFE0F|\\u200D${EMOJI_CHAR})*)\\s*`, 'u'));
  if (!m) return { icon: '', text: raw };
  return { icon: iconForEmoji(m[1]), text: raw.slice(m[0].length) };
}

/** 将字符串中的 Emoji 替换为内联 SVG（其余文本 HTML 转义），用于 toast / 富文本提示 */
export function iconizeText(raw) {
  const text = String(raw ?? '');
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let out = '';
  let last = 0;
  EMOJI_CLUSTER_RE.lastIndex = 0;
  let m;
  while ((m = EMOJI_CLUSTER_RE.exec(text)) !== null) {
    out += esc(text.slice(last, m.index));
    out += `<span class="ico-inline">${icon(iconForEmoji(m[0]))}</span>`;
    last = m.index + m[0].length;
  }
  out += esc(text.slice(last));
  return out;
}

/** 将静态 HTML 中的 <span data-icon="name"> 占位水合为内联 SVG */
export function hydrateIcons(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('[data-icon]').forEach(el => {
    const name = el.getAttribute('data-icon');
    if (!name) return;
    el.innerHTML = icon(name, { fill: el.getAttribute('data-icon-fill') === 'true' });
    el.removeAttribute('data-icon');
  });
}

export const ENGINE_ICONS = {
  local: 'search',
  google: 'google',
  bing: 'diamond',
  github: 'github',
  bilibili: 'bilibili',
  taobao: 'bag',
  jd: 'cart'
};
