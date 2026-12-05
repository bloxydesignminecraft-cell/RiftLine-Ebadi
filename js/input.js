/**
 * Hardened keyboard & mouse input manager.
 * - Uses e.code with e.key fallback for non-English keyboard layouts.
 * - Clears all held keys on window blur and document visibilitychange.
 * - Calls preventDefault() on Arrows, Space, Tab, and F3.
 * - Focuses canvas on load and click.
 */

const CODE_TO_ACTION = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'action',
  KeyR: 'reload',
  KeyE: 'interact',
  KeyI: 'inventory',
  Tab: 'inventory',
  KeyC: 'craft',
  Escape: 'pause',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  F3: 'debug',
};

const KEY_FALLBACK_TO_ACTION = {
  w: 'up',
  W: 'up',
  ArrowUp: 'up',
  s: 'down',
  S: 'down',
  ArrowDown: 'down',
  a: 'left',
  A: 'left',
  ArrowLeft: 'left',
  d: 'right',
  D: 'right',
  ArrowRight: 'right',
  ' ': 'action',
  r: 'reload',
  R: 'reload',
  e: 'interact',
  E: 'interact',
  i: 'inventory',
  I: 'inventory',
  Tab: 'inventory',
  c: 'craft',
  C: 'craft',
  Escape: 'pause',
  Shift: 'sprint',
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

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.heldCodes = new Set();
    this.heldActions = new Set();
    this.justPressedActions = new Set();
    this.justPressedCodes = new Set();
    this.wheelDelta = 0;

    this.mouse = {
      x: 0,
      y: 0,
      leftDown: false,
      justPressedLeft: false,
      rightDown: false,
      moved: false,
    };
    this.virtualMove = null;

    this._bindEvents();
    this.focusCanvas();
  }

  focusCanvas() {
    if (this.canvas && typeof this.canvas.focus === 'function') {
      this.canvas.focus({ preventScroll: true });
    }
  }

  _resolveAction(e) {
    if (e.code && CODE_TO_ACTION[e.code]) {
      return CODE_TO_ACTION[e.code];
    }
    if (e.key && KEY_FALLBACK_TO_ACTION[e.key]) {
      return KEY_FALLBACK_TO_ACTION[e.key];
    }
    return null;
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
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

    const clearAll = () => {
      this.heldCodes.clear();
      this.heldActions.clear();
      this.mouse.leftDown = false;
      this.mouse.rightDown = false;
    };

    window.addEventListener('blur', clearAll);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearAll();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.focusCanvas();
      if (e.button === 0) {
        if (!this.mouse.leftDown) this.mouse.justPressedLeft = true;
        this.mouse.leftDown = true;
      }
      if (e.button === 2) this.mouse.rightDown = true;
    });

    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.mouse.leftDown = false;
      if (e.button === 2) this.mouse.rightDown = false;
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      this.mouse.moved = true;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) > 0) {
          this.wheelDelta += Math.sign(e.deltaY);
        }
      },
      { passive: true }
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
