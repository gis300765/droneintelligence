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


## Cuota individual y carga

Cada cuenta obtiene un espacio personal con 1 GB decimal de cuota inicial.
Ajusta `workspaces.quota_bytes` con acceso administrativo. El usuario puede
consultar el total, los bytes usados, los reservados y el saldo de sus espacios.

La escritura directa en Storage está desactivada. Antes de habilitar cargas,
agrega un endpoint autenticado que mida el tamaño real, reserve los bytes,
suba el objeto con su ruta reservada y marque la reserva como confirmada.
Un reintento debe usar el mismo identificador y devolver el resultado previo
si ya fue confirmado. Ante un error o una eliminación, conserva la reserva
hasta comprobar que el objeto no existe. Reserva y cuota se calculan con un
bloqueo de fila por espacio. Prueba dos peticiones simultáneas cuyo peso
combinado exceda el saldo y comprueba que solo una se acepte.
