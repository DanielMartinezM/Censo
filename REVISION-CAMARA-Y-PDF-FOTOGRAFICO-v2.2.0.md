# Revisión y cambios — Censo Gestión de Energía 2.2.0

## Problema observado
La sección de planillas físicas utilizaba un `<input type="file">` que ofrecía principalmente la selección desde la galería y no una experiencia guiada de captura secuencial con la cámara.

## Cambios realizados
- Se importa `Camera`, `CameraResultType` y `CameraSource` desde `@capacitor/camera` (la dependencia ya estaba declarada en `package.json`).
- Se agregan acciones separadas para **Tomar foto** y **Elegir de galería**.
- Cada acción añade una fotografía al expediente activo, con un máximo de tres y en el orden de captura.
- La captura solicita una imagen JPEG reducida (calidad 72, ancho máximo 1600 y alto máximo 2000) para moderar el consumo de almacenamiento.
- Al completar la tercera fotografía se genera automáticamente un PDF A4 de tres páginas, una por fotografía, con el identificador del expediente y el titular.
- En Android, el PDF se guarda en el almacenamiento privado persistente de la aplicación (`Directory.Data`) y el expediente conserva su ruta, nombre y fecha de generación.
- Se añade una acción para compartir el PDF fotográfico desde la ficha del expediente y otra para reintentar su generación si el guardado falla.
- Si se elimina una fotografía, se elimina la referencia al PDF anterior; el PDF se vuelve a crear cuando el expediente vuelve a tener tres imágenes.
- Se conserva un manejador compatible con la selección de archivos de versiones anteriores.

## Dependencias y Android
`@capacitor/camera` ya estaba presente en las dependencias de la versión 2.1.0 y la configuración de Capacitor ya contenía el bloque `Camera`. El código usa el flujo de permisos de Camera Plugin; Android solicitará el permiso de cámara cuando corresponda.

## Verificaciones realizadas
- Revisión del flujo existente de fotos, expediente, PDF y compartir.
- `node --check` sobre el archivo JavaScript como módulo ES: sin errores de sintaxis.
- Confirmado que el paquete declara `@capacitor/camera`.

## Pendiente de verificación en dispositivo
No se pudo completar `npm install` en este entorno por tiempo de espera de red; por tanto, no se afirma una compilación APK ni una prueba física. La cámara, el selector de fotos, la escritura en `Directory.Data` y el selector de compartir deben probarse en Android tras ejecutar GitHub Actions.

## Nota de persistencia
Las tres imágenes siguen guardándose como datos de imagen dentro del registro local del expediente, siguiendo el mecanismo de almacenamiento existente en esta versión. Se comprime la captura para reducir el tamaño. La migración integral de expedientes y evidencias a SQLite/almacenamiento de archivos administrado sigue siendo una mejora pendiente para una futura versión.
