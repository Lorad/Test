import * as THREE from 'three';

function canvasTex(w, h, draw, { repeatU = 1, repeatV = 1, wrap = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (wrap) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatU, repeatV);
  }
  return t;
}

/** Anime face decal. Canvas maps head-local x,y in [-0.1, 0.1] m. */
export function faceTexture() {
  return canvasTex(1024, 1024, (g, W) => {
    g.clearRect(0, 0, W, W);
    const S = W / 0.2; // px per metre
    const X = (x) => W / 2 + x * S;
    const Y = (y) => W / 2 - y * S;

    // blush
    for (const sx of [-1, 1]) {
      const grd = g.createRadialGradient(X(sx * 0.047), Y(-0.04), 0, X(sx * 0.047), Y(-0.04), 0.022 * S);
      grd.addColorStop(0, 'rgba(255,140,140,0.35)');
      grd.addColorStop(1, 'rgba(255,140,140,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(X(sx * 0.047), Y(-0.04), 0.024 * S, 0.012 * S, 0, 0, Math.PI * 2);
      g.fill();
    }

    for (const sx of [-1, 1]) {
      const cx = X(sx * 0.036);
      const cy = Y(-0.012);
      const ew = 0.0185 * S, eh = 0.024 * S;
      g.save();
      g.translate(cx, cy);
      g.scale(sx, 1);
      // eye white
      g.fillStyle = '#fbfbff';
      g.beginPath();
      g.moveTo(-ew, -eh * 0.35);
      g.quadraticCurveTo(-ew * 0.2, -eh * 1.05, ew * 1.05, -eh * 0.55);
      g.quadraticCurveTo(ew * 1.1, eh * 0.4, ew * 0.4, eh * 0.95);
      g.quadraticCurveTo(-ew * 0.6, eh * 1.05, -ew, -eh * 0.35);
      g.fill();
      g.save();
      g.clip();
      // iris
      const ir = g.createLinearGradient(0, -eh, 0, eh);
      ir.addColorStop(0, '#0d3b2a');
      ir.addColorStop(0.45, '#1f8a5a');
      ir.addColorStop(1, '#7fe0a0');
      g.fillStyle = ir;
      g.beginPath();
      g.ellipse(ew * 0.05, eh * 0.08, ew * 0.78, eh * 0.95, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#0a2a1e';
      g.lineWidth = 3;
      g.stroke();
      // pupil
      g.fillStyle = '#082016';
      g.beginPath();
      g.ellipse(ew * 0.05, eh * 0.05, ew * 0.33, eh * 0.45, 0, 0, Math.PI * 2);
      g.fill();
      // iris glow ring
      g.strokeStyle = 'rgba(160,255,190,0.6)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(ew * 0.05, eh * 0.35, ew * 0.55, 0.2, Math.PI - 0.2);
      g.stroke();
      // upper shadow from lid
      g.fillStyle = 'rgba(40,20,30,0.28)';
      g.fillRect(-ew * 1.2, -eh * 1.2, ew * 2.4, eh * 0.55);
      g.restore();
      // highlights
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(-ew * 0.3, -eh * 0.35, ew * 0.24, eh * 0.2, -0.4, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(ew * 0.38, eh * 0.45, ew * 0.1, 0, Math.PI * 2);
      g.fill();
      // upper lash line
      g.strokeStyle = '#3a1a18';
      g.lineCap = 'round';
      g.lineWidth = 0.0042 * S;
      g.beginPath();
      g.moveTo(-ew * 1.15, -eh * 0.25);
      g.quadraticCurveTo(-ew * 0.2, -eh * 1.15, ew * 1.15, -eh * 0.62);
      g.stroke();
      // outer lash flick
      g.lineWidth = 0.003 * S;
      g.beginPath();
      g.moveTo(ew * 1.0, -eh * 0.6);
      g.lineTo(ew * 1.45, -eh * 0.8);
      g.stroke();
      // lower lash
      g.lineWidth = 0.0014 * S;
      g.strokeStyle = '#7a3a30';
      g.beginPath();
      g.moveTo(-ew * 0.4, eh * 1.0);
      g.quadraticCurveTo(ew * 0.5, eh * 1.08, ew * 1.0, eh * 0.4);
      g.stroke();
      // eyebrow
      g.strokeStyle = '#8a3b33';
      g.lineWidth = 0.0028 * S;
      g.beginPath();
      g.moveTo(-ew * 0.9, -eh * 1.75);
      g.quadraticCurveTo(ew * 0.2, -eh * 2.15, ew * 1.35, -eh * 1.95);
      g.stroke();
      g.restore();
    }
    // nose hint
    g.strokeStyle = 'rgba(190,110,90,0.7)';
    g.lineWidth = 0.0012 * S;
    g.beginPath();
    g.moveTo(X(0.002), Y(-0.04));
    g.lineTo(X(-0.003), Y(-0.047));
    g.stroke();
    // confident smile
    g.strokeStyle = '#7a2e2a';
    g.lineWidth = 0.0016 * S;
    g.beginPath();
    g.moveTo(X(-0.012), Y(-0.064));
    g.quadraticCurveTo(X(0.0), Y(-0.071), X(0.013), Y(-0.062));
    g.stroke();
    g.beginPath();
    g.moveTo(X(0.013), Y(-0.062));
    g.lineTo(X(0.016), Y(-0.059));
    g.stroke();
  }, { wrap: false });
}

export function hairTexture() {
  return canvasTex(256, 512, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#8e3f3e');
    grd.addColorStop(0.08, '#c0625a');
    grd.addColorStop(0.2, '#e8958a'); // angel ring highlight
    grd.addColorStop(0.28, '#c66c62');
    grd.addColorStop(0.75, '#c46a5e');
    grd.addColorStop(1, '#e4a08c');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * w;
      g.strokeStyle = Math.random() < 0.5 ? 'rgba(90,30,40,0.25)' : 'rgba(255,200,190,0.18)';
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      g.moveTo(x, Math.random() * h * 0.3);
      g.lineTo(x + (Math.random() - 0.5) * 10, h);
      g.stroke();
    }
  });
}

export function capeTexture() {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#2aa6b4';
    g.fillRect(0, 0, w, h);
    // canvas v: top of canvas = v 1 (collar), bottom = v 0 (hem)
    g.fillStyle = '#1d4f86';
    g.fillRect(0, h - 34, w, 34);
    g.fillStyle = '#f4f1e8';
    g.fillRect(0, h - 26, w, 10);
    // little white stitched pattern
    g.fillStyle = '#e9f6f4';
    for (let x = 0; x < w; x += 32) {
      g.beginPath();
      g.moveTo(x, h - 34);
      g.lineTo(x + 16, h - 46);
      g.lineTo(x + 32, h - 34);
      g.fill();
    }
    g.fillStyle = '#1d4f86';
    g.fillRect(0, 0, w, 14);
    g.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 40; i++) g.fillRect(Math.random() * w, 20 + Math.random() * (h - 80), 2, 30);
  });
}

export function sleeveTexture() {
  // white fabric with pink-red zigzag trim + fringe (alpha) at v=0
  return canvasTex(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#f7f3ee';
    g.fillRect(0, 0, w, h - 40);
    // fringe
    for (let x = 0; x < w; x += 8) {
      g.fillRect(x + 1, h - 40, 5, 26 + (x % 16 ? 8 : 0));
    }
    g.strokeStyle = '#d9576a';
    g.lineWidth = 7;
    g.beginPath();
    for (let x = 0; x <= w; x += 24) g.lineTo(x, h - 70 + ((x / 24) % 2 ? -14 : 0));
    g.stroke();
    g.fillStyle = '#d9576a';
    g.fillRect(0, h - 48, w, 6);
    g.fillRect(0, h - 98, w, 4);
  }, { repeatU: 3 });
}

export function swirlTexture(base = '#ec9f96', line = '#b85463') {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = line;
    g.lineCap = 'round';
    const swirl = (cx, cy, r, dir) => {
      g.lineWidth = r * 0.16;
      g.beginPath();
      for (let a = 0; a < Math.PI * 3.2; a += 0.08) {
        const rr = r * (1 - a / (Math.PI * 3.6));
        g.lineTo(cx + Math.cos(a * dir) * rr, cy + Math.sin(a * dir) * rr);
      }
      g.stroke();
    };
    swirl(w * 0.3, h * 0.35, 90, 1);
    swirl(w * 0.72, h * 0.62, 80, -1);
    swirl(w * 0.25, h * 0.82, 50, -1);
    // border
    g.lineWidth = 14;
    g.strokeStyle = '#b55a64';
    g.strokeRect(7, 7, w - 14, h - 14);
    g.lineWidth = 4;
    g.strokeStyle = '#ffe6dc';
    g.strokeRect(22, 22, w - 44, h - 44);
  }, { wrap: false });
}

export function apronTexture() {
  return canvasTex(256, 512, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#3a74c9');
    grd.addColorStop(1, '#2a5bad');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    // vertical light fold lines
    g.strokeStyle = 'rgba(140,200,255,0.35)';
    g.lineWidth = 3;
    for (const x of [w * 0.3, w * 0.5, w * 0.7]) {
      g.beginPath();
      g.moveTo(x, 30);
      g.lineTo(x, h - 80);
      g.stroke();
    }
    // hem band with triangles
    g.fillStyle = '#1a3d78';
    g.fillRect(0, h - 74, w, 74);
    g.fillStyle = '#f2f6ff';
    for (let x = 0; x < w; x += 32) {
      g.beginPath();
      g.moveTo(x, h - 20);
      g.lineTo(x + 16, h - 56);
      g.lineTo(x + 32, h - 20);
      g.fill();
    }
    g.fillStyle = '#8fd0ff';
    g.fillRect(0, h - 12, w, 12);
  }, { wrap: false });
}

export function stripeTexture() {
  return canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#f6f1ea';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#d95a5f';
    for (let x = 0; x < w; x += 64) g.fillRect(x + 22, 0, 18, h);
    g.fillStyle = '#e9a0a0';
    for (let x = 0; x < w; x += 64) g.fillRect(x + 46, 0, 4, h);
  });
}

export function leatherTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#c98b62';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '90,50,30' : '255,220,190'},${Math.random() * 0.08})`;
      g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
    g.strokeStyle = 'rgba(110,60,35,0.6)';
    g.setLineDash([6, 5]);
    g.lineWidth = 2;
    g.strokeRect(10, 10, w - 20, h - 20);
  });
}

export function featherTexture() {
  return canvasTex(128, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.save();
    g.beginPath();
    g.moveTo(w / 2, 0);
    g.bezierCurveTo(w * 1.05, h * 0.3, w * 0.95, h * 0.75, w / 2, h);
    g.bezierCurveTo(w * 0.05, h * 0.75, -w * 0.05, h * 0.3, w / 2, 0);
    g.clip();
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#f6d35a');
    grd.addColorStop(0.35, '#3fb4d8');
    grd.addColorStop(0.8, '#1f4fa0');
    grd.addColorStop(1, '#f5f5ff');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    for (let y = 10; y < h; y += 9) {
      g.beginPath();
      g.moveTo(w / 2, y);
      g.lineTo(0, y + 22);
      g.moveTo(w / 2, y);
      g.lineTo(w, y + 22);
      g.stroke();
    }
    g.restore();
    g.strokeStyle = '#f8f2d8';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(w / 2, 0);
    g.lineTo(w / 2, h);
    g.stroke();
  }, { wrap: false });
}

export function gripTexture() {
  return canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#6f8f3a';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c9d86a';
    g.lineWidth = 6;
    for (let y = -w; y < h + w; y += 18) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y + w * 0.6);
      g.stroke();
    }
  }, { repeatV: 1 });
}
