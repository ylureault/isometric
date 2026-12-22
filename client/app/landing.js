// Page d'accueil : la salle vivante, le choix du plan, la création, le code d'invitation.

import { demo } from './demo.js';
import { $, el, fill, local } from './util.js';

const { Environments, CONSTANTS } = window.INSUFFLE, base = document.body.dataset.base;
const all = (s) => [...document.querySelectorAll(s)];

/* ---------- La salle vivante ---------- */
const hero = $('#hero'), scene = $('#scene'), hear = $('#hear'), hour = new Date().getHours();
hero.dataset.sky = hour >= 7 && hour < 19 ? 'jour' : 'nuit'; scene.dataset.sky = hero.dataset.sky;
let stage = null;
const list = (n) => (n.length > 1 ? n.slice(0, -1).join(', ') + ' et ' + n[n.length - 1] : n[0]);
const say = (names, solo) => { hear.classList.toggle('on', !!names.length); hear.lastElementChild.textContent = !names.length ? 'Personne à portée. Approchez-vous.' : solo ? list(names) + ' parle depuis l\'estrade. Toute la salle entend.' : 'Vous entendez ' + list(names) + '.'; };
// La page d'abord, la 3D ensuite : on peut taper son code pendant qu'elle s'allume.
const light = () => { stage = demo(scene, say); if (!stage) hero.classList.add('still'); window.INSUFFLE.demo = stage; paint(); };
const soon = () => (window.requestIdleCallback ? requestIdleCallback(light, { timeout: 500 }) : setTimeout(light, 60)); if (document.readyState === 'complete') soon(); else addEventListener('load', soon);
const paint = () => all('#skies button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sky === hero.dataset.sky));
$('#skies').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || !stage) return; hero.dataset.sky = b.dataset.sky; stage.theme(b.dataset.sky); paint(); });

/* ---------- Choix du plan ---------- */
const form = $('#create'), env = form.elements.environment, shot = $('#plan-shot'), hint = $('#plan-hint');
function pick(id) {
  if (!CONSTANTS.ENVIRONMENTS.includes(id)) return;
  env.value = id; const p = Environments.getPreset(id); shot.src = `${base}/client/img/plans/${id}.jpg`; shot.alt = `La salle au plan « ${p.name} »`; hint.textContent = p.description;
}
for (const id of CONSTANTS.ENVIRONMENTS) env.append(el('option', { value: id }, Environments.getPreset(id).name));
env.addEventListener('change', () => pick(env.value)); pick('open-space');
all('[data-plan]').forEach((a) => a.addEventListener('click', () => { pick(a.dataset.plan); setTimeout(() => form.elements.name.focus({ preventScroll: true }), 500); }));

/* ---------- Ouvrir une salle ---------- */
const CONTACT = () => el('a', { href: 'https://www.insuffle.com/contactez-nous/', target: '_blank', rel: 'noopener' }, 'Demandez-nous un code');
const SAY = {
  invalid_code: () => ['Ce code de création n\'est pas le bon. ', CONTACT(), '.'], name_required: () => ['Donnez un nom à votre salle.'], too_many_requests: () => ['Trop d\'essais à la suite. Attendez une minute.'],
  server_full: () => ['Toutes les salles sont prises. Réessayez dans un moment.'], room_not_found: () => ['Aucune salle avec ce code. Vérifiez les six caractères.'], network: () => ['Le serveur ne répond pas. Vérifiez votre connexion et réessayez.'],
};
async function api(url, body) {
  try { const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json(); return r.ok ? d : { error: d.error || 'network' }; } catch (e) { return { error: 'network' }; }
}
const fail = (box, error, input) => { box.hidden = false; fill(box, ...(SAY[error] || SAY.network)()); if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); } };
const busy = (f, on, text) => { const b = f.querySelector('[type=submit]'); b.disabled = on; b.classList.toggle('busy', on); if (!b.dataset.text) b.dataset.text = b.textContent; b.textContent = on ? text : b.dataset.text; };
all('form input').forEach((i) => i.addEventListener('input', () => i.removeAttribute('aria-invalid')));

const saved = (() => { try { return sessionStorage.getItem('insuffleCreateCode') || ''; } catch (e) { return ''; } })(); form.elements.code.value = saved;
form.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = form.elements, box = $('#create-err'); box.hidden = true;
  const name = f.name.value.trim(), code = f.code.value.trim(), password = f.password.value.trim();
  if (!name) return fail(box, 'name_required', f.name); if (!code) return fail(box, 'invalid_code', f.code);
  busy(form, true, 'On prépare la salle…');
  const r = await api('/api/rooms', { name, code, password: password || undefined, environment: env.value, gridSize: +f.gridSize.value });
  if (r.error) { busy(form, false); return fail(box, r.error, r.error === 'invalid_code' ? f.code : null); }
  local.set('creatorToken:' + r.roomId, r.creatorToken);
  try { sessionStorage.setItem('insuffleCreateCode', code); sessionStorage.setItem('insuffle_nouvelle', r.roomId); } catch (x) { /* navigation privée */ }
  location.href = r.url;
});

/* ---------- Rejoindre ---------- */
all('form.join').forEach((j) => j.addEventListener('submit', async (e) => {
  e.preventDefault(); const i = j.elements.code, box = j.querySelector('.err'), v = i.value.trim(); box.hidden = true;
  if (!v) return i.focus();
  // On accepte aussi un lien collé en entier.
  const link = v.match(/\/r\/([\w-]+)/) || v.match(/[?&]room=([\w-]+)/); if (link) { location.href = '/r/' + link[1]; return; }
  busy(j, true, '…'); const r = await api('/api/invite/' + encodeURIComponent(v.toUpperCase())); if (r.error) { busy(j, false); return fail(box, r.error, i); } location.href = r.url;
}));

/* ---------- Vos salles ---------- */
(async () => {
  const mine = local.json('insuffle_recent', []).filter((r) => r && r.id).slice(0, 6); if (!mine.length) return;
  const live = (await Promise.all(mine.map(async (r) => { const d = await api('/api/rooms/' + encodeURIComponent(r.id)); return d.error ? null : { r, d }; }))).filter(Boolean); if (!live.length) return;
  const when = (t) => { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t || Date.now()).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? 'aujourd\'hui' : d === 1 ? 'hier' : `il y a ${d} jours`; };
  fill($('#rooms-list'), ...live.map(({ r, d }) => el('a.room', { href: '/r/' + r.id }, el('img', { src: `${base}/client/img/plans/${d.environment}.jpg`, alt: '', loading: 'lazy' }), el('span', {}, el('strong', {}, d.name), el('small' + (d.participantCount ? '.live' : ''), {}, d.closed ? 'Fermée' : d.participantCount ? (d.participantCount > 1 ? d.participantCount + ' personnes dedans' : 'Une personne dedans') : 'Vue ' + when(r.at))))));
  $('#rooms').hidden = false;
})();

/* ---------- Apparition au défilement ---------- */
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
all('.rise').forEach((n) => io.observe(n)); document.documentElement.classList.add('js');
