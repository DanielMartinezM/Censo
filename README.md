# Censo - Gestión de Energía

Aplicación Android para censos de carga eléctrica, mediciones por pinza amperimétrica e historial de expedientes.

## Versión
2.2.0

## Compilación en GitHub Actions
El flujo de trabajo `.github/workflows/build-apk.yml` instala las dependencias, ejecuta `npm run build`, sincroniza Capacitor y compila el APK Debug.

## Exportación y compartir expedientes
En Android se utiliza el sistema nativo de Capacitor Filesystem + Share: el PDF se prepara en el caché privado de la aplicación y se adjunta al selector nativo para guardar o compartir. En navegador web se utiliza descarga Blob y Web Share API cuando está disponible.

Consulta `REVISION-PDF-COMPARTIR-v2.2.0.md` para los cambios y límites de verificación.

## Evidencia fotográfica de planillas físicas
El expediente permite tomar fotografías directamente con la cámara o seleccionarlas de la galería, hasta un máximo de tres. Al guardar la tercera imagen, la aplicación crea automáticamente un PDF de tres páginas y lo almacena en el directorio privado persistente de la aplicación (`Directory.Data`). El PDF queda asociado al expediente y puede compartirse desde su ficha.
