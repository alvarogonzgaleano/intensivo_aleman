# GoGoethe

App web para aprender alemán. Uso personal, sin ánimo de lucro. Se usa en el ordenador y en el móvil:

**https://alvarogonzgaleano.github.io/intensivo_aleman/**

De momento tiene la modalidad **Vocabulary**: 10.202 palabras ordenadas por frecuencia y agrupadas por familias, 84 de ellas propias del alemán estándar de Suiza.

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

**El audio.** Las oraciones de las tarjetas están grabadas en `data/audio` con la voz alemana libre [Thorsten](https://github.com/thorstenMueller/Thorsten-Voice) (CC0), así que suenan igual en todos los aparatos. `tools/build_audio.py` graba las que falten al cambiar la lista. Sin conexión, y en los textos sin grabar, lee la voz alemana del aparato, si tiene.

**Las cifras.** Al pulsar «Hoy 12 de 50» se ven las tarjetas y las palabras nuevas de hoy, cuántas palabras se han visto del total y los últimos 7 días.

En el ordenador, las teclas 1, 2 y 3 eligen la oración e Intro pasa a la siguiente.

## Progreso y sincronización

El progreso se guarda en el aparato después de cada respuesta. Con un usuario de Supabase se sincroniza además con los otros aparatos: de cada palabra vale el repaso más reciente, y lo practicado antes de entrar se conserva. En Ajustes se puede guardar una copia en un archivo; al cargarla se suma al progreso actual.

Para conectar un proyecto de Supabase:

1. Ejecuta [`supabase/schema.sql`](supabase/schema.sql) en el **SQL Editor**.
2. En **Authentication**, desactiva los registros nuevos y crea a mano los usuarios, ya confirmados.
3. Pon la URL y la clave *publishable* en [`web/config.js`](web/config.js). La clave secreta no se usa y no debe estar en el repositorio.

Sin esos dos valores la app funciona igual, pero sin usuarios.

## Para desarrolladores

```
web/            la app (JavaScript sin dependencias ni compilación)
  core.js       cola, fusión, tarjetas y textos, sin interfaz
  store.js      progreso guardado en el aparato
  sync.js       usuarios y sincronización
  app.js        pantallas
  build.sh      prepara la web en _site/
data/           lista de palabras (formato y edición en data/README.md)
tools/          generan data/words.json y data/forms.json
supabase/       tablas, permisos y función de sincronización
IntensivoAleman/, Tests/   app nativa de iOS anterior, sustituida por la web
```

`cd web && npm test` ejecuta las pruebas. Para verla en local: `web/build.sh && python3 -m http.server -d _site`.

Cada cambio en `main` se publica en GitHub Pages (`.github/workflows/pages.yml`).

## Licencia

Código [MIT](LICENSE). Los datos de `data/` y `tools/cache/`, CC BY-SA 4.0 (ver [`data/README.md`](data/README.md)).
