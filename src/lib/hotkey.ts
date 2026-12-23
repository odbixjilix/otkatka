const MODIFIER_ORDER: Array<{ token: string; test: (e: KeyboardEvent) => boolean }> = [
  { token: "Ctrl", test: (e) => e.ctrlKey },
  { token: "Alt", test: (e) => e.altKey },
  { token: "Shift", test: (e) => e.shiftKey },
  { token: "Super", test: (e) => e.metaKey },
];

export function modifiersFromEvent(e: KeyboardEvent): string[] {
  return MODIFIER_ORDER.filter((m) => m.test(e)).map((m) => m.token);
}

const MODIFIER_CODES = new Set([
  "ControlLeft",
  "ControlRight",
  "ShiftLeft",
  "ShiftRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
]);

export function isModifierCode(code: string): boolean {
  return MODIFIER_CODES.has(code);
}

const CODE_TO_KEY: Record<string, string> = {
  Space: "Space",
  Enter: "Enter",
  NumpadEnter: "NumEnter",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
  PrintScreen: "PrintScreen",
  ScrollLock: "ScrollLock",
  Pause: "Pause",
  CapsLock: "CapsLock",
  NumLock: "NumLock",
  Comma: "Comma",
  Period: "Period",
  Slash: "Slash",
  Semicolon: "Semicolon",
  Quote: "Quote",
  BracketLeft: "BracketLeft",
  BracketRight: "BracketRight",
  Backslash: "Backslash",
  Minus: "Minus",
  Equal: "Equal",
  Backquote: "Backquote",
  NumpadAdd: "NumAdd",
  NumpadSubtract: "NumSubtract",
  NumpadMultiply: "NumMultiply",
  NumpadDivide: "NumDivide",
  NumpadDecimal: "NumDecimal",
  NumpadEqual: "NumEqual",
};

/** Код физической клавиши (`event.code`) -> токен, понятный бэкенду (`Alt+F10`, `Ctrl+Shift+S`). */
export function keyTokenFromCode(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit([0-9])$/.exec(code);
  if (m) return m[1];
  m = /^Numpad([0-9])$/.exec(code);
  if (m) return `Num${m[1]}`;
  m = /^F([0-9]{1,2})$/.exec(code);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 24) return `F${n}`;
  }
  return CODE_TO_KEY[code] ?? null;
}

export function isFunctionKeyToken(token: string): boolean {
  return /^F([1-9]|1[0-9]|2[0-4])$/.test(token);
}

const PRETTY: Record<string, string> = {
  Ctrl: "Ctrl",
  Control: "Ctrl",
  Alt: "Alt",
  Option: "Alt",
  Shift: "Shift",
  Super: "Win",
  Cmd: "Win",
  Command: "Win",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Space: "Space",
  Escape: "Esc",
  Esc: "Esc",
  Enter: "Enter",
  Tab: "Tab",
  Backspace: "⌫",
  Delete: "Del",
  Insert: "Ins",
  PageUp: "PgUp",
  PageDown: "PgDn",
  PrintScreen: "PrtSc",
  ScrollLock: "ScrLk",
  CapsLock: "Caps",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  NumEnter: "Num Enter",
  NumAdd: "Num +",
  NumSubtract: "Num −",
  NumMultiply: "Num ×",
  NumDivide: "Num /",
  NumDecimal: "Num .",
  NumEqual: "Num =",
};

export function prettyToken(token: string): string {
  if (PRETTY[token]) return PRETTY[token];
  let m = /^Key([A-Z])$/.exec(token);
  if (m) return m[1];
  m = /^Digit([0-9])$/.exec(token);
  if (m) return m[1];
  m = /^Numpad([0-9])$/.exec(token);
  if (m) return `Num ${m[1]}`;
  m = /^Num([0-9])$/.exec(token);
  if (m) return `Num ${m[1]}`;
  return token;
}

export function formatHotkeyParts(hotkey: string): string[] {
  return hotkey
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean)
    .map(prettyToken);
}
