# Censo - Gestión de Energía v2.1.0
## Corrección de exportación PDF y compartir expedientes

### Problemas identificados en v2.0.0
- La descarga utilizaba `jsPDF.doc.save()`, un mecanismo de descarga de navegador que puede no funcionar de forma fiable dentro del WebView Android.
- El botón de compartir abría WhatsApp con `window.open()`, que puede ser bloqueado por el WebView y no adjuntaba el expediente PDF.

### Cambios realizados
- Se genera el PDF con una única función (`buildExpedientePDF`) reutilizable por guardar y compartir.
- En Android, el PDF se convierte a Base64 y se escribe en el directorio temporal privado de la aplicación mediante `@capacitor/filesystem`.
- Se abre el selector nativo de Android mediante `@capacitor/share`, adjuntando el archivo en `files: [fileUri]`.
- El botón de compartir ahora adjunta el PDF completo y agrega un resumen textual del expediente.
- En navegador web se mantiene la descarga mediante Blob y enlace temporal; para compartir se utiliza Web Share API cuando está disponible y WhatsApp como alternativa.
- Se agregaron validaciones para expedientes sin campos opcionales y tratamiento de cancelación/errores de compartir.
- Se ajustó la inserción de fotografías al PDF para distinguir PNG y JPEG.
- Se actualizaron las etiquetas de los botones para indicar que en Android se abre el selector de guardar/compartir.
- Versión del proyecto actualizada a 2.1.0.

### Dependencias
`@capacitor/filesystem` y `@capacitor/share` ya estaban declaradas en `package.json` de la versión 2.0.0; no se requiere añadir dependencias nuevas.

### Verificación realizada
- `node --check www/app.js`: correcto (sin errores de sintaxis).
- Revisión de que las dos acciones usan `Filesystem.writeFile` y `Share.share` con el archivo adjunto.
- No se pudo ejecutar `npm run build` en este entorno porque la instalación de paquetes agotó el tiempo de espera de red.
- No se ha probado en un teléfono Android real. La compilación de GitHub Actions y la prueba en dispositivo siguen siendo necesarias.

### Comportamiento esperado en Android
Al pulsar **Guardar / compartir PDF** o **Compartir expediente PDF**, Android abre el selector nativo. El usuario elige una aplicación de destino o una opción disponible para guardar el PDF (por ejemplo, Files/Drive, según las aplicaciones instaladas). La aplicación no intenta forzar una descarga desde el navegador integrado.
