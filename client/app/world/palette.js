// Couleurs et lumières du monde. Un thème règle le ciel, le soleil et l'accent ;
// l'ambiance (open space, bureau…) règle le sol et les murs.

import { finish } from './geo.js';

export const THEMES = {
  jour: { name: 'Jour', sky: ['#bcdcf2', '#eaf1ee', '#fbe7c6'], sun: '#fff0d2', sunI: 3.1, fill: '#eaf2ff', ground: '#d8c6a8', fillI: 0.85, accent: '#ffc93c', glow: 0.25, envK: 0.95, view: 'jour', beam: 0.34 },
  nuit: { name: 'Nuit', sky: ['#070b1d', '#141b40', '#2f2a5c'], sun: '#a9b8ff', sunI: 1.15, fill: '#8f9cec', ground: '#6d5560', fillI: 1.5, accent: '#ffde59', glow: 1, wallTint: '#7f89c8', envK: 0.8, envI: 0.75, envLamp: 2.2, view: 'nuit', beam: 0.1, rim: '#9fb0ff', rimK: 0.55 },
  corporate: { name: 'Corporate', sky: ['#c9d3e0', '#e6ebf1', '#f7f8fa'], sun: '#ffffff', sunI: 2.45, fill: '#f1f5fd', ground: '#c8ced8', fillI: 0.85, accent: '#3b82f6', glow: 0.2, envK: 0.95, view: 'ville', beam: 0.22, floor: ['#d3d9e1', '#c8cfd9'], wall: '#f3f5f8' },
  nature: { name: 'Nature', sky: ['#a9d8d0', '#dcedcf', '#f7efc4'], sun: '#fff3c4', sunI: 3.1, fill: '#e9f8ea', ground: '#b9bf9f', fillI: 0.85, accent: '#5fbf7f', glow: 0.25, envK: 0.95, view: 'foret', beam: 0.32, floor: ['#dcd9c0', '#cfcfb2'], wall: '#f2f1e2' },
  festif: { name: 'Festif', sky: ['#2a1250', '#7a2f7e', '#ff9068'], sun: '#ffc8a2', sunI: 1.7, fill: '#c79fff', ground: '#8a4a6b', fillI: 1, accent: '#ff6b9d', glow: 0.8, wallTint: '#d79ad0', envK: 0.85, envI: 0.85, envLamp: 3, view: 'soir', beam: 0.3, rim: '#ff9ad0', rimK: 0.5 },
};
export const themeOf = (id) => THEMES[id] || THEMES.jour;

// Bois ou carrelage selon l'ambiance.
export const WOOD = ['bureau', 'coworking', 'world-cafe', 'cercle', '1-2-4-all'];

export const C = {
  navy: '#16223f', navyDeep: '#0c1629', ink: '#232a3d', white: '#fbfaf7', cream: '#f3ecdf', yellow: '#ffde59',
  wood: '#c99a63', woodLight: '#e0b985', woodDark: '#8d6239', metal: '#8f98a8', dark: '#2b3142', black: '#1a1e2a',
  leaf: '#4f9d69', leafLight: '#79bd7c', leafDark: '#357a54', pot: '#d98b5f', potWhite: '#efe9df', glass: '#bfe0ee',
};
// Tissus : assez de variété pour vivre, assez peu pour rester cohérent.
// Ce que chaque teinte a dans le ventre : [rugosité, métal].
finish(C.metal, 0.34, 0.75); finish(C.navy, 0.42); finish(C.navyDeep, 0.42); finish(C.dark, 0.36); finish(C.black, 0.28); finish(C.white, 0.4); finish(C.yellow, 0.45);
finish(C.wood, 0.5); finish(C.woodLight, 0.48); finish(C.woodDark, 0.52); finish(C.leaf, 0.42); finish(C.leafLight, 0.42); finish(C.leafDark, 0.45); finish(C.pot, 0.7); finish(C.potWhite, 0.3); finish(C.cream, 0.9);
export const FABRICS = ['#e4a63a', '#3f8f8a', '#d2694b', '#4a6fb5', '#7a6bb0'].map((c) => finish(c, 0.94));
export const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
export const fabricOf = (item) => FABRICS[hash(Math.round(item.x / 4) + ':' + Math.round(item.y / 4)) % FABRICS.length];

export const DEFAULT_LOOK = { colors: { skin: '#f4c9a3', hair: '#2b2320', shirt: '#6b6cff', pants: '#2f3852', shoes: '#2c2c33' }, hairStyle: 'court', accessory: 'none' };
export const LOOKS = {
  skin: ['#fbe0c8', '#f4c9a3', '#e0a87c', '#c0845a', '#8f5a3a', '#5b3826'],
  hair: ['#1f1a1a', '#4a2f22', '#8a5a33', '#d2a25a', '#b5472f', '#c9ccd4', '#5b6bd6', '#d86a9b'],
  shirt: ['#ffde59', '#6b6cff', '#e4603f', '#2f9e8f', '#3b82f6', '#d86a9b', '#f4f1ea', '#2a3350'],
  pants: ['#2f3852', '#4d5f86', '#6b5a48', '#23262f', '#8a8f9c', '#a8835a'],
  shoes: ['#2c2c33', '#f4f1ea', '#8a4b2d', '#e4603f'],
  hairStyle: [['court', 'Court'], ['carre', 'Carré'], ['long', 'Long'], ['chignon', 'Chignon'], ['boucle', 'Bouclé'], ['crete', 'Crête'], ['chauve', 'Sans']],
  accessory: [['none', 'Aucun'], ['glasses', 'Lunettes'], ['headphones', 'Casque audio'], ['cap', 'Casquette'], ['beanie', 'Bonnet'], ['tophat', 'Haut-de-forme'], ['party', 'Fête']],
};
export const randomLook = () => {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const colors = {};
  for (const k of ['skin', 'hair', 'shirt', 'pants', 'shoes']) colors[k] = pick(LOOKS[k]);
  return { colors, hairStyle: pick(LOOKS.hairStyle)[0], accessory: Math.random() < 0.55 ? 'none' : pick(LOOKS.accessory)[0] };
};
