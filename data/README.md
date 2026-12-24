# Vocabulario alemán por raíces

`words.json` (y su copia `words.csv`) es la lista de vocabulario que usa la app de tarjetas.
Objetivo: **10.000+ palabras en 8 semanas** (56 días, unas 179 palabras al día).

## Cómo está ordenada

1. Las palabras se agrupan en **familias etimológicas** (`root`): *fahren → Fahrer, Fahrt, erfahren, Erfahrung…*.
   Una familia nunca se parte entre días.
2. Cada familia tiene un **tema** (`theme`), por ejemplo «Movimiento y viajes».
3. Las familias se ordenan por la frecuencia de su palabra más común y se reparten en **56 días** (`day`).
   Dentro de cada día se agrupan por tema y luego por familia.
4. El orden del array `words` ya es el orden de estudio.

## Esquema de cada palabra

| campo | ejemplo | notas |
|---|---|---|
| `id` | `"haus"` | único, estable, ASCII |
| `word` | `"Haus"` | sin artículo |
| `article` | `"das"` | sólo sustantivos, si no `null` |
| `plural` | `"Häuser"` | sólo sustantivos (de Wiktionary), si no `null` |
| `pos` | `"noun"` | noun, verb, adj, adv, prep, conj, pron, num, other |
| `definition_en` | `"house"` | definición en inglés (parte alta de la tarjeta, Y) |
| `emoji` | `"🏠"` | dibujo ilustrativo; `null` en palabras abstractas |
| `sentence_de` | `"Das alte Haus steht am Fluss."` | frase Z que contiene X |
| `highlight` | `["Haus"]` | forma(s) exacta(s) de X dentro de la frase, para ponerlas en negrita. Verbos separables: `["rufe", "an"]` |
| `translations_en` | `["The old house stands by the river."]` | 1 o 2 traducciones de Z |
| `root` | `"Haus"` | familia etimológica |
| `theme` | `"Casa y hogar"` | tema |
| `rank` | `305` | posición en la lista de frecuencias (`null` si no aparece en las 20.000 primeras) |
| `day` | `3` | día de estudio (1–56) |
| `family_rank` | `120` | orden de la familia |
| `usage_en` | `"Neuter noun ... Zu Hause = at home."` | opcional: 2–4 frases en inglés sobre cómo se usa (caso, preposición, separable, registro, falsos amigos). Sólo aparece en las palabras que ya tienen notas |
| `plural_alt`, `article_alt` | `["Billetts"]` | opcional: otras formas válidas, que se aceptan al escribir |
| `region` | `"ch"` | opcional: palabra propia del alemán estándar de Suiza |
| `swiss` | `["das Velo"]` | opcional, en la palabra general: cómo se dice en Suiza |
| `swiss_of` | `["das Fahrrad"]` | opcional, en la palabra suiza: su equivalente |
| `examples` | `[{"de": "...", "en": "..."}]` | opcional: 2–3 ejemplos cortos distintos de `sentence_de` |

Las frases distractoras V y W no se guardan: la app las toma de otras tarjetas (mejor del mismo tema y de **otra** raíz) comprobando que no contienen X.

## Cómo editar

La fuente son los ficheros de texto de `data/source/`, una línea por palabra:

```
# root=fahren | theme=Movimiento y viajes
fahren|v|to drive, to go (by vehicle)|Wir **fahren** morgen nach Berlin.|We're driving to Berlin tomorrow.|🚗
die Fahrt|n|journey, ride|Die **Fahrt** dauert zwei Stunden.|The journey takes two hours.|
```

Después se regeneran los JSON/CSV:

```
python3 tools/build.py --write
pip install simplemma && python3 tools/build_forms.py   # data/forms.json
```

* `data/swiss.txt`: vocabulario suizo. Cada palabra se coloca detrás de su equivalente, en su misma familia.
* `data/plurals.txt`: plurales corregidos a mano, para homógrafos de distinto género (*die Leiter, Leitern*).
* `data/forms.json` (generado): a qué palabra pertenece cada forma flexionada de las frases (*ging → gehen*).

El script valida artículos (contra Wiktionary), marcas `**…**`, temas y duplicados.

Las notas de uso (pantalla que se abre al pulsar la palabra en negrita) están en `data/usage/dayNN.txt`, por `id`:

```
@ haus
u: Neuter noun "house"; plural Häuser. Nach Hause = (going) home, zu Hause = at home.
e: Ich bin um sechs zu Hause. | I'm home at six.
e: Wir bauen ein Haus. | We're building a house.
```

## Temas de Syntax y Theory

Cada archivo de `data/topics/` es un tema, con el número del temario (`S01.json`, `T01.json`). `web/build.sh` los une en `topics.json`, que es lo que lee la app.

`grammar.json` trae los términos de gramática (Nomen, Dativ, Nebensatz…) que no están en `words.json` y formas
sueltas que faltan en `forms.json`. Se pueden pulsar en los textos, pero no entran en la cola de Vocabulary.

| campo | contenido |
|---|---|
| `part`, `level` | `syntax` o `theory`; de `A1` a `C1` |
| `block` | apartado de la lista de temas |
| `rule` | la regla, en dos o tres frases |
| `table` | `head` y `rows`, con las mismas columnas |
| `examples` | frases de ejemplo |
| `achtung` | errores típicos: `wrong`, `right` y `note` |
| `exercises` | de 20 a 30 en Syntax y de 5 a 10 en Theory, de fácil a difícil |

Tipos de ejercicio (`type`):

| tipo | qué se hace | campos |
|---|---|---|
| `order`, `blocks` | ordenar palabras o bloques | `words` (desordenadas), `end` (signo final), `answers` |
| `conjugate` | conjugar el verbo dado | `text` con `___`, `verb`, `tense`, `answers` |
| `wrong` | encontrar la frase incorrecta | `options` (3), `wrong` (posición, desde 0), `correction`, `note` |
| `translate` | traducir del inglés | `en`, `answers` |
| `transform` | unir o transformar | `text`, `task`, `answers` |
| `gap` | rellenar el hueco | `text` con `___`, `answers`, `options` (opcional) |
| `match` | emparejar mitades | `pairs` |
| `classify` | clasificar | `groups` (`name`, `items`) |

`answers` es la lista de todas las soluciones válidas. En `gap` y `conjugate` hay una lista por hueco.
Los textos llevan ß; al escribir también se acepta ss.

`python3 tools/check_topics.py` comprueba el formato. Los textos y ejercicios son de redacción propia: no se copian de ningún libro.

## Verbos

`verbs.json` (generado) trae las formas simples de cada verbo; la app monta con ellas los tiempos compuestos.

* `verbs.txt`: lo anotado a mano: nivel, reflexivos, verbos sin pasiva o sin imperativo, auxiliar, correcciones.
* `tools/cache/verbs.tsv`: formas principales de Wiktionary. Se regenera con `tools/prepare_verbs.py`.
* `python3 tools/build_verbs.py` crea `verbs.json`. Hay que ejecutarlo después de `tools/build.py --write`.

| campo | notas |
|---|---|
| `id` | el de `words.json`; empieza por `verb_` si el verbo no es tarjeta de Vocabulary |
| `level` | A1–C1, estimación propia a partir de la frecuencia y de los temas habituales de cada nivel |
| `sep`, `refl`, `aux` | partícula separable; reflexivo (`a` acusativo, `d` dativo); auxiliares válidos |
| `third`, `passive`, `imperative` | solo tercera persona; admite pasiva; admite imperativo |
| `pr`, `pt`, `k1`, `k2`, `im` | Präsens, Präteritum, Konjunktiv I y II, imperativo (du, ihr, Sie) |
| `p1`, `p2` | participios |

Varias formas válidas van separadas por `|`, la más usual primero.

## Fuentes y licencias

* Definiciones, frases, traducciones, familias, temas y ejercicios: redactados para este proyecto.
* Plurales y comprobación de género: [german-nouns](https://github.com/gambolputty/german-nouns)
  (datos de Wiktionary en alemán, **CC BY-SA 4.0**).
* Conjugación: [german-verbs-database](https://github.com/viorelsfetea/german-verbs-database) y
  [UniMorph](https://github.com/unimorph/deu), ambos con datos de Wiktionary (**CC BY-SA**).
* Frecuencias (`rank`): [wordfreq](https://github.com/rspeer/wordfreq) (datos **CC BY-SA 4.0**),
  lematizado con [simplemma](https://github.com/adbar/simplemma) (MIT).
  Para regenerar la caché: `tools/prepare_cache.py`.

Como el conjunto de datos incorpora información con licencia CC BY-SA 4.0, **los ficheros de `data/`
y `tools/cache/` se distribuyen bajo CC BY-SA 4.0**. El código (`tools/*.py`) está bajo la licencia MIT del repositorio.
