// La page « scène » : elle lit son adresse, monte le lieu, et le laisse vivre.
// Pas de réseau, pas de clic, pas de cookie : une image animée, à poser où l'on veut.

import { World, supported } from '../world/world.js';
import { LOOKS } from '../world/palette.js';
import { el } from '../util.js';
import { Life } from './life.js';
import { Camera } from './camera.js';
import { slides } from './slides.js';

const { Scenes } = window.INSUFFLE, { config, notes } = Scenes.read(Object.fromEntries(new URLSearchParams(location.search)));
if (notes.length) console.warn('[scène]', notes.join(' ; '));
const vue = document.getElementById('vue'), canvas = document.getElementById('monde'), tags = document.getElementById('tags'), tell = (etat) => { if (parent !== window) parent.postMessage({ type: 'insuffle:scene', etat }, '*'); };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, hour = new Date().getHours(), light = config.lumiere === 'auto' ? (hour >= 7 && hour < 19 ? 'jour' : 'nuit') : config.lumiere;

// Des têtes et des tenues variées, toujours les mêmes pour une même graine.
function wardrobe() {
  const rnd = Scenes.rng('allure ' + config.graine), pick = (l) => l[Math.floor(rnd() * l.length)], bag = (l) => { let left = []; return () => { if (!left.length) left = l.slice(); return left.splice(Math.floor(rnd() * left.length), 1)[0]; }; };
  const skin = bag(LOOKS.skin), hair = bag([0, 0, 1, 1, 2, 3, 4, 5].map((i) => LOOKS.hair[i])), shirt = bag(config.tenues || LOOKS.shirt), pants = bag(LOOKS.pants), style = bag(['court', 'court', 'carre', 'long', 'chignon', 'boucle', 'chauve']), extra = bag(['glasses', 'glasses', 'none', 'none', 'none', 'none', 'none', 'headphones', 'cap', 'beanie']);
  return () => ({ colors: { skin: skin(), hair: hair(), shirt: shirt(), pants: pants(), shoes: pick(LOOKS.shoes) }, hairStyle: style(), accessory: config.activite !== 'mixte' && config.activite.some((a) => a.id === 'fete') && rnd() < 0.5 ? 'party' : extra() });
}

function start() {
  const world = new World(canvas, { maxRatio: 2 }); world.setQuality({ haute: 'high', legere: 'low' }[config.qualite] || 'auto');
  const scene = Scenes.compose(config); world.setRoom({ environment: scene.plan, gridSize: scene.taille, annexes: scene.annexes, theme: { preset: light } }); world.setFurniture(scene.meubles);
  document.body.style.background = config.fond === 'ciel' ? world.background() : config.fond;
  const dress = wardrobe(), life = new Life(world, config, scene, { look: dress, onemote: (p, e) => { const n = el('i', { style: { '--dx': (Math.random() * 30 - 15) + 'px' } }, e); p.tag.append(n); setTimeout(() => n.remove(), 2200); } }); life.accent = config.accent || world.theme.accent;
  for (const p of life.people) { p.tag = el('div', { class: config.prenoms ? 'nom' : '' }, config.prenoms && el('span', {}, p.name)); tags.append(p.tag); }
  const camera = new Camera(world, config, scene, life), show = slides(world, scene, config, life.accent);

  const label = () => { const k = world.scale; tags.style.setProperty('--emo', Math.max(16, Math.min(34, k * 0.62)) + 'px'); for (const p of life.people) { const q = p.at = world.project(p.x, (p.a.state.h || 0) + (p.sit ? 1.46 : 1.8), p.y); p.tag.classList.toggle('mini', k < 30); }
    // Deux prénoms qui se touchent s'écartent en hauteur, sans à-coup.
    const put = []; for (const p of life.people.slice().sort((a, b) => b.at.y - a.at.y)) { let y = p.at.y; const half = 8 + p.name.length * (k < 30 ? 3.2 : 3.7), h = k < 30 ? 17 : 21; if (config.prenoms) { for (const o of put) if (Math.abs(o.x - p.at.x) < half + o.half && Math.abs(o.y - y) < h) y = o.y - h; put.push({ x: p.at.x, y, half }); } p.lift = (p.lift || 0) + (p.at.y - y - (p.lift || 0)) * 0.12; p.tag.style.transform = `translate(${p.at.x.toFixed(1)}px,${(p.at.y - p.lift).toFixed(1)}px)`; }
  };
  let last = 0, seen = true, n = 0, raf = 0, dead = false;
  const draw = (dt) => { camera.update(calm ? 0 : dt); if (!calm) life.update(dt); else life.pose(dt); show.update(calm ? 0 : dt); world.render(dt, null); label(); };
  const loop = (now) => {
    raf = requestAnimationFrame(loop); if (!seen || document.hidden) { last = now; return; } if (world.quality === 'low' && now - last < 32) return;
    const dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now; draw(dt); n++;
    if (n === 2) { vue.classList.add('prete'); tell('prete'); }
    if (calm && n > 90) cancelAnimationFrame(raf); // mouvement réduit demandé : une image fixe
  };
  new IntersectionObserver((e) => { seen = e[0].isIntersecting; }).observe(vue); if (calm) addEventListener('resize', () => { camera.snap(); draw(0.016); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dead = true; cancelAnimationFrame(raf); fallback(); });
  (document.fonts ? Promise.race([document.fonts.load('600 20px Inter'), new Promise((r) => setTimeout(r, 1500))]) : Promise.resolve()).catch(() => {}).then(() => { for (const [id, b] of life.boards) world.paintBoard(id, b.data); show.update(0, true); return world.warm(); }).then(() => { if (!dead) raf = requestAnimationFrame(loop); });
  window.INSUFFLE.scene = { world, life, camera, config, scene };
}
function fallback() { canvas.hidden = tags.hidden = true; document.getElementById('secours').hidden = false; tell('image'); }
try { if (supported()) start(); else fallback(); } catch (e) { console.warn('[scène]', e); fallback(); }
