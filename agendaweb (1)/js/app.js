'use strict';

/* ==========================================================================
   AgendaWeb — Lógica principal en JavaScript puro (sin servidor ni frameworks)
   Todos los eventos viven en el localStorage del navegador bajo la clave
   "agendaweb.eventos".
   ========================================================================== */

const CLAVE_STORAGE = 'agendaweb.eventos';
const CATEGORIAS_VALIDAS = ['Trabajo', 'Personal', 'Estudio', 'Ocio / Deporte'];
const MAX_TITULO = 120;
const MAX_DESCRIPCION = 500;
const RETRASO_BUSQUEDA_MS = 300;

/* Estado en memoria de la aplicación */
let eventos = [];
let idEnEdicion = null;
let textoBusqueda = '';
let categoriaFiltro = '';
let temporizadorBusqueda = null;
let almacenamientoDanado = false;
let accionConfirmadaPendiente = null;

/* Referencias a elementos del DOM */
const formulario = document.getElementById('formulario-evento');
const tituloFormulario = document.getElementById('titulo-formulario');
const campoTitulo = document.getElementById('campo-titulo');
const campoFecha = document.getElementById('campo-fecha');
const campoHora = document.getElementById('campo-hora');
const campoCategoria = document.getElementById('campo-categoria');
const campoDescripcion = document.getElementById('campo-descripcion');
const contadorTitulo = document.getElementById('contador-titulo');
const contadorDescripcion = document.getElementById('contador-descripcion');
const btnGuardar = document.getElementById('btn-guardar');
const btnCancelarEdicion = document.getElementById('btn-cancelar-edicion');

const filtroTexto = document.getElementById('filtro-texto');
const filtroCategoria = document.getElementById('filtro-categoria');
const contadorEventos = document.getElementById('contador-eventos');
const listaEventos = document.getElementById('lista-eventos');
const zonaAvisos = document.getElementById('zona-avisos');

const btnExportar = document.getElementById('btn-exportar');
const btnImportar = document.getElementById('btn-importar');
const inputImportar = document.getElementById('input-importar');

const dialogoConfirmacion = document.getElementById('dialogo-confirmacion');
const dialogoTitulo = document.getElementById('dialogo-titulo');
const dialogoMensaje = document.getElementById('dialogo-mensaje');
const dialogoCancelar = document.getElementById('dialogo-cancelar');
const dialogoConfirmar = document.getElementById('dialogo-confirmar');

const erroresCampos = {
  titulo: document.getElementById('error-titulo'),
  fecha: document.getElementById('error-fecha'),
  hora: document.getElementById('error-hora'),
  categoria: document.getElementById('error-categoria'),
  descripcion: document.getElementById('error-descripcion'),
};

/* ==========================================================================
   1. PERSISTENCIA EN localStorage (únicas dos funciones que acceden a él)
   ========================================================================== */

/**
 * Lee y valida los eventos guardados en localStorage.
 * Si el contenido está dañado (JSON.parse falla o el formato no es un arreglo válido),
 * NO borra nada: informa el error para que el usuario decida qué hacer.
 */
function cargarEventos() {
  let textoGuardado;

  try {
    textoGuardado = localStorage.getItem(CLAVE_STORAGE);
  } catch (error) {
    return {
      ok: false,
      datos: [],
      error: 'No se pudo acceder al almacenamiento local de este navegador.',
    };
  }

  // Si todavía no existe la clave, la app arranca limpia y vacía
  if (textoGuardado === null) {
    return { ok: true, datos: [] };
  }

  let datosParseados;
  try {
    datosParseados = JSON.parse(textoGuardado);
  } catch (error) {
    return {
      ok: false,
      datos: [],
      error:
        'Los datos guardados en localStorage están dañados (JSON inválido). No se borró nada automáticamente.',
    };
  }

  const validacion = validarListaEventos(datosParseados);
  if (!validacion.valido) {
    return {
      ok: false,
      datos: [],
      error:
        'Los datos guardados en localStorage no coinciden con el formato esperado. No se borró nada automáticamente.',
    };
  }

  return { ok: true, datos: validacion.eventos };
}

/**
 * Convierte el arreglo de eventos a texto JSON y lo guarda en localStorage.
 */
function guardarEventos(listaEventos) {
  try {
    const json = JSON.stringify(listaEventos);
    localStorage.setItem(CLAVE_STORAGE, json);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        'No se pudieron guardar los cambios en localStorage (puede estar lleno o bloqueado).',
    };
  }
}

/* ==========================================================================
   2. VALIDACIÓN DEL MODELO DE DATOS Y UTILIDADES
   ========================================================================== */

/**
 * Genera un identificador único con crypto.randomUUID().
 * Incluye un respaldo estándar por si la app se abre en un entorno HTTP sin contexto seguro.
 */
function generarId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Verifica que una fecha tenga formato AAAA-MM-DD y exista realmente en el calendario.
 */
function esFechaValida(fechaStr) {
  if (typeof fechaStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(fechaStr)) {
    return false;
  }
  const partes = fechaStr.split('-').map(Number);
  const anio = partes[0];
  const mes = partes[1];
  const dia = partes[2];

  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return (
    fecha.getUTCFullYear() === anio &&
    fecha.getUTCMonth() + 1 === mes &&
    fecha.getUTCDate() === dia
  );
}

/**
 * Verifica que la hora sea cadena vacía o formato HH:MM válido (00:00 a 23:59).
 */
function esHoraValida(horaStr) {
  if (typeof horaStr !== 'string') {
    return false;
  }
  if (horaStr === '') {
    return true;
  }
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(horaStr);
}

/**
 * Verifica que creadoEn sea una cadena de fecha/hora en formato ISO 8601 válida.
 */
function esFechaIsoValida(isoStr) {
  if (typeof isoStr !== 'string' || isoStr.trim() === '') {
    return false;
  }
  const patronIso =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
  return patronIso.test(isoStr) && !Number.isNaN(Date.parse(isoStr));
}

/**
 * Valida que un objeto cumpla exactamente con el modelo de datos de AgendaWeb.
 */
function validarObjetoEvento(item, indice) {
  const posicion = indice + 1;

  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    return { valido: false, error: 'El elemento #' + posicion + ' no es un objeto válido.' };
  }

  if (typeof item.id !== 'string' || item.id.trim() === '') {
    return { valido: false, error: 'El evento #' + posicion + ' tiene un "id" inválido.' };
  }

  if (typeof item.titulo !== 'string') {
    return { valido: false, error: 'El evento #' + posicion + ' tiene un "titulo" inválido.' };
  }
  const tituloLimpio = item.titulo.trim();
  if (tituloLimpio.length === 0 || tituloLimpio.length > MAX_TITULO) {
    return {
      valido: false,
      error:
        'El evento #' +
        posicion +
        ' debe tener un título obligatorio de máximo ' +
        MAX_TITULO +
        ' caracteres.',
    };
  }

  if (!esFechaValida(item.fecha)) {
    return {
      valido: false,
      error: 'El evento #' + posicion + ' tiene una fecha inválida (usa AAAA-MM-DD).',
    };
  }

  if (!esHoraValida(item.hora)) {
    return {
      valido: false,
      error: 'El evento #' + posicion + ' tiene una hora inválida (usa HH:MM o "").',
    };
  }

  if (typeof item.categoria !== 'string' || !CATEGORIAS_VALIDAS.includes(item.categoria)) {
    return {
      valido: false,
      error: 'El evento #' + posicion + ' tiene una categoría no permitida.',
    };
  }

  if (typeof item.descripcion !== 'string' || item.descripcion.length > MAX_DESCRIPCION) {
    return {
      valido: false,
      error:
        'El evento #' +
        posicion +
        ' tiene una descripción inválida o mayor a ' +
        MAX_DESCRIPCION +
        ' caracteres.',
    };
  }

  if (!esFechaIsoValida(item.creadoEn)) {
    return {
      valido: false,
      error: 'El evento #' + posicion + ' tiene un campo "creadoEn" fuera de formato ISO 8601.',
    };
  }

  return {
    valido: true,
    evento: {
      id: item.id,
      titulo: tituloLimpio,
      fecha: item.fecha,
      hora: item.hora,
      categoria: item.categoria,
      descripcion: item.descripcion,
      creadoEn: item.creadoEn,
    },
  };
}

/**
 * Valida que un arreglo completo (de localStorage o de un archivo importado)
 * cumpla con el modelo de datos y no contenga IDs duplicados.
 */
function validarListaEventos(datos) {
  if (!Array.isArray(datos)) {
    return { valido: false, error: 'El archivo JSON debe contener un arreglo de eventos.' };
  }

  const idsVistos = new Set();
  const eventosValidos = [];

  for (let i = 0; i < datos.length; i += 1) {
    const resultado = validarObjetoEvento(datos[i], i);
    if (!resultado.valido) {
      return { valido: false, error: resultado.error };
    }
    if (idsVistos.has(resultado.evento.id)) {
      return {
        valido: false,
        error: 'El archivo contiene identificadores de evento duplicados.',
      };
    }
    idsVistos.add(resultado.evento.id);
    eventosValidos.push(resultado.evento);
  }

  return { valido: true, eventos: eventosValidos };
}

/**
 * Elimina acentos y pasa a minúsculas para búsquedas insensibles a mayúsculas y tildes.
 */
function normalizarTexto(texto) {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Convierte "AAAA-MM-DD" a "DD/MM/AAAA" sin usar Date() local para evitar desfases de zona horaria.
 */
function formatearFechaMX(fechaIso) {
  const partes = fechaIso.split('-');
  if (partes.length !== 3) {
    return fechaIso;
  }
  return partes[2] + '/' + partes[1] + '/' + partes[0];
}

/**
 * Ordena una copia de los eventos por fecha y hora (los más próximos primero).
 * Si dos eventos comparten fecha, los que tienen hora específica aparecen antes que los que no tienen.
 */
function ordenarEventos(lista) {
  return lista.slice().sort(function (a, b) {
    if (a.fecha !== b.fecha) {
      return a.fecha.localeCompare(b.fecha);
    }
    const horaA = a.hora || '99:99';
    const horaB = b.hora || '99:99';
    if (horaA !== horaB) {
      return horaA.localeCompare(horaB);
    }
    return a.creadoEn.localeCompare(b.creadoEn);
  });
}

/* ==========================================================================
   3. AVISOS Y DIÁLOGO MODAL ACCESIBLE
   ========================================================================== */

/**
 * Muestra un aviso en la barra superior sin usar innerHTML.
 * @param {string} mensaje Texto principal del aviso.
 * @param {'exito'|'error'|'alerta'} tipo Estilo visual y semántico.
 * @param {object} [opciones] Permite botón de acción (ej. restablecer localStorage dañado).
 */
function mostrarAviso(mensaje, tipo, opciones) {
  const config = opciones || {};
  zonaAvisos.replaceChildren();
  zonaAvisos.className = 'zona-avisos aviso-' + tipo;
  zonaAvisos.setAttribute('role', tipo === 'error' ? 'alert' : 'status');

  const textoEl = document.createElement('p');
  textoEl.className = 'aviso-texto';
  textoEl.textContent = mensaje;
  zonaAvisos.appendChild(textoEl);

  const accionesEl = document.createElement('div');
  accionesEl.className = 'aviso-acciones';

  if (config.textoAccion && typeof config.onAccion === 'function') {
    const btnAccion = document.createElement('button');
    btnAccion.type = 'button';
    btnAccion.className = 'boton boton-peligro boton-tarjeta';
    btnAccion.textContent = config.textoAccion;
    btnAccion.addEventListener('click', config.onAccion);
    accionesEl.appendChild(btnAccion);
  }

  if (!config.persistente) {
    const btnCerrar = document.createElement('button');
    btnCerrar.type = 'button';
    btnCerrar.className = 'boton boton-secundario boton-tarjeta';
    btnCerrar.textContent = 'Cerrar';
    btnCerrar.addEventListener('click', ocultarAviso);
    accionesEl.appendChild(btnCerrar);
  }

  if (accionesEl.childNodes.length > 0) {
    zonaAvisos.appendChild(accionesEl);
  }

  zonaAvisos.hidden = false;
}

function ocultarAviso() {
  zonaAvisos.hidden = true;
  zonaAvisos.replaceChildren();
}

/**
 * Abre el diálogo modal nativo para confirmar acciones destructivas o de reemplazo.
 */
function pedirConfirmacion(titulo, mensaje, textoBotonConfirmar, alConfirmar) {
  dialogoTitulo.textContent = titulo;
  dialogoMensaje.textContent = mensaje;
  dialogoConfirmar.textContent = textoBotonConfirmar;
  accionConfirmadaPendiente = alConfirmar;

  if (typeof dialogoConfirmacion.showModal === 'function') {
    dialogoConfirmacion.showModal();
  } else {
    dialogoConfirmacion.setAttribute('open', '');
  }
  dialogoCancelar.focus();
}

function cerrarDialogo() {
  accionConfirmadaPendiente = null;
  if (typeof dialogoConfirmacion.close === 'function') {
    dialogoConfirmacion.close();
  } else {
    dialogoConfirmacion.removeAttribute('open');
  }
}

/* ==========================================================================
   4. RENDERIZADO SEGURO DEL TABLERO (textContent y createElement)
   ========================================================================== */

/**
 * Actualiza el contador con singular y plural correctos según si hay filtro activo.
 */
function actualizarContador(cantidad, hayFiltroActivo) {
  const sustantivo = cantidad === 1 ? 'evento' : 'eventos';
  let participio;

  if (hayFiltroActivo) {
    participio = cantidad === 1 ? 'encontrado' : 'encontrados';
  } else {
    participio = cantidad === 1 ? 'registrado' : 'registrados';
  }

  contadorEventos.textContent = cantidad + ' ' + sustantivo + ' ' + participio;
}

/**
 * Construye el nodo DOM de una tarjeta de evento sin usar innerHTML.
 */
function crearTarjetaEvento(evento) {
  const tarjeta = document.createElement('article');
  tarjeta.className = 'tarjeta-evento';
  if (evento.id === idEnEdicion) {
    tarjeta.classList.add('en-edicion');
  }

  // Fila superior de metadatos limpios: Categoría · DD/MM/AAAA · HH:MM
  const meta = document.createElement('div');
  meta.className = 'tarjeta-metadatos';

  const catEl = document.createElement('span');
  catEl.className = 'tarjeta-categoria';
  catEl.textContent = evento.categoria;
  meta.appendChild(catEl);

  const sepFecha = document.createElement('span');
  sepFecha.className = 'tarjeta-separador';
  sepFecha.setAttribute('aria-hidden', 'true');
  sepFecha.textContent = '·';
  meta.appendChild(sepFecha);

  const fechaEl = document.createElement('time');
  fechaEl.className = 'tarjeta-fecha';
  fechaEl.setAttribute('datetime', evento.fecha);
  fechaEl.textContent = formatearFechaMX(evento.fecha);
  meta.appendChild(fechaEl);

  if (evento.hora !== '') {
    const sepHora = document.createElement('span');
    sepHora.className = 'tarjeta-separador';
    sepHora.setAttribute('aria-hidden', 'true');
    sepHora.textContent = '·';
    meta.appendChild(sepHora);

    const horaEl = document.createElement('span');
    horaEl.className = 'tarjeta-hora';
    horaEl.textContent = evento.hora;
    meta.appendChild(horaEl);
  }

  tarjeta.appendChild(meta);

  // Título del evento (textContent evita inyección de HTML/XSS)
  const tituloEl = document.createElement('h3');
  tituloEl.className = 'tarjeta-titulo';
  tituloEl.textContent = evento.titulo;
  tarjeta.appendChild(tituloEl);

  // Descripción opcional
  if (evento.descripcion.trim() !== '') {
    const descEl = document.createElement('p');
    descEl.className = 'tarjeta-descripcion';
    descEl.textContent = evento.descripcion;
    tarjeta.appendChild(descEl);
  }

  // Botones de acción de la tarjeta
  const acciones = document.createElement('div');
  acciones.className = 'tarjeta-acciones';

  const btnEditar = document.createElement('button');
  btnEditar.type = 'button';
  btnEditar.className = 'boton boton-secundario boton-tarjeta';
  btnEditar.textContent = 'Editar';
  btnEditar.setAttribute('aria-label', 'Editar evento: ' + evento.titulo);
  btnEditar.addEventListener('click', function () {
    iniciarEdicion(evento.id);
  });

  const btnBorrar = document.createElement('button');
  btnBorrar.type = 'button';
  btnBorrar.className = 'boton boton-borrar-tarjeta boton-tarjeta';
  btnBorrar.textContent = 'Borrar';
  btnBorrar.setAttribute('aria-label', 'Borrar evento: ' + evento.titulo);
  btnBorrar.addEventListener('click', function () {
    solicitarBorrado(evento.id);
  });

  acciones.appendChild(btnEditar);
  acciones.appendChild(btnBorrar);
  tarjeta.appendChild(acciones);

  return tarjeta;
}

/**
 * Filtra, ordena y dibuja las tarjetas en el tablero "Mis eventos".
 */
function renderizarTablero() {
  const terminoNormalizado = normalizarTexto(textoBusqueda.trim());
  const hayFiltroActivo = terminoNormalizado !== '' || categoriaFiltro !== '';

  const ordenados = ordenarEventos(eventos);
  const filtrados = ordenados.filter(function (evento) {
    if (categoriaFiltro !== '' && evento.categoria !== categoriaFiltro) {
      return false;
    }
    if (terminoNormalizado !== '') {
      const enTitulo = normalizarTexto(evento.titulo).includes(terminoNormalizado);
      const enDescripcion = normalizarTexto(evento.descripcion).includes(terminoNormalizado);
      return enTitulo || enDescripcion;
    }
    return true;
  });

  actualizarContador(filtrados.length, hayFiltroActivo);
  listaEventos.replaceChildren();

  // Estados vacíos diferenciados según si hay eventos o búsqueda activa
  if (filtrados.length === 0) {
    const vacio = document.createElement('div');
    vacio.className = 'estado-vacio';

    const mensaje = document.createElement('p');
    mensaje.className = 'estado-vacio-mensaje';

    const ayuda = document.createElement('p');
    ayuda.className = 'estado-vacio-ayuda';

    if (eventos.length === 0) {
      mensaje.textContent = 'Aún no tienes eventos registrados.';
      ayuda.textContent = 'Usa el formulario para registrar tu primer evento.';
    } else {
      mensaje.textContent = 'Sin resultados para tu búsqueda.';
      ayuda.textContent = 'Prueba con otras palabras o cambia la categoría seleccionada.';
    }

    vacio.appendChild(mensaje);
    vacio.appendChild(ayuda);
    listaEventos.appendChild(vacio);
    return;
  }

  // DocumentFragment inserta todas las tarjetas en un solo paso para mejor rendimiento
  const fragmento = document.createDocumentFragment();
  for (let i = 0; i < filtrados.length; i += 1) {
    fragmento.appendChild(crearTarjetaEvento(filtrados[i]));
  }
  listaEventos.appendChild(fragmento);
}

/* ==========================================================================
   5. FORMULARIO: VALIDACIÓN, CREACIÓN Y EDICIÓN
   ========================================================================== */

function mostrarErrorCampo(nombre, inputEl, mensaje) {
  erroresCampos[nombre].textContent = mensaje;
  if (mensaje) {
    inputEl.setAttribute('aria-invalid', 'true');
  } else {
    inputEl.removeAttribute('aria-invalid');
  }
}

function limpiarErroresFormulario() {
  mostrarErrorCampo('titulo', campoTitulo, '');
  mostrarErrorCampo('fecha', campoFecha, '');
  mostrarErrorCampo('hora', campoHora, '');
  mostrarErrorCampo('categoria', campoCategoria, '');
  mostrarErrorCampo('descripcion', campoDescripcion, '');
}

function actualizarContadoresCaracteres() {
  contadorTitulo.textContent = campoTitulo.value.length + ' / ' + MAX_TITULO;
  contadorDescripcion.textContent = campoDescripcion.value.length + ' / ' + MAX_DESCRIPCION;
}

/**
 * Valida todos los campos del formulario y muestra los errores junto a cada campo.
 */
function validarFormulario() {
  limpiarErroresFormulario();

  let esValido = true;
  let primerCampoInvalido = null;

  const titulo = campoTitulo.value.trim();
  const fecha = campoFecha.value.trim();
  const hora = campoHora.value.trim();
  const categoria = campoCategoria.value;
  const descripcion = campoDescripcion.value;

  if (titulo === '') {
    mostrarErrorCampo('titulo', campoTitulo, 'Escribe un título para el evento.');
    esValido = false;
    primerCampoInvalido = primerCampoInvalido || campoTitulo;
  } else if (titulo.length > MAX_TITULO) {
    mostrarErrorCampo(
      'titulo',
      campoTitulo,
      'El título no puede superar los ' + MAX_TITULO + ' caracteres.'
    );
    esValido = false;
    primerCampoInvalido = primerCampoInvalido || campoTitulo;
  }

  if (fecha === '') {
    mostrarErrorCampo('fecha', campoFecha, 'Selecciona una fecha para el evento.');
    esValido = false;
    primerCampoInvalido = primerCampoInvalido || campoFecha;
  } else if (!esFechaValida(fecha)) {
    mostrarErrorCampo('fecha', campoFecha, 'Ingresa una fecha válida.');
    esValido = false;
    primerCampoInvalido = primerCampoInvalido || campoFecha;
  }

  if (!esHoraValida(hora)) {
    mostrarErrorCampo('hora', campoHora, 'Ingresa una hora válida en formato HH:MM.');
    esValido = false;
    primerCampoInvalido = primerCampoInvalido || campoHora;
  }

  if (!CATEGORIAS_VALIDAS.includes(categoria)) {
    mostrarErrorCampo('categoria', campoCategoria, 'Selecciona una categoría de la lista.');
    esValido = false;
    primerCampoInvalido = primerCampoInvalido || campoCategoria;
  }

  if (descripcion.length > MAX_DESCRIPCION) {
    mostrarErrorCampo(
      'descripcion',
      campoDescripcion,
      'La descripción no puede superar los ' + MAX_DESCRIPCION + ' caracteres.'
    );
    esValido = false;
    primerCampoInvalido = primerCampoInvalido || campoDescripcion;
  }

  if (primerCampoInvalido) {
    primerCampoInvalido.focus();
  }

  return esValido;
}

/**
 * Carga un evento existente en el formulario para editarlo.
 */
function iniciarEdicion(id) {
  const evento = eventos.find(function (item) {
    return item.id === id;
  });
  if (!evento) {
    return;
  }

  idEnEdicion = evento.id;
  limpiarErroresFormulario();

  campoTitulo.value = evento.titulo;
  campoFecha.value = evento.fecha;
  campoHora.value = evento.hora;
  campoCategoria.value = evento.categoria;
  campoDescripcion.value = evento.descripcion;
  actualizarContadoresCaracteres();

  tituloFormulario.textContent = 'Editar evento';
  btnGuardar.textContent = 'Guardar cambios';
  btnCancelarEdicion.hidden = false;

  renderizarTablero();
  formulario.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  campoTitulo.focus();
}

/**
 * Sale del modo edición y restablece el formulario vacío.
 */
function cancelarEdicion() {
  idEnEdicion = null;
  formulario.reset();
  limpiarErroresFormulario();
  actualizarContadoresCaracteres();

  tituloFormulario.textContent = 'Nuevo evento';
  btnGuardar.textContent = 'Guardar evento';
  btnCancelarEdicion.hidden = true;

  renderizarTablero();
}

/**
 * Persiste una nueva lista de eventos, verificando primero si existían datos dañados
 * para nunca sobrescribirlos sin consentimiento explícito.
 */
function persistirConResguardo(nuevaLista, mensajeExito, alCompletar) {
  const ejecutarGuardado = function () {
    const resultado = guardarEventos(nuevaLista);
    if (!resultado.ok) {
      mostrarAviso(resultado.error, 'error');
      return;
    }
    almacenamientoDanado = false;
    eventos = nuevaLista;
    if (typeof alCompletar === 'function') {
      alCompletar();
    }
    renderizarTablero();
    mostrarAviso(mensajeExito, 'exito');
  };

  if (almacenamientoDanado) {
    pedirConfirmacion(
      'Sobrescribir datos dañados',
      'El contenido anterior de localStorage está dañado. Si guardas ahora, se reemplazará por los datos actuales. ¿Deseas continuar?',
      'Sobrescribir y guardar',
      ejecutarGuardado
    );
    return;
  }

  ejecutarGuardado();
}

/**
 * Maneja el envío del formulario tanto para crear un evento nuevo como para editar uno existente.
 */
function manejarEnvioFormulario(eventoDOM) {
  eventoDOM.preventDefault();

  if (!validarFormulario()) {
    return;
  }

  const datosLimpios = {
    titulo: campoTitulo.value.trim(),
    fecha: campoFecha.value.trim(),
    hora: campoHora.value.trim(),
    categoria: campoCategoria.value,
    descripcion: campoDescripcion.value.trim(),
  };

  if (idEnEdicion !== null) {
    const listaActualizada = eventos.map(function (item) {
      if (item.id !== idEnEdicion) {
        return item;
      }
      // Al editar, se conservan el id y la fecha original de creación (creadoEn)
      return {
        id: item.id,
        titulo: datosLimpios.titulo,
        fecha: datosLimpios.fecha,
        hora: datosLimpios.hora,
        categoria: datosLimpios.categoria,
        descripcion: datosLimpios.descripcion,
        creadoEn: item.creadoEn,
      };
    });

    persistirConResguardo(listaActualizada, 'Evento actualizado correctamente.', function () {
      cancelarEdicion();
    });
    return;
  }

  const nuevoEvento = {
    id: generarId(),
    titulo: datosLimpios.titulo,
    fecha: datosLimpios.fecha,
    hora: datosLimpios.hora,
    categoria: datosLimpios.categoria,
    descripcion: datosLimpios.descripcion,
    creadoEn: new Date().toISOString(),
  };

  const listaConNuevo = eventos.concat([nuevoEvento]);
  persistirConResguardo(listaConNuevo, 'Evento guardado en tu agenda.', function () {
    formulario.reset();
    limpiarErroresFormulario();
    actualizarContadoresCaracteres();
  });
}

/* ==========================================================================
   6. BORRADO DE EVENTOS CON CONFIRMACIÓN
   ========================================================================== */

function solicitarBorrado(id) {
  const evento = eventos.find(function (item) {
    return item.id === id;
  });
  if (!evento) {
    return;
  }

  pedirConfirmacion(
    'Borrar evento',
    '¿Seguro que quieres borrar el evento "' + evento.titulo + '"? Esta acción no se puede deshacer.',
    'Sí, borrar',
    function () {
      const listaRestante = eventos.filter(function (item) {
        return item.id !== id;
      });
      const resultado = guardarEventos(listaRestante);
      if (!resultado.ok) {
        mostrarAviso(resultado.error, 'error');
        return;
      }
      eventos = listaRestante;
      if (idEnEdicion === id) {
        cancelarEdicion();
      } else {
        renderizarTablero();
      }
      mostrarAviso('Evento borrado.', 'exito');
    }
  );
}

/* ==========================================================================
   7. EXPORTAR E IMPORTAR RESPALDO JSON
   ========================================================================== */

/**
 * Descarga todos los eventos en un archivo "agendaweb-eventos.json" con sangría de 2 espacios.
 */
function exportarEventosJSON() {
  const contenido = JSON.stringify(eventos, null, 2);
  const blob = new Blob([contenido], { type: 'application/json;charset=utf-8' });
  const urlTemporal = URL.createObjectURL(blob);

  const enlace = document.createElement('a');
  enlace.href = urlTemporal;
  enlace.download = 'agendaweb-eventos.json';
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  URL.revokeObjectURL(urlTemporal);

  mostrarAviso('Archivo "agendaweb-eventos.json" descargado.', 'exito');
}

/**
 * Lee, parsea y valida un archivo .json antes de pedir confirmación para reemplazar los eventos.
 */
function manejarArchivoImportado(archivo) {
  if (!archivo) {
    return;
  }

  const lector = new FileReader();

  lector.onload = function () {
    const texto = typeof lector.result === 'string' ? lector.result : '';
    let datosParseados;

    try {
      datosParseados = JSON.parse(texto);
    } catch (error) {
      mostrarAviso(
        'El archivo seleccionado no es un JSON válido. Tus eventos actuales no se modificaron.',
        'error'
      );
      return;
    }

    const validacion = validarListaEventos(datosParseados);
    if (!validacion.valido) {
      mostrarAviso(
        'No se pudo importar el archivo: ' +
          validacion.error +
          ' Tus eventos actuales no se modificaron.',
        'error'
      );
      return;
    }

    const cantidadNueva = validacion.eventos.length;
    const etiquetaNueva = cantidadNueva === 1 ? '1 evento' : cantidadNueva + ' eventos';
    const etiquetaActual = eventos.length === 1 ? '1 evento actual' : eventos.length + ' eventos actuales';

    pedirConfirmacion(
      'Reemplazar eventos actuales',
      'Se importarán ' +
        etiquetaNueva +
        ' desde "' +
        archivo.name +
        '" y se REEMPLAZARÁN tus ' +
        etiquetaActual +
        '. ¿Deseas continuar?',
      'Sí, reemplazar',
      function () {
        const resultado = guardarEventos(validacion.eventos);
        if (!resultado.ok) {
          mostrarAviso(resultado.error, 'error');
          return;
        }
        almacenamientoDanado = false;
        eventos = validacion.eventos;
        if (idEnEdicion !== null) {
          cancelarEdicion();
        } else {
          renderizarTablero();
        }
        mostrarAviso('Se importaron ' + etiquetaNueva + ' correctamente.', 'exito');
      }
    );
  };

  lector.onerror = function () {
    mostrarAviso(
      'Ocurrió un error al leer el archivo. Tus eventos actuales no se modificaron.',
      'error'
    );
  };

  lector.readAsText(archivo, 'UTF-8');
}

/* ==========================================================================
   8. INICIALIZACIÓN Y ESCUCHADORES DE EVENTOS
   ========================================================================== */

function registrarEventosUI() {
  formulario.addEventListener('submit', manejarEnvioFormulario);
  btnCancelarEdicion.addEventListener('click', cancelarEdicion);

  // Limpiar errores y actualizar contadores mientras el usuario escribe
  campoTitulo.addEventListener('input', function () {
    actualizarContadoresCaracteres();
    if (campoTitulo.getAttribute('aria-invalid') === 'true') {
      mostrarErrorCampo('titulo', campoTitulo, '');
    }
  });

  campoFecha.addEventListener('change', function () {
    if (campoFecha.getAttribute('aria-invalid') === 'true') {
      mostrarErrorCampo('fecha', campoFecha, '');
    }
  });

  campoHora.addEventListener('change', function () {
    if (campoHora.getAttribute('aria-invalid') === 'true') {
      mostrarErrorCampo('hora', campoHora, '');
    }
  });

  campoCategoria.addEventListener('change', function () {
    if (campoCategoria.getAttribute('aria-invalid') === 'true') {
      mostrarErrorCampo('categoria', campoCategoria, '');
    }
  });

  campoDescripcion.addEventListener('input', function () {
    actualizarContadoresCaracteres();
    if (campoDescripcion.getAttribute('aria-invalid') === 'true') {
      mostrarErrorCampo('descripcion', campoDescripcion, '');
    }
  });

  // Buscador en vivo con espera (debounce) de 300 ms después de la última tecla
  filtroTexto.addEventListener('input', function () {
    clearTimeout(temporizadorBusqueda);
    temporizadorBusqueda = setTimeout(function () {
      textoBusqueda = filtroTexto.value;
      renderizarTablero();
    }, RETRASO_BUSQUEDA_MS);
  });

  // Filtro inmediato por categoría
  filtroCategoria.addEventListener('change', function () {
    categoriaFiltro = filtroCategoria.value;
    renderizarTablero();
  });

  // Exportación e importación de respaldo JSON
  btnExportar.addEventListener('click', exportarEventosJSON);
  btnImportar.addEventListener('click', function () {
    inputImportar.click();
  });
  inputImportar.addEventListener('change', function () {
    const archivo = inputImportar.files && inputImportar.files[0];
    manejarArchivoImportado(archivo);
    // Se limpia el valor para poder seleccionar el mismo archivo nuevamente si el usuario lo intenta otra vez
    inputImportar.value = '';
  });

  // Controles del diálogo modal de confirmación
  dialogoCancelar.addEventListener('click', cerrarDialogo);
  dialogoConfirmar.addEventListener('click', function () {
    const accion = accionConfirmadaPendiente;
    cerrarDialogo();
    if (typeof accion === 'function') {
      accion();
    }
  });
  dialogoConfirmacion.addEventListener('cancel', function () {
    accionConfirmadaPendiente = null;
  });
}

function inicializarApp() {
  registrarEventosUI();
  actualizarContadoresCaracteres();

  const carga = cargarEventos();
  if (!carga.ok) {
    almacenamientoDanado = true;
    eventos = [];
    mostrarAviso(carga.error, 'alerta', {
      persistente: true,
      textoAccion: 'Restablecer almacenamiento',
      onAccion: function () {
        pedirConfirmacion(
          'Restablecer almacenamiento dañado',
          'Esto borrará el contenido dañado guardado en localStorage y dejará la agenda vacía. ¿Deseas continuar?',
          'Sí, restablecer',
          function () {
            const resultado = guardarEventos([]);
            if (!resultado.ok) {
              mostrarAviso(resultado.error, 'error');
              return;
            }
            almacenamientoDanado = false;
            eventos = [];
            renderizarTablero();
            mostrarAviso('Almacenamiento restablecido correctamente.', 'exito');
          }
        );
      },
    });
  } else {
    eventos = carga.datos;
  }

  renderizarTablero();
}

// Arranca la aplicación en cuanto el script (con atributo defer) termina de cargar el DOM
inicializarApp();
