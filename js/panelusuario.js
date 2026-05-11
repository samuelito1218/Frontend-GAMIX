/* ═══════════════════════════════════════════════════════════════
   GAMIX — amistades.js
   Integración completa con MS Amistades (3002) y MS Solicitudes (3004)
═══════════════════════════════════════════════════════════════ */

const API_USUARIOS   = "http://localhost:3003";
const API_AMISTADES  = "http://localhost:3002";
const API_SOLICITUDES = "http://localhost:3004";

// ─── Estado global ────────────────────────────────────────────
let currentUser  = null;   // { id, nombre, rol, ... }
let token        = null;
let amigosData   = [];     // lista completa de amigos (raw)
let amigosRender = [];     // lista filtrada para render
let currentFilter = "all";
let notifPanelOpen = false;
let historialTab = "enviadas";
let usuariosCache = [];    // caché de usuarios buscados

// ─── Estado de solicitudes enviadas (para UI) ─────────────────
// { [receptor_id]: "sent" | "friend" }
let solicitudesEstado = {};

// ─── Init ─────────────────────────────────────────────────────
window.addEventListener("DOMContentLoaded", async () => {
    cargarSesion();
    spawnParticles();
    await cargarCacheNombres();   // precarga nombres una sola vez
    await Promise.all([
        cargarAmigos(),
        cargarNotificaciones(),
    ]);
    setInterval(cargarNotificaciones, 30000); // polling cada 30s
});

// ─── Sesión ───────────────────────────────────────────────────
// Decodifica el JWT directamente (igual que el panelusuario.js original del proyecto)
function cargarSesion() {
    token = localStorage.getItem("token");
    if (!token) {
        window.location.href = "../index.html";
        return;
    }
    try {
        const payload = JSON.parse(atob(token.split(".")[1]));
        // Payload contiene: id, usuario (nombre), rol, iat, exp
        currentUser = {
            id:     payload.id      || payload.sub || 0,
            nombre: payload.usuario || payload.nombre || "Usuario",
            rol:    payload.rol     || "usuario",
        };
    } catch (e) {
        localStorage.removeItem("token");
        window.location.href = "../index.html";
        return;
    }
    const letra = currentUser.nombre.charAt(0).toUpperCase();
    document.getElementById("userLetra").textContent  = letra;
    document.getElementById("userNombre").textContent = currentUser.nombre;
    document.getElementById("userId").textContent     = "ID: " + currentUser.id;
    document.getElementById("sidebarId").textContent  = currentUser.id;
}

function cerrarSesion() {
    localStorage.removeItem("token");
    window.location.href = "../index.html";
}

// ─── Helpers fetch con auth ───────────────────────────────────
async function apiFetch(url, opts = {}) {
    const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(url, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
}

// ─── Color de avatar determinista ─────────────────────────────
function avClass(id) {
    return `av-${Math.abs(parseInt(id || 0)) % 8}`;
}

// ─── Formato fecha corta ──────────────────────────────────────
function formatFecha(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleDateString("es", { day: "2-digit", month: "short", year: "numeric" });
}

function timeAgo(iso) {
    if (!iso) return "";
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1)  return "ahora";
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)  return `${hrs}h`;
    return `${Math.floor(hrs / 24)}d`;
}

// ─── Estado online simulado (hasta tener WS) ─────────────────
function isOnline(amigo_id) {
    // Seed determinista por ID para demo visual consistente
    return (parseInt(amigo_id) % 3) !== 0;
}

/* ═══════════════════════════════════════════
   AMIGOS
═══════════════════════════════════════════ */
async function cargarAmigos() {
    if (!currentUser) return;
    mostrarCargandoAmigos(true);
    try {
        const { ok, data } = await apiFetch(`${API_AMISTADES}/amistades/${currentUser.id}`);
        if (!ok) throw new Error(data.mensaje || "Error");
        amigosData = data.data || [];

        // Enriquecer con nombres si el MS de amigos sólo devuelve IDs
        // (asumimos que amigo_id está disponible, nombre puede venir o no)
        await enriquecerAmigos();
        actualizarContadores();
        renderAmigos();
    } catch (err) {
        mostrarCargandoAmigos(false);
        toast("error", `Error al cargar amigos: ${err.message}`);
        console.error("cargarAmigos:", err);
    }
}

async function enriquecerAmigos() {
    // El caché ya fue cargado en cargarCacheNombres() al inicio
    // nombresCache tiene { [id]: nombre } con el campo "nombre" de la tabla
    amigosData = amigosData.map(a => {
        if (a.nombre) return a; // ya viene enriquecido
        const nombreReal = nombresCache[String(a.amigo_id)] || null;
        return {
            ...a,
            nombre: nombreReal || `Usuario #${a.amigo_id}`
        };
    });
}

function actualizarContadores() {
    const total   = amigosData.length;
    const online  = amigosData.filter(a => isOnline(a.amigo_id)).length;
    const offline = total - online;
    document.getElementById("countAll").textContent    = total;
    document.getElementById("countOnline").textContent = online;
    document.getElementById("countOffline").textContent = offline;
}

function setFilter(filter, btn) {
    currentFilter = filter;
    document.querySelectorAll(".filter-btn[data-filter]").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    renderAmigos();
}

function filtrarAmigos() {
    renderAmigos();
}

function renderAmigos() {
    const grid   = document.getElementById("friendsGrid");
    const empty  = document.getElementById("emptyFriends");
    const search = document.getElementById("searchFriends")?.value.toLowerCase() || "";
    mostrarCargandoAmigos(false);

    let lista = amigosData;
    if (currentFilter === "online")  lista = lista.filter(a => isOnline(a.amigo_id));
    if (currentFilter === "offline") lista = lista.filter(a => !isOnline(a.amigo_id));
    if (search) lista = lista.filter(a => (a.nombre || "").toLowerCase().includes(search) || String(a.amigo_id).includes(search));

    amigosRender = lista;

    if (lista.length === 0) {
        grid.style.display = "none";
        empty.style.display = "flex";
        return;
    }
    empty.style.display = "none";
    grid.style.display = "grid";
    grid.innerHTML = lista.map(a => friendCardHTML(a)).join("");
}

function friendCardHTML(a) {
    const online = isOnline(a.amigo_id);
    const letra  = (a.nombre || "U").charAt(0).toUpperCase();
    const av     = avClass(a.amigo_id);
    const statusClass = online ? "online" : "offline";
    const statusLabel = online ? "● Online" : "○ Offline";
    const avatarStatus = online ? "friend-avatar-online" : "friend-avatar-offline";
    const desde = a.amigos_desde ? `Amigos desde ${formatFecha(a.amigos_desde)}` : "";

    return `
    <div class="friend-card" id="fc-${a.amigo_id}">
        <div class="friend-card-top">
            <div class="friend-avatar ${av} ${avatarStatus}">${letra}</div>
            <div class="friend-info">
                <p class="friend-name">${escHtml(a.nombre)}</p>
                <p class="friend-status ${statusClass}">${statusLabel}</p>
            </div>
        </div>
        ${desde ? `<p class="friend-meta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>${escHtml(desde)}</p>` : ""}
        <div class="friend-actions">
            <button class="btn-friend-action btn-msg" onclick="irAMensajes(${a.amigo_id})">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                Mensaje
            </button>
            <button class="btn-friend-action btn-remove" onclick="confirmarEliminar(${a.amigo_id},'${escHtml(a.nombre)}')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
                Eliminar
            </button>
        </div>
    </div>`;
}

function mostrarCargandoAmigos(show) {
    document.getElementById("loadingFriends").style.display = show ? "flex" : "none";
    if (show) {
        document.getElementById("friendsGrid").style.display  = "none";
        document.getElementById("emptyFriends").style.display = "none";
    }
}

function irAMensajes(id) {
    toast("info", `Abriendo chat con usuario #${id}…`);
    // window.location.href = `../html/mensajes.html?to=${id}`;
}

/* ═══════════════════════════════════════════
   ELIMINAR AMIGO
═══════════════════════════════════════════ */
let pendingDeleteId = null;

function confirmarEliminar(amigo_id, nombre) {
    pendingDeleteId = amigo_id;
    document.getElementById("confirmNombre").textContent = nombre;
    const av = document.getElementById("confirmAvatar");
    av.className = `confirm-avatar ${avClass(amigo_id)}`;
    av.textContent = nombre.charAt(0).toUpperCase();
    openModal("modalConfirm");
    const btn = document.getElementById("confirmDeleteBtn");
    btn.disabled = false;
    btn.onclick = ejecutarEliminar;
}

async function ejecutarEliminar() {
    if (!pendingDeleteId) return;
    const btn = document.getElementById("confirmDeleteBtn");
    btn.disabled = true;
    btn.textContent = "Eliminando…";
    try {
        const myId    = Number(currentUser.id);
        const amigoId = Number(pendingDeleteId);

        const { ok, data } = await apiFetch(
            `${API_AMISTADES}/amistades/${myId}/amigo/${amigoId}`,
            { method: "DELETE" }
        );
        if (!ok) throw new Error(data.mensaje || "Error");

        // Comparación numérica explícita para que el filtro siempre funcione
        amigosData = amigosData.filter(a => Number(a.amigo_id) !== amigoId);
        actualizarContadores();
        renderAmigos();
        toast("success", "Amistad eliminada correctamente");
        closeModal("modalConfirm");
    } catch (err) {
        toast("error", `No se pudo eliminar: ${err.message}`);
        btn.disabled = false;
        btn.textContent = "Eliminar";
    } finally {
        pendingDeleteId = null;
    }
}

/* ═══════════════════════════════════════════
   ADD FRIEND — listar todos + filtro local
═══════════════════════════════════════════ */
let todosLosUsuarios = [];  // caché de todos los usuarios cargados al abrir el modal

async function openAddFriendModal() {
    document.getElementById("searchUsers").value = "";
    document.getElementById("usersList").innerHTML = '<div class="state-loading" style="padding:32px 0"><div class="spinner"></div><p>Cargando usuarios…</p></div>';
    openModal("modalAddFriend");
    setTimeout(() => document.getElementById("searchUsers").focus(), 300);
    await cargarTodosUsuarios();
}

async function cargarTodosUsuarios() {
    document.getElementById("searchSpinner").style.display = "flex";
    try {
        const { ok, data } = await apiFetch(`${API_USUARIOS}/usuarios`);
        if (!ok) throw new Error("Error al obtener usuarios");
        const lista = Array.isArray(data) ? data : (data.data || []);
        // Excluir al usuario actual
        todosLosUsuarios = lista.filter(u => u.id !== currentUser.id && String(u.id) !== String(currentUser.id));
        renderUsuarios(todosLosUsuarios);
    } catch (err) {
        document.getElementById("usersList").innerHTML = '<p class="users-hint" style="color:var(--danger)">Error al cargar usuarios.</p>';
    } finally {
        document.getElementById("searchSpinner").style.display = "none";
    }
}

function buscarUsuarios() {
    const q = document.getElementById("searchUsers").value.trim().toLowerCase();
    if (!q) {
        renderUsuarios(todosLosUsuarios);
        return;
    }
    const filtrados = todosLosUsuarios.filter(u =>
        (u.nombre || "").toLowerCase().includes(q) ||
        String(u.id).includes(q)
    );
    renderUsuarios(filtrados);
}

function renderUsuarios(lista) {
    const ul = document.getElementById("usersList");
    if (lista.length === 0) {
        ul.innerHTML = '<p class="users-hint">Sin resultados.</p>';
        return;
    }
    // Detectar cuáles ya son amigos
    const amigoIds = new Set(amigosData.map(a => a.amigo_id));

    ul.innerHTML = lista.map(u => {
        let estado = solicitudesEstado[u.id] || "idle";
        if (amigoIds.has(u.id)) estado = "friend";
        const av = avClass(u.id);
        const letra = (u.nombre || "U").charAt(0).toUpperCase();
        let btnLabel = "Agregar", btnClass = "idle";
        if (estado === "sent")   { btnLabel = "Enviada"; btnClass = "sent"; }
        if (estado === "friend") { btnLabel = "Amigo ✓"; btnClass = "friend"; }

        return `
        <div class="user-row" id="ur-${u.id}">
            <div class="user-row-avatar ${av}">${letra}</div>
            <div class="user-row-info">
                <p class="user-row-name">${escHtml(u.nombre)}</p>
                <p class="user-row-id">ID: ${u.id}</p>
            </div>
            <button class="btn-send-req ${btnClass}" id="btn-req-${u.id}"
                ${estado !== "idle" ? "disabled" : `onclick="enviarSolicitud(${u.id}, this)"`}>
                ${btnLabel}
            </button>
        </div>`;
    }).join("");
}

async function enviarSolicitud(receptor_id, btn) {
    btn.disabled = true;
    btn.textContent = "Enviando…";
    try {
        const { ok, data } = await apiFetch(`${API_SOLICITUDES}/solicitudes`, {
            method: "POST",
            body: JSON.stringify({ receptor_id })
        });
        if (!ok) throw new Error(data.mensaje || "Error");
        solicitudesEstado[receptor_id] = "sent";
        btn.textContent = "Enviada ✓";
        btn.className = "btn-send-req sent";
        toast("success", "Solicitud enviada correctamente");
    } catch (err) {
        toast("error", err.message);
        btn.disabled = false;
        btn.textContent = "Agregar";
    }
}

/* ═══════════════════════════════════════════
   NOTIFICACIONES
═══════════════════════════════════════════ */
// Caché de nombres: { [id]: nombre }
const nombresCache = {};

// Carga TODOS los usuarios una sola vez y llena el caché
// (GET /usuarios/:id requiere admin — usamos GET /usuarios que sí es accesible)
async function cargarCacheNombres() {
    if (Object.keys(nombresCache).length > 0) return; // ya cargado
    try {
        const { ok, data } = await apiFetch(`${API_USUARIOS}/usuarios`);
        if (!ok) return;
        const lista = Array.isArray(data) ? data : (data.data || []);
        lista.forEach(u => {
            const nombre = u?.nombre || u?.usuario || u?.username || u?.name || null;
            if (u?.id && nombre) nombresCache[String(u.id)] = nombre;
        });
    } catch (e) {
        console.warn("cargarCacheNombres:", e);
    }
}

async function getNombre(id) {
    if (!id) return null;
    const key = String(id);
    if (nombresCache[key]) return nombresCache[key];
    // Si no está en caché, intentar recargar la lista completa
    await cargarCacheNombres();
    return nombresCache[key] || null;
}

async function cargarNotificaciones() {
    if (!currentUser) return;
    try {
        const { ok, data } = await apiFetch(`${API_SOLICITUDES}/notificaciones/${currentUser.id}`);
        if (!ok) throw new Error();
        const lista = data.data || [];

        // Enriquecer nombres en paralelo
        // Comparamos como string para evitar problemas int vs string del JWT
        await Promise.all(lista.map(async n => {
            // Para "solicitud_amistad" quien actúa es el solicitante
            // Para "solicitud_aceptada/rechazada" quien actúa es el receptor
            let idOtro;
            if (n.tipo === "solicitud_amistad") {
                idOtro = n.solicitante_id;
            } else {
                // el "otro" es quien no soy yo
                idOtro = String(n.solicitante_id) !== String(currentUser.id)
                    ? n.solicitante_id
                    : n.receptor_id;
            }
            n._idOtro = idOtro;
            n._nombreOtro = await getNombre(idOtro) || `#${idOtro}`;
        }));

        renderNotificaciones(lista);

        const { data: noLeidas } = await apiFetch(`${API_SOLICITUDES}/notificaciones/${currentUser.id}/no-leidas`);
        const total = noLeidas?.data?.total || 0;
        actualizarBadge(total);
    } catch (err) {
        console.warn("cargarNotificaciones:", err);
    }
}

function actualizarBadge(n) {
    const badge = document.getElementById("notifBadge");
    badge.style.display = n > 0 ? "flex" : "none";
    badge.textContent = n > 99 ? "99+" : n;
}

function renderNotificaciones(lista) {
    const el = document.getElementById("notifList");
    if (lista.length === 0) {
        el.innerHTML = `
        <div class="notif-empty">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
            <p>Sin notificaciones</p>
        </div>`;
        return;
    }
    el.innerHTML = lista.map(n => notifItemHTML(n)).join("");
}

function notifItemHTML(n) {
    const leida = n.leida == 1;
    const itemClass = leida ? "" : "unread";
    const av = avClass(n._idOtro || n.solicitante_id);
    const letra = (n._nombreOtro || "U").charAt(0).toUpperCase();
    const nombre = escHtml(n._nombreOtro || `#${n._idOtro}`);

    let tipoTag = "", tipoLabel = "", mainText = "";
    switch(n.tipo) {
        case "solicitud_amistad":
            tipoTag = "tag-solicitud"; tipoLabel = "Solicitud";
            mainText = `<strong>${nombre}</strong> te envió una solicitud de amistad.`;
            break;
        case "solicitud_aceptada":
            tipoTag = "tag-aceptada"; tipoLabel = "Aceptada";
            mainText = `<strong>${nombre}</strong> aceptó tu solicitud. ¡Ya son amigos!`;
            break;
        case "solicitud_rechazada":
            tipoTag = "tag-rechazada"; tipoLabel = "Rechazada";
            mainText = `<strong>${nombre}</strong> rechazó tu solicitud.`;
            break;
        default:
            tipoTag = "tag-solicitud"; tipoLabel = n.tipo;
            mainText = "Notificación de amistad.";
    }

    const acciones = (n.tipo === "solicitud_amistad" && !leida) ? `
        <div class="notif-actions">
            <button class="btn-notif btn-accept" onclick="responderSolicitud(${n.solicitud_id},'aceptar',${n.id})">Aceptar</button>
            <button class="btn-notif btn-reject" onclick="responderSolicitud(${n.solicitud_id},'rechazar',${n.id})">Rechazar</button>
        </div>` : "";

    return `
    <div class="notif-item ${itemClass}" id="notif-${n.id}">
        <div class="notif-item-head">
            <div class="notif-avatar ${av}">${letra}</div>
            <div class="notif-text">
                <span class="notif-type-tag ${tipoTag}">${tipoLabel}</span>
                <p class="notif-main">${mainText}</p>
                <p class="notif-time">${timeAgo(n.creado_en)}</p>
            </div>
        </div>
        ${acciones}
    </div>`;
}

async function responderSolicitud(solicitud_id, accion, notif_id) {
    if (!solicitud_id) { toast("error", "No se encontró la solicitud"); return; }
    try {
        const { ok, data } = await apiFetch(
            `${API_SOLICITUDES}/solicitudes/${solicitud_id}/${accion}`,
            { method: "PUT" }
        );
        if (!ok) throw new Error(data.mensaje || "Error");

        // Marcar notif como leída
        await marcarNotifLeida(notif_id);

        toast("success", accion === "aceptar" ? "¡Ahora son amigos!" : "Solicitud rechazada");

        if (accion === "aceptar") {
            // Recargar lista de amigos
            setTimeout(cargarAmigos, 500);
        }
        await cargarNotificaciones();
    } catch (err) {
        toast("error", err.message);
    }
}

async function marcarNotifLeida(id) {
    try {
        await apiFetch(`${API_SOLICITUDES}/notificaciones/${id}/leer`, { method: "PUT" });
        const el = document.getElementById(`notif-${id}`);
        if (el) {
            el.classList.remove("unread");
            el.querySelector(".notif-actions")?.remove();
        }
    } catch {}
}

async function marcarTodasLeidas() {
    const items = document.querySelectorAll(".notif-item.unread");
    for (const item of items) {
        const id = item.id.replace("notif-", "");
        await marcarNotifLeida(id);
    }
    actualizarBadge(0);
    toast("success", "Todas las notificaciones marcadas como leídas");
}

function toggleNotifPanel() {
    notifPanelOpen = !notifPanelOpen;
    const panel = document.getElementById("notifPanel");
    panel.classList.toggle("open", notifPanelOpen);
}

/* ═══════════════════════════════════════════
   HISTORIAL
═══════════════════════════════════════════ */
async function openHistorialModal() {
    openModal("modalHistorial");
    await cargarCacheNombres();   // garantiza nombres disponibles
    cargarHistorial("enviadas");
}

function setHistorialTab(tab, btn) {
    historialTab = tab;
    document.querySelectorAll(".htab").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    cargarHistorial(tab);
}

async function cargarHistorial(tab) {
    const el = document.getElementById("historialList");
    el.innerHTML = '<div class="state-loading" style="padding:32px 0"><div class="spinner"></div></div>';
    try {
        let url;
        if (tab === "pendientes") {
            // Solo solicitudes que ME enviaron a mí y están pendientes (recibidas + estado pendiente)
            url = `${API_SOLICITUDES}/solicitudes/recibidas/${currentUser.id}`;
        } else {
            url = `${API_SOLICITUDES}/solicitudes/${tab}/${currentUser.id}`;
        }
        const { ok, data } = await apiFetch(url);
        if (!ok) throw new Error(data.mensaje || "Error");
        let lista = Array.isArray(data.data) ? data.data : [];

        // Para pendientes filtramos solo estado pendiente en el frontend
        if (tab === "pendientes") {
            lista = lista.filter(s => s.estado === "pendiente");
        }

        // Enriquecer con nombres reales desde MS usuarios
        lista = await enriquecerSolicitudes(lista, tab);
        renderHistorial(lista, tab);
    } catch (err) {
        el.innerHTML = `<p style="color:var(--danger);text-align:center;padding:32px 0;font-size:13px">${err.message}</p>`;
    }
}

// Enriquece solicitudes con nombres desde el caché (GET /usuarios completo, sin admin)
async function enriquecerSolicitudes(lista, tab) {
    // Asegurar que el caché esté lleno antes de buscar
    await cargarCacheNombres();
    const esRecibida = (tab === "recibidas" || tab === "pendientes");
    return lista.map(s => {
        const otherId = esRecibida ? s.solicitante_id : s.receptor_id;
        const nombre = nombresCache[String(otherId)] || null;
        return { ...s, _otherNombre: nombre || `Usuario #${otherId}`, _otherId: otherId };
    });
}

function renderHistorial(lista, tab) {
    const el = document.getElementById("historialList");
    if (lista.length === 0) {
        el.innerHTML = '<p class="users-hint">No hay solicitudes en esta categoría.</p>';
        return;
    }
    el.innerHTML = lista.map(s => {
        const nombre = s._otherNombre || `Usuario #${s._otherId}`;
        const otherId = s._otherId;
        const av = avClass(otherId);
        const letra = nombre.charAt(0).toUpperCase();
        const estadoClass = { pendiente: "est-pendiente", aceptada: "est-aceptada", rechazada: "est-rechazada" }[s.estado] || "est-pendiente";
        return `
        <div class="historial-item">
            <div class="user-row-avatar ${av}">${letra}</div>
            <div class="historial-item-info">
                <p class="historial-item-name">${escHtml(nombre)}</p>
                <p class="historial-item-date">${formatFecha(s.creado_en || s.actualizado_en)}</p>
            </div>
            <span class="historial-estado ${estadoClass}">${s.estado}</span>
        </div>`;
    }).join("");
}

/* ═══════════════════════════════════════════
   MODALES (helpers)
═══════════════════════════════════════════ */
function openModal(id) {
    document.getElementById(id).classList.add("active");
    document.body.style.overflow = "hidden";
}
function closeModal(id) {
    document.getElementById(id).classList.remove("active");
    document.body.style.overflow = "";
}
function closeModalOutside(e, id) {
    if (e.target === document.getElementById(id)) closeModal(id);
}

/* ═══════════════════════════════════════════
   TOAST
═══════════════════════════════════════════ */
function toast(type, msg) {
    const icons = {
        success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>`,
        error:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
        info:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="8"/><line x1="12" y1="12" x2="12" y2="16"/></svg>`,
    };
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.innerHTML = `${icons[type] || icons.info} <span>${escHtml(msg)}</span>`;
    document.getElementById("toastContainer").appendChild(el);
    setTimeout(() => {
        el.style.animation = "toast-out .3s ease forwards";
        setTimeout(() => el.remove(), 300);
    }, 3500);
}

/* ═══════════════════════════════════════════
   UTILIDADES
═══════════════════════════════════════════ */
function escHtml(str) {
    return String(str || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

/* ═══════════════════════════════════════════
   PARTÍCULAS DE FONDO
═══════════════════════════════════════════ */
function spawnParticles() {
    const container = document.getElementById("particles");
    if (!container) return;
    for (let i = 0; i < 20; i++) {
        const p = document.createElement("div");
        p.className = "particle";
        const size = Math.random() * 3 + 1;
        p.style.cssText =
            "width:" + size + "px; height:" + size + "px;" +
            "left:" + (Math.random() * 100) + "%;" +
            "opacity:" + (Math.random() * 0.4 + 0.1) + ";" +
            "animation-duration:" + (Math.random() * 18 + 12) + "s;" +
            "animation-delay:-" + (Math.random() * 18) + "s;";
        container.appendChild(p);
    }
}