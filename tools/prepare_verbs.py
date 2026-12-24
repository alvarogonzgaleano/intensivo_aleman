#!/usr/bin/env python3
"""Regenerate tools/cache/verbs.tsv: principal parts of German verbs, from German Wiktionary.

    curl -LO https://raw.githubusercontent.com/viorelsfetea/german-verbs-database/master/output/verbs.csv
    curl -Lo unimorph-deu https://raw.githubusercontent.com/unimorph/deu/master/deu
    python3 tools/prepare_verbs.py verbs.csv unimorph-deu

Columns: verb, ich, du, er (present), past, participle, Konjunktiv II, imperative du, auxiliary and past du.
Several valid forms are separated by "/"; the first one comes from verbs.csv, the others from UniMorph.
Only verbs of the word list, and the simple verbs they are built from, are kept.
"""
import collections
import csv
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CELLS = [("Präsens_ich", "V;IND;SG;1;PRS"), ("Präsens_du", "V;IND;SG;2;PRS"), ("Präsens_er, sie, es", "V;IND;SG;3;PRS"),
         ("Präteritum_ich", "V;IND;SG;1;PST"), ("Partizip II", "V.PTCP;PST"), ("Konjunktiv II_ich", "V;SBJV;SG;1;PST"),
         ("Imperativ Singular", "V;IMP;SG;2"), ("Hilfsverb", None), (None, "V;IND;SG;2;PST")]

words = [w["word"] for w in json.load(open(os.path.join(ROOT, "data/words.json"), encoding="utf-8"))["words"]
         if w["pos"] == "verb"]
for line in open(os.path.join(ROOT, "data/verbs.txt"), encoding="utf-8"):
    if " | " in line and ":" in line:
        words.append(line.split(":")[0])
rows = {}
for row in csv.DictReader(open(sys.argv[1], encoding="utf-8")):
    rows.setdefault(row["Infinitive"], row)
forms = collections.defaultdict(lambda: collections.defaultdict(list))
for line in open(sys.argv[2], encoding="utf-8"):
    lemma, *rest = line.rstrip("\n").split("\t")
    if len(rest) == 2 and rest[1].startswith("V") and rest[0].strip() not in forms[lemma][rest[1]]:
        forms[lemma][rest[1]].append(rest[0].strip())

keep = set(words) & set(rows)
for w in words:
    if w not in rows:
        keep |= {b for b in (w[i:] for i in range(2, len(w) - 3)) if b in rows}
with open(os.path.join(ROOT, "tools/cache/verbs.tsv"), "w", encoding="utf-8") as fh:
    for w in sorted(keep):
        out = [w]
        for column, cell in CELLS:
            found = [rows[w][column]] if column else []
            found += forms[w][cell] if cell else []
            out.append("/".join(dict.fromkeys(f.strip() for f in found if f.strip() and "—" not in f and "(" not in f)))
        fh.write("\t".join(out) + "\n")
print(len(keep), "verbs")
