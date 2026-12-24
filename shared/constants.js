// Constantes partagées entre le serveur et le client.
// 1 case = 1 mètre partout : rayon de parole, vitesse, mobilier.

const CONSTANTS = {
  VERSION: '3.2.1',

  GRID_MIN: 10,
  GRID_MAX: 100,
  GRID_DEFAULT: 26,

  MAX_PARTICIPANTS: 50,
  MAX_ROOMS: 200,
  MAX_FURNITURE_PER_ROOM: 600,
  MAX_TIMERS_PER_ROOM: 20,
  MAX_WHITEBOARDS_PER_ROOM: 80,
  MAX_VOTES_PER_ROOM: 20,
  MAX_WB_STROKES: 5000,
  MAX_WB_TEXTS: 500,
  MAX_WB_POSTITS: 300,
  MAX_WB_IMAGES: 80,
  MAX_IMAGE_BYTES: 950000, // sous la limite habituelle d'un nginx (1 Mo)
  MAX_IMAGES_PER_ROOM: 400,
  MAX_IMAGE_BYTES_PER_ROOM: 150e6,
  MAX_DOT_VOTES: 3,
  MAX_CHAT_MESSAGES_STORED: 500,
  MAX_TABLE_NOTES_LENGTH: 10000,
  MAX_BRIEF_LENGTH: 400,
  MAX_AGENDA_STEPS: 40,
  MAX_GROUPS: 12,
  MAX_GROUP_SETS: 20,
  MAX_DECISIONS: 200,
  MAX_VOTE_LOG: 200,

  ROOM_CLEANUP_INTERVAL: 300000,
  EMPTY_ROOM_CLEANUP_TIMEOUT: 60000,
  DISCONNECTED_CLEANUP_TIMEOUT: 45000,
  RECONNECT_TIMEOUT: 45000, // délai laissé à une connexion qui flanche

  AUDIO_RADIUS: 3,
  AUDIO_RADIUS_MIN: 0.5,
  AUDIO_RADIUS_MAX: 20,

  WALK_SPEED: 3.6, // m/s
  RUN_SPEED: 6.4,
  POSITION_SEND_RATE: 15, // par seconde
  INTERPOLATION_DELAY: 130, // ms de retard d'affichage des autres : le prix de la fluidité

  INVITE_CODE_LENGTH: 6,

  // Garde-fous : événements par seconde et par connexion
  RATE_LIMIT_POSITION: 30,
  RATE_LIMIT_STROKE: 80,
  RATE_LIMIT_GENERIC: 20,
  RATE_LIMIT_CHAT_MS: 400,

  ENVIRONMENTS: ['commun', 'open-space', 'bureau', 'salle-de-conference', 'coworking', 'world-cafe', 'forum-ouvert', 'cercle', 'fishbowl', '1-2-4-all'],

  DEFAULT_COLORS: {
    skin: '#f4c9a3',
    hair: '#2b2320',
    shirt: '#6b6cff',
    pants: '#2f3852',
    shoes: '#2c2c33',
  },
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CONSTANTS;
}
