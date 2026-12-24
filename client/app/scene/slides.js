// Ce qui passe sur les écrans : vos textes, ou des diapositives sans un mot.

const W = 1000, H = 560, FONT = 'Inter, system-ui, sans-serif';
export function slides(world, scene, config, accent) {
  const screens = scene.meubles.filter((f) => f.type === 'screen'), texts = config.ecran, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), total = texts.length || 4; let at = 0, t = 0, grow = 1;
  const back = () => { const l = g.createLinearGradient(0, 0, W, H); l.addColorStop(0, '#16254f'); l.addColorStop(1, '#0a1124'); g.fillStyle = l; g.fillRect(0, 0, W, H); g.fillStyle = accent; g.beginPath(); g.roundRect(70, 66, 90, 12, 6); g.fill(); };
  const words = (text) => { let size = 96, lines; do { size -= 6; g.font = `800 ${size}px ${FONT}`; lines = ['']; for (const w of text.split(' ')) { const s = (lines[lines.length - 1] + ' ' + w).trim(); if (g.measureText(s).width > W - 140 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = s; } } while (size > 40 && (lines.length * size * 1.16 > H - 210 || lines.some((l) => g.measureText(l).width > W - 140))); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'left'; const y = H / 2 + 20 - (lines.length - 1) * size * 0.58; lines.forEach((l, i) => g.fillText(l, 70, y + i * size * 1.16)); };
  const bar = (x, y, w, h, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, Math.max(1, w), Math.max(1, h), Math.min(10, w / 2, h / 2)); g.fill(); }, soft = 'rgba(255,255,255,.2)';
  const plain = [
    (k) => { bar(70, 200, 620 * k, 54, '#fff'); bar(70, 280, 430 * k, 54, '#fff'); bar(70, 390, 300 * k, 22, soft); },
    (k) => { [0.35, 0.5, 0.44, 0.68, 0.6, 0.92].forEach((v, i) => { const h = 340 * v * k; bar(90 + i * 142, 480 - h, 92, h, i === 5 ? accent : 'rgba(126,166,255,.75)'); }); bar(70, 486, 860, 5, soft); },
    (k) => { [[230, 330], [500, 210], [770, 330]].forEach(([x, y], i) => { g.fillStyle = i === 1 ? accent : 'rgba(126,166,255,.8)'; g.beginPath(); g.arc(x, y, 74 * Math.min(1, k * 1.4), 0, 7); g.fill(); }); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 9; g.lineCap = 'round'; for (const [a, b, c, d] of [[300, 292, 428, 238], [572, 238, 700, 292]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(a + (c - a) * k, b + (d - b) * k); g.stroke(); } },
    (k) => { for (let i = 0; i < 3; i++) { bar(70, 160 + i * 116, 72, 72, i === 0 ? accent : 'rgba(126,166,255,.75)'); bar(176, 168 + i * 116, [560, 470, 620][i] * k, 24, '#fff'); bar(176, 208 + i * 116, [400, 520, 330][i] * k, 16, soft); } },
  ];
  const paint = (k) => { back(); if (texts.length) words(texts[at]); else plain[at](k); if (total > 1) for (let i = 0; i < total; i++) { g.fillStyle = i === at ? accent : 'rgba(255,255,255,.22)'; g.beginPath(); g.arc(W - 70 - (total - 1 - i) * 26, H - 46, 7, 0, 7); g.fill(); } for (const s of screens) world.setPoster(s.id, cv); };
  paint(1); return { update(dt, now) { if (now) { paint(1); return; } if (!screens.length || total < 2) return; t += dt; if (t > 7) { t = 0; at = (at + 1) % total; grow = 0; } if (grow < 1) { grow = Math.min(1, grow + dt * 1.6); paint(1 - Math.pow(1 - grow, 3)); } } };
}
