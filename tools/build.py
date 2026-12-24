#!/usr/bin/env python3
"""Build data/words.json and data/words.csv from the hand-written sources in data/source/.

Source format (one entry per line, UTF-8):

    # root=<root> | theme=<one of THEMES>        -> starts a word family
    <[der|die|das] word>|<pos>|<English definition>|<German sentence with **X** marked>|<English translation[ || second translation]>|<emoji or empty>
    #- word, word, ...                             -> candidates deliberately skipped (names, typos...)

pos: n, v, adj, adv, prep, conj, pron, num, x (other), int (interjection)

Run:  python3 tools/build.py            (validate only)
      python3 tools/build.py --write    (validate and write data/words.json + data/words.csv)
"""
import collections
import csv
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "source")
USAGE = os.path.join(ROOT, "data", "usage")
SWISS = os.path.join(ROOT, "data", "swiss.txt")
PLURALS = os.path.join(ROOT, "data", "plurals.txt")
CACHE = os.path.join(ROOT, "tools", "cache")
DAYS = 56  # 8 weeks

THEMES = [
    "Básicos y gramática", "Personas y relaciones", "Cuerpo y salud", "Casa y hogar",
    "Comida y bebida", "Ropa y aspecto", "Tiempo y calendario", "Números y cantidades",
    "Movimiento y viajes", "Ciudad y lugares", "Naturaleza y animales", "Trabajo y economía",
    "Educación y conocimiento", "Comunicación y lenguaje", "Pensamiento y percepción",
    "Emociones y carácter", "Acciones cotidianas", "Sociedad, política y ley",
    "Arte, cultura y ocio", "Ciencia y tecnología", "Cualidades y descripciones",
    "Espacio y posición",
]
POS = {"n": "noun", "v": "verb", "adj": "adj", "adv": "adv", "prep": "prep", "conj": "conj",
       "pron": "pron", "num": "num", "x": "other", "int": "other"}
GENDER = {"m": "der", "f": "die", "n": "das"}
# words whose gender legitimately differs from the first sense listed in the cache
GENDER_OK = {"Band", "Elf", "Bar", "Blog", "Terminal", "See", "Marsch", "Steuer", "Gehalt", "Bedenken", "Lebensmittel", "Teil", "Ersatzteil", "Alter","Plastik","Schild","Hut","Golf","Level","Bonbon","Silvester","Heide","Trikot","Hektar","Tattoo","Yoga","Alien","Manga","Schnitzel","Spam","Kiefer","Hybrid","Titan","Laster","Hashtag"}


def load_cache():
    plurals, ranks = {}, {}
    p = os.path.join(CACHE, "plurals.tsv")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            lemma, genus, plural = line.rstrip("\n").split("\t")
            plurals[lemma] = (genus, plural)
    r = os.path.join(CACHE, "ranks.tsv")
    if os.path.exists(r):
        for line in open(r, encoding="utf-8"):
            rank, lemma = line.rstrip("\n").split("\t")
            ranks.setdefault(lemma, int(rank))
            ranks.setdefault(lemma.lower(), int(rank))
    return plurals, ranks


def split_plurals(text):
    """'Billette/Billetts' -> ['Billette', 'Billetts'];  '-' -> []"""
    return [p.strip() for p in text.split("/") if p.strip() not in ("", "-")]


def set_plurals(word, forms):
    """First form is the one shown; the others are also accepted when typing it."""
    word["plural"] = forms[0] if forms else None
    word.pop("plural_alt", None)
    if len(forms) > 1:
        word["plural_alt"] = forms[1:]


def load_plurals(words, errors):
    """Other valid plurals (tools/cache/plurals_alt.tsv) and hand corrections (data/plurals.txt)."""
    nouns = {(w["article"], w["word"]): w for w in words if w["pos"] == "noun"}
    path = os.path.join(CACHE, "plurals_alt.tsv")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            genus, lemma, forms = line.rstrip("\n").split("\t")
            w = nouns.get((GENDER[genus], lemma))
            if w and w["plural"]:
                set_plurals(w, [w["plural"]] + [f for f in forms.split("/") if f != w["plural"]])
    for n, line in enumerate(open(PLURALS, encoding="utf-8"), 1):
        if not line.strip() or line.startswith("#"):
            continue
        name, forms = [x.strip() for x in line.split("|")]
        w = nouns.get(tuple(name.split(" ", 1)))
        if w is None:
            errors.append(f"plurals.txt:{n} unknown noun {name}")
        else:
            set_plurals(w, split_plurals(forms))


def load_swiss(words, errors):
    """Insert the Swiss Standard German words of data/swiss.txt after their counterpart.

    They join the family of that word (so neither is ever a distractor of the other) and don't
    move the study order of the rest. Swiss words get `swiss_of`; their counterparts, `swiss`.
    """
    by_id = {w["id"]: w for w in words}
    entries, cur = [], None

    def link(word, ids, where):
        word["swiss_of"] = []
        for wid in ids:
            if wid not in by_id:
                errors.append(f"{where} unknown id {wid}")
                continue
            std = by_id[wid]
            word["swiss_of"].append(" ".join(filter(None, [std["article"], std["word"]])))
            std.setdefault("swiss", []).append(" ".join(filter(None, [word["article"], word["word"]])))

    for n, line in enumerate(open(SWISS, encoding="utf-8"), 1):
        line, where = line.strip(), f"swiss.txt:{n}"
        if not line or line.startswith("#"):
            continue
        if line.startswith("@@ "):
            wid, target = [x.strip() for x in line[3:].split("=")]
            if wid not in by_id:
                errors.append(f"{where} unknown id {wid}")
            else:
                link(by_id[wid], [target], where)
        elif line.startswith("@ "):
            parts = [x.strip() for x in line[2:].split(" | ")]
            if len(parts) != 5 or parts[1] not in POS:
                errors.append(f"{where} expected word | pos | plural | link | emoji")
                cur = None
                continue
            name, pos, plural, target, emoji = parts
            m = re.match(r"^((?:der|die|das)(?:/(?:der|die|das))*) (.+)$", name)
            articles, word = (m[1].split("/"), m[2]) if m else ([None], name)
            wid = make_id(word)
            if wid in by_id:
                errors.append(f"{where} {word} is already in the list ({wid})")
                cur = None
                continue
            cur = {"id": wid, "word": word, "article": articles[0], "plural": None, "pos": POS[pos],
                   "definition_en": None, "emoji": emoji, "sentence_de": None, "highlight": [],
                   "translations_en": [], "root": None, "theme": None, "rank": None, "day": None,
                   "family_rank": None, "usage_en": None, "examples": [], "region": "ch"}
            if len(articles) > 1:
                cur["article_alt"] = articles[1:]
            set_plurals(cur, split_plurals(plural))
            if (pos == "n") != bool(m):
                errors.append(f"{where} only nouns carry an article")
            if target.startswith("="):
                ids = [x.strip() for x in target[1:].split(",")]
                link(cur, ids, where)
                anchor = ids[0]
            else:
                anchor, standard = [x.strip() for x in target.lstrip("~").split(" : ")]
                cur["swiss_of"] = [standard]
            if anchor not in by_id:
                errors.append(f"{where} unknown id {anchor}")
                cur = None
                continue
            for k in ("root", "theme", "day", "family_rank"):
                cur[k] = by_id[anchor][k]
            by_id[wid] = cur
            entries.append((anchor, cur))
        elif cur is None:
            continue
        elif line.startswith("d: "):
            cur["definition_en"] = f"{line[3:].strip()} \u2013 in Switzerland"
        elif line.startswith("u: "):
            cur["usage_en"] = line[3:].strip()
        elif line[:3] in ("s: ", "e: "):
            de, en = [x.strip() for x in line[3:].split(" | ")]
            if line[0] == "e":
                cur["examples"].append({"de": de, "en": en})
            else:
                cur["highlight"] = re.findall(r"\*\*(.+?)\*\*", de)
                cur["sentence_de"], cur["translations_en"] = de.replace("**", ""), [en]
        else:
            errors.append(f"{where} unknown line")

    for anchor, w in reversed(entries):
        if not (w["definition_en"] and w["highlight"] and w["usage_en"] and 2 <= len(w["examples"]) <= 3):
            errors.append(f"swiss.txt: {w['word']} is incomplete")
        if any("\u00df" in t for t in [w["word"], w["sentence_de"]] + [e["de"] for e in w["examples"]]):
            errors.append(f"swiss.txt: {w['word']} uses \u00df")
        words.insert(next(i for i, x in enumerate(words) if x["id"] == anchor) + 1, w)
    return len(entries)


def make_id(word):
    t = word.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")


def parse(plurals, ranks):
    errors, families, ids = [], [], set()
    seen_pairs = set()
    for path in sorted(glob.glob(os.path.join(SRC, "*.txt"))):
        fname = os.path.basename(path)
        fam = None
        for n, line in enumerate(open(path, encoding="utf-8"), 1):
            line = line.rstrip("\n")
            if not line.strip() or line.startswith("#-"):
                continue
            m = re.match(r"# root=(.+?) \| theme=(.+)$", line)
            if m:
                fam = {"root": m[1].strip(), "theme": m[2].strip(), "members": []}
                families.append(fam)
                if fam["theme"] not in THEMES:
                    errors.append(f"{fname}:{n} unknown theme {fam['theme']!r}")
                continue
            parts = [p.strip() for p in line.split("|")]
            if len(parts) != 6:
                errors.append(f"{fname}:{n} expected 6 fields, got {len(parts)}")
                continue
            word, pos, definition, sentence, translations, emoji = parts
            if fam is None:
                errors.append(f"{fname}:{n} entry outside a family")
                continue
            article = None
            m = re.match(r"^(der|die|das) (.+)$", word)
            if m:
                article, word = m[1], m[2]
            if pos not in POS:
                errors.append(f"{fname}:{n} unknown pos {pos!r}")
                continue
            highlight = re.findall(r"\*\*(.+?)\*\*", sentence)
            if not highlight:
                errors.append(f"{fname}:{n} sentence has no **highlight**: {word}")
            plain = sentence.replace("**", "")
            plural = None
            if pos == "n":
                if not article:
                    errors.append(f"{fname}:{n} noun without article: {word}")
                info = plurals.get(word)
                if info:
                    plural = info[1] or None
                    # nominalised adjectives (der Deutsche) are listed with another genus
                    if article and info[0] in GENDER and GENDER[info[0]] != article and word not in GENDER_OK \
                            and not (word.endswith("e") and article == "der") \
                            and not (article == "die" and info[1] == word):  # plural-only use
                        errors.append(f"{fname}:{n} article {article} {word} but source says {info[0]}")
            if (article, word, pos) in seen_pairs:
                errors.append(f"{fname}:{n} duplicate entry {word} ({pos})")
                continue
            seen_pairs.add((article, word, pos))
            wid = make_id(word)
            if wid in ids:
                wid = f"{wid}-{POS[pos]}"
                if wid in ids:
                    errors.append(f"{fname}:{n} duplicate entry {word}")
                    continue
            ids.add(wid)
            fam["members"].append({
                "id": wid, "word": word, "article": article, "plural": plural, "pos": POS[pos],
                "definition_en": definition, "emoji": emoji or None,
                "sentence_de": plain, "highlight": highlight,
                "translations_en": [t.strip() for t in translations.split("||") if t.strip()],
                "root": fam["root"], "theme": fam["theme"],
                "rank": ranks.get(word) or ranks.get(word.lower()),
            })
    return errors, [f for f in families if f["members"]]


def order(families):
    """Families by frequency of their most common member, cut into DAYS study days
    (families never split); inside a day, grouped by theme, then by frequency."""
    big = 10 ** 6
    for f in families:
        f["best"] = min([m["rank"] or big for m in f["members"]])
    families.sort(key=lambda f: f["best"])
    total = sum(len(f["members"]) for f in families)
    per_day = max(1, round(total / DAYS))
    days, day, count = collections.defaultdict(list), 1, 0
    for f in families:
        if count >= per_day and day < DAYS:
            day, count = day + 1, 0
        days[day].append(f)
        count += len(f["members"])
    words, fam_rank = [], 0
    for d in sorted(days):
        for f in sorted(days[d], key=lambda f: (THEMES.index(f["theme"]), f["best"])):
            fam_rank += 1
            for m in f["members"]:
                m["day"], m["family_rank"] = d, fam_rank
                words.append(m)
    return words


def load_usage(words, errors):
    """Merge optional usage notes from data/usage/*.txt.

    Format (blank lines and lines starting with # are ignored):

        @ <id>
        u: <2-4 English sentences on how the word is used>
        e: <German example> | <English translation>      (2-3 lines, different from sentence_de)
    """
    by_id = {m["id"]: m for m in words}
    seen = set()
    for path in sorted(glob.glob(os.path.join(USAGE, "*.txt"))):
        fname = os.path.basename(path)
        cur = None
        for n, line in enumerate(open(path, encoding="utf-8"), 1):
            line = line.rstrip("\n").strip()
            if not line or line.startswith("#"):
                continue
            where = f"usage/{fname}:{n}"
            if line.startswith("@ "):
                wid = line[2:].strip()
                cur = by_id.get(wid)
                if cur is None:
                    errors.append(f"{where} unknown id {wid}")
                elif wid in seen:
                    errors.append(f"{where} duplicate id {wid}")
                    cur = None
                else:
                    seen.add(wid)
                    cur["usage_en"], cur["examples"] = None, []
            elif cur is None:
                continue
            elif line.startswith("u: "):
                cur["usage_en"] = line[3:].strip()
            elif line.startswith("e: "):
                parts = [x.strip() for x in line[3:].split(" | ")]
                if len(parts) != 2 or not all(parts):
                    errors.append(f"{where} example needs 'German | English'")
                    continue
                if parts[0] == cur["sentence_de"]:
                    errors.append(f"{where} example repeats sentence_de")
                cur["examples"].append({"de": parts[0], "en": parts[1]})
            else:
                errors.append(f"{where} unknown line")
    for wid in seen:
        m = by_id[wid]
        if not m.get("usage_en"):
            errors.append(f"usage: {wid} has no u: line")
        if not 2 <= len(m["examples"]) <= 3:
            errors.append(f"usage: {wid} has {len(m['examples'])} examples (need 2-3)")
    return len(seen)


def main():
    plurals, ranks = load_cache()
    errors, families = parse(plurals, ranks)
    words = order(families)
    n_usage = load_usage(words, errors)
    load_plurals(words, errors)
    n_swiss = load_swiss(words, errors)
    for e in errors:
        print("ERROR", e)
    print(f"{len(families)} families, {len(words)} words, {n_usage} with usage notes, {n_swiss} Swiss, {len(errors)} errors")
    if "--write" in sys.argv:
        out = {"version": 1, "count": len(words), "days": DAYS, "themes": THEMES, "words": words}
        with open(os.path.join(ROOT, "data", "words.json"), "w", encoding="utf-8") as fh:
            # one word per line: compact, but still readable and diff-friendly
            head = {k: v for k, v in out.items() if k != "words"}
            fh.write(json.dumps(head, ensure_ascii=False)[:-1] + ', "words": [\n')
            fh.write(",\n".join(json.dumps(m, ensure_ascii=False) for m in words))
            fh.write("\n]}\n")
        cols = ["id", "day", "family_rank", "theme", "root", "article", "word", "plural", "pos",
                "definition_en", "emoji", "sentence_de", "highlight", "translations_en", "rank", "swiss_of"]
        with open(os.path.join(ROOT, "data", "words.csv"), "w", encoding="utf-8", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(cols)
            for m in words:
                row = dict(m)
                row["swiss_of"] = " / ".join(m.get("swiss_of", []))
                row["highlight"] = " ... ".join(m["highlight"])
                row["translations_en"] = " || ".join(m["translations_en"])
                w.writerow(["" if row[c] is None else row[c] for c in cols])
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
