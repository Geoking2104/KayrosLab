#!/usr/bin/env bash
# assemble-www.sh — Copie le site statique KayrosLab dans WWW_ROOT.
# Usage : APP_DIR=/opt/kayroslab WWW_ROOT=/var/www/kayroslab bash deploy/ovh-vps/assemble-www.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/kayroslab}"
WWW_ROOT="${WWW_ROOT:-/var/www/kayroslab}"

if [[ ! -f "${APP_DIR}/index.html" ]]; then
  echo "ERREUR : ${APP_DIR}/index.html introuvable." >&2
  exit 1
fi

stage=$(mktemp -d)
trap 'rm -rf "${stage}"' EXIT

copy_if() {
  local src="$1"
  local dest="$2"
  if [[ -e "${src}" ]]; then
    mkdir -p "$(dirname "${dest}")"
    cp -a "${src}" "${dest}"
  fi
}

for f in index.html index.fr.html integrations.html integrations.fr.html sales-oracle.html sales-oracle.fr.html personas.html personas.fr.html security-governance.html security-governance.fr.html developers.html developers.fr.html demo.html demo.fr.html realisations.html realisations.fr.html decision-memo.html decision-memo.md decision-memo.csv fiche-decision-go-no-go.fr.html fiche-decision-go-no-go.fr.md fiche-decision-go-no-go.fr.csv marketing.css tokens.css site.css studio.css 404.html robots.txt sitemap.xml llms.txt llms-full.txt; do
  copy_if "${APP_DIR}/${f}" "${stage}/${f}"
done

DEMO="kayroslab-complete-with-ai-agents.html"
if [[ -f "${APP_DIR}/${DEMO}" ]]; then
  size=$(wc -c < "${APP_DIR}/${DEMO}")
  if [[ "${size}" -lt 50000 ]]; then
    echo "ERREUR : ${DEMO} n'a que ${size} octets." >&2
    exit 1
  fi
  cp -a "${APP_DIR}/${DEMO}" "${stage}/${DEMO}"
fi

for f in \
  arbitrage.html \
  cycle-timeline.html \
  validation-proposition.html \
  portfolio-dormant.html \
  portfolio-board.html \
  ontology-explorer.html \
  ontology-panel.html \
  livret-blanc-kayroslab.html \
  livret-blanc-positionner.html \
  livret-blanc-ecouter.html \
  livret-blanc-hackathon.html \
  whitepaper-kayroslab.html \
  whitepaper-position.html \
  whitepaper-listen.html \
  whitepaper-hackathon.html
do
  copy_if "${APP_DIR}/${f}" "${stage}/${f}"
done

# Source unique des images du site : assets/ à la racine (assets/readme exclu).
if [[ -d "${APP_DIR}/assets" ]]; then
  mkdir -p "${stage}/assets"
  cp -a "${APP_DIR}/assets/." "${stage}/assets/"
  rm -rf "${stage}/assets/readme"
else
  echo "ERREUR : assets/ manquant." >&2
  exit 1
fi

if [[ -f "${APP_DIR}/backend/web/public/console/index.html" ]]; then
  mkdir -p "${stage}/console"
  cp -a "${APP_DIR}/backend/web/public/console/." "${stage}/console/"
else
  echo "AVERTISSEMENT : console statique absente — /console/ 404." >&2
fi

# Salon : page autonome + packs mémoire (68 auteurs).
if [[ -f "${APP_DIR}/backend/web/public/salon/index.html" ]]; then
  mkdir -p "${stage}/salon"
  cp -a "${APP_DIR}/backend/web/public/salon/." "${stage}/salon/"
  # Cache-busting dérivé du contenu (même règle que publish_pages.mjs) :
  # un ?v= figé laisserait le navigateur servir un ancien app.js.
  if command -v sha256sum >/dev/null 2>&1 && [[ -f "${stage}/salon/app.js" && -f "${stage}/salon/style.css" ]]; then
    js_ver=$(sha256sum "${stage}/salon/app.js" | cut -c1-8)
    css_ver=$(sha256sum "${stage}/salon/style.css" | cut -c1-8)
    sed -i "s/app\.js?v=[A-Za-z0-9._-]*/app.js?v=${js_ver}/g; s/style\.css?v=[A-Za-z0-9._-]*/style.css?v=${css_ver}/g" "${stage}/salon/index.html"
  fi
else
  echo "AVERTISSEMENT : salon statique absent — /salon/ 404." >&2
fi

if [[ -d "${APP_DIR}/legal" ]]; then
  mkdir -p "${stage}/legal"
  cp -a "${APP_DIR}/legal/." "${stage}/legal/"
fi

if [[ -f "${APP_DIR}/frontend/positionning-app/dist/index.html" ]]; then
  mkdir -p "${stage}/positionner-app"
  cp -a "${APP_DIR}/frontend/positionning-app/dist/." "${stage}/positionner-app/"
fi

mkdir -p "${WWW_ROOT}"
chmod 755 "${WWW_ROOT}"
if command -v rsync >/dev/null 2>&1; then
  rsync -a --delete "${stage}/" "${WWW_ROOT}/"
else
  find "${WWW_ROOT}" -mindepth 1 -delete
  cp -a "${stage}/." "${WWW_ROOT}/"
fi
# umask root 077 → dossiers 700, nginx (www-data) lit 403.
find "${WWW_ROOT}" -type d -exec chmod 755 {} +
find "${WWW_ROOT}" -type f -exec chmod 644 {} +
chmod 755 /var/www 2>/dev/null || true

echo "Site statique assemble dans ${WWW_ROOT} ($(find "${WWW_ROOT}" -type f | wc -l) fichiers)."
