## Leído 0.1.0-beta.1

[Probar la demo](https://leido.pabsalme.com/demo/?lang=es) · [Guía en español](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.1/docs/inicio.md) · [English guide](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.1/docs/getting-started.md)

### Español

Leído registra tu progreso en Kindle en tu propio ordenador. Descubre tus rachas, ritmo y tiempo de lectura, explora tarjetas SVG y prueba el widget con cinco libros de ejemplo.

Descarga el archivo para tu plataforma y extrae toda la carpeta. Abre `Leido.command` en macOS, `Leido.cmd` en Windows o `./Leido.sh` en Linux. Node.js viene incluido. Deja la ventana abierta para seguir registrando tu progreso. Los archivos de inicio de esta beta no llevan firma de desarrollador.

Usa el enlace de configuración local. Inicia sesión en Amazon y guarda en privado la dirección que te devuelve. Las lecturas son locales por defecto. El panel público de ejemplo nunca pide credenciales.

### English

Leído tracks Kindle progress on your own computer. See your streaks, pace and estimated reading time, share SVG cards or try the [interactive widget](https://leido.pabsalme.com/demo/?lang=en#widget) with five sample books.

Download and extract your platform archive. Open the launcher and keep it running. Node.js is bundled. The beta launchers are unsigned. Use the source guide if your system blocks them.

| System | Download | Launch |
| --- | --- | --- |
| Mac with Apple silicon | `macos-arm64.zip` | `Leido.command` |
| Mac with Intel | `macos-x64.zip` | `Leido.command` |
| Windows | `windows-x64.zip` or `windows-arm64.zip` | `Leido.cmd` |
| Linux with glibc | `linux-x64.tar.gz` or `linux-arm64.tar.gz` | `./Leido.sh` |
| Docker | `docker-amd64.tar.gz` or `docker-arm64.tar.gz` | [Load the image](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.1/docs/getting-started.md#docker) |

Use `SHA256SUMS` to check the files. Your data stays in a local profile. Keep the setup link, Amazon return address and data folder private. Sharing and third-party cover searches are opt-in.

**Límites de la beta / Beta limits**

- El seguimiento solo funciona mientras Leído está abierto. Los tiempos se estiman a partir de posiciones sincronizadas. La integración usa interfaces privadas y se ha probado con una cuenta real de Amazon.es. Las demás tiendas son experimentales.
- Tracking runs while Leído is open. Timing is estimated from synced positions. The integration uses private interfaces and has been tried with one real Amazon.es account. Other stores are experimental.
- [Privacidad y seguridad / Privacy and security](https://github.com/pablosalme/leido-app/blob/v0.1.0-beta.1/SECURITY.md) · [Sugerencias / Feedback](https://github.com/pablosalme/leido-app/issues)
