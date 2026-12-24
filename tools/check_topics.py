#!/usr/bin/env python3
"""Comprueba los temas de Syntax y Theory (data/topics/*.json).

Uso: python3 tools/check_topics.py [--write topics.json]
Con --write los une además en un solo archivo para la web.
El formato está explicado en data/README.md.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

TOPICS = Path(__file__).resolve().parent.parent / "data" / "topics"
FIELDS = {"id", "part", "block", "title", "level", "rule", "table", "examples", "achtung", "exercises"}
EXERCISES_PER_TOPIC = {"syntax": (20, 30), "theory": (5, 10)}
LEVELS = {"A1", "A2", "B1", "B2", "C1"}
EXERCISE_FIELDS = {
    "order": {"words", "end", "answers"},
    "blocks": {"words", "end", "answers"},
    "conjugate": {"text", "verb", "tense", "answers"},
    "wrong": {"options", "wrong", "correction", "note"},
    "translate": {"en", "answers"},
    "transform": {"text", "task", "answers"},
    "gap": {"text", "answers"},
    "match": {"pairs"},
    "classify": {"groups"},
}
OPTIONAL = {"gap": {"options"}}


def tokens(text):
    return re.findall(r"[\w'’-]+", text.lower())


def repeated(values):
    return [v for v, n in Counter(values).items() if n > 1]


def exercise_errors(ex):
    kind = ex.get("type")
    if kind not in EXERCISE_FIELDS:
        return [f"tipo desconocido: {kind}"]
    fields = set(ex) - {"type"}
    required = EXERCISE_FIELDS[kind]
    if not required <= fields <= required | OPTIONAL.get(kind, set()):
        return [f"campos incorrectos: {sorted(fields)}"]

    errors = []
    if "answers" in ex and not ex["answers"]:
        errors.append("sin soluciones")
    if kind in ("order", "blocks"):
        given = " ".join(ex["words"])
        for answer in ex["answers"]:
            if Counter(tokens(answer)) != Counter(tokens(given)):
                errors.append(f"la solución no usa las mismas palabras: {answer}")
            if not answer.endswith(ex["end"]):
                errors.append(f"la solución no termina en {ex['end']}: {answer}")
            if tokens(answer) == tokens(given):
                errors.append(f"las palabras ya están ordenadas: {given}")
    elif kind in ("gap", "conjugate"):
        gaps = ex["text"].count("___")
        if gaps == 0 or len(ex["answers"]) != gaps:
            errors.append(f"{gaps} huecos y {len(ex['answers'])} soluciones: {ex['text']}")
        options = ex.get("options")
        if options and not {a for gap in ex["answers"] for a in gap} <= set(options):
            errors.append(f"la solución no está entre las opciones: {ex['text']}")
        if options and repeated(options):
            errors.append(f"opciones repetidas: {ex['text']}")
    elif kind == "wrong":
        if len(ex["options"]) != 3 or repeated(ex["options"]):
            errors.append("tiene que haber 3 opciones distintas")
        elif ex["wrong"] not in range(3):
            errors.append("«wrong» tiene que ser 0, 1 o 2")
        elif ex["correction"] == ex["options"][ex["wrong"]]:
            errors.append(f"la corrección repite el error: {ex['correction']}")
    elif kind == "match":
        if len(ex["pairs"]) < 3 or any(repeated(side) for side in zip(*ex["pairs"])):
            errors.append("hacen falta 3 parejas o más, sin repetir")
    elif kind == "classify":
        items = [item for group in ex["groups"] for item in group["items"]]
        if len(ex["groups"]) < 2 or repeated(items):
            errors.append("hacen falta 2 grupos o más, sin elementos repetidos")
    return errors


def topic_errors(topic, name):
    if set(topic) != FIELDS:
        return [f"campos incorrectos: {sorted(set(topic) ^ FIELDS)}"]
    errors = []
    if topic["id"] != name:
        errors.append(f"el id {topic['id']} no coincide con el archivo")
    if topic["part"] not in EXERCISES_PER_TOPIC:
        return errors + [f"parte desconocida: {topic['part']}"]
    if topic["level"] not in LEVELS:
        errors.append(f"nivel desconocido: {topic['level']}")
    if any(len(row) != len(topic["table"]["head"]) for row in topic["table"]["rows"]):
        errors.append("una fila de la tabla no tiene las columnas de la cabecera")
    low, high = EXERCISES_PER_TOPIC[topic["part"]]
    if not low <= len(topic["exercises"]) <= high:
        errors.append(f"{len(topic['exercises'])} ejercicios; tienen que ser entre {low} y {high}")
    seen = Counter(json.dumps(ex, sort_keys=True) for ex in topic["exercises"])
    if any(n > 1 for n in seen.values()):
        errors.append("hay ejercicios repetidos")
    for number, ex in enumerate(topic["exercises"], 1):
        errors += [f"ejercicio {number}: {e}" for e in exercise_errors(ex)]
    return errors


def main():
    failed = False
    total = 0
    topics = []
    files = sorted(TOPICS.glob("*.json"))
    for path in files:
        topic = json.loads(path.read_text(encoding="utf-8"))
        topics.append(topic)
        errors = topic_errors(topic, path.stem)
        for error in errors:
            print(f"{path.name}: {error}")
        failed = failed or bool(errors)
        total += len(topic.get("exercises", []))
    print(f"{len(files)} temas, {total} ejercicios")
    if failed or not files:
        return 1
    if sys.argv[1:2] == ["--write"]:
        grammar = json.loads((TOPICS.parent / "grammar.json").read_text(encoding="utf-8"))
        text = json.dumps({"topics": topics, "grammar": grammar}, ensure_ascii=False, separators=(",", ":"))
        Path(sys.argv[2]).write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
