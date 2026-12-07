export interface HotkeyBinding {
  /** Human-readable label shown in Settings, e.g. "Media Play/Pause", "Pause", "Ctrl+Shift+F13". */
  label: string;
  /** Web KeyboardEvent.code (used for in-app fallback / matching). */
  code: string;
  /** Win32 Virtual-Key code (0 = unbound). */
  vk: number;
  /** Win32 RegisterHotKey modifier bitmask: Alt=1, Ctrl=2, Shift=4. */
  mods: number;
}

export const MOD_ALT = 0x0001;
export const MOD_CONTROL = 0x0002;
export const MOD_SHIFT = 0x0004;

export const MEDIA_PLAY_PAUSE_BINDING: HotkeyBinding = {
  label: 'Media Play/Pause',
  code: 'MediaPlayPause',
  vk: 0xb3,
  mods: 0,
};

export type GlobalHotkeyAction = 'toggle' | 'next' | 'prev' | 'like';

export interface GlobalHotkeys {
  toggle: HotkeyBinding | null;
  next: HotkeyBinding | null;
  prev: HotkeyBinding | null;
  like: HotkeyBinding | null;
}

export const DEFAULT_GLOBAL_HOTKEYS: GlobalHotkeys = {
  toggle: { label: 'Ctrl+Alt+Space', code: 'Space', vk: 0x20, mods: MOD_CONTROL | MOD_ALT },
  next: { label: 'Ctrl+Alt+→', code: 'ArrowRight', vk: 0x27, mods: MOD_CONTROL | MOD_ALT },
  prev: { label: 'Ctrl+Alt+←', code: 'ArrowLeft', vk: 0x25, mods: MOD_CONTROL | MOD_ALT },
  like: { label: 'Ctrl+Alt+H', code: 'KeyH', vk: 0x48, mods: MOD_CONTROL | MOD_ALT },
};

const MODIFIER_CODES = new Set([
  'ControlLeft', 'ControlRight',
  'AltLeft', 'AltRight',
  'ShiftLeft', 'ShiftRight',
  'MetaLeft', 'MetaRight',
]);

const SPECIAL_VK: Record<string, { vk: number; label: string }> = {
  MediaPlayPause: { vk: 0xb3, label: 'Media Play/Pause' },
  MediaTrackNext: { vk: 0xb0, label: 'Media Next' },
  MediaTrackPrevious: { vk: 0xb1, label: 'Media Prev' },
  MediaStop: { vk: 0xb2, label: 'Media Stop' },
  AudioVolumeMute: { vk: 0xad, label: 'Volume Mute' },
  Pause: { vk: 0x13, label: 'Pause' },
  ScrollLock: { vk: 0x91, label: 'ScrollLock' },
  PrintScreen: { vk: 0x2c, label: 'PrintScreen' },
  Insert: { vk: 0x2d, label: 'Insert' },
  Delete: { vk: 0x2e, label: 'Delete' },
  Home: { vk: 0x24, label: 'Home' },
  End: { vk: 0x23, label: 'End' },
  PageUp: { vk: 0x21, label: 'PageUp' },
  PageDown: { vk: 0x22, label: 'PageDown' },
  Space: { vk: 0x20, label: 'Space' },
  Tab: { vk: 0x09, label: 'Tab' },
  Backspace: { vk: 0x08, label: 'Backspace' },
  ArrowUp: { vk: 0x26, label: '↑' },
  ArrowDown: { vk: 0x28, label: '↓' },
  ArrowLeft: { vk: 0x25, label: '←' },
  ArrowRight: { vk: 0x27, label: '→' },
  Backquote: { vk: 0xc0, label: '`' },
  Minus: { vk: 0xbd, label: '-' },
  Equal: { vk: 0xbb, label: '=' },
  BracketLeft: { vk: 0xdb, label: '[' },
  BracketRight: { vk: 0xdd, label: ']' },
  Backslash: { vk: 0xdc, label: '\\' },
  Semicolon: { vk: 0xba, label: ';' },
  Quote: { vk: 0xde, label: "'" },
  Comma: { vk: 0xbc, label: ',' },
  Period: { vk: 0xbe, label: '.' },
  Slash: { vk: 0xbf, label: '/' },
  NumpadMultiply: { vk: 0x6a, label: 'Num *' },
  NumpadAdd: { vk: 0x6b, label: 'Num +' },
  NumpadSubtract: { vk: 0x6d, label: 'Num -' },
  NumpadDecimal: { vk: 0x6e, label: 'Num .' },
  NumpadDivide: { vk: 0x6f, label: 'Num /' },
};

function codeToVk(code: string, key?: string): { vk: number; label: string } | null {
  if (SPECIAL_VK[code]) return SPECIAL_VK[code];
  if (key && SPECIAL_VK[key]) return SPECIAL_VK[key];

  // KeyA..KeyZ -> 0x41..0x5A
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return { vk: letter[1].charCodeAt(0), label: letter[1] };

  // Digit0..Digit9 -> 0x30..0x39
  const digit = /^Digit([0-9])$/.exec(code);
  if (digit) return { vk: digit[1].charCodeAt(0), label: digit[1] };

  // Numpad0..Numpad9 -> 0x60..0x69
  const num = /^Numpad([0-9])$/.exec(code);
  if (num) return { vk: 0x60 + Number(num[1]), label: `Num ${num[1]}` };

  // F1..F24 -> 0x70..0x87
  const fn = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code);
  if (fn) return { vk: 0x6f + Number(fn[1]), label: `F${fn[1]}` };

  return null;
}

/**
 * Converts a browser KeyboardEvent into a Win32-compatible HotkeyBinding.
 * Returns null for bare modifier presses or unsupported keys.
 */
export function eventToHotkeyBinding(
  e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
): HotkeyBinding | null {
  if (MODIFIER_CODES.has(e.code)) return null;
  const base = codeToVk(e.code, e.key);
  if (!base) return null;

  let mods = 0;
  const parts: string[] = [];
  if (e.ctrlKey) { mods |= MOD_CONTROL; parts.push('Ctrl'); }
  if (e.altKey) { mods |= MOD_ALT; parts.push('Alt'); }
  if (e.shiftKey) { mods |= MOD_SHIFT; parts.push('Shift'); }
  parts.push(base.label);

  return {
    label: parts.join('+'),
    code: e.code || e.key,
    vk: base.vk,
    mods,
  };
}

export function matchesHotkeyEvent(
  binding: HotkeyBinding,
  e: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
): boolean {
  if (e.code !== binding.code && e.key !== binding.code) return false;
  const wantCtrl = (binding.mods & MOD_CONTROL) !== 0;
  const wantAlt = (binding.mods & MOD_ALT) !== 0;
  const wantShift = (binding.mods & MOD_SHIFT) !== 0;
  return e.ctrlKey === wantCtrl && e.altKey === wantAlt && e.shiftKey === wantShift;
}
