/**
 * Virtual joystick (bottom-left) + jump button (bottom-right) for touch devices.
 * Small push = walk, medium = run, push to the edge = sprint.
 * Camera: drag with one finger anywhere else, pinch to zoom (OrbitControls).
 */
export function createTouchJoystick() {
  const state = { active: false, x: 0, y: 0, mag: 0, jump: false }; // x = right, y = forward, mag 0..1
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (!isTouch) return state;

  const css = document.createElement('style');
  css.textContent = `
    .joy { position: fixed; z-index: 5; width: 132px; height: 132px; border-radius: 50%;
      left: calc(24px + env(safe-area-inset-left, 0px)); bottom: calc(28px + env(safe-area-inset-bottom, 0px));
      background: rgba(255,255,255,0.18); border: 2px solid rgba(255,255,255,0.55);
      touch-action: none; user-select: none; -webkit-user-select: none; }
    .joy::after { content: ''; position: absolute; inset: 12%; border-radius: 50%; border: 1px dashed rgba(255,255,255,0.45); }
    .joy-knob { position: absolute; left: 50%; top: 50%; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%;
      background: rgba(255,255,255,0.8); box-shadow: 0 2px 8px rgba(0,0,0,0.25); transition: transform .12s; pointer-events: none; }
    .joy.on .joy-knob { transition: none; }
    .joy.sprint .joy-knob { background: rgba(140,255,190,0.95); }
    canvas { touch-action: none; }
    .jump-btn { position: fixed; z-index: 5; width: 84px; height: 84px; border-radius: 50%;
      right: calc(28px + env(safe-area-inset-right, 0px)); bottom: calc(52px + env(safe-area-inset-bottom, 0px));
      background: rgba(255,255,255,0.25); border: 2px solid rgba(255,255,255,0.7); color: #fff;
      font: 600 15px/1 system-ui, sans-serif; letter-spacing: .04em; text-shadow: 0 1px 3px rgba(0,0,0,.4);
      touch-action: none; user-select: none; -webkit-user-select: none; }
    .jump-btn.down { background: rgba(140,255,190,0.6); transform: scale(0.94); }`;
  document.head.appendChild(css);

  const base = document.createElement('div');
  base.className = 'joy';
  const knob = document.createElement('div');
  knob.className = 'joy-knob';
  base.appendChild(knob);
  document.body.appendChild(base);

  const jumpBtn = document.createElement('button');
  jumpBtn.className = 'jump-btn';
  jumpBtn.type = 'button';
  jumpBtn.textContent = 'Sprung';
  document.body.appendChild(jumpBtn);
  jumpBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    state.jump = true;
    jumpBtn.classList.add('down');
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) jumpBtn.addEventListener(ev, () => jumpBtn.classList.remove('down'));

  let id = null;
  const R = 52; // max knob travel in px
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
    base.classList.toggle('sprint', state.mag > 0.92);
  };
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    state.active = false;
    state.mag = state.x = state.y = 0;
    knob.style.transform = '';
    base.classList.remove('on', 'sprint');
  };
  base.addEventListener('pointerdown', (e) => {
    if (id !== null) return;
    id = e.pointerId;
    base.setPointerCapture(id);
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
