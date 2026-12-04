/**
 * Mobile touch controls: virtual movement joystick + Hit/Use & Sprint buttons.
 */
export class TouchControls {
  constructor(input) {
    this.input = input;
    this.isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.root = document.getElementById('touch-controls');
    this.stickBase = document.getElementById('touch-stick');
    this.stickKnob = document.getElementById('touch-knob');
    this.hitBtn = document.getElementById('touch-hit');
    this.sprintBtn = document.getElementById('touch-sprint');

    this.joyId = null;
    this.joyOrigin = { x: 0, y: 0 };
    this.moveVec = { x: 0, y: 0 };
    this.sprintActive = false;

    if (this.root && this.isTouch) {
      this.root.classList.remove('hidden');
    }
    this._bind();
  }

  _bind() {
    if (this.stickBase) {
      this.stickBase.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.joyId = e.pointerId;
        this.stickBase.setPointerCapture(e.pointerId);
        const r = this.stickBase.getBoundingClientRect();
        this.joyOrigin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        this._updateStick(e.clientX, e.clientY);
      });

      this.stickBase.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.joyId) return;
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
        e.preventDefault();
        this.input.heldActions.add('action');
        this.input.justPressedActions.add('action');
      });
      const releaseHit = () => this.input.heldActions.delete('action');
      this.hitBtn.addEventListener('pointerup', releaseHit);
      this.hitBtn.addEventListener('pointercancel', releaseHit);
    }

    if (this.sprintBtn) {
      this.sprintBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.sprintActive = !this.sprintActive;
        this.sprintBtn.classList.toggle('active', this.sprintActive);
        if (this.sprintActive) this.input.heldActions.add('sprint');
        else this.input.heldActions.delete('sprint');
      });
    }
  }

  _updateStick(cx, cy) {
    const maxR = 34;
    let dx = cx - this.joyOrigin.x;
    let dy = cy - this.joyOrigin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    if (this.stickKnob) {
      this.stickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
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
