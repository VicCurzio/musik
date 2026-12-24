# Changelog

Todos los cambios de Musik, contados para quien la usa.
Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/);
las versiones siguen [SemVer](https://semver.org/lang/es/).

Lo que está en `Sin publicar` se muestra recién cuando se corre `npm run release`.

## [Sin publicar]

### Agregado

- En Ajustes se pueden apagar los atajos de teclado.
- Con el foco en la barra de la canción, Inicio, Fin, Re Pág y Av Pág también la mueven.
- Si tu dispositivo pide menos movimiento, la app deja de animarse.

### Arreglado

- Los textos más tenues se leen mejor, sobre todo en el tema claro.
- Después de importar archivos WMA, la app libera la memoria que usó para convertirlos.

## [1.6.0] - 2026-12-23

### Agregado

- Si el navegador puede borrar tu música cuando falta espacio, la app te avisa una vez al importar.
- El buscador también filtra tus listas y las automáticas.
- Se puede usar todo con el teclado: importar, elegir canciones, armar listas y moverse entre pantallas, con el foco siempre a la vista.

### Cambiado

- La biblioteca se guarda siempre: se fue el interruptor "Recordar biblioteca", que al apagarlo escondía las canciones ya guardadas. Si lo tenías apagado, vuelven a aparecer.
- En iPhone, la app aclara que conviene instalarla antes de importar música.

### Arreglado

- Si se corta una importación, quedan guardadas las canciones que ya se procesaron. Antes se perdían todas.
- Si no se puede abrir la biblioteca, la app lo dice y deja reintentar, en vez de mostrarla vacía.
- Al recuperar un respaldo, las listas encuentran sus canciones aunque las importes de otra forma (sueltas o por carpeta).
- Importar los mismos archivos sueltos y por carpeta ya no los duplica.
- Buscar un artista, álbum, género o carpeta que no existe dice que no hay resultados.
- La barra espaciadora aprieta el botón elegido con Tab en vez de pausar la música, y los atajos no actúan con un menú abierto.
- Volver atrás durante una importación ya no esconde el progreso.
- El reproductor vacío tiene un botón para ir a la biblioteca.
- Los avisos largos se leen completos en el teléfono.

## [1.5.0] - 2026-12-23

### Agregado

- Botón "Agregar canciones" dentro de cada lista: se eligen varias de una vez, con buscador, en lugar de ir una por una desde el menú.
- Dentro de una lista propia, cada canción se puede arrastrar a otro lugar desde las dos rayitas de la izquierda. Si la lista está sonando, lo que sigue respeta el orden nuevo.

### Cambiado

- Al crear una lista se entra directo en ella, para empezar a llenarla.
- Antes de vaciar la biblioteca, la app avisa que también se pierden los favoritos y el contenido de las listas.

### Arreglado

- La canción que está sonando ya no se ve oscurecida en la lista, y se puede abrir su menú o arrastrarla.
- Los archivos WMA vuelven a importarse: la conversión fallaba siempre. La primera vez necesita conexión para bajar el conversor.
- Si un archivo no se puede reproducir, la app avisa y sigue con la próxima canción en vez de quedarse en silencio.
- El temporizador "Al terminar la canción" se detiene justo ahí, aunque se cambie de canción a mano o esté activado repetir.
- Al buscar una carpeta, un género o un álbum y entrar, se ven todas sus canciones. Antes podía aparecer vacío.
- El ecualizador también se aplica a la canción que queda lista al reabrir la app.
- El volumen parejo se termina de calcular aunque se cierre la app apenas se importa la música.
- Desplazar la pantalla tocando la carátula ya no puede cambiar de canción.
- Importar un respaldo incompleto dejaba inutilizable la pantalla de Ajustes.
- Las letras de archivos `.lrc` viejos muestran bien los acentos.
- Después de una canción puesta con "Reproducir a continuación", la música vuelve al punto de la lista donde estaba. Antes podía detenerse o saltearse canciones.
- Al eliminar la canción que está sonando, sigue la próxima de la lista y no otra cualquiera.
- Si falla una importación, por ejemplo por falta de espacio, la app avisa en vez de quedarse trabada en la pantalla de carga.
- Al reproducir una canción desde el menú de una lista, seguía con cualquier otra de la biblioteca. Ahora sigue con la lista.
- Al cerrar y volver a abrir la app, se olvidaba de la lista que estaba sonando y seguía con otras canciones. Ahora continúa donde estaba.
- Con el modo aleatorio activado, una lista podía terminar antes de haber pasado por todas sus canciones.

## [1.4.0] - 2026-10-03

### Agregado

- Nueve canciones de ejemplo para probar la app sin tener archivos propios: tres álbumes con sus carátulas, repartidos en carpetas, con una lista y un par de favoritos ya armados. No se descarga nada, se crean en el momento en tu navegador.
- En la computadora Musik ahora se ve como un teléfono en el centro de la pantalla, con una ficha al costado que cuenta qué es y los atajos de teclado.

### Cambiado

- La pantalla de biblioteca vacía arranca ofreciendo las canciones de ejemplo, en vez de esconderlas debajo del texto para importar.
- Se puede hacer zoom con los dedos: antes estaba bloqueado.
- La app dejó de pedirle la tipografía a un servidor externo. Ahora usa la del sistema, así de verdad no habla con nadie.

## [1.3.0] - 2026-08-07

### Agregado

- Volumen parejo entre canciones: Musik mide cada tema al importarlo y compensa las diferencias, así no hay que estar tocando el volumen.
- Letras sincronizadas: si al lado del MP3 hay un archivo `.lrc`, la letra aparece en el reproductor y sigue la canción.
- Carátulas desde la carpeta: si el archivo no trae imagen, se usa la `cover.jpg` o `folder.jpg` que esté junto a las canciones.
- Pestaña Géneros y listas automáticas: más escuchadas, escuchadas hace poco, nunca escuchadas, agregadas este mes y posibles duplicadas.
- Los álbumes se ordenan por número de pista, como fueron pensados, en vez de alfabéticamente.
- "Abrir con Musik" desde el explorador de archivos del teléfono, y compartir canciones a Musik desde otras apps.
- Botón para compartir la canción que está sonando.
- Se retoma la posición en canciones largas (audiolibros y podcasts), no solo en la última que sonó.
- Accesos directos al mantener apretado el ícono: Favoritos y Seguir escuchando.
- Atajos de teclado en la computadora: espacio para pausar, flechas para cambiar y buscar.
- Modo de controles grandes, para usar sin mirar.
- Esta pantalla de novedades: cada actualización cuenta qué cambió.

## [1.2.0] - 2026-08-06

### Agregado

- Eliminar canciones de a una (antes solo se podía vaciar toda la biblioteca).
- Favoritos, con su propia pestaña.
- Temporizador para dormir: la música se apaga sola.
- Cola de reproducción visible, con "reproducir a continuación" y reordenar.
- La app retoma donde había quedado al volver a abrirla.
- Preajustes de ecualizador: Plano, Graves, Voz, Rock, Pop y Noche.
- Tema claro, oscuro o automático, y cinco colores a elección.
- Velocidad de reproducción de 0.75x a 2x.
- Respaldo de listas y favoritos en un archivo, para no perderlos.
- Editar título, artista y álbum de una canción.
- Listas: renombrar, quitar canciones y cambiarles el orden.
- Ordenar la biblioteca por título, artista, álbum o fecha.
- Búsqueda sin acentos y también por álbum.
- Deslizar la carátula para cambiar de canción.

### Cambiado

- La biblioteca ya no pierde el scroll cada vez que se toca play.
- Importar carpetas grandes ya no traba la app.
- El botón atrás del teléfono sale de una carpeta o lista en vez de cerrar la app.
- Los avisos y confirmaciones usan el diseño de la app en lugar de los del navegador.

### Arreglado

- El ecualizador ahora se aplica al instante al activarlo, sin cambiar de canción.
- El sistema ya no puede borrar la biblioteca guardada cuando falta espacio.
- Los títulos con símbolos raros se muestran bien.
- Dos archivos distintos con el mismo nombre dejan de pisarse.

## [1.1.0] - 2026-08-06

### Agregado

- Canciones de ejemplo para probar el reproductor sin importar música propia.

## [1.0.0] - 2026-08-05

### Agregado

- Reproductor de música local: MP3, WAV, FLAC y WMA.
- Biblioteca guardada en el teléfono, sin volver a importar cada vez.
- Carpetas, listas de reproducción y ecualizador de 5 bandas.
- Controles en la pantalla de bloqueo.
- Instalable como app, sin anuncios y sin conexión.
