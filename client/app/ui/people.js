// Les autres : qui est là, où, et ce qu'on peut faire avec eux.

import { S, bus, person, everyone } from '../state.js';
import { emit, ask } from '../net.js';
import { game, goToPerson, follow } from '../game.js';
import { el, fill, names } from '../util.js';
import { menu, item, ic, toast, confirm, slider, iconButton } from './kit.js';
import { icon } from '../icons.js';

export const face = (p) => el('span.face', { style: { background: p.look.colors.shirt } }, el('i', { style: { background: p.look.colors.skin } }), el('b', { style: { background: p.look.hairStyle === 'chauve' ? 'transparent' : p.look.colors.hair } }));
const where = (p) => (p.away ? 'Connexion perdue' : p.stage ? 'Sur l\'estrade' : p.zone ? p.zone.name : p.heard ? 'À portée de voix' : 'Dans la salle');

export function around(n, cx, cy) { const out = []; for (let i = 0, ring = 1, k = 0; i < n; i++, k++) { const per = Math.max(4, Math.floor(ring * 1.35 * 6.28 / 0.95)); if (k >= per) { ring++; k = 0; } const a = k / Math.min(per, n - (i - k)) * Math.PI * 2 + ring; out.push({ x: cx + Math.cos(a) * ring * 1.35, y: cy + Math.sin(a) * ring * 1.35 }); } return out; }
export const bring = (list, reason) => { const m = S.me, spots = around(list.length, m.x, m.y); return ask('admin-teleport', { moves: list.map((p, i) => ({ socketId: p.id, x: spots[i].x, y: spots[i].y })), reason }); };

export function personMenu(id, anchor) {
  const p = person(id); if (!p || p === S.me) return;
  const adm = S.me.isAdmin, talk = game.context.people.includes(id);
  menu(anchor, [
    el('div.menu-head', {}, face(p), el('div', {}, el('strong', {}, p.pseudo), el('small', {}, talk ? 'Vous vous parlez' : where(p)))),
    talk ? null : item('walk', 'Aller lui parler', () => { if (!goToPerson(p)) toast('Pas de passage jusqu\'à ' + p.pseudo + '.'); }),
    item(game.following === id ? 'close' : 'target', game.following === id ? 'Ne plus suivre' : 'Suivre', () => follow(game.following === id ? null : id)),
    el('div.menu-pad', {}, slider('Volume de sa voix', { min: 0, max: 1, step: 0.05, value: p.vol === undefined ? 1 : p.vol, format: (v) => Math.round(v * 100) + ' %', oninput: (v) => { p.vol = v; } })),
    adm ? [el('hr'),
      item('gather', 'Faire venir près de moi', () => bring([p], S.me.pseudo + ' vous appelle')),
      item(p.muteLocked ? 'mic' : 'micOff', p.muteLocked ? 'Rendre la parole' : 'Couper son micro', () => ask('set-participant-muted', { socketId: id, locked: !p.muteLocked })),
      p.role === 'creator' || (p.isAdmin && !S.me.owner) ? null : item('crown', p.isAdmin ? 'Retirer l\'animation' : 'Confier l\'animation', async () => { const had = p.owner, r = await ask(p.isAdmin ? 'demote-admin' : 'promote-admin', { targetSocketId: id }); if (r.error) toast('Ce n\'est pas possible pour ' + p.pseudo + '.'); else if (had) toast(p.pseudo + ' a encore le lien d\'animation. Changez-le pour lui fermer la porte.', { icon: 'crown', time: 9000, action: { label: 'Changer le lien', run: () => bus.emit('host-link') } }); }),
      p.role === 'creator' || (p.owner && !S.me.owner) ? null : item('leave', 'Retirer de la salle', async () => { if (await confirm({ title: 'Retirer ' + p.pseudo + ' ?', text: 'Cette personne ne pourra pas revenir tout de suite.', yes: 'Retirer', danger: true })) ask('kick-participant', { targetSocketId: id }); }, { class: 'danger' })] : null,
  ], { class: 'person' });
}
bus.on('open-person', (id, x, y) => personMenu(id, { x, y }));

// Qui m'entend, qui j'entends
export function listenersMenu(anchor) {
  const c = game.context, L = c.listeners.map(person).filter(Boolean), H = c.hearing.map(person).filter((p) => p && !c.listeners.includes(p.id));
  const row = (p) => el('button.mi', { onclick: () => personMenu(p.id, anchor) }, face(p), el('span', {}, p.pseudo), p.muted ? ic('micOff', 15) : null);
  menu(anchor, [el('div.menu-title', {}, L.length ? (S.me.muted ? 'Pourraient vous entendre' : 'Vous entendent') : 'Personne ne vous entend'), ...L.map(row), H.length ? [el('div.menu-title', {}, 'Vous les entendez'), ...H.map(row)] : null], { class: 'person' });
}

export class PeopleTab {
  constructor() {
    this.root = el('div.tab-people'); this.list = el('div.people'); this.search = el('input', { type: 'search', placeholder: 'Chercher quelqu\'un', oninput: () => this.draw(), 'aria-label': 'Chercher quelqu\'un' });
    this.bar = el('div.people-bar'); this.root.append(this.bar, this.list);
    for (const e of ['person', 'person-joined', 'person-left', 'people', 'context', 'role']) bus.on(e, () => this.soon());
  }
  soon() { if (!this.t && this.root.isConnected) this.t = setTimeout(() => { this.t = 0; this.draw(); }, 120); }
  draw() {
    const all = everyone(), hands = all.filter((p) => p.hand), adm = S.me.isAdmin;
    if (this.bar.dataset.k !== [all.length > 8, hands.length > 0 && adm, adm].join()) {
      this.bar.dataset.k = [all.length > 8, hands.length > 0 && adm, adm].join();
      fill(this.bar, all.length > 8 ? this.search : null, adm ? el('div.row', {}, el('button.btn.sm', { onclick: async () => { const r = await ask('mute-all'); if (r.success || r.muted) toast(r.muted && r.muted.length ? 'Micros coupés. Chacun peut rouvrir le sien.' : 'Tous les micros sont déjà coupés.'); } }, ic('micOff', 16), 'Couper tous les micros'), hands.length ? el('button.btn.sm', { onclick: () => emit('lower-all-hands') }, 'Baisser les mains') : null) : null);
    }
    const q = this.search.value.trim().toLowerCase();
    const list = all.filter((p) => !q || p.pseudo.toLowerCase().includes(q)).sort((a, b) => (b === S.me) - (a === S.me) || !!b.hand - !!a.hand || !!b.heard - !!a.heard || a.pseudo.localeCompare(b.pseudo));
    fill(this.list, list.map((p) => {
      const me = p === S.me;
      return el('div.person', { class: (p.away ? 'away ' : '') + (p.heard ? 'near' : '') }, face(p),
        el('div.who', {}, el('strong', {}, p.pseudo, me ? el('small', {}, ' (vous)') : null, p.isAdmin ? el('i', { title: 'Anime la salle', html: icon('crown', 13) }) : null), el('small', {}, (p.status ? p.status + ' ' : '') + (me ? where(p).replace('Dans la salle', 'Dans la salle') : where(p)))),
        p.hand ? el('span.emo', { title: 'Main levée' }, '✋') : null, p.muted ? el('span.dim', { title: 'Micro coupé', html: icon('micOff', 16) }) : null,
        me ? null : [iconButton('walk', 'Aller voir ' + p.pseudo, () => goToPerson(p)), iconButton('more', 'Actions', (e) => personMenu(p.id, e.currentTarget))]);
    }), list.length ? null : el('p.empty', {}, 'Personne à ce nom.'), all.length === 1 ? el('p.empty', {}, 'Vous êtes seul pour l\'instant. Partagez le lien de la salle, puis avancez vers les gens pour leur parler.') : null);
  }
}
export { names };
