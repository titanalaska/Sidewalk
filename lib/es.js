// Sidewalk in Spanish (Matt, 10/9/26: eighteen of the crew stay the winter).
// The SCREEN is translated, never the code: a dictionary of the English the
// app renders, laid over the page's text nodes and a few attributes, and an
// observer that translates every later change as it lands. Lifted from
// Groundwork (9/23/26), which has run this way across every screen since.
// Display only: anything a person typed (site and zone names, notes, people's
// names) sits under data-no-es and is never touched; the server never sees a
// Spanish word. Spec: docs/superpowers/specs/2026-10-09-spanish-design.md
var SnowEs = (function () {
  'use strict';
  var KEY = 'snow-lang';           // this phone's choice. Named once, never renamed.
  var FALLBACK_KEY = 'wolf-lang';  // Groundwork's, same origin, same crew: read once when KEY is unset.
  var lang = 'en';

  // English as the code renders it -> Spanish. tú, never usted. Keys are matched
  // whole (word-bounded), longest first, so a short row can never bite into a
  // longer phrase. A phrase built with a number or a name goes to ES_RULES.
  var ES = {
    // --- the shell (index.html) and lib/api.js
    'Loading…': 'Cargando…',
    'Share': 'Compartir',
    'Sign out': 'Cerrar sesión',
    "Backend out of date. Tell Matt: the app and the server don't match.":
      'El servidor está desactualizado. Dile a Matt: la app y el servidor no coinciden.',
    "Couldn't reach the server. Not saved, try again.": 'No se pudo conectar con el servidor. No se guardó, inténtalo de nuevo.',
    "Couldn't reach the server. Try again.": 'No se pudo conectar con el servidor. Intenta de nuevo.',
    "Couldn't reach the server": 'No se pudo conectar con el servidor',
    'The server sent something unreadable. Try again.': 'El servidor envió algo ilegible. Intenta de nuevo.',
    'Unexpected reply from the server.': 'Respuesta inesperada del servidor.',
    'Too many wrong PINs. Wait': 'Demasiados PIN incorrectos. Espera',
    'Wrong PIN.': 'PIN incorrecto.',
    'PIN is 4 digits.': 'El PIN tiene 4 dígitos.',
    '(waiting for approval)': '(esperando aprobación)',
    'Type your first and last name and choose a 4-digit PIN. Matt approves it here in Shovel Command. Then sign in with your name and this PIN.':
      'Escribe tu nombre y apellido y elige un PIN de 4 dígitos. Matt lo aprueba aquí en Shovel Command. Después inicia sesión con tu nombre y este PIN.',
    'Your access is still waiting for Matt to approve it.': 'Tu acceso todavía está esperando que Matt lo apruebe.',
    'Your access is not approved.': 'Tu acceso no está aprobado.',
    "That name is already on the list. If it's you, go back and pick it. If not, add your second last name or a middle initial.":
      'Ese nombre ya está en la lista. Si eres tú, regresa y elígelo. Si no, agrega tu segundo apellido o una inicial.',
    'That name was not approved. Talk to Matt.': 'Ese nombre no fue aprobado. Habla con Matt.',
    'That request is gone. Pull the list again.': 'Esa solicitud ya no existe. Vuelve a cargar la lista.',
    'Try again': 'Intentar de nuevo',
    'try again': 'inténtalo de nuevo',
    'no signal': 'sin señal',
    // --- sign in and access (lib/app.js showSignIn, showNotOnRoster, showPending, request access)
    'Sign in': 'Iniciar sesión',
    "Pick your name, then your PIN. If you use Titan Inventory, it's the same PIN.": 'Elige tu nombre y luego tu PIN. Si usas Titan Inventory, es el mismo PIN.',
    // a new person types their name (Matt, 10/20/26)
    'Not on the list?': '¿No estás en la lista?',
    'Type your name': 'Escribe tu nombre',
    'Your first and last name': 'Tu nombre y apellido',
    'Type your first and last name.': 'Escribe tu nombre y apellido.',
    'Your name': 'Tu nombre',
    'Loading names…': 'Cargando nombres…',
    'Choose your name.': 'Elige tu nombre.',
    'Choose your name': 'Elige tu nombre',
    "Couldn't load names": 'No se pudieron cargar los nombres',
    'First time: Choose a 4-digit PIN': 'Primera vez: elige un PIN de 4 dígitos',
    'Choose a 4-digit PIN': 'Elige un PIN de 4 dígitos',
    'Position': 'Puesto',
    'Sidewalk crew': 'Cuadrilla de banquetas',
    'Send request': 'Enviar solicitud',
    'Name is required.': 'El nombre es obligatorio.',
    'Request sent': 'Solicitud enviada',
    'Matt approves it in Shovel Command. Then come back, pick your name and sign in with your PIN.': 'Matt la aprueba en Shovel Command. Después regresa, elige tu nombre e inicia sesión con tu PIN.',
    'Back to sign in': 'Volver a iniciar sesión',
    'Back': 'Atrás',
    'Could not check for a new post:': 'No se pudo buscar un aviso nuevo:',
    // --- the tabs the crew see (Board, Log and Roster are Matt's and stay English)
    'Storm': 'Tormenta',
    'Tonight': 'Esta noche',
    'Routes': 'Rutas',
    'Sites': 'Sitios',
    // --- Routes and Sites lists, the site map page (lib/app.js, lib/mapview.js)
    'Map': 'Mapa',
    'No routes yet.': 'Todavía no hay rutas.',
    'No sites yet.': 'Todavía no hay sitios.',
    'No customer yet': 'Sin cliente todavía',
    // the Sites tab's search box (placeholder + aria-label) and its empty line (Matt, 11/15/26); the bare words All and Clear are rules below
    'Search sites': 'Buscar sitios',
    'No sites match': 'Ningún sitio coincide',
    'Materials:': 'Materiales:',
    // the Storm tab's Materials box (season material counter, 12/17/26)
    'Counting…': 'Contando…',
    'No customer': 'Sin cliente',
    '(archived)': '(archivado)',
    'Could not count the materials.': 'No se pudieron contar los materiales.',
    'No ice melt or sand on any Site card this season.': 'No hay derretidor de hielo ni arena en ninguna tarjeta de sitio esta temporada.',
    'Aerial photo unavailable. The zones below are still right.': 'Foto aérea no disponible. Las zonas de abajo siguen siendo correctas.',
    "The map couldn't load on this phone. Use the site notes.": 'El mapa no se pudo cargar en este teléfono. Usa las notas del sitio.',
    'Map not drawn yet': 'Mapa aún no dibujado',
    // map taps (10/19/26): a tap that reaches two zones asks which (lib/mapview.js showPick)
    'Which zone?': '¿Qué zona?',
    // outlines on demand (10/9/26): a site map whose outlines this phone has not kept yet
    'Loading map…': 'Cargando mapa…',
    "This map hasn't been opened on this phone yet. It needs signal the first time.": 'Este mapa todavía no se ha abierto en este teléfono. La primera vez necesita señal.',
    "Matt hasn't drawn this site's zones. Use the site notes for now.": 'Matt todavía no ha dibujado las zonas de este sitio. Usa las notas del sitio por ahora.',
    'Sidewalk': 'Banqueta',
    'Clear 4 ft back': 'Despejar 4 pies (1.2 m)', // the orange type's label (lib/mapview.js TYPES.hand), Matt 11/12/26
    'Heated: check only, no melt': 'Calefaccionado: solo revisar, sin derretidor',
    'Snow storage': 'Depósito de nieve',
    'Do not touch': 'No tocar',
    'Priority: do first': 'Prioridad: hacer primero',
    'Priority:': 'Prioridad:',
    'Photo: City 2024': 'Foto: Ciudad 2024',
    'Photo: Esri': 'Foto: Esri',
    // --- Tonight for the crew (lib/boardui.js renderTonight)
    'Tonight:': 'Esta noche:',
    "You're not on a route this shift": 'No estás en una ruta este turno',
    "Here is everyone's.": 'Aquí está la de todos.',
    'Your route': 'Tu ruta',
    'Not posted yet for this shift': 'Todavía no publicado para este turno',
    "Matt hasn't posted the crews yet. Check back, or call your lead.": 'Matt todavía no ha publicado las cuadrillas. Vuelve a revisar o llama a tu líder.',
    'Nobody yet': 'Nadie todavía',
    'Refresh': 'Actualizar',
    'Your card': 'Tu tarjeta',
    // --- Snow alerts (crew notifications, lib/push.js): the Tonight card, the Your card row, the toasts. The plan's own words
    // (11/9/26 plan, Task 8), tú. Crew read owed.
    'Get snow alerts on this phone': 'Recibe alertas de nieve en este teléfono',
    'Turn on notifications': 'Activar notificaciones',
    'To get snow alerts on an iPhone, add Shovel Command to your home screen first: Share, then Add to Home Screen.':
      'Para recibir alertas de nieve en un iPhone, primero agrega Shovel Command a tu pantalla de inicio: Compartir y luego Agregar a inicio.',
    "Notifications are blocked for Shovel Command in this phone's settings.": 'Las notificaciones de Shovel Command están bloqueadas en la configuración de este teléfono.',
    'Snow alerts on this phone: on': 'Alertas de nieve en este teléfono: activadas',
    'Snow alerts on this phone: off': 'Alertas de nieve en este teléfono: desactivadas',
    'Turn on': 'Activar',
    'Turn off': 'Desactivar',
    'Snow alerts are on.': 'Alertas de nieve activadas.',
    'Snow alerts are off.': 'Alertas de nieve desactivadas.',
    'Snow alerts are not set up yet.': 'Las alertas de nieve todavía no están configuradas.',
    // --- Notify the crew (crew notifications, Task 9: the dispatcher's side, lib/shiftlogui.js notifyHtml, lib/app.js roster). Draft, tú;
    // Matt's / the dispatcher's read owed.
    'Notify the crew': 'Avisar a la cuadrilla',
    'Send': 'Enviar',
    'Sending…': 'Enviando…',
    // The Notify box gap (11/27/26): the count line when nobody had alerts on at sign-in (the box still offers Send). Read owed.
    'When this app opened, nobody had them on.': 'Cuando se abrió la app, nadie las tenía activadas.',
    'Snow tonight. Open Shovel Command for your route.': 'Nieve esta noche. Abre Shovel Command para ver tu ruta.',
    "Couldn't reach the server. It may not have gone out: tap Notify the crew again.": 'No se pudo conectar con el servidor. Puede que no haya salido: toca Avisar a la cuadrilla otra vez.',
    'Snow alerts: off': 'Alertas de nieve: desactivadas',
    'Snow alerts on': 'Alertas de nieve activadas',
    'LEAD': 'LÍDER',
    'Lead': 'Líder',
    'posted': 'publicado',
    // --- the Storm tab (lib/shiftlogui.js): states, the head, walks, problems, the site card
    'Cleared': 'Despejado',
    'Treated': 'Tratado',
    'Problem': 'Problema',
    'Problem:': 'Problema:',
    'Problems': 'Problemas',
    'Checked': 'Revisado',
    'Not done': 'Pendiente',
    'Done': 'Listo',
    'Touched': 'Tocado',
    'Whole site': 'Todo el sitio',
    'Checking for a storm…': 'Buscando una tormenta…',
    "Can't reach the server. Trying again.": 'No se puede conectar con el servidor. Intentando de nuevo.',
    'Shifts worked': 'Turnos trabajados',
    'Storm open': 'Tormenta abierta',
    'Check night open': 'Noche de revisión abierta',   // draft, crew read owed
    'Snowing': 'Nevando',
    'Snow stopped': 'Nieve detenida',
    'No storm open': 'No hay tormenta abierta',
    // Dispatcher-only storm controls (11/27/26): the line under 'No storm open' on a crew or lead phone (crew read owed).
    'The dispatcher starts the storm or check night.': 'El despachador empieza la tormenta o la noche de revisión.',
    'Not saved: try again': 'No se guardó: inténtalo de nuevo',
    'Not saved: no signal': 'No se guardó: sin señal',
    'Not saved:': 'No se guardó:',
    'Not saved.': 'No se guardó.',
    'Retry': 'Reintentar',
    'Undo': 'Deshacer',
    "It's still snowing: treated anyway": 'Sigue nevando: tratado de todos modos',
    "It's still snowing: sanded anyway": 'Sigue nevando: con arena de todos modos',
    'Sand only, no salt': 'Solo arena, sin sal',
    'Sanded': 'Con arena',
    'New concrete: sand only, no salt': 'Concreto nuevo: solo arena, sin sal',
    'What is the problem?': '¿Cuál es el problema?',
    'Save': 'Guardar',
    'Saved': 'Guardado',
    'Cancel': 'Cancelar',
    'Close': 'Cerrar',
    'Open photo': 'Abrir foto',
    'Pass': 'Pasada',
    'pass': 'pasada',
    'Clean again': 'Limpiar de nuevo',
    // Site done / Site treated (Matt, 11/13/26): the two buttons, the walk list's toggle, the toast of a second phone's tap. The lines with a number are rules below.
    'Site done': 'Sitio terminado',
    'Site treated': 'Sitio tratado',
    'Show walks': 'Ver recorridos',
    'Hide walks': 'Ocultar recorridos',
    'Already done': 'Ya est\u00e1 hecho',
    // the server's three refusals of the two actions (the phone sends a good kind and batch, so the first two are a safety net)
    'Pick Site done or Site treated': 'Elige Sitio terminado o Sitio tratado',
    'Bad batch id': 'Identificador de lote no v\u00e1lido',
    'That tap is not in this storm': 'Esa marca no est\u00e1 en esta tormenta',
    'Yes, clean again': 'Sí, limpiar de nuevo',
    'Site card': 'Tarjeta del sitio',
    // site times (Matt, 11/10/26): the single words Arrived / Left / In / Out / Shift are rules below (exact text nodes), never rows
    'Set times': 'Poner horas',
    'typed by': 'escrito por',
    'Type a start, a finish, or both': 'Escribe una entrada, una salida, o las dos',
    'Leave a box blank to keep that side as the crew tapped it.': 'Deja una casilla en blanco para conservar ese lado como lo tocó la cuadrilla.',
    'Times not saved': 'No se guardaron las horas',
    // shift times (Matt, 11/11/26): the single word Ended is a rule below (an exact text node), never a row
    'Your shift': 'Tu turno',
    'Start shift': 'Empezar turno',
    'End shift': 'Terminar turno',
    'Set shift': 'Poner turno',
    'On the clock since': 'En turno desde',
    'Undo start': 'Deshacer inicio',
    'Undo end': 'Deshacer final',
    'Ask the dispatcher to put you on a route.': 'Pídele al despachador que te ponga en una ruta.',
    'Nothing to change: it was already recorded': 'Nada que cambiar: ya estaba registrado',
    'Shift not saved': 'No se guardó el turno',
    'Held: not shown for a shift this old': 'Registrado: no se muestra para un turno tan antiguo',
    'Site card saved': 'Tarjeta del sitio guardada',
    'Site card for': 'Tarjeta del sitio para',
    'No sites on this route.': 'No hay sitios en esta ruta.',
    'Snow map': 'Mapa de nieve',
    'Hide map': 'Ocultar mapa',
    // the Snow map card's fixes (12/10/26): a closed card says what it is; a map that could not open says so, and why
    'Show map': 'Mostrar mapa',
    'Forecast snow at every site, on a map.': 'Pronóstico de nieve en cada sitio, en un mapa.',
    'Loading the map…': 'Cargando el mapa…',
    "The map couldn't load on this phone.": 'El mapa no se pudo cargar en este teléfono.',
    "The map file didn't download.": 'El archivo del mapa no se descargó.',
    'The map file took too long to download.': 'El archivo del mapa tardó demasiado en descargarse.',
    "This phone's map graphics (WebGL) are off.": 'Los gráficos de mapa de este teléfono (WebGL) están apagados.',
    'Tap a dot.': 'Toca un punto.',
    'No forecast': 'Sin pronóstico',
    'Forecast ~': 'Pronóstico ~',
    'Measured': 'Medido',
    'No reading yet': 'Sin lectura todavía',
    'Depth:': 'Profundidad:',
    'Not posted': 'No publicado',
    'Last tap': 'Último toque',
    'No taps yet': 'Sin toques todavía',
    'Night shift': 'Turno de noche',
    'Day shift': 'Turno de día',
    "You're not on tonight's posted Board.": 'No estás en el tablero publicado de esta noche.',
    'You can see the routes, but not mark walks. If Matt just added you, ask him to Post again.': 'Puedes ver las rutas, pero no marcar recorridos. Si Matt te acaba de agregar, pídele que vuelva a publicar.',
    'Ask your lead. To help out on another route, open the other routes below.': 'Pregunta a tu líder. Para ayudar en otra ruta, abre las otras rutas abajo.',
    'Hide other routes': 'Ocultar otras rutas',
    'Other routes': 'Otras rutas',
    'Still saving the last card… try again in a moment': 'Todavía se está guardando la última tarjeta… inténtalo en un momento',
    'Snow depth (in)': 'Profundidad de nieve (pulg)',
    'Materials used': 'Materiales usados',
    'Needed:': 'Se necesita:',
    'minutes': 'minutos',
    'Notes': 'Notas',
    // Print sheets ends with the night's Crew times (11/11/26)
    'Crew times here cover the last three shifts only. Earlier nights, if any were recorded, are in the saved sheets.': 'Aqu\u00ed las horas del equipo cubren solo los tres \u00faltimos turnos. Las noches anteriores, si se registraron, est\u00e1n en las hojas guardadas.',
    'Crew times here cover the last three shifts only. Earlier nights are saved when the storm ends.': 'Aqu\u00ed las horas del equipo cubren solo los tres \u00faltimos turnos. Las noches anteriores se guardan cuando termina la tormenta.',
    'Not started': 'Sin empezar',
    // M4 (final review): the refusals the start/stop-times actions send a crew phone, shown after "Not saved: " (tu register).
    'No storm is open': 'No hay una tormenta abierta',
    'Arrived or Left': 'Llegu\u00e9 o Sal\u00ed',
    'Unknown site': 'Sitio desconocido',
    // Crew training (12/9/26, Task 7): the record page's labels (lib/trainsheet.js) and the server's training refusals, shown after "Not saved:".
    // The statements and check-off names carry their own Spanish (lib/trainbank.js) and sit under data-no-es. Tú, Mexican.
    'Prepared by Matt Walsh': 'Preparado por Matt Walsh',
    // Print training (Task 11): the trainers' Print button's view.
    'Print training': 'Imprimir capacitación',
    'No training on this day.': 'No hubo capacitación este día.',
    "The training sheet couldn't be built on this phone. Try again.": 'No se pudo armar la hoja de capacitación en este teléfono. Inténtalo de nuevo.',
    'Crew training': 'Capacitación de la cuadrilla',
    'Crew training: the whole season': 'Capacitación de la cuadrilla: toda la temporada',
    'Topics': 'Temas',
    'Trainers': 'Capacitadores',
    'Key': 'Respuestas',
    'Nobody on the training list yet.': 'Todavía no hay nadie en la lista de capacitación.',
    'No crew card': 'No hay tarjeta de cuadrilla',
    'Send 1 to 30 answers': 'Envía de 1 a 30 respuestas',
    'Unknown quiz': 'Examen desconocido',
    'Unknown level': 'Nivel desconocido',
    'Unknown statement': 'Afirmación desconocida',
    'Said must be yes or no': 'La respuesta debe ser sí o no',
    'On must be yes or no': 'La marca debe ser sí o no',
    'Try must be a whole number from 1 to 50': 'El intento debe ser un número entero de 1 a 50',
    'Unknown check-off item': 'Punto de revisión desconocido',
    'Not on the training list': 'No está en la lista de capacitación',
    'Here can be ticked only for today': 'Presente solo se puede marcar para hoy',   // the Here chip on a picked past day (12/11/26), DRAFT
    // The crew's own Training screen and the quiz (Task 9, 12/9/26, lib/trainingui.js). The statements, quiz names and check-off names carry their
    // own Spanish (lib/trainbank.js, data-no-es). Tú, Mexican. DRAFTS for a crew member's read.
    'My training': 'Mi capacitación',
    'Checked off': 'Revisado por el supervisor',
    'Quizzes': 'Exámenes',
    'See answers': 'Ver respuestas',
    'You said': 'Tú dijiste',
    'Right answer': 'Respuesta correcta',
    'The answer is Yes': 'La respuesta es Sí',
    'The answer is No': 'La respuesta es No',
    'Read aloud': 'Leer en voz alta',
    'Class:': 'Clase:',   // class mode (12/17/26): the crew's class screen
    'Wait for Matt': 'Espera a Matt',
    'That class has ended': 'Esa clase ya terminó',   // the server's refusal when a second screen still shows an ended class
    'Answer saved. Wait for Matt.': 'Respuesta guardada. Espera a Matt.',
    'Next one': 'Siguiente',   // not a bare "Next": the exact word is pinned unchanged by test/es.test.js (the Next: bar)
    'No signal. Your training comes back when you do.': 'Sin señal. Tu capacitación regresa cuando haya señal.',
    "No signal: they will be saved when it's back.": 'Sin señal: se guardarán cuando regrese.',
    'Your answers will be saved when Matt adds your card.': 'Tus respuestas se guardarán cuando Matt agregue tu tarjeta.',
    'This phone has no Spanish voice.': 'Este teléfono no tiene voz en español.',
    'This phone has no English voice.': 'Este teléfono no tiene voz en inglés.',
    "This phone can't read aloud.": 'Este teléfono no puede leer en voz alta.',
    // I1 (final review 12/10/26): an answer the phone's storage refused waits in the page's memory only. DRAFT, tú.
    "This phone's storage is full: keep Training open until your answers are saved.": 'El almacenamiento de este teléfono está lleno: mantén Capacitación abierta hasta que se guarden tus respuestas.',
    // The trainers' Training screen (Task 10, 12/9/26): single words and short labels are exact-text rules below. DRAFTS for a read.
    'Pass mark': 'Nota para aprobar',   // a row, not an exact rule: the row "Pass" would reach it first
    'No signal. The training record comes back when you do.': 'Sin señal. El registro de capacitación regresa cuando haya señal.',
    "That try isn't finished yet.": 'Ese intento todavía no termina.',
    'The pass mark is a whole number from 1 to 100, or blank': 'La nota para aprobar es un número entero de 1 a 100, o déjala en blanco',
    'That site is not on your route': 'Ese sitio no est\u00e1 en tu ruta',
    // Help visits (11/15/26): a helper's Left while the site's own crew is still there (snow-app-script siteMark_). Crew read owed.
    "That site's own crew is still there": 'La cuadrilla de ese sitio todav\u00eda est\u00e1 ah\u00ed',
    // Crew reminder (12/21/26): a timed Left and the amounts-only save (snow-app-script siteMark_, saveAmounts_). Crew read owed.
    'Pick a time after you arrived and before now': 'Elige una hora después de llegar y antes de ahora',
    'That visit has changed since. Matt can set the time.': 'Esa visita ya cambió. Matt puede poner la hora.',
    'Type bags or buckets, or tap None used': 'Escribe bolsas o cubetas, o toca No usé nada',
    'The shift changed, so nothing was saved': 'Cambió el turno, así que no se guardó nada',
    // Crew reminder: the two windows' own words (lib/crewaskui.js). Bags, Buckets and "N min ago" are rules below. Drafts, crew read owed.
    'How much did you put down here?': '¿Cuánto pusiste aquí?',
    'None used': 'No usé nada',
    'Skip': 'Saltar',
    'When did you leave': '¿Cuándo saliste de',
    'Just now': 'Ahora mismo',
    'Pick a time': 'Elegir la hora',
    'Still there': 'Todavía estoy ahí',
    'Left time saved': 'Hora de salida guardada',
    'Bags and buckets saved': 'Bolsas y cubetas guardadas',
    'Already saved by': 'Ya lo guardó',
    // Crew reminder: the line on a site's card. Drafts, crew read owed.
    'Still needed:': 'Falta:',
    'Left time': 'Hora de salida',
    'Bags and buckets': 'Bolsas y cubetas',
    'No Arrived to take back': 'No hay ning\u00fan "Llegu\u00e9" que deshacer',
    'No Left to take back': 'No hay ning\u00fan "Sal\u00ed" que deshacer',
    'That cannot be undone': 'Eso no se puede deshacer',
    'The dispatcher has not placed you on a route': 'El despachador todav\u00eda no te ha puesto en una ruta',
    'That is not your route': 'Esa no es tu ruta',
    'Start or End': 'Inicio o Final',
    'Nothing to take back': 'No hay nada que deshacer',
    'Pick a route': 'Elige una ruta',
    "The Crew times sheet couldn't be built on this phone.": 'No se pudo armar la hoja de horas del equipo en este tel\u00e9fono.',
    // Print crew times (R47, 11/11/26): the Storm tab's button and its dialog; the night buttons' count is a rule below
    'Print crew times': 'Imprimir horas del equipo',
    'No shift times recorded yet.': 'Todav\u00eda no hay horas de turno registradas.',
    // The print screen's English | Español pair (11/25/26): its aria-label. The two names are each in their own language.
    'Language': 'Idioma',
    // Print map (11/18/26, lib/mapprint.js): the map screen's button, its page and its words
    'Print': 'Imprimir',
    'Getting the map ready to print\u2026': 'Preparando el mapa para imprimir\u2026',
    'Map of': 'Mapa de',
    'Needs clearance:': 'Necesita autorizaci\u00f3n:',
    'Zone': 'Zona',
    'What': 'Qu\u00e9 es',
    'Note': 'Nota',
    'Printed': 'Impreso',
    'The map picture could not be made on this phone. The zone list below is still right.': 'No se pudo hacer la imagen del mapa en este tel\u00e9fono. La lista de zonas de abajo sigue siendo correcta.',
    'Print maps': 'Imprimir mapas',
    "This site's map couldn't be loaded on this phone. Open it in the app with signal, then print it from there.": 'No se pudo cargar el mapa de este sitio en este tel\u00e9fono. \u00c1brelo en la app con se\u00f1al y despu\u00e9s impr\u00edmelo desde ah\u00ed.',
    'No zones drawn on this site yet.': 'Todav\u00eda no hay zonas dibujadas en este sitio.',
    "The map picture couldn't be made. The zone list still prints.": 'No se pudo hacer la imagen del mapa. La lista de zonas s\u00ed se imprime.',
    // Print route lists (11/10/26, lib/routelist.js): the plan on paper, one page per live route
    'Print route lists': 'Imprimir listas de rutas',
    'route lists': 'listas de rutas',
    'route list': 'lista de ruta',
    // Print waits for the Spanish (route list polish, Matt 11/26/26): the button when some lines will print in English.
    // The counted lines are rules below. Crew read owed.
    'Print anyway': 'Imprimir de todos modos',
    // iPhone print (12/16/26): the line beside Print on an iPhone's Home Screen app, where Print hands a PDF to the Share screen.
    'Making the PDF…': 'Haciendo el PDF…',
    "The PDF couldn't be made on this phone. Tap Back and try again.": 'No se pudo hacer el PDF en este teléfono. Toca Atrás e inténtalo otra vez.',
    'Tap Print again.': 'Toca Imprimir otra vez.',
    'The PDF was saved. Open it from Files to print.': 'Se guardó el PDF. Ábrelo desde Archivos para imprimir.',
    'Date:': 'Fecha:',
    'Crew:': 'Cuadrilla:',
    'No walks drawn yet.': 'Todavía no hay recorridos dibujados.',
    'In:': 'Entrada:',
    'Out:': 'Salida:',
    // One line per site (11/14/26): the walks that need a word, and the curbs column. No bare 'Curbs' row (see the curb rules).
    'Heated, check only:': 'Con calefacción, solo revisar:',
    'Sand only, no salt:': 'Solo arena, sin sal:',
    // Heat off (12/23/26): a heated walk worked as a sidewalk while the site's heat is off. Drafts, crew read owed.
    'Heat is off: work it like a sidewalk': 'La calefacción está apagada: trabájala como una banqueta',
    'Heat is off, clear and treat:': 'Calefacción apagada, limpiar y tratar:',
    'The heat is off there. Tap Cleared or Treated.': 'La calefacción está apagada ahí. Toca Despejado o Tratado.',
    'The heat is on there. Tap Checked.': 'La calefacción está encendida ahí. Toca Revisado.',
    'The heat went off there. Look at the walks, then tap again.': 'La calefacción se apagó ahí. Mira las banquetas y toca otra vez.',
    'The heat is back on there. Look at the walks, then tap again.': 'La calefacción ya está encendida ahí. Mira las banquetas y toca otra vez.',
    'The heat is off there. Close the app all the way, open it again, then look at the walks.': 'La calefacción está apagada ahí. Cierra la aplicación por completo, ábrela otra vez y mira las banquetas.',
    'Say heat off or heat on': 'Di calefacción apagada o encendida',
    'Not done: check it again, the heat is back on': 'Pendiente: revísala otra vez, la calefacción ya está encendida',
    'Not done: the heat went off': 'Pendiente: la calefacción se apagó a las',
    // the server's refusals of the heat switch itself (setHeat)
    'Say heat off or heat on': 'Indica calefacción apagada o encendida',
    'Pick a site': 'Elige un sitio',
    'No heated walks there': 'Ahí no hay recorridos con calefacción',
    // the heat switch's box and reminder (lib/heatui.js); its built lines are rules below
    'Heated walks': 'Banquetas con calefacción',
    'A storm is open: walks marked Checked go back to Not done.': 'Hay una tormenta abierta: las banquetas marcadas Revisado vuelven a Pendiente.',
    'Curbs done': 'Bordillos listos',
    'Notes:': 'Notas:',
    // Route sheet columns (Matt, 11/19/26): the paper route list's new columns and the Equipment cell's words to circle.
    // Bobcat, Snowrator and Sweepster are brand names and have no row. Crew read owed.
    'Shoveled': 'Paleado',
    'Ice melt (bags)': 'Derretidor de hielo (bolsas)',
    'Sand (buckets)': 'Arena (cubetas)',
    // the Storm tab's per-person lines (11/25/26): the prefixes; "Shoveled:" already reads through the 'Shoveled' row
    'Ice melt:': 'Derretidor de hielo:',
    'Sand:': 'Arena:',
    'Equipment': 'Equipo',
    // The end-of-night sheet's table headings (Matt, 11/25/26). '#', 'Done' (Listo), 'In' / 'Out' (rules), 'Shoveled' and the two materials
    // headings already read. Crew read owed.
    'Site and notes': 'Sitio y notas',
    'Snow (in)': 'Nieve (pulg)',
    'Equipment (min)': 'Equipo (min)',
    'Bucket': 'Cucharón',
    'Snowblower': 'Soplador de nieve',
    'Operator:': 'Operador:',
    'Min:': 'Minutos:',
    'Walk-behind blower': 'Soplador de empuje',
    'Depth must be a number, zero or more': 'La profundidad debe ser un número, cero o más',
    'Add minutes for': 'Agrega minutos para',
    'Minutes must be a whole number, zero or more': 'Los minutos deben ser un número entero, cero o más',
    // The Site card's end-of-night boxes (11/25/26): the server's own refusals, shown on the card. Crew read owed.
    'Shoveled must be yes or no': 'Paleado debe ser sí o no',
    'Bags must be in quarters (0.25, 0.5, 0.75 \u2026)': 'Las bolsas deben ir en cuartos (0.25, 0.5, 0.75 \u2026)',
    'Buckets must be in quarters (0.25, 0.5, 0.75 \u2026)': 'Las cubetas deben ir en cuartos (0.25, 0.5, 0.75 \u2026)',
    // Past-shift fill (12/15/26): the Site card's shift picker for Matt and the dispatcher, and the server's refusal for anyone else.
    'For:': 'Para:',
    'Pick the shift first.': 'Elige primero el turno.',
    'Only Matt or the dispatcher can fill an earlier shift': 'Solo Matt o el despachador pueden llenar un turno anterior',
    // Past-shift fill, Set times (12/15/26): the Pass picker, Add a pass, Remove this pass, the server's refusals for them, and the
    // route sheet's words for a typed pass and a pass with one side missing. Drafts, tú. 'That time is inside pass' / 'before pass' are
    // whole rows (the longest key wins), so 'That time is inside pass 2' reads 'Esa hora está dentro de la pasada 2'.
    'Add a pass': 'Agregar una pasada',
    'Remove this pass': 'Quitar esta pasada',
    'New pass': 'Pasada nueva',
    'Remove this pass? Its typed times come off the sheet.': '¿Quitar esta pasada? Sus horas escritas salen de la hoja.',
    'Times typed from BT': 'Horas escritas desde BT',
    'Out missing': 'Falta la salida',
    'In missing': 'Falta la entrada',
    'In missing · Out': 'Falta la entrada · Salida',   // the sheet's 'In missing · Out 6:05 AM': 'Out' alone is an exact-text rule
    'A pass needs an In time': 'Una pasada necesita una hora de entrada',
    'That pass is not at this site in that shift': 'Esa pasada no es de este sitio en ese turno',
    'No typed pass to remove': 'No hay una pasada escrita que quitar',
    'That time is inside pass': 'Esa hora está dentro de la pasada',
    'That time is before pass': 'Esa hora es antes de la pasada',
    'Type it on pass': 'Escríbela en la pasada',
    'with Set times.': 'con Poner horas.',
    // Site card machine lines (Matt, 11/24/26). Crew read owed. The line messages end ', or remove it' (a rule below); the longer
    // server refusals are rows of their own so the shorter 'Add minutes for' never half-translate them.
    'Pick the unit for': 'Elige la unidad de',
    'Unknown attachment': 'Aditamento desconocido',
    'Pick who ran': 'Elige quién operó',
    'Pick who ran each machine': 'Elige quién operó cada máquina',
    'Add minutes for each machine': 'Agrega minutos para cada máquina',
    'A unit number is text, 20 characters at most': 'Un número de unidad es texto, 20 caracteres como máximo',
    'Too many machines on one card': 'Demasiadas máquinas en una tarjeta',
    "That person isn't on the roster": 'Esa persona no está en la lista',
    // 'Pick', 'Unit:', 'Minutes:', 'Not sure', 'Remove' are exact text-node RULES below: as rows they bit other screens'
    // sentences ("Pick a worker" read "Elegir a worker").
    'Remove it if you add this': 'Quítalo si agregas este',
    // The Save guard (final fix wave, 11/25/26): the button's second word. Crew read owed.
    'Save anyway': 'Guardar de todos modos',
    'Already logged here this shift:': 'Ya registrado aquí en este turno:',
    'Walk-behind blower minutes': 'Minutos del soplador de empuje',
    // --- the crew's own roster card (lib/rosterui.js) and the trait words it shows (lib/app.js)
    'Hi': 'Hola',
    "You're signed in, but not on the snow crew yet. Fill out your card and Matt will add you.": 'Ya iniciaste sesión, pero todavía no estás en la cuadrilla de nieve. Llena tu tarjeta y Matt te agregará.',
    'Fill out your card': 'Llenar tu tarjeta',
    'Your card is in. Matt will add you to the crew.': 'Tu tarjeta está lista. Matt te agregará a la cuadrilla.',
    'Edit your card': 'Editar tu tarjeta',
    'Check again': 'Revisar de nuevo',
    'Your name is the one you signed in with. The rest is yours to fill in.': 'Tu nombre es con el que iniciaste sesión. El resto lo llenas tú.',
    'Picture on file': 'Foto registrada',
    'No picture yet': 'Sin foto todavía',
    // crew pictures (11/24/26): the bar under the header and the waiting screen's line. Crew read owed.
    'No picture on your card yet. Add one so the dispatcher knows who you are.': 'Tu tarjeta todavía no tiene foto. Agrega una para que el despachador sepa quién eres.',
    'Add picture': 'Agregar foto',
    'Matt needs your picture before he can add you.': 'Matt necesita tu foto antes de poder agregarte.',
    'Take a picture': 'Tomar una foto',
    'Choose a photo': 'Elegir una foto',
    'Picture ready. Save to keep it.': 'Foto lista. Guarda para conservarla.',
    "That file isn't a picture this phone can read.": 'Ese archivo no es una foto que este teléfono pueda leer.',
    'Phone': 'Teléfono',
    'What can you run?': '¿Qué máquinas puedes operar?',
    'Can run': 'Puede operar',
    'Seasons with Titan': 'Temporadas con Titan',
    'Seasons': 'Temporadas',
    'Cold-weather gear': 'Equipo para el frío',
    'Gear': 'Equipo',
    'I have my own': 'Tengo el mío',
    'I need it issued': 'Necesito que me lo entreguen',
    'needs issued': 'se necesita entregar',
    'not set': 'sin definir',
    'none': 'ninguno',
    'own': 'propio',
    'yes': 'sí',
    'Where do you live?': '¿Dónde vives?',
    'Only the dispatcher and Matt see where you live.': 'Solo el despachador y Matt ven dónde vives.',
    'Lives in': 'Vive en',
    'Valley': 'El Valle',
    'Emergency contact: name': 'Contacto de emergencia: nombre',
    'Emergency contact: phone': 'Contacto de emergencia: teléfono',
    'Only the dispatcher and Matt see your emergency contact.': 'Solo el despachador y Matt ven tu contacto de emergencia.',
    'Emergency contact': 'Contacto de emergencia',
    'Can you drive a truck?': '¿Puedes manejar una camioneta?',
    'Do you have valid ID?': '¿Tienes identificación vigente?',
    'Can we call you out at 3 AM?': '¿Te podemos llamar a las 3 AM?',
    'Can you work a full shift out in deep cold?': '¿Puedes trabajar un turno completo con frío intenso?',
    'Can drive': 'Puede manejar',
    'Valid ID': 'ID vigente',
    'Cold-rated': 'Apto para frío',
    'On call': 'Disponible',
    'Reliable at 3 AM': 'Confiable a las 3 AM',
    // --- crew cards (Matt, 11/24/26): the Crew tab, lib/crewcardsui.js + lib/crewcards.js. Names and a person's own line sit under data-no-es.
    // The tab's name is the rule /^Crew$/ below, never a bare row (it would bite 'Crew bar'). 'Refresh' and 'Edit your card' are rows above.
    // The admins' Crew tab's switch (bottom tabs, 11/25/26): the crew cards are "Cards" there; its Board, Roster and Log are the exact-text
    // rules of Spanish everywhere (Tablero, Personal, Registro). "Cards" is a rule too (the tabs session's note): never a bare row.
    'Nights worked': 'Noches trabajadas',
    'Team sq ft': 'Pies² del equipo',
    'Rookie': 'Novato',
    'Share my card': 'Compartir mi tarjeta',
    "No signal. Your crew's cards come back when you do.": 'Sin señal. Las tarjetas de tu cuadrilla vuelven cuando vuelvas.',
    'No signal. Showing the last copy.': 'Sin señal. Se muestra la última copia.',
    'Could not share the card. Try again.': 'No se pudo compartir la tarjeta. Inténtalo de nuevo.',
    'No phone on file.': 'No hay teléfono registrado.',
    'A line for your card': 'Una frase para tu tarjeta',
    'Their line': 'Su frase',
    'Your line is 40 characters at most': 'Tu frase puede tener 40 caracteres como máximo',
    // --- Spanish everywhere (Matt, 11/25/26: "Full blown everything when you click on it"). Task 3: the lines that came out
    // HALF Spanish because a short row bit into a sentence that had none of its own ("Guardar zone"). The whole phrase wins
    // (longest first). Draft wording, tú; one either/or question through Ben when a word matters (Matt, 11/12/26).
    'Logs own work': 'Registra su propio trabajo',
    'Print map': 'Imprimir mapa',
    '(your own card)': '(tu propia tarjeta)',
    'Photo ready. Save to keep it.': 'Foto lista. Guarda para conservarla.',
    'Seasons must be a whole number': 'Las temporadas deben ser un número entero',
    'Customer (groups the Sites tab, e.g. ANTHC), blank if not set': 'Cliente (agrupa la pestaña Sitios, p. ej. ANTHC), en blanco si no se define',
    'Needs clearance (e.g. JBER), blank if none': 'Necesita autorización (p. ej. JBER), en blanco si no',
    'Bobcat unit # (blank if none; more than one: BC5, BT13)': 'Unidad de Bobcat # (en blanco si no hay; más de una: BC5, BT13)',
    'Snowrator unit # (blank if none; more than one: SR1, SR2)': 'Unidad de Snowrator # (en blanco si no hay; más de una: SR1, SR2)',
    'Sites, in driving order': 'Sitios, en orden de manejo',
    'To rename a site, use its Edit on the Sites tab.': 'Para cambiarle el nombre a un sitio, usa su Editar en la pestaña Sitios.',
    'No sites yet. Add them on the Sites tab.': 'Todavía no hay sitios. Agrégalos en la pestaña Sitios.',
    'Lives in the Valley': 'Vive en el Valle',
    'Some fields not set': 'Algunos datos sin definir',
    'Trucks: Save asks which shift': 'Camionetas: Guardar pregunta qué turno',
    'Trucks: nothing is posted, so Save asks which shift': 'Camionetas: no hay nada publicado, así que Guardar pregunta qué turno',
    'No routes yet. Add them on the Routes tab.': 'Todavía no hay rutas. Agrégalas en la pestaña Rutas.',
    'is no longer on the crew list. Untick them and try again.': 'ya no está en la lista de la cuadrilla. Desmárcalo e inténtalo de nuevo.',
    'Gear on hand': 'Equipo a la mano',
    'none logged': 'ninguno registrado',
    'Save callout': 'Guardar llamado',
    'Save view': 'Guardar vista',
    'Note for the crew (optional)': 'Nota para la cuadrilla (opcional)',
    'Save zone': 'Guardar zona',
    'Pick a type: Sidewalk, Hand, Heated, Snow storage or Do not touch.': 'Elige un tipo: Banqueta, A mano, Con calefacción, Depósito de nieve o No tocar.',
    'The outline crosses itself. Move a corner or Undo.': 'El contorno se cruza consigo mismo. Mueve una esquina o toca Deshacer.',
    'Zone saved': 'Zona guardada',
    'Zone archived': 'Zona archivada',
    'Zone restored': 'Zona restaurada',
    'Still saving. Try Save view again in a moment.': 'Todavía se está guardando. Intenta Guardar vista de nuevo en un momento.',
    'They filled out their own card. Add to crew puts them on the roster; tap the name to see the card.':
      'Llenaron su propia tarjeta. Agregar a la cuadrilla los pone en la lista; toca el nombre para ver la tarjeta.',
    'That tap is from an earlier pass': 'Esa marca es de una pasada anterior',
    'Sheets: none (nothing logged)': 'Hojas: ninguna (nada registrado)',
    'Sheets are being made now; your Retry is queued': 'Las hojas se están haciendo ahora; tu Reintentar quedó en espera',
    'Retry not sent:': 'No se envió Reintentar:',
    "The sheets couldn't be built on this phone. Try again.": 'No se pudieron armar las hojas en este teléfono. Inténtalo de nuevo.',
    'Print sheets': 'Imprimir hojas',
    'No sheets yet: no route has a tap, a site card or a posted crew this storm.':
      'Todavía no hay hojas: ninguna ruta tiene una marca, una tarjeta del sitio ni una cuadrilla publicada en esta tormenta.',
    "The route lists couldn't be built on this phone. Try again.": 'No se pudieron armar las listas de rutas en este teléfono. Inténtalo de nuevo.',
    "Tonight's outlook": 'Pronóstico de esta noche',
    'The forecast could not be fetched. Try again.': 'No se pudo obtener el pronóstico. Inténtalo de nuevo.',
    'from the Board (not posted)': 'del tablero (no publicado)',
    'Close check night': 'Cerrar noche de revisión',
    'Close storm (cleanup done)': 'Cerrar tormenta (limpieza terminada)',
    'Snow stopped (melt + rock OK)': 'Nieve detenida (derretidor + grava OK)',
    'Close the check night?': '¿Cerrar la noche de revisión?',
    'Close the storm?': '¿Cerrar la tormenta?',
    // --- For BT (Matt 11/18/26; restacked 11/28/26), hub ruling R9: the panel's OWN words. BT's box names and the values copied into
    // BT stay English under data-no-es (lib/shiftlogui.js btRowHtml); a pick row's lead words are the panel's. Drafts, tú: crew read owed.
    'For BT': 'Para BT',
    'In BT, pick the job first. Then tap Copy, switch to BT, paste.': 'En BT, elige el trabajo primero. Luego toca Copiar, cambia a BT y pega.',
    'pick the job for:': 'elige el trabajo de:',
    'pick:': 'elige:',
    'Copy': 'Copiar',
    'Copy ✓': 'Copiado ✓',
    "Copied. Paste it into BT's": 'Copiado. Pégalo en BT, en la casilla',   // then BT's own box name, held English
    'A full post has: before photos, after photos, the tape-measure photo when there is snow.':
      'Una publicación completa tiene: fotos de antes, fotos de después y la foto de la cinta métrica cuando hay nieve.',
    'BT posted': 'Publicado en BT',   // the button, and the posted line "BT posted · <name> · <time>"; Not posted has its row above
    // Matt's site editor (lib/app.js editSite) and the server's refusal of a bad one (roster.js)
    'BT job name (as BuilderTrend lists it), blank if not set': 'Nombre del trabajo en BT (como lo lista BuilderTrend), en blanco si no hay',
    'BT job name must be short text': 'El nombre del trabajo en BT debe ser texto corto',
    // the server's own refusals (snow-app-script Code.js, auth.js, roster.js), shown after "Not saved:", joined by "; "
    'Busy, try again.': 'Ocupado, inténtalo de nuevo.',
    'You cannot change your own dispatcher mark': 'No puedes cambiar tu propia marca de despachador',
    'Equipment must list minutes by machine': 'El equipo debe listar los minutos por máquina',
    'Session expired. Sign in again.': 'La sesión expiró. Inicia sesión de nuevo.',
    'Home area must be Valley, Anchorage or not set': 'La zona donde vives debe ser El Valle, Anchorage o sin definir',
    'Gear must be own or needs issued': 'El equipo debe ser propio o se necesita entregar',
    'Someone changed this since you opened it. Reload and try again.': 'Alguien cambió esto desde que lo abriste. Vuelve a cargar e inténtalo de nuevo.',
    'Dispatcher must be yes, no or not set': 'Despachador debe ser sí, no o sin definir',
    'Curbs for the crew must be yes or no': 'Bordillos para la cuadrilla debe ser sí o no',
    'Gear needs a calendar date (YYYY-MM-DD)': 'El equipo necesita una fecha (AAAA-MM-DD)',
    'New concrete must be yes or no': 'Concreto nuevo debe ser sí o no',
    // --- Spanish everywhere, Task 4: the leads' and the dispatcher's Storm tab (storm controls and confirms, the live view,
    // Tonight's outlook, the handoff card, the sheets' status, Set truck, New snow, Copy for BT's panel). Draft, tú.
    'Start storm': 'Empezar tormenta',
    'Start check night': 'Empezar noche de revisión',
    'Reopen storm': 'Reabrir tormenta',
    'Make it a storm': 'Convertir en tormenta',
    'Night shift on': 'Turno de noche activado',
    // The evening Start's prompt (Matt, 11/27/26, "Both"): the dispatcher's next tap (dispatcher read owed).
    "Started in the evening: tap Night shift on next, so tonight's taps file under the night shift.": 'Empezó en la tarde: toca Turno de noche activado ahora, para que lo de esta noche quede en el turno de noche.',
    'Start a new storm?': '¿Empezar una tormenta nueva?',
    'Every walk goes back to not done. Nothing already logged is deleted.': 'Cada recorrido vuelve a Pendiente. No se borra nada de lo ya registrado.',
    'Yes, start storm': 'Sí, empezar tormenta',
    'Start a check night?': '¿Empezar una noche de revisión?',
    'Crews mark Arrived and Left at each site. Nothing already logged is deleted.': 'Las cuadrillas marcan Llegué y Salí en cada sitio. No se borra nada de lo ya registrado.',
    'Yes, start check night': 'Sí, empezar noche de revisión',
    'Make this check night a storm?': '¿Convertir esta noche de revisión en tormenta?',
    "Every walk goes back to not done for the storm. It can't go back to a check night.": 'Cada recorrido vuelve a Pendiente para la tormenta. Ya no puede volver a ser noche de revisión.',
    'Yes, make it a storm': 'Sí, convertir en tormenta',
    'The crew can no longer mark walks until it is reopened.': 'La cuadrilla ya no puede marcar recorridos hasta que se reabra.',
    'Yes, close check night': 'Sí, cerrar noche de revisión',
    'Yes, close storm': 'Sí, cerrar tormenta',
    'Are you sure?': '¿Estás seguro?',
    'Hand off now': 'Entregar ahora',
    'Hand off to day now?': '¿Entregar al turno de día ahora?',
    "The night's sheets are saved and the day crew sees what's left.": 'Las hojas de la noche se guardan y la cuadrilla de día ve lo que queda.',
    'Yes, hand off': 'Sí, entregar',
    'Day routes': 'Rutas de día',
    'Night left nothing.': 'La noche no dejó nada.',
    'Sidewalks done,': 'Banquetas listas,',
    'Night:': 'Noche:',
    'Live view': 'Vista en vivo',
    'Type the truck first': 'Escribe la camioneta primero',
    'Trucks for which shift?': '¿Camionetas para qué turno?',
    'Truck saved': 'Camioneta guardada',
    'Truck:': 'Camioneta:',
    'Handoff sheets: making…': 'Hojas de entrega: haciéndose…',
    'Sheets: making…': 'Hojas: haciéndose…',
    'Retrying the sheets that were not saved. They are made in about a minute.': 'Reintentando las hojas que no se guardaron. Se hacen en más o menos un minuto.',
    'Nothing to retry.': 'Nada que reintentar.',
    "The day handoff sheets couldn't be built on this phone.": 'No se pudieron armar las hojas de entrega del día en este teléfono.',
    'Inches since the last cleaning': 'Pulgadas desde la última limpieza',
    'Type the inches first': 'Escribe las pulgadas primero',
    'New snow': 'Nieve nueva',
    'no taps yet': 'sin toques todavía',
    'no forecast': 'sin pronóstico',
    'Check outlook': 'Revisar pronóstico',
    'No site reaches its callout depth.': 'Ningún sitio llega a su profundidad de llamado.',
    'Time In': 'Entrada (Time In)',          // BuilderTrend's own field names stay beside the Spanish: the lead types into them
    'Time Out': 'Salida (Time Out)',
    'Press and hold the text to copy it': 'Mantén presionado el texto para copiarlo',
    'That zone is not walked at this site': 'Esa zona no se recorre en este sitio',
    'No zones yet': 'Todavía no hay zonas',
    'Checking…': 'Revisando…',
    'Make it a storm first': 'Primero toca Convertir en tormenta',   // the server, refusing Snowing on a check night
    // --- Spanish everywhere, Task 5: Matt's and the dispatcher's Board, Add people…, Clear, Callout and the gear Log. Draft, tú.
    'Unassigned': 'Sin asignar',
    'Clear Board': 'Vaciar tablero',
    'Clear route': 'Vaciar ruta',
    'Add people…': 'Agregar personas…',
    'Place here': 'Poner aquí',
    'Place as lead': 'Poner como líder',
    'Make lead': 'Hacer líder',
    'Everyone is placed': 'Todos están asignados',
    'Changed since post': 'Cambió desde la publicación',
    'Tap a route for': 'Toca una ruta para',
    'Short night: off': 'Noche corta: desactivada',
    'the server is not updated yet': 'el servidor todavía no está actualizado',
    "Couldn't check who is on the clock.": 'No se pudo revisar quién está en turno.',
    'A storm is open: people off the Board cannot tap until they are placed again.': 'Hay una tormenta abierta: quien quede fuera del tablero no puede marcar hasta que lo vuelvan a asignar.',
    'The crew still sees the last Post until you tap Post.': 'La cuadrilla sigue viendo la última publicación hasta que toques Publicar.',
    'Already saved': 'Ya estaba guardado',
    'Nobody to take off': 'No hay nadie que quitar',
    'Nothing to put back': 'Nada que regresar',
    'No people match': 'Ninguna persona coincide',
    'Add people to': 'Agregar personas a',
    'Search name': 'Buscar nombre',
    'Nobody added': 'No se agregó a nadie',
    'Still saving the last move…': 'Todavía se está guardando el último movimiento…',
    'Nothing to change': 'Nada que cambiar',
    'never placed': 'nunca asignado',
    'Nobody is placed on the board.': 'Nadie está asignado en el tablero.',
    "Tap anyone who didn't show. They won't get this shift.": 'Toca a quien no se presentó. Se queda fuera de este turno.',
    'Post to the crew for which shift?': '¿Publicar a la cuadrilla para qué turno?',
    'Callout: who is going out, for which shift?': 'Llamado: ¿quién sale y para qué turno?',
    'All workers': 'Todos los trabajadores',
    'All types': 'Todos los tipos',
    '+ Entry': '+ Anotación',
    'Nothing logged yet.': 'Todavía no hay nada registrado.',
    'Log entry': 'Anotación',
    'e.g. Blower #3 shear pin, Parka': 'p. ej. perno del Blower #3, parka',
    'choose…': 'elige…',
    'Pick a worker': 'Elige un trabajador',
    'Item is required': 'El artículo es obligatorio',
    'Pick a shift': 'Elige un turno',
    'Pick somebody': 'Elige a alguien',
    'The lead must be one of the people added': 'El líder debe ser una de las personas agregadas',
    'New: never on a route': 'Nuevos: nunca en una ruta',
    'Everyone else': 'Todos los demás',
    'already had a lead:': 'ya tenía líder:',
    'was added as a member': 'se agregó como miembro',
    'No lead on this route': 'No hay líder en esta ruta',
    'Nobody on this route can drive': 'Nadie en esta ruta puede manejar',
    // --- Spanish everywhere, Task 6: Matt's Roster, the worker card and editor, the waiting lists, crew stats. Draft, tú.
    'Good lead': 'Buen líder',
    'No picture': 'Sin foto',
    'No one matches': 'Nadie coincide',
    'Add worker': 'Agregar trabajador',
    'Search crew': 'Buscar en la cuadrilla',
    'No class days yet': 'Todavía no hay días de clase',   // Task 7b DRAFT
    'Roll call': 'Pasar lista',   // the trainers' roll call (12/11/26), DRAFTS, tú
    // The TV view (Present, Task 7, 12/11/26), DRAFTS, tú. The statements and fix lines come from the bank in both languages (data-no-es).
    'Present': 'Presentar',
    'Training on the TV': 'Capacitación en la tele',
    'In quiz order': 'En orden del cuestionario',
    'Most missed today': 'Las más falladas hoy',
    'Show answer': 'Mostrar la respuesta',
    'missed by': 'falladas por',
    'nobody answered yet': 'nadie ha respondido todavía',
    'That was the last one.': 'Esa fue la última.',
    // Class mode, the trainer's side (Task 5, 12/17/26), DRAFTS, tú: Present's Open for class and its TV tick, the TV's End class and results.
    'Open for class': 'Abrir para la clase',
    // Fix round 1 (R7, 12/17/26), DRAFTS: the open class in Present's picker, and the ask before a new class replaces it
    'Class open:': 'Clase abierta:',
    'Rejoin the class': 'Volver a la clase',
    'A class is open. Start a new one? Its answers so far are set aside.': 'Hay una clase abierta. ¿Empezar una nueva? Sus respuestas hasta ahora se dejan aparte.',
    'This is the TV': 'Esta es la tele',
    'End class': 'Terminar la clase',
    // Final fix wave (R9, R11, 12/18/26), DRAFTS: the TV's Next quiz, and the class bar's ask before End class
    'Next quiz': 'Siguiente examen',
    'End the class for everyone?': '¿Terminar la clase para todos?',
    'Most missed:': 'Lo más fallado:',
    'Show everyone': 'Mostrar a todos',
    'Show only Here': 'Mostrar solo a los presentes',
    'No crew yet.': 'Todavía no hay cuadrilla.',
    'Rides with': 'Viaja con',
    'Works well with': 'Trabaja bien con',
    'Keep apart from': 'Mantener separado de',
    'Waiting to be added': 'Esperando que lo agreguen',
    'nobody else yet': 'nadie más todavía',
    'Where they live': 'Dónde vive',
    'Sign-in (Titan Inventory name)': 'Inicio de sesión (nombre en Titan Inventory)',
    'No sign-in yet': 'Sin inicio de sesión todavía',
    // The BT name row in the crew card editor (crew hours, 12/8/26). The BT names themselves stay as typed (data-no-es).
    'BT names': 'Nombres en BT',
    'None linked': 'Ninguno vinculado',
    'Link a BT name…': 'Vincular un nombre de BT…',
    'No BT names to link': 'No hay nombres de BT para vincular',
    'Unlink': 'Desvincular',   // the chip's × (aria-label)
    // The never-link list (12/11/26): Matt's buttons in the pick list and his closed fold; the count stays outside the words.
    'Never link': 'No vincular nunca',
    'Never linked': 'Nunca vinculados',
    // The Link screen (Matt 12/12/26, "1 Match + check"). The button and the check carry names: rules below.
    'Looks like this person': 'Parece esta persona',
    'Other BT names': 'Otros nombres de BT',
    'Most people have 1 BT name. Up to 4 if BT spells them more than one way.': 'La mayoría tiene 1 nombre en BT. Hasta 4 si BT lo escribe de más de una forma.',
    'Never link a BT name…': 'No vincular nunca un nombre de BT…',
    'Take back': 'Deshacer',
    'That BT name is linked to a card. Unlink it first.': 'Ese nombre de BT está vinculado a una tarjeta. Desvincúlalo primero.',
    'That BT name is on the never-link list.': 'Ese nombre de BT está en la lista de no vincular.',
    'A BT name is 1 to 80 characters': 'Un nombre de BT tiene de 1 a 80 caracteres',   // setBtNever's own checks: the phone never sends these
    'Never must be yes or no': 'La marca debe ser sí o no',
    "not in BT's last two weeks": 'no está en BT en las últimas dos semanas',
    "BT names couldn't load, so links stay as they are.": 'No se pudieron cargar los nombres de BT, así que los vínculos se quedan como están.',
    "Names couldn't load, so the sign-in link stays as it is.": 'No se pudieron cargar los nombres, así que el enlace de inicio de sesión se queda como está.',
    'Has a photo': 'Tiene foto',
    'No photo': 'Sin foto',
    'Can operate': 'Puede operar',
    "That file isn't a photo this phone can read.": 'Ese archivo no es una foto que este teléfono pueda leer.',
    'Clearances, one per line: SITE | yes/no | cleared date | expires (YYYY-MM-DD)': 'Autorizaciones, una por línea: SITIO | sí/no | fecha de autorización | vence (AAAA-MM-DD)',
    'Pick a route…': 'Elige una ruta…',
    'My crew card': 'Mi tarjeta de la cuadrilla',
    'Sq ft cleared': 'Pies² despejados',
    'Help visits': 'Visitas de ayuda',
    'No nights yet this winter.': 'Todavía no hay noches este invierno.',
    'Night by night': 'Noche por noche',
    'Loading stats…': 'Cargando estadísticas…',
    'Could not load the stats.': 'No se pudieron cargar las estadísticas.',
    'Requests from the sign-in screen. Approve lets them sign in and fill out their card.': 'Solicitudes desde la pantalla de inicio de sesión. Aprobar les deja iniciar sesión y llenar su tarjeta.',
    'Really reject?': '¿Seguro que lo rechazas?',
    'Not approved:': 'No se aprobó:',
    'Not rejected:': 'No se rechazó:',
    'They can sign in now': 'Ya puede iniciar sesión',
    'Request rejected': 'Solicitud rechazada',
    'Add to crew': 'Agregar a la cuadrilla',
    'Add a picture first': 'Primero agrega una foto',
    // --- Spanish everywhere, Task 7: Matt's Sites and Routes tabs, the editors, Add sites…, Archived / Restore. Draft, tú.
    'Add site': 'Agregar sitio',
    'Add route': 'Agregar ruta',
    'Add sites…': 'Agregar sitios…',
    'Add sites': 'Agregar sitios',
    'Materials needed (shown to the crew on the map)': 'Materiales que se necesitan (la cuadrilla los ve en el mapa)',
    'e.g. 2-4 bags IceMelt': 'p. ej. 2-4 bolsas de IceMelt',
    'Curbs for the crew': 'Bordillos para la cuadrilla',
    "Off: the curbs stay on your map, the crew doesn't see them": 'No: los bordillos siguen en tu mapa, la cuadrilla no los ve',
    'Callout depth (inches), blank = no nudge': 'Profundidad de llamado (pulgadas), en blanco = sin aviso',
    'Day rank (1 = first on day shift), blank = by choice': 'Orden de día (1 = primero en el turno de día), en blanco = a elección',
    'Move up': 'Subir',
    'Move down': 'Bajar',
    'Tick all': 'Marcar todos',
    'Untick all': 'Desmarcar todos',
    'Clear ticks': 'Borrar marcas',
    'Every site is already on this route.': 'Todos los sitios ya están en esta ruta.',
    // route marks (Matt, 11/27/26): an Add sites… row on no live route. Its other line's "On:" is an exact rule below. Admin read owed.
    'Not on a route': 'Sin ruta',
    'Board, not posted yet:': 'Tablero, todavía no publicado:',   // the live view; the names follow, each in its own span
    // MapLibre's own controls (vendor/maplibre-gl.js sets these as title / aria-label; the engine translates attributes)
    'Zoom in': 'Acercar',
    'Zoom out': 'Alejar',
    'Reset bearing to north': 'Orientar al norte',
    'Map marker': 'Marcador del mapa',
    'Toggle attribution': 'Mostrar u ocultar créditos',
    'Close popup': 'Cerrar ventana',
    'Every walk at': 'Cada recorrido en',   // the Clean again confirm: [site] and the rest follow (final review I1)
    // --- Spanish everywhere, Task 8: Matt's map editor, the Bootprint import, the map print page. Draft, tú.
    'Edit map': 'Editar mapa',
    'New zone': 'Zona nueva',
    'Edit zone': 'Editar zona',
    'Show old map': 'Mostrar mapa viejo',
    'Import from Bootprint': 'Importar de Bootprint',
    'Tap a zone to change it, or New zone to draw one.': 'Toca una zona para cambiarla, o Zona nueva para dibujar una.',
    'Lock corners': 'Bloquear esquinas',
    'Unlock corners': 'Desbloquear esquinas',
    'Delete corner': 'Borrar esquina',
    'Turn the map left': 'Girar el mapa a la izquierda',
    'Turn the map right': 'Girar el mapa a la derecha',
    'Moving map: tap to add corners': 'Moviendo el mapa: toca para agregar esquinas',
    'Adding corners: tap to move map': 'Agregando esquinas: toca para mover el mapa',
    'Tap the map to add corners. Drag a corner to move it.': 'Toca el mapa para agregar esquinas. Arrastra una esquina para moverla.',
    'Main entry': 'Entrada principal',   // the zone name box's example (placeholder); a zone a person named "Main entry" sits under data-no-es
    'At least 3 corners. Tap the map to add them.': 'Al menos 3 esquinas. Toca el mapa para agregarlas.',
    'Still adding zones. Wait for it to finish.': 'Todavía se están agregando zonas. Espera a que termine.',
    'Still saving. Try Restore again in a moment.': 'Todavía se está guardando. Intenta Restaurar de nuevo en un momento.',
    'View saved. The crew open here.': 'Vista guardada. La cuadrilla abre aquí.',
    'Nearest this site first. Pick the job that measured it.': 'Primero el más cercano a este sitio. Elige el trabajo que lo midió.',
    'Unnamed job': 'Trabajo sin nombre',
    'Open in Bootprint (not filed yet)': 'Abierto en Bootprint (todavía sin archivar)',
    'Pick a job': 'Elige un trabajo',
    'Nothing to add': 'Nada que agregar',
    'Old map: on this screen only, never saved': 'Mapa viejo: solo en esta pantalla, nunca se guarda',
    'Old route-sheet map': 'Mapa viejo de la hoja de ruta',
    'Site map': 'Mapa del sitio',
    'That file is not a Bootprint export. Make one at bootprint.app/export.html.': 'Ese archivo no es una exportación de Bootprint. Haz una en bootprint.app/export.html.',
    // --- Spanish everywhere, Task 9: the server's refusal words (snow-app-script Code.js, auth.js, roster.js) and the shared
    // files' (lib/shiftlog.js), shown after "Not saved:"; a validator joins its messages with "; ". Draft, tú.
    'Link copied. Paste it in a text.': 'Enlace copiado. Pégalo en un mensaje.',
    'Copy this and text it:': 'Copia esto y mándalo por mensaje:',
    'This zone is not walked': 'Esta zona no se recorre',
    'That is not a state for this zone': 'Ese no es un estado para esta zona',
    'Say what the problem is': 'Di cuál es el problema',
    'Nothing to clean again yet': 'Todavía no hay nada que limpiar de nuevo',
    'Machines must be a list': 'Las máquinas deben ser una lista',
    'Someone has tapped this site since': 'Alguien marcó este sitio desde entonces',
    'Someone has tapped this walk since': 'Alguien marcó este recorrido desde entonces',
    'Unknown machine': 'Máquina desconocida',
    'A Snowrator has no attachment': 'Un Snowrator no lleva aditamento',
    'A truck is 1 to 20 characters': 'Una camioneta tiene de 1 a 20 caracteres',
    'Unknown route': 'Ruta desconocida',
    "Only Matt or that route's lead can set its truck.": 'Solo Matt o el líder de esa ruta puede poner su camioneta.',
    'Materials must be text': 'Los materiales deben ser texto',
    'Unknown equipment': 'Equipo desconocido',
    'Nothing to archive.': 'Nada que archivar.',
    'Unknown storm': 'Tormenta desconocida',
    'That storm is open: its sheets are made when it is ended': 'Esa tormenta está abierta: sus hojas se hacen cuando termina',
    'Nothing to restore.': 'Nada que restaurar.',
    'That one is not archived.': 'Eso no está archivado.',
    "It isn't night shift": 'No es el turno de noche',
    'Nothing to hand off yet': 'Todavía no hay nada que entregar',
    'An admin sign-in has no crew card': 'Un inicio de sesión de administrador no tiene tarjeta de la cuadrilla',
    'Pick add, clear or undo': 'Elige agregar, vaciar o deshacer',
    'That clear is not on the Board': 'Ese vaciado no está en el tablero',
    'Unknown storm control': 'Control de tormenta desconocido',
    'Check must be true or left out': 'La revisión debe ser verdadera o quedar fuera',
    'End the storm first': 'Primero termina la tormenta',
    'The storm is already open': 'La tormenta ya está abierta',
    'There is no storm to reopen': 'No hay tormenta que reabrir',
    'No check night is open': 'No hay una noche de revisión abierta',
    'Depth is 0 to 60 inches': 'La profundidad es de 0 a 60 pulgadas',
    "You're not on tonight's Board. Ask Matt to add you.": 'No estás en el tablero de esta noche. Pídele a Matt que te agregue.',
    "Only Matt or a route lead on tonight's Board can do that.": 'Solo Matt o un líder de ruta en el tablero de esta noche puede hacer eso.',
    'The finish is before the start': 'La salida es antes de la entrada',
    'That shift is not part of this storm': 'Ese turno no es parte de esta tormenta',
    'A time is YYYY-MM-DDTHH:MM, a real date and minute': 'Una hora es AAAA-MM-DDTHH:MM, una fecha y un minuto reales',
    'A time cannot be in the future': 'Una hora no puede estar en el futuro',
    'Only Matt can do that.': 'Solo Matt puede hacer eso.',
    // Hub keys on Matt's Roster (hub keys, 12/4/26, shell 100). Matt's screen: no crew read owed. The refusals are makeHubKey's and
    // cancelHubKey's; "A key name is N characters at most" is a rule below; "Busy, try again." is a row above.
    // Crew hours (12/8/26, lib/hoursui.js), DRAFTS: the Hours page's whole lines; the stamped ones are rules.
    'No BuilderTrend read yet this week.': 'Aún no hay lectura de BuilderTrend esta semana.',
    'No BuilderTrend read for this week.': 'No hay lectura de BuilderTrend para esta semana.',
    'Counts BuilderTrend shifts on open jobs only.': 'Cuenta solo los turnos de BuilderTrend en trabajos abiertos.',
    // The Hours page's own words (lib/app.js renderHours, shell 107) and the server's refusals for the BT names and the hours (R14).
    'H2B under 32': 'H2B con menos de 32 h',
    'Everyone': 'Todos',
    '‹ Last week': '‹ Semana pasada',
    'This week ›': 'Esta semana ›',
    // The season view (Task 13), DRAFTS (tú). The whole lines with numbers in them are rules below.
    'avg —': 'prom —',
    'Hours need a connection.': 'Para ver las horas hace falta conexión.',
    // Matt's overtime email boxes on the Hours page (12/19/26), DRAFTS (tú). The state lines with the time are rules below.
    'Overtime email to:': 'Correo de horas extra para:',
    'Heads-up at:': 'Aviso a las:',
    // The server's refusals for the overtime boxes and the daily hours (the toast and the Read BT line show them), DRAFTS.
    'Give up to 5 addresses': 'Pon hasta 5 direcciones',
    'Each address is one address: exactly one @, no spaces, commas or semicolons, at most 120 characters': 'Cada dirección es una sola: exactamente una @, sin espacios, comas ni puntos y coma, de 120 caracteres como máximo',
    'The heads-up number is above 0 and below 40, with at most one decimal': 'El número del aviso es mayor que 0 y menor que 40, con una sola cifra tras el punto, como máximo',
    'The daily hours are not in the shape I expect. Nothing saved.': 'Las horas por día no tienen la forma esperada. No se guardó nada.',
    'The daily hours cover too many days. Nothing saved.': 'Las horas por día cubren demasiados días. No se guardó nada.',
    'A day is not a date. Nothing saved.': 'Un día no es una fecha. No se guardó nada.',
    'A day has no list of people. Nothing saved.': 'Un día no tiene lista de personas. No se guardó nada.',
    // The Read BT button and its status line (crew hours Task 10, lib/app.js carry), DRAFTS (tú); "BT" stays BT.
    'Read BT': 'Leer BT',
    'Waiting for BT…': 'Esperando a BT…',
    'Saving BT hours…': 'Guardando las horas de BT…',
    'Saved BT hours.': 'Se guardaron las horas de BT.',
    'Already saved.': 'Ya estaba guardado.',
    'Could not open BT. Allow pop-ups for this page and try again.': 'No se pudo abrir BT. Permite las ventanas emergentes en esta página e inténtalo de nuevo.',
    'Pick a week': 'Elige una semana',
    'Only crew and lead cards link to BT': 'Solo las tarjetas de cuadrilla y de líder se vinculan a BT',
    'BT names must be up to 4 names of up to 80 characters': 'Los nombres de BT son hasta 4 nombres de hasta 80 caracteres',
    'The hours are not in the shape I expect. Nothing saved.': 'Las horas no vienen en la forma que espero. No se guardó nada.',
    'The hours have no read time. Nothing saved.': 'Las horas no tienen hora de lectura. No se guardó nada.',
    'The hours must cover one or two weeks. Nothing saved.': 'Las horas deben cubrir una o dos semanas. No se guardó nada.',
    'A week does not start on a Sunday. Nothing saved.': 'Una semana no empieza en domingo. No se guardó nada.',
    'A week has no list of people. Nothing saved.': 'Una semana no tiene lista de personas. No se guardó nada.',
    'A BT name is empty or longer than 120 characters. Nothing saved.': 'Un nombre de BT está vacío o tiene más de 120 caracteres. No se guardó nada.',
    'Minutes must be a whole number from 0 to 20160. Nothing saved.': 'Los minutos deben ser un número entero de 0 a 20160. No se guardó nada.',
    'The hours have a read time in the future. Nothing saved.': 'Las horas tienen una hora de lectura en el futuro. No se guardó nada.',
    'A clock-in time is not a time. Nothing saved.': 'Una hora de entrada no es una hora. No se guardó nada.',
    'The save has no batch id. Nothing saved.': 'El guardado no tiene identificador de lote. No se guardó nada.',
    'The hours are too big. Nothing saved.': 'Las horas son demasiado grandes. No se guardó nada.',
    "The hours didn't arrive whole. Nothing saved.": 'Las horas no llegaron completas. No se guardó nada.',
    'The hours are not readable. Nothing saved.': 'Las horas no se pueden leer. No se guardó nada.',
    'Hub keys': 'Claves del hub',
    'Make key': 'Crear clave',
    "Name, e.g. Plow office hub": 'Nombre, p. ej. hub de la oficina de Plow',
    "Copy it now. It won't be shown again.": 'Cópiala ahora. No se mostrará otra vez.',
    'Key made but not shown: cancel it and make another': 'Clave creada pero no mostrada: cancélala y crea otra',
    'Copied': 'Copiada',
    'Cancel key': 'Cancelar clave',
    'stops working at once.': 'deja de funcionar al instante.',
    'Name the key': 'Ponle un nombre a la clave',
    'A live key already has that name': 'Ya hay una clave activa con ese nombre',
    'No such key': 'No existe esa clave',
    // The server's door refusal for the storm controls and Hand off now (stormcontrols-1, 11/27/26; crew read owed).
    'Only the dispatcher or Matt can do that.': 'Solo el despachador o Matt puede hacer eso.',
    'Pick a person': 'Elige una persona',
    'Unknown person': 'Persona desconocida',
    'Profile no longer exists': 'El perfil ya no existe',
    'Profile is not approved': 'El perfil no está aprobado',
    "You're signed in, but not on the snow crew yet. Ask Matt to add you.": 'Ya iniciaste sesión, pero todavía no estás en la cuadrilla de nieve. Pídele a Matt que te agregue.',
    'That picture is not a JPEG': 'Esa foto no es JPEG',
    'That picture is too big': 'Esa foto es demasiado grande',
    'That record no longer exists. Reload.': 'Ese registro ya no existe. Vuelve a cargar.',
    'Name is required': 'El nombre es obligatorio',
    'Needs clearance must be short text, like JBER': 'Necesita autorización debe ser texto corto, como JBER',
    'Customer must be short text, like ANTHC': 'Cliente debe ser texto corto, como ANTHC',
    'Callout depth is inches, more than 0 and at most 24': 'La profundidad de llamado es en pulgadas, más de 0 y como máximo 24',
    'Day rank is a whole number from 1 to 99': 'El orden de día es un número entero de 1 a 99',
    'Units are bobcat and snowrator only': 'Las unidades son solo bobcat y snowrator',
    'A move needs a time': 'Un movimiento necesita una hora',
    'Role must be lead or member on a route, and empty off one': 'El papel debe ser líder o miembro en una ruta, y vacío fuera de una ruta',
    'Shift must be night-YYYY-MM-DD or day-YYYY-MM-DD': 'El turno debe ser night-AAAA-MM-DD o day-AAAA-MM-DD',
    'A zone needs at least 3 corners': 'Una zona necesita al menos 3 esquinas',
    'A corner is not a map position': 'Una esquina no es una posición en el mapa',
    'That outline crosses itself': 'Ese contorno se cruza consigo mismo',
    'Rides with must be someone else on the roster': 'Viaja con debe ser otra persona de la lista',   // the server's roster check
    // Route sheets to Trello (12/1/26, lib/trelloui.js): the Storm tab's Trello block, the Send window, the Look at these lines.
    // DRAFTS, the dispatcher's read owed. "Hojas" are the route sheets (plural), so the states read in the plural.
    'Not sent': 'Sin enviar',
    'Titan copy is not set up.': 'La copia a Titan no está configurada.',   // DRAFT (lib/titanline.js), the dispatcher's read owed
    'Changed since sent': 'Cambiaron desde que se enviaron',
    'Send to Trello': 'Enviar a Trello',
    'Send updated sheets': 'Enviar las hojas actualizadas',
    'no crew on the Post': 'sin cuadrilla en la publicación',
    'Done, no Out time': 'Listo, sin hora de salida',
    'no In time': 'sin hora de entrada',
    'Shoveled not answered': 'Paleado sin contestar',
    'ice melt and sand left blank (type 0 if none)': 'derretidor de hielo y arena en blanco (escribe 0 si no usaste)',
    'snow depth not entered': 'profundidad de nieve sin anotar',
    'no minutes': 'sin minutos',
    'no operator': 'sin operador',
    'View and send': 'Ver y enviar',
    'Sent to Trello.': 'Enviadas a Trello.',
    'Walks route sheets': 'Hojas de ruta de banquetas',
    'Loading the sheets…': 'Cargando las hojas…',
    'Nothing to look at': 'Nada que revisar',
    // "Close it", the button's word (Close storm (cleanup done)): Matt 12/1/26, over the design's "End it".
    'To fix: Reopen the storm, fix, Close it, then Send updated sheets.': 'Para corregir: reabre la tormenta, corrige, ciérrala y luego envía las hojas actualizadas.',
    'Route sheets': 'Hojas de ruta',   // the preview frame's title
    'No signal. Try again.': 'Sin señal. Intentar de nuevo.',
    'No answer yet. Checking…': 'Todavía sin respuesta. Revisando…',
    // The Start storm reminder's buttons (12/1/26). "Send them" also bites into the reminder's own sentence before its rule runs:
    // the rule below reads "Enviarlas first?" too.
    'Send them': 'Enviarlas',
    'Start anyway': 'Empezar de todos modos',
    // The server's Trello words (trello.js words, Code.js trelloShift_): shown in the window and on a failed row. DRAFTS.
    "Trello isn't set up yet (Matt's step).": 'Trello todavía no está configurado (le toca a Matt).',
    'Trello refused the key or token. Matt: make a new token.': 'Trello rechazó la clave o el token. Matt: haz un token nuevo.',
    "The fieldops account isn't on the Snow Operations board. Ask Todd to add it.": 'La cuenta fieldops no está en el tablero Snow Operations. Pídele a Todd que la agregue.',
    "Trello didn't answer. Try again in a minute.": 'Trello no contestó. Intenta de nuevo en un minuto.',
    "Sheets are on the card; the billing comment didn't post. Send again to post it.": 'Las hojas están en la tarjeta; el comentario de facturación no se publicó. Envía de nuevo para publicarlo.',
    'Still sending these. Check again in a minute.': 'Todavía se están enviando. Revisa de nuevo en un minuto.',
    'Already sent, nothing changed.': 'Ya se enviaron, nada cambió.',
    "A newer storm has started. These sheets can't be sent from the app now.": 'Ya empezó una tormenta más nueva. Estas hojas ya no se pueden enviar desde la app.',
    "That shift isn't over yet, or has no route sheets.": 'Ese turno todavía no termina, o no tiene hojas de ruta.',
    // The whole-branch review's two (12/1/26, DRAFTS): the outcome row could not be saved; something threw mid-send.
    "The sheets are on the card, but the app couldn't record that. Send again after 6 minutes.": 'Las hojas están en la tarjeta, pero la app no pudo registrarlo. Envía de nuevo después de 6 minutos.',
    'Something went wrong sending the sheets. Try again; if it keeps happening, tell Matt.': 'Algo salió mal al enviar las hojas. Intenta de nuevo; si sigue pasando, avísale a Matt.',
  };

  // Applied after the dictionary pass, in order, for the phrases whose word order
  // changes around a number or a name. The dictionary must not hold a bare word
  // these patterns begin with ("Snow", "Curbs"), or the pass would eat the front
  // of the phrase before the rule sees it; "Pass" and "Clean again" ARE rows, so
  // the clean-again line is matched in its half-translated form.
  // The Titan copy line's time in Spanish (12/5/26): "9:05 PM" today reads "desde las 9:05 PM" / "a las 9:05 PM" ("la" for one
  // o'clock only); "12/3 9:05 PM" from another day reads "desde el 12/3 a las 9:05 PM" / "el 12/3 a las 9:05 PM". No time, nothing.
  function titanWhenEs(t, since) {
    if (!t) return '';
    var d = /^(\d{1,2}\/\d{1,2}) (.+)$/.exec(t), time = d ? d[2] : t, art = /^1:/.test(time) ? 'la ' : 'las ';
    if (d) return (since ? ' desde el ' : ' el ') + d[1] + ' a ' + art + time;
    return (since ? ' desde ' : ' a ') + art + time;
  }

  // Crew hours (12/8/26, lib/hoursui.js), DRAFTS: a weekday's short name, and a wall stamp's "a las" as the Titan lines say it.
  var HOURS_DOW = { Sun: 'dom', Mon: 'lun', Tue: 'mar', Wed: 'mié', Thu: 'jue', Fri: 'vie', Sat: 'sáb' };
  function hoursWhenEs(dow, md, time) { return 'el ' + HOURS_DOW[dow] + ' ' + md + ' a ' + (/^1:/.test(time) ? 'la ' : 'las ') + time; }

  var ES_RULES = [
    // Heat off (12/23/26): one o'clock is "a la", every other hour "a las".
    [/^Pendiente: la calefacción se apagó a las (?=1:)/, 'Pendiente: la calefacción se apagó a la '],
    // Crew training record (12/9/26, Task 7, lib/trainsheet.js). Each is the WHOLE text node. The written date (ruling R15, day and month lower case):
    [/^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), (January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})$/, function (m, wd, mo, d, y) {
      var W = { Sunday: 'domingo', Monday: 'lunes', Tuesday: 'martes', Wednesday: 'miércoles', Thursday: 'jueves', Friday: 'viernes', Saturday: 'sábado' };
      var M = { January: 'enero', February: 'febrero', March: 'marzo', April: 'abril', May: 'mayo', June: 'junio', July: 'julio', August: 'agosto', September: 'septiembre', October: 'octubre', November: 'noviembre', December: 'diciembre' };
      return W[wd] + ', ' + d + ' de ' + M[mo] + ' de ' + y; }],
    // The record's phrases, each its own element (R25): a score, the missed statements, the level tag, the try number, the season's words.
    // The quiz and check-off names beside them sit under data-no-es; the key's Yes / No use the ^Yes$ rule below and the one-word No.
    [/^(\d+) of (\d+)$/, '$1 de $2'],
    [/^missed (\d+(?:, \d+)*)$/, 'incorrectas: $1'],
    [/^(\d+) of (\d+) answered \(not finished\)$/, '$1 de $2 respondidas (sin terminar)'],
    [/^try (\d+)$/, 'intento $1'],
    [/^(\d+) pages?$/, function (m, n) { return n + (Number(n) === 1 ? ' página' : ' páginas'); }],   // the print bar's count
    [/^L(\d+)$/, 'N$1'],
    [/^not finished$/, 'sin terminar'],
    [/^then$/, 'luego'],
    [/^not started$/, 'sin empezar'],
    [/^not open yet$/, 'todavía no está abierto'],
    // The crew's Training screen (Task 9): single words are exact-text rules (a bare row would bite into longer phrases).
    [/^Training$/, 'Capacitación'],
    // The trainers' screen (Task 10). Exact text, so none bites into a longer phrase ("Today" is not "Today's").
    [/^Today$/, 'Hoy'],
    [/^Everyone$/, 'Todos'],
    [/^Pick a day$/, 'Elige un día'],
    [/^Day$/, 'Día'],   // the day box's first line
    [/^Nothing this day$/, 'Nada este día'],
    [/^Nobody found\.$/, 'No se encontró a nadie.'],
    [/^Fresh try$/, 'Intento nuevo'],
    [/^Missed:$/, 'Incorrectas:'],
    [/^not yet$/, 'todavía no'],
    [/^Begin$/, 'Empezar'],          // not "Start": the site card's times line has the exact rule ^Start$ -> Inicio
    [/^Continue$/, 'Seguir'],
    [/^Right$/, 'Correcto'],
    [/^Saving (\d+) answers?…$/, function (m, n) { return 'Guardando ' + n + (Number(n) === 1 ? ' respuesta…' : ' respuestas…'); }],
    // M3 (final review 12/10/26): a day whose training PDF the server still owes after a failed attempt (the trainers' screen). DRAFT, tú.
    [/^Training PDF for (\d{1,2}\/\d{1,2}) not saved yet: tries again tonight\.$/, 'El PDF de capacitación del $1 todavía no se ha guardado: se vuelve a intentar esta noche.'],
    // Task 6 (12/11/26), DRAFTS: the class line under the roll call button and the two Trello lines (the trainers' screen).
    [/^(\d+) done · (\d+) answering · (\d+) not started$/, '$1 terminaron · $2 contestando · $3 sin empezar'],
    [/^Trello card for (\d{1,2}\/\d{1,2}) not made yet: tries again tonight\.$/, 'La tarjeta de Trello del $1 todavía no se ha hecho: se vuelve a intentar esta noche.'],
    [/^Where everyone stands not updated in Trello yet: tries again tonight\.$/, 'Cómo va cada quien todavía no se ha actualizado en Trello: se vuelve a intentar esta noche.'],
    // The trainers' roll call (12/11/26), DRAFTS: the bar and the count, the Board shortcut and its lines, the waiting cards.
    // The phrase row 'Roll call' -> 'Pasar lista' runs BEFORE these rules, so the text reaches them already half Spanish: both openings match.
    [/^(?:Roll call|Pasar lista) · Here today: (\d+) of (\d+)$/, 'Pasar lista · Presentes hoy: $1 de $2'],
    [/^(?:Roll call|Pasar lista) · Here (\d{1,2}\/\d{1,2}): (\d+) of (\d+)$/, 'Pasar lista · Presentes el $1: $2 de $3'],
    [/^Here today: (\d+) of (\d+)$/, 'Presentes hoy: $1 de $2'],
    // Class mode (Task 5, 12/17/26), DRAFTS: the count on the TV and the trainer's class bar; the results after the last question.
    [/^(\d+) of (\d+) answered$/, '$1 de $2 contestaron'],
    [/^(\d+) of (\d+) passed$/, '$1 de $2 aprobaron'],
    [/^Here (\d{1,2}\/\d{1,2}): (\d+) of (\d+)$/, 'Presentes el $1: $2 de $3'],
    [/^Tick tonight's Board \((\d+)\)$/, 'Marcar el tablero de esta noche ($1)'],
    [/^Ticking (\d+) of (\d+)…$/, 'Marcando $1 de $2…'],
    [/^Ticked (\d+)\.$/, 'Marcados: $1.'],
    [/^Ticked (\d+)\. (\d+) didn't go through: tap them by hand\.$/, 'Marcados: $1. $2 no se guardaron: márcalos a mano.'],
    [/^Waiting to be added \((\d+)\)$/, 'Esperando que los agreguen ($1)'],
    [/^Not linked to BT \((\d+)\)$/, 'Sin vincular a BT ($1)'],
    [/^That BT name is already on (.+?)'s card$/, 'Ese nombre de BT ya está en la tarjeta de $1'],
    // The Link screen (12/12/26): the check's own button (an exact rule, so no other line with the word changes), and the words
    // around the card's name on the button and in the check. The name sits in its own data-no-es span, so each line is two or three
    // text nodes ("Link a BT name to " + name + "…"), and Spanish keeps the name at the end, where English has it.
    [/^Link$/, 'Vincular'],
    [/^Link a BT name to$/, 'Vincular un nombre de BT a'],
    [/^Link this BT name to$/, '¿Vincular este nombre de BT a'],
    [/^Link this BT name to this card\?$/, '¿Vincular este nombre de BT a esta tarjeta?'],
    // The season view's lines (crew hours Task 13), DRAFTS: a weekday keeps its short name, a count says week or weeks.
    [/^Season$/, 'Temporada'],   // an exact-text rule, not a row: a row would also bite into "Season 2026-27: ..."
    [/^avg (.+)$/, 'prom $1'],
    [/^season (.+)$/, 'temporada $1'],
    [/^under 32: (\d+) of (\d+) weeks?$/, function (m, n, w) { return 'menos de 32: ' + n + ' de ' + w + (w === '1' ? ' semana' : ' semanas'); }],
    [/^Season (\d{4}-\d{2}): finished weeks (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) - (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) \((\d+) weeks?\)\. This week so far is on the week view\.$/, function (m, ss, a, b, c, d, n) {
      return 'Temporada ' + ss + ': semanas terminadas ' + HOURS_DOW[a] + ' ' + b + ' - ' + HOURS_DOW[c] + ' ' + d + ' (' + n + (n === '1' ? ' semana' : ' semanas') + '). Esta semana hasta ahora está en la vista de la semana.'; }],
    [/^Season (\d{4}-\d{2}): no finished week yet\.$/, 'Temporada $1: aún no hay una semana terminada.'],
    [/^(\d+) weeks? (?:was|were) last read before (?:it|they) ended, so (?:its|their) hours may be short\.$/, function (m, n) {
      return n === '1' ? '1 semana se leyó por última vez antes de que terminara, así que sus horas pueden estar incompletas.' : n + ' semanas se leyeron por última vez antes de que terminaran, así que sus horas pueden estar incompletas.'; }],
    [/^(\d+) weeks? (?:has|have) no BT read and (?:is|are) left out\.$/, function (m, n) {
      return n === '1' ? '1 semana no tiene lectura de BT y se deja fuera.' : n + ' semanas no tienen lectura de BT y se dejan fuera.'; }],
    [/^on the clock$/, 'en turno'],         // an exact-text rule, not a row: a row would also bite into "still on the clock" (lib/boardui.js clearAsk)
    [/^From BuilderTrend, read (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) (\d{1,2}:\d{2} [AP]M)$/, function (m, dow, md, t) {
      return 'De BuilderTrend, leído ' + hoursWhenEs(dow, md, t); }],
    [/^BT hours as of (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}:\d{2} [AP]M)$/, function (m, dow, t) {   // Add people... (12/8/26), a draft
      return 'Horas de BT al ' + HOURS_DOW[dow] + ' a ' + (/^1:/.test(t) ? 'la ' : 'las ') + t; }],
    [/^Not read since (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) (\d{1,2}:\d{2} [AP]M)\. The 6 AM and 4 PM reads need the laptop on and signed in to BT and Shovel Command\.$/, function (m, dow, md, t) {
      return 'Sin leer desde ' + hoursWhenEs(dow, md, t) + '. Las lecturas de las 6 AM y las 4 PM necesitan la laptop encendida y con sesión iniciada en BT y Shovel Command.'; }],
    [/^Overtime email: not sent since (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) (\d{1,2}:\d{2} [AP]M): Matt signs in to Microsoft again\.$/, function (m, dow, md, t) {
      return 'Correo de horas extra: sin enviar desde ' + hoursWhenEs(dow, md, t) + ': Matt vuelve a iniciar sesión en Microsoft.'; }],
    [/^Overtime email: not sent since (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) (\d{1,2}:\d{2} [AP]M): Microsoft refused it \(ask Titan IT about Mail\.(?:Send|Enviar)\)\.$/, function (m, dow, md, t) {
      return 'Correo de horas extra: sin enviar desde ' + hoursWhenEs(dow, md, t) + ': Microsoft lo rechazó (pregunta a TI de Titan por Mail.Send).'; }],
    [/^Overtime email: not sent since (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) (\d{1,2}:\d{2} [AP]M): Microsoft would not take it \(check the addresses\)\.$/, function (m, dow, md, t) {
      return 'Correo de horas extra: sin enviar desde ' + hoursWhenEs(dow, md, t) + ': Microsoft no lo aceptó (revisa las direcciones).'; }],
    [/^Overtime email: not sent since (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) (\d{1,2}:\d{2} [AP]M): trying again every 15 min\.$/, function (m, dow, md, t) {
      return 'Correo de horas extra: sin enviar desde ' + hoursWhenEs(dow, md, t) + ': se vuelve a intentar cada 15 min.'; }],
    [/^The laptop's sign-in ends (\d{1,2}\/\d{1,2}): sign in again on the laptop before then\.$/, 'El inicio de sesión de la laptop termina el $1: vuelve a iniciar sesión en la laptop antes de esa fecha.'],
    [/^The laptop's sign-in ended (\d{1,2}\/\d{1,2}): sign in again on the laptop\.$/, 'El inicio de sesión de la laptop terminó el $1: vuelve a iniciar sesión en la laptop.'],
    [/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2}) - (Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}\/\d{1,2})$/, function (m, a, b, c, d) {
      return HOURS_DOW[a] + ' ' + b + ' - ' + HOURS_DOW[c] + ' ' + d; }],
    // Route sheets to Trello (12/1/26, lib/trelloui.js), DRAFTS, the dispatcher's read owed. A sent row: the time, then the name in its
    // own data-no-es span. The Start storm reminder is one text node with the shift label inside it; the dictionary pass may already
    // have turned "Send" into "Enviar", so both are read.
    // The server's Trello sentences with a name in them (12/1/26, DRAFTS): the shift label, a list or card name kept as written.
    [/^No "(.+)" list on the Snow Operations board\.$/, 'No hay una lista "$1" en el tablero Snow Operations.'],
    [/^No Trello card for (Night|Day) of (\d+\/\d+)\. Make the card \((.+)\), then (?:Send|Enviar) again\.$/, function (m, k, d, card) {
      return 'No hay tarjeta de Trello para ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d + '. Haz la tarjeta (' + card + ') y luego envía de nuevo.'; }],
    [/^Two Trello cards could be (Night|Day) of (\d+\/\d+)\. Tap the right one:$/, function (m, k, d) {
      return 'Dos tarjetas de Trello podrían ser ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d + '. Toca la correcta:'; }],
    [/^One Trello card could be (Night|Day) of (\d+\/\d+), but it doesn't say Operations\. Tap it if it's the right one:$/, function (m, k, d) {
      return 'Una tarjeta de Trello podría ser ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d + ', pero no dice Operations. Tócala si es la correcta:'; }],
    [/^Trello said no \(error (\d+)\)\. (?:Try again|Intentar de nuevo); if it keeps happening, tell Matt\.$/, 'Trello dijo que no (error $1). Intenta de nuevo; si sigue pasando, avísale a Matt.'],
    [/^(.+) is sending these now\.$/, '$1 está enviando estas hojas ahora.'],
    // Titan copy (12/3/26, lib/titanline.js), DRAFTS, the dispatcher's read owed (tú). The time is the app's own "9:05 PM", or "12/3 9:05 PM"
    // when it is from another day (12/5/26); titanWhenEs (above) says it. The waiting line may carry no count (12/5/26): "esperando" alone.
    // A file name sits in its own data-no-es span, so the skipped line is one text node.
    [/^Titan copy: (?:(\d+) PDFs? )?waiting(?: since ((?:\d{1,2}\/\d{1,2} )?\d{1,2}:\d{2} [AP]M))?\. Trying again every 15 min\.$/, function (m, n, t) {
      return 'Copia a Titan: ' + (n ? n + ' PDF esperando' : 'esperando') + titanWhenEs(t, true) + '. Se vuelve a intentar cada 15 min.'; }],
    [/^Titan copy stopped(?: at ((?:\d{1,2}\/\d{1,2} )?\d{1,2}:\d{2} [AP]M))?: Matt signs in to Microsoft again\.$/, function (m, t) {
      return 'La copia a Titan se detuvo' + titanWhenEs(t, false) + ': Matt tiene que iniciar sesión en Microsoft otra vez.'; }],
    [/^Titan copy refused(?: at ((?:\d{1,2}\/\d{1,2} )?\d{1,2}:\d{2} [AP]M))?: Fieldops cannot write to the Snow folder\.$/, function (m, t) {
      return 'La copia a Titan fue rechazada' + titanWhenEs(t, false) + ': Fieldops no puede escribir en la carpeta Snow.'; }],
    [/^(\d+) PDFs? could not be copied:$/, function (m, n) { return Number(n) === 1 ? '1 PDF no se pudo copiar:' : n + ' PDF no se pudieron copiar:'; }],
    [/^Look at these \((\d+)\)$/, 'Para revisar ($1)'],   // the Trello window's list heading, the count of lines
    [/^Sent (\d{1,2}:\d{2} [AP]M) by$/, function (m, t) { return 'Enviadas' + (/^1:/.test(t) ? ' a la ' : ' a las ') + t + ' por'; }],
    [/^(Night|Day) of (\d+\/\d+) sheets aren't on Trello yet\. (?:Send them|Enviar them|Enviarlas) first\?$/, function (m, k, d) {
      return 'Las hojas de ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d + ' todavía no están en Trello. ¿Enviarlas primero?'; }],
    [/^(Night|Day) of (\d+\/\d+) sheets changed since they were sent\. (?:Send|Enviar) the update first\?$/, function (m, k, d) {
      return 'Las hojas de ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d + ' cambiaron desde que se enviaron. ¿Enviar la actualización primero?'; }],
    // Notify the crew (Task 9): the lines built with a count, a time and a name. The rows have already turned the quoted alert and
    // "Send" Spanish; a name sits in its own data-no-es span, so a line with a name is two text nodes, each with its rule. "a la 1:05"
    // for one o'clock, "a las" for every other hour.
    // The Notify box gap (11/27/26): one question for every count, and the sign-in's count on the line under it. Read owed.
    [/^Enviar "(.+)" to everyone who has snow alerts on\?$/, function (m, q) { return '¿Enviar "' + q + '" a todos los que tienen las alertas de nieve activadas?'; }],
    [/^When this app opened, that was (\d+) phones? \((\d+) (?:people|person)\)\.$/, function (m, n, p) {
      return 'Cuando se abrió la app, ' + (Number(n) === 1 ? 'era 1 teléfono' : 'eran ' + n + ' teléfonos') + ' (' + p + (Number(p) === 1 ? ' persona' : ' personas') + ').'; }],
    [/^Sent to (\d+) phones? at (.+)\.$/, function (m, n, t) { return 'Enviado a ' + n + (Number(n) === 1 ? ' teléfono' : ' teléfonos') + (/^1:/.test(t) ? ' a la ' : ' a las ') + t + '.'; }],
    [/^(\d+) phones? can no longer be reached\.$/, function (m, n) { return Number(n) === 1 ? n + ' teléfono ya no se puede alcanzar.' : n + ' teléfonos ya no se pueden alcanzar.'; }],
    [/^(\d+) phones? did not accept it\.$/, function (m, n) { return Number(n) === 1 ? n + ' teléfono no lo aceptó.' : n + ' teléfonos no lo aceptaron.'; }],
    [/^Last alert: (.+) by$/, function (m, t) { return 'Última alerta: ' + t + ' por'; }],
    [/^· (\d+) phones?\.$/, function (m, n) { return '· ' + n + (Number(n) === 1 ? ' teléfono.' : ' teléfonos.'); }],
    [/^Already sent at (.+) by$/, function (m, t) { return 'Ya se envió' + (/^1:/.test(t) ? ' a la ' : ' a las ') + t + ' por'; }],
    [/^\. Wait (\d+) (?:minutos|minutes|minute) between alerts\.$/, function (m, n) { return '. Espera ' + n + (Number(n) === 1 ? ' minuto' : ' minutos') + ' entre alertas.'; }],
    [/^Snow alerts: on \((\d+) phones?\)$/, function (m, n) { return 'Alertas de nieve: activadas (' + n + (Number(n) === 1 ? ' teléfono)' : ' teléfonos)'); }],
    [/^Snow until (.+)$/, 'Nieve hasta las $1'],
    // crew cards (11/24/26): the tab name and the card's number words, whole text nodes only
    [/^Crew$/, 'Cuadrilla'],
    // the Site card's Shoveled answer (11/25/26): the whole text node only (a bare 'Yes' row would half-translate a longer phrase with no row of its own);
    // No reads the same in Spanish, so it has no row
    [/^Yes$/, 'Sí'],
    // the Storm tab's per-person counts (11/25/26), whole text nodes only: a bare 'bag' / 'bucket' row would reach typed text
    [/^(\d+) bags?$/, function (m, n) { return n + (Number(n) === 1 ? ' bolsa' : ' bolsas'); }],
    [/^(\d+) buckets?$/,function (m, n) { return n + (Number(n) === 1 ? ' cubeta' : ' cubetas'); }],
    // the Stats card's Materials row (season material counter, 12/17/26), whole text nodes only: "Ice melt 4 bags · Sand 6 buckets", either part alone
    [/^Materials$/, 'Materiales'],
    [/^Ice melt (\d+(?:\.\d+)?) bags?(?: · Sand (\d+(?:\.\d+)?) buckets?)?$/, function (m, b, k) {
      var out = 'Derretidor de hielo ' + b + (Number(b) === 1 ? ' bolsa' : ' bolsas');
      if (k !== undefined) out += ' · Arena ' + k + (Number(k) === 1 ? ' cubeta' : ' cubetas');
      return out;
    }],
    // the Storm tab's Materials box (12/17/26): the season line, the total lines with their pounds, and a count with decimals
    [/^Materials, season (\S+)$/, 'Materiales, temporada $1'],
    [/^\(counted (.+)\)$/, '(contado a las $1)'],
    [/^Ice melt (\d+(?:\.\d+)?) bags? \(([\d,]+) lb\)$/, function (m, n, l) { return 'Derretidor de hielo ' + n + (Number(n) === 1 ? ' bolsa' : ' bolsas') + ' (' + l + ' lb)'; }],
    [/^Sand (\d+(?:\.\d+)?) buckets? \(([\d,]+) lb\)$/, function (m, n, l) { return 'Arena ' + n + (Number(n) === 1 ? ' cubeta' : ' cubetas') + ' (' + l + ' lb)'; }],
    [/^(\d+\.\d+) bags$/, '$1 bolsas'],
    [/^(\d+\.\d+) buckets$/, '$1 cubetas'],
    [/^Sand (\d+(?:\.\d+)?) buckets?$/, function (m, k) { return 'Arena ' + k + (Number(k) === 1 ? ' cubeta' : ' cubetas'); }],
    [/^(\d+) seasons$/, '$1 temporadas'],
    // Crew reminder (12/21/26), whole text nodes only: the window's two box names, its quick times, and what somebody else had saved
    [/^Bags$/, 'Bolsas'],
    [/^Buckets$/, 'Cubetas'],
    [/^(\d+) min ago$/, 'Hace $1 min'],
    [/^: (\d+(?:\.\d+)?) bags?(?:, (\d+(?:\.\d+)?) buckets?)?$/, function (m, b, k) {
      return ': ' + b + (Number(b) === 1 ? ' bolsa' : ' bolsas') + (k === undefined ? '' : ', ' + k + (Number(k) === 1 ? ' cubeta' : ' cubetas'));
    }],
    [/^: (\d+(?:\.\d+)?) buckets?$/, function (m, k) { return ': ' + k + (Number(k) === 1 ? ' cubeta' : ' cubetas'); }],
    // iPhone print (12/16/26): the PDF's progress beside Print, whole text nodes only
    [/^Making the PDF: page (\d+) of (\d+)…$/, 'Haciendo el PDF: página $1 de $2…'],
    // the print view's wait line (route list polish, 11/26/26), whole text nodes only. Crew read owed.
    [/^Translating (\d+) lines?…$/, function (m, n) { return 'Traduciendo ' + n + (Number(n) === 1 ? ' línea…' : ' líneas…'); }],
    [/^(\d+) lines? will print in English\.$/, function (m, n) { return n + (Number(n) === 1 ? ' línea se imprimirá en inglés.' : ' líneas se imprimirán en inglés.'); }],
    [/^about (\d+) football fields?$/, function (m, n) { return Number(n) === 1 ? 'un campo de fútbol americano' : 'unos ' + n + ' campos de fútbol americano'; }],
    [/^Winter (\S+) · counted at (.+)$/, 'Invierno $1 · contado a las $2'],
    [/^Winter (\S+)$/, 'Invierno $1'],   // the shared picture's footer words
    // the site card's times line: exactly "Start" then "· Finish" as text nodes (never a bare 'Start' row:
    // it would turn a lead's "Start storm" into "Inicio storm")
    [/^Start$/, 'Inicio'],
    // the Sites tab's customer button "All <count>" and its Clear (Matt, 11/15/26): exact text nodes, because a bare row would turn
    // "Clear all snow" or "All sites" half Spanish; the button's count sits in its own element
    [/^All$/, 'Todos'],
    // the Directions link (Matt, 11/20/26): the bare word only as a whole text node
    [/^Directions$/, 'Cómo llegar'],
    // the Next site bar's label (Matt, 11/20/26): only the bare label
    [/^Next:$/, 'Siguiente:'],
    // route marks (Matt, 11/27/26): "On:" before the route names (their own data-no-es span) on an Add sites… row; only the bare label
    [/^On:$/, 'En:'],
    [/^Clear$/, 'Borrar'],
    // site times (11/11/26): exact text nodes, because a bare row would bite longer English ("Left by night", "Sign in")
    [/^Arrived$/, 'Llegué'],
    [/^Left$/, 'Salí'],
    [/^In$/, 'Entrada'],
    [/^Out$/, 'Salida'],
    [/^typed$/, 'escrito'],
    [/^Shift$/, 'Turno'],
    // shift times (11/11/26): the line on the card and the Board; the counts after a tap (from the server's `written`)
    [/^Ended$/, 'Terminó'],
    [/^Started for (\d+) (?:person|people)$/, function (m, n) { return 'Empezó el turno para ' + n + (Number(n) === 1 ? ' persona' : ' personas'); }],
    [/^Ended for (\d+) (?:person|people)$/, function (m, n) { return 'Terminó el turno para ' + n + (Number(n) === 1 ? ' persona' : ' personas'); }],
    [/^Start taken back for (\d+) (?:person|people)$/, function (m, n) { return 'Se deshizo el inicio para ' + n + (Number(n) === 1 ? ' persona' : ' personas'); }],
    [/^End taken back for (\d+) (?:person|people)$/, function (m, n) { return 'Se deshizo el final para ' + n + (Number(n) === 1 ? ' persona' : ' personas'); }],
    [/^Held$/, 'Registrado'],
    [/^nothing yet$/, 'nada todavía'],
    [/^Saved$/, 'Guardado'],
    [/^on (\d+\/\d+)$/, 'el $1'],
    [/^Night of (\d+\/\d+)$/, 'Noche del $1'],
    // Print crew times: one button per night, 'Night of 12/4 \u00b7 3 people' / 'Day of 12/6 \u00b7 1 person' (CrewTime.shiftLabel, then the count)
    [/^(Night|Day) of (\d+\/\d+) \u00b7 (\d+) (?:person|people)$/, function (m, k, d, n) { return (k === 'Night' ? 'Noche del ' : 'D\u00eda del ') + d + ' \u00b7 ' + n + (Number(n) === 1 ? ' persona' : ' personas'); }],
    [/^Day of (\d+\/\d+)$/, 'Día del $1'],
    [/^· Finish$/, '· Fin'],
    // after the 'Wrong PIN.' row
    [/^PIN incorrecto\. (\d+) tries left\.$/, 'PIN incorrecto. Quedan $1 intentos.'],
    // after the 'Add minutes for' row
    [/, or untick it$/, ', o desmárcala'],
    [/, or remove it$/, ', o quítala'],
    // Site card machine lines (11/24/26). Bobcat / Snowrator, the unit and the names are kept; each text node is matched whole.
    [/^(.+?) is on (.+?) twice$/, '$1 está en $2 dos veces'],
    [/^(.+?) is on two (Bobcat|Snowrator)s with no unit: pick the units$/, '$1 está en dos $2s sin unidad: elige las unidades'],
    [/^\+ Add a$/, '+ Agregar un'],
    [/^Attachment for (.+)$/, 'Aditamento para $1'],
    [/^(.+?) min, saved before machine lines$/, '$1 min, guardado antes de las líneas de máquina'],
    [/^as a line$/, 'como una línea'],
    [/^logged$/, 'registró a'],
    [/^later; that line counts\.$/, 'después; esa línea cuenta.'],
    // the card's bare words, whole text nodes only (final fix wave, 11/25/26)
    [/^Pick$/, 'Elegir'],
    [/^Remove$/, 'Quitar'],
    [/^Not sure$/, 'No sé'],
    [/^Unit:$/, 'Unidad:'],
    [/^Minutes:$/, 'Minutos:'],
    // the Unit pick's own units: one option text "<unit> (this site)"; the unit is copied as it is
    [/^(.+) \(this site\)$/, '$1 (este sitio)'],
    // a line the operator logged again on their own card (the replacing card's saver IS the operator)
    [/^logged this line again later; that line counts\.$/, 'registró esta línea de nuevo después; esa línea cuenta.'],
    // the Save guard's notice, split around the saver, the machine and the operator (each data-no-es). Crew read owed.
    // "Snowblower" / "Bucket" are rows, so the attachment's piece is matched in its half-translated form.
    [/^Saving replaces$/, 'Al guardar se reemplaza la línea de'],
    [/^'s$/, ':'],
    [/^(Soplador de nieve|Cucharón) line for$/, '$1 para'],
    [/^line for$/, 'para'],
    [/^\((\d+) min\)\. Add it here too if they ran it\.$/, '($1 min). Agrégala aquí también si la operó.'],
    // Tonight's head, after the 'posted' row; the shift label comes from lib/time.js shiftLabel
    [/^Night of (\d+\/\d+), publicado (.+)$/, 'Noche del $1, publicado $2'],
    [/^Day of (\d+\/\d+), publicado (.+)$/, 'Día del $1, publicado $2'],
    // Shifts worked: the text node after the name's own span
    [/^— (\d+) nights? · (\d+) days?$/, function (m, n, d) {
      return '— ' + n + (Number(n) === 1 ? ' noche' : ' noches') + ' · ' + d + (Number(d) === 1 ? ' día' : ' días');
    }],
    [/^Snow from (.+)$/, 'Nieve desde las $1'],
    [/^Snow for the next (\d+) h\+$/, 'Nieve durante las próximas $1 h o más'],
    [/^No snow in the next (\d+) h$/, 'Sin nieve en las próximas $1 h'],
    // lib/shiftlog.js curbItems(): 'Curbs' or 'Curbs <g> of <k>', then ': clear <width> ft back', then ' (about <feet with commas> ft)' (Matt, 11/12/26).
    // The metres are the feet x 0.3048 to one decimal (4 ft = 1.2 m). A walk a person named 'Curbs at dock' matches nothing here.
    [/^Curbs(?: (\d+) of (\d+))?: clear (\d+) ft back(?: \(about ([\d,]+) ft\))?$/, function (m, g, k, w, ft) {
      return 'Bordillos' + (g ? ' ' + g + ' de ' + k : '') + ': despejar ' + w + ' pies (' + (Number(w) * 0.3048).toFixed(1) + ' m)' + (ft ? ' (unos ' + ft + ' pies)' : '');
    }],
    // Site done / Site treated, the folded line's parts (each its own text node) and the Undo toast (lib/shiftlogui.js siteLineHtml, afterSiteReply).
    // 'All 1 walk done' / 'All <n> walks done'; '<k> of <n> walks done'; '<p> problem(s)'; 'Curbs: <c> left'. No bare row 'Curbs' or 'problem' may exist.
    [/^All (\d+) walks? done$/, function (m, n) { return Number(n) === 1 ? '1 recorrido terminado' : 'Los ' + n + ' recorridos terminados'; }],
    // A big site's toggle (lib/shiftlogui.js bigToggleHtml, 11/19/26): 'Show <n> walks' with ' \u00b7 <k> done' when any is done. The name bar needs no row (a site's name is data-no-es).
    [/^Show (\d+) walks(?: \u00b7 (\d+) done)?$/, function (m, n, k) { return 'Ver ' + n + ' recorridos' + (k === undefined ? '' : ' \u00b7 ' + k + (Number(k) === 1 ? ' terminado' : ' terminados')); }],
    [/^(\d+) of (\d+) walks done$/, '$1 de $2 recorridos terminados'],
    [/^(\d+) problems?$/, function (m, n) { return n + (Number(n) === 1 ? ' problema' : ' problemas'); }],
    [/^Curbs: (\d+) left$/, 'Bordillos: faltan $1'],
    // walk totals (Matt, 11/23/26), lib/totals.js walkParts(): each part is its own text node, 'Sidewalk <n> sq ft' / 'Heated <n>' / 'Hand <n>',
    // "sq ft" on the first part only. The dictionary has already made the bare word Sidewalk Banqueta; no bare 'Heated' or 'Hand' row may exist.
    [/^(Banqueta|Heated|Hand) ([\d,]+)( sq ft)?$/, function (m, k, n, u) {
      return { Banqueta: 'Banqueta', Heated: 'Con calefacción', Hand: 'A mano' }[k] + ' ' + n + (u ? ' pies²' : '');
    }],
    [/^Undone: (\d+) walks?\.(?: (\d+) (?:was|were) tapped since and kept\.)?$/, function (m, n, k) {
      return 'Deshecho: ' + n + (Number(n) === 1 ? ' recorrido.' : ' recorridos.') +
        (k === undefined ? '' : Number(k) === 1 ? ' 1 fue marcado despu\u00e9s y se dej\u00f3.' : ' ' + k + ' fueron marcados despu\u00e9s y se dejaron.');
    }],
    // lib/shiftlogui.js: 'Pass <n> · Clean again <time> by <name>' (the name is a person's: kept)
    [/^Pasada (\d+) · Limpiar de nuevo (.+?) by (.+)$/, 'Pasada $1 · Limpiar de nuevo $2 por $3'],
    // lib/shiftlogui.js passOptions (past-shift fill, 12/15/26): the Set times Pass picker. 'Pass <n> (Clean again <time> by <name>)'
    // (the name is a person's: kept) and 'Pass <n> (typed)'.
    [/^Pasada (\d+) \(Limpiar de nuevo (.+?)(?: by (.+))?\)$/, function (m, n, t, by) { return 'Pasada ' + n + ' (Limpiar de nuevo ' + t + (by ? ' por ' + by : '') + ')'; }],
    [/^Pasada (\d+) \(typed\)$/, 'Pasada $1 (escrita)'],
    // lib/shiftlogui.js passHtml, the check night's own pass break (final review 11/24/26; draft, crew read owed): 'Storm · became a storm <time> by <name>'
    [/^Tormenta · became a storm (.+?)(?: by (.+))?$/, function (m, t, by) { return 'Tormenta · se volvió tormenta ' + t + (by ? ' por ' + by : ''); }],
    // --- Spanish everywhere (11/25/26), Task 3: the built lines that came out half Spanish. Each matches what the dictionary
    // pass leaves ("no signal" is already "sin señal", "pass" "pasada", "posted" "publicado"); a name or number is kept as is.
    [/^(\d+) maps? couldn't be made on this phone \(sin señal\?\)\. Their zone lists still print\.$/, function (m, n) {
      return Number(n) === 1 ? '1 mapa no se pudo hacer en este teléfono (¿sin señal?). Su lista de zonas sí se imprime.'
        : n + ' mapas no se pudieron hacer en este teléfono (¿sin señal?). Sus listas de zonas sí se imprimen.';
    }],
    [/^(\d+) (?:is|are) still on the clock\. Tap Terminar turno first, or their End has to be typed with Poner turno\.$/, function (m, n) {
      return n + (Number(n) === 1 ? ' persona sigue' : ' personas siguen') + ' en turno. Toca Terminar turno primero, o su salida se tiene que escribir con Poner turno.';
    }],
    [/^(\d+:\d\d) \((\d+) nights? with no Terminar turno\)$/, function (m, h, n) { return h + ' (' + n + (Number(n) === 1 ? ' noche' : ' noches') + ' sin Terminar turno)'; }],
    [/line (\d+): cleared must be sí or no/g, 'línea $1: autorizado debe ser sí o no'],
    [/^Guardar or Cancelar this zone first\. It has (\d+) corners that are not saved\.$/, function (m, n) {
      return 'Guarda o cancela esta zona primero. Tiene ' + n + (Number(n) === 1 ? ' esquina' : ' esquinas') + ' sin guardar.';
    }],
    // For BT (11/28/26): the Clean again window's line while the pass has no BT posted mark (it was Copy for BT's line)
    [/^Post pasada (\d+) in BT first if it isn't publicado yet\.$/, 'Publica la pasada $1 en BT primero si todavía no está publicada.'],
    [/^Sin pronóstico for (\d+) sites?\.$/, function (m, n) { return 'Sin pronóstico para ' + n + (Number(n) === 1 ? ' sitio.' : ' sitios.'); }],
    [/^No se guardó: the map for (.+) has changed\. Mark the walk again\.$/, function (m, s) {
      return 'No se guardó: el mapa de ' + (s === 'this site' ? 'este sitio' : s) + ' cambió. Marca el recorrido de nuevo.';
    }],
    [/^(.+): (.+) clearance sin definir$/, '$1: autorización de $2 sin definir'],
    // the server's roster checks (roster.js), the numbers its constants; "Emergency contact" is already a row
    [/Contacto de emergencia name is (\d+) characters at most/g, 'El nombre del contacto de emergencia puede tener $1 caracteres como máximo'],
    [/Contacto de emergencia phone is (\d+) characters at most/g, 'El teléfono del contacto de emergencia puede tener $1 caracteres como máximo'],
    [/ must be sí, no or sin definir/g, ' debe ser sí, no o sin definir'],
    // --- Spanish everywhere, Task 4: the leads' and the dispatcher's Storm tab, built lines. The live summary and a handoff
    // site's parts are ONE node joined by " · ", so those rules match inside a line (after the anchored rules above, so the
    // "N of M walks done" rule has already had its turn: the walks rule here leaves a "done" alone).
    [/^Truck$/, 'Camioneta'],
    // the bare type words as whole text nodes (the map editor's type buttons, an old phone's curb walk named "Curbs"); never
    // rows: "Heated walk" and "Hand 300" are other lines (a name; the walk-totals rule)
    [/^Heated$/, 'Con calefacción'],
    [/^Hand$/, 'A mano'],
    [/^Curbs$/, 'Bordillos'],
    [/^Weather$/, 'Clima'],                 // the Snowing / Snow stopped pair's aria-label
    [/(\d+) sites? on (\d+) routes?/g, function (m, s, r) { return s + (Number(s) === 1 ? ' sitio' : ' sitios') + ' en ' + r + (Number(r) === 1 ? ' ruta' : ' rutas'); }],
    [/(\d+) of (\d+) sites checked/g, '$1 de $2 sitios revisados'],
    [/(\d+) of (\d+) sites done(?:, (\d+) touched)?/g, function (m, d, t, k) { return d + ' de ' + t + ' sitios listos' + (k === undefined ? '' : ', ' + k + (Number(k) === 1 ? ' tocado' : ' tocados')); }],
    [/(^|· )(\d+) problems?(?= ·|$)/g, function (m, pre, n) { return pre + n + (Number(n) === 1 ? ' problema' : ' problemas'); }],
    [/(^|· )(\d+) callouts?(?= ·|$)/g, function (m, pre, n) { return pre + n + (Number(n) === 1 ? ' llamado' : ' llamados'); }],
    [/last tap (\d{1,2}:\d\d(?: [AP]M)?)/g, 'último toque $1'],
    [/(\d+) of (\d+) routes started/g, '$1 de $2 rutas empezadas'],
    [/^Forecast snow at every site from now to (.+), against its callout depth\.$/, 'Pronóstico de nieve en cada sitio desde ahora hasta las $1, comparado con su profundidad de llamado.'],
    [/^Up to ([\d.]+)" by (.+?)(?: · (snow now|snow from (.+)))?$/, function (m, n, by, x, t) {
      return 'Hasta ' + n + '" para las ' + by + (x === undefined ? '' : ' · ' + (x === 'snow now' ? 'nieve ahora' : 'nieve desde las ' + t));
    }],
    [/^No snow expected by (.+)\.$/, 'No se espera nieve para las $1.'],
    [/^as of (.+)$/, 'a las $1'],
    [/^Would reach callout depth \((\d+)\)$/, 'Llegarían a su profundidad de llamado ($1)'],
    [/^· ~([\d.]+)" · callout ([\d.]+)"$/, '· ~$1" · llamado $2"'],
    [/^(?:1 site has|(\d+) sites have) no callout depth set\.$/, function (m, n) { return n === undefined ? '1 sitio no tiene profundidad de llamado.' : n + ' sitios no tienen profundidad de llamado.'; }],
    [/^Handoff from (Night|Day) of (\d+\/\d+) · ([^·]+?)(?: · by (.+))?$/, function (m, k, d, t, by) {
      return 'Entrega ' + (k === 'Night' ? 'de la noche' : 'del día') + ' del ' + d + ' · ' + t + (by === undefined ? '' : ' · por ' + by);
    }],
    [/(\d+) of (\d+) walks(?! done)/g, '$1 de $2 recorridos'],
    [/Started by (.+?) (\d{1,2}:\d\d(?: ?[AP]M)?)/g, 'Empezado por $1 $2'],
    [/Started (\d{1,2}:\d\d(?: ?[AP]M)?)/g, 'Empezado $1'],
    [/^Left by night \((\d+)\)$/, 'Lo que dejó la noche ($1)'],
    [/^(Handoff sheets|Sheets): (\d+) not saved$/, function (m, k, n) { return (k === 'Sheets' ? 'Hojas' : 'Hojas de entrega') + ': ' + n + ' sin guardar'; }],
    [/^(Handoff sheets|Sheets): (\d+) of (\d+) saved( · making…)?$/, function (m, k, a, b, mk) {
      return (k === 'Sheets' ? 'Hojas' : 'Hojas de entrega') + ': ' + a + ' de ' + b + ' guardadas' + (mk ? ' · haciéndose…' : '');
    }],
    [/^Sheets: (\d+) saved$/, 'Hojas: $1 guardadas'],
    [/^Night sheets saved at handoff (.+) \((\d+)\)$/, 'Hojas de la noche guardadas en la entrega $1 ($2)'],
    [/^(\d+) day handoff sheets? couldn't be built on this phone\.$/, function (m, n) {
      return Number(n) === 1 ? 'No se pudo armar 1 hoja de entrega del día en este teléfono.' : 'No se pudieron armar ' + n + ' hojas de entrega del día en este teléfono.';
    }],
    [/^Nieve nueva at (.+)$/, 'Nieve nueva en $1'],   // 'New snow' is a row: the rule sees its Spanish
    [/^Clean (.+) again\?$/, '¿Limpiar $1 de nuevo?'],
    [/^(\d+) sites? not mapped yet$/, function (m, n) { return n + (Number(n) === 1 ? ' sitio' : ' sitios') + ' sin mapa todavía'; }],
    [/^Callouts \((\d+)\)$/, 'Llamados ($1)'],
    // --- Spanish everywhere, Task 5: the Board. The tab names and one-word buttons are whole text nodes only (a bare "Board"
    // row would bite "Board, not posted yet:", a bare "Post" "Post to the crew…"). Names inside a line are kept as they are.
    [/^Board$/, 'Tablero'],
    [/^Cards$/, 'Tarjetas'],             // the Crew tab's switch (bottom tabs, 11/25/26)
    [/^Log$/, 'Registro'],
    [/^Roster$/, 'Personal'],
    [/^Post$/, 'Publicar'],
    [/^Callout$/, 'Llamado'],
    [/^Change$/, 'Cambiar'],
    [/^Card$/, 'Tarjeta'],
    [/^Unassign$/, 'Quitar de la ruta'],
    [/^Unplaced$/, 'Sin asignar'],
    [/^Placed$/, 'Asignado'],
    [/^Worked$/, 'Trabajó'],
    [/^Worker$/, 'Trabajador'],
    [/^Type$/, 'Tipo'],
    [/^Item$/, 'Artículo'],
    [/^Route$/, 'Ruta'],
    [/^Site$/, 'Sitio'],
    [/^broken$/, 'roto'],
    [/^left on site$/, 'dejado en el sitio'],
    [/^issued$/, 'entregado'],
    [/^returned$/, 'devuelto'],
    [/^Crew sees (Night|Day) of (\d+\/\d+), publicado (.+)$/, function (m, k, d, t) { return 'La cuadrilla ve ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d + ', publicado ' + t; }],
    [/^Trucks for (Night|Day) of (\d+\/\d+)$/, function (m, k, d) { return 'Camionetas de ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d; }],
    [/^Despejado (\d+) (?:person|people)$/, function (m, n) { return Number(n) === 1 ? 'Se quitó 1 persona' : 'Se quitaron ' + n + ' personas'; }],   // "Cleared" is a row
    [/^Take (\d+) (?:person|people) off(?: (\d+) routes?\?)?$/, function (m, n, r) {
      var who = Number(n) === 1 ? '1 persona' : n + ' personas';
      return r === undefined ? '¿Quitar a ' + who + ' de' : '¿Quitar a ' + who + ' de ' + r + (Number(r) === 1 ? ' ruta?' : ' rutas?');
    }],
    // the route's name follows in a span of its own (the toast's names, lib/app.js holdNames): "Took 3 people off" + name
    [/^Took (\d+) (?:person|people) off(?: (the Board))?$/, function (m, n, x) { return 'Se quitó a ' + (Number(n) === 1 ? '1 persona' : n + ' personas') + (x ? ' del tablero' : ' de'); }],
    [/^Put (\d+) back\.(?: (?:1 was left as it is|(\d+) were left as they are)\.)?$/, function (m, n, k) {
      var left = /1 was left/.test(m) ? ' 1 se quedó como estaba.' : k !== undefined ? ' ' + k + ' se quedaron como estaban.' : '';
      return (Number(n) === 1 ? 'Se regresó 1.' : 'Se regresaron ' + n + '.') + left;
    }],
    [/^Add ticked \((\d+)\)$/, 'Agregar marcados ($1)'],
    [/^(\d+) hidden by search$/, function (m, n) { return n + (Number(n) === 1 ? ' oculto' : ' ocultos') + ' por la búsqueda'; }],
    [/^Added (\d+) to$/, function (m, n) { return 'Se ' + (Number(n) === 1 ? 'agregó 1' : 'agregaron ' + n) + ' a'; }],
    [/(\d+) (?:was|were) already on a route and (?:was|were) left/g, function (m, n) { return n + (Number(n) === 1 ? ' ya estaba en una ruta y se dejó' : ' ya estaban en una ruta y se dejaron'); }],
    // placeFromRoster's toasts: the person's and the route's names are spans of their own around these pieces
    [/^taken off the Board$/, 'quitado del tablero'],
    [/^: lead on$/, ': líder en'],
    [/^placed on$/, 'asignado a'],
    [/^Posted: the crew see (Night|Day) of (\d+\/\d+)$/, function (m, k, d) { return 'Publicado: la cuadrilla ve ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d; }],
    [/^Callout: (Night|Day) of (\d+\/\d+)$/, function (m, k, d) { return 'Llamado: ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d; }],
    [/^Callout saved for (Night|Day) of (\d+\/\d+)$/, function (m, k, d) { return 'Llamado guardado para ' + (k === 'Night' ? 'Noche del ' : 'Día del ') + d; }],
    [/^Short night: on \(after (.+)\)$/, 'Noche corta: activada (después de la $1)'],
    [/^Short night: on until (.+)$/, 'Noche corta: activada hasta las $1'],
    [/^(\d+) nights? · (\d+) days?$/, function (m, n, d) { return n + (Number(n) === 1 ? ' noche' : ' noches') + ' · ' + d + (Number(d) === 1 ? ' día' : ' días'); }],
    [/^(.+) · lead$/, '$1 · líder'],
    [/Unknown worker( \S+)?/g, 'Trabajador desconocido$1'],
    [/ from (\d+\/\d+)/g, ' desde $1'],   // a worker card's Placed list: "<route> from 12/1"
    // the Board's warnings (lib/warnings.js): one line each, a person's name inside; "Valley" and "not set" are already rows
    [/^(.+): (.+) clearance expired (\S+)$/, '$1: autorización de $2 vencida el $3'],
    [/^(.+): no (.+) clearance$/, '$1: sin autorización de $2'],
    [/^(.+): (.+) clearance expires (\S+)$/, '$1: la autorización de $2 vence el $3'],
    [/^(.+) rides with (.+), who isn't on this route$/, '$1 viaja con $2, que no está en esta ruta'],
    [/^(.+): not cold-rated$/, '$1: no apto para frío'],
    [/^(.+): gear needs issuing$/, '$1: hay que entregarle equipo'],
    [/^(.+): no valid ID for a cleared site$/, '$1: sin ID vigente para un sitio con autorización'],
    [/^(.+): placed but not on call$/, '$1: asignado pero no disponible'],
    [/^(.+): El Valle, short night \(under 8 hours\)$/, '$1: El Valle, noche corta (menos de 8 horas)'],
    [/^(.+) and (.+): keep apart$/, '$1 y $2: mantener separados'],
    [/^(.+) leads but can't drive$/, '$1 es líder pero no puede manejar'],
    [/^No confirmed driver \((\d+) sin definir\)$/, 'Sin conductor confirmado ($1 sin definir)'],
    // --- Spanish everywhere, Task 6: the Roster and crew stats. One-word labels as whole text nodes only.
    [/^Smokes$/, 'Fuma'],
    [/^Dispatcher$/, 'Despachador'],
    [/^Operates$/, 'Opera'],
    [/^Traits$/, 'Cualidades'],
    [/^Weaknesses$/, 'Debilidades'],
    [/^Clearances$/, 'Autorizaciones'],
    [/^Place$/, 'Asignar'],
    [/^Stats$/, 'Estadísticas'],
    [/^Edit$/, 'Editar'],
    [/^nobody$/, 'nadie'],
    [/^Name$/, 'Nombre'],
    [/^Photo$/, 'Foto'],
    [/^Archive$/, 'Archivar'],
    [/^Hours$/, 'Horas'],
    // The heat switch (12/23/26). Drafts, crew read owed.
    [/^Heat is off$/, 'Calefacción apagada'],
    [/^Heat is off: clear and treat (\d+) heated walks?$/, function (m, n) { return 'Calefacción apagada: limpia y trata ' + n + (Number(n) === 1 ? ' banqueta' : ' banquetas') + ' con calefacción'; }],
    [/^Heat is on$/, 'Calefacción encendida'],
    [/^Change$/, 'Cambiar'],
    [/^(\d+) off$/, function (m, n) { return n + (Number(n) === 1 ? ' sitio apagado' : ' sitios apagados'); }],
    [/^Off since (.+)$/, 'Apagada desde $1'],
    [/^(\d+) heated walks? · ([\d,]+) sq ft$/, function (m, n, a) { return n + (Number(n) === 1 ? ' banqueta' : ' banquetas') + ' con calefacción · ' + a + ' pies²'; }],
    [/^Turn heat (off|on) at (\d+) sites?$/, function (m, way, n) { return (way === 'off' ? 'Apagar' : 'Encender') + ' la calefacción en ' + n + (Number(n) === 1 ? ' sitio' : ' sitios'); }],
    [/^Heat is off at (\d+) sites?$/, function (m, n) { return 'Calefacción apagada en ' + n + (Number(n) === 1 ? ' sitio' : ' sitios'); }],
    // Print crew times in Espanol (Spanish everywhere, Ship 2; lib/routesheet.js clockSheetBody): its heading, the End column, a
    // time the dispatcher typed, the footer. The names in the table are data-no-es. Crew read owed.
    [/^Crew times$/, 'Horas del equipo'],
    [/^End$/, 'Fin'],
    [/^(\d+\/\d+ \d+:\d+ [AP]M) \(typed\)$/, '$1 (escrita)'],
    [/^Made by Shovel Command from crew taps · (.+)$/, 'Hecho por Shovel Command con los toques de la cuadrilla · $1'],
    [/^Machines$/, 'Máquinas'],
    [/^Approve$/, 'Aprobar'],
    [/^Reject$/, 'Rechazar'],
    [/^no End$/, 'sin salida'],
    [/^no-show$/, 'falta'],
    [/^called out$/, 'llamado'],
    // what a person can run: Matt's checkboxes one word each, the card's list joined by ", "; the brand names stay
    [/^(?:blower|sweepster|bobcat|snowrator|shovel)(?:, (?:blower|sweepster|bobcat|snowrator|shovel))*$/, function (m) { return m.replace(/\bblower\b/g, 'soplador').replace(/\bshovel\b/g, 'pala'); }],
    [/^(\d+) no picture$/, '$1 sin foto'],
    [/^Current link \(#(.+), not approved right now\)$/, 'Enlace actual (#$1, no aprobado ahora)'],
    [/^Stats · Winter (\S+)$/, 'Estadísticas · Invierno $1'],
    [/^(\d+) \(called out (\d+), no-show (\d+)\)$/, '$1 (llamado $2, faltas $3)'],
    [/^([\d,]+) sq ft$/, '$1 pies²'],
    [/^Esperando que lo agreguen \((\d+)\)$/, 'Esperando que los agreguen ($1)'],   // "Waiting to be added" is a row
    [/^Waiting for approval \((\d+)\)$/, 'Esperando aprobación ($1)'],
    // a toast's pieces around a person's name (its own span: lib/app.js holdNames)
    [/^can sign in now$/, 'ya puede iniciar sesión'],
    [/^is on the crew$/, 'ya está en la cuadrilla'],
    [/^· lead$/, '· líder'],
    // the server's roster check, joined by "; " after "Not saved:": "Can operate" is a row, the machine words map as on the card
    [/Puede operar lists ([a-z, ]+?) or ([a-z]+)/g, function (m, list, last) {
      var w = function (s) { return s.replace(/\bblower\b/g, 'soplador').replace(/\bshovel\b/g, 'pala'); };
      return 'Puede operar solo: ' + w(list) + ' o ' + w(last);
    }],
    // --- Spanish everywhere, Task 7: Sites and Routes.
    [/^Address$/, 'Dirección'],
    [/^Archived$/, 'Archivado'],
    [/^Restored$/, 'Restaurado'],
    [/^Restore$/, 'Restaurar'],
    [/^(\d+) ticked, not added yet$/, function (m, n) { return n + (Number(n) === 1 ? ' marcado' : ' marcados') + ', sin agregar todavía'; }],
    [/^(\d+) added$/, function (m, n) { return n + (Number(n) === 1 ? ' agregado' : ' agregados'); }],
    // Add sites…'s hidden line: one to three reasons, "A and B" or "A, B and C" (the Not on a route button joined them 11/27/26). The rows
    // run first, so that button's name arrives here already as "the Sin ruta button".
    [/^(\d+) hidden by ((?:search|the customer button|the Sin ruta button)(?:(?:, | and )(?:search|the customer button|the Sin ruta button))*)$/, function (m, n, why) {
      var es = { 'search': 'la búsqueda', 'the customer button': 'el botón del cliente', 'the Sin ruta button': 'el botón Sin ruta' };
      var p = why.split(/, | and /).map(function (w) { return es[w]; });
      return n + (Number(n) === 1 ? ' oculto' : ' ocultos') + ' por ' + (p.length > 1 ? p.slice(0, -1).join(', ') + ' y ' + p[p.length - 1] : p[0]);
    }],
    [/^Archived \((\d+)\)$/, 'Archivados ($1)'],
    // Tonight's routes (12/8/26): the live view's fold for routes the posted Board does not crew. Matt's screen, admin only.
    [/^Not on the Board \((\d+)\)$/, 'Fuera del tablero ($1)'],
    // Hub keys (12/4/26): the closed list, a row's words after the name, and makeHubKey's long-name refusal.
    [/^Cancelled \((\d+)\)$/, 'Canceladas ($1)'],
    [/^· made (\S+) · last used (never|(\d+) min ago|at (.+?)) · (\d+) calls? today$/, function (m, made, used, min, at, n) {
      var u = used === 'never' ? 'nunca' : min !== undefined ? 'hace ' + min + ' min' : 'a las ' + at;
      return '· creada ' + made + ' · último uso ' + u + ' · ' + n + (Number(n) === 1 ? ' llamada hoy' : ' llamadas hoy');
    }],
    [/A key name is (\d+) characters at most/g, 'Un nombre de clave puede tener $1 caracteres como máximo'],
    [/^(\d+) sites?$/, function (m, n) { return n + (Number(n) === 1 ? ' sitio' : ' sitios'); }],
    [/line (\d+): site is missing/g, 'línea $1: falta el sitio'],
    [/line (\d+): dates must be YYYY-MM-DD/g, 'línea $1: las fechas deben ser AAAA-MM-DD'],
    // --- Spanish everywhere, Task 8: the map editor and the Bootprint import.
    [/^Hide$/, 'Ocultar'],
    [/^Show$/, 'Mostrar'],                         // the map editor's old-map panel toggle (Show / Hide)
    [/^≈ ([\d,]+) sq ft$/, '≈ $1 pies²'],          // a zone card's area (lib/mapview.js sheetHtml)
    [/^not saved:(.*)$/, 'no se guardó:$1'],      // after a site's name in its own span: "Site card for" [name] " not saved: …"
    [/^heated$/, 'con calefacción'],             // a walk's type tag on the Storm tab (lib/shiftlogui.js)
    [/^\(lead\)(,?)$/, '(líder)$1'],            // the live view's crew: "(lead)" after the lead's name (its own span)
    [/^Call (.+)$/, 'Llamar a $1'],              // a chip's ☎ link (aria-label; the name cannot be marked inside an attribute)
    [/^Archived zones \((\d+)\)$/, 'Zonas archivadas ($1)'],
    [/^Add (\d+) zones?$/, function (m, n) { return 'Agregar ' + n + (Number(n) === 1 ? ' zona' : ' zonas'); }],
    [/^Adding (\d+) of (\d+)…$/, 'Agregando $1 de $2…'],
    [/^(\d+) walks?(?: · (\d+) snow piles?)? to add$/, function (m, w, p) {
      return w + (Number(w) === 1 ? ' recorrido' : ' recorridos') + (p === undefined ? '' : ' · ' + p + (Number(p) === 1 ? ' montón de nieve' : ' montones de nieve')) + ' por agregar';
    }],
    [/^(?:(\d+) m away|([\d.]+) km away|(no corners)) · (\d+) walks?(?: · (\d+) snow piles?)?$/, function (m, mt, km, none, w, p) {
      var where = none ? 'sin esquinas' : mt !== undefined ? 'a ' + mt + ' m' : 'a ' + km + ' km';
      return where + ' · ' + w + (Number(w) === 1 ? ' recorrido' : ' recorridos') + (p === undefined ? '' : ' · ' + p + (Number(p) === 1 ? ' montón de nieve' : ' montones de nieve'));
    }],
    [/^Left out: (.+)$/, function (m, list) {
      var one = function (part) {
        var x = /^(\d+) (.+)$/.exec(part); if (!x) return part;
        var n = x[1], k = x[2], s = Number(n) === 1;
        if (/^lots? \(the plow crew's\)$/.test(k)) return n + (s ? ' lote' : ' lotes') + ' (de la cuadrilla de arado)';
        if (/^cut-outs?$/.test(k)) return n + (s ? ' recorte' : ' recortes');
        if (/^runs? with no width \(set it in Bootprint\)$/.test(k)) return n + (s ? ' trazo' : ' trazos') + ' sin ancho (ponlo en Bootprint)';
        if (/^runs? that turn too sharply \(trace as an area\)$/.test(k)) return n + (s ? ' trazo' : ' trazos') + ' con vueltas muy cerradas (trázalo como área)';
        if (/^unfinished shapes?$/.test(k)) return n + (s ? ' figura' : ' figuras') + ' sin terminar';
        if (k === 'already imported') return n + (s ? ' ya importado' : ' ya importados');
        return part;
      };
      return 'Se dejaron fuera: ' + list.split(', ').map(one).join(', ');
    }],
    [/^Added (\d+) zones? from Bootprint\. Tap any heated or do-not-touch one to change it\.$/, function (m, n) {
      return 'Se ' + (Number(n) === 1 ? 'agregó 1 zona' : 'agregaron ' + n + ' zonas') + ' de Bootprint. Toca cualquiera con calefacción o de no tocar para cambiarla.';
    }],
    [/^Added (\d+) of (\d+)\. Stopped: (.+)\. Import again for the rest\.$/, function (m, a, b, why) {
      return 'Se agregaron ' + a + ' de ' + b + '. Se detuvo: ' + (why === 'not saved' ? 'no se guardó' : why) + '. Importa otra vez para el resto.';
    }],
    [/^Getting map (\d+) of (\d+) ready…$/, 'Preparando el mapa $1 de $2…'],   // the site's name follows in its own span (holdNames)
    // --- Spanish everywhere, Task 9: the server's built refusals. Unanchored: a validator's messages are joined by "; ".
    [/That time is not on the (night|day) you picked/g, function (m, k) { return 'Esa hora no está en el turno de ' + (k === 'night' ? 'noche' : 'día') + ' que elegiste'; }],
    [/Already handed off at (\d{1,2}:\d\d(?: [AP]M)?)/g, 'Ya se entregó a las $1'],
    [/Teléfono is (\d+) characters at most/g, 'El teléfono puede tener $1 caracteres como máximo'],   // "Phone" is a row
    [/That sign-in is already on the roster as (.+?)(?=; |$)/g, 'Ese inicio de sesión ya está en la lista como $1'],
    [/(works well with|keep apart from) must list people on the roster/g, function (m, k) { return (k === 'works well with' ? 'trabaja bien con' : 'mantener separado de') + ' debe listar personas de la lista'; }],
    [/A unit list is (\d+) characters at most/g, 'Una lista de unidades puede tener $1 caracteres como máximo'],
    [/A unit number is text, (\d+) characters at most/g, 'Un número de unidad es texto, $1 caracteres como máximo'],
    [/Too many corners \((\d+)\); the most a zone can hold is (\d+)/g, 'Demasiadas esquinas ($1); una zona puede tener como máximo $2'],
    // --- Final review I1 (11/25/26): lines that now carry a name in a span of its own; these are the words around it.
    // the handoff heading with its hander's name in its own span after " · by" (lib/shiftlogui.js headingHtml)
    [/^Handoff from (Night|Day) of (\d+\/\d+) · (.+?) · by$/, function (m, k, d, t) { return 'Entrega ' + (k === 'Night' ? 'de la noche' : 'del día') + ' del ' + d + ' · ' + t + ' · por'; }],
    [/^Clean$/, '¿Limpiar'],                                    // "Clean" [site] "again?" (the Clean again confirm)
    [/^again\?$/, 'de nuevo?'],
    [/^goes back to not done for pasada (\d+)\. Pasada (\d+) stays on the record\.$/, 'vuelve a Pendiente para la pasada $1. La pasada $2 se queda en el registro.'],
    [/^No se guardó: the map for$/, 'No se guardó: el mapa de'],   // "Not saved:" is a row; [site] follows
    [/^has changed\. Mark the walk again\.$/, 'cambió. Marca el recorrido de nuevo.'],
    [/(^|· )Started by$/, '$1Empezado por'],                     // a handoff part: [name] and the time follow
    // the Callouts line and the handoff card's callout: [site] " · ~3" since 2:14 AM (estimate) · callout 2"" / " · 3" measured 2:14 AM by " [name] " · callout 2""
    [/~([\d.]+)" since (.+?) \(estimate\)/g, '~$1" desde las $2 (estimado)'],
    [/([\d.]+)" measured (\d{1,2}:\d\d(?: [AP]M)?)( by)?/g, function (m, n, t, by) { return n + '" medido a las ' + t + (by ? ' por' : ''); }],
    [/(^|\s)· callout ([\d.]+)"/g, '$1· llamado $2"'],
    // the snow map's info line (lib/snowmap.js): "Forecast ~" and "Measured" are rows
    [/Pronóstico ~([\d.]+)" next (\d+) h/g, 'Pronóstico ~$1" en las próximas $2 h'],
    [/Medido ([\d.]+)" at (\d{1,2}:\d\d(?: [AP]M)?)( by)?/g, function (m, n, t, by) { return 'Medido ' + n + '" a las ' + t + (by ? ' por' : ''); }],
    // the live view's totals: [name] " 2 in, " … (a depth in inches after a person's name)
    [/^([\d.]+) in(,?)$/, '$1 pulg$2'],
    [/^off-route$/, 'fuera de ruta'],
    [/^· admin$/, '· administrador'],                          // the header's role tag after the signed-in name
  ];


  var ES_KEYS = Object.keys(ES).sort(function (a, b) { return b.length - a.length; });
  function esc_re(x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // One alternation for every key: a single pass per text node keeps a phone
  // from stalling when the language flips, and one swap can never feed the next.
  // A key that starts or ends on a word character gets a \b on that side: "Back"
  // must not turn "Backend" into "Atrásend".
  var ES_RE = null;
  function esRules() {
    if (ES_RE) return ES_RE;
    ES_RE = new RegExp(ES_KEYS.map(function (k) {
      var pre = /^[A-Za-z0-9]/.test(k) ? '\\b' : '';
      var post = /[A-Za-z0-9]$/.test(k) ? '\\b' : '';
      return pre + esc_re(k) + post;
    }).join('|'), 'g');
    return ES_RE;
  }

  // Speed (final review I3, 11/25/26): with every screen in Spanish there are about 230 rules, and each ran on every text node in
  // turn (~4x slower than before on a Spanish phone). Two shortcuts, the same output:
  //   - an exact-text rule (/^literal$/ with a plain replacement) is an equality test, never a regex;
  //   - every other rule is tried first as ONE combined test on the line the dictionary left: if none of them finds anything there,
  //     none can change it (a rule only sees what the rules before it made, and none has made anything), so they are skipped,
  //     unless an exact rule fires, after which the rest run as before.
  var RULES = null;
  var EXACT_SRC = /^\^((?:[^\\^$.*+?()[\]{}|]|\\.)*)\$$/;
  function compiledRules() {
    if (RULES) return RULES;
    var parts = [];
    RULES = ES_RULES.map(function (r) {
      var m = EXACT_SRC.exec(r[0].source);
      if (m && typeof r[1] === 'string' && r[1].indexOf('$') === -1) return { exact: m[1].replace(/\\(.)/g, '$1'), rep: r[1] };
      parts.push('(?:' + r[0].source + ')');
      return { re: r[0], rep: r[1] };
    });
    RULES.any = parts.length ? new RegExp(parts.join('|')) : null;
    return RULES;
  }
  function applyRules(out) {
    var R = compiledRules(), skip = !R.any || !R.any.test(out);
    for (var i = 0; i < R.length; i++) {
      var r = R[i];
      if (r.exact !== undefined) { if (out === r.exact) { out = r.rep; skip = false; } continue; }
      if (!skip) out = out.replace(r.re, r.rep);
    }
    return out;
  }

  // A string in, its Spanish out. Inner whitespace is collapsed for the match
  // (markup wraps lines; the screen shows them collapsed); one leading and one
  // trailing space are kept, so "Tonight: " before a bold name stays spaced.
  function translateString(v) {
    var s = String(v).replace(/\s+/g, ' ');
    var lead = /^\s/.test(v) ? ' ' : '', trail = /\s$/.test(v) ? ' ' : '';
    s = s.trim();
    if (!s) return v;
    var out = s.replace(esRules(), function (m) { return ES[m]; });
    out = applyRules(out);
    return out === s ? v : lead + out + trail;
  }

  // What each translated node said in English, so EN comes back without a re-render.
  var ES_ORIG = typeof WeakMap === 'function' ? new WeakMap() : null;
  var ES_ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
  var ES_SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1 };
  // Never translated: a person's words (data-no-es), and a subtree its own print screen has put in English (scope below).
  var HELD = '[data-no-es], [data-es-scope="en"]';

  // A word that reads differently in one place (Matt 12/12/26, "Shorter word"): the switch under the admins' Crew tab holds six tabs,
  // and in Spanish "Capacitación" sent "Horas" to a second row by itself on the narrowest phones, so the switch says "Formación";
  // the Training screen and every other "Training" keep "Capacitación". [selector, exact English, Spanish]: asked before the
  // dictionary and the rules, for a text node inside the selector. `inside(sel)` says whether the node sits inside sel.
  var ES_PLACES = [['#crewsw', 'Training', 'Formación']];
  function placeString(v, inside) {
    var s = String(v).replace(/\s+/g, ' ').trim();
    for (var i = 0; i < ES_PLACES.length; i++) {
      if (s === ES_PLACES[i][1] && inside(ES_PLACES[i][0])) return (/^\s/.test(v) ? ' ' : '') + ES_PLACES[i][2] + (/\s$/.test(v) ? ' ' : '');
    }
    return null;
  }

  function translateText(node) {
    var v = node.nodeValue;
    if (!v || !v.trim()) return;
    var p = node.parentNode;
    if (p && p.closest && p.closest(HELD)) return; // set later or edited in place: still a person's words
    var rec = ES_ORIG && ES_ORIG.get(node);
    if (rec && v === rec.es) return; // already ours
    var es = placeString(v, function (sel) { return !!(p && p.closest && p.closest(sel)); });
    if (es === null) es = translateString(v);
    if (es === v) return;
    if (ES_ORIG) ES_ORIG.set(node, { en: v, es: es });
    node.nodeValue = es;
  }

  function attrKey(a) { return 'esOrig' + a.replace(/-./g, function (m) { return m[1].toUpperCase(); }); }

  function translateAttrs(el) {
    if (!el.getAttribute) return;
    if (el.closest && el.closest(HELD)) return;
    ES_ATTRS.forEach(function (a) {
      var v = el.getAttribute(a);
      if (!v) return;
      var key = attrKey(a);
      if (el.dataset[key + 'Es'] === v) return;
      var es = translateString(v);
      if (es === v) return;
      el.dataset[key] = v;
      el.dataset[key + 'Es'] = es;
      el.setAttribute(a, es);
    });
  }

  // force: translate even on an English phone (the print screen's Español, scope below).
  function translateNode(root, force) {
    if ((lang !== 'es' && !force) || !root) return;
    if (root.nodeType === 3) { translateText(root); return; }
    if (root.nodeType !== 1 || ES_SKIP[root.nodeName]) return;
    if (root.closest && root.closest(HELD)) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode;
        if (p && ES_SKIP[p.nodeName]) return NodeFilter.FILTER_REJECT;
        if (p && p.closest && p.closest(HELD)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    }, false);
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(translateText);
    translateAttrs(root);
    Array.prototype.forEach.call(root.querySelectorAll('[' + ES_ATTRS.join('],[') + ']'), translateAttrs);
  }

  // Back to English without a reload: every node under root we changed gets its English back.
  function restoreNode(root) {
    if (!root || root.nodeType !== 1) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false), n;
    while ((n = walker.nextNode())) {
      var rec = ES_ORIG && ES_ORIG.get(n);
      if (rec && n.nodeValue === rec.es) n.nodeValue = rec.en;
    }
    [root].concat(Array.prototype.slice.call(root.querySelectorAll('*'))).forEach(function (el) {
      ES_ATTRS.forEach(function (a) {
        var key = attrKey(a);
        if (el.dataset && el.dataset[key] !== undefined && el.getAttribute(a) === el.dataset[key + 'Es']) {
          el.setAttribute(a, el.dataset[key]);
        }
      });
    });
  }
  function restoreEnglish() { restoreNode(document.body); }

  // The print screen's own language (Matt, 11/25/26: "it had no option to print it in Spanish"): one subtree in one
  // language, whatever the phone's. 'es' translates it now, even on an English phone; 'en' puts back what the engine
  // changed there, and while the mark says English the engine leaves that subtree alone (on a Spanish phone the observer
  // would otherwise translate it straight back). A person's words stay under data-no-es either way.
  function scope(root, next) {
    if (!root || !root.setAttribute) return;
    next = next === 'es' ? 'es' : 'en';
    root.setAttribute('data-es-scope', next);
    if (next === 'es') translateNode(root, true); else restoreNode(root);
    changed(root, next);
  }

  // Who else follows a language change (Spanish everywhere, Ship 2): the typed-words layer (lib/estyped.js) shows its
  // Spanish or the English again. setLang tells it about the whole page, scope about its own subtree.
  var changeFns = [];
  function onChange(fn) { if (typeof fn === 'function' && changeFns.indexOf(fn) === -1) changeFns.push(fn); }
  function changed(root, l) { changeFns.forEach(function (fn) { try { fn(root, l); } catch (e) { /* one listener never stops the rest */ } }); }

  // Every change to the screen, translated as it lands: a toast, a rebuilt tab,
  // a walk row. Paused while it writes, so its own changes never call it back.
  var esObserver = null;
  function observeBody() {
    esObserver.observe(document.body, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ES_ATTRS });
  }
  function watchForSpanish() {
    if (esObserver || typeof MutationObserver !== 'function') return;
    esObserver = new MutationObserver(function (list) {
      if (lang !== 'es') return;
      esObserver.disconnect();
      list.forEach(function (m) {
        if (m.type === 'characterData') translateText(m.target);
        else if (m.type === 'attributes') translateAttrs(m.target);
        else Array.prototype.forEach.call(m.addedNodes, translateNode);
      });
      observeBody();
    });
    observeBody();
  }

  function readKey(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function writeKey(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function isLang(v) { return v === 'en' || v === 'es'; }

  // This phone's choice; with none yet, Groundwork's, written here once.
  // Anything else reads as English.
  function readLangKey() {
    var v = readKey(KEY);
    if (isLang(v)) return v;
    var w = readKey(FALLBACK_KEY);
    if (isLang(w)) { writeKey(KEY, w); return w; }
    return 'en';
  }

  function paintLangButtons(wrapId) {
    var wrap = document.getElementById(wrapId || 'langWrap');
    if (!wrap) return;
    Array.prototype.forEach.call(wrap.querySelectorAll('.lang-btn'), function (b) {
      var on = b.dataset.lang === lang;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  var wrapIdUsed = 'langWrap';
  var langHook = null;   // the app's one listener (set with onLang); told the new language after every setLang
  // No reload, no re-render: the body is translated in place, or put back.
  function setLang(next) {
    lang = next === 'es' ? 'es' : 'en';
    writeKey(KEY, lang);
    document.documentElement.lang = lang;
    paintLangButtons(wrapIdUsed);
    if (lang === 'es') translateNode(document.body); else restoreEnglish();
    changed(document.body, lang);
    if (langHook) { try { langHook(lang); } catch (e) { /* a listener never breaks the switch */ } }
  }

  function wireLangButtons(wrapId) {
    var wrap = document.getElementById(wrapId);
    if (!wrap) return;
    Array.prototype.forEach.call(wrap.querySelectorAll('.lang-btn'), function (b) {
      b.addEventListener('click', function () { setLang(b.dataset.lang); });
    });
  }

  // Once, before the first render: read the key, wire and paint the buttons,
  // translate what is on screen if ES, and watch everything that comes after.
  function start(wrapId) {
    wrapIdUsed = wrapId || 'langWrap';
    lang = readLangKey();
    document.documentElement.lang = lang;
    wireLangButtons(wrapIdUsed);
    paintLangButtons(wrapIdUsed);
    if (lang === 'es') translateNode(document.body);
    watchForSpanish();
  }

  return { ES: ES, ES_RULES: ES_RULES, ES_PLACES: ES_PLACES, placeString: placeString, translateString: translateString, translateNode: translateNode,
    restoreEnglish: restoreEnglish, restoreNode: restoreNode, scope: scope, onChange: onChange, lang: function () { return lang; }, setLang: setLang,
    readLangKey: readLangKey, start: start, onLang: function (fn) { langHook = fn; } };
})();
if (typeof module !== 'undefined') module.exports = SnowEs;
if (typeof window !== 'undefined') window.SnowEs = SnowEs;
