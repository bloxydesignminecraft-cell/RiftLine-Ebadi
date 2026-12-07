/**
 * Hardened keyboard, mouse & multi-touch input manager.
 * - Strict per-pointerId tracking on canvas so lifting another touch never cancels firing (الف-۲).
 * - Proper rebindable keybinds without stale default-key leaks or conflicts; Esc cancels capture (الف-۱۷).
 * - Tab = Scoreboard (ب-۱), I = Inventory, Esc / P = Pause (الف-۱۷).
 * - Prevents iOS pinch/double-tap zoom (الف-۷).
 */

export const DEFAULT_KEYBINDS = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  reload: 'KeyR',
  interact: 'KeyE',
  sprint: 'ShiftLeft',
  inventory: 'KeyI',
};

const FIXED_CODE_TO_ACTION = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Space: 'action',
  Tab: 'scoreboard',
  Escape: 'pause',
  KeyP: 'pause',
  ShiftRight: 'sprint',
  F3: 'debug',
};

const PREVENT_DEFAULT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Tab',
  'F3',
]);

export function formatKeyCode(code) {
  if (!code) return '?';
  return String(code)
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/Left$/, '')
    .replace(/Right$/, '')
    .toUpperCase();
}

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.heldCodes = new Set();
    this.heldActions = new Set();
    this.justPressedActions = new Set();
    this.justPressedCodes = new Set();
    this.wheelDelta = 0;
    this.keybinds = this._loadKeybinds();

    const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.isTouchDevice = isTouchDevice;
    this.lastPointerType = isTouchDevice ? 'touch' : 'mouse';

    this.mouse = {
      x: Math.round(window.innerWidth / 2),
      y: Math.round(window.innerHeight / 2),
      leftDown: false,
      justPressedLeft: false,
      rightDown: false,
      moved: !isTouchDevice, // Desktop has a visible crosshair even before first mouse move (الف-۱۷)
      activePointerId: null,
    };

    // Analog left stick & right aim/fire stick from TouchControls (الف-۱)
    this.virtualMove = null; // { x, y } with magnitude 0..1
    this.virtualAim = {
      active: false,
      angle: 0,
      firing: false,
      magnitude: 0,
    };

    this.onKeyCapture = null;
    this.onKeyCaptureCancel = null;
    this.blocked = false;

    this._bindEvents();
    this.focusCanvas();
  }

  _loadKeybinds() {
    try {
      const saved = JSON.parse(localStorage.getItem('tlr_keybinds') || '{}');
      return { ...DEFAULT_KEYBINDS, ...saved };
    } catch {
      return { ...DEFAULT_KEYBINDS };
    }
  }

  setKeybind(action, code) {
    if (!DEFAULT_KEYBINDS[action] || !code) return;
    // Prevent duplicate bindings: swap or clear any other action using this code (الف-۱۷)
    const prevCode = this.keybinds[action];
    for (const [otherAct, otherCode] of Object.entries(this.keybinds)) {
      if (otherAct !== action && otherCode === code) {
        this.keybinds[otherAct] = prevCode || '';
      }
    }
    this.keybinds[action] = code;
    this.heldActions.clear();
    this.heldCodes.clear();
    localStorage.setItem('tlr_keybinds', JSON.stringify(this.keybinds));
  }

  resetKeybinds() {
    this.keybinds = { ...DEFAULT_KEYBINDS };
    this.heldActions.clear();
    this.heldCodes.clear();
    localStorage.removeItem('tlr_keybinds');
  }

  getActionKeyLabel(action) {
    return formatKeyCode(this.keybinds[action] || DEFAULT_KEYBINDS[action]);
  }

  focusCanvas() {
    if (this.canvas && typeof this.canvas.focus === 'function') {
      this.canvas.focus({ preventScroll: true });
    }
  }

  _resolveAction(e) {
    const code = e.code;
    if (code) {
      // First check user-configured keybinds (so rebinding W stops W from moving up!)
      for (const [act, boundCode] of Object.entries(this.keybinds)) {
        if (boundCode === code) return act;
      }
      // Then check non-rebindable fixed keys
      if (FIXED_CODE_TO_ACTION[code]) return FIXED_CODE_TO_ACTION[code];
    }
    return null;
  }

  clearAll() {
    this.heldCodes.clear();
    this.heldActions.clear();
    this.justPressedActions.clear();
    this.justPressedCodes.clear();
    this.mouse.leftDown = false;
    this.mouse.rightDown = false;
    this.mouse.activePointerId = null;
    this.virtualMove = null;
    this.virtualAim.active = false;
    this.virtualAim.firing = false;
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
      // Lock browser zoom hotkeys (Ctrl/Cmd + / - / = / 0)
      if ((e.ctrlKey || e.metaKey) && (
        e.code === 'Equal' || e.code === 'Minus' ||
        e.code === 'NumpadAdd' || e.code === 'NumpadSubtract' ||
        e.code === 'Digit0' || e.code === 'Numpad0' ||
        e.key === '+' || e.key === '-' || e.key === '=' || e.key === '_' || e.key === '0'
      )) {
        e.preventDefault();
        return;
      }
      if (this.onKeyCapture) {
        e.preventDefault();
        if (e.code === 'Escape') {
          const cancelCb = this.onKeyCaptureCancel;
          this.onKeyCapture = null;
          this.onKeyCaptureCancel = null;
          if (cancelCb) cancelCb();
          return;
        }
        const cb = this.onKeyCapture;
        this.onKeyCapture = null;
        this.onKeyCaptureCancel = null;
        cb(e.code);
        return;
      }
      if (this.blocked) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (PREVENT_DEFAULT_CODES.has(e.code) || PREVENT_DEFAULT_CODES.has(e.key)) {
        e.preventDefault();
      }
      if (e.code) {
        if (!this.heldCodes.has(e.code)) {
          this.justPressedCodes.add(e.code);
        }
        this.heldCodes.add(e.code);
      }
      const action = this._resolveAction(e);
      if (action) {
        if (!this.heldActions.has(action)) {
          this.justPressedActions.add(action);
        }
        this.heldActions.add(action);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code) {
        this.heldCodes.delete(e.code);
      }
      const action = this._resolveAction(e);
      if (action) {
        this.heldActions.delete(action);
      }
    });

    window.addEventListener('blur', () => this.clearAll());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clearAll();
    });

    // Prevent iOS Safari pinch zoom & double-tap zoom (الف-۷)
    const preventZoom = (e) => {
      if (this.blocked) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      e.preventDefault();
    };
    document.addEventListener('gesturestart', preventZoom, { passive: false });
    document.addEventListener('gesturechange', preventZoom, { passive: false });
    document.addEventListener('gestureend', preventZoom, { passive: false });
    document.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches.length > 1) e.preventDefault();
    }, { passive: false });
    this.canvas.addEventListener('dblclick', preventZoom, { passive: false });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.lastPointerType = e.pointerType || 'mouse';
      this.focusCanvas();
      const rect = this.canvas.getBoundingClientRect();
      // Only let a single pointer own canvas mouse/tap aiming
      if (this.mouse.activePointerId !== null && e.pointerType === 'touch') {
        return;
      }
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      if (e.pointerType !== 'touch') {
        this.mouse.moved = true;
      }
      if (e.button === 0 || e.pointerType === 'touch') {
        this.mouse.activePointerId = e.pointerId;
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        if (!this.mouse.leftDown) this.mouse.justPressedLeft = true;
        // On touch devices, tapping canvas is only for opening chests (firing uses right aim stick)
        if (e.pointerType !== 'touch') {
          this.mouse.leftDown = true;
        }
      }
      if (e.button === 2) this.mouse.rightDown = true;
    });

    const releaseCanvasPointer = (e) => {
      // Strict per-pointerId check! Never let lifting left/right touch stick cancel canvas pointer or vice versa (الف-۲)
      if (e.pointerId === this.mouse.activePointerId) {
        this.mouse.leftDown = false;
        this.mouse.activePointerId = null;
      }
      if (e.pointerType !== 'touch' && e.button === 2) {
        this.mouse.rightDown = false;
      }
    };

    window.addEventListener('pointerup', releaseCanvasPointer);
    window.addEventListener('pointercancel', releaseCanvasPointer);
    this.canvas.addEventListener('lostpointercapture', releaseCanvasPointer);

    this.canvas.addEventListener('pointermove', (e) => {
      this.lastPointerType = e.pointerType || 'mouse';
      if (e.pointerType === 'touch') {
        if (this.mouse.activePointerId === null || e.pointerId !== this.mouse.activePointerId) return;
      }
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      if (e.pointerType !== 'touch') {
        this.mouse.moved = true;
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener(
      'wheel',
      (e) => {
        // Lock browser Ctrl/Meta + Scroll zoom
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          return;
        }
        if (Math.abs(e.deltaY) > 0) {
          this.wheelDelta += Math.sign(e.deltaY);
        }
      },
      { passive: false }
    );
  }

  isDown(action) {
    return this.heldActions.has(action);
  }

  isCodeDown(code) {
    return this.heldCodes.has(code);
  }

  consumePress(action) {
    if (this.justPressedActions.has(action)) {
      this.justPressedActions.delete(action);
      return true;
    }
    return false;
  }

  consumeCodePress(code) {
    if (this.justPressedCodes.has(code)) {
      this.justPressedCodes.delete(code);
      return true;
    }
    return false;
  }

  consumeWheel() {
    const d = this.wheelDelta;
    this.wheelDelta = 0;
    return d;
  }

  endFrame() {
    this.justPressedActions.clear();
    this.justPressedCodes.clear();
    this.mouse.justPressedLeft = false;
    this.wheelDelta = 0;
  }
}
