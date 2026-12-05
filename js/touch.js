/**
 * Pixel-art Mobile Touch Controls:
 * - 8-way virtual pixel D-Pad/Stick for smooth movement
 * - Pixel Reload (R), Open/Use (E), Sprint (RUN), and Fire buttons
 * - Customizable button scale (0.7x - 1.5x) and drag-to-reposition Edit Layout mode saved in localStorage
 */
export class TouchControls {
  constructor(input) {
    this.input = input;
    this.isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.root = document.getElementById('touch-controls');
    this.stickBase = document.getElementById('touch-stick');
    this.stickKnob = document.getElementById('touch-knob');
    this.hitBtn = document.getElementById('touch-hit');
    this.reloadBtn = document.getElementById('touch-reload');
    this.openBtn = document.getElementById('touch-open');
    this.sprintBtn = document.getElementById('touch-sprint');
    this.actionsWrap = document.getElementById('touch-buttons');
    this.editBanner = document.getElementById('touch-edit-banner');
    this.editDoneBtn = document.getElementById('touch-edit-done');

    this.joyId = null;
    this.joyOrigin = { x: 0, y: 0 };
    this.moveVec = { x: 0, y: 0 };
    this.sprintActive = false;
    this.editMode = false;

    const savedVis = localStorage.getItem('tlr_touch_vis');
    this.visible = savedVis !== null ? savedVis === '1' : this.isTouch;
    this.scale = Number(localStorage.getItem('tlr_touch_scale') || 1);
    if (!Number.isFinite(this.scale)) this.scale = 1;

    this._applySettings();
    this._bind();
  }

  _applySettings() {
    if (this.root) {
      this.root.classList.toggle('hidden', !this.visible);
      this.root.style.setProperty('--touch-scale', String(this.scale));
    }
    this._applySavedPositions();
  }

  _applySavedPositions() {
    try {
      const pos = JSON.parse(localStorage.getItem('tlr_touch_pos') || '{}');
      if (this.stickBase && pos.stick) {
        this.stickBase.style.left = `${pos.stick.x}px`;
        this.stickBase.style.top = `${pos.stick.y}px`;
        this.stickBase.style.bottom = 'auto';
      }
      if (this.actionsWrap && pos.actions) {
        this.actionsWrap.style.left = `${pos.actions.x}px`;
        this.actionsWrap.style.top = `${pos.actions.y}px`;
        this.actionsWrap.style.right = 'auto';
        this.actionsWrap.style.bottom = 'auto';
      }
    } catch {}
  }

  _savePosition(key, x, y) {
    try {
      const pos = JSON.parse(localStorage.getItem('tlr_touch_pos') || '{}');
      pos[key] = { x: Math.round(x), y: Math.round(y) };
      localStorage.setItem('tlr_touch_pos', JSON.stringify(pos));
    } catch {}
  }

  setVisible(v) {
    this.visible = Boolean(v);
    localStorage.setItem('tlr_touch_vis', this.visible ? '1' : '0');
    if (this.root) this.root.classList.toggle('hidden', !this.visible);
  }

  setScale(s) {
    this.scale = Math.max(0.7, Math.min(1.5, Number(s) || 1));
    localStorage.setItem('tlr_touch_scale', String(this.scale));
    if (this.root) this.root.style.setProperty('--touch-scale', String(this.scale));
  }

  resetLayout() {
    localStorage.removeItem('tlr_touch_pos');
    if (this.stickBase) {
      this.stickBase.style.left = '';
      this.stickBase.style.top = '';
      this.stickBase.style.bottom = '';
    }
    if (this.actionsWrap) {
      this.actionsWrap.style.left = '';
      this.actionsWrap.style.top = '';
      this.actionsWrap.style.right = '';
      this.actionsWrap.style.bottom = '';
    }
  }

  setEditMode(on) {
    this.editMode = Boolean(on);
    if (this.editMode) this.setVisible(true);
    if (this.root) this.root.classList.toggle('edit-mode', this.editMode);
    if (this.editBanner) this.editBanner.classList.toggle('hidden', !this.editMode);
  }

  _makeDraggable(el, key) {
    if (!el) return;
    let dragging = false;
    let ox = 0;
    let oy = 0;
    el.addEventListener('pointerdown', (e) => {
      if (!this.editMode) return;
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      el.setPointerCapture(e.pointerId);
      const r = el.getBoundingClientRect();
      ox = e.clientX - r.left;
      oy = e.clientY - r.top;
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging || !this.editMode) return;
      const nx = Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX - ox));
      const ny = Math.max(52, Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY - oy));
      el.style.left = `${nx}px`;
      el.style.top = `${ny}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      this._savePosition(key, nx, ny);
    });
    const end = () => { dragging = false; };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  _bind() {
    this._makeDraggable(this.stickBase, 'stick');
    this._makeDraggable(this.actionsWrap, 'actions');

    if (this.editDoneBtn) {
      this.editDoneBtn.addEventListener('click', () => this.setEditMode(false));
    }

    if (this.stickBase) {
      this.stickBase.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        this.joyId = e.pointerId;
        this.stickBase.setPointerCapture(e.pointerId);
        const r = this.stickBase.getBoundingClientRect();
        this.joyOrigin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        this._updateStick(e.clientX, e.clientY);
      });

      this.stickBase.addEventListener('pointermove', (e) => {
        if (this.editMode || e.pointerId !== this.joyId) return;
        this._updateStick(e.clientX, e.clientY);
      });

      const endStick = (e) => {
        if (e.pointerId !== this.joyId) return;
        this.joyId = null;
        this.moveVec = { x: 0, y: 0 };
        this.input.virtualMove = null;
        if (this.stickKnob) {
          this.stickKnob.style.transform = 'translate(-50%, -50%)';
        }
      };
      this.stickBase.addEventListener('pointerup', endStick);
      this.stickBase.addEventListener('pointercancel', endStick);
    }

    if (this.hitBtn) {
      this.hitBtn.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        this.input.heldActions.add('action');
        this.input.justPressedActions.add('action');
      });
      const releaseHit = () => this.input.heldActions.delete('action');
      this.hitBtn.addEventListener('pointerup', releaseHit);
      this.hitBtn.addEventListener('pointercancel', releaseHit);
    }

    if (this.reloadBtn) {
      this.reloadBtn.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        this.input.justPressedActions.add('reload');
      });
    }

    if (this.openBtn) {
      this.openBtn.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        this.input.justPressedActions.add('interact');
      });
    }

    if (this.sprintBtn) {
      this.sprintBtn.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        this.sprintActive = !this.sprintActive;
        this.sprintBtn.classList.toggle('active', this.sprintActive);
        if (this.sprintActive) this.input.heldActions.add('sprint');
        else this.input.heldActions.delete('sprint');
      });
    }
  }

  _updateStick(cx, cy) {
    const maxR = 36 * this.scale;
    let dx = cx - this.joyOrigin.x;
    let dy = cy - this.joyOrigin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    if (this.stickKnob) {
      this.stickKnob.style.transform = `translate(calc(-50% + ${dx / this.scale}px), calc(-50% + ${dy / this.scale}px))`;
    }
    if (dist < 6) {
      this.moveVec = { x: 0, y: 0 };
      this.input.virtualMove = null;
    } else {
      this.moveVec = { x: dx / maxR, y: dy / maxR };
      this.input.virtualMove = this.moveVec;
    }
  }
}
