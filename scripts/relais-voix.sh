#!/usr/bin/env bash
# Installe le relais des voix, à lancer sur le serveur du site.
#
#   bash scripts/relais-voix.sh domaine
#
# Les voix vont d'ordinaire d'un appareil à l'autre. Les réseaux 4G et 5G, et
# certains réseaux d'entreprise, l'interdisent : on entre, on voit tout, mais on
# n'entend rien. Le relais (coturn) fait alors passer la voix par le serveur,
# toujours chiffrée de bout en bout.
#
# Ce que fait ce script : installe coturn, écrit /etc/turnserver.conf, ouvre les
# ports si le pare-feu ufw est actif, et range l'adresse et la clé dans
# data/relais.json, que le site lit tout seul. Relançable sans risque.
set -Eeuo pipefail
trap 'printf "\n\033[31mArrêt à la ligne %s : %s\033[0m\n" "$LINENO" "$BASH_COMMAND" >&2' ERR

main() {
  local domaine="${1:-}" app="" p d ici public secret conf="${TURN_CONF:-/etc/turnserver.conf}" su="" marque="# Insuffle Espace : relais des voix" proprio
  dire() { printf '\n\033[1m%s\033[0m\n' "$*"; }
  stop() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
  [[ "$domaine" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || stop "Donnez le domaine du site : bash scripts/relais-voix.sh espace.exemple.fr"
  [ "$(id -u)" = 0 ] || su=sudo

  # Le dossier du site : celui-ci, sinon celui du site en marche.
  [ -f server/ice.js ] && app=$(pwd -P)
  if [ -z "$app" ]; then
    for p in $(pgrep -f 'index\.js|server/inde' || true); do
      d=$($su readlink -f "/proc/$p/cwd" 2>/dev/null) || continue
      [ "$(basename "$d")" = server ] && d=$(dirname "$d")
      if [ -f "$d/server/ice.js" ] && [ -f "$d/shared/constants.js" ]; then app=$d; break; fi
    done
  fi
  [ -n "$app" ] || stop "Je ne trouve pas le site en marche."
  grep -q 'relais.json' "$app/server/ice.js" || stop "Mettez d'abord le site à jour : cette version ne connaît pas le relais."
  if [ -f "$conf" ] && ! $su grep -qF "$marque" "$conf" && $su grep -qE '^[^#[:space:]]' "$conf"; then stop "Un relais est déjà réglé dans $conf. Je n'y touche pas."; fi

  public=$(getent ahostsv4 "$domaine" | awk 'NR==1 { print $1 }' || true); [ -n "$public" ] || stop "Le domaine $domaine n'a pas d'adresse."
  ici=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -1 || true); ici=${ici:-$public}

  dire "Installation du relais"
  if ! command -v turnserver >/dev/null 2>&1; then
    command -v apt-get >/dev/null 2>&1 || stop "Ce serveur n'utilise pas apt : installez coturn, puis relancez."
    $su apt-get update -qq && $su env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends coturn >/dev/null
  fi
  secret=$($su sed -n 's/^static-auth-secret=//p' "$conf" 2>/dev/null | head -1 || true); [ -n "$secret" ] || secret=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  { cat <<FIN
$marque
listening-port=3478
listening-ip=$ici
relay-ip=$ici
external-ip=$public/$ici
min-port=49160
max-port=51160
realm=$domaine
use-auth-secret
static-auth-secret=$secret
fingerprint
stale-nonce=600
total-quota=2000
no-tls
no-dtls
no-cli
no-multicast-peers
no-software-attribute
# Le relais ne donne accès à rien d'interne.
FIN
    for p in 0.0.0.0-0.255.255.255 10.0.0.0-10.255.255.255 100.64.0.0-100.127.255.255 127.0.0.0-127.255.255.255 169.254.0.0-169.254.255.255 172.16.0.0-172.31.255.255 192.0.0.0-192.0.0.255 192.168.0.0-192.168.255.255 198.18.0.0-198.19.255.255 224.0.0.0-255.255.255.255; do echo "denied-peer-ip=$p"; done
    # Deux personnes sur le relais se parlent à travers l'adresse de ce serveur.
    echo "allowed-peer-ip=$ici"
  } | $su tee "$conf" >/dev/null
  getent group turnserver >/dev/null && $su chown root:turnserver "$conf"; $su chmod 640 "$conf"
  [ ! -f /etc/default/coturn ] || $su sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
  if [ -z "${SANS_SERVICE:-}" ]; then
    $su systemctl enable -q coturn 2>/dev/null || true; $su systemctl restart coturn || stop "Le relais ne démarre pas : sudo journalctl -u coturn -n 30"
    if command -v ufw >/dev/null 2>&1 && $su ufw status | grep -q '^Status: active'; then $su ufw allow 3478 >/dev/null; $su ufw allow 49160:51160/udp >/dev/null; dire "Pare-feu ufw : ports ouverts."; fi
    sleep 1; $su systemctl is-active -q coturn || stop "Le relais s'est arrêté : sudo journalctl -u coturn -n 30"
  fi

  proprio=$(stat -c %U:%G "$app"); $su mkdir -p "$app/data"
  printf '{ "urls": ["turn:%s:3478?transport=udp", "turn:%s:3478?transport=tcp"], "secret": "%s" }\n' "$domaine" "$domaine" "$secret" | $su tee "$app/data/relais.json" >/dev/null
  $su chown "$proprio" "$app/data/relais.json"; $su chmod 600 "$app/data/relais.json"
  dire "Le relais est en place. Si votre hébergeur a son propre pare-feu, ouvrez-y 3478 (TCP et UDP) et 49160 à 51160 (UDP)."
}
main "$@"
