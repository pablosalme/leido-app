# Primeros pasos con Leído

[Probar con libros de ejemplo](https://leido.pabsalme.com/demo/?lang=es) · [Descargar](https://leido.pabsalme.com/?lang=es#install) · [English](getting-started.md)

Leído registra tu progreso de Kindle mientras se ejecuta en tu ordenador. La web pública tiene una demo con cinco lecturas ficticias. Para seguir tu propia biblioteca necesitas abrir tu copia local. Solo esa copia debe recibir la dirección que te devuelve Amazon.

## 1. Elige la descarga

1. En [Descargar Leído](https://leido.pabsalme.com/?lang=es#install), abre el apartado de tu sistema.
2. Descarga y extrae **toda la carpeta**. Incluye Node.js. Puedes comparar el SHA-256 del archivo con `SHA256SUMS` en la versión de GitHub.
3. Abre el archivo de la tabla. La ventana que aparece ejecuta Leído. Déjala abierta.

| Sistema | Descarga | Inicio | Carpeta de datos |
| --- | --- | --- | --- |
| macOS | Apple Silicon para chips M, Intel para los anteriores | `Leido.command` | `~/Library/Application Support/Leido` |
| Windows | x64 en la mayoría de los PC, ARM64 en equipos con Windows en ARM | `Leido.cmd` | `%LOCALAPPDATA%\Leido` |
| Linux con glibc | x64 para Intel o AMD, ARM64 para equipos ARM de 64 bits | `./Leido.sh` en la terminal | `$XDG_DATA_HOME/leido` o `~/.local/share/leido` |

Los archivos de inicio de la beta no llevan firma de desarrollador. Si tu sistema los bloquea, mantén activas las protecciones y usa la opción con Node.js de abajo. No instalan un servicio permanente.

## 2. Conecta tu Kindle

1. Abre el enlace local que aparece en la ventana si el navegador no se abre solo. Empieza por `http://localhost:8787/setup#code=`. Guárdalo en privado.
2. Selecciona la tienda donde compras libros, por ejemplo Amazon.es, y comprueba la zona horaria. La tienda depende de tu cuenta.
3. Inicia sesión **en la página de Amazon**. Si pide verificación, complétala ahí. Leído nunca te pedirá la contraseña ni el código de doble factor.
4. Puede aparecer una página de Amazon que dice que no se ha encontrado. Copia la dirección completa de la barra del navegador, pégala en la configuración local de Leído y termina la conexión. Esa dirección contiene una autorización temporal. Evita compartirla, incluso en capturas.
5. Vuelve a [tu panel local](http://localhost:8787/). La primera consulta puede tardar varios minutos. A partir de ahí basta con leer y dejar que Kindle sincronice.

La beta utiliza interfaces privadas de Amazon y se ha probado con una cuenta real de Amazon.es. Las demás tiendas son experimentales. Revisa las condiciones de tu cuenta antes de conectarla. Puedes eliminar el dispositivo `leido` en la gestión de dispositivos de Amazon.

## 3. Qué esperar

- Deja la ventana abierta mientras quieras registrar tus lecturas. Pulsa **Ctrl+C** para detener Leído y vuelve a abrir el mismo archivo para reanudarlo. Al actualizar, para la versión anterior y abre la nueva carpeta.
- La primera consulta toma la posición inicial. Si apagas el equipo o lees sin conexión, la siguiente sincronización solo permite conocer el último avance. El tiempo, el ritmo y la fecha de finalización son estimaciones.
- Las compras de Kindle y los documentos enviados mediante Send to Kindle pueden sincronizarse. El porcentaje de los documentos es aproximado. Los archivos copiados únicamente por USB no aparecen.
- Si Amazon solicita una comprobación, Leído pausa las consultas. Complétala en Amazon. Introduce el código de reintento de la ventana de Leído en el panel local o ejecuta el comando `poll` indicado abajo. Nunca escribas un código de Amazon en el panel. Si pide esperar, Leído respeta el plazo aunque lo reinicies. Si la sesión ha caducado, vuelve a abrir Leído y sigue el enlace de configuración.
- Para recuperar sesiones anteriores puedes solicitar tus datos de Kindle a Amazon, descomprimirlos e importar la carpeta con `import "ruta de la carpeta"`. Usa solo exportaciones de tu propia cuenta. Puedes repetir la importación sin duplicar sesiones.

## 4. Compartir lo que lees

Abre **Compartir** en tu panel o [pruébalo con datos ficticios](https://leido.pabsalme.com/demo/?lang=es#share). Elige una de las once tarjetas y comprueba la vista previa. Cada tarjeta incluye información diferente.

- **GitHub.** Pulsa **Descargar PNG**, guarda el archivo junto al README de tu perfil y pega la línea de **Copiar Markdown**. Sustituye el PNG para actualizarlo. Si has activado el acceso público y abres el panel en tu dominio HTTPS público, el Markdown enlaza la tarjeta SVG que se va actualizando. GitHub puede guardar en caché la versión anterior.
- **X.** Descarga el PNG y adjúntalo a tu publicación. Leído genera la imagen en el navegador. Tú eliges si la subes y quién la ve.
- **Mi web.** En privado puedes usar un PNG con su etiqueta de imagen. Para mostrar la lectura en vivo tienes que publicar tu instalación en una URL HTTPS accesible. Puedes [configurar un widget de ejemplo](https://leido.pabsalme.com/demo/?lang=es#widget) antes de decidirte.

Hacer pública la instalación permite consultar también el resto de tus lecturas visibles y tu actividad. Si quieres compartir solo una tarjeta, usa la imagen fija. El código de la demo siempre usa libros de ejemplo.

## 5. Consultar, desconectar o borrar

En una terminal abierta en la carpeta extraída, añade el comando que quieras al archivo de inicio de tu sistema. Por ejemplo, para volver a intentar la sincronización tras verificar tu identidad, usa `./Leido.command poll` en macOS, `.\Leido.cmd poll` en PowerShell o `./Leido.sh poll` en Linux. En una instalación desde el código usa `node src/cli.ts poll`.

| Comando | Resultado |
| --- | --- |
| `demo` | Abre una biblioteca de ejemplo en memoria sin consultar tu cuenta |
| `probe` | Comprueba qué datos puede consultar Leído en tu tienda |
| `poll` | Comprueba el progreso una vez |
| `logout` | Desconecta la cuenta local y deja de mostrar sus datos. Conserva el historial |
| `delete-history --confirm` | Borra el historial local una vez desconectada la cuenta. Es irreversible |

Antes de cambiar de cuenta, detén Leído y ejecuta `logout`. Elimina también el dispositivo en Amazon si quieres revocar sus credenciales. Para otra persona, elige una carpeta de datos vacía con `LEIDO_DATA_DIR`. Si quieres conservar dos historiales, usa una carpeta distinta para cada cuenta. Guarda una copia privada antes de borrar nada. Si una versión antigua no permite identificar al titular, `login --reuse-history` solo es adecuado cuando sabes que todo el historial es de la misma cuenta.

## Alternativas de instalación

Con Git y [Node.js](https://nodejs.org/) 24 o posterior, ejecuta en una carpeta nueva y privada

```sh
git clone --branch v0.1.0-beta.2 --depth 1 https://github.com/pablosalme/leido-app.git
cd leido-app
npm start
```

Para probar la demo local sin conectar ninguna cuenta, sustituye la última línea por `npm run demo`. Los datos de la instalación desde el código están en `./data`.

Con Docker Compose, sustituye la última línea por `docker compose up`. Abre el enlace local del registro. El volumen `leido-data` conserva la biblioteca al recrear el contenedor. Para un equipo remoto, usa un túnel SSH a su puerto local o el inicio de sesión por terminal de la [guía de Docker](getting-started.md#docker). Evita exponer el puerto al público.

También puedes descargar una [imagen de Docker preparada](https://github.com/pablosalme/leido-app/releases/tag/v0.1.0-beta.2). Elige AMD64 para Intel o AMD y ARM64 para equipos ARM de 64 bits. Este ejemplo usa AMD64.

```sh
docker load -i leido-0.1.0-beta.2-docker-amd64.tar.gz
docker run --name leido --restart unless-stopped -p 127.0.0.1:8787:8787 -v leido-data:/data leido:0.1.0-beta.2
```

## Privacidad

La base de datos incluye credenciales de dispositivo que permiten leer tu biblioteca. Protege esa carpeta y sus copias. Por defecto, solo los programas de tu propio equipo pueden consultar el panel. Las búsquedas de portadas por título en Open Library están desactivadas.

Activar `LEIDO_PUBLIC=1` permite que otras personas con acceso a la dirección consulten tus títulos, actividad y horarios. Puedes guardar una tarjeta SVG como imagen sin publicar tu instalación. Consulta la [configuración](configuration.md) y la [guía de seguridad](../SECURITY.md) antes de compartir.

[Comunicar un problema](https://github.com/pablosalme/leido-app/issues) · [Informar en privado de un problema de seguridad](https://github.com/pablosalme/leido-app/security/advisories/new)

No adjuntes direcciones de acceso, credenciales, tu base de datos, exportaciones de Amazon ni capturas que muestren información personal.
