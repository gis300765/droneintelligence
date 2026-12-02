# Acceso privado en DroneIntelligence

La primera versión agrega la pantalla `/app/espacio.html` con inicio de sesión,
activación y recuperación de contraseña, proyectos por espacio y archivos privados.
La administración inicial de espacios, altas y bajas se realiza en Supabase.
Los archivos del visor local se gestionan por separado desde la interfaz GIS.

## Configurar

1. En un proyecto dedicado de Supabase, aplica las migraciones SQL incluidas en orden.
2. Deshabilita el alta pública en Auth. Configura el remitente de invitaciones
   y permite la URL exacta de `/app/espacio.html` del entorno en Auth.
   La plantilla de invitación debe conservar el destino configurado.
3. Agrega `window.DRONEINTELLIGENCE_SUPABASE = { url: "...", publishableKey: "sb_publishable_..." }`
   a `web/config.js`. Usa la clave publicable. Las claves secretas permanecen en el servidor.
4. Crea un espacio desde el editor de tablas e invita a cada persona desde
   Authentication → Users. Asigna su ID de Auth en `workspace_members` junto
   con el ID del espacio y el rol `admin`, `editor` o `reader`.
   En esta versión admin y editor crean proyectos. La carga requiere el servicio descrito abajo.
   Revoca el acceso quitando la membresía correspondiente.

## Verificar antes de habilitar el acceso

Prueba la invitación y el restablecimiento en el dominio publicado. Crea dos
espacios con distintas cuentas y confirma que una cuenta no puede consultar
los proyectos ni descargar los archivos de la otra. Comprueba que el rol
reader puede consultar y descargar y que sus escrituras se rechazan.
Comprueba también el cierre de sesión y la revocación de membresía.

En ChatGPT Sites, prepara el contenido estático desde `web/` y sincronízalo
con el repositorio fuente del Site existente antes de guardar y desplegar
la versión. Mantén el identificador del Site en su manifiesto de hosting.


## Cuota individual y Cloudflare R2

Cada cuenta obtiene un espacio personal con 10 GB de cuota inicial. Los
archivos del espacio se cuentan según sus bytes reservados y confirmados.
El Worker recibe la sesión de Supabase, comprueba acceso al proyecto y usa
un bucket R2 privado con el binding `DRONE_FILES`.

1. Aplica las tres migraciones ordenadas en un proyecto dedicado.
2. Crea un bucket R2 privado. Despliega `workers/storage/index.mjs` como Worker,
   vincula `DRONE_FILES` y configura `APP_ORIGIN`, `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY` y el secreto `SUPABASE_SERVICE_ROLE_KEY`.
   Esta última variable requiere la clave JWT heredada de service_role.
3. Configura `storageApiUrl` como la URL HTTPS del Worker en
   `window.DRONEINTELLIGENCE_SUPABASE`. Las claves de servicio permanecen en el Worker.
4. Valida con dos cuentas reales. Comprueba escrituras concurrentes que superen
   juntas el saldo, que lectores no puedan cargar y que usuarios de otro
   espacio no puedan listar ni descargar un archivo.

La carga inicial transmite archivos de hasta 95 MB con tamaño verificado y
registra el peso en la cuota. Los ortomosaicos grandes requieren implementar
la carga multiparte antes del lanzamiento. Una carga con resultado incierto
conserva su reserva. Para reconciliarla, primero comprueba en R2 si existe el
objeto y si su tamaño coincide. Confirma la fila si coincide. Si confirmas
que el objeto ya no existe y la carga terminó, elimina solo la reserva.
