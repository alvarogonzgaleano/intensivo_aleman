# Intensivo Alemán

App de iPhone muy sencilla para aprender vocabulario alemán con tarjetas. Uso personal, sin ánimo de lucro.

Objetivo: 10 000 palabras en 8 semanas, unas **179 palabras nuevas al día**, agrupadas por tema y por raíz (no al azar).

## Cómo es una tarjeta

- **Arriba**: la definición en inglés (Y) con un dibujo (emoji).
- **Abajo**: tres frases en alemán en orden aleatorio. Solo una (Z) contiene la palabra X. Las otras dos (V y W) son frases de otras tarjetas, preferiblemente del mismo tema, que **no** contienen X ni palabras de su misma raíz.
- Al pulsar una frase se marca la correcta en verde (y la tuya en rojo si fallaste), **X aparece en negrita** dentro de Z y se muestran una o dos traducciones de Z al inglés. La frase también se lee en voz alta (voz alemana del iPhone).
- **Pulsa la palabra en negrita** para abrir una pantalla en inglés que explica cómo se usa: notas de uso (cuando la lista las trae), ejemplos con traducción (los de la lista y otras frases de la lista que contienen la palabra, cada uno con su audio) y las palabras de la misma familia. La ✕ la cierra y sigues con las tarjetas.
- Pulsa **Siguiente** para pasar a la siguiente tarjeta.

## Cómo se ordenan las tarjetas

Todas las palabras forman una sola lista. Siempre se pregunta la primera. Delante están las que ya estás repasando y detrás las nuevas, en el orden del archivo. `i` es el número de aciertos seguidos de cada palabra.

| Respuesta | Qué pasa con la palabra |
|---|---|
| **Fallo** | `i = 0` y vuelve en la **posición 2**: sale otra vez después de una sola tarjeta. |
| **Acierto** | `i = i + 1` y vuelve en la **posición `2^i + 2`**: 4, 6, 10, 18, 34, 66… |

Así se comportan tus ejemplos (los tests del proyecto los comprueban tal cual):

```
[a, b, c, d]        fallo a   → [b, a, c, d]
[b, a, c, d]        fallo b   → [a, b, c, d]       (vuelves a contestar a)

[a, b, c, d, e, …]  acierto a → [b, c, d, a, e, …]   (i=1 → posición 4)
                    fallo b   → [c, b, d, a, e, …]   (posición 2)
                    acierto c → [b, d, a, c, e, …]
                    acierto b → [d, a, c, b, e, …]
                    acierto d → [a, c, b, d, e, …]
                    acierto a → [c, b, d, e, f, a, …] (i=2 → posición 6)
```

Como lo que fallas vuelve enseguida, las palabras nuevas solo entran cuando aciertas: **para avanzar en la lista hay que acertar**.

Con `i = 3` volvería en la posición 10, con `i = 4` en la 18, y así cada vez más lejos: cuanto mejor te sabes una palabra, menos te la pregunta. Para cambiarla basta con tocar `hitPosition` y `missPosition` en [`StudyQueue.swift`](IntensivoAleman/Core/StudyQueue.swift).

El progreso se guarda en el propio iPhone (`progress.json`) después de cada respuesta. Si se actualiza la lista de palabras, las que ya has empezado conservan su sitio y las nuevas siguen el orden del archivo nuevo.

## Usarla en el iPhone sin Mac (versión web)

Hay una versión web con las mismas tarjetas, la misma cola y la misma lista de palabras, publicada gratis en GitHub Pages:

**https://alvarogonzgaleano.github.io/intensivo_aleman/**

1. Abre ese enlace en **Safari** en el iPhone.
2. Pulsa el botón **Compartir** (el cuadrado con la flecha hacia arriba) → **Añadir a pantalla de inicio** → **Añadir**.
3. Ábrela desde el icono "Intensivo". Se ve a pantalla completa, como una app, y funciona **sin conexión** después de la primera vez.

El progreso se guarda en el propio iPhone. En 📊 puedes **guardar una copia del progreso** (un archivo) y cargarla después, por ejemplo en otro dispositivo o si borras los datos de Safari. Cada vez que se amplía la lista de palabras en el repositorio, la web se actualiza sola al abrirla con conexión, sin perder lo aprendido.

Para que la web se publique, en el repositorio tiene que estar activado **Settings → Pages → Build and deployment → Source: GitHub Actions** (solo una vez). Cada cambio en `main` la vuelve a publicar.

En el ordenador (Ubuntu, Windows o Mac) se puede usar igual desde el navegador; las teclas 1, 2 y 3 eligen la frase e Intro pasa a la siguiente.

## Instalarla en tu iPhone gratis (app nativa, necesita Mac)

Necesitas **un Mac con Xcode 16 o posterior** y tu **Apple ID normal**. No hace falta pagar la cuenta de desarrollador.

1. Instala **Xcode** desde la App Store del Mac y ábrelo una vez para que termine de instalarse.
2. Descarga este repositorio: botón verde **Code → Download ZIP** en GitHub (y descomprímelo), o `git clone https://github.com/alvarogonzgaleano/intensivo_aleman.git`.
3. Abre `IntensivoAleman.xcodeproj` con doble clic.
4. En Xcode: **Xcode → Settings → Accounts → +** y entra con tu Apple ID.
5. En el panel izquierdo pulsa el proyecto **IntensivoAleman** → target **IntensivoAleman** → pestaña **Signing & Capabilities** → en **Team** elige *Tu nombre (Personal Team)*.
   - Si Xcode dice que el *Bundle Identifier* no está disponible, cámbialo por algo único, por ejemplo `com.tunombre.intensivoaleman`.
6. Conecta el iPhone al Mac con el cable y desbloquéalo. Si pregunta, pulsa **Confiar en este ordenador**.
7. En el iPhone activa el **modo desarrollador**: *Ajustes → Privacidad y seguridad → Modo de desarrollador* → activar y reiniciar. (Si no aparece la opción, aparece tras el primer intento de instalar desde Xcode.)
8. En Xcode, arriba, elige tu iPhone como destino y pulsa **▶ (Run)**.
9. La primera vez, el iPhone no dejará abrir la app hasta que confíes en ti mismo: *Ajustes → General → VPN y gestión de dispositivos* → tu Apple ID → **Confiar**.

Límites de la cuenta gratuita:

- La app **caduca a los 7 días**. Cuando deje de abrirse, conecta el iPhone y vuelve a pulsar ▶ en Xcode. **Tu progreso no se pierde** al reinstalar por encima.
- Máximo 3 apps instaladas así a la vez.
- Con la cuenta de pago de Apple (99 $/año) dura un año y se puede instalar con TestFlight sin cable.

También puedes probarla sin iPhone: elige un simulador (por ejemplo *iPhone 16*) en lugar de tu dispositivo y pulsa ▶.

## La lista de palabras

La app lee [`IntensivoAleman/Resources/words.json`](IntensivoAleman/Resources/words.json). Trae **la lista completa de 10.118 palabras** (3.451 familias, repartidas en 56 días), ordenadas por frecuencia, tema y raíz. Si la lista se corrige en `data/words.json`, para actualizar la app copia ese archivo encima de `IntensivoAleman/Resources/words.json` y vuelve a pulsar ▶. Tu progreso se conserva.

Formato:

```json
{
  "version": 1,
  "words": [
    {
      "id": "anrufen",
      "word": "anrufen",
      "article": null,
      "plural": null,
      "pos": "verb",
      "definition_en": "to call (on the phone)",
      "emoji": "📞",
      "sentence_de": "Ich rufe dich morgen an.",
      "highlight": ["rufe", "an"],
      "translations_en": ["I'll call you tomorrow."],
      "root": "ruf",
      "theme": "Comunicación",
      "day": 1
    }
  ]
}
```

- El **orden del array es el orden de estudio**.
- `highlight` son las formas exactas de la palabra tal como aparecen en la frase (para la negrita). Los verbos separables llevan varias.
- `root` se usa para que los distractores no sean de la misma familia.
- Opcionales: `article`, `plural`, `pos`, `emoji`, `rank`, `day`, `family_rank`, `theme`.
- Para la pantalla de uso (opcionales): `usage_en` (explicación en inglés de cómo se usa) y `examples` (`[{"de": "...", "en": "..."}]`).

## Para desarrolladores

```
IntensivoAleman/            código de la app (SwiftUI, iOS 17+)
  Core/                     lógica sin interfaz: cola, tarjetas, guardado
  Views/                    pantallas
  Resources/words.json      la lista de palabras
Tests/FlashcardCoreTests/   tests de la lógica
Package.swift               para ejecutar esos tests con `swift test` (Mac o Linux)
web/                        versión web (PWA): misma lógica en web/core.js
  tests/                    tests de la lógica web (`cd web && npm test`)
  build.sh                  prepara la web con la lista de palabras en _site/
```

`swift test` ejecuta los tests de la lógica. GitHub Actions ejecuta esos tests y además compila la app para el simulador en cada pull request.

## Licencia

[MIT](LICENSE).
