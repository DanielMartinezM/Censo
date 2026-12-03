# Informe de cambios – Censo Gestión de Energía v2.0.0

## Cambios incluidos

1. **Error fatal JavaScript:** se corrigió la cadena del equipo «Televisor LED 42 pulgadas», que provocaba `SyntaxError` y detenía el script de la aplicación.
2. **Formularios del suscriptor:** se conservaron y verificaron los manejadores globales que usan los botones HTML; «Sin contrato» y «Sin aviso» alternan su estado y la validación exige el número correspondiente cuando no se marca la excepción.
3. **Configuración inicial:** nombre, número de personal de seis dígitos y PIN de cuatro dígitos. El PIN nuevo se deriva con PBKDF2-SHA-256, sal aleatoria y 210.000 iteraciones; los PIN antiguos en texto se migran al primer desbloqueo válido.
4. **Bloqueo de aplicación:** pantalla de desbloqueo al iniciar y al regresar desde segundo plano; admite PIN y botón biométrico cuando se habilitó.
5. **Biometría Android:** se sustituyó WebAuthn del navegador por el plugin nativo de Capacitor. Las credenciales biométricas heredadas o simuladas se desactivan para evitar indicar falsamente que la huella está vinculada.
6. **PDF offline:** jsPDF y AutoTable pasan a instalarse como dependencias y se empaquetan localmente; ya no se dependen de CDN externos.
7. **Respaldo:** se agregaron exportación e importación JSON del catálogo y los expedientes, incluyendo fotos codificadas en los registros.
8. **GitHub Actions:** el flujo ahora ejecuta `npm run build` antes de generar y sincronizar Android.

## Verificaciones realizadas en este entorno

- `node --check www/app.js`: correcto.
- Los 66 manejadores de funciones identificados se exponen a `window` para los atributos `onclick`/`onchange` del HTML.
- No hay referencias a scripts CDN en el HTML.
- No se encontraron IDs HTML duplicados.
- Los dos IDs que no aparecen estáticamente pero son consultados por JS (`meter-photo-input`, `sheet-photo-input`) se crean dinámicamente en la vista de detalle del expediente.

## Pruebas pendientes obligatorias

No fue posible instalar las dependencias npm en este entorno por timeout de acceso al registro, por lo que no se generó ni probó el APK aquí. GitHub Actions debe completar el build y producir el artefacto. La biometría debe validarse en un Android real con huella configurada; no se puede certificar desde el navegador.

Además, la versión actual **todavía no migra todo el almacenamiento de expedientes y fotografías a SQLite ni el hash del PIN a un almacén cifrado Android Keystore**. Se incluyó un respaldo manual JSON como protección frente a pérdida de datos. Esa migración debe ser una fase posterior y requiere pruebas de actualización/migración para no perder expedientes existentes.
