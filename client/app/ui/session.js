// La séance : la consigne affichée à tous, le déroulé préparé, les décisions,
// les résultats gardés, et le lien qui permet d'animer depuis ailleurs.

import { S, bus, CONSTANTS } from '../state.js';
import { ask } from '../net.js';
import { el, fill, duration, plural, copy, debounce, uid, clock } from '../util.js';
import { modal, button, ic, toast, confirm, section, iconButton, menu, item } from './kit.js';
import { play } from '../sound.js';
import { roomLink } from './share.js';
import { reportDialog } from './report.js';

const FAIL = { not_admin: 'Réservé à la personne qui anime.', not_creator: 'Réservé à la personne qui tient la salle.', offline: 'Vous êtes hors connexion.', too_many: 'La liste est pleine.' };
export const fail = (r) => { if (r && r.error) toast(FAIL[r.error] || 'Ça n\'a pas marché. Réessayez.', { kind: 'bad' }); return r; };
const grow = (t) => { t.style.height = 'auto'; t.style.height = Math.min(220, t.scrollHeight + 2) + 'px'; };

/* ================= Consigne affichée ================= */

export function mountBrief(root) {
  const step = el('span.brief-step'), text = el('p'), tools = el('div.brief-tools');
  const fold = iconButton('down', 'Réduire', () => { folded = !folded; paint(); }), head = el('header', { onclick: (e) => { if (!e.target.closest('button') && text.textContent) { folded = !folded; paint(); } } }, ic('note', 16), step, tools, fold), box = el('section.brief', { hidden: true, 'aria-label': 'Consigne', 'aria-live': 'polite' }, head, text);
  let folded = false; root.append(box);
  function paint() {
    const b = S.brief, now = S.agenda.now; box.hidden = !b && !now; if (box.hidden) return;
    step.textContent = now ? 'Étape ' + now.index + ' sur ' + now.total + ' · ' + now.title : 'Consigne'; text.textContent = b ? b.text : ''; text.hidden = !b || folded; fold.hidden = !b;
    box.classList.toggle('folded', folded && !!b); box.classList.toggle('bare', !b); fold.title = folded ? 'Lire la consigne' : 'Réduire'; fold.setAttribute('aria-label', fold.title); fold.setAttribute('aria-expanded', !folded);
    fill(tools, S.me && S.me.isAdmin ? [iconButton('edit', b ? 'Changer la consigne' : 'Ajouter une consigne', briefDialog), now ? iconButton('next', nextLabel(), nextStep) : b ? iconButton('close', 'Retirer la consigne', () => ask('set-brief', { text: '' }).then(fail)) : null] : null);
  }
  bus.on('brief', () => { if (S.brief) { folded = false; play('near'); box.classList.remove('fresh'); void box.offsetWidth; box.classList.add('fresh'); } paint(); });
  for (const e of ['agenda', 'joined', 'rejoined']) bus.on(e, paint); bus.on('role', (p) => { if (p === S.me) paint(); });
  return box;
}
export function briefDialog() {
  const t = el('textarea', { maxLength: CONSTANTS.MAX_BRIEF_LENGTH, rows: 4, placeholder: 'Chacun écrit trois idées, en silence. Vous avez cinq minutes.', autofocus: true, value: S.brief ? S.brief.text : '' }); const send = async (v) => { const r = fail(await ask('set-brief', { text: v })); if (!r.error) m.close(); };
  const m = modal({ title: 'La consigne', body: el('form', { onsubmit: (e) => { e.preventDefault(); if (t.value.trim()) send(t.value); else t.focus(); } }, el('p.lead', {}, 'Elle reste affichée chez tout le monde, même devant un tableau, jusqu\'à ce que vous la retiriez.'), t, el('footer', {}, S.brief ? button('Retirer', { onclick: () => send('') }) : null, button('Afficher à tous', { class: 'primary', type: 'submit' }, 'note'))) });
  t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(t.value); });
}

/* ================= Déroulé ================= */

const MODELS = [
  ['Atelier d\'idées', [['Accueil et cadre', 5, 'Installez-vous. On rappelle la question du jour et ce qu\'on veut avoir à la fin.'], ['Idées en silence', 8, 'Chacun écrit ses idées sur le mur de post-it. Une idée par post-it, sans parler.'], ['On regroupe', 12, 'Rapprochez les post-it qui disent la même chose. Donnez un nom à chaque groupe.'], ['Votes', 5, 'Trois votes chacun. Mettez-les où vous voulez avancer.'], ['En petits groupes', 20, 'Chaque groupe prend une idée. Revenez avec une première action concrète.'], ['On décide', 10, 'Qui fait quoi, pour quand ?']]],
  ['Rétrospective', [['Météo du groupe', 5, 'En un mot : dans quel état arrivez-vous ?'], ['Ce qui a marché', 10, 'Un post-it par fait. Des faits, pas des opinions.'], ['Ce qui a coincé', 10, 'Pareil : ce qui s\'est passé, sans chercher de coupable.'], ['On creuse', 20, 'Prenez les deux sujets qui pèsent le plus. Pourquoi c\'est arrivé ?'], ['Ce qu\'on change', 10, 'Deux actions au maximum, avec un prénom et une date.'], ['Clôture', 5, 'Ce temps valait-il le coup ?']]],
  ['Prise de décision', [['La question', 5, 'On lit la question à voix haute. Tout le monde a compris la même chose ?'], ['Les options', 10, 'Listez les options possibles, sans les défendre.'], ['Débat mouvant', 15, 'Placez-vous selon votre avis. Expliquez pourquoi vous êtes là.'], ['Objections', 10, 'Qu\'est-ce qui vous empêcherait de dormir ?'], ['Décision', 5, 'On tranche, et on l\'écrit.']]],
  ['Point d\'équipe', [['Tour rapide', 5, 'Une phrase chacun : ce qui avance, ce qui bloque.'], ['Le sujet du jour', 15, ''], ['Actions', 5, 'Qui fait quoi, pour quand ?'], ['Café', 5, 'Rendez-vous sur la terrasse.']]],
];
const total = (l) => l.reduce((s, x) => s + (+x.minutes || 0), 0);
const mins = (m) => (m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(Math.round(m % 60)).padStart(2, '0') : '') : String(m).replace('.', ',') + ' min');
const elapsed = () => { const n = S.agenda.now; return n ? n.elapsed + (performance.now() - n.at) / 1000 : 0; };

export const goStep = (id) => ask('go-step', { id }).then(fail);
const following = () => { const s = S.agenda.steps || [], n = S.agenda.now; return n ? s[s.findIndex((q) => q.id === n.id) + 1] : s[0]; };
const nextLabel = () => { const n = following(); return n ? 'Étape suivante : ' + n.title : 'Terminer le déroulé'; };
export const nextStep = () => { const n = following(); return goStep(n ? n.id : null); };

// Glisser une ligne par sa poignée, à la souris comme au doigt.
function sortable(list, handle, done) {
  list.addEventListener('pointerdown', (e) => {
    const h = e.target.closest(handle); if (!h) return; e.preventDefault(); const row = [...list.children].find((c) => c.contains(h)); if (!row) return; row.classList.add('moving'); h.setPointerCapture(e.pointerId); let moved = false;
    const move = (ev) => { const others = [...list.children].filter((c) => c !== row), at = others.find((c) => { const r = c.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; }) || null; if (row.nextElementSibling !== at) { list.insertBefore(row, at); moved = true; } const box = list.closest('.modal') || list, r = box.getBoundingClientRect(); if (ev.clientY > r.bottom - 60) box.scrollTop += 12; else if (ev.clientY < r.top + 60) box.scrollTop -= 12; };
    const up = () => { row.classList.remove('moving'); h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); if (moved) done(); };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  });
}

export function agendaDialog() {
  let steps = (S.agenda.steps || []).map((s) => Object.assign({}, s)); const list = el('div.steps-edit'), sum = el('p.dim'), foot = el('div.row.wrap'), state = el('span.dim.saved');
  const push = async () => { state.textContent = 'Enregistrement…'; const r = await ask('set-agenda', { steps }); state.textContent = r.error ? 'Pas enregistré' : 'Enregistré'; if (r.error) fail(r); }, save = debounce(push, 450);
  const count = () => { const t = total(steps); sum.textContent = steps.length ? plural(steps.length, 'étape') + (t ? ', ' + mins(t) + ' au total. En commençant maintenant, vous finissez vers ' + clock(Date.now() + t * 60000) + '.' : '.') : ''; };
  const row = (s) => {
    const title = el('input', { value: s.title, maxLength: 80, placeholder: 'Nom de l\'étape', 'aria-label': 'Nom de l\'étape', oninput: () => { s.title = title.value; save(); } });
    const time = el('input.mins', { type: 'text', inputMode: 'decimal', value: s.minutes ? String(s.minutes).replace('.', ',') : '', placeholder: '–', maxLength: 5, 'aria-label': 'Durée en minutes', title: 'Durée en minutes. Vide : sans limite.', onfocus: () => time.select(), oninput: () => { s.minutes = Math.max(0, Math.min(480, parseFloat(time.value.replace(',', '.')) || 0)); count(); save(); } });
    const brief = el('textarea', { rows: 1, value: s.brief || '', maxLength: CONSTANTS.MAX_BRIEF_LENGTH, placeholder: 'Consigne affichée à tous pendant l\'étape (facultatif)', 'aria-label': 'Consigne', oninput: () => { s.brief = brief.value; grow(brief); save(); } });
    const n = el('div.step-edit', { data: { id: s.id } }, el('button.grip', { type: 'button', title: 'Glisser pour déplacer', 'aria-label': 'Déplacer l\'étape', onkeydown: (e) => { const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (!d) return; e.preventDefault(); const i = steps.indexOf(s), j = i + d; if (j < 0 || j >= steps.length) return; steps.splice(i, 1); steps.splice(j, 0, s); draw(); list.children[j].querySelector('.grip').focus(); save(); } }, ic('grip', 16)), el('div.step-main', {}, el('div.row', {}, title, el('label.mins-box', {}, time, el('span', {}, 'min')), iconButton('trash', 'Retirer l\'étape', () => { steps = steps.filter((q) => q !== s); draw(); save(); })), brief)); requestAnimationFrame(() => grow(brief)); return n;
  };
  const addStep = (o) => { if (steps.length >= CONSTANTS.MAX_AGENDA_STEPS) { toast('Quarante étapes, c\'est déjà beaucoup.'); return; } steps.push(Object.assign({ id: uid('e'), title: '', minutes: 5, brief: '' }, o)); };
  function draw() {
    fill(list, steps.map(row)); count();
    fill(foot, button('Ajouter une étape', { class: 'sm', onclick: () => { addStep(); draw(); list.lastChild.scrollIntoView({ block: 'nearest' }); list.lastChild.querySelector('input').focus(); save(); } }, 'plus'), steps.length ? null : el('span.dim', {}, 'ou partir d\'un modèle :'), steps.length ? null : el('div.chips.choice', {}, MODELS.map(([name, l]) => el('button', { type: 'button', onclick: () => { for (const [title, minutes, brief] of l) addStep({ title, minutes, brief }); draw(); save(); } }, name))), el('span.grow'), state);
  }
  sortable(list, '.grip', () => { steps = [...list.children].map((c) => steps.find((s) => s.id === c.dataset.id)); save(); }); draw();
  const m = modal({ title: 'Le déroulé', class: 'wide', onclose: () => push(), body: [el('p.lead', {}, 'Préparez vos étapes. En séance, vous les lancez une par une : la consigne s\'affiche et le minuteur démarre tout seul.'), list, foot, el('footer', {}, sum, el('span.grow'), steps.length && !S.agenda.now ? button('Commencer', { onclick: async () => { await push(); m.close(); nextStep(); } }, 'play') : null, button('Terminé', { class: 'primary', onclick: () => m.close() }))] });
}

/* ================= Résultats gardés ================= */

const when = (t) => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return (today ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ', ') + clock(t); };
export function resultCard(v) {
  const best = Math.max(1, ...v.options.map((o) => o.votes));
  return el('article.result', {}, el('header', {}, ic(v.kind === 'debate' ? 'walk' : 'vote', 15), el('strong', {}, v.question), !S.me.isAdmin ? null : iconButton('more', 'Actions', (e) => menu(e.currentTarget, [item('copy', 'Copier le résultat', async () => { if (await copy(v.question + '\n' + v.options.map((o) => '- ' + o.text + ' : ' + o.votes).join('\n'))) toast('Copié.', { icon: 'check' }); }), item('trash', 'Effacer ce résultat', async () => { if (await confirm({ title: 'Effacer ce résultat ?', text: 'Il disparaît aussi du compte rendu.', yes: 'Effacer', danger: true })) ask('forget-vote', { id: v.id }).then(fail); }, { class: 'danger' })], { align: 'end' }))),
    el('div.bars', {}, v.options.map((o) => el('div.bar', { class: o.votes === best && v.totalVoters ? 'best' : '', style: { '--w': (o.votes / best * 100) + '%' } }, el('span', {}, o.text), el('b', {}, o.votes)))), el('small', {}, (v.kind === 'debate' ? 'Débat mouvant · ' : '') + plural(v.totalVoters, 'voix', 'voix') + ' · ' + when(v.at)));
}

/* ================= Onglet Séance ================= */

export class SessionTab {
  constructor() {
    this.root = el('div.tab-session'); this.agenda = el('div.steps'); this.brief = el('div'); this.decisions = el('div.decisions'); this.votes = el('div.results');
    this.input = el('input', { maxLength: 300, placeholder: 'Ce qui vient d\'être décidé', 'aria-label': 'Nouvelle décision' });
    fill(this.root, section('Le déroulé', this.agenda), section('La consigne', this.brief),
      section('Les décisions', el('form.row', { onsubmit: async (e) => { e.preventDefault(); const v = this.input.value.trim(); if (!v) return; const r = fail(await ask('put-decision', { text: v })); if (!r.error) this.input.value = ''; } }, this.input, iconButton('plus', 'Noter la décision', null, { type: 'submit', class: 'send' })), this.decisions),
      section('Les résultats', this.votes), section('Garder une trace', button('Faire le compte rendu', { class: 'primary', onclick: reportDialog }, 'note'), el('p.dim', {}, 'Un fichier PDF ou Word, propre : tableaux en image, votes, notes et décisions.')));
    bus.on('agenda', () => this.steps()); bus.on('brief', () => this.said()); bus.on('decisions', (d) => { this.decided(); if (d.fresh) toast('Décision notée : ' + d.decision.text, { icon: 'check', time: 6000 }); }); bus.on('vote-log', () => this.results()); bus.on('rejoined', () => this.shown());
    setInterval(() => this.time(), 1000);
  }
  shown() { this.steps(); this.said(); this.decided(); this.results(); }
  steps() {
    if (!this.root.isConnected) return; const a = S.agenda, l = a.steps || [], now = a.now, at = now ? l.findIndex((s) => s.id === now.id) : -1, t = total(l);
    if (!l.length) { fill(this.agenda, el('p.dim', {}, 'Vos étapes, leurs durées et leurs consignes. Vous préparez avant, vous lancez une par une.'), button('Préparer le déroulé', { onclick: agendaDialog }, 'list')); return; }
    this.clock = el('em');
    fill(this.agenda, el('ol', {}, l.map((s, i) => el('li', { class: i === at ? 'now' : at >= 0 && i < at ? 'past' : '' }, el('button', { type: 'button', title: i === at ? 'Étape en cours' : 'Passer à cette étape', disabled: i === at, onclick: () => goStep(s.id) }, el('b', {}, at >= 0 && i < at ? ic('check', 13) : i + 1), el('span', {}, s.title), i === at ? this.clock : el('small', {}, s.minutes ? mins(s.minutes) : ''))))),
      el('div.row.wrap', {}, button(now ? (following() ? 'Étape suivante' : 'Terminer') : 'Commencer', { class: 'primary sm', title: nextLabel(), onclick: nextStep }, now && following() ? 'next' : now ? 'check' : 'play'), button('Modifier', { class: 'sm', onclick: agendaDialog }, 'edit'), now && following() ? el('button.link', { type: 'button', onclick: () => goStep(null) }, 'Arrêter') : el('span.dim', {}, t ? mins(t) + ' au total' : ''))); this.time();
  }
  time() { const n = S.agenda.now; if (!n || !this.clock || !this.clock.isConnected) return; const s = elapsed(), late = n.minutes && s > n.minutes * 60; this.clock.textContent = duration(s) + (n.minutes ? ' / ' + mins(n.minutes) : ''); this.clock.classList.toggle('late', !!late); }
  said() { if (!this.root.isConnected) return; fill(this.brief, S.brief ? el('blockquote', {}, S.brief.text) : el('p.dim', {}, 'Rien d\'affiché pour l\'instant.'), button(S.brief ? 'Changer la consigne' : 'Afficher une consigne', { class: 'sm', onclick: briefDialog }, 'note')); }
  decided() {
    if (!this.root.isConnected) return; fill(this.decisions, S.decisions.length ? S.decisions.slice().reverse().map((d) => { const i = el('input', { value: d.text, maxLength: 300, 'aria-label': 'Décision', onchange: () => { if (i.value.trim()) ask('put-decision', { id: d.id, text: i.value }).then(fail); else i.value = d.text; }, onkeydown: (e) => { if (e.key === 'Enter') i.blur(); } }); return el('div.decision', { title: d.by + ', ' + when(d.at) }, ic('check', 15), i, iconButton('close', 'Retirer', () => ask('remove-decision', { id: d.id }).then(fail))); }) : el('p.dim', {}, 'Notez-les au fil de l\'eau. Tout le monde les voit passer.'));
  }
  results() { if (!this.root.isConnected) return; fill(this.votes, S.voteLog.length ? S.voteLog.slice().reverse().map(resultCard) : el('p.dim', {}, 'Les votes et les débats terminés restent ici, même quand tout le monde est parti.')); }
}

/* ================= Lien d'animation ================= */

export async function hostLink() {
  const r = fail(await ask('host-link')); if (r.error) return;
  const link = el('input', { readOnly: true, onclick: (e) => e.target.select(), 'aria-label': 'Lien d\'animation' }), mail = el('a.btn', { target: '_blank', rel: 'noopener' }, ic('mail', 18), 'Me l\'envoyer');
  const set = (key) => { link.value = roomLink() + '#animateur=' + key; mail.href = 'mailto:?subject=' + encodeURIComponent('Lien d\'animation : ' + S.room.name) + '&body=' + encodeURIComponent('Pour animer « ' + S.room.name + ' » depuis n\'importe quel ordinateur :\n' + link.value + '\n\nÀ garder pour soi : ce lien donne la main sur la salle.'); }; set(r.hostKey);
  const cp = button('Copier', { class: 'primary', autofocus: true, onclick: async () => { const ok = await copy(link.value); cp.querySelector('span:last-child').textContent = ok ? 'Copié' : 'Copiez-le à la main'; if (!ok) link.select(); setTimeout(() => { cp.querySelector('span:last-child').textContent = 'Copier'; }, 1800); } }, 'copy');
  modal({ title: 'Lien d\'animation', body: [
    el('p.lead', {}, 'Ouvrez-le depuis n\'importe quel ordinateur : vous reprenez la main sur la salle, même verrouillée, protégée ou fermée.'), el('div.copy-row', {}, link, cp), el('div.row.wrap', {}, mail,
      button('Changer le lien', { onclick: async () => { if (!await confirm({ title: 'Changer le lien d\'animation ?', text: 'L\'ancien ne marchera plus. Les personnes qui animent déjà gardent la main : retirez-la-leur dans la liste des personnes si besoin.', yes: 'Changer' })) return; const n = fail(await ask('renew-host-link')); if (n.hostKey) { set(n.hostKey); toast('Nouveau lien prêt. L\'ancien ne marche plus.', { icon: 'check' }); } } }, 'undo')),
    el('p.warn', {}, 'Ne le donnez pas aux participants. Pour eux, utilisez « Inviter ».'),
  ] });
}
bus.on('host-link', hostLink);
