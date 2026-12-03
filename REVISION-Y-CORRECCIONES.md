# Revisión técnica – Censo Gestión de Energía

## Correcciones aplicadas

1. Se corrigió el error de sintaxis en el catálogo: `Televisor LED 42""` ahora es `Televisor LED 42 pulgadas`.
2. Se corrigió la validación del número de aviso: ahora exige 12 dígitos cuando no está marcado «Sin aviso».
3. Se eliminó el resultado biométrico ficticio. Si WebAuthn/biometría no está disponible, la aplicación ya no informa que la huella quedó activada ni permite una verificación simulada.

## Verificaciones realizadas

- El bloque JavaScript principal supera `node --check` después de las correcciones.
- Se verificaron las llamadas de los manejadores `onclick`: no se encontraron funciones inexistentes.
- No se encontraron identificadores HTML duplicados.

## Pendientes que requieren trabajo adicional

- La biometría actual no es una integración nativa Android. Para usar el sensor de huella del teléfono de forma fiable se debe integrar un plugin nativo compatible con Capacitor y probarlo en un dispositivo real.
- El PIN se almacena actualmente en `localStorage` como texto. Para protegerlo correctamente debe migrarse a almacenamiento seguro y guardar un hash apropiado.
- El PIN actual se usa para el modo administrador; el código no presenta una pantalla de bloqueo de la aplicación en cada nuevo inicio. Esa función debe añadirse si se desea proteger todo el acceso a la app.
- Los scripts de jsPDF se cargan desde CDN, por lo que la exportación PDF puede depender de Internet. Conviene empaquetar esas bibliotecas localmente.
- El ZIP fuente no incluye una carpeta `android` ni código nativo: GitHub Actions la genera durante la compilación.

## Compilación

El proyecto conserva su flujo actual de GitHub Actions. Al subir estos archivos al repositorio y ejecutar el workflow, se generará el APK de depuración como antes.
