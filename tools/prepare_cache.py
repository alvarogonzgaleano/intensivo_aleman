#!/usr/bin/env python3
"""Regenerate tools/cache/ranks.tsv and tools/cache/plurals.tsv.

ranks.tsv   : German lemmas ordered by frequency. Word forms from `wordfreq`
              (top 80k German forms) are lemmatised with `simplemma` and their
              frequencies summed.
plurals.tsv : noun lemma, grammatical gender (m/f/n) and nominative plural from
              the `german-nouns` dataset (extracted from German Wiktionary).

    pip install wordfreq simplemma
    curl -LO https://raw.githubusercontent.com/gambolputty/german-nouns/main/german_nouns/nouns.csv
    python3 tools/prepare_cache.py nouns.csv
"""
import collections, csv, os, re, sys
import simplemma, wordfreq

CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cache")
csv.field_size_limit(10 ** 9)
nouns = {}
with open(sys.argv[1], encoding="utf-8") as fh:
    for row in csv.DictReader(fh):
        lemma, pos = row["lemma"], row["pos"]
        if not re.fullmatch(r"[A-ZÄÖÜ][a-zäöüß]+", lemma) or "Substantiv" not in pos:
            continue
        if any(t in pos for t in ("Eigenname", "Toponym", "Vorname", "Nachname")):
            continue
        genus = row["genus"] or row["genus 1"]
        plural = row["nominativ plural"] or row["nominativ plural 1"] or ""
        nouns.setdefault(lemma, (genus, plural))
with open(os.path.join(CACHE, "plurals.tsv"), "w", encoding="utf-8") as fh:
    for k, (g, p) in sorted(nouns.items()):
        fh.write(f"{k}\t{g}\t{p}\n")

agg = collections.defaultdict(float)
for w in wordfreq.top_n_list("de", 80000):
    if not re.fullmatch(r"[a-zäöüß]+", w) or len(w) < 2:
        continue
    cap = w[0].upper() + w[1:]
    lemma = simplemma.lemmatize(cap if cap in nouns else w, lang="de")
    if lemma.lower() == w and cap in nouns:
        lemma = cap
    agg[lemma] += wordfreq.word_frequency(w, "de")
with open(os.path.join(CACHE, "ranks.tsv"), "w", encoding="utf-8") as fh:
    for i, (lemma, _) in enumerate(sorted(agg.items(), key=lambda x: -x[1])[:20000], 1):
        fh.write(f"{i}\t{lemma}\n")
