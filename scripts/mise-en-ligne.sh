#!/usr/bin/env bash
# Met à jour le site, à lancer sur le serveur depuis le dossier de l'application.
#
#   bash scripts/mise-en-ligne.sh [branche]
#
# Il repère comment le site tourne (pm2 ou systemd), sauvegarde les salles,
# installe la branche, redémarre et vérifie. Si la nouvelle version ne répond
# pas, il remet l'ancienne. Rien n'est modifié tant que les contrôles du début
# ne sont pas passés.
set -euo pipefail

# Tout est dans une fonction : le fichier peut changer pendant qu'il s'exécute.
main() {
  local app branch pid="" port data manager="" name="" old keep p
  dire() { printf '\n\033[1m%s\033[0m\n' "$*"; }
  stop() { printf '\n\033[31m%s\033[0m\nRien n'"'"'a été modifié.\n' "$*" >&2; exit 1; }

  app=$(pwd -P)
  [ -f "$app/server/index.js" ] || stop "Lancez cette commande depuis le dossier de l'application."
  git rev-parse --git-dir >/dev/null 2>&1 || stop "Ce dossier n'est pas un dépôt git : la mise à jour doit se faire autrement."
  branch=${1:-$(git rev-parse --abbrev-ref HEAD)}
  node -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' || stop "Il faut Node.js 18 ou plus (ici : $(node -v))."

  # Le site qui tourne en ce moment, dans ce dossier.
  for p in $(pgrep -f 'server/index\.js' || true); do
    [ "$(readlink -f "/proc/$p/cwd" 2>/dev/null)" = "$app" ] && [ "$(cat "/proc/$p/comm" 2>/dev/null)" != bash ] && pid=$p && break
  done
  [ -n "$pid" ] || stop "Le site ne tourne pas depuis ce dossier, ou cet utilisateur ne peut pas le voir. Essayez avec le compte qui l'a lancé."
  lire() { tr '\0' '\n' < "/proc/$pid/environ" | sed -n "s/^$1=//p" | head -1; }
  port=$(lire PORT); port=${port:-3000}
  data=$(lire DATA_DIR); data=${data:-$app/data}

  if command -v pm2 >/dev/null 2>&1; then
    name=$(pm2 jlist 2>/dev/null | node -e '
      let s = ""; process.stdin.on("data", (d) => { s += d; }).on("end", () => {
        try { const l = JSON.parse(s.slice(s.indexOf("[{"))), q = l.find((x) => x.pid === +process.argv[1]) || l.find((x) => x.pm2_env.pm_cwd === process.argv[2]); if (q) console.log(q.pm_id); } catch (e) { /* pm2 ne gère rien */ }
      });' "$pid" "$app") && [ -n "$name" ] && manager=pm2
  fi
  if [ -z "$manager" ]; then
    name=$(ps -o unit= -p "$pid" 2>/dev/null | tr -d ' ' || true)
    case "$name" in user@*|session-*|pm2-*|init.scope|''|-) ;; *.service) manager=systemd ;; esac
  fi
  [ -n "$manager" ] || stop "Je ne reconnais ni pm2 ni systemd. Le site tourne avec le processus $pid : $(tr '\0' ' ' < "/proc/$pid/cmdline")"

  redemarrer() {
    if [ "$manager" = pm2 ]; then pm2 restart "$name" >/dev/null
    elif [ "$(id -u)" = 0 ]; then systemctl restart "$name"; else sudo systemctl restart "$name"; fi
  }
  installer() { npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund; }
  repond() { # attend que la version demandée réponde
    local v=$1 i; for i in $(seq 1 30); do
      curl -fsS -m 3 "http://127.0.0.1:$port/health" 2>/dev/null | grep -q "$v" && return 0; sleep 1
    done; return 1
  }

  dire "Récupération de la branche $branch"
  git fetch origin "+refs/heads/$branch:refs/remotes/origin/$branch" || stop "Branche introuvable, ou accès à GitHub refusé."
  if git show-ref -q --verify "refs/heads/$branch" && ! git merge-base --is-ancestor "$branch" "origin/$branch"; then
    stop "La branche $branch contient ici des changements qui ne sont pas sur GitHub."
  fi

  old=$(git rev-parse HEAD)
  if [ -d "$data" ]; then
    keep="$(dirname "$app")/sauvegarde-salles-$(date +%Y%m%d-%H%M%S)"
    cp -a "$data" "$keep"; dire "Salles sauvegardées dans $keep"
  fi
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    git stash push -q -m "avant mise en ligne du $(date +%F)"; dire "Des fichiers modifiés sur place ont été mis de côté (git stash list)."
  fi

  revenir() {
    set +e; dire "$1 Je remets l'ancienne version."
    git checkout -q -f --detach "$old"; installer >/dev/null; redemarrer
    if repond '"ok"'; then dire "L'ancienne version tourne de nouveau."; else dire "L'ancienne version ne répond pas non plus : regardez les journaux ($manager, $name)."; fi
    exit 1
  }
  dire "Installation"
  git checkout -q -B "$branch" "origin/$branch" || revenir "Impossible de passer sur la nouvelle version."
  installer || revenir "L'installation a échoué."
  dire "Redémarrage ($manager)"
  redemarrer || revenir "Le redémarrage a échoué."
  repond "\"version\":\"$(node -p 'require("./package.json").version')\"" || revenir "La nouvelle version ne répond pas."
  dire "C'est en ligne : $(curl -fsS "http://127.0.0.1:$port/health")"
}
main "$@"
