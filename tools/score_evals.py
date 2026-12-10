#!/usr/bin/env python3
"""Puntúa una ejecución de los evals de The Airlines Brief.

Uso:
    python3 tools/score_evals.py evals/pred-<etiqueta>.json [--label "<qué se ha cambiado>"] [--save]

pred-<etiqueta>.json: {"<id del caso>": {"tipo": "destacada|breve|fuera", "aiScore": 0-100, "iagImpact": "directo|indirecto|"}}
Un caso acierta si el tipo está entre los esperados, el aiScore cae en el rango esperado (si lo hay)
y el iagImpact coincide (si se espera uno). Con --save añade una línea a evals/historial.md.
Solo lee la predicción; con --save escribe únicamente evals/historial.md.
"""
import argparse
import datetime as dt
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pred")
    ap.add_argument("--label", default="")
    ap.add_argument("--save", action="store_true")
    a = ap.parse_args()
    casos = json.load(open(os.path.join(ROOT, "evals", "casos.json"), encoding="utf-8"))
    pred = json.load(open(a.pred, encoding="utf-8"))
    ok = 0
    fails = []
    for c in casos:
        e, p = c["esperado"], pred.get(c["id"])
        if p is None:
            fails.append(f"{c['id']}: sin respuesta")
            continue
        why = []
        if p.get("tipo") not in e["tipo"]:
            why.append(f"tipo {p.get('tipo')} (esperado {'/'.join(e['tipo'])})")
        if "aiScore" in e and p.get("tipo") != "fuera":
            lo, hi = e["aiScore"]
            s = p.get("aiScore")
            if not isinstance(s, (int, float)) or not lo <= s <= hi:
                why.append(f"aiScore {s} (esperado {lo}-{hi})")
        if "iagImpact" in e and (p.get("iagImpact") or "") != e["iagImpact"]:
            why.append(f"iagImpact {p.get('iagImpact') or '—'} (esperado {e['iagImpact']})")
        if why:
            fails.append(f"{c['id']}: " + "; ".join(why))
        else:
            ok += 1
    n = len(casos)
    pct = round(100 * ok / n)
    print(f"Aciertos: {ok}/{n} ({pct}%)")
    for f in fails:
        print("  FALLO " + f)
    if a.save:
        line = f"| {dt.date.today().isoformat()} | {a.label or os.path.basename(a.pred)} | {ok}/{n} ({pct}%) | {len(fails)} fallos |\n"
        path = os.path.join(ROOT, "evals", "historial.md")
        new = not os.path.exists(path)
        with open(path, "a", encoding="utf-8") as fh:
            if new:
                fh.write("# Historial de evals\n\n| Fecha | Cambio | Aciertos | Fallos |\n|---|---|---|---|\n")
            fh.write(line)
        print(f"Guardado en evals/historial.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
