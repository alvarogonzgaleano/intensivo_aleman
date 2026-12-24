#!/usr/bin/env python3
"""Graba las oraciones y los ejemplos de la app en data/audio con una voz alemana de Piper.

    pip install piper-tts        # y ffmpeg instalado
    python3 tools/build_audio.py CARPETA_DE_LA_VOZ

La voz es de_DE-thorsten-medium (grabaciones de Thorsten Müller, CC0). En la carpeta tienen que estar
de_DE-thorsten-medium.onnx y de_DE-thorsten-medium.onnx.json, que se descargan de
https://huggingface.co/rhasspy/piper-voices/tree/main/de/de_DE/thorsten/medium

Solo graba lo que falta y borra las grabaciones de textos que ya no están. El nombre de cada archivo sale del
texto, así que una oración corregida se vuelve a grabar.
"""
import itertools
import json
import re
import subprocess
import sys
from multiprocessing import Pool
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDIO = ROOT / "data" / "audio"
VOICE = "de_DE-thorsten-medium.onnx"


def audio_key(text):
    """FNV-1a de 64 bits, igual que audioKey en web/core.js."""
    h = 0xCBF29CE484222325
    for byte in text.encode():
        h = ((h ^ byte) * 0x100000001B3) & 0xFFFFFFFFFFFFFFFF
    return f"{h:016x}"


def topic_texts(topic):
    """Lo que se lee de un tema: los ejemplos y las soluciones, como spoken() y check() en web/exercises.js."""
    yield from topic["examples"]
    for ex in topic["exercises"]:
        if ex["type"] in ("gap", "conjugate"):
            for values in itertools.product(*ex["answers"]):
                filled = iter(values)
                yield re.sub("___", lambda _: next(filled), ex["text"])
        elif ex["type"] == "wrong":
            yield ex["correction"]
        else:
            yield from ex.get("answers", [])


def all_texts():
    """Textos sin repetir. Van primero las oraciones de las tarjetas."""
    data = ROOT / "data"
    words = json.loads((data / "words.json").read_text())["words"]
    texts = [w["sentence_de"] for w in words]
    texts += [e["de"] for w in words for e in w.get("examples", [])]
    verbs = json.loads((data / "verbs.json").read_text())["verbs"]
    texts += [v["sentence_de"] for v in verbs if "sentence_de" in v]  # las demás son de words.json
    texts += [w["sentence_de"] for w in json.loads((data / "grammar.json").read_text())["words"]]
    for path in sorted((data / "topics").glob("*.json")):
        for text in topic_texts(json.loads(path.read_text())):
            texts.append(text)
            texts.append(re.sub(r"\s+", " ", re.sub(r"\([^)]*\)", "", text)).strip())
    return dict.fromkeys(texts)


def load_voice(folder):
    global voice, config
    import onnxruntime
    from piper_tts import PiperVoice, SynthesisConfig
    from piper_tts.config import PiperConfig

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 1  # un proceso por núcleo
    path = Path(folder) / VOICE
    voice = PiperVoice(
        session=onnxruntime.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"]),
        config=PiperConfig.from_dict(json.loads(Path(f"{path}.json").read_text())),
    )
    config = SynthesisConfig(length_scale=1.1)  # algo más despacio que lo normal


def record(text):
    pcm = b"".join(chunk.audio_int16_bytes for chunk in voice.synthesize(text, config))
    out = AUDIO / f"{audio_key(text)}.mp3"
    part = out.with_suffix(".part")
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(voice.config.sample_rate), "-ac", "1", "-i", "-",
         "-b:a", "32k", "-map_metadata", "-1", "-f", "mp3", str(part)],
        input=pcm, check=True)
    part.rename(out)


def main():
    folder = sys.argv[1]
    texts = all_texts()
    keys = {audio_key(t): t for t in texts}
    assert len(keys) == len(texts), "dos textos con el mismo nombre de archivo"
    AUDIO.mkdir(exist_ok=True)
    for f in AUDIO.iterdir():
        if f.suffix != ".mp3" or f.stem not in keys:
            f.unlink()
    todo = [t for key, t in keys.items() if not (AUDIO / f"{key}.mp3").exists()]
    print(f"{len(todo)} por grabar de {len(keys)}", flush=True)
    with Pool(initializer=load_voice, initargs=(folder,)) as pool:
        for n, _ in enumerate(pool.imap_unordered(record, todo, chunksize=4), 1):
            if n % 200 == 0:
                print(n, flush=True)


if __name__ == "__main__":
    main()
