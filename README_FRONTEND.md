# GAMIX — Frontend: Guía del Módulo de Amistades

---

## 1. Estructura de archivos

```
/frontend
  /html
    amistades.html       → Única página del módulo
  /css
    amistades.css        → Estilos completos del módulo
  /js
    panelusuario.js      → Toda la lógica del módulo
  /img
    logo.png             → Logo de la navbar
```

El módulo completo funciona con un solo HTML, un solo CSS y un solo JS. No depende de ningún framework externo ni librería adicional — todo es JavaScript vanilla.

---

## 2. Cómo se conecta con el backend

Al inicio del archivo `panelusuario.js` se declaran las URLs de los tres microservicios:

```javascript
const API_USUARIOS    = "http://localhost:3003";
const API_AMISTADES   = "http://localhost:3002";
const API_SOLICITUDES = "http://localhost:3004";
```

Todas las peticiones al backend pasan por la función helper `apiFetch`, que se encarga de adjuntar automáticamente el token JWT en cada petición:

```javascript
async function apiFetch(url, opts = {}) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(url, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
}
```

De esta manera, nunca hay que recordar agregar el header manualmente en cada llamada.

---

## 3. Estado global

El módulo maneja su estado completamente en memoria con variables globales:

```javascript
let currentUser       = null;   // Datos del usuario logueado
let token             = null;   // JWT guardado en localStorage
let amigosData        = [];     // Lista completa de amigos cargada del backend
let amigosRender      = [];     // Lista filtrada actualmente visible
let currentFilter     = "all";  // Filtro activo: "all", "online" u "offline"
let notifPanelOpen    = false;  // Si el panel de notificaciones está abierto
let historialTab      = "enviadas"; // Tab activa en el modal de historial
let solicitudesEstado = {};     // Estado por usuario: "idle", "sent" o "friend"
```

No se usa ningún sistema de reactividad. Cuando los datos cambian, se llama manualmente a la función de render correspondiente.

---

## 4. Sesión y autenticación

### Carga de sesión

Al cargar la página, `cargarSesion()` lee el token de `localStorage`, lo decodifica manualmente (sin librería) extrayendo el payload del JWT en base64, y construye el objeto `currentUser`:

```javascript
const payload = JSON.parse(atob(token.split(".")[1]));
currentUser = {
    id:     payload.id,
    nombre: payload.usuario,
    rol:    payload.rol,
};
```

Si no hay token o es inválido, redirige automáticamente al `index.html` (página de login).

Con los datos del usuario se actualizan la navbar (letra del avatar, nombre, ID) y el sidebar.

### Cierre de sesión

`cerrarSesion()` simplemente elimina el token de `localStorage` y redirige al login:

```javascript
function cerrarSesion() {
    localStorage.removeItem("token");
    window.location.href = "../index.html";
}
```

---

## 5. Sistema de avatares

No se usan imágenes de perfil. En su lugar, cada usuario tiene un avatar generado con su inicial y un color de fondo determinista basado en su ID:

```javascript
function avClass(id) {
    return `av-${Math.abs(parseInt(id || 0)) % 8}`;
}
```

Esto asigna una de 8 clases CSS (`av-0` a `av-7`), cada una con un gradiente de color diferente. El resultado es que el mismo usuario siempre tiene el mismo color en cualquier parte de la interfaz, sin importar cuándo se cargue la página.

---

## 6. Estado Online / Offline (simulado)

El estado online u offline de cada amigo es **completamente simulado** en el frontend. No hay WebSockets ni ninguna comunicación en tiempo real con el backend para esto. Se usa una función determinista basada en el ID del usuario:

```javascript
function isOnline(amigo_id) {
    return (parseInt(amigo_id) % 3) !== 0;
}
```

Esto significa que si el ID del amigo es divisible por 3, aparece como Offline; de lo contrario, aparece como Online. El resultado es visualmente consistente — el mismo usuario siempre tendrá el mismo estado — pero no refleja la actividad real del usuario.

Los contadores del sidebar (Online / Offline) también se calculan con esta misma función.

> Cuando se implemente WebSockets en el futuro, solo hay que reemplazar esta función y los contadores se actualizarán solos.

---

## 7. Caché de nombres de usuarios

Para mostrar los nombres reales de los amigos y de quienes envían solicitudes, el módulo carga todos los usuarios al inicio y los guarda en un objeto en memoria:

```javascript
const nombresCache = {};  // { "1": "María", "2": "Carlos", ... }
```

La función `cargarCacheNombres()` llama a `GET /usuarios` (ruta pública) y llena el caché una sola vez. Luego `getNombre(id)` consulta ese caché sin hacer más peticiones al backend.

Esto evita hacer una petición individual por cada amigo o notificación, lo que sería muy ineficiente.

---

## 8. Lista de amigos

### Carga y enriquecimiento

`cargarAmigos()` obtiene la lista de amigos desde `GET /amistades/:usuario_id`. El backend devuelve solo los IDs y la fecha de amistad, sin nombres. La función `enriquecerAmigos()` completa esa información consultando el caché de nombres:

```javascript
async function enriquecerAmigos() {
    amigosData = amigosData.map(a => {
        if (a.nombre) return a;
        const nombreReal = nombresCache[String(a.amigo_id)] || null;
        return { ...a, nombre: nombreReal || `Usuario #${a.amigo_id}` };
    });
}
```

### Filtros

El sidebar tiene tres filtros que actúan sobre `amigosData` sin volver a llamar al backend:

- **Todos** — muestra toda la lista
- **Online** — filtra con `isOnline(amigo_id) === true`
- **Offline** — filtra con `isOnline(amigo_id) === false`

Adicionalmente hay un buscador que filtra por nombre o ID en tiempo real mientras el usuario escribe.

### Render de tarjetas

Cada amigo se muestra como una tarjeta generada dinámicamente con `friendCardHTML(a)`. La tarjeta incluye el avatar con inicial y color, el nombre real, el estado online/offline, la fecha desde que son amigos, y dos botones de acción: **Mensaje** y **Eliminar**.

---

## 9. Modales

El módulo tiene tres modales. Todos comparten el mismo sistema de apertura y cierre:

```javascript
function openModal(id) {
    document.getElementById(id).classList.add("active");
    document.body.style.overflow = "hidden"; // evita scroll del fondo
}

function closeModal(id) {
    document.getElementById(id).classList.remove("active");
    document.body.style.overflow = "";
}
```

Al agregar la clase `active`, el CSS cambia `opacity: 0` a `opacity: 1` y activa `pointer-events`. También se puede cerrar cualquier modal haciendo clic en el overlay oscuro de fondo gracias a `closeModalOutside`.

---

### Modal 1 — Añadir Amigo

Se abre desde el botón **Añadir Amigo** del sidebar. Al abrirse, carga todos los usuarios desde `GET /usuarios` y los muestra en una lista. Excluye al usuario actual de la lista.

Tiene un buscador local que filtra la lista ya cargada sin hacer nuevas peticiones al backend. La búsqueda funciona por nombre o por ID.

Cada usuario en la lista muestra un botón con tres posibles estados:

| Estado | Apariencia | Descripción |
|--------|-----------|-------------|
| `idle` | Verde — "Agregar" | Se puede enviar solicitud |
| `sent` | Amarillo — "Enviada ✓" | Ya se envió la solicitud en esta sesión |
| `friend` | Gris — "Amigo ✓" | Ya son amigos |

Al hacer clic en **Agregar**, se llama a `POST /solicitudes` en el MS Solicitudes. Si el backend responde correctamente, el botón cambia a estado `sent` y se guarda en `solicitudesEstado[receptor_id]` para que no vuelva a aparecer como disponible durante la sesión.

---

### Modal 2 — Historial de Solicitudes

Se abre desde el botón **Historial** del sidebar. Tiene tres pestañas:

- **Enviadas** — llama a `GET /solicitudes/enviadas/:usuario_id`
- **Recibidas** — llama a `GET /solicitudes/recibidas/:usuario_id`
- **Pendientes** — llama a `GET /solicitudes/recibidas/:usuario_id` y filtra localmente solo las que tienen `estado === "pendiente"`

Cada solicitud muestra el nombre del otro usuario (desde el caché), la fecha y un badge de color según el estado: pendiente en amarillo, aceptada en verde, rechazada en rojo.

---

### Modal 3 — Confirmación de Eliminación

Es una medida de seguridad para evitar que el usuario elimine un amigo por accidente. Al hacer clic en **Eliminar** en una tarjeta de amigo, en lugar de ejecutar el DELETE inmediatamente, se abre este modal de confirmación.

El modal muestra el avatar y el nombre del amigo a eliminar, un mensaje de advertencia indicando que la acción no se puede deshacer, y dos botones:

- **Cancelar** — cierra el modal sin hacer nada
- **Eliminar** — ejecuta la petición `DELETE /amistades/:usuario_id/amigo/:amigo_id`

Internamente, al abrir el modal se guarda el ID del amigo en `pendingDeleteId`. Al confirmar, se usa ese ID para hacer la petición. Si el backend responde con éxito, se elimina la tarjeta del grid y se actualizan los contadores del sidebar sin recargar la página.

El botón de confirmar se deshabilita mientras la petición está en curso para evitar doble envío.

---

## 10. Panel de Notificaciones

Es un panel lateral que se desliza desde el lado derecho al hacer clic en el ícono de campana en la navbar. No es un modal — es un `aside` que cambia de ancho con una transición CSS.

```javascript
function toggleNotifPanel() {
    notifPanelOpen = !notifPanelOpen;
    const panel = document.getElementById("notifPanel");
    panel.classList.toggle("open", notifPanelOpen);
}
```

### Polling automático

Las notificaciones se cargan automáticamente cada 30 segundos:

```javascript
setInterval(cargarNotificaciones, 30000);
```

Esto simula notificaciones en tiempo real sin necesidad de WebSockets. Cada vez que se cargan, se actualiza el badge rojo de la campana con el número de notificaciones no leídas.

### Tipos de notificación

Hay tres tipos, cada uno con su propio color y etiqueta:

| Tipo | Color | Significado |
|------|-------|-------------|
| `solicitud_amistad` | Verde | Alguien te envió una solicitud |
| `solicitud_aceptada` | Verde | Alguien aceptó tu solicitud |
| `solicitud_rechazada` | Rojo | Alguien rechazó tu solicitud |

### Acciones desde el panel

Cuando llega una notificación de tipo `solicitud_amistad` y aún no ha sido leída, aparecen dos botones directamente en la notificación: **Aceptar** y **Rechazar**. Al responder, se llama al endpoint correspondiente en el MS Solicitudes, se marca la notificación como leída y si se aceptó, se recarga la lista de amigos automáticamente.

El botón **Marcar todas** marca todas las notificaciones no leídas con una sola acción.

---

## 11. Sistema de Toasts

Los mensajes de feedback al usuario (éxito, error, info) se muestran como notificaciones flotantes en la esquina inferior derecha. Se generan dinámicamente con la función `toast`:

```javascript
toast("success", "Amistad eliminada correctamente");
toast("error", "No se pudo conectar con el servidor");
toast("info", "Abriendo chat...");
```

Cada toast aparece con una animación de entrada, permanece 3.5 segundos y desaparece con una animación de salida. Se pueden acumular varios toasts al mismo tiempo sin que se superpongan.

---

## 12. Partículas de fondo

El fondo animado con partículas flotantes se genera completamente con JavaScript al cargar la página:

```javascript
function spawnParticles() {
    const container = document.getElementById("particles");
    for (let i = 0; i < 20; i++) {
        const p = document.createElement("div");
        p.className = "particle";
        // tamaño, posición, opacidad y duración aleatorios
        container.appendChild(p);
    }
}
```

Se crean 20 partículas con tamaño, posición horizontal, opacidad y velocidad de animación aleatorios. La animación en CSS las hace subir desde abajo hacia arriba en bucle infinito. Es puramente decorativo y no afecta el rendimiento de la lógica principal.

---

## 13. Utilidades

### Escape de HTML

Para evitar ataques XSS al renderizar nombres de usuario directamente en el HTML, todos los strings que vienen del backend pasan por `escHtml` antes de insertarse:

```javascript
function escHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}
```

### Formato de fechas

`formatFecha(iso)` convierte una fecha ISO del backend a un formato legible en español, por ejemplo: `11 may 2026`.

`timeAgo(iso)` convierte una fecha a formato relativo para las notificaciones: `ahora`, `5m`, `2h`, `3d`.

---

## 14. Orden de inicialización

Al cargar la página, el evento `DOMContentLoaded` ejecuta todo en este orden:

```javascript
window.addEventListener("DOMContentLoaded", async () => {
    cargarSesion();           // 1. Lee el token y rellena los datos del usuario en la UI
    spawnParticles();         // 2. Genera las partículas decorativas del fondo
    await cargarCacheNombres(); // 3. Carga todos los usuarios en memoria (para nombres)
    await Promise.all([
        cargarAmigos(),         // 4a. Carga la lista de amigos (en paralelo)
        cargarNotificaciones(), // 4b. Carga las notificaciones (en paralelo)
    ]);
    setInterval(cargarNotificaciones, 30000); // 5. Activa el polling de notificaciones
});
```

Los pasos 4a y 4b se ejecutan en paralelo con `Promise.all` para reducir el tiempo de carga inicial.
