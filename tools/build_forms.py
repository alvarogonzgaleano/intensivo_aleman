#!/usr/bin/env python3
"""Build data/forms.json: which word of the list each inflected form belongs to.

The app uses it to make every German text tappable (ging -> gehen, Häusern -> Haus). It only holds
the forms that appear in the sentences and examples of data/words.json and that differ from a headword.

    pip install simplemma
    python3 tools/build_forms.py        (run it after tools/build.py --write)
"""
import json
import os
import re

import simplemma

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
TOKEN = re.compile(r"[^\W\d_]+(?:-[^\W\d_]+)*")

words = json.load(open(os.path.join(DATA, "words.json"), encoding="utf-8"))["words"]

heads, nouns, marked, split = {}, {}, {}, {}
for w in sorted(words, key=lambda w: w["rank"] or 10 ** 6):
    heads.setdefault(w["word"], w["id"])
for w in words:
    if w["pos"] == "noun":
        for p in filter(None, [w["plural"], *w.get("plural_alt", [])]):
            nouns.setdefault(p, w["id"])
            nouns.setdefault(p + "n", w["id"])
        for ending in ("s", "es"):
            nouns.setdefault(w["word"] + ending, w["id"])
    # forms marked by hand in the sentence of each word; the parts of a separable verb are weaker
    if len(w["highlight"]) == 1:
        marked.setdefault(w["highlight"][0], w["id"])
    else:
        split.setdefault(max(w["highlight"], key=len), w["id"])


forms, tokens, missing = {}, 0, {}


def lookup(form):
    if form in forms:
        return forms[form]
    lemma = simplemma.lemmatize(form, lang="de")
    return heads.get(form) or nouns.get(form) or marked.get(form) or heads.get(lemma)


def resolve(token):
    low = token[0].lower() + token[1:]
    spellings = [token, low]
    if "ss" in token:  # Swiss spelling: Strasse -> Straße
        spellings += [token.replace("ss", "ß"), low.replace("ss", "ß")]
    return next(filter(None, map(lookup, spellings)), None) or split.get(token) or split.get(low)


for w in words:
    for text in [w["word"], w["sentence_de"], *(e["de"] for e in w.get("examples", []))]:
        for token in TOKEN.findall(text):
            tokens += 1
            if token in heads:
                continue
            wid = forms.get(token) or resolve(token)
            if wid:
                forms[token] = wid
            else:
                missing[token] = missing.get(token, 0) + 1

with open(os.path.join(DATA, "forms.json"), "w", encoding="utf-8") as fh:
    json.dump(dict(sorted(forms.items())), fh, ensure_ascii=False, separators=(",", ":"))
    fh.write("\n")
gaps = sum(missing.values())
print(f"{len(forms)} forms; {100 * (1 - gaps / tokens):.1f}% of {tokens} running words are linked")
print("most common gaps:", ", ".join(sorted(missing, key=missing.get, reverse=True)[:60]))
