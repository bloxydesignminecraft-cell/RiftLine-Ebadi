/**
 * Twin-Stick Pixel-Art Mobile Touch Controls:
 * - Left stick: true analog movement (speed proportional to drag distance, الف-۱)
 * - Right stick: 360° aim & auto-fire on drag, release stops firing (الف-۱)
 * - Separate per-pointerId tracking + pointercancel / lostpointercapture handling (الف-۲)
 * - Relative (%) saved positions clamped on resize & orientationchange (الف-۶)
 * - Left-handed mode, aim sensitivity, and gentle mobile auto-aim toggle (د-۵ & الف-۱)
 */
export class TouchControls {
  constructor(input) {
    this.input = input;
    this.isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

    this.root = document.getElementById('touch-controls');
    this.stickBase = document.getElementById('touch-stick');
    this.stickKnob = document.getElementById('touch-knob');
    this.aimBase = document.getElementById('touch-aim-stick');
    this.aimKnob = document.getElementById('touch-aim-knob');
    this.reloadBtn = document.getElementById('touch-reload');
    this.openBtn = document.getElementById('touch-open');
    this.sprintBtn = document.getElementById('touch-sprint');
    this.actionsWrap = document.getElementById('touch-buttons');
    this.editBanner = document.getElementById('touch-edit-banner');
    this.editDoneBtn = document.getElementById('touch-edit-done');

    this.movePointerId = null;
    this.moveOrigin = { x: 0, y: 0 };
    this.aimPointerId = null;
    this.aimOrigin = { x: 0, y: 0 };
    this.openPointerId = null;

    this.sprintActive = false;
    this.editMode = false;

    const savedVis = localStorage.getItem('tlr_touch_vis');
    this.visible = savedVis !== null ? savedVis === '1' : this.isTouch;

    this.scale = Number(localStorage.getItem('tlr_touch_scale') || 1);
    if (!Number.isFinite(this.scale)) this.scale = 1;

    this.leftHanded = localStorage.getItem('tlr_touch_lh') === '1';
    this.aimSensitivity = Number(localStorage.getItem('tlr_aim_sens') || 1);
    if (!Number.isFinite(this.aimSensitivity)) this.aimSensitivity = 1;
    this.autoAim = localStorage.getItem('tlr_auto_aim') !== '0'; // ON by default on mobile

    this._applySettings();
    this._bind();

    const onViewportChange = () => this._applySavedPositions();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', () => setTimeout(onViewportChange, 120));
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onViewportChange);
    }
  }

  _viewportSize() {
    const vv = window.visualViewport;
    return {
      w: Math.max(1, vv ? vv.width : window.innerWidth),
      h: Math.max(1, vv ? vv.height : window.innerHeight),
    };
  }

  _applySettings() {
    if (this.root) {
      this.root.classList.toggle('hidden', !this.visible);
      this.root.classList.toggle('left-handed', this.leftHanded);
      this.root.style.setProperty('--touch-scale', String(this.scale));
    }
    this._applySavedPositions();
  }

  _clampAndPlace(el, rx, ry) {
    if (!el) return;
    const { w, h } = this._viewportSize();
    const ew = el.offsetWidth || 104;
    const eh = el.offsetHeight || 104;
    const px = Math.max(8, Math.min(w - ew - 8, Math.round(rx * w)));
    const py = Math.max(52, Math.min(h - eh - 8, Math.round(ry * h)));
    el.style.left = `${px}px`;
    el.style.top = `${py}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
  }

  _applySavedPositions() {
    try {
      const pos = JSON.parse(localStorage.getItem('tlr_touch_pos_v2') || '{}');
      if (this.stickBase && pos.stick) {
        this._clampAndPlace(this.stickBase, pos.stick.rx, pos.stick.ry);
      }
      if (this.actionsWrap && pos.actions) {
        this._clampAndPlace(this.actionsWrap, pos.actions.rx, pos.actions.ry);
      }
    } catch {}
  }

  _savePosition(key, px, py) {
    try {
      const { w, h } = this._viewportSize();
      const pos = JSON.parse(localStorage.getItem('tlr_touch_pos_v2') || '{}');
      pos[key] = {
        rx: Math.max(0, Math.min(1, px / w)),
        ry: Math.max(0, Math.min(1, py / h)),
      };
      localStorage.setItem('tlr_touch_pos_v2', JSON.stringify(pos));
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
    this._applySavedPositions();
  }

  setLeftHanded(on) {
    this.leftHanded = Boolean(on);
    localStorage.setItem('tlr_touch_lh', this.leftHanded ? '1' : '0');
    this.resetLayout();
    if (this.root) this.root.classList.toggle('left-handed', this.leftHanded);
  }

  setAimSensitivity(s) {
    this.aimSensitivity = Math.max(0.5, Math.min(2.0, Number(s) || 1));
    localStorage.setItem('tlr_aim_sens', String(this.aimSensitivity));
  }

  setAutoAim(on) {
    this.autoAim = Boolean(on);
    localStorage.setItem('tlr_auto_aim', this.autoAim ? '1' : '0');
  }

  resetLayout() {
    localStorage.removeItem('tlr_touch_pos_v2');
    localStorage.removeItem('tlr_touch_pos');
    for (const el of [this.stickBase, this.actionsWrap]) {
      if (!el) continue;
      el.style.left = '';
      el.style.top = '';
      el.style.right = '';
      el.style.bottom = '';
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
    let dragId = null;
    let ox = 0;
    let oy = 0;
    el.addEventListener('pointerdown', (e) => {
      if (!this.editMode) return;
      e.preventDefault();
      e.stopPropagation();
      dragId = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch {}
      const r = el.getBoundingClientRect();
      ox = e.clientX - r.left;
      oy = e.clientY - r.top;
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== dragId || !this.editMode) return;
      const { w, h } = this._viewportSize();
      const nx = Math.max(8, Math.min(w - el.offsetWidth - 8, e.clientX - ox));
      const ny = Math.max(52, Math.min(h - el.offsetHeight - 8, e.clientY - oy));
      el.style.left = `${nx}px`;
      el.style.top = `${ny}px`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      this._savePosition(key, nx, ny);
    });
    const end = (e) => {
      if (e.pointerId === dragId) dragId = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  _bind() {
    this._makeDraggable(this.stickBase, 'stick');
    this._makeDraggable(this.actionsWrap, 'actions');

    if (this.editDoneBtn) {
      this.editDoneBtn.addEventListener('click', () => this.setEditMode(false));
    }

    // 1. LEFT STICK — Analog Movement
    if (this.stickBase) {
      this.stickBase.addEventListener('pointerdown', (e) => {
        if (this.editMode || this.movePointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        this.input.lastPointerType = 'touch';
        this.movePointerId = e.pointerId;
        try { this.stickBase.setPointerCapture(e.pointerId); } catch {}
        const r = this.stickBase.getBoundingClientRect();
        this.moveOrigin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        this._updateMoveStick(e.clientX, e.clientY);
      });

      this.stickBase.addEventListener('pointermove', (e) => {
        if (this.editMode || e.pointerId !== this.movePointerId) return;
        e.preventDefault();
        this._updateMoveStick(e.clientX, e.clientY);
      });

      const endMove = (e) => {
        if (e.pointerId !== this.movePointerId) return;
        this.movePointerId = null;
        this.input.virtualMove = null;
        if (this.stickKnob) {
          this.stickKnob.style.transform = 'translate(-50%, -50%)';
        }
      };
      this.stickBase.addEventListener('pointerup', endMove);
      this.stickBase.addEventListener('pointercancel', endMove);
      this.stickBase.addEventListener('lostpointercapture', endMove);
    }

    // 2. RIGHT STICK — 360° Aim + Auto-Fire on drag (الف-۱)
    if (this.aimBase) {
      this.aimBase.addEventListener('pointerdown', (e) => {
        if (this.editMode || this.aimPointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        this.input.lastPointerType = 'touch';
        this.aimPointerId = e.pointerId;
        try { this.aimBase.setPointerCapture(e.pointerId); } catch {}
        const r = this.aimBase.getBoundingClientRect();
        this.aimOrigin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        this.aimBase.classList.add('firing');
        this._updateAimStick(e.clientX, e.clientY, true);
      });

      this.aimBase.addEventListener('pointermove', (e) => {
        if (this.editMode || e.pointerId !== this.aimPointerId) return;
        e.preventDefault();
        this._updateAimStick(e.clientX, e.clientY, false);
      });

      const endAim = (e) => {
        if (e.pointerId !== this.aimPointerId) return;
        this.aimPointerId = null;
        this.input.virtualAim.active = false;
        this.input.virtualAim.firing = false;
        this.input.virtualAim.magnitude = 0;
        this.aimBase.classList.remove('firing');
        if (this.aimKnob) {
          this.aimKnob.style.transform = 'translate(-50%, -50%)';
        }
      };
      this.aimBase.addEventListener('pointerup', endAim);
      this.aimBase.addEventListener('pointercancel', endAim);
      this.aimBase.addEventListener('lostpointercapture', endAim);
    }

    // 3. RELOAD button
    if (this.reloadBtn) {
      this.reloadBtn.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        this.input.justPressedActions.add('reload');
      });
    }

    // 4. OPEN / REVIVE button (supports both tap to open chest and hold to revive teammate)
    if (this.openBtn) {
      this.openBtn.addEventListener('pointerdown', (e) => {
        if (this.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        this.openPointerId = e.pointerId;
        try { this.openBtn.setPointerCapture(e.pointerId); } catch {}
        this.input.justPressedActions.add('interact');
        this.input.heldActions.add('interact');
      });
      const releaseOpen = (e) => {
        if (e.pointerId !== this.openPointerId) return;
        this.openPointerId = null;
        this.input.heldActions.delete('interact');
      };
      this.openBtn.addEventListener('pointerup', releaseOpen);
      this.openBtn.addEventListener('pointercancel', releaseOpen);
      this.openBtn.addEventListener('lostpointercapture', releaseOpen);
    }

    // 5. RUN (Sprint toggle)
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

  _updateMoveStick(cx, cy) {
    const maxR = 36 * this.scale;
    const rawDx = cx - this.moveOrigin.x;
    const rawDy = cy - this.moveOrigin.y;
    const dist = Math.hypot(rawDx, rawDy);
    const nx = dist > 0 ? rawDx / dist : 0;
    const ny = dist > 0 ? rawDy / dist : 0;
    const clampedDist = Math.min(dist, maxR);
    const knobDx = nx * clampedDist;
    const knobDy = ny * clampedDist;

    if (this.stickKnob) {
      this.stickKnob.style.transform = `translate(calc(-50% + ${knobDx / this.scale}px), calc(-50% + ${knobDy / this.scale}px))`;
    }
    const deadzone = 5 * this.scale;
    if (dist < deadzone) {
      this.input.virtualMove = null;
    } else {
      // True analog magnitude in [0..1]; stays at full 1.0 when finger drags outside the stick circle
      const normMag = Math.min(1, (dist - deadzone) / Math.max(1, maxR - deadzone));
      this.input.virtualMove = {
        x: nx * normMag,
        y: ny * normMag,
      };
    }
  }

  _updateAimStick(cx, cy, isInitialDown) {
    const maxR = 36 * this.scale;
    let dx = (cx - this.aimOrigin.x) * this.aimSensitivity;
    let dy = (cy - this.aimOrigin.y) * this.aimSensitivity;
    const dist = Math.hypot(dx, dy);
    let drawDx = dx;
    let drawDy = dy;
    if (dist > maxR) {
      drawDx = (dx / dist) * maxR;
      drawDy = (dy / dist) * maxR;
    }
    if (this.aimKnob) {
      this.aimKnob.style.transform = `translate(calc(-50% + ${drawDx / this.scale}px), calc(-50% + ${drawDy / this.scale}px))`;
    }
    const deadzone = 8 * this.scale;
    if (dist >= deadzone) {
      this.input.virtualAim.active = true;
      this.input.virtualAim.angle = Math.atan2(dy, dx);
      this.input.virtualAim.magnitude = Math.min(1, dist / maxR);
      this.input.virtualAim.firing = true;
    } else if (isInitialDown) {
      // Quick tap on right stick fires in current facing direction
      this.input.virtualAim.active = true;
      this.input.virtualAim.firing = true;
      this.input.virtualAim.magnitude = 0;
    } else {
      this.input.virtualAim.firing = false;
    }
  }
}
