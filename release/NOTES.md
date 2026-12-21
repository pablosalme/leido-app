## Leído 0.1.0-beta.2

[Probar la demo](https://leido.pabsalme.com/demo/?lang=es#share) · [Guía en español](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.2/docs/inicio.md) · [English guide](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.2/docs/getting-started.md)

### Español

Enseña lo que lees en el README de tu perfil de GitHub, en X o en tu web. En **Compartir** puedes elegir entre once tarjetas, descargar un PNG y copiar Markdown o HTML. Los archivos PNG se generan en tu navegador. No hace falta publicar la biblioteca para compartir una imagen fija.

La demo permite probar las tarjetas y el widget en otra página con cinco libros de ejemplo. Para mostrar tus lecturas en vivo, abre tu propia instalación pública desde un dominio HTTPS accesible. Cualquier visitante podrá consultar tus lecturas visibles.

Descarga el archivo para tu plataforma y extrae toda la carpeta. Abre `Leido.command` en macOS, `Leido.cmd` en Windows o `./Leido.sh` en Linux. Node.js viene incluido. Deja la ventana abierta para seguir registrando tu progreso. Los archivos de inicio de esta beta no llevan firma de desarrollador.

Usa el enlace de configuración local. Inicia sesión en Amazon y guarda en privado la dirección que te devuelve. Las lecturas son locales por defecto. El panel público de ejemplo nunca pide credenciales.

### English

Show what you read on GitHub, X or your own site. **Share your reading** offers eleven card designs, a PNG download rendered in your browser, Markdown for your profile README and HTML for your site. Your library can stay private when you share a picture.

Try the [interactive widget](https://leido.pabsalme.com/demo/?lang=en#widget) on your own page with five sample books. For live updates, open your public installation at its public HTTPS domain. Visitors can see your visible library and reading activity.

Download and extract your platform archive. Open the launcher and keep it running. Node.js is bundled. The beta launchers are unsigned. Use the source guide if your system blocks them.

| System | Download | Launch |
| --- | --- | --- |
| Mac with Apple silicon | `macos-arm64.zip` | `Leido.command` |
| Mac with Intel | `macos-x64.zip` | `Leido.command` |
| Windows | `windows-x64.zip` or `windows-arm64.zip` | `Leido.cmd` |
| Linux with glibc | `linux-x64.tar.gz` or `linux-arm64.tar.gz` | `./Leido.sh` |
| Docker | `docker-amd64.tar.gz` or `docker-arm64.tar.gz` | [Load the image](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.2/docs/getting-started.md#docker) |

Use `SHA256SUMS` to check the files. Your data stays in a local profile. Keep the setup link, Amazon return address and data folder private. Sharing and third-party cover searches are opt-in.

**Límites de la beta / Beta limits**

- El seguimiento solo funciona mientras Leído está abierto. Los tiempos se estiman a partir de posiciones sincronizadas. La integración usa interfaces privadas y se ha probado con una cuenta real de Amazon.es. Las demás tiendas son experimentales.
- Tracking runs while Leído is open. Timing is estimated from synced positions. The integration uses private interfaces and has been tried with one real Amazon.es account. Other stores are experimental.
- [Privacidad y seguridad / Privacy and security](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.2/SECURITY.md) · [Sugerencias / Feedback](https://github.com/pablosalme/leido-app/issues)
