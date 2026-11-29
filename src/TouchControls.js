/**
 * Touch input (phones / tablets): virtual joystick bottom-left, jump button bottom-right.
 * Joystick push distance selects the speed: a little = walk, to the edge = run.
 * Returns a state object read by CharacterController: { active, x (right), y (forward), mag, jump }.
 */
export function createTouchControls() {
  const state = { active: false, x: 0, y: 0, mag: 0, jump: false };
  if (!(matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window)) return state;

  const css = document.createElement('style');
  css.textContent = `
    .tc-joy { position: fixed; z-index: 5; width: 132px; height: 132px; border-radius: 50%;
      left: calc(24px + env(safe-area-inset-left, 0px)); bottom: calc(28px + env(safe-area-inset-bottom, 0px));
      background: rgba(255,255,255,0.18); border: 2px solid rgba(255,255,255,0.6); touch-action: none; user-select: none; }
    .tc-knob { position: absolute; left: 50%; top: 50%; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%;
      background: rgba(255,255,255,0.85); box-shadow: 0 2px 8px rgba(0,0,0,0.25); pointer-events: none; transition: transform .12s; }
    .tc-joy.on .tc-knob { transition: none; }
    .tc-joy.fast .tc-knob { background: #ffb487; }
    .tc-jump { position: fixed; z-index: 5; width: 84px; height: 84px; border-radius: 50%;
      right: calc(28px + env(safe-area-inset-right, 0px)); bottom: calc(52px + env(safe-area-inset-bottom, 0px));
      background: rgba(255,255,255,0.25); border: 2px solid rgba(255,255,255,0.75); color: #fff;
      font: 600 15px/1 system-ui, sans-serif; text-shadow: 0 1px 3px rgba(0,0,0,.4); touch-action: none; user-select: none; }
    .tc-jump:active { background: rgba(255,180,135,0.6); }`;
  document.head.appendChild(css);

  const base = document.createElement('div');
  base.className = 'tc-joy';
  const knob = document.createElement('div');
  knob.className = 'tc-knob';
  base.appendChild(knob);
  document.body.appendChild(base);

  const jump = document.createElement('button');
  jump.className = 'tc-jump';
  jump.type = 'button';
  jump.textContent = 'Sprung';
  document.body.appendChild(jump);
  jump.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    state.jump = true;
  });

  const R = 52;
  let id = null;
  const move = (e) => {
    const r = base.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2);
    let dy = e.clientY - (r.top + r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx *= R / len;
      dy *= R / len;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const m = Math.min(1, len / R);
    state.mag = m < 0.15 ? 0 : m;
    state.x = dx / R;
    state.y = -dy / R;
    base.classList.toggle('fast', m > 0.9);
  };
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    Object.assign(state, { active: false, x: 0, y: 0, mag: 0 });
    knob.style.transform = '';
    base.classList.remove('on', 'fast');
  };
  base.addEventListener('pointerdown', (e) => {
    if (id !== null) return;
    id = e.pointerId;
    base.setPointerCapture?.(id);
    state.active = true;
    base.classList.add('on');
    move(e);
    e.preventDefault();
  });
  base.addEventListener('pointermove', (e) => e.pointerId === id && move(e));
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
  return state;
}
