# GoGoethe

App web para aprender alemán. Uso personal, sin ánimo de lucro. Se usa en el ordenador y en el móvil:

**https://alvarogonzgaleano.github.io/intensivo_aleman/**

En el móvil tiene **Vocabulary** (10.202 palabras ordenadas por frecuencia y agrupadas por familias, 84 de ellas propias del alemán estándar de Suiza), **Verbs** y **Articles**; en el ordenador, además, **Syntax**, **Theory** y **Speaking**.

## Instalarla

- **iPhone:** abre el enlace en Safari, pulsa **Compartir** → **Añadir a pantalla de inicio**.
- **Ordenador:** úsala en el navegador o, en Chrome y Edge, pulsa el icono de instalar de la barra de direcciones.

Después de la primera vez funciona sin conexión. Las versiones nuevas se descargan solas y se ven la siguiente vez que se abre.

## Cómo funciona Vocabulary

Ves una palabra en inglés y eliges, entre tres oraciones alemanas, la que la contiene. En el ordenador, si aciertas un sustantivo, escribes además su artículo y su plural; si te equivocas ahí, la tarjeta cuenta como fallo. La ß se puede escribir como ss; ä, ö y ü tienen que estar bien. Al responder se oye la oración y todas las palabras alemanas se pueden pulsar para abrir su página.

**La cola.** Es una cola de prioridad: sale la palabra de menor `space` y, si hay empate, la de menor id. El id es su puesto en la lista (1, 2, 3…) y también su `space` inicial. Al contestar:

| Respuesta | `space` |
|---|---|
| Fallo | 1, y los aciertos seguidos (`i`) vuelven a 0 |
| Acierto | `primero + 3 · i²`: se suman 3, 12, 27, 48, 75… al menor `space` de las demás. Si pasa del mayor, es `último + 1` |

**El audio.** Las oraciones y los ejemplos están grabados en `data/audio` con la voz alemana libre [Thorsten](https://github.com/thorstenMueller/Thorsten-Voice) (CC0), así que suenan igual en todos los aparatos. `tools/build_audio.py` graba las que falten al cambiar las palabras, los verbos o los temas. Sin conexión, y en los textos sin grabar, lee la voz alemana del aparato, si tiene.

**Las cifras.** Al pulsar «Hoy 12 de 50» se ven las tarjetas y las palabras nuevas de hoy, cuántas palabras se han visto del total y los últimos 7 días.

En el ordenador, las teclas 1, 2 y 3 eligen la oración e Intro pasa a la siguiente.

## Cómo funciona Verbs

Cada ficha es un verbo en un tiempo y se escriben todas sus personas. Hay 1.851 verbos (1.200 regulares y 651 irregulares), ordenados de A1 a C1 y, dentro de cada nivel, por frecuencia. En **Tiempos activos** se eligen los tiempos que se practican, de los 44 que hay: indicativo, Konjunktiv I y II, imperativo, infinitivos y participios, Vorgangspassiv y Zustandspassiv.

- La primera vez y después de un fallo, la conjugación se ve 5 segundos antes de escribirla.
- Si hay algún error, la ficha cuenta como fallo y se reescriben las formas falladas antes de seguir.
- Se aceptan todas las variantes correctas (*stünde / stände*, *habe gestanden / bin gestanden*) y ss en lugar de ß.
- La cola sigue la misma regla que Vocabulary. Al activar un tiempo, sus fichas entran a la altura de la que toca en ese momento y se van alternando con las demás.

## Cómo funciona Articles

Se pega el enlace de un artículo alemán, o su texto, se comprueba que está completo y Claude crea 8 preguntas de comprensión del nivel elegido, de A2 a C1. Mientras tanto se puede ir leyendo. Las preguntas y las explicaciones están en alemán, y en todo el texto se pueden pulsar las palabras de la lista. Al contestar se marca en el artículo la frase que da la respuesta. Hay un banco de revistas gratuitas por temas.

- **Coste.** Las preguntas usan Claude Sonnet 5.6 y se pagan con una clave propia de [Claude Console](https://platform.claude.com/settings/keys), unos 0,05 $ por artículo. La clave se guarda solo en cada aparato: no se sincroniza ni va en la copia de seguridad. La app calcula el gasto del mes de ese aparato y deja de llamar a Claude antes de pasar el límite que se ponga.
- **Comprobación.** La app descarta las preguntas cuya cita no está en el artículo o que tienen opciones repetidas, y las pide otra vez una sola vez.
- **Artículos largos.** Los que pasan de 4.000 palabras se dividen en partes.
- **Repetir** un test o solo sus fallos es gratis y no cambia los aciertos de Progreso. Articles no toca las colas de Vocabulary ni de Verbs.

Los artículos y sus respuestas se guardan en el aparato y en la nube, donde solo los ve su usuario.

**Banco común.** Los artículos con enlace y sus preguntas, sin las respuestas, los pueden usar gratis los demás usuarios del mismo proyecto de Supabase; un texto pegado solo se comparte si se pide. Al pegar un enlace que ya está guardado, la app lo ofrece antes de gastar nada. Borrar un artículo propio, o todo el progreso, no lo quita del banco: lo retira quien lo compartió, desde el artículo. Es para uso personal, así que los registros de Supabase tienen que seguir cerrados.

## Cómo funciona Speaking

Está en el ordenador. Se oye una de las oraciones de Vocabulary, se repite en voz alta y se marcan las palabras que el navegador no ha reconocido. Se puede repetir hasta que salga entera, que cuenta como acierto; si se pasa a la siguiente sin conseguirlo, cuenta como fallo y vuelve unas frases después. Tiene su propio orden y no cambia las colas de Vocabulary ni de Verbs.

El reconocimiento es el del navegador, gratis y sin IA de pago. Funciona en Google Chrome y Safari; Firefox no lo tiene, y Chromium, Brave y otros parecidos no suelen traerlo aunque digan que sí. La app sigue escuchando hasta que sale la frase, hay un silencio después de hablar o se pulsa el botón. Según el navegador, la voz se envía a su servicio en internet para pasarla a texto. Tiende a adivinar lo que se quería decir: detecta palabras que no se entienden, pero no pule el acento.

## Progreso y sincronización

El progreso se guarda en el aparato después de cada respuesta. Con un usuario de Supabase se sincroniza además con los otros aparatos: de cada palabra vale el repaso más reciente, y lo practicado antes de entrar se conserva. En Ajustes se puede guardar una copia en un archivo; al cargarla se suma al progreso actual. Con la sesión cerrada, borrar el progreso vacía solo ese aparato; con la sesión abierta borra también la nube y los demás aparatos.

Para conectar un proyecto de Supabase:

1. Ejecuta [`supabase/schema.sql`](supabase/schema.sql) en el **SQL Editor**.
2. En **Authentication**, desactiva los registros nuevos y crea a mano los usuarios, ya confirmados.
3. Pon la URL y la clave *publishable* en [`web/config.js`](web/config.js). La clave secreta no se usa y no debe estar en el repositorio.

4. Para abrir enlaces en Articles, crea en **Edge Functions** una función llamada `fetch-article` con el contenido de [`supabase/functions/fetch-article/index.js`](supabase/functions/fetch-article/index.js) y desactiva **Verify JWT** en sus ajustes: la función ya comprueba por su cuenta que hay una sesión abierta. Sin ella, Articles funciona pegando el texto.

Sin URL ni clave la app funciona igual, pero sin usuarios.

## Para desarrolladores

```
web/            la app (JavaScript sin dependencias ni compilación)
  core.js       cola, fusión, tarjetas y textos, sin interfaz
  store.js      progreso guardado en el aparato
  sync.js       usuarios y sincronización
  app.js        pantallas
  verbs.js      tiempos, conjugación y cola de Verbs, sin interfaz
  verbs-ui.js   pantallas de Verbs
  articles.js   revistas, texto y citas de Articles, sin interfaz
  articles-ai.js  preguntas con Claude y límite de gasto
  articles-bank.js  banco común de artículos y tests
  articles-extract.js  saca el artículo de una página web
  articles-store.js  artículos guardados y sincronizados
  articles-ui.js  pantallas de Articles
  speaking.js   frases y comparación con lo que se ha oído, sin interfaz
  speaking-ui.js  pantalla de Speaking
  build.sh      prepara la web en _site/
data/           lista de palabras (formato y edición en data/README.md)
tools/          generan data/words.json, data/forms.json y data/verbs.json
supabase/       tablas, permisos, sincronización y la función que lee los enlaces de Articles
IntensivoAleman/, Tests/   app nativa de iOS anterior, sustituida por la web
```

`cd web && npm test` ejecuta las pruebas. Para verla en local: `web/build.sh && python3 -m http.server -d _site`.

Cada cambio en `main` se publica en GitHub Pages (`.github/workflows/pages.yml`).

## Licencia

Código [MIT](LICENSE). Los datos de `data/` y `tools/cache/`, CC BY-SA 4.0 (ver [`data/README.md`](data/README.md)).
