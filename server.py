#!/usr/bin/env python3
"""Serveur de table de JDR : carte partagée, tokens et brouillard de guerre.

Lance-le avec `python server.py`, puis :
  - les joueurs ouvrent l'URL affichée (ou scannent le QR code) sur leur téléphone ;
  - l'écran joueurs (TV) est sur /table ;
  - l'écran MJ est sur /mj, accessible uniquement depuis ce PC.
"""

import argparse
import asyncio
import io
import ipaddress
import json
import logging
import math
import os
import re
import secrets
import socket
import time
import unicodedata
from pathlib import Path

import segno
from aiohttp import WSMsgType, web

ROOT = Path(__file__).resolve().parent
STATIC_DIR = ROOT / "static"
MAPS_DIR = ROOT / "maps"
PORTRAITS_DIR = ROOT / "portraits"
NPC_PORTRAITS_DIR = PORTRAITS_DIR / "pnj"  # portraits des PNJ et monstres, à part de ceux des persos
IMAGES_DIR = ROOT / "images"  # illustrations à montrer sur la TV (lettres, objets, lieux...)
PLAYERS_DIR = ROOT / "joueurs"  # fiches des persos joueurs : <nom>.json et <nom>.pdf, reliés par leur nom
PROFILES_DIR = PLAYERS_DIR / "json"  # fiches en JSON, qui remplissent la fiche du perso dans l'appli
SHEETS_DIR = PLAYERS_DIR / "fiches"  # fiches en PDF, que chaque joueur ouvre depuis son téléphone
LEGACY_SHEETS_DIR = ROOT / "fiches"  # ancien dossier des PDF, déplacé dans joueurs/fiches/ au démarrage
DATA_DIR = ROOT / "data"
SAVES_DIR = DATA_DIR / "saves"  # une partie = un fichier <id>.json
TRASH_DIR = DATA_DIR / "corbeille"  # les parties supprimées atterrissent ici
LEGACY_STATE_FILE = DATA_DIR / "state.json"  # ancienne sauvegarde unique, reprise au démarrage

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
SHEET_EXTS = {".pdf"}
TOKEN_SIZES = (0.25, 0.5, 1, 2, 3)  # en cases : minuscule, normal, grand, énorme, gigantesque
DEFAULT_TOKEN_SIZE = 0.5
CRIT_SUCCESS = 5  # d100 : de 1 à 5, réussite critique (quel que soit le %)
CRIT_FAIL = 96  # de 96 à 100, échec critique (quel que soit le %)
# Postures : focus (+5 % aux jets, dons à 1 psy de moins), offensive (réussite critique de 1 à 10,
# dégâts complets), défensive (peut riposter). L'appli applique elle-même les effets sur les dés.
POSTURES = ("focus", "offensive", "defensive")
FOCUS_BONUS = 5
OFFENSIVE_CRIT = 10
DICE = (4, 6, 8, 10, 12, 20, 100)  # dés possibles (le d100 sert aux jets de %)
FOCUS_GIFT_DISCOUNT = 1  # en posture Focus, un don qui coûte de la psy en coûte 1 de moins (X psy : X - 1)
SCORES = ("physique", "social", "mental")  # les trois stats d'une fiche, en %
PROFILE_LIMIT = 60  # compétences, dons, objets ou langues par fiche
# Effets visuels des dons sur la TV (voir static/effects.js). Un don a celui de son champ "effet",
# sinon celui que devine EFFECT_GUESSES d'après son nom et sa description, sinon "magie".
EFFECTS = ("feu", "vent", "fumee", "terre", "soin", "foudre", "glace", "musique", "ombre", "magie")
EFFECT_ALIASES = {"flamme": "feu", "air": "vent", "brume": "fumee", "fumée": "fumee", "pierre": "terre",
                  "eclair": "foudre", "givre": "glace", "son": "musique", "obscurite": "ombre"}
EFFECT_GUESSES = [  # dans l'ordre : le premier qui correspond gagne (« Suie : déflagration de fumée » -> fumée)
    ("soin", r"\b(soign|soin|gueri|vitalite|regenere)"),
    ("fumee", r"\b(fumee|suie|brume|brouillard|nuage|cendre)"),
    ("musique", r"\b(sonor|musi|melod|harmon|resonan|chant|flute)"),
    ("ombre", r"\b(ombre|obscur|tenebr|voile|crepus|spectr)"),
    ("feu", r"\b(feu|flamm|brul|enflamm|combust|incend|pyro|braise)"),
    ("foudre", r"\b(foudre|eclair|electr|orage)"),
    ("glace", r"\b(glace|givre|gel|froid|boreal|cryo)"),
    ("vent", r"\b(vent|zephyr|souffle|brise|air|tempete|bourrasque)"),
    ("terre", r"\b(pierre|roc|terre|mur|tete|charge|renvers|frapp|fracass|seisme)"),
]
ADVANTAGE_BONUS = 10  # avantage : +10 % sur un jet (au choix du joueur) ; désavantage : -10 % (au choix du MJ)
FREE_ROLL_INTERVAL = 5.0  # secondes minimum entre deux lancers libres d'un même joueur
RECENT_ROLLS = 15  # derniers jets gardés pour l'écran MJ (en mémoire seulement)
SAVE_DELAY = 1.0  # au plus une écriture de sauvegarde par seconde
SCAN_INTERVAL = 2.0  # secondes entre deux scans des dossiers d'images
STATS = ("hp", "psy")  # barres de chaque perso : points de vie et de psy
STAT_LIMIT = 9999
INVENTORY_LIMIT = 300  # objets par perso
VISION_DEFAULT = 20  # rayon de vision d'un nouveau perso, en cases (0 = illimité)
VISION_MAX = 200
WALL_LIMIT = 3000  # murs par carte
WALL_POINTS = 500  # points par mur
# Mur plein, porte (un segment), fenêtre (vue sans passage), seuil (ne bloque rien). Au-delà d'une
# ouverture (porte ouverte, fenêtre, seuil), la distance de vue qui reste est divisée par OPENING_FACTOR.
WALL_KINDS = ("wall", "door", "window", "threshold")
OPENING_FACTOR = 3  # même valeur que OPENING_FACTOR dans static/sight.js
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
PARTY = "*groupe*"  # vue de la TV : ce que voit l'ensemble des persos
PING_INTERVAL = 0.3  # secondes minimum entre deux pings d'un même écran
MOVE_DEFAULT = 3  # déplacement d'un nouveau perso, en cases (rayon autour de sa position de départ)
MOVE_MAX = 99
MESSAGE_LIMIT = 500  # messages gardés dans la partie (les plus anciens partent)
MESSAGE_LENGTH = 1000
ADVENTURE_DICE = 4  # dés d'aventure partagés : blancs chez les PJ, noirs chez le MJ (même valeur dans static/common.js)
# Ambiance d'une carte (voir static/ambiance.js) : météo, lumière, teinte de scène.
WEATHERS = (None, "pluie", "orage", "neige", "brume", "vent", "cendres", "lucioles")
LIGHTS = ("jour", "crepuscule", "nuit", "souterrain")
TINTS = (None, "sang", "poison", "or", "glace")
PRESET_LIMIT = 50  # ambiances enregistrées par le MJ
# Décors animés posés sur une carte (voir static/decor.js), et leur taille en cases (rayon).
DECOR_KINDS = ("feu", "torche", "incendie", "fumee", "brume", "portail", "poison", "runes", "eau")
DECOR_SIZE = (0.25, 8)
DECOR_LIMIT = 300  # décors par carte
# Effets ponctuels que le MJ déclenche (voir static/effects.js) : à un endroit de la carte, ou
# sur tout l'écran (flash, seisme).
FX_KINDS = ("explosion", "eboulement", "foudre", "apparition", "flash", "seisme")
FX_SCREEN = ("flash", "seisme")

log = logging.getLogger("jdr")


def lan_ip():
    """IP du PC sur le réseau local (aucun paquet n'est réellement envoyé)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def list_images(folder, exts=IMAGE_EXTS):
    if not folder.is_dir():
        return []
    names = (p.name for p in folder.iterdir() if p.is_file() and p.suffix.lower() in exts)
    return sorted(names, key=str.lower)


def new_game_state():
    # rolls : jets demandés par le MJ, en attente que le joueur lance les dés
    # free_dice : les joueurs peuvent lancer des dés librement depuis leur téléphone
    # presets : ambiances enregistrées par le MJ, id -> {"id", "name", "ambiance"}
    return {"active_map": None, "show_qr": True, "characters": {}, "npcs": {}, "maps": {},
            "tv": new_tv_state(), "rolls": {}, "free_dice": True, "presets": {},
            # turn : le perso qui a la main, seul à pouvoir bouger, dans un cercle de `radius` cases autour
            # de (x, y), le centre de son token quand il a reçu la main (None tant qu'il n'est pas posé).
            # None : personne n'a la main, aucun joueur ne bouge.
            "turn": None,
            # messages : secrets du MJ à un joueur, et ses réponses ({"id", "character_id", "from": "gm" ou
            # "player", "text", "time"}), du plus ancien au plus récent
            "messages": [],
            # adventure : dés d'aventure blancs, chez les PJ ; les autres (ADVENTURE_DICE - adventure)
            # sont noirs, chez le MJ. Un dé utilisé change de camp.
            "adventure": ADVENTURE_DICE}


def new_tv_state():
    # follow : la TV cadre les persos ; curtain : TV et téléphones au noir ; show : image montrée par-dessus la carte
    return {"follow": True, "curtain": False, "show": None}


def new_save_id(name):
    """Identifiant lisible tiré du nom : « La Crypte maudite » -> la-crypte-maudite-3f9a1c."""
    base = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    base = re.sub(r"[^A-Za-z0-9]+", "-", base).strip("-").lower()[:24] or "partie"
    return f"{base}-{secrets.token_hex(3)}"


def save_name(value):
    name = text(value, 60).strip()
    if not name:
        raise ValueError("nom de partie vide")
    return name


def new_map_state():
    return {
        "title": "",  # nom affiché sur la TV au changement de carte ("" = nom du fichier)
        "grid": {"size": 70},  # taille d'une case en pixels : unité des tokens et de la vision
        "fog": {"enabled": True, "base": "hidden", "ops": []},
        "vision": False,  # murs et vision des joueurs actifs
        "walls": [],  # [{"id", "kind", "points": [[x, y], ...], "open", "locked"}] : voir WALL_KINDS
        "tokens": {},
        "notes": {},
        "ambiance": new_ambiance(),
        "decor": {},  # id -> {"id", "kind", "x", "y", "size", "hidden"} (voir DECOR_KINDS)
    }


def new_ambiance():
    # weather : météo (None : aucune), intensity : 1 à 3, light : heure du jour, tint : teinte
    # de la scène (None : aucune), flicker : lumière vacillante (torches)
    return {"weather": None, "intensity": 2, "light": "jour", "tint": None, "flicker": False}


def ambiance_fields(target, fields):
    """Applique à `target` (ambiance d'une carte) les champs reçus, vérifiés."""
    for key, value in fields.items():
        if key == "weather":
            if value not in WEATHERS:
                raise ValueError(f"météo inconnue : {value!r}")
            target["weather"] = value
        elif key == "intensity":
            target["intensity"] = count(value, 1, 3)
        elif key == "light":
            if value not in LIGHTS:
                raise ValueError(f"lumière inconnue : {value!r}")
            target["light"] = value
        elif key == "tint":
            if value not in TINTS:
                raise ValueError(f"teinte inconnue : {value!r}")
            target["tint"] = value
        elif key == "flicker":
            target["flicker"] = bool(value)
    return target


def decor_kind(value):
    if value not in DECOR_KINDS:
        raise ValueError(f"décor inconnu : {value!r}")
    return value


def decor_size(value):
    return round(max(DECOR_SIZE[0], min(DECOR_SIZE[1], num(value))), 2)


# Validation des messages reçus : toute valeur invalide lève ValueError/KeyError/TypeError,
# et le message est simplement ignoré.

def num(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"nombre invalide : {value!r}")
    return round(float(value), 2)


def ident(value):
    if not isinstance(value, str) or not ID_RE.match(value):
        raise ValueError(f"identifiant invalide : {value!r}")
    return value


def text(value, limit):
    if not isinstance(value, str):
        raise ValueError(f"texte invalide : {value!r}")
    return value[:limit]


def count(value, low, high):
    """Nombre entier ramené dans [low, high]."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"nombre invalide : {value!r}")
    return int(min(high, max(low, round(value))))


def stat_name(value):
    if value not in STATS:
        raise ValueError(f"barre inconnue : {value!r}")
    return value


def new_character(cid, name, portrait):
    # Un max à 0 veut dire que le MJ n'a pas encore défini la barre : elle n'est pas affichée.
    return {
        "id": cid, "name": name, "portrait": portrait,
        "hp": 0, "hp_max": 0, "psy": 0, "psy_max": 0,
        "vision": VISION_DEFAULT,  # rayon en cases, 0 = jusqu'aux murs
        "inventory": [],  # [{"id", "name", "qty", "description"}] (description : objets venus de sa fiche)
        "sheet": None,  # nom de sa fiche dans joueurs/ : joueurs/json/<sheet>.json et joueurs/fiches/<sheet>.pdf
        "sheet_pdf": None,  # nom du PDF de sa fiche, s'il existe (tenu à jour avec les fichiers)
        "profile": None,  # contenu de sa fiche JSON (voir parse_profile), tenu à jour avec le fichier
        # Équipement de sa fiche déjà mis dans l'inventaire (noms sans accents) : un objet que le
        # joueur a retiré ne revient pas quand le fichier change.
        "sheet_items": {"sheet": None, "names": []},
        "posture": "focus",
        # Au plus un avantage (+10 %, le joueur choisit quand) et un désavantage (-10 %, le MJ choisit
        # quand), donnés par le MJ et perdus une fois utilisés.
        "advantage": False, "disadvantage": False,
        "move": MOVE_DEFAULT,  # cases qu'il peut parcourir quand il a la main (rayon autour de son départ)
        "state": None,  # état choisi parmi ceux de sa fiche (profile["etats"]), ou None
    }


def new_npc(nid, name, portrait, unique):
    # Générique (unique=False) : un modèle, chaque token posé a ses propres PV / psy.
    # Unique : un seul PNJ, dont les PV / psy le suivent d'une carte à l'autre.
    return {
        "id": nid, "name": name, "portrait": portrait, "unique": unique,
        "hp": 0, "hp_max": 0, "psy": 0, "psy_max": 0, "size": DEFAULT_TOKEN_SIZE, "notes": "",
        # Statistiques (None : pas renseignée) ; traits : compétences, dons, équipement... en texte libre
        "level": None, "physique": None, "social": None, "mental": None, "traits": "",
        "posture": "focus", "posture_visible": True,  # visible : les joueurs voient sa posture sur son token
    }


def new_token(tid):
    return {
        "id": tid, "character_id": None, "npc_id": None, "name": "", "portrait": None,
        "x": 0.0, "y": 0.0, "size": DEFAULT_TOKEN_SIZE, "hidden": False,
        "hp": 0, "hp_max": 0, "psy": 0, "psy_max": 0,  # PNJ générique ou token libre (MJ seulement)
        "posture": "focus", "posture_visible": True,  # idem (pour un perso ou un PNJ unique : celle de sa fiche)
    }


TOKEN_STATS = ("hp", "hp_max", "psy", "psy_max")


def set_max(holder, key, value):
    """Change le max d'une barre (`hp_max` ou `psy_max`) d'un perso, PNJ ou token."""
    stat, old_max = key[:-4], holder[key]
    holder[key] = count(value, 0, STAT_LIMIT)
    # Barre qui vient d'être définie : on la remplit ; sinon on la garde sous le max.
    full = old_max == 0 or holder[stat] == old_max
    holder[stat] = holder[key] if full else min(holder[stat], holder[key])


def change_stat(holder, msg):
    """Change une barre, de `delta` (boutons − / +) ou à une `value` précise."""
    stat = stat_name(msg["stat"])
    value = holder[stat] + count(msg["delta"], -STAT_LIMIT, STAT_LIMIT) if "delta" in msg else msg["value"]
    holder[stat] = count(value, 0, holder[f"{stat}_max"])


def closest_size(value):
    """Taille d'un token d'une ancienne partie ramenée à la plus proche qui existe (4×4 → 3×3)."""
    return min(TOKEN_SIZES, key=lambda size: abs(size - num(value)))


def posture_name(value):
    if value not in POSTURES:
        raise ValueError(f"posture inconnue : {value!r}")
    return value


def plain(value):
    """Texte sans accents ni majuscules, pour comparer des noms : « Défensive » -> « defensive »."""
    return unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower().strip()


# Fiche JSON d'un perso joueur (dossier joueurs/json/) : voir le README pour le format. Toute
# valeur invalide lève ValueError avec un message lisible, affiché au MJ.

def sheet_int(value, low, high, field):
    """Nombre d'une fiche : 75, ou en texte « 75 % », « +15 % »."""
    if isinstance(value, str):
        match = re.fullmatch(r"\s*([+\-−]?)\s*(\d+)\s*%?\s*", value)
        if not match:
            raise ValueError(f"« {field} » : nombre attendu, pas {value!r}")
        value = int(match[2]) * (-1 if match[1] in ("-", "−") else 1)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"« {field} » : nombre attendu, pas {value!r}")
    return int(min(high, max(low, round(value))))


def sheet_text(value, limit, field):
    if value is None:
        return ""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        value = str(value)
    if not isinstance(value, str):
        raise ValueError(f"« {field} » : texte attendu")
    return value.strip()[:limit]


def sheet_list(data, key, parse):
    """Liste d'une fiche (absente = vide)."""
    items = data.get(key)
    if items is None:
        return []
    if not isinstance(items, list):
        raise ValueError(f"« {key} » : liste [ ... ] attendue")
    return [parse(item, f"{key} n°{i + 1}") for i, item in enumerate(items[:PROFILE_LIMIT])]


def sheet_cost(value, field):
    """Coût d'un don : un nombre, ou "X" quand le joueur choisit combien il dépense."""
    if value is None:
        return 0
    if isinstance(value, str) and value.strip().upper() == "X":
        return "X"
    return sheet_int(value, 0, STAT_LIMIT, field)


def parse_skill(item, field):
    if not isinstance(item, dict):
        raise ValueError(f"{field} : objet {{ \"nom\": ..., \"bonus\": ... }} attendu")
    name = sheet_text(item.get("nom"), 100, f"{field} : nom")
    if not name:
        raise ValueError(f"{field} : nom manquant")
    return {"nom": name, "bonus": sheet_int(item.get("bonus", 0), -100, 100, f"{field} : bonus"),
            "description": sheet_text(item.get("description"), 500, f"{field} : description")}


def parse_cost_text(value, field):
    """Coût écrit comme sur les fiches : « 2 psy », « X psy », « 2 psy / 4 pv », « Passif ».
    Renvoie (psy, PV, passif ?)."""
    words = sheet_text(value, 60, field)
    if plain(words) in ("", "passif"):
        return None, None, plain(words) == "passif"
    found = {kind.lower(): amount for amount, kind in re.findall(r"(\d+|[xX])\s*(psy|pv)\b", words, re.IGNORECASE)}
    if not found:
        raise ValueError(f"« {field} » : écris par exemple \"2 psy\", \"X psy\", \"2 psy / 4 pv\" ou \"Passif\", pas {words!r}")
    return found.get("psy"), found.get("pv"), False


DICE_RE = re.compile(r"(\d*)\s*d\s*(\d+)", re.IGNORECASE)  # « 1D4 », « 2d6 », « d8 »


def heal_dice(value):
    """« 1D4 » -> "1D4" (soin aux dés : le serveur lance les dés), ou None si ce n'en est pas un."""
    match = isinstance(value, str) and DICE_RE.fullmatch(value.strip())
    if not match:
        return None
    n, faces = int(match[1] or 1), int(match[2])
    if not 1 <= n <= 10 or faces not in DICE:
        raise ValueError(f"dés de soin impossibles : {value!r}")
    return f"{n}D{faces}"


def parse_heal(item, description, field):
    """PV rendus par un don de soin : un nombre, "X" (autant que ce que le joueur dépense), des dés
    ("1D4" : lancés au moment du soin) ou 0. Pris dans "soin" s'il y est, sinon dans la description
    (« Soigne X PV... », « soigne 2 pv », « 1D4 soin », « soigne 1d6 »)."""
    heal = item.get("soin")
    if heal is None:
        words = plain(description)
        match = (re.search(r"\bsoigne\s+(\d*d\d+|\d+|x)\b", words)
                 or re.search(r"\b(\d*d\d+)\s*(?:pv\s*)?(?:de\s+)?soin\b", words))
        heal = match[1].upper() if match else 0
    elif heal is True:
        heal = "X"
    elif heal is False:
        heal = 0
    return heal_dice(heal) or sheet_cost(heal, field)


def parse_gift(item, field):
    if not isinstance(item, dict):
        raise ValueError(f"{field} : objet {{ \"nom\": ..., ... }} attendu")
    name = sheet_text(item.get("nom"), 100, f"{field} : nom")
    if not name:
        raise ValueError(f"{field} : nom manquant")
    description = sheet_text(item.get("description"), 1000, f"{field} : description")
    # Coût : "cout_psy" et "cout_pv", ou "cout" en texte comme sur la fiche (les premiers l'emportent).
    psy, hp, passive = parse_cost_text(item["cout"], f"{field} : cout") if item.get("cout") is not None else (None, None, False)
    return {"nom": name, "description": description,
            "cout_psy": sheet_cost(item.get("cout_psy", psy), f"{field} : cout_psy"),
            "cout_pv": sheet_cost(item.get("cout_pv", hp), f"{field} : cout_pv"),
            "soin": parse_heal(item, description, f"{field} : soin"),
            "effet": parse_effect(item, name, description, f"{field} : effet"),
            "etats": parse_states(description),
            "passif": bool(item.get("passif", passive))}


def parse_effect(item, name, description, field):
    """Effet visuel d'un don : son champ "effet", ou deviné d'après son nom et sa description."""
    effect = item.get("effet")
    if effect is not None and effect != "":
        effect = plain(sheet_text(effect, 20, field))
        effect = EFFECT_ALIASES.get(effect, effect)
        if effect not in EFFECTS:
            raise ValueError(f"« {field} » : {', '.join(EFFECTS)}, pas {item['effet']!r}")
        return effect
    words = plain(f"{name} {description}")
    return next((effect for effect, pattern in EFFECT_GUESSES if re.search(pattern, words)), "magie")


def gift_power(gift, amount):
    """Force de l'effet visuel, de 0.8 à 3 selon ce que coûte le don (X compris, avant le Focus)."""
    spent = sum(amount if cost == "X" else cost for cost in (gift["cout_psy"], gift["cout_pv"]))
    return round(min(3.0, 0.8 + 0.25 * spent), 2)


# États d'un perso, décrits dans un de ses dons : « État Tempête (Émotions brutes) : Bonus +20% Social,
# Malus -10% Mental, Style agressif. État Lame (Froideur clinique) : Bonus +10% Mental, ... ».
STATE_RE = re.compile(r"[ÉéEe]tat\s+([^\s(:.,]+)\s*(?:\(([^)]*)\))?\s*:\s*(.*?)(?=[ÉéEe]tat\s+[^\s(:.,]+\s*(?:\([^)]*\))?\s*:|$)", re.S)
STATE_MOD_RE = re.compile(r"(Bonus|Malus)\s*([+\-−]?)\s*(\d+)\s*%\s*(?:(?:de|en|à|au|aux)\s+)?(Physique|Social|Mental)\s*,?\s*", re.I)


def parse_states(description):
    """États décrits par un don (au moins deux), sinon None : [{"nom", "detail", "mods", "texte"}],
    mods : {"social": 20, "mental": -10} (ajoutés tout seuls aux jets sur ces stats)."""
    states = []
    for name, detail, body in STATE_RE.findall(description):
        mods = {}
        for word, _, value, stat in STATE_MOD_RE.findall(body):
            mods[plain(stat)] = int(value) * (-1 if plain(word) == "malus" else 1)
        texte = STATE_MOD_RE.sub("", body).strip(" ,.;")
        states.append({"nom": name.strip()[:30], "detail": detail.strip()[:60], "mods": mods, "texte": texte[:200]})
    names = [plain(s["nom"]) for s in states]
    return states if len(states) >= 2 and len(set(names)) == len(names) else None


def link_passives(gifts):
    """Passif qui rend des PV quand un autre don est utilisé (« Chaque fois que Kaël utilise
    Résonance apaisante, il récupère également 1 PV ») : noté sur ce don ("bonus_pv", "bonus_de")."""
    for passive in (g for g in gifts if g["passif"]):
        match = re.search(r"utilise\s+(.+?)\s*,?\s+(?:il|elle|iel)?\s*recupere\s+(?:egalement\s+|aussi\s+)?(\d+)\s*pv",
                          plain(passive["description"]))
        if not match:
            continue
        for gift in gifts:
            if not gift["passif"] and plain(gift["nom"]) == match[1].strip():
                gift["bonus_pv"], gift["bonus_de"] = int(match[2]), passive["nom"]
    return gifts


def roll_heal(heal, amount):
    """PV rendus par un soin, et les dés lancés ([{"die", "value"}], vide sans dés)."""
    if heal == "X":
        return amount, []
    dice = heal_dice(heal) if isinstance(heal, str) else None
    if not dice:
        return heal, []
    n, faces = (int(v) for v in dice.split("D"))
    rolls = [{"die": faces, "value": secrets.randbelow(faces) + 1} for _ in range(n)]
    return sum(r["value"] for r in rolls), rolls


def state_of(character):
    """État actuel du perso ({"nom", "detail", "mods", "texte"}), ou None."""
    states = (character.get("profile") or {}).get("etats") or []
    return next((s for s in states if s["nom"] == character.get("state")), None)


def gift_amount(gift, amount):
    """X choisi par le joueur, s'il en faut un (coût ou soin « X »), sinon None."""
    if "X" not in (gift["cout_psy"], gift["cout_pv"], gift["soin"]):
        return None
    if amount is None:
        raise ValueError("combien dépenser pour ce don ?")
    return count(amount, 1, STAT_LIMIT)


def parse_gear(item, field):
    if isinstance(item, str):
        item = {"nom": item}
    if not isinstance(item, dict):
        raise ValueError(f"{field} : objet {{ \"nom\": ..., \"description\": ... }} attendu")
    name = sheet_text(item.get("nom"), 100, f"{field} : nom")
    if not name:
        raise ValueError(f"{field} : nom manquant")
    return {"nom": name, "description": sheet_text(item.get("description"), 500, f"{field} : description")}


def parse_profile(data):
    """Fiche JSON -> fiche du perso telle que l'appli la garde (champs manquants : vides)."""
    if not isinstance(data, dict):
        raise ValueError("le fichier doit contenir un objet { ... }")
    def score(key, high):
        value = data.get(key)
        return None if value is None or value == "" else sheet_int(value, 0, high, key)
    posture = data.get("posture")
    if posture is not None and posture != "":
        posture = plain(sheet_text(posture, 20, "posture"))
        if posture not in POSTURES:
            raise ValueError(f"« posture » : focus, offensive ou defensive, pas {data['posture']!r}")
    languages = data.get("langues")
    if isinstance(languages, str):
        languages = [part for part in languages.split(",")]
    gifts = link_passives(sheet_list(data, "dons", parse_gift))
    return {
        "nom": sheet_text(data.get("nom"), 60, "nom"),
        "race": sheet_text(data.get("race"), 120, "race"),
        "portrait": sheet_text(data.get("portrait"), 200, "portrait") or None,
        "niveau": score("niveau", 99),
        "deplacement": score("deplacement", MOVE_MAX),
        "vie": score("vie", STAT_LIMIT),
        "psy": score("psy", STAT_LIMIT),
        **{key: score(key, 100) for key in SCORES},
        "posture": posture or None,
        "themes": sheet_text(data.get("themes"), 200, "themes"),
        "style": sheet_text(data.get("style"), 200, "style"),
        "histoire": sheet_text(data.get("histoire"), 4000, "histoire"),
        "langues": [t for t in sheet_list({"langues": languages}, "langues", lambda v, f: sheet_text(v, 60, f)) if t],
        "competences": sheet_list(data, "competences", parse_skill),
        "dons": gifts,
        # États du perso (Tempête / Lame...), décrits par un de ses dons : il en change sur sa fiche.
        "etats": next((g["etats"] for g in gifts if g["etats"]), None),
        "equipement": sheet_list(data, "equipement", parse_gear),
    }


def gift_cost(gift, posture, amount=None):
    """(psy, PV) dépensés pour utiliser un don. « X » : `amount` (voir gift_amount). En posture
    Focus, un don qui coûte de la psy en coûte FOCUS_GIFT_DISCOUNT de moins (1 psy : gratuit ;
    X psy : X - 1). Même calcul que giftCost dans static/common.js."""
    def resolve(cost):
        if cost != "X":
            return cost
        if amount is None:
            raise ValueError("combien dépenser pour ce don ?")
        return count(amount, 1, STAT_LIMIT)
    psy, hp = resolve(gift["cout_psy"]), resolve(gift["cout_pv"])
    if posture == "focus" and psy > 0:
        psy = max(0, psy - FOCUS_GIFT_DISCOUNT)
    return psy, hp


def die_sides(value):
    if value not in DICE:
        raise ValueError(f"dé inconnu : {value!r}")
    return value


def roll_odds(base, posture, bonus=0):
    """% de réussite et seuil de réussite critique d'un jet, selon la posture de celui qui lance et
    son avantage / désavantage (`bonus` : +10, -10 ou 0)."""
    target = None
    if base is not None:
        target = max(0, min(100, base + (FOCUS_BONUS if posture == "focus" else 0) + bonus))
    return target, OFFENSIVE_CRIT if posture == "offensive" else CRIT_SUCCESS


def roll_outcome(value, target, crit=CRIT_SUCCESS):
    """Résultat d'un d100 face à un % (None : pas de %, seuls les critiques comptent)."""
    if value <= crit:
        return "crit_success"
    if value >= CRIT_FAIL:
        return "crit_fail"
    if target is None:
        return None
    return "success" if value <= target else "fail"


def token_size(value):
    if value not in TOKEN_SIZES:
        raise ValueError(f"taille invalide : {value!r}")
    return value


def segment_dist2(px, py, ax, ay, bx, by):
    """Distance au carré entre le point (px, py) et le segment [a, b]."""
    dx, dy = bx - ax, by - ay
    len2 = dx * dx + dy * dy
    t = min(1.0, max(0.0, ((px - ax) * dx + (py - ay) * dy) / len2)) if len2 else 0.0
    x, y = ax + t * dx - px, ay + t * dy - py
    return x * x + y * y


def in_polygon(x, y, pts):
    """Le point (x, y) est-il dans le polygone ? (méthode du rayon)"""
    inside = False
    for (xi, yi), (xj, yj) in zip(pts, pts[-1:] + pts[:-1]):
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
    return inside


class FogArea:
    """Zones révélées d'une carte. Même logique que FogArea dans static/fog.js."""

    def __init__(self, fog):
        self.base_revealed = fog["base"] == "revealed"
        self.ops = []  # (révèle ?, boîte englobante, test d'appartenance ou None si la boîte suffit)
        for op in fog["ops"]:
            self.ops.append((op["mode"] == "reveal", *self.shape(op)))

    @staticmethod
    def shape(op):
        if op["shape"] == "rect":
            return (op["x"], op["y"], op["x"] + op["w"], op["y"] + op["h"]), None
        if op["shape"] == "circle":
            cx, cy, r = op["cx"], op["cy"], op["r"]
            return (cx - r, cy - r, cx + r, cy + r), lambda x, y: (x - cx) ** 2 + (y - cy) ** 2 <= r * r
        pts = op["points"]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        if op["shape"] == "poly":
            return (min(xs), min(ys), max(xs), max(ys)), lambda x, y: in_polygon(x, y, pts)
        r = op["r"]  # trait de pinceau
        segments = [(*a, *b) for a, b in zip(pts, pts[1:])] or [(*pts[0], *pts[0])]
        return ((min(xs) - r, min(ys) - r, max(xs) + r, max(ys) + r),
                lambda x, y: any(segment_dist2(x, y, *seg) <= r * r for seg in segments))

    def is_revealed(self, x, y):
        # Les opérations s'empilent : la dernière qui touche le point décide.
        for reveal, (x0, y0, x1, y1), contains in reversed(self.ops):
            if not (x0 <= x <= x1 and y0 <= y <= y1):
                continue
            if contains is None or contains(x, y):
                return reveal
        return self.base_revealed

    def walk(self, ax, ay, bx, by, step):
        """Dernier point révélé en allant de a vers b. Un token déjà dans le brouillard
        peut en sortir, mais une fois en zone visible il ne peut plus y retourner."""
        n = max(1, math.ceil(math.hypot(bx - ax, by - ay) / step))
        out = self.is_revealed(ax, ay)
        ok = (ax, ay)
        for i in range(1, n + 1):
            pt = (bx, by) if i == n else (ax + (bx - ax) * i / n, ay + (by - ay) * i / n)
            if self.is_revealed(*pt):
                ok, out = pt, True
            elif out:
                break
        return ok


def blocks_sight(w):
    """Murs pleins et portes fermées. Comme blocksSight dans sight.js."""
    return w["kind"] == "wall" or (w["kind"] == "door" and not w["open"])


def blocks_move(w):
    """En plus, les fenêtres : on voit au travers, mais on ne passe pas."""
    return blocks_sight(w) or w["kind"] == "window"


def is_opening(w):
    """Portes ouvertes, fenêtres et seuils : la vue au-delà est réduite. Comme isOpening dans sight.js."""
    return (w["kind"] == "door" and w["open"]) or w["kind"] in ("window", "threshold")


def reach(radius, openings):
    """Portée de la vue le long d'un trajet qui traverse des ouvertures aux distances `openings`
    (triées) : à chaque ouverture, la distance qui reste est divisée par OPENING_FACTOR.
    Comme reachThrough dans sight.js (sans le fondu, qui n'est qu'un effet d'affichage)."""
    for p in openings:
        if p >= radius:
            break
        radius = p + (radius - p) / OPENING_FACTOR
    return radius


def new_wall(wid, kind, points):
    return {"id": wid, "kind": kind, "points": points, "open": False, "locked": False}


class Walls:
    """Murs d'une carte. Même calcul que la classe Walls de static/sight.js.
    `keep` ne garde que les murs qui comptent (blocks_sight ou blocks_move)."""

    EPS = 1e-9

    def __init__(self, walls, keep):
        self.segs = []  # (ax, ay, bx, by, xmin, ymin, xmax, ymax)
        for w in walls:
            if not keep(w):
                continue
            for (ax, ay), (bx, by) in zip(w["points"], w["points"][1:]):
                self.segs.append((ax, ay, bx, by, min(ax, bx), min(ay, by), max(ax, bx), max(ay, by)))

    def hit(self, ax, ay, bx, by):
        """Plus petit t de ]0, 1] où le trajet [a, b] touche un mur, ou None s'il est libre.
        Les extrémités des murs comptent : deux murs qui se touchent ne laissent pas de trou."""
        eps = self.EPS
        dx, dy = bx - ax, by - ay
        lx, hx, ly, hy = min(ax, bx), max(ax, bx), min(ay, by), max(ay, by)
        best = None
        for sx, sy, qx, qy, x0, y0, x1, y1 in self.segs:
            if x1 < lx or x0 > hx or y1 < ly or y0 > hy:
                continue
            ex, ey = qx - sx, qy - sy
            den = dx * ey - dy * ex
            if abs(den) < 1e-12:
                continue  # parallèles
            px, py = sx - ax, sy - ay
            u = (px * dy - py * dx) / den
            if u < -eps or u > 1 + eps:
                continue
            t = (px * ey - py * ex) / den
            if eps < t <= 1 and (best is None or t < best):
                best = t
        return best

    def crossings(self, ax, ay, bx, by):
        """Tous les t de ]0, 1] où le trajet [a, b] croise un de ces murs, triés."""
        ts = []
        for sx, sy, qx, qy, *_ in self.segs:
            dx, dy, ex, ey = bx - ax, by - ay, qx - sx, qy - sy
            den = dx * ey - dy * ex
            if abs(den) < 1e-12:
                continue
            px, py = sx - ax, sy - ay
            u = (px * dy - py * dx) / den
            t = (px * ey - py * ex) / den
            if -self.EPS <= u <= 1 + self.EPS and self.EPS < t <= 1:
                ts.append(t)
        return sorted(ts)

    def stop(self, ax, ay, bx, by, margin):
        """Où s'arrête un token qui va de a vers b : `margin` pixels avant le premier mur,
        ou None si le trajet est libre."""
        t = self.hit(ax, ay, bx, by)
        if t is None:
            return None
        length = math.hypot(bx - ax, by - ay)
        s = max(0.0, t - margin / length) if length else 0.0
        return ax + (bx - ax) * s, ay + (by - ay) * s


def wall_margin(grid):
    """Distance (en pixels) entre un token arrêté par un mur et ce mur. Comme wallMargin dans sight.js."""
    return max(1, grid * 0.05)


class Game:
    def __init__(self, player_url, local_ips):
        self.player_url = player_url
        self.local_ips = local_ips
        self.state = None  # état de la partie ouverte, None tant que le MJ n'en a pas choisi
        self.save_id = None
        self.saves = {}  # id -> {"id", "name", "updated"} pour toutes les parties sauvegardées
        # sheets : [{"id", "name", "pdf", "json", "error"}] une entrée par fiche de joueurs/ (JSON et/ou PDF)
        self.files = {"maps": [], "portraits": [], "npc_portraits": [], "images": [], "sheets": []}
        self.profiles = {}  # nom de fiche -> fiche JSON lue (la dernière valide, si le fichier a une erreur)
        self._profile_cache = {}  # fichier JSON -> ((date, taille), fiche, erreur), pour ne relire que ce qui change
        self.clients = {}  # websocket -> {"role": "gm" | "table" | "player", "character_id": ...}
        self._save_timer = None
        self._fog_areas = {}  # carte -> FogArea, recalculé quand le MJ modifie quelque chose
        self._walls = {}  # (carte, "sight" | "move") -> Walls, idem
        self._seen = {}  # perso (ou PARTY) -> ids des PNJ qu'il voit sur la carte des joueurs (si la vision est active)
        self._last_ping = {}  # websocket -> heure du dernier ping
        self._last_free_roll = {}  # websocket -> heure du dernier lancer libre
        self.recent_rolls = []  # derniers résultats, pour l'écran MJ

    # Sauvegardes : une partie par fichier dans data/saves/

    @staticmethod
    def save_path(sid):
        return SAVES_DIR / f"{ident(sid)}.json"

    def write_save(self, sid, name, state, updated=None):
        meta = {"id": sid, "name": name, "updated": time.time() if updated is None else updated}
        path = self.save_path(sid)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps({**meta, "state": state}, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, path)
        self.saves[sid] = meta

    def read_save(self, sid):
        return json.loads(self.save_path(sid).read_text(encoding="utf-8"))

    def load_saves(self):
        """Liste les parties sauvegardées (et reprend l'ancienne sauvegarde unique s'il y en a une)."""
        SAVES_DIR.mkdir(parents=True, exist_ok=True)
        if LEGACY_STATE_FILE.exists():
            try:
                state = {**new_game_state(), **json.loads(LEGACY_STATE_FILE.read_text(encoding="utf-8"))}
                name = "Ma première partie"
                self.write_save(new_save_id(name), name, state, LEGACY_STATE_FILE.stat().st_mtime)
                LEGACY_STATE_FILE.unlink()
                log.info("Ancienne sauvegarde reprise sous le nom « %s ».", name)
            except (OSError, ValueError) as e:
                log.warning("Ancienne sauvegarde %s illisible (%s), laissée telle quelle.", LEGACY_STATE_FILE, e)
        for path in SAVES_DIR.glob("*.json"):
            if not ID_RE.match(path.stem):
                continue
            try:
                data = self.read_save(path.stem)
                self.saves[path.stem] = {"id": path.stem, "name": text(data["name"], 60), "updated": num(data["updated"])}
            except (OSError, ValueError, KeyError, TypeError) as e:
                log.warning("Partie illisible ignorée : %s (%s)", path.name, e)

    def open_save(self, sid):
        if sid not in self.saves:
            raise ValueError(f"partie inconnue : {sid!r}")
        if sid == self.save_id:
            return
        state = {**new_game_state(), **self.read_save(sid)["state"]}
        state.pop("timer", None)  # le chronomètre n'existe plus
        state.pop("frozen", None)  # ni le blocage des déplacements (remplacé par le tour de jeu)
        self.save()  # on range d'abord la partie en cours
        # Parties créées avec une version plus ancienne : on complète ce qui manque.
        for key, default in new_tv_state().items():
            state["tv"].setdefault(key, default)
        for m in state["maps"].values():
            m["grid"] = {"size": m.get("grid", {}).get("size", 70)}  # la grille affichée n'existe plus
            for key, default in new_map_state().items():
                m.setdefault(key, default)
                if isinstance(default, dict):
                    for sub_key, sub_default in default.items():
                        m[key].setdefault(sub_key, sub_default)
            for w in m["walls"]:
                for key, default in new_wall(w["id"], "wall", []).items():
                    w.setdefault(key, default)
            for t in m["tokens"].values():
                for key, default in new_token(t["id"]).items():
                    t.setdefault(key, default)
                t["size"] = closest_size(t["size"])
        for cid, c in state["characters"].items():
            for key, default in new_character(cid, "", None).items():
                c.setdefault(key, default)
            if c["sheet"] and c["sheet"].lower().endswith(".pdf"):
                c["sheet"] = c["sheet"][:-4]  # ancienne fiche : le nom du PDF, maintenant celui de la fiche
        for nid, n in state["npcs"].items():
            for key, default in new_npc(nid, "", None, False).items():
                n.setdefault(key, default)
            n["size"] = closest_size(n["size"])
        self.state, self.save_id = state, sid
        self.recent_rolls = []
        self.invalidate()
        self.add_new_maps()
        self.sync_sheets()  # les fiches ont pu changer depuis la dernière fois
        log.info("Partie ouverte : %s", self.saves[sid]["name"])

    def schedule_save(self):
        if self._save_timer is None and self.save_id is not None:
            self._save_timer = asyncio.get_running_loop().call_later(SAVE_DELAY, self.save)

    def save(self):
        if self._save_timer is not None:
            self._save_timer.cancel()
            self._save_timer = None
        if self.save_id is not None:
            self.write_save(self.save_id, self.saves[self.save_id]["name"], self.state)

    # Fichiers

    def scan_files(self):
        """Relit les dossiers d'images. Renvoie True si quelque chose a changé."""
        files = {
            "maps": list_images(MAPS_DIR),
            "portraits": list_images(PORTRAITS_DIR),
            "npc_portraits": [f"pnj/{name}" for name in list_images(NPC_PORTRAITS_DIR)],
            "images": list_images(IMAGES_DIR),
        }
        pdfs = {Path(name).stem: name for name in list_images(SHEETS_DIR, SHEET_EXTS)}
        read = self.read_profiles()
        files["sheets"] = [
            {"id": sid, "name": (read[sid][0] or {}).get("nom") or sid if sid in read else sid,
             "pdf": pdfs.get(sid), "json": sid in read, "error": read[sid][1] if sid in read else None}
            for sid in sorted(set(pdfs) | set(read), key=str.lower)
        ]
        profiles = {sid: profile for sid, (profile, _) in read.items() if profile is not None}
        changed = files != self.files or profiles != self.profiles
        self.files, self.profiles = files, profiles
        self.add_new_maps()
        if changed and self.sync_sheets():
            self.schedule_save()
        return changed

    def read_profiles(self):
        """Fiches JSON de joueurs/json/ : nom -> (fiche, erreur). Seuls les fichiers modifiés sont relus.
        Un fichier en cours d'écriture ou avec une erreur garde sa dernière version valide."""
        found, cache = {}, {}
        if PROFILES_DIR.is_dir():
            for path in PROFILES_DIR.iterdir():
                if not path.is_file() or path.suffix.lower() != ".json":
                    continue
                try:
                    st = path.stat()
                except OSError:
                    continue
                key = (st.st_mtime_ns, st.st_size)
                cached = self._profile_cache.get(path.name)
                if cached is None or cached[0] != key:
                    previous = cached[1] if cached else None
                    try:
                        cached = (key, parse_profile(json.loads(path.read_text(encoding="utf-8"))), None)
                    except json.JSONDecodeError as e:
                        cached = (key, previous, f"JSON invalide, ligne {e.lineno} colonne {e.colno} : {e.msg}")
                    except (OSError, UnicodeDecodeError, ValueError) as e:
                        cached = (key, previous, str(e))
                    if cached[2]:
                        log.warning("Fiche %s : %s", path.name, cached[2])
                cache[path.name] = cached
                found[path.stem] = cached[1:]
        self._profile_cache = cache
        return found

    def apply_sheet(self, character, first=False):
        """Recopie sa fiche JSON dans la fiche du perso : nom, portrait, max des barres (les PV et la
        psy actuels sont gardés, ramenés sous le nouveau max), et sa posture de base si `first` (fiche
        qu'on vient de lui donner). Renvoie True si quelque chose a changé."""
        sid = character["sheet"]
        info = next((s for s in self.files["sheets"] if s["id"] == sid), None) if sid else None
        pdf = info["pdf"] if info else None
        profile = self.profiles.get(sid) if sid else None
        changed = first or profile != character["profile"] or pdf != character["sheet_pdf"]
        if changed:
            character["sheet_pdf"], character["profile"] = pdf, profile
            if profile:
                if profile["nom"]:
                    character["name"] = profile["nom"]
                if profile["portrait"] and profile["portrait"] in self.files["portraits"]:
                    character["portrait"] = profile["portrait"]
                for key, stat in (("vie", "hp_max"), ("psy", "psy_max")):
                    if profile[key] is not None and profile[key] != character[stat]:
                        set_max(character, stat, profile[key])
                if first and profile["posture"]:
                    character["posture"] = profile["posture"]
                if profile["deplacement"] is not None:
                    character["move"] = profile["deplacement"]
        if profile and self.add_sheet_items(character, profile):
            changed = True
        if character["state"] is not None and state_of(character) is None:
            character["state"] = None  # sa fiche n'a plus cet état
            changed = True
        return changed

    @staticmethod
    def add_sheet_items(character, profile):
        """Met l'équipement de sa fiche dans l'inventaire (quantité 1), sauf ce qui y a déjà été mis
        une fois (même retiré depuis) ou qui y est déjà sous le même nom. Renvoie True si l'inventaire
        ou la liste de ce qui a été mis a changé."""
        record = character["sheet_items"]
        changed = False
        if record["sheet"] != character["sheet"]:
            record = character["sheet_items"] = {"sheet": character["sheet"], "names": []}
            changed = True
        inventory = character["inventory"]
        have = {plain(item["name"]) for item in inventory}
        for gear in profile["equipement"]:
            key = plain(gear["nom"])
            if key in record["names"]:
                continue
            if key not in have:
                if len(inventory) >= INVENTORY_LIMIT:
                    break  # inventaire plein : réessayé au prochain changement de la fiche
                inventory.append({"id": secrets.token_hex(6), "name": gear["nom"], "qty": 1,
                                  "description": gear["description"]})
            record["names"].append(key)
            changed = True
        return changed

    def sync_sheets(self):
        """Met à jour les persos dont la fiche a changé. Renvoie True si l'un d'eux a changé."""
        if self.state is None:
            return False
        return any([self.apply_sheet(c) for c in self.state["characters"].values()])

    def add_new_maps(self):
        if self.state is not None:
            for name in self.files["maps"]:
                self.state["maps"].setdefault(name, new_map_state())

    async def watch_files(self):
        while True:
            await asyncio.sleep(SCAN_INTERVAL)
            if self.scan_files():
                await self.broadcast_state()

    # Vues envoyées aux écrans

    def map_state(self, name):
        if name not in self.files["maps"]:
            raise ValueError(f"carte inconnue : {name!r}")
        return self.state["maps"][name]

    def player_view(self, own=None, sighted=False, viewer=None):
        """Ce que voient les joueurs : sans tokens cachés, notes du MJ, fiches des PNJ ni PV des
        monstres, et sans l'inventaire des autres persos (seul le perso `own`, celui du téléphone,
        garde le sien).
        `sighted` : vue qui suit la vision des persos si elle est active sur la carte, celle du perso
        `viewer` (téléphone) ou de tout le groupe (viewer = PARTY, la TV). Les monstres hors de vue
        ne sont pas envoyés."""
        state = self.state or new_game_state()
        view = {
            "type": "state",
            "game": self.saves[self.save_id]["name"] if self.save_id else None,
            "characters": {
                cid: c if cid == own else {k: v for k, v in c.items() if k not in ("inventory", "profile", "sheet_items")}
                for cid, c in state["characters"].items()
            },
            "show_qr": state["show_qr"],
            "tv": state["tv"],
            "free_dice": state["free_dice"],
            "adventure": state["adventure"],  # dés d'aventure des PJ (blancs) ; les autres sont au MJ
            "turn": state["turn"],  # qui a la main (le seul joueur qui peut bouger), et son cercle
            # Messages secrets : un téléphone ne reçoit que ceux de son perso (la TV, aucun).
            "messages": [m for m in state["messages"] if m["character_id"] == own] if own else [],
            # Jets en attente : le % n'est envoyé que si le MJ le montre.
            "rolls": [
                {"id": r["id"], "character_id": r["character_id"], "label": r["label"],
                 "target": r["target"] if r["show_target"] else None,
                 "die": r.get("die", 100), "disadvantage": r.get("disadvantage", False),
                 # Calcul du % (stat + compétence + modificateur), seulement si le % est visible.
                 "detail": r.get("detail") if r["show_target"] else None}
                for r in sorted(state["rolls"].values(), key=lambda r: r["created"])
            ],
            "player_url": self.player_url,
            "map": None,
        }
        name = state["active_map"]
        if name in self.files["maps"]:
            m = self.map_state(name)
            tokens = [t for t in m["tokens"].values() if not t["hidden"]]
            vision = sighted and m["vision"]
            if vision:
                seen = self._seen[viewer] = self.compute_seen(name, viewer)
                # Toujours son propre perso (et tous les persos pour la TV) ; le reste s'il est en vue.
                tokens = [t for t in tokens if t["id"] in seen or (t["character_id"] and not self.watched(viewer, t))]
            view["map"] = {
                "name": name,
                "title": m["title"] or Path(name).stem,
                "grid": m["grid"],
                "fog": m["fog"],
                "vision": vision,
                "walls": m["walls"] if vision else [],
                "tokens": {t["id"]: self.public_token(t) for t in tokens},
                "ambiance": m["ambiance"],
                # Décors : ni ceux que le MJ cache, ni ceux encore dans le brouillard.
                "decor": {d["id"]: d for d in m["decor"].values() if not d["hidden"] and self.revealed(name, d["x"], d["y"])},
            }
        return view

    def public_token(self, t):
        """Token tel que l'envoie le serveur aux joueurs : sans PV ni psy, et avec le nom et le
        portrait de sa fiche pour un PNJ unique."""
        npc = self.state["npcs"].get(t["npc_id"]) if t["npc_id"] else None
        name, portrait = (npc["name"], npc["portrait"]) if npc and npc["unique"] else (t["name"], t["portrait"])
        # Posture d'un PNJ : seulement si le MJ la laisse visible (celle des persos est dans leur fiche).
        holder = npc if npc and npc["unique"] else t
        posture = holder["posture"] if not t["character_id"] and holder["posture_visible"] else None
        return {
            "id": t["id"], "character_id": t["character_id"], "name": name, "portrait": portrait,
            "x": t["x"], "y": t["y"], "size": t["size"], "hidden": False, "posture": posture,
        }

    def gm_view(self):
        return {
            "type": "state",
            "save": self.saves[self.save_id] if self.save_id else None,
            "saves": sorted(self.saves.values(), key=lambda s: -s["updated"]),
            "state": self.state,
            "files": self.files,
            "player_url": self.player_url,
            "recent_rolls": self.recent_rolls,
        }

    def view_for(self, client):
        if client["role"] == "gm":
            return self.gm_view()
        if client["role"] == "player":
            return self.player_view(client["character_id"], sighted=True, viewer=client["character_id"])
        view = self.player_view(sighted=True, viewer=PARTY)
        view["now"] = time.time()
        return view

    async def send(self, ws, payload):
        try:
            await ws.send_str(payload)
        except (ConnectionError, RuntimeError):
            pass  # client en train de se déconnecter

    async def broadcast_state(self):
        payloads = {}  # une vue par rôle et par perso (chaque joueur reçoit son inventaire)
        def payload(client):
            key = (client["role"], client["character_id"] if client["role"] == "player" else None)
            if key not in payloads:
                payloads[key] = json.dumps(self.view_for(client), ensure_ascii=False)
            return payloads[key]
        await asyncio.gather(*(self.send(ws, payload(client)) for ws, client in list(self.clients.items())))

    # Messages reçus

    async def on_message(self, ws, client, msg):
        kind = msg.get("type")
        if kind == "claim":
            # Vérifié au moment de bouger : le perso peut appartenir à une partie pas encore ouverte.
            cid = msg.get("character_id")
            client["character_id"] = cid if isinstance(cid, str) and ID_RE.match(cid) else None
            await self.send(ws, json.dumps(self.view_for(client), ensure_ascii=False))  # avec son inventaire
        elif self.state is None and not str(kind).startswith("save_"):
            return  # aucune partie ouverte : seules les commandes de sauvegarde ont un sens
        elif kind == "move":
            await self.move_token(ws, client, msg)
        elif kind == "ping":
            await self.ping(ws, client, msg)
        elif kind == "roll":
            # Le joueur lance les dés d'un jet que le MJ lui a demandé (ou le MJ, à sa place).
            pending = self.state["rolls"].get(msg["id"])
            if pending and (client["role"] == "gm" or (client["role"] == "player" and client["character_id"] == pending["character_id"])):
                await self.roll(pending, use_advantage=bool(msg.get("use_advantage")))
        elif kind == "reply" and client["role"] == "player":
            # Le joueur répond au MJ (seuls le MJ et son propre téléphone le voient).
            if client["character_id"] in self.state["characters"]:
                self.add_message(client["character_id"], "player", msg["text"])
                self.schedule_save()
                await self.broadcast_state()
        elif kind == "adventure" and client["role"] in ("player", "gm"):
            await self.use_adventure(ws, client, msg)
        elif kind == "free_roll" and client["role"] == "player":
            await self.free_roll(ws, client, msg)
        elif kind == "fx" and client["role"] == "gm":
            await self.fx(msg)
        elif kind == "gm_roll" and client["role"] == "gm":
            await self.gm_roll(msg)
        elif kind == "door" and client["role"] == "player":
            if self.player_door(client, msg):
                self.invalidate()
                self.schedule_save()
                await self.broadcast_state()
        elif isinstance(kind, str) and hasattr(self, f"sheet_{kind}"):
            # Fiche de perso : le joueur modifie la sienne, le MJ toutes.
            cid = msg["character"]
            character = self.state["characters"][cid]
            if client["role"] == "gm" or (client["role"] == "player" and client["character_id"] == cid):
                event = getattr(self, f"sheet_{kind}")(character, msg)
                self.schedule_save()
                if event:  # à annoncer à tous les écrans (don utilisé, état...)
                    payload = json.dumps(event, ensure_ascii=False)
                    await asyncio.gather(*(self.send(other, payload) for other in list(self.clients)))
                    # Soin aux dés : les dés roulent sur la TV, comme un jet.
                    for d in event.get("dice") or []:
                        result = {
                            "type": "roll", "id": secrets.token_hex(6), "character_id": character["id"], "name": character["name"],
                            "label": f"{event['gift']} : soin de {event['target_name']}", "die": d["die"], "base_target": None,
                            "target": None, "show_target": True, "posture": None, "crit": None, "advantage": False,
                            "disadvantage": False, "value": d["value"], "outcome": None, "secret": False, "free": True,
                        }
                        self.remember_roll(result)
                        await self.send_roll(result)
                await self.broadcast_state()
        elif client["role"] == "gm" and isinstance(kind, str) and hasattr(self, f"op_{kind}"):
            getattr(self, f"op_{kind}")(msg)
            self.invalidate()
            self.schedule_save()
            await self.broadcast_state()

    async def move_token(self, ws, client, msg):
        name = msg["map"]
        m = self.state["maps"].get(name)
        token = m and m["tokens"].get(msg["id"])
        if not token:
            return
        visible = name == self.state["active_map"] and not token["hidden"]
        if client["role"] != "gm":
            mine = token["character_id"] is not None and token["character_id"] == client["character_id"]
            if client["role"] != "player" or not visible or not mine:
                return
            turn = self.state["turn"]
            playing = turn and turn["character_id"] == token["character_id"] and turn["map"] == name and turn["x"] is not None
            if self.state["tv"]["curtain"] or not playing:
                # Rideau baissé, ou ce n'est pas son tour : le token revient à sa place.
                await self.send(ws, json.dumps({"type": "move", "map": name, "id": token["id"], "x": token["x"], "y": token["y"]}))
                return
        x, y = num(msg["x"]), num(msg["y"])
        corrected = False
        if client["role"] == "player":
            x, y, limited = self.within_turn(name, token, x, y)
            x, y, corrected = self.reachable(name, token, x, y)
            corrected = corrected or limited
        token["x"], token["y"] = x, y
        self.schedule_save()
        update = json.dumps({"type": "move", "map": name, "id": token["id"], "x": token["x"], "y": token["y"]})
        sighted = visible and self.state["maps"][name]["vision"]
        seen, views, sends = {}, {}, []
        for other, c in list(self.clients.items()):
            # Si le déplacement a été raccourci, le joueur reçoit aussi la vraie position.
            echo = other is not ws or corrected
            if c["role"] == "gm" or not sighted:
                if echo and (c["role"] == "gm" or visible):
                    sends.append(self.send(other, update))
                continue
            # Vision active : un téléphone ne reçoit que les monstres que son perso voit, la TV
            # ceux que voit au moins un perso. Si un monstre entre dans la vue ou en sort, l'écran
            # reçoit toute la vue à jour.
            cid = c["character_id"] if c["role"] == "player" else None
            key = cid if c["role"] == "player" else PARTY
            if key not in seen:
                seen[key] = self.update_seen(name, key, token)
            npcs, changed = seen[key]
            if changed:
                if (c["role"], key) not in views:
                    views[(c["role"], key)] = json.dumps(self.view_for(c), ensure_ascii=False)
                sends.append(self.send(other, views[(c["role"], key)]))
            elif echo and (token["id"] in npcs or (token["character_id"] and not self.watched(key, token))):
                sends.append(self.send(other, update))
        await asyncio.gather(*sends)

    async def ping(self, ws, client, msg):
        """Un joueur (ou le MJ) signale un endroit de la carte des joueurs : tous les écrans le voient."""
        name = msg["map"]
        if name != self.state["active_map"] or name not in self.files["maps"]:
            return
        if client["role"] == "gm":
            by = "gm"
        elif client["role"] == "player" and client["character_id"] in self.state["characters"]:
            by = client["character_id"]
        else:
            return
        now = time.monotonic()
        if now - self._last_ping.get(ws, 0) < PING_INTERVAL:
            return
        self._last_ping[ws] = now
        payload = json.dumps({"type": "ping", "map": name, "x": num(msg["x"]), "y": num(msg["y"]), "by": by})
        await asyncio.gather(*(self.send(other, payload) for other in list(self.clients)))

    # Jets de dés : un d100, tiré par le serveur.

    def remember_roll(self, result):
        self.recent_rolls.insert(0, result)
        del self.recent_rolls[RECENT_ROLLS:]

    async def roll(self, pending, use_advantage=False):
        """Lance le dé d'un jet demandé : la TV l'anime, le joueur et le MJ voient le résultat.
        Jet de % (d100) : la posture, l'avantage (si le joueur l'utilise) et le désavantage (si le MJ
        l'a appliqué) changent les chances ; ceux qui ont servi sont perdus. Si le MJ a caché le %,
        ni la TV ni les téléphones ne le reçoivent. Autre dé (d4... d20) : juste le nombre."""
        self.state["rolls"].pop(pending["id"], None)
        character = self.state["characters"].get(pending["character_id"])
        die = pending.get("die", 100)
        result = {
            "type": "roll", "id": pending["id"], "character_id": pending["character_id"],
            "name": character["name"] if character else "?", "label": pending["label"], "die": die,
            "base_target": None, "target": None, "show_target": pending["show_target"],
            "posture": None, "crit": None, "advantage": False, "disadvantage": False,
            "value": secrets.randbelow(die) + 1, "outcome": None, "secret": False, "free": False,
        }
        if die == 100:
            # La posture compte au moment où les dés sont lancés (le joueur a pu en changer entre-temps).
            posture = character["posture"] if character else None
            advantage = bool(use_advantage and character and character["advantage"])
            disadvantage = bool(pending.get("disadvantage") and character and character["disadvantage"])
            target, crit = roll_odds(pending["target"], posture, (ADVANTAGE_BONUS if advantage else 0) - (ADVANTAGE_BONUS if disadvantage else 0))
            if advantage:
                character["advantage"] = False
            if disadvantage:
                character["disadvantage"] = False
            result.update(base_target=pending["target"], target=target, posture=posture, crit=crit,
                          advantage=advantage, disadvantage=disadvantage,
                          outcome=roll_outcome(result["value"], target, crit))
        self.remember_roll(result)
        hidden = {} if result["show_target"] else {"target": None, "base_target": None}
        await self.send_roll(result, hidden)
        self.schedule_save()
        await self.broadcast_state()

    async def send_roll(self, result, hidden=None):
        """Résultat d'un jet visible de tous : le MJ le reçoit en entier, les autres sans `hidden`."""
        public = json.dumps({**result, **(hidden or {})}, ensure_ascii=False)
        full = json.dumps(result, ensure_ascii=False)
        await asyncio.gather(*(self.send(ws, full if c["role"] == "gm" else public) for ws, c in list(self.clients.items())))

    async def fx(self, msg):
        """Effet ponctuel déclenché par le MJ : à un endroit de la carte (explosion...) ou sur tout
        l'écran (flash, séisme). Les joueurs et la TV ne le voient que sur leur carte, et pas
        dans le brouillard ; le MJ le voit toujours."""
        effect = msg["kind"]
        if effect not in FX_KINDS:
            raise ValueError(f"effet inconnu : {effect!r}")
        name = msg["map"]
        self.map_state(name)
        screen = effect in FX_SCREEN
        x, y = (None, None) if screen else (num(msg["x"]), num(msg["y"]))
        payload = json.dumps({"type": "fx", "kind": effect, "map": name, "x": x, "y": y})
        public = name == self.state["active_map"] and (screen or self.revealed(name, x, y))
        await asyncio.gather(*(self.send(ws, payload) for ws, c in list(self.clients.items()) if c["role"] == "gm" or public))

    async def use_adventure(self, ws, client, msg):
        """Un dé d'aventure change de camp. Un joueur utilise un dé blanc des PJ : il passe au MJ, noir.
        Le MJ utilise un de ses dés noirs (side "gm") : il revient aux PJ, blanc. Le MJ peut aussi
        dépenser un dé des PJ à leur place (side "pj"). Tous les écrans l'annoncent."""
        white = self.state["adventure"]
        if client["role"] == "gm":
            side, character = ("gm" if msg.get("side") == "gm" else "pj"), None
            name = "Le MJ" if side == "gm" else "Le groupe"
        else:
            side, character = "pj", self.state["characters"].get(client["character_id"])
            if not character:
                return
            name = character["name"]
        if side == "pj" and white <= 0 or side == "gm" and white >= ADVENTURE_DICE:
            reason = ("Les PJ n'ont plus de dé d'aventure : ils sont tous chez le MJ." if side == "pj"
                      else "Le MJ n'a pas de dé d'aventure : ils sont tous chez les PJ.")
            await self.send(ws, json.dumps({"type": "adventure_refused", "reason": reason}, ensure_ascii=False))
            return
        white += -1 if side == "pj" else 1
        self.state["adventure"] = white
        event = {"type": "adventure", "side": side, "character_id": character["id"] if character else None,
                 "name": name, "white": white, "total": ADVENTURE_DICE}
        payload = json.dumps(event, ensure_ascii=False)
        await asyncio.gather(*(self.send(other, payload) for other in list(self.clients)))
        self.schedule_save()
        await self.broadcast_state()

    def op_adventure_reset(self, msg):
        """Début de séance : les dés d'aventure reviennent tous aux PJ."""
        self.state["adventure"] = ADVENTURE_DICE

    async def free_roll(self, ws, client, msg):
        """Un joueur lance un dé librement (si le MJ le permet), au plus un toutes les 5 secondes."""
        character = self.state["characters"].get(client["character_id"])
        die = die_sides(msg["die"])
        now = time.monotonic()
        wait = FREE_ROLL_INTERVAL - (now - self._last_free_roll.get(ws, -FREE_ROLL_INTERVAL))
        if not character or not self.state["free_dice"] or wait > 0:
            reason = ("Le MJ a bloqué les lancers libres." if character and not self.state["free_dice"]
                      else f"Attends encore {math.ceil(wait)} s avant de relancer." if character else "Choisis d'abord ton perso.")
            await self.send(ws, json.dumps({"type": "roll_refused", "reason": reason}, ensure_ascii=False))
            return
        self._last_free_roll[ws] = now
        result = {
            "type": "roll", "id": secrets.token_hex(6), "character_id": character["id"], "name": character["name"],
            "label": "Jet libre", "die": die, "base_target": None, "target": None, "show_target": True,
            "posture": None, "crit": None, "advantage": False, "disadvantage": False,
            "value": secrets.randbelow(die) + 1, "outcome": None, "secret": False, "free": True,
        }
        self.remember_roll(result)
        await self.send_roll(result)
        await self.broadcast_state()  # la liste des derniers jets de l'écran MJ

    async def gm_roll(self, msg):
        """Le MJ lance un dé lui-même : sur la TV (tout le monde le voit) ou en secret."""
        die = die_sides(msg["die"])
        secret = bool(msg.get("secret"))
        result = {
            "type": "roll", "id": secrets.token_hex(6), "character_id": None, "name": "MJ",
            "label": text(msg.get("label", ""), 80).strip(), "die": die, "base_target": None, "target": None,
            "show_target": True, "posture": None, "crit": None, "advantage": False, "disadvantage": False,
            "value": secrets.randbelow(die) + 1, "outcome": None, "secret": secret, "free": False,
        }
        self.remember_roll(result)
        if secret:
            payload = json.dumps(result, ensure_ascii=False)
            await asyncio.gather(*(self.send(ws, payload) for ws, c in list(self.clients.items()) if c["role"] == "gm"))
        else:
            await self.send_roll(result)
        await self.broadcast_state()

    def player_door(self, client, msg):
        """Un joueur ouvre ou ferme une porte : il faut que son perso soit tout près, que la vision
        soit active sur la carte des joueurs et que la porte ne soit pas verrouillée."""
        name = self.state["active_map"]
        if name != msg["map"] or name not in self.files["maps"]:
            return False
        m = self.state["maps"][name]
        door = next((w for w in m["walls"] if w["id"] == msg["id"] and w["kind"] == "door"), None)
        token = self.viewer_token(name, client["character_id"])
        if not m["vision"] or door is None or door["locked"] or token is None or token["hidden"]:
            return False
        if not self.can_reach_door(token, door, m["grid"]["size"]):
            return False
        door["open"] = not door["open"]
        return True

    def within_turn(self, name, token, x, y):
        """Ramène le centre du token dans le cercle de déplacement du tour. Renvoie (x, y, ramené ?).
        Comme Board.constrain dans board.js."""
        turn, grid = self.state["turn"], self.state["maps"][name]["grid"]["size"]
        half = token["size"] * grid / 2
        dx, dy = x + half - turn["x"], y + half - turn["y"]
        dist, reach = math.hypot(dx, dy), turn["radius"] * grid
        if dist <= reach:
            return x, y, False
        k = reach / dist
        return round(turn["x"] + dx * k - half, 2), round(turn["y"] + dy * k - half, 2), True

    def turn_origin(self, cid):
        """Centre du token du perso sur la carte des joueurs, ou (None, None) s'il n'y est pas."""
        name = self.state["active_map"]
        token = self.viewer_token(name, cid) if name in self.state["maps"] else None
        if token is None:
            return None, None
        half = token["size"] * self.state["maps"][name]["grid"]["size"] / 2
        return round(token["x"] + half, 2), round(token["y"] + half, 2)

    def reachable(self, name, token, x, y):
        """Arrête le déplacement d'un joueur devant un mur (si la vision est active) et au bord
        du brouillard. Renvoie (x, y, corrigé ?)."""
        m = self.state["maps"][name]
        grid = m["grid"]["size"]
        half = token["size"] * grid / 2
        ax, ay = token["x"] + half, token["y"] + half
        bx, by = x + half, y + half
        rx, ry = bx, by
        if m["vision"]:
            stop = self.walls(name, "move").stop(ax, ay, bx, by, wall_margin(grid))
            if stop:
                rx, ry = stop
        if m["fog"]["enabled"]:
            rx, ry = self.fog_area(name).walk(ax, ay, rx, ry, max(2, grid / 10))
        if (rx, ry) == (bx, by):
            return x, y, False
        return round(rx - half, 2), round(ry - half, 2), True

    # Vision des persos

    def invalidate(self):
        """À appeler quand le MJ modifie une carte : murs et brouillard sont recalculés au besoin."""
        self._fog_areas.clear()
        self._walls.clear()
        self._seen.clear()

    def revealed(self, name, x, y):
        """Le point (x, y) de la carte est-il visible des joueurs (hors du brouillard) ?"""
        return not self.state["maps"][name]["fog"]["enabled"] or self.fog_area(name).is_revealed(x, y)

    def fog_area(self, name):
        area = self._fog_areas.get(name)
        if area is None:
            area = self._fog_areas[name] = FogArea(self.state["maps"][name]["fog"])
        return area

    def walls(self, name, mode):
        """Murs qui bloquent la vue (mode "sight") ou le passage (mode "move"),
        ou ouvertures qui réduisent la vue (mode "opening")."""
        walls = self._walls.get((name, mode))
        if walls is None:
            keep = {"sight": blocks_sight, "move": blocks_move, "opening": is_opening}[mode]
            walls = self._walls[(name, mode)] = Walls(self.state["maps"][name]["walls"], keep)
        return walls

    @staticmethod
    def can_reach_door(token, door, grid):
        """Le bord du token est-il à moins d'une case environ de la porte ? Comme canReachDoor dans sight.js."""
        half = token["size"] * grid / 2
        (ax, ay), (bx, by) = door["points"][:2]
        return segment_dist2(token["x"] + half, token["y"] + half, ax, ay, bx, by) <= (half + grid * 1.2) ** 2

    def viewer_token(self, name, cid):
        if cid is None:
            return None
        return next((t for t in self.state["maps"][name]["tokens"].values() if t["character_id"] == cid), None)

    def sees(self, name, viewer, target):
        """Le perso du token `viewer` voit-il au moins une partie du token `target` ?
        Il faut qu'un point du token soit dans son rayon (réduit par les ouvertures traversées),
        révélé par le brouillard, et sans mur entre eux. Comme Board.sees dans board.js."""
        m = self.state["maps"][name]
        grid = m["grid"]["size"]
        cases = self.state["characters"][viewer["character_id"]]["vision"]
        radius = cases * grid if cases > 0 else math.inf
        vh = viewer["size"] * grid / 2
        vx, vy = viewer["x"] + vh, viewer["y"] + vh
        th = target["size"] * grid / 2
        cx, cy = target["x"] + th, target["y"] + th
        walls = self.walls(name, "sight")
        openings = self.walls(name, "opening")
        fog = self.fog_area(name) if m["fog"]["enabled"] else None
        k = th * 0.7
        dist = math.hypot(cx - vx, cy - vy)
        near = (cx - (cx - vx) / dist * th * 0.9, cy - (cy - vy) / dist * th * 0.9) if dist else (cx, cy)
        for px, py in ((cx, cy), near, (cx - k, cy), (cx + k, cy), (cx, cy - k), (cx, cy + k)):
            d = math.hypot(px - vx, py - vy)
            if d > radius:
                continue
            if fog and not fog.is_revealed(px, py):
                continue
            if walls.hit(vx, vy, px, py) is not None:
                continue
            if d <= reach(radius, [t * d for t in openings.crossings(vx, vy, px, py)]):
                return True
        return False

    def viewers(self, name, key):
        """Tokens dont on suit la vision : celui du perso `key`, ou ceux de tous les persos
        présents (et pas cachés) si key = PARTY."""
        if key == PARTY:
            return [t for t in self.state["maps"][name]["tokens"].values() if t["character_id"] and not t["hidden"]]
        token = self.viewer_token(name, key)
        return [token] if token else []

    def watched(self, key, t):
        """Tokens dont la visibilité dépend de la vue `key` : les monstres et PNJ, et pour un
        téléphone les autres persos (ses coéquipiers). Le groupe (TV) voit toujours tous les persos."""
        return not t["character_id"] or (key != PARTY and t["character_id"] != key)

    def compute_seen(self, name, key):
        """Ids des monstres, PNJ et coéquipiers visibles par le perso `key` (ou des monstres et PNJ
        visibles par le groupe, key = PARTY). Aucun si personne n'est sur la carte."""
        viewers = self.viewers(name, key)
        return frozenset(
            i for i, t in self.state["maps"][name]["tokens"].items()
            if self.watched(key, t) and not t["hidden"] and any(self.sees(name, v, t) for v in viewers)
        )

    def update_seen(self, name, key, moved):
        """Met à jour ce que voit le perso `key` (ou le groupe) après le déplacement du token `moved`.
        Seul le token déplacé est re-testé, sauf si c'est un des persos qui regardent qui a bougé.
        Renvoie (tokens vus, changé ?)."""
        old = self._seen.get(key)
        watching = moved["character_id"] and (key == PARTY or moved["character_id"] == key)
        if old is None or watching:
            new = self.compute_seen(name, key)
        elif not self.watched(key, moved):
            new = old  # un perso a bougé : le groupe (TV) les voit tous de toute façon
        elif any(self.sees(name, v, moved) for v in self.viewers(name, key)):
            new = old | {moved["id"]}
        else:
            new = old - {moved["id"]}
        self._seen[key] = new
        return new, new != old

    # Fiche de perso (une méthode sheet_<type> par type de message, joueur ou MJ)

    def sheet_stat(self, character, msg):
        change_stat(character, msg)

    def sheet_posture(self, character, msg):
        character["posture"] = posture_name(msg["posture"])

    def sheet_gift(self, character, msg):
        """Le joueur (ou le MJ) utilise un don de sa fiche : son coût est retiré de ses barres, et
        tous les écrans l'annoncent. Il faut assez de psy ; les PV, eux, peuvent tomber à 0."""
        gifts = (character["profile"] or {}).get("dons", [])
        index = msg["gift"]
        if not isinstance(index, int) or not 0 <= index < len(gifts) or gifts[index]["nom"] != msg.get("name"):
            raise ValueError("don inconnu (la fiche a peut-être changé)")
        gift = gifts[index]
        if gift["passif"] or gift.get("etats"):
            raise ValueError("ce don ne s'utilise pas (passif, ou un état à choisir)")
        amount = gift_amount(gift, msg.get("amount"))
        psy, hp = gift_cost(gift, character["posture"], amount)
        if psy > character["psy"]:
            raise ValueError("pas assez de psy")
        target = None
        if gift["soin"]:
            # Don de soin : le joueur choisit qui il soigne (lui-même ou un autre perso).
            target = self.state["characters"].get(msg.get("target"))
            if target is None:
                raise ValueError("choisis qui soigner")
        character["psy"] -= psy
        character["hp"] = max(0, character["hp"] - hp)
        healed, dice = 0, []
        if target:
            heal, dice = roll_heal(gift["soin"], amount)
            before = target["hp"]
            target["hp"] = min(target["hp_max"], target["hp"] + heal)
            healed = target["hp"] - before
        # Passif qui lui rend des PV quand il utilise ce don (Mélodie Nourricière...).
        bonus = 0
        if gift.get("bonus_pv"):
            before = character["hp"]
            character["hp"] = min(character["hp_max"], character["hp"] + gift["bonus_pv"])
            bonus = character["hp"] - before
        # Coût annoncé : « −2 psy (Focus) » quand la posture l'a réduit, « gratuit (Focus) » à 0.
        focus = character["posture"] == "focus" and gift["cout_psy"] != 0
        psy_text = f"−{psy} psy" if psy else "gratuit" if focus else ""
        cost = " · ".join(part for part in (f"{psy_text} (Focus)" if focus else psy_text, f"−{hp} PV" if hp else "") if part)
        description = re.sub(r"\bX\b", str(amount), gift["description"]) if amount is not None else gift["description"]
        return {"type": "gift", "character_id": character["id"], "name": character["name"],
                "gift": gift["nom"], "description": description, "cost": cost, "amount": amount,
        "effect": gift["effet"], "power": gift_power(gift, amount),
                "target_id": target["id"] if target else None, "target_name": target["name"] if target else None,
                "healed": healed, "heal_dice": gift["soin"] if dice else None, "dice": dice,
                "bonus": f"{character['name']} +{bonus} PV ({gift['bonus_de']})" if gift.get("bonus_pv") else None}

    def sheet_state(self, character, msg):
        """Le joueur (ou le MJ) change l'état de son perso (Tempête / Lame...) : tous les écrans
        l'annoncent, et ses bonus et malus comptent dans les jets sur une stat."""
        states = (character["profile"] or {}).get("etats") or []
        value = msg.get("state")
        if value is not None and not any(s["nom"] == value for s in states):
            raise ValueError(f"état inconnu : {value!r}")
        if value == character["state"]:
            return None
        character["state"] = value
        state = state_of(character)
        return {"type": "state_change", "character_id": character["id"], "name": character["name"], "state": value,
                "detail": state["detail"] if state else "", "texte": state["texte"] if state else "",
                "mods": state["mods"] if state else {}}

    def sheet_item_add(self, character, msg):
        item = msg["item"]
        if len(character["inventory"]) >= INVENTORY_LIMIT:
            raise ValueError("inventaire plein")
        name = text(item["name"], 100).strip()
        if not name:
            raise ValueError("objet sans nom")
        character["inventory"].append({"id": ident(item["id"]), "name": name, "qty": count(item.get("qty", 1), 0, STAT_LIMIT)})

    def sheet_item_update(self, character, msg):
        item = next(i for i in character["inventory"] if i["id"] == msg["item"])
        fields = msg["fields"]
        if "name" in fields:
            item["name"] = text(fields["name"], 100).strip() or item["name"]
        if "qty" in fields:
            item["qty"] = count(fields["qty"], 0, STAT_LIMIT)
        if "add" in fields:
            item["qty"] = count(item["qty"] + count(fields["add"], -STAT_LIMIT, STAT_LIMIT), 0, STAT_LIMIT)

    def sheet_item_remove(self, character, msg):
        character["inventory"] = [i for i in character["inventory"] if i["id"] != msg["item"]]

    # Actions du MJ (une méthode op_<type> par type de message)

    def op_save_create(self, msg):
        name = save_name(msg["name"])
        sid = new_save_id(name)
        self.write_save(sid, name, new_game_state())
        self.open_save(sid)

    def op_save_open(self, msg):
        self.open_save(msg["id"])

    def op_save_rename(self, msg):
        sid, name = msg["id"], save_name(msg["name"])
        meta = self.saves[sid]
        if sid == self.save_id:
            meta["name"] = name
            self.save()
        else:
            # Renommer ne compte pas comme avoir joué : la date de dernière partie ne bouge pas.
            self.write_save(sid, name, self.read_save(sid)["state"], meta["updated"])

    def op_save_delete(self, msg):
        sid = msg["id"]
        if sid not in self.saves or sid == self.save_id:
            raise ValueError(f"impossible de supprimer la partie {sid!r}")
        TRASH_DIR.mkdir(parents=True, exist_ok=True)
        os.replace(self.save_path(sid), TRASH_DIR / f"{sid}.json")
        del self.saves[sid]

    def op_set_active_map(self, msg):
        name = msg["map"]
        if name is not None:
            self.map_state(name)
        if name != self.state["active_map"]:
            self.state["turn"] = None  # nouvelle carte : personne n'a la main
        self.state["active_map"] = name

    def op_turn(self, msg):
        """Le MJ donne la main à un perso (None : la reprend). Il repart de sa position actuelle, avec
        son déplacement (ou `radius` cases, pour ce tour seulement)."""
        cid = msg.get("character_id")
        if cid is None:
            self.state["turn"] = None
            return
        character = self.state["characters"][cid]
        x, y = self.turn_origin(cid)
        self.state["turn"] = {"character_id": cid, "map": self.state["active_map"], "x": x, "y": y,
                              "radius": count(msg.get("radius", character["move"]), 0, MOVE_MAX)}

    def op_turn_radius(self, msg):
        if self.state["turn"]:
            self.state["turn"]["radius"] = count(msg["radius"], 0, MOVE_MAX)

    def add_message(self, cid, author, words):
        words = text(words, MESSAGE_LENGTH).strip()
        if not words:
            raise ValueError("message vide")
        if cid not in self.state["characters"]:
            raise ValueError(f"personnage inconnu : {cid!r}")
        messages = self.state["messages"]
        messages.append({"id": secrets.token_hex(6), "character_id": cid, "from": author, "text": words, "time": time.time()})
        del messages[:-MESSAGE_LIMIT]

    def op_message(self, msg):
        """Message secret du MJ à un joueur : seul le téléphone de ce perso le reçoit."""
        self.add_message(msg["character_id"], "gm", msg["text"])

    def op_set_show_qr(self, msg):
        self.state["show_qr"] = bool(msg["value"])

    def op_map_update(self, msg):
        m = self.map_state(msg["map"])
        for key, value in msg["fields"].items():
            if key == "title":
                m["title"] = text(value, 80).strip()
            elif key == "cell":
                m["grid"]["size"] = max(num(value), 5)

    def op_tv(self, msg):
        tv = self.state["tv"]
        for key, value in msg["fields"].items():
            if key in ("follow", "curtain"):
                tv[key] = bool(value)
            elif key == "show":
                tv["show"] = None if value is None else self.shown_image(value)

    def shown_image(self, value):
        """Image à montrer sur la TV : une illustration de images/ ou un portrait."""
        kind, file = value["kind"], value["file"]
        allowed = self.files["images"] if kind == "image" else self.files["portraits"] + self.files["npc_portraits"]
        if kind not in ("image", "portrait") or file not in allowed:
            raise ValueError(f"image inconnue : {file!r}")
        return {"kind": kind, "file": file, "caption": text(value.get("caption", ""), 80)}

    def op_fog_enabled(self, msg):
        self.map_state(msg["map"])["fog"]["enabled"] = bool(msg["value"])

    def op_fog_add(self, msg):
        fog = self.map_state(msg["map"])["fog"]
        op = msg["op"]
        clean = {"mode": "reveal" if op["mode"] == "reveal" else "hide", "shape": op["shape"]}
        if op["shape"] == "rect":
            clean.update(x=num(op["x"]), y=num(op["y"]), w=num(op["w"]), h=num(op["h"]))
        elif op["shape"] == "stroke":
            clean["r"] = num(op["r"])
            clean["points"] = [[num(x), num(y)] for x, y in op["points"]]
        elif op["shape"] == "poly":  # rectangle tourné, triangle
            clean["points"] = [[num(x), num(y)] for x, y in op["points"]]
            if not 3 <= len(clean["points"]) <= 16:
                raise ValueError("polygone invalide")
        elif op["shape"] == "circle":
            clean.update(cx=num(op["cx"]), cy=num(op["cy"]), r=abs(num(op["r"])))
        else:
            raise ValueError(f"forme inconnue : {op['shape']!r}")
        fog["ops"].append(clean)

    def op_fog_undo(self, msg):
        ops = self.map_state(msg["map"])["fog"]["ops"]
        if ops:
            ops.pop()

    def op_fog_reset(self, msg):
        fog = self.map_state(msg["map"])["fog"]
        fog["base"] = "revealed" if msg["base"] == "revealed" else "hidden"
        fog["ops"] = []

    def op_vision_enabled(self, msg):
        self.map_state(msg["map"])["vision"] = bool(msg["value"])

    def op_wall_add(self, msg):
        walls = self.map_state(msg["map"])["walls"]
        w = msg["wall"]
        kind = w.get("kind", "wall")
        points = [[num(x), num(y)] for x, y in w["points"]]
        if kind not in WALL_KINDS or not 2 <= len(points) <= WALL_POINTS or len(walls) >= WALL_LIMIT:
            raise ValueError("mur invalide")
        if kind == "door" and len(points) != 2:
            raise ValueError("une porte est un seul segment")
        walls.append(new_wall(ident(w["id"]), kind, points))

    def op_wall_update(self, msg):
        wall = next(w for w in self.map_state(msg["map"])["walls"] if w["id"] == msg["id"])
        for key, value in msg["fields"].items():
            if key == "kind":
                if value not in WALL_KINDS or (value == "door" and len(wall["points"]) != 2):
                    raise ValueError(f"type de mur invalide : {value!r}")
                wall["kind"] = value
            elif key in ("open", "locked"):
                wall[key] = bool(value)

    def op_wall_remove(self, msg):
        m = self.map_state(msg["map"])
        m["walls"] = [w for w in m["walls"] if w["id"] != msg["id"]]

    def op_wall_undo(self, msg):
        walls = self.map_state(msg["map"])["walls"]
        if walls:
            walls.pop()

    def op_wall_clear(self, msg):
        self.map_state(msg["map"])["walls"] = []

    def op_token_add(self, msg):
        m = self.map_state(msg["map"])
        t = msg["token"]
        token = new_token(ident(t["id"]))
        cid, nid = t.get("character_id"), t.get("npc_id")
        if cid is not None and cid not in self.state["characters"]:
            raise ValueError(f"personnage inconnu : {cid!r}")
        npc = None if nid is None else self.state["npcs"][nid]
        if npc and npc["unique"] and any(o["npc_id"] == nid for o in m["tokens"].values()):
            raise ValueError("ce PNJ unique est déjà sur la carte")
        portrait = t.get("portrait")
        token.update(
            character_id=cid,
            npc_id=nid if npc else None,
            name=text(t.get("name", ""), 60),
            portrait=None if portrait is None else text(portrait, 200),
            x=num(t["x"]),
            y=num(t["y"]),
            size=token_size(t.get("size", DEFAULT_TOKEN_SIZE)),
            hidden=bool(t.get("hidden", False)),
        )
        if not cid and not (npc and npc["unique"]):
            # PNJ générique ou token libre : ses propres barres et sa posture. Un token dupliqué
            # arrive avec les siennes (max, valeurs actuelles, posture) et les garde ; un nouveau
            # PNJ générique prend les max de sa fiche, barres pleines.
            copy = "hp_max" in t
            source = t if copy or not npc else npc
            for key in ("hp_max", "psy_max"):
                stat = key[:-4]
                token[key] = count(source.get(key, 0), 0, STAT_LIMIT)
                token[stat] = count(t.get(stat, token[key]), 0, token[key]) if copy else token[key]
            if copy:
                token["posture"] = posture_name(t.get("posture", "focus"))
                token["posture_visible"] = bool(t.get("posture_visible", True))
        m["tokens"][token["id"]] = token
        # Le perso qui a la main n'était pas encore sur la carte : son tour part d'ici.
        turn = self.state["turn"]
        if cid and turn and turn["character_id"] == cid and turn["map"] == msg["map"] and turn["x"] is None:
            turn["x"], turn["y"] = self.turn_origin(cid)

    def op_token_update(self, msg):
        token = self.map_state(msg["map"])["tokens"][msg["id"]]
        for key, value in msg["fields"].items():
            if key == "name":
                token["name"] = text(value, 60)
            elif key == "portrait":
                token["portrait"] = None if value is None else text(value, 200)
            elif key in ("x", "y"):
                token[key] = num(value)
            elif key == "size":
                token["size"] = token_size(value)
            elif key == "hidden":
                token["hidden"] = bool(value)
            elif key == "posture":
                token["posture"] = posture_name(value)
            elif key == "posture_visible":
                token["posture_visible"] = bool(value)
            elif key in ("hp_max", "psy_max"):
                set_max(token, key, value)

    def op_token_stat(self, msg):
        change_stat(self.map_state(msg["map"])["tokens"][msg["id"]], msg)

    def op_token_remove(self, msg):
        self.map_state(msg["map"])["tokens"].pop(msg["id"], None)

    def op_note_add(self, msg):
        n = msg["note"]
        nid = ident(n["id"])
        self.map_state(msg["map"])["notes"][nid] = {
            "id": nid, "x": num(n["x"]), "y": num(n["y"]), "text": text(n.get("text", ""), 2000),
        }

    def op_note_update(self, msg):
        note = self.map_state(msg["map"])["notes"][msg["id"]]
        for key, value in msg["fields"].items():
            if key == "text":
                note["text"] = text(value, 2000)
            elif key in ("x", "y"):
                note[key] = num(value)

    def op_note_remove(self, msg):
        self.map_state(msg["map"])["notes"].pop(msg["id"], None)

    # Ambiance et décors d'une carte

    def op_ambiance(self, msg):
        ambiance_fields(self.map_state(msg["map"])["ambiance"], msg["fields"])

    def op_preset_save(self, msg):
        """Enregistre une ambiance sous un nom (celle d'un même nom est remplacée)."""
        p = msg["preset"]
        name = text(p["name"], 40).strip()
        if not name:
            raise ValueError("ambiance sans nom")
        presets = self.state["presets"]
        same = next((q for q in presets.values() if q["name"].lower() == name.lower()), None)
        if same is None and len(presets) >= PRESET_LIMIT:
            raise ValueError("trop d'ambiances enregistrées")
        pid = same["id"] if same else ident(p["id"])
        presets[pid] = {"id": pid, "name": name, "ambiance": ambiance_fields(new_ambiance(), p["ambiance"])}

    def op_preset_remove(self, msg):
        self.state["presets"].pop(msg["id"], None)

    def op_decor_add(self, msg):
        m = self.map_state(msg["map"])
        if len(m["decor"]) >= DECOR_LIMIT:
            raise ValueError("trop de décors sur cette carte")
        d = msg["decor"]
        did = ident(d["id"])
        m["decor"][did] = {"id": did, "kind": decor_kind(d["kind"]), "x": num(d["x"]), "y": num(d["y"]),
                           "size": decor_size(d.get("size", 1)), "hidden": bool(d.get("hidden", False))}

    def op_decor_update(self, msg):
        decor = self.map_state(msg["map"])["decor"][msg["id"]]
        for key, value in msg["fields"].items():
            if key == "kind":
                decor["kind"] = decor_kind(value)
            elif key in ("x", "y"):
                decor[key] = num(value)
            elif key == "size":
                decor["size"] = decor_size(value)
            elif key == "hidden":
                decor["hidden"] = bool(value)

    def op_decor_remove(self, msg):
        self.map_state(msg["map"])["decor"].pop(msg["id"], None)

    def sheet_id(self, value):
        if value is not None and not any(s["id"] == value for s in self.files["sheets"]):
            raise ValueError(f"fiche inconnue : {value!r}")
        return value

    def op_char_add(self, msg):
        """Nouveau perso, éventuellement depuis une fiche de joueurs/ (son nom et ses barres en viennent)."""
        c = msg["character"]
        cid = ident(c["id"])
        portrait = c.get("portrait")
        sheet = self.sheet_id(c.get("sheet"))
        name = text(c.get("name", ""), 60).strip() or (sheet or "")
        if not name:
            raise ValueError("perso sans nom")
        character = new_character(cid, name, None if portrait is None else text(portrait, 200))
        character["sheet"] = sheet
        self.apply_sheet(character, first=True)
        self.state["characters"][cid] = character

    def op_char_update(self, msg):
        character = self.state["characters"][msg["id"]]
        for key, value in msg["fields"].items():
            if key == "name":
                character["name"] = text(value, 60)
            elif key == "portrait":
                character["portrait"] = None if value is None else text(value, 200)
            elif key == "vision":
                character["vision"] = count(value, 0, VISION_MAX)
            elif key == "move":
                character["move"] = count(value, 0, MOVE_MAX)
            elif key in ("advantage", "disadvantage"):
                character[key] = bool(value)
            elif key == "sheet":
                character["sheet"] = self.sheet_id(value)
                self.apply_sheet(character, first=True)
            elif key in ("hp_max", "psy_max"):
                set_max(character, key, value)

    def op_char_remove(self, msg):
        cid = msg["id"]
        self.state["characters"].pop(cid, None)
        for m in self.state["maps"].values():
            m["tokens"] = {i: t for i, t in m["tokens"].items() if t["character_id"] != cid}
        for client in self.clients.values():
            if client["character_id"] == cid:
                client["character_id"] = None
        self.state["rolls"] = {i: r for i, r in self.state["rolls"].items() if r["character_id"] != cid}
        self.state["messages"] = [m for m in self.state["messages"] if m["character_id"] != cid]
        if (self.state["turn"] or {}).get("character_id") == cid:
            self.state["turn"] = None

    def op_roll_request(self, msg):
        """Le MJ demande un jet à un ou plusieurs persos : chacun reçoit le sien sur son téléphone."""
        label = text(msg.get("label", ""), 80).strip()
        die = die_sides(msg.get("die", 100))
        # Jet de % : réussite si on fait le % ou moins. Autre dé : juste le nombre, sans %.
        target = count(msg.get("target", 0), 0, 100) if die == 100 else None
        show = bool(msg.get("show_target", True)) or die != 100
        # Désavantage : appliqué seulement aux persos qui en ont un (il sera perdu au lancer).
        disadvantage = bool(msg.get("disadvantage")) and die == 100
        cids = [cid for cid in msg["characters"] if cid in self.state["characters"]]
        # Jet sur une stat de la fiche : le % de chaque perso est calculé depuis sa fiche JSON
        # (ceux qui n'ont pas cette stat sont laissés de côté).
        stat = msg.get("stat") if die == 100 else None
        details = {}
        if stat is not None:
            if stat not in SCORES:
                raise ValueError(f"stat inconnue : {stat!r}")
            skill = text(msg.get("skill") or "", 100).strip()
            modifier = count(msg.get("modifier", 0), -100, 100)
            for cid in cids:
                profile = self.state["characters"][cid]["profile"] or {}
                if profile.get(stat) is None:
                    continue
                found = next((s for s in profile["competences"] if plain(s["nom"]) == plain(skill)), None) if skill else None
                state = state_of(self.state["characters"][cid])
                details[cid] = {"stat": stat, "value": profile[stat], "skill": found["nom"] if found else None,
                                "bonus": found["bonus"] if found else 0, "modifier": modifier,
                                # Son état (Tempête, Lame...) : bonus ou malus sur cette stat.
                                "state": state["nom"] if state and state["mods"].get(stat) else None,
                                "state_bonus": state["mods"].get(stat, 0) if state else 0}
            cids = list(details)
            label = label or " · ".join(part for part in (stat.capitalize(), skill) if part)
        if not cids:
            raise ValueError("aucun perso pour ce jet")
        now = time.time()
        for i, cid in enumerate(cids):
            rid = secrets.token_hex(6)
            detail = details.get(cid)
            self.state["rolls"][rid] = {
                "id": rid, "character_id": cid, "label": label, "die": die, "show_target": show,
                "target": max(0, min(100, detail["value"] + detail["bonus"] + detail["modifier"] + detail["state_bonus"])) if detail else target,
                "detail": detail,
                "disadvantage": disadvantage and self.state["characters"][cid]["disadvantage"],
                "created": now + i / 1000,
            }

    def op_roll_cancel(self, msg):
        self.state["rolls"].pop(msg["id"], None)

    def op_free_dice(self, msg):
        self.state["free_dice"] = bool(msg["value"])

    def op_npc_add(self, msg):
        n = msg["npc"]
        nid = ident(n["id"])
        name = text(n["name"], 60).strip()
        if not name:
            raise ValueError("PNJ sans nom")
        portrait = n.get("portrait")
        self.state["npcs"][nid] = new_npc(nid, name, None if portrait is None else text(portrait, 200), bool(n.get("unique")))

    def op_npc_update(self, msg):
        npc = self.state["npcs"][msg["id"]]
        for key, value in msg["fields"].items():
            if key == "name":
                npc["name"] = text(value, 60).strip() or npc["name"]
            elif key == "portrait":
                npc["portrait"] = None if value is None else text(value, 200)
            elif key == "size":
                npc["size"] = token_size(value)
            elif key == "notes":
                npc["notes"] = text(value, 2000)
            elif key == "traits":
                npc["traits"] = text(value, 4000)
            elif key == "posture":
                npc["posture"] = posture_name(value)
            elif key == "posture_visible":
                npc["posture_visible"] = bool(value)
            elif key == "level":
                npc["level"] = None if value is None else count(value, 0, 99)
            elif key in ("physique", "social", "mental"):
                npc[key] = None if value is None else count(value, 0, 100)
            elif key in ("hp_max", "psy_max"):
                set_max(npc, key, value)

    def op_npc_stat(self, msg):
        change_stat(self.state["npcs"][msg["id"]], msg)

    def op_npc_remove(self, msg):
        """Un PNJ unique disparaît de toutes les cartes. Les monstres déjà posés depuis une fiche
        générique restent, avec leurs PV."""
        npc = self.state["npcs"].pop(msg["id"], None)
        if npc is None:
            return
        for m in self.state["maps"].values():
            if npc["unique"]:
                m["tokens"] = {i: t for i, t in m["tokens"].items() if t["npc_id"] != npc["id"]}
            else:
                for t in m["tokens"].values():
                    if t["npc_id"] == npc["id"]:
                        t["npc_id"] = None


def move_legacy_sheets():
    """Les PDF de l'ancien dossier fiches/ vont dans joueurs/fiches/ (sans rien écraser)."""
    if not LEGACY_SHEETS_DIR.is_dir():
        return
    for path in LEGACY_SHEETS_DIR.iterdir():
        target = SHEETS_DIR / path.name
        if path.is_file() and path.name != ".gitkeep" and not target.exists():
            os.replace(path, target)
            log.info("Fiche déplacée : %s -> %s", path, target)
    try:
        (LEGACY_SHEETS_DIR / ".gitkeep").unlink(missing_ok=True)
        LEGACY_SHEETS_DIR.rmdir()
    except OSError:
        log.warning("Le dossier %s n'est pas vide : regarde ce qui y reste.", LEGACY_SHEETS_DIR)


def make_app(game):
    def is_local(request):
        try:
            ip = ipaddress.ip_address(request.remote or "")
        except ValueError:
            return False
        if ip.version == 6 and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        return ip.is_loopback or str(ip) in game.local_ips

    def page(filename, local_only=False):
        async def handler(request):
            if local_only and not is_local(request):
                raise web.HTTPForbidden(text="L'écran MJ n'est accessible que depuis le PC qui fait tourner le serveur.")
            return web.FileResponse(STATIC_DIR / filename)
        return handler

    async def qr_code(request):
        buffer = io.BytesIO()
        segno.make(game.player_url, error="m").save(buffer, kind="svg", scale=8, border=2)
        return web.Response(body=buffer.getvalue(), content_type="image/svg+xml")

    async def websocket(request):
        role = request.query.get("role", "player")
        if role not in ("gm", "table", "player"):
            role = "player"
        if role == "gm" and not is_local(request):
            raise web.HTTPForbidden()
        ws = web.WebSocketResponse(heartbeat=20)
        await ws.prepare(request)
        client = {"role": role, "character_id": None}
        game.clients[ws] = client
        log.info("Connexion %s depuis %s (%d écrans connectés)", role, request.remote, len(game.clients))
        try:
            await game.send(ws, json.dumps(game.view_for(client), ensure_ascii=False))
            async for msg in ws:
                if msg.type != WSMsgType.TEXT:
                    continue
                try:
                    data = json.loads(msg.data)
                    if isinstance(data, dict):
                        await game.on_message(ws, client, data)
                except (ValueError, KeyError, TypeError, AttributeError) as e:
                    log.warning("Message ignoré (%s) : %.200s", e, msg.data)
        finally:
            del game.clients[ws]
            game._last_ping.pop(ws, None)
            game._last_free_roll.pop(ws, None)
        return ws

    @web.middleware
    async def no_cache(request, handler):
        # Le navigateur revalide toujours : une carte remplacée ou un fichier modifié
        # est pris en compte au rechargement, sans vider le cache.
        response = await handler(request)
        response.headers.setdefault("Cache-Control", "no-cache")
        return response

    async def background_tasks(app):
        watcher = asyncio.create_task(game.watch_files())
        yield
        watcher.cancel()
        game.save()

    async def close_websockets(app):
        for ws in list(game.clients):
            await ws.close(code=1001, message=b"Serveur arrete")

    app = web.Application(middlewares=[no_cache])
    app.router.add_get("/", page("player.html"))
    app.router.add_get("/table", page("table.html"))
    app.router.add_get("/mj", page("mj.html", local_only=True))
    app.router.add_get("/qr.svg", qr_code)
    app.router.add_get("/ws", websocket)
    app.router.add_static("/static", STATIC_DIR)
    app.router.add_static("/maps", MAPS_DIR)
    app.router.add_static("/portraits", PORTRAITS_DIR)
    app.router.add_static("/images", IMAGES_DIR)
    app.router.add_static("/joueurs/fiches", SHEETS_DIR)
    app.cleanup_ctx.append(background_tasks)
    app.on_shutdown.append(close_websockets)
    return app


def main():
    parser = argparse.ArgumentParser(description="Serveur de carte pour JDR.")
    parser.add_argument("--port", type=int, default=8000, help="port HTTP (défaut : 8000)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    for folder in (MAPS_DIR, PORTRAITS_DIR, NPC_PORTRAITS_DIR, IMAGES_DIR, PLAYERS_DIR, PROFILES_DIR, SHEETS_DIR, DATA_DIR):
        folder.mkdir(exist_ok=True)
    move_legacy_sheets()

    ip = lan_ip()
    player_url = f"http://{ip}:{args.port}/"
    game = Game(player_url, {ip})
    game.load_saves()
    game.scan_files()

    segno.make(player_url, error="m").terminal(compact=True)
    print(f"""
  Joueurs (téléphones) : {player_url}
  Écran joueurs (TV)   : http://localhost:{args.port}/table
  Écran MJ             : http://localhost:{args.port}/mj  (choisis ta partie ici : {len(game.saves)} sauvegardée(s))

  Cartes    : {MAPS_DIR}
  Portraits : {PORTRAITS_DIR} (persos), {NPC_PORTRAITS_DIR} (PNJ et monstres)
  Images    : {IMAGES_DIR} (à montrer sur la TV)
  Fiches    : {PROFILES_DIR} (JSON des persos), {SHEETS_DIR} (PDF)
  Ctrl+C pour arrêter (la partie est sauvegardée automatiquement dans {SAVES_DIR}).
""", flush=True)
    web.run_app(make_app(game), host="0.0.0.0", port=args.port, print=None, access_log=None)


if __name__ == "__main__":
    main()
