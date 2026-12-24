// Le compte rendu : on rassemble ce que le groupe a produit, et on en fait un
// fichier prêt à envoyer. Tout se fabrique dans le navigateur, rien ne sort.

import { S, Environments, Space } from '../state.js';
import { ask } from '../net.js';
import { game } from '../game.js';
import { boardImage, pictures } from '../board-paint.js';
import { el, fill, plural, clock, download } from '../util.js';
import { modal, button, toast, toggle, choice } from './kit.js';

const day = (t) => new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), cap = (s) => s.slice(0, 1).toUpperCase() + s.slice(1);
const same = (t) => new Date(t).toDateString() === new Date().toDateString();

// « Mur de post-it, Salle Simone » : le nom donné, sinon celui du meuble et sa pièce.
function nameOf(b) {
  if (b.name) return b.name; const it = [...S.furniture.values()].find((f) => (f.boardId || 'wb_' + f.id) === b.id); if (!it) return 'Tableau';
  const f = Space.footprint(it), z = game.world.space.zoneAt(f.cx, f.cy), d = Environments.furnitureTypes[it.type]; return (it.label || d.name) + (z ? ', ' + z.name : '');
}
function select(r, all) { const ok = (t) => all || !t || same(t); return { people: r.people.filter((p) => ok(p.at)).map((p) => p.pseudo), decisions: r.decisions.filter((d) => ok(d.at)), steps: r.steps.filter((s) => ok(s.startedAt)), votes: r.votes.filter((v) => ok(v.at)), boards: r.boards, notes: r.notes, chat: r.chat.filter((m) => ok(m.timestamp)) }; }

async function build(r, d, chat, all) {
  const boards = [];
  for (const b of d.boards) {
    await Promise.race([pictures(b), new Promise((ok) => setTimeout(ok, 8000))]); const c = boardImage(b, 2400), jpeg = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer());
    const items = b.postits.filter((p) => (p.text || '').trim()).sort((x, y) => (y.votes || 0) - (x.votes || 0) || Math.round(x.y / 90) - Math.round(y.y / 90) || x.x - y.x).map((p) => ({ text: p.text.trim().replace(/\s*\n\s*/g, ' '), who: p.pseudo || '', votes: p.votes || 0 })).concat(b.texts.filter((t) => (t.text || '').trim()).map((t) => ({ text: t.text.trim().replace(/\s*\n\s*/g, ' '), who: '', votes: 0 })));
    boards.push({ name: nameOf(b), jpeg, w: c.width, h: c.height, wide: c.units > 1500, items }); c.width = c.height = 1;
  }
  const min = (ms) => Math.max(1, Math.round(ms / 60000)) + ' min', logo = await new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = 450; c.height = 224; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, 450, 224); ok(c); }; i.onerror = () => ok(null); i.src = new URL('../../img/logo.png', import.meta.url).href; });
  const sections = [
    ['Ce qui est décidé', 'decisions', d.decisions.map((q) => ({ text: q.text }))],
    ['Le déroulé', 'steps', d.steps.map((s) => ({ title: s.title, info: clock(s.startedAt) + (s.endedAt ? ', ' + min(s.endedAt - s.startedAt) : ', en cours') + (s.planned ? ' (prévu ' + s.planned + ')' : '') }))],
    ['Votes et débats', 'votes', d.votes.map((v) => { const best = Math.max(1, ...v.options.map((o) => o.votes)); return { question: v.question, options: v.options.map((o) => ({ text: o.text, votes: o.votes, part: o.votes / best, best: o.votes === best })), foot: (v.kind === 'debate' ? 'Débat mouvant, ' : '') + plural(v.totalVoters, 'voix', 'voix') + (all ? ', ' + day(v.at) : '') + ' à ' + clock(v.at) }; })],
    ['Les tableaux', 'boards', boards], ['Les notes', 'notes', d.notes.map((n) => ({ name: n.name || 'Table de travail', text: n.content.trim() }))],
    ['Les messages', 'chat', chat ? d.chat.map((m) => ({ who: m.pseudo, time: (all && !same(m.timestamp) ? new Date(m.timestamp).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ', ' : '') + clock(m.timestamp), text: m.text })) : []],
  ].filter((s) => s[2].length).map(([title, kind, list]) => ({ title, kind, list }));
  return { title: r.name, when: cap(day(Date.now())) + (d.people.length ? ', ' + plural(d.people.length, 'personne') : ''), people: d.people, logo, sections };
}

export async function reportDialog() {
  const r = await ask('report'); if (r.error) { toast(r.error === 'not_admin' ? 'Seules les personnes qui animent peuvent le faire.' : 'Le compte rendu n\'est pas disponible. Réessayez dans un instant.', { kind: 'bad' }); return; }
  const dates = [...r.decisions.map((d) => d.at), ...r.steps.map((s) => s.startedAt), ...r.votes.map((v) => v.at)], old = dates.some((t) => t && !same(t)), today = dates.some((t) => t && same(t)); let format = 'pdf', all = old && !today, chat = false;
  const inside = el('ul.inside'), show = () => { const d = select(r, all), l = [[d.decisions.length, 'décision'], [d.steps.length, 'étape'], [d.votes.length, 'résultat de vote', 'résultats de vote'], [d.boards.length, 'tableau', 'tableaux'], [d.notes.length, 'page de notes', 'pages de notes'], [chat ? d.chat.length : 0, 'message']].filter((q) => q[0]); fill(inside, l.length ? l.map((q) => el('li', {}, plural(...q))) : el('li.dim', {}, 'Rien n\'a encore été noté. Le fichier serait presque vide.')); };
  const go = button('Créer le fichier', { class: 'primary', autofocus: true, onclick: async () => {
    go.classList.add('busy'); go.disabled = true;
    try {
      const doc = await build(r, select(r, all), chat, all), file = format === 'pdf' ? await (await import('../export/report-pdf.js')).reportPdf(doc) : await (await import('../export/report-docx.js')).reportDocx(doc);
      download('compte-rendu-' + (r.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'salle') + '-' + new Date().toLocaleDateString('sv-SE') + '.' + format, file); m.close(); toast('Le compte rendu est dans vos téléchargements.', { icon: 'check' });
    } catch (e) { console.warn('[compte rendu]', e); toast('Le fichier ne s\'est pas créé. Vérifiez votre connexion et réessayez.', { kind: 'bad' }); go.classList.remove('busy'); go.disabled = false; }
  } }, 'download');
  const m = modal({ title: 'Compte rendu', class: 'small', body: [
    el('p.lead', {}, 'Ce que le groupe a produit, dans un fichier prêt à envoyer.'), inside,
    el('div.field', {}, el('span', {}, 'Le format'), choice([['pdf', 'PDF, à envoyer'], ['docx', 'Word, à compléter']], format, (v) => { format = v; }, 'chips')),
    old ? el('div.field', {}, el('span', {}, 'La période'), choice([[false, 'Aujourd\'hui'], [true, 'Depuis le début']], all, (v) => { all = v; show(); }, 'chips')) : null,
    r.chat.length ? toggle('Ajouter les messages', false, (v) => { chat = v; show(); }, 'Ceux envoyés à toute la salle') : null, el('footer', {}, go)] }); show();
}
