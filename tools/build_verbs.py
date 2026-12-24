#!/usr/bin/env python3
"""Build data/verbs.json, the conjugated verbs of the Verbs mode.

Input: data/words.json (verbs, meanings, frequency), data/verbs.txt (levels, reflexives, passive...) and
tools/cache/verbs.tsv (principal parts). It writes the simple forms of each verb; the app builds the
compound tenses from them.

    python3 tools/build_verbs.py        (run it after tools/build.py --write)
"""
import collections
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REGULAR_VERBS = 1200
LEVELS = ["A1", "A2", "B1", "B2", "C1"]
FIELDS = ["ich", "du", "er", "past", "p2", "k2", "imp", "aux", "past_du"]

# Prefixes that separate, and those that never do. über, unter, um, durch and wieder can do both: for the
# verbs missing from the cache they follow DEFAULT_SEPARABLE; the exceptions are in data/verbs.txt.
INSEPARABLE = ["be", "emp", "ent", "er", "ge", "miss", "ver", "zer", "über", "unter", "hinter", "wider", "voll"]
SEPARABLE = """zusammen zurück entgegen gegenüber hinunter herunter herüber hinüber herbei hervor voran voraus vorbei weiter
wieder heraus hinaus herein hinein gerade gleich runter kennen fertig bevor frei fest fort teil hoch heran heim nieder
raus rein rauf rum hin her hinzu durch einher los vor weg weh nach auf aus bei ein mit ab an um zu""".split()


def read_notes(path):
    notes, section = collections.defaultdict(list), None
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if line.startswith("["):
            section = line[1:-1]
        elif line and not line.startswith("#"):
            if ": " in line:
                verb, value = line.split(": ", 1)
                notes[section].append((verb, value))
            else:
                notes[section] += line.split()
    return notes


words = [w for w in json.load(open(os.path.join(ROOT, "data/words.json"), encoding="utf-8"))["words"] if w["pos"] == "verb"]
notes = read_notes(os.path.join(ROOT, "data/verbs.txt"))
known = {w["word"] for w in words} | {v for v, _ in notes["añadidos"]}
for section, entries in notes.items():
    names = [e if isinstance(e, str) else e[0] for e in entries]
    unknown = [n for n in names if n not in known]
    if unknown:
        sys.exit(f"[{section}] verbs that are not in the list: {unknown}")
group = {name: set(e for e in entries if isinstance(e, str)) for name, entries in notes.items()}
group = collections.defaultdict(set, group)

cache = {}
for line in open(os.path.join(ROOT, "tools/cache/verbs.tsv"), encoding="utf-8"):
    verb, *values = line.rstrip("\n").split("\t")
    cache[verb] = dict(zip(FIELDS, [v.split("/") if v else [] for v in values]))


def stem_of(infinitive):
    return infinitive[:-2] if infinitive.endswith("en") and infinitive != "knien" else infinitive[:-1]


def needs_e(stem):
    """arbeit-e-t, öffn-e-t, rechn-e-t; but lern-t, film-t, wohn-t."""
    return bool(re.search(r"[td]$|[^aeiouäöülrhmn][mn]$|ch[mn]$", stem))


def weak(core, ge):
    """Principal parts of a regular verb."""
    s = stem_of(core)
    e = "e" if needs_e(s) else ""
    ich = [s + "e"]
    if core.endswith("eln"):
        ich = [s[:-2] + "le", s + "e"]
    return {"ich": ich, "du": [s + ("t" if re.search("[sßxz]$", s) else e + "st")], "er": [s + e + "t"],
            "past": [s + e + "te"], "p2": [("ge" if ge else "") + s + e + "t"], "k2": [s + e + "te"],
            "imp": [], "aux": ["haben"], "past_du": []}


def strip_particle(forms, particle):
    end = " " + particle
    return [f[: -len(end)] if particle and f.endswith(end) else f for f in forms]


def clean(verb, particle, parts):
    """Drop typos, and the forms of the twin verb (über|setzen next to übersetzen), that the sources mix in."""
    rejected = dict(notes["formas descartadas"]).get(verb, "").split()
    out = {}
    for field, options in parts.items():
        options = [o.strip() for o in options]
        keep = [o for o in options if re.fullmatch("[a-zäöüß]+", o) and o not in rejected and f"{field}={o}" not in rejected]
        if particle and field not in ("p2", "aux"):
            keep = [o for o in keep if not o.startswith(particle) or options[0].startswith(particle)]
        if field == "p2" and keep and re.match("durch|über|um|unter|wieder", verb):
            split = re.compile("^(durch|über|um|unter|wieder)ge")
            keep = [o for o in keep if bool(split.match(o)) == bool(split.match(keep[0]))]
        out[field] = keep
    return out


def principal_parts(verb):
    particle, parts = find_parts(verb)
    return particle, clean(verb, particle, parts)


def find_parts(verb):
    """(separable particle or "", parts); parts without the particle except for the participle."""
    for name, value in notes["separación y formas"]:
        if name == verb:
            particle, present, past, p2, k2, imp, aux = [v.strip() for v in value.split("|")]
            ich, du, er = present.split()
            parts = dict(zip(FIELDS, [f.split("/") for f in (ich, du, er, past, p2, k2, imp, aux)]), past_du=[])
            return ("" if particle == "-" else particle), parts
    if verb in cache:
        c = cache[verb]
        particle = (c["past"] or c["er"])[0].partition(" ")[2]  # "wieder her" in wiederherstellen
        return particle, {k: strip_particle(v, particle) if k != "p2" else v for k, v in c.items()}
    for separable, prefixes in ((True, SEPARABLE), (False, INSEPARABLE)):
        for prefix in prefixes:
            base = verb[len(prefix):]
            if verb.startswith(prefix) and (base in known or base in cache) and len(base) > 3:
                _, parts = principal_parts(base)
                parts = {k: list(v) for k, v in parts.items()}
                if separable:
                    parts["p2"] = [prefix + p for p in parts["p2"]]
                    return prefix, parts
                strong_ge = [p[2:] if p.startswith("ge") else p for p in parts["p2"]]
                for k in parts:
                    if k != "aux":
                        parts[k] = [prefix + f for f in (strong_ge if k == "p2" else parts[k])]
                return "", parts
    prefix = next((p for p in SEPARABLE if verb.startswith(p) and len(verb) - len(p) > 4), "")
    unstressed = verb.endswith("ieren") or re.match("be|ent|er|ver|zer|über|unter", verb)
    if unstressed or not prefix:
        return "", weak(verb, not unstressed)
    parts = weak(verb[len(prefix):], True)
    parts["p2"] = [prefix + p for p in parts["p2"]]
    return prefix, parts


def join(options):
    return "|".join(dict.fromkeys(o.replace("kniee", "knie") for o in options if o))


def simple_forms(core, parts):
    """Six persons of each simple tense; valid alternatives are separated by "|", the usual one first."""
    s = stem_of(core)
    e = "e" if needs_e(s) else ""
    regular = weak(core, False)
    ln, rn = core.endswith("eln"), core.endswith("ern")
    short = s[:-2] + s[-1]  # samml-, wandr-
    get = {k: parts[k] or regular.get(k, []) for k in FIELDS}
    ihr = {"sein": "seid", "tun": "tut"}.get(core, s + e + "t")
    ich = get["ich"]
    if ln:
        ich = [short + "e", s + "e"]
    elif rn:
        ich = [s + "e", short + "e"]
    plural = "sind" if core == "sein" else core
    present = [join(ich), join(get["du"]), join(get["er"]), plural, ihr, plural]

    def past_persons(options, subjunctive):
        out = [[], [], [], []]
        for f in options:
            if f.endswith("e") or f.endswith("ie"):
                loose = subjunctive and not re.search(r"(te|[tdsßxz]e|würde)$", f)
                out[0].append(f)
                out[1] += [f + "st"] + ([f[:-1] + "st"] if loose else [])
                out[2].append(f + "n")
                out[3] += [f + "t"] + ([f[:-1] + "t"] if loose else [])
            else:
                hiss, dental = re.search(r"([sßxz])$", f), re.search(r"[td]$", f)
                out[0].append(f)
                if hiss:
                    out[1] += [f + "t", f + "est"]
                    out[3] += [f + "t", f + "et"]
                elif dental:
                    out[1] += [f + "est", f + "st"]
                    out[3] += [f + "et"]
                else:
                    out[1] += [f + "st"] + ([f + "est"] if f.endswith("sch") else [])
                    out[3] += [f + "t"]
                out[2].append(f + "en")
        a, b, c, d = map(join, out)
        return [a, b, a, c, d, c]

    if core == "sein":
        k1 = ["sei", "seist|seiest", "sei", "seien", "seiet", "seien"]
    elif core == "tun":
        k1 = ["tue", "tuest", "tue", "tuen", "tuet", "tuen"]
    else:
        def k(stem, ending):
            return stem + ending
        stems = [short, s] if ln else [s, short] if rn else [s]
        first = join(k(x, "e") for x in stems)
        k1 = [first, join([*(k(x, "est") for x in stems), *([s + "st"] if ln or rn else [])]), first, core,
              join([*(k(x, "et") for x in stems), *([s + "t"] if ln or rn else [])]), core]

    # e becomes i: sprich, lies, nimm
    def last_vowel(f):
        return re.findall("[aeiouäöü]+", re.sub("e$", "", f))[-1]

    to_i = [f for f in get["imp"] if last_vowel(f) in ("i", "ie") and last_vowel(s) in ("e", "eh", "ee", "ä", "ö")]
    if core == "sein":
        imp = ["sei"]
    elif to_i:
        imp = to_i
    elif ln:
        imp = [short + "e", s + "e", s]
    elif rn:
        imp = [s + "e", short + "e", s]
    elif e or s.endswith("ig"):
        imp = [s + "e", *(f for f in get["imp"] if "ä" not in f or "ä" in s)]
    else:
        imp = [s, s + "e"]
    return {"pr": present, "pt": past_persons(get["past"], False), "k1": k1, "k2": past_persons(get["k2"], True),
            "im": [join(imp), ihr, "seien" if core == "sein" else core]}


def build(verb, entry):
    particle, parts = principal_parts(verb)
    prefix = particle.replace(" ", "")
    core = verb[len(prefix):]
    if not verb.startswith(prefix):
        sys.exit(f"{verb}: does not start with {particle}")
    forms = simple_forms(core, parts)
    reflexive = "a" if verb in group["reflexivos"] else "d" if verb in group["reflexivos dativo"] else ""
    aux = list(parts["aux"])
    if verb in group["auxiliar sein"]:
        aux = ["sein"]
    if verb in group["auxiliar haben"] or reflexive:
        aux = ["haben"]
    elif verb in group["también sein"] and "sein" not in aux:
        aux.append("sein")
    elif verb in group["también haben"] and "haben" not in aux:
        aux.append("haben")
    regular = weak(core, True)
    is_regular = parts["past"][0] == regular["past"][0] and parts["p2"][0].endswith("t") and \
        (not parts["er"] or regular["er"][0] in parts["er"])
    third = verb in group["solo tercera persona"]
    entry.update(
        sep=particle, refl=reflexive, third=third, aux=aux, irregular=not is_regular,
        imperative=not third and verb not in group["sin imperativo"],
        passive=not (third or reflexive or aux[0] == "sein" or verb in group["sin pasiva"]),
        p2=join(parts["p2"]), p1=prefix + {"sein": "seiend", "tun": "tuend"}.get(core, core + "d"), **forms)
    return entry


levels = {v: level for level in reversed(LEVELS) for v in group[level]}  # the lowest one counts
inflated = group["frecuencia inflada"]
meanings = dict(notes["significado"])


def rank(w):
    return (w["rank"] or 15000) + (6000 if w["word"] in inflated else 0)


def level_of(w):
    return levels.get(w["word"]) or ("B1" if rank(w) <= 1900 else "B2" if rank(w) <= 5200 else "C1")


rows = []
for w in words:
    rows.append((level_of(w), rank(w), {"id": w["id"], "verb": w["word"], "en": meanings.get(w["word"], w["definition_en"])}))
for position, (verb, value) in enumerate(notes["añadidos"]):
    en, de, translation = [v.strip() for v in value.split("|")]
    ident = verb.translate(str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"}))
    rows.append((levels[verb], 0 if verb == "sein" else 3000 + position,
                 {"id": f"verb_{ident}", "verb": verb, "en": en, "sentence_de": de, "translation_en": translation}))
rows.sort(key=lambda r: (LEVELS.index(r[0]), r[1], r[2]["verb"]))

verbs, regular_count = [], 0
for level, _, entry in rows:
    entry = build(entry["verb"], {**entry, "level": level})
    if not entry["irregular"]:
        regular_count += 1
        if regular_count > REGULAR_VERBS:
            continue
    # defaults are left out to keep the file small
    verbs.append({k: v for k, v in entry.items() if v not in ("", False, None)})

if __name__ == "__main__":
    with open(os.path.join(ROOT, "data/verbs.json"), "w", encoding="utf-8") as fh:
        fh.write('{"version":1,"verbs":[\n')
        fh.write(",\n".join(json.dumps(v, ensure_ascii=False, separators=(",", ":")) for v in verbs))
        fh.write("\n]}\n")
    per_level = collections.Counter(v["level"] for v in verbs)
    print(len(verbs), "verbs;", sum(1 for v in verbs if v.get("irregular")), "irregular;", dict(per_level))
