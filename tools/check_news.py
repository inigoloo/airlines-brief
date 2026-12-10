#!/usr/bin/env python3
"""Compuerta de The Airlines Brief: se ejecuta ANTES de cada commit de una tarea.

Compara data/news.json del directorio de trabajo con la versión de git (HEAD, por defecto)
y comprueba que la tarea solo ha hecho los cambios que le están permitidos.

Uso (desde la raíz del repositorio):
    python3 tools/check_news.py --task destacadas
    python3 tools/check_news.py --task breves
    python3 tools/check_news.py --task traduccion
    python3 tools/check_news.py --task agenda      (vigilante: news.json no cambia; agenda.json válido)

Salida: lista de ERRORES (bloquean el commit) y AVISOS (no bloquean). Código de salida 0 si no hay errores, 1 si los hay.
Solo lee ficheros: no modifica nada.
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
from urllib.parse import urlsplit

CATEGORIES = {"FIN", "STR", "CUS", "NET", "FLT", "MRO", "APT", "REG", "TUR"}
ART_KINDS = {"big", "bars", "route", "plane", "ticket"}
ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# Longitudes (caracteres) que piden los textos de las tareas.
LIM = {
    "dest_title": (70, 95),
    "dest_summary": (240, 290),   # por debajo de 240 es aviso: la tarea no debe rellenar
    "dest_why": (160, 220),
    "brief_title": (60, 110),
    "brief_summary": (1, 220),
}


def load_head(path, ref):
    try:
        raw = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, check=True).stdout
    except subprocess.CalledProcessError as e:
        sys.exit(f"ERROR: no puedo leer {path} en {ref}: {e.stderr.decode(errors='replace').strip()}")
    return json.loads(raw.decode("utf-8"))


def norm_url(u):
    p = urlsplit(u.strip())
    q = "&".join(x for x in p.query.split("&") if x and not x.lower().startswith("utm_"))
    return f"{p.netloc.lower().removeprefix('www.')}{p.path.rstrip('/')}" + (f"?{q}" if q else "")


def strip_en(o):
    return {k: v for k, v in o.items() if k != "en"}


class Report:
    def __init__(self):
        self.errors, self.warnings = [], []

    def err(self, who, msg):
        self.errors.append(f"[{who}] {msg}")

    def warn(self, who, msg):
        self.warnings.append(f"[{who}] {msg}")


def check_len(r, who, item, field, key, hard_low=True):
    lo, hi = LIM[key]
    v = item.get(field)
    if not isinstance(v, str) or not v.strip():
        r.err(who, f"falta '{field}'")
        return
    n = len(v)
    if n > hi:
        r.err(who, f"'{field}' tiene {n} caracteres (máx. {hi})")
    elif n < lo:
        (r.err if hard_low else r.warn)(who, f"'{field}' tiene {n} caracteres (mín. {lo})")


def check_common(r, who, it, today):
    if not ID_RE.match(str(it.get("id", ""))):
        r.err(who, "id no es un slug válido (minúsculas, números y guiones)")
    url = it.get("url", "")
    if not isinstance(url, str) or not url.startswith("https://"):
        r.err(who, f"url no empieza por https://: {url!r}")
    if "news.google." in str(url):
        r.err(who, "url es un enlace de Google News, no el artículo original")
    pa = it.get("publishedAt", "")
    if not DATE_RE.match(str(pa)):
        r.err(who, f"publishedAt no es YYYY-MM-DD: {pa!r}")
    elif pa > (today + dt.timedelta(days=1)).isoformat():
        r.err(who, f"publishedAt en el futuro: {pa}")
    if it.get("category") not in CATEGORIES:
        r.err(who, f"category no válida: {it.get('category')!r}")
    s = it.get("aiScore")
    if not isinstance(s, int) or isinstance(s, bool) or not 0 <= s <= 100:
        r.err(who, f"aiScore debe ser un entero 0-100: {s!r}")
    if "iagImpact" in it and it["iagImpact"] not in ("directo", "indirecto"):
        r.err(who, f"iagImpact no válido: {it['iagImpact']!r} (omite el campo si no aplica)")
    if "europe" in it and it["europe"] is not True:
        r.err(who, "europe solo puede ser true (omite el campo si no aplica)")
    if not it.get("source"):
        r.err(who, "falta source")
    if not str(it.get("addedAt", "")).endswith("Z") and "+00:00" not in str(it.get("addedAt", "")):
        r.warn(who, f"addedAt debería ser ISO en UTC: {it.get('addedAt')!r}")
    if it.get("addedBy") != "claude":
        r.warn(who, "addedBy debería ser 'claude'")


def check_brief(r, it, today):
    who = it.get("id", "?")
    check_common(r, who, it, today)
    if not str(it.get("id", "")).startswith("b-"):
        r.err(who, "el id de una Breve empieza por 'b-'")
    check_len(r, who, it, "title", "brief_title")
    check_len(r, who, it, "summary", "brief_summary")
    en = it.get("en") or {}
    if not en.get("title") or not en.get("summary"):
        r.err(who, "falta en.title o en.summary (la Breve se publica ya traducida)")
    for f in ("body", "refs", "why", "photoUrl", "imageId"):
        if f in it:
            r.err(who, f"una Breve no lleva '{f}'")
    if "thumb" in it and not str(it["thumb"]).startswith("https://"):
        r.err(who, "thumb debe empezar por https://")


def check_featured(r, it, today, repo):
    who = it.get("id", "?")
    check_common(r, who, it, today)
    for f in ("kind", "promote", "thumb"):
        if f in it:
            r.err(who, f"una Destacada no lleva '{f}'")
    if "en" in it:
        r.warn(who, "la Destacada trae 'en': la traducción la hace la tarea de traducción")
    check_len(r, who, it, "title", "dest_title")
    check_len(r, who, it, "summary", "dest_summary", hard_low=False)
    check_len(r, who, it, "why", "dest_why")
    refs = it.get("refs")
    if not isinstance(refs, list) or not refs:
        r.err(who, "faltan refs")
        refs = []
    for i, ref in enumerate(refs, 1):
        if not str(ref.get("url", "")).startswith("https://"):
            r.err(who, f"refs[{i}] sin url https")
        if not ref.get("name"):
            r.err(who, f"refs[{i}] sin name")
    if refs and norm_url(refs[0].get("url", "")) != norm_url(it.get("url", "")):
        r.warn(who, "refs[1] no coincide con url (la 1 debería ser la fuente principal)")
    body = it.get("body")
    if not isinstance(body, list) or not 3 <= len(body) <= 6:
        r.err(who, f"body debe tener entre 3 y 6 párrafos (tiene {len(body) if isinstance(body, list) else 0})")
        body = body if isinstance(body, list) else []
    for i, p in enumerate(body, 1):
        if not str(p.get("t", "")).strip():
            r.err(who, f"body[{i}] sin texto")
        s = p.get("s")
        if not isinstance(s, list) or not s:
            r.err(who, f"body[{i}] sin fuentes (s)")
        elif any(not isinstance(x, int) or not 1 <= x <= len(refs) for x in s):
            r.err(who, f"body[{i}] cita una fuente que no está en refs: {s}")
    if not str(it.get("photoUrl", "")).startswith("https://"):
        r.err(who, "falta photoUrl https (nunca se publica una Destacada sin foto)")
    if it.get("imageId") != it.get("id"):
        r.err(who, "imageId debe ser igual al id")
    if not it.get("photoSource"):
        r.err(who, "falta photoSource")
    img = os.path.join(repo, "img", f"{it.get('imageId')}.jpg")
    if not os.path.isfile(img):
        r.err(who, f"no existe la foto {os.path.relpath(img, repo)}")
    else:
        try:
            from PIL import Image  # opcional
            with Image.open(img) as im:
                if im.format != "JPEG":
                    r.err(who, f"la foto no es JPEG ({im.format})")
                if im.width > 1200:
                    r.err(who, f"la foto mide {im.width}px de ancho (máx. 1200)")
        except ImportError:
            pass
        except Exception as e:  # imagen corrupta
            r.err(who, f"la foto no se puede abrir: {e}")
    art = it.get("art")
    if art is not None and art.get("kind") not in ART_KINDS:
        r.err(who, f"art.kind no válido: {art.get('kind')!r}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--task", required=True, choices=["destacadas", "breves", "traduccion", "agenda"])
    ap.add_argument("--base", default="HEAD", help="versión de git con la que comparar (por defecto HEAD)")
    ap.add_argument("--repo", default=".")
    a = ap.parse_args()
    os.chdir(a.repo)
    repo = os.getcwd()
    today = dt.date.today()
    r = Report()

    # 1. JSON válido y bien escrito
    raw = open("data/news.json", encoding="utf-8").read()
    try:
        new = json.loads(raw)
    except json.JSONDecodeError as e:
        print(f"ERRORES (1):\n  [news.json] JSON no válido: {e}")
        return 1
    if not isinstance(new, list):
        print("ERRORES (1):\n  [news.json] debe ser una lista")
        return 1
    if "\\u00" in raw:
        r.err("news.json", "tiene caracteres escapados (\\u00..): escribe con ensure_ascii=False")
    old = load_head("data/news.json", a.base)

    old_by = {o["id"]: o for o in old}
    ids = [o.get("id") for o in new]
    dup_ids = {i for i in ids if ids.count(i) > 1}
    for i in sorted(dup_ids, key=str):
        r.err(i, "id repetido")
    new_by = {o.get("id"): o for o in new}

    # 2. Nada se borra
    for oid in old_by:
        if oid not in new_by:
            r.err(oid, "noticia BORRADA (las tareas nunca borran noticias)")

    # 3. Cambios en noticias existentes
    added, converted, touched = [], [], []
    for it in new:
        oid = it.get("id")
        if oid not in old_by:
            added.append(it)
            continue
        o = old_by[oid]
        if it == o:
            continue
        touched.append(oid)
        if strip_en(it) == strip_en(o):
            if a.task not in ("traduccion", "destacadas", "breves"):
                r.err(oid, "ha cambiado el campo 'en' y esta tarea no traduce")
            continue
        if a.task == "destacadas" and o.get("kind") == "brief" and "kind" not in it:
            converted.append(it)
            continue
        if a.task == "destacadas" and o.get("kind") == "brief":
            o2 = {k: v for k, v in o.items() if k != "promote"}
            if strip_en(it) == strip_en(o2):
                continue  # solo se quitó "promote"
        diff = sorted(k for k in set(it) | set(o) if k != "en" and it.get(k) != o.get(k))
        r.err(oid, f"noticia existente MODIFICADA (campos: {', '.join(diff)}); las tareas solo añaden")

    # 4. Reglas por tarea
    if a.task == "agenda":
        if added or touched:
            r.err("news.json", "el vigilante no puede cambiar data/news.json")
        try:
            json.load(open("data/agenda.json", encoding="utf-8"))
        except Exception as e:
            r.err("agenda.json", f"JSON no válido: {e}")
    if a.task == "traduccion":
        for it in added:
            r.err(it.get("id"), "la tarea de traducción no añade noticias")
        for oid in touched:
            it, o = new_by[oid], old_by[oid]
            en = it.get("en") or {}
            if not en.get("title") or not en.get("summary"):
                r.err(oid, "'en' incompleto (falta title o summary)")
            if "why" in o and not en.get("why"):
                r.err(oid, "'en' sin why")
            if isinstance(o.get("body"), list) and len(en.get("body") or []) != len(o["body"]):
                r.err(oid, "en.body no tiene el mismo número de párrafos que body")
    if a.task == "breves":
        for it in added:
            if it.get("kind") != "brief":
                r.err(it.get("id"), "la tarea de Breves solo añade objetos con \"kind\": \"brief\"")
            else:
                check_brief(r, it, today)
    if a.task == "destacadas":
        for it in added:
            if it.get("kind") == "brief":
                r.err(it.get("id"), "la tarea de Destacadas no añade Breves")
            else:
                check_featured(r, it, today, repo)
        for it in converted:
            check_featured(r, it, today, repo)

    # 5. URLs duplicadas (solo las nuevas o convertidas, contra todo el portal)
    seen = {}
    for it in new:
        seen.setdefault(norm_url(str(it.get("url", ""))), []).append(it.get("id"))
    for it in added + converted:
        dups = [x for x in seen.get(norm_url(str(it.get("url", ""))), []) if x != it.get("id")]
        if dups:
            r.err(it.get("id"), f"url ya presente en el portal (id {', '.join(map(str, dups))})")

    # 6. Fotos nuevas sin noticia (solo aviso)
    if a.task == "destacadas":
        st = subprocess.run(["git", "status", "--porcelain", "img"], capture_output=True, text=True).stdout
        for line in st.splitlines():
            f = line[3:].strip()
            if f.startswith("img/") and f.endswith(".jpg") and f[4:-4] not in new_by:
                r.warn(f, "foto nueva que no corresponde a ninguna noticia")

    print(f"Compuerta ({a.task}) contra {a.base}: {len(added)} nuevas, {len(converted)} convertidas, "
          f"{len(touched) - len(converted)} con otros cambios, {len(new)} noticias en total.")
    if r.warnings:
        print(f"AVISOS ({len(r.warnings)}):")
        for w in r.warnings:
            print("  " + w)
    if r.errors:
        print(f"ERRORES ({len(r.errors)}): NO hagas commit hasta corregirlos.")
        for e in r.errors:
            print("  " + e)
        return 1
    print("OK: se puede hacer commit.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
