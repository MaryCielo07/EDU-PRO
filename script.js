// Store propio inspirado en Zustand, con persistencia
function persist(config, options) {
    return (set, get, api) => {
        const saved = JSON.parse(localStorage.getItem(options.name) || 'null');
        const initial = config((partial) => {
            set(partial);
            localStorage.setItem(options.name, JSON.stringify(options.partialize(get())));
        }, get, api);
        return saved ? { ...initial, ...saved } : initial;
    };
}

function createStore(createState) {
    let state;
    const listeners = new Set();
    const getState = () => state;
    const setState = (partial) => {
        const prev = state;
        const next = typeof partial === 'function' ? partial(state) : partial;
        state = { ...state, ...next };
        listeners.forEach((l) => l(state, prev));
    };
    const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
    state = createState(setState, getState, { setState, getState, subscribe });
    return { getState, setState, subscribe };
}

const $ = (id) => document.getElementById(id);
const sesionActiva = localStorage.getItem('edupro_sesion_activa');
const realtimeChannel = new BroadcastChannel('edupro_zustand_bus');
let isRemoteUpdate = false;

const useEduStore = createStore(persist((set, get) => {
    const avisar = (accion) => emitirEventoTiempoReal({ type: 'ZUSTAND_SYNC', detail: get().usuarioActual + ' ' + accion });
    return {
        tareas: [], notas: [], tiempoEstudioMinutos: 0,
        usuarioActual: '', salaActual: 'general', mensajesNoLeidos: 0,
        setUsuario: (usuarioActual) => set({ usuarioActual }),
        setSala: (salaActual) => set({ salaActual }),
        incrementarNoLeidos: () => set((s) => ({ mensajesNoLeidos: s.mensajesNoLeidos + 1 })),
        resetNoLeidos: () => set({ mensajesNoLeidos: 0 }),
        agregarTarea: (titulo, fecha) => {
            set((s) => ({ tareas: [...s.tareas, { id: Date.now(), titulo, fecha }] }));
            avisar('agregó "' + titulo + '"');
        },
        eliminarTarea: (id) => {
            set((s) => ({ tareas: s.tareas.filter((t) => t.id !== id) }));
            avisar('eliminó un entregable');
        },
        reordenarTareas: (desde, hasta) => {
            set((s) => {
                const tareas = [...s.tareas];
                const [movida] = tareas.splice(desde, 1);
                tareas.splice(hasta, 0, movida);
                return { tareas };
            });
            avisar('reordenó sus tareas');
        },
        agregarNota: (nombre, valor, peso) => {
            set((s) => ({ notas: [...s.notas, { id: Date.now(), nombre, valor, peso }] }));
            avisar('registró nota en "' + nombre + '"');
        },
        eliminarNota: (id) => {
            set((s) => ({ notas: s.notas.filter((n) => n.id !== id) }));
            avisar('eliminó una nota');
        },
        sumarMinutoEstudio: () => {
            set((s) => ({ tiempoEstudioMinutos: s.tiempoEstudioMinutos + 1 }));
            avisar('completó 1 min de estudio');
        },
        hidratarEstadoRemoto: (remoto) => {
            isRemoteUpdate = true;
            set(remoto);
            isRemoteUpdate = false;
        }
    };
}, {
    name: 'edupro-zustand-store:' + (sesionActiva || 'invitado'),
    partialize: ({ tareas, notas, tiempoEstudioMinutos }) => ({ tareas, notas, tiempoEstudioMinutos })
}));

useEduStore.subscribe((s, prev) => {
    if (s.tareas !== prev.tareas) renderizarTareas($('input-buscador').value);
    if (s.notas !== prev.notas) renderizarNotas();
    if (s.tareas !== prev.tareas || s.notas !== prev.notas || s.tiempoEstudioMinutos !== prev.tiempoEstudioMinutos) {
        actualizarIndicadores();
        if (!isRemoteUpdate) {
            const { tareas, notas, tiempoEstudioMinutos } = s;
            realtimeChannel.postMessage({ type: 'ZUSTAND_STATE_PUSH', state: { tareas, notas, tiempoEstudioMinutos } });
        }
    }
    if (s.mensajesNoLeidos !== prev.mensajesNoLeidos) {
        $('badge-chat').style.display = s.mensajesNoLeidos > 0 ? 'inline-block' : 'none';
        $('badge-chat').textContent = s.mensajesNoLeidos;
    }
});

// Core Web Vitals
function mostrarVital(id, texto, bien) {
    $(id).textContent = texto;
    $(id).className = 'vital-value ' + (bien ? 'good' : 'warn');
}
function observar(opciones, callback) {
    try { new PerformanceObserver((list) => callback(list.getEntries())).observe(opciones); } catch (e) {}
}
function iniciarMonitorCoreWebVitals() {
    let cls = 0, inp = 0;
    observar({ type: 'largest-contentful-paint', buffered: true }, (entries) => {
        const seg = entries.at(-1).startTime / 1000;
        mostrarVital('vital-lcp', seg.toFixed(2) + ' s', seg <= 2.5);
    });
    observar({ type: 'layout-shift', buffered: true }, (entries) => {
        entries.forEach((e) => { if (!e.hadRecentInput) cls += e.value; });
        mostrarVital('vital-cls', cls.toFixed(3), cls <= 0.1);
    });
    observar({ type: 'event', durationThreshold: 16, buffered: true }, (entries) => {
        entries.forEach((e) => { if (e.interactionId) inp = Math.max(inp, Math.round(e.duration)); });
        mostrarVital('vital-inp', inp + ' ms', inp <= 200);
    });
}

// Interfaz
function mostrarToast(mensaje, tipo = 'info') {
    const toast = document.createElement('div');
    toast.className = 'toast ' + tipo;
    const iconos = { success: '✅', error: '❌', warning: '⚠️', info: '💡' };
    toast.textContent = iconos[tipo] + ' ' + mensaje;
    $('toast-container').appendChild(toast);
    setTimeout(() => {
        toast.classList.add('hiding');
        toast.addEventListener('animationend', () => toast.remove());
    }, 3000);
}

const scrollArea = $('main-scroll-area');
scrollArea.addEventListener('scroll', () => {
    const max = scrollArea.scrollHeight - scrollArea.clientHeight;
    $('scroll-progress-bar').style.transform = 'scaleX(' + (max > 0 ? scrollArea.scrollTop / max : 0) + ')';
}, { passive: true });

function registrarEnFeed(texto) {
    const lista = $('live-feed-list');
    lista.querySelector('.feed-empty')?.remove();
    const li = document.createElement('li');
    li.className = 'feed-item';
    const span = document.createElement('span');
    span.textContent = texto;
    const hora = document.createElement('small');
    hora.textContent = new Date().toLocaleTimeString('es-PE');
    li.append(span, hora);
    lista.prepend(li);
    if (lista.children.length > 6) lista.lastElementChild.remove();
}

// WebSocket y canal entre pestañas
let socket = null;
function estadoWS(clase, texto) {
    $('ws-status-pill').className = 'ws-pill ' + clase;
    $('ws-status-text').textContent = texto;
}
async function iniciarWebSocket() {
    let url = 'wss://echo.websocket.org';
    try { url = (await (await fetch('/api/config')).json()).wsUrl || url; } catch (e) {}
    try {
        socket = new WebSocket(url);
        socket.addEventListener('open', () => { estadoWS('connected', 'WebSocket conectado'); registrarEnFeed('Conexión WebSocket establecida.'); });
        socket.addEventListener('close', () => estadoWS('disconnected', 'WS Desconectado'));
        socket.addEventListener('error', () => estadoWS('disconnected', 'WS Desconectado'));
        socket.addEventListener('message', ({ data }) => {
            try {
                const p = JSON.parse(data);
                if (p.type !== 'WS_PING') return;
                mostrarToast('Eco WebSocket (' + (Date.now() - p.timestamp) + ' ms)', 'success');
                registrarEnFeed('Respuesta WebSocket: "' + p.text + '"');
            } catch (e) {}
        });
    } catch (e) { estadoWS('disconnected', 'WS Desconectado'); }
}

function emitirEventoTiempoReal(evento) {
    realtimeChannel.postMessage(evento);
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(evento));
}

let typingTimeout;
realtimeChannel.addEventListener('message', ({ data }) => {
    const state = useEduStore.getState();
    if (data.type === 'ZUSTAND_STATE_PUSH') state.hidratarEstadoRemoto(data.state);
    if (data.type === 'ZUSTAND_SYNC') registrarEnFeed('🔄 ' + data.detail);
    if (data.type === 'CHAT_MSG') {
        if (data.room === state.salaActual) pintarMensaje(data, false);
        if (!$('vista-realtime').classList.contains('active')) {
            state.incrementarNoLeidos();
            mostrarToast('Mensaje de ' + data.sender + ' en #' + data.room);
        }
        registrarEnFeed('💬 ' + data.sender + ' escribió en #' + data.room);
    }
    if (data.type === 'TYPING' && data.room === state.salaActual) {
        $('typing-indicator').textContent = data.sender + ' está escribiendo...';
        clearTimeout(typingTimeout);
        typingTimeout = setTimeout(() => { $('typing-indicator').textContent = ''; }, 1500);
    }
});

// Chat
const horaCorta = () => new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
const leer = (clave) => JSON.parse(localStorage.getItem(clave)) || [];

function pintarMensaje({ sender, text, time }, esMio) {
    const div = document.createElement('div');
    if (sender === 'Sistema') {
        div.className = 'msg-bubble system';
        div.textContent = text + ' (' + time + ')';
    } else {
        div.className = 'msg-bubble ' + (esMio ? 'mine' : 'other');
        const meta = document.createElement('span');
        meta.className = 'msg-meta';
        meta.textContent = (esMio ? 'Tú' : sender) + ' · ' + time;
        div.append(meta, text);
    }
    $('chat-messages').appendChild(div);
    $('chat-messages').scrollTop = $('chat-messages').scrollHeight;
}
function cargarHistorial(sala) {
    $('chat-messages').innerHTML = '';
    const yo = useEduStore.getState().usuarioActual;
    leer('edupro_chat_' + sala).forEach((m) => pintarMensaje(m, m.sender === yo));
}
document.querySelectorAll('.room-btn').forEach((btn) => btn.addEventListener('click', () => {
    document.querySelectorAll('.room-btn').forEach((b) => b.classList.toggle('active', b === btn));
    useEduStore.getState().setSala(btn.dataset.room);
    $('current-room-title').textContent = btn.textContent;
    cargarHistorial(btn.dataset.room);
}));
$('chat-input').addEventListener('input', () => {
    const { salaActual, usuarioActual } = useEduStore.getState();
    emitirEventoTiempoReal({ type: 'TYPING', room: salaActual, sender: usuarioActual });
});
$('form-chat').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('chat-input').value.trim();
    if (!text) return;
    const { salaActual, usuarioActual } = useEduStore.getState();
    const msg = { sender: usuarioActual, text, time: horaCorta() };
    pintarMensaje(msg, true);
    const clave = 'edupro_chat_' + salaActual;
    localStorage.setItem(clave, JSON.stringify([...leer(clave), msg].slice(-30)));
    emitirEventoTiempoReal({ type: 'CHAT_MSG', room: salaActual, ...msg });
    $('chat-input').value = '';
});
$('btn-ws-ping').addEventListener('click', () => {
    if (socket?.readyState !== WebSocket.OPEN) {
        mostrarToast('Reconectando WebSocket...', 'warning');
        return iniciarWebSocket();
    }
    const user = useEduStore.getState().usuarioActual;
    socket.send(JSON.stringify({ type: 'WS_PING', text: 'Ping de ' + user, timestamp: Date.now() }));
});

// Autenticación (solo para demo)
let authModo = 'login';
$('toggle-text').addEventListener('click', (e) => {
    if (e.target.id !== 'link-toggle') return;
    e.preventDefault();
    authModo = authModo === 'login' ? 'register' : 'login';
    const login = authModo === 'login';
    $('auth-title').textContent = login ? 'Iniciar Sesión' : 'Crear Cuenta';
    $('auth-subtitle').textContent = login ? 'Ingresa tus credenciales para acceder.' : 'Regístrate en EDU Pro.';
    $('btn-auth-submit').textContent = login ? 'Ingresar al Dashboard' : 'Registrarse';
    const link = document.createElement('a');
    link.href = '#';
    link.id = 'link-toggle';
    link.textContent = login ? 'Regístrate aquí' : 'Inicia sesión';
    $('toggle-text').replaceChildren(login ? '¿No tienes una cuenta? ' : '¿Ya tienes cuenta? ', link);
});
$('form-auth').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('auth-email').value.trim().toLowerCase();
    const password = $('auth-password').value;
    const usuarios = leer('edupro_usuarios');
    if (authModo === 'register') {
        if (usuarios.some((u) => u.email.toLowerCase() === email)) return mostrarToast('Correo ya registrado.', 'error');
        localStorage.setItem('edupro_usuarios', JSON.stringify([...usuarios, { email, password }]));
        mostrarToast('¡Registro exitoso! Inicia sesión.', 'success');
        $('link-toggle').click();
        $('form-auth').reset();
    } else if (usuarios.some((u) => u.email.toLowerCase() === email && u.password === password)) {
        localStorage.setItem('edupro_sesion_activa', email);
        location.reload();
    } else {
        mostrarToast('Credenciales incorrectas.', 'error');
    }
});
$('btn-logout').addEventListener('click', () => {
    localStorage.removeItem('edupro_sesion_activa');
    location.reload();
});

// Navegación
const navBotones = document.querySelectorAll('.nav-btn');
function cambiarVista(id) {
    navBotones.forEach((b) => b.classList.toggle('active', b.dataset.target === id));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.toggle('active', c.id === id));
    if (id === 'vista-realtime') useEduStore.getState().resetNoLeidos();
    scrollArea.scrollTop = 0;
}
navBotones.forEach((b) => b.addEventListener('click', () => cambiarVista(b.dataset.target)));

// Tareas y notas
function crearItem(contenido, alEliminar) {
    const li = document.createElement('li');
    const info = document.createElement('div');
    info.append(...contenido);
    const borrar = document.createElement('button');
    borrar.className = 'btn-delete';
    borrar.textContent = '🗑️';
    borrar.setAttribute('aria-label', 'Eliminar');
    borrar.addEventListener('click', () => {
        borrar.disabled = true;
        li.classList.add('removing');
        setTimeout(alEliminar, 280);
    });
    li.append(info, borrar);
    return li;
}
function negrita(texto) {
    const s = document.createElement('strong');
    s.textContent = texto;
    return s;
}
let arrastrada = null;
function renderizarTareas(filtro = '') {
    const items = useEduStore.getState().tareas
        .filter((t) => t.titulo.toLowerCase().includes(filtro.toLowerCase()))
        .map((t, i) => {
            const li = crearItem(
                [negrita('⠿ ' + t.titulo), document.createElement('br'), '📅 F. Límite: ' + t.fecha],
                () => useEduStore.getState().eliminarTarea(t.id)
            );
            if (filtro) return li;
            li.draggable = true;
            li.addEventListener('dragstart', () => { arrastrada = i; li.classList.add('dragging'); });
            li.addEventListener('dragend', () => { arrastrada = null; li.classList.remove('dragging'); });
            li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('drag-over'); });
            li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
            li.addEventListener('drop', (e) => {
                e.preventDefault();
                if (arrastrada !== null && arrastrada !== i) useEduStore.getState().reordenarTareas(arrastrada, i);
            });
            return li;
        });
    $('lista-tareas-render').replaceChildren(...items);
}
function renderizarNotas() {
    const items = useEduStore.getState().notas.map((n) => crearItem(
        [negrita(n.nombre), ' — Nota: ', negrita(n.valor), ' (' + n.peso + '%)'],
        () => useEduStore.getState().eliminarNota(n.id)
    ));
    $('lista-notas-render').replaceChildren(...items);
}
function actualizarIndicadores() {
    const { notas, tareas, tiempoEstudioMinutos } = useEduStore.getState();
    const peso = notas.reduce((a, n) => a + n.peso, 0);
    const suma = notas.reduce((a, n) => a + n.valor * n.peso, 0);
    $('kpi-promedio-global').textContent = (peso ? suma / peso : 0).toFixed(1);
    $('kpi-tareas-conteo').textContent = tareas.length;
    $('kpi-tiempo-estudio').textContent = tiempoEstudioMinutos + ' min';
}
$('form-tareas').addEventListener('submit', (e) => {
    e.preventDefault();
    useEduStore.getState().agregarTarea($('tarea-titulo').value.trim(), $('tarea-fecha').value);
    e.target.reset();
    mostrarToast('Entregable agregado', 'success');
});
$('form-notas').addEventListener('submit', (e) => {
    e.preventDefault();
    useEduStore.getState().agregarNota($('nota-nombre').value.trim(), +$('nota-valor').value, +$('nota-peso').value);
    e.target.reset();
    mostrarToast('Calificación registrada', 'success');
});
$('input-buscador').addEventListener('input', (e) => {
    cambiarVista('vista-tareas');
    renderizarTareas(e.target.value);
});

// Pomodoro
const TOTAL = 25 * 60;
const circunferencia = 2 * Math.PI * 108;
let reloj, restante = TOTAL;
$('pomo-ring-circle').style.strokeDasharray = circunferencia;
function pintarReloj() {
    $('timer-display').textContent = String(Math.floor(restante / 60)).padStart(2, '0') + ':' + String(restante % 60).padStart(2, '0');
    $('pomo-ring-circle').style.strokeDashoffset = circunferencia * (1 - restante / TOTAL);
}
function detenerReloj(corriendo = false) {
    clearInterval(reloj);
    $('btn-pomo-start').disabled = corriendo;
    $('btn-pomo-pause').disabled = !corriendo;
    $('timer-display').classList.toggle('pulsing', corriendo);
}
$('btn-pomo-start').addEventListener('click', () => {
    detenerReloj(true);
    reloj = setInterval(() => {
        restante--;
        if (restante % 60 === 0) useEduStore.getState().sumarMinutoEstudio();
        if (restante <= 0) {
            detenerReloj();
            restante = TOTAL;
            mostrarToast('¡Ciclo terminado!', 'success');
        }
        pintarReloj();
    }, 1000);
});
$('btn-pomo-pause').addEventListener('click', () => detenerReloj());
$('btn-pomo-reset').addEventListener('click', () => { detenerReloj(); restante = TOTAL; pintarReloj(); });

// Inspector
$('btn-ver-store').addEventListener('click', () => {
    const { usuarioActual, tareas, notas, tiempoEstudioMinutos } = useEduStore.getState();
    $('zustand-json-viewer').textContent = JSON.stringify({ usuarioActual, tareas, notas, tiempoEstudioMinutos }, null, 2);
});
$('btn-test-cls').addEventListener('click', () => useEduStore.getState().agregarTarea('Entregable simulado', '2026-12-30'));

// Arranque
if (sesionActiva) {
    const nombre = sesionActiva.split('@')[0];
    useEduStore.getState().setUsuario(nombre);
    $('auth-container').style.display = 'none';
    $('app-container').style.display = 'flex';
    $('user-display-name').textContent = nombre;
    renderizarTareas();
    renderizarNotas();
    actualizarIndicadores();
    cargarHistorial('general');
    iniciarWebSocket();
    iniciarMonitorCoreWebVitals();
}
pintarReloj();
