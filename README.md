# Censo - Gestión de Energía (v2.0.0)

Aplicación Capacitor 6 para censo de carga, mediciones por pinza, comparativas e historial de expedientes.

## Cambios principales de esta versión

- Corrige el error de sintaxis que detenía la ejecución del JavaScript.
- Mantiene los formularios de suscriptor y valida explícitamente las opciones «Sin contrato» y «Sin aviso».
- Solicita nombre, número de personal (6 dígitos) y PIN (4 dígitos) durante la primera configuración.
- Guarda el PIN como hash PBKDF2-SHA-256 con sal aleatoria (no conserva el PIN en texto plano). Los perfiles anteriores se migran al primer desbloqueo correcto.
- Bloquea la aplicación al iniciarse y al regresar desde segundo plano; permite PIN y autenticación biométrica nativa cuando Android la ofrece.
- La biometría utiliza el plugin nativo `@capgo/capacitor-native-biometric` compatible con la rama Capacitor 6. No se simula una huella en navegador.
- Incluye bibliotecas PDF dentro del paquete, evitando depender de CDN para generar informes sin Internet.
- Añade exportación e importación de respaldo JSON de expedientes, catálogo y evidencias.

## Compilar en GitHub Actions

1. Suba el contenido del ZIP al repositorio GitHub (raíz del repositorio).
2. Ejecute **Actions → Compilar APK Censo - Gestión de Energía → Run workflow**, o haga push a `main`.
3. Descargue el artefacto `Censo-Gestion-Energia-APK` de la ejecución completada.

El workflow instala dependencias, genera `www/bundle.js`, crea/sincroniza Android y compila `app-debug.apk`.

## Importante sobre seguridad y persistencia

- La biometría debe probarse en un teléfono Android real con huella configurada. La vista previa del navegador no puede verificar el plugin nativo.
- El PIN se almacena como hash con sal en el almacenamiento local de la aplicación; no se guarda como texto legible. Esta versión todavía no ha migrado el conjunto completo de expedientes/fotos a SQLite ni el hash del PIN a un almacén cifrado de Android Keystore.
- Para evitar pérdida de datos, genere respaldos JSON periódicos y guárdelos fuera del teléfono. El respaldo puede contener datos personales y fotografías: protéjalo adecuadamente.
- La aplicación sigue siendo local/offline-first; no sincroniza automáticamente expedientes entre teléfonos.
- Antes de desplegar en producción, probar instalación limpia, actualización desde la versión anterior, PIN incorrecto, biometría cancelada/no disponible, creación de censo, medición, vinculación, PDF, exportación e importación de respaldo.

## Requisitos

- Node.js 20+
- Java 17
- Capacitor 6

```bash
npm install
npm run build
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
```
