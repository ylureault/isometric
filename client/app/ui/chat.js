// Messages : à toute la salle ou seulement à ceux qui sont autour de moi.

import { S, bus } from '../state.js';
import { emit, ask } from '../net.js';
import { game } from '../game.js';
import { el, fill, clock, throttle } from '../util.js';
import { choice, iconButton, ic, toast } from './kit.js';
import { play } from '../sound.js';

const linkify = (text) => text.split(/(https?:\/\/[^\s<>"']+)/g).map((s, i) => (i % 2 ? el('a', { href: s, target: '_blank', rel: 'noopener noreferrer' }, s.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)) : s));

export class ChatTab {
  constructor(commands) {
    this.commands = commands; this.scope = 'room'; this.unread = 0; this.typers = new Map();
    this.list = el('div.msgs', { role: 'log' }); this.typing = el('div.typing-line');
    this.input = el('textarea', { rows: 1, maxLength: 500, placeholder: 'Écrire à toute la salle', 'aria-label': 'Votre message' });
    this.scopeUi = choice([['room', 'Toute la salle'], ['group', 'Autour de moi']], 'room', (v) => { this.scope = v; this.hint(); this.input.focus(); });
    this.form = el('form.chat-form', { onsubmit: (e) => { e.preventDefault(); this.send(); } }, this.scopeUi, el('div.chat-in', {}, this.input, iconButton('send', 'Envoyer', null, { type: 'submit', class: 'send' })));
    this.root = el('div.tab-chat', {}, this.list, this.typing, this.form);
    const type = throttle(() => emit('chat-typing', { typing: !!this.input.value, scope: this.scope }), 1500);
    this.input.addEventListener('input', () => { type(); this.grow(); });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.send(); } if (e.key === 'Escape') { this.input.blur(); e.stopPropagation(); } });
    bus.on('chat', (m) => { this.add(m); if (m.socketId !== S.me.id) { if (!this.visible()) { this.unread++; bus.emit('unread', this.unread); } play('chat'); } });
    bus.on('typing', (d) => { clearTimeout(this.typers.get(d.pseudo)); if (d.typing) this.typers.set(d.pseudo, setTimeout(() => { this.typers.delete(d.pseudo); this.type(); }, 4000)); else this.typers.delete(d.pseudo); this.type(); });
    bus.on('context', () => this.hint());
  }
  visible() { return this.root.isConnected && !document.hidden; }
  hint() { const n = game.context.listeners.length; this.input.placeholder = this.scope === 'room' ? 'Écrire à toute la salle' : n ? 'Écrire aux ' + n + ' autour de vous' : 'Personne autour de vous'; if (n === 1 && this.scope === 'group') this.input.placeholder = 'Écrire à la personne avec vous'; }
  type() { const n = [...this.typers.keys()]; this.typing.textContent = !n.length ? '' : n.length === 1 ? n[0] + ' écrit…' : n.length + ' personnes écrivent…'; }
  grow() { this.input.style.height = 'auto'; this.input.style.height = Math.min(110, this.input.scrollHeight) + 'px'; }
  shown() { this.unread = 0; bus.emit('unread', 0); this.draw(); this.hint(); this.list.scrollTop = 1e6; }
  draw() { this.last = null; fill(this.list, S.chat.length ? null : el('p.empty', {}, 'Rien encore. Un lien, une idée, un merci : écrivez-le ici, ça reste dans la salle.')); for (const m of S.chat) this.add(m, true); }
  add(m, quiet) {
    if (!quiet) { const e = this.list.querySelector('.empty'); if (e) e.remove(); }
    const mine = m.socketId === S.me.id || (m.pseudo === S.me.pseudo && !S.people.has(m.socketId)), stick = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80, l = this.last, same = l && l.socketId === m.socketId && l.scope === m.scope && m.timestamp - l.timestamp < 120000;
    this.list.append(el('div.msg', { class: (mine ? 'mine ' : '') + (same ? 'same ' : '') + (m.scope === 'group' ? 'group' : '') }, same ? null : el('header', {}, mine ? 'Vous' : m.pseudo, m.scope === 'group' ? el('em', {}, ' autour de vous') : null, el('time', {}, clock(m.timestamp))), el('p', {}, linkify(m.text))));
    this.last = m; if (stick || mine || quiet) this.list.scrollTop = this.list.scrollHeight;
  }
  async send() {
    const text = this.input.value.trim(); if (!text) return;
    if (text[0] === '/') { if (this.commands(text)) { this.input.value = ''; this.grow(); } return; }
    if (this.scope === 'group' && !game.context.listeners.length) { toast('Personne n\'est à portée de voix. Écrivez à toute la salle, ou approchez-vous.'); return; }
    this.input.value = ''; this.grow(); emit('chat-typing', { typing: false, scope: this.scope });
    const r = await ask('chat-message', { text, scope: this.scope });
    if (r.error) { if (!this.input.value) this.input.value = text; toast(r.error === 'too_fast' ? 'Un message à la fois.' : 'Message non envoyé. Vérifiez votre connexion.', { kind: 'bad' }); }
  }
}
export { ic };
