/*
 * Motore dei turni (versione web): stesse regole e stesso generatore dell'app Android
 * (app/src/main/java/com/familyfood/turni/domain). Orari in minuti dalla mezzanotte,
 * date come "giorno epoch" (giorni dal 1/1/1970), così non ci sono problemi di fuso orario.
 */
(function (root) {
  'use strict';

  const STATIONS = {
    CUCINA: { label: 'MFY (cucina, patate, bibite)', short: 'MFY' },
    FRONT: { label: 'OA (front)', short: 'OA' },
    MCCAFE: { label: 'McCafé', short: 'McC' },
    SERVIZIO: { label: 'Sala (servizio al tavolo / pulizia)', short: 'SALA' },
    HOSPITALITY: { label: 'Hospitality', short: 'HSP' },
  };
  /**
   * Postazioni del locale (impostazioni dello store, state.config.stations): si possono rinominare, spegnere o aggiungere
   * (es. Drive). Alcune hanno regole proprie legate al codice: MCCAFE (limite di persone), SERVIZIO (la sala, che possono
   * coprire anche le hospitality), HOSPITALITY (la postazione delle hospitality, sempre presente).
   */
  const DEFAULT_STATIONS = [
    { id: 'CUCINA', label: 'MFY (cucina, patate, bibite)', short: 'MFY', color: '#d84a3a', active: true },
    { id: 'FRONT', label: 'OA (front)', short: 'OA', color: '#2f80c0', active: true },
    { id: 'MCCAFE', label: 'McCafé', short: 'McC', color: '#7a4a2a', active: true },
    { id: 'SERVIZIO', label: 'Sala (servizio al tavolo / pulizia)', short: 'SALA', color: '#8a8a8a', active: true },
    { id: 'DRIVE', label: 'Drive', short: 'DRV', color: '#c58b00', active: false },
  ];
  // postazioni attive dei crew (stesso elenco usato ovunque: si aggiorna sul posto con applyStore)
  const CREW_STATIONS = DEFAULT_STATIONS.filter((x) => x.active).map((x) => x.id);
  /** Applica le impostazioni dello store: elenco delle postazioni (nomi, sigle, colori, attive/spente). */
  function applyStore(cfg) {
    const list = (cfg && Array.isArray(cfg.stations) && cfg.stations.length) ? cfg.stations : DEFAULT_STATIONS;
    for (const x of list) STATIONS[x.id] = { label: x.label || x.id, short: x.short || String(x.label || x.id).slice(0, 4).toUpperCase(), color: x.color || '#888888' };
    if (!STATIONS.HOSPITALITY.color) STATIONS.HOSPITALITY.color = '#6c4bb5';
    const act = list.filter((x) => x.active !== false && x.id !== 'HOSPITALITY').map((x) => x.id);
    CREW_STATIONS.length = 0; CREW_STATIONS.push(...act);
    return CREW_STATIONS;
  }
  /** Orario del locale nel giorno d (anche 24h): impostazioni per giorno della settimana, altrimenti apertura/chiusura generali. */
  function dayHours(cfg, d) {
    const o = cfg && cfg.dateHours && cfg.dateHours[d];
    if (o) { const b = dayHoursBase(cfg, d); return { open: o.open ?? b.open, close: o.close ?? b.close, special: true }; }
    return dayHoursBase(cfg, d);
  }
  /**
   * Orari ridotti di giorni precisi, dagli eventi "Orario ridotto" (es. il 24/12 chiude alle 20:30):
   * { giorno: { open, close } }. Si mettono in cfg.dateHours e valgono per tutto (turni, fasce, VLH, manager).
   */
  /**
   * Evento "Orario diverso" che vale in un giorno. Se più orari cadono sullo stesso giorno vince il più specifico
   * (quello che dura meno giorni: la vigilia batte "fino al 10/01"); a parità vince quello inserito per ultimo.
   */
  const evDays = (ev) => toDay(ev.al || ev.dal) - toDay(ev.dal) + 1;
  function hoursEventOn(eventi, d) {
    let win = null, wi = -1;
    (eventi || []).forEach((ev, i) => {
      if (ev.tipo !== 'ORARIO' || !ev.dal || d < toDay(ev.dal) || d > toDay(ev.al || ev.dal)) return;
      if (!win || evDays(ev) < evDays(win) || (evDays(ev) === evDays(win) && i > wi)) { win = ev; wi = i; }
    });
    return win;
  }
  /** Giorni in cui due o più orari si sovrappongono: [{ day, vince, perdono: [eventi] }]. */
  function hoursOverlaps(eventi) {
    const out = [], days = new Set();
    for (const ev of eventi || []) if (ev.tipo === 'ORARIO' && ev.dal) for (let d = toDay(ev.dal); d <= toDay(ev.al || ev.dal); d++) days.add(d);
    for (const d of [...days].sort((a, b) => a - b)) {
      const all = (eventi || []).filter((ev) => ev.tipo === 'ORARIO' && ev.dal && d >= toDay(ev.dal) && d <= toDay(ev.al || ev.dal));
      if (all.length > 1) { const v = hoursEventOn(eventi, d); out.push({ day: d, vince: v, perdono: all.filter((x) => x !== v) }); }
    }
    return out;
  }
  function dateHoursMap(eventi) {
    const out = {}, days = new Set();
    for (const ev of eventi || []) if (ev.tipo === 'ORARIO' && ev.dal) for (let d = toDay(ev.dal); d <= toDay(ev.al || ev.dal); d++) days.add(d);
    for (const d of days) { const ev = hoursEventOn(eventi, d); out[d] = { open: ev.apre ?? null, close: ev.chiude ?? null }; }
    return out;
  }
  /** Impostazioni del locale con gli orari ridotti dei giorni speciali. */
  const cfgWithEvents = (state) => ({ ...state.config, dateHours: dateHoursMap(state.eventi) });
  function dayHoursBase(cfg, d) {
    const h = cfg && cfg.hours && cfg.hours[dow(d)];
    if (h && h.h24) return { open: 0, close: 1440, h24: true };
    if (h && h.open != null && h.close != null) return { open: h.open, close: h.close };
    return { open: (cfg && cfg.open) ?? 450, close: (cfg && cfg.close) ?? 1290 };
  }
  /** Tipi di assenza: in tutti la persona non lavora e le ore della settimana si riducono in proporzione. */
  const ABSENCE_TYPES = {
    FERIE: { label: 'Ferie', phrase: 'in ferie', color: '#e8eefc', ink: '#1e40af' },
    MALATTIA: { label: 'Malattia', phrase: 'in malattia', color: '#fde2e4', ink: '#9f1239' },
    INFORTUNIO: { label: 'Infortunio', phrase: 'in infortunio', color: '#ffedd5', ink: '#9a3412' },
    ASSENTE: { label: 'Assente', phrase: 'assente', color: '#eeeeee', ink: '#555555' },
    P104: { label: '104', phrase: 'in permesso 104', color: '#ede9fe', ink: '#5b21b6' },
    CONGEDO: { label: 'Congedo', phrase: 'in congedo', color: '#e0f2fe', ink: '#075985' },
    CHIUSURA: { label: 'Locale chiuso', phrase: 'a casa (locale chiuso)', color: '#f1f5f9', ink: '#334155' },
  };
  const absenceInfo = (type) => ABSENCE_TYPES[type] || { label: type, phrase: String(type).toLowerCase(), color: '#eeeeee', ink: '#555555' };
  const TYPES = { CREW: 'Crew', HOSPITALITY: 'Hospitality' };
  const DOW_SHORT = ['', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
  const DOW_LONG = ['', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
  const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

  // open/close = orario del locale (7:30–21:30): il generatore non mette turni fuori da qui.
  // crewMax/hospMax = ore massime del turno normale in un giorno (5h). Il doppio è a parte:
  // al massimo doubleMax (3h) e almeno doubleGap (2h) di pausa dal turno.
  // crewMaxWeekday = turno normale dei crew da lunedì a giovedì (4h); crewMax = turno lungo e weekend (5h).
  // weekdayLongPerWeek = turni lunghi (oltre crewMaxWeekday) da lunedì a giovedì per persona a settimana, a rotazione
  // afternoonStart/End = post-rush del pranzo (14:30–19:00): niente turni "rigidi" tutti lì dentro, meglio sfalsati
  // dinnerPreStart = da quando può entrare chi copre la cena (pre-rush, 16:30); lunchPeak/dinnerPeak = cuore dei rush
  // avoidShifts: orari che il generatore non propone mai da solo [inizio, fine, inizio al posto, fine al posto] (a mano restano validi)
  // vlhFrom: da che ora valgono le posizioni VLH per creare i turni (prima: solo squadre di apertura e fasce di Regole)
  const DEFAULT_CONFIG = { vlhFrom: 660, avoidShifts: [[780, 1080, 720, 1020]], dinnerPreStart: 990, lunchPeak: [750, 840], dinnerPeak: [1140, 1230], afternoonStart: 870, afternoonEnd: 1140, crewMaxWeekday: 240, crewMax: 300, weekdayLongPerWeek: 1, hospMax: 300, minShift: 120, rest11: 660, rest36: 2160, open: 450, close: 1290, doubleMax: 180, doubleGap: 120, closeGrace: 30, requestMargin: 30, requestAfter: 120 };
  // min = minimo di crew per giorno (lun→dom). Valori presi dagli orari reali delle settimane 39–44.
  const all = (n) => [n, n, n, n, n, n, n];
  const DEFAULT_COVERAGE = [
    // opening: true = contano solo i formati per l'apertura di quella postazione (sezione Aperture)
    // squadra di apertura (exact: 'start' = all'apertura ci sono esattamente questi, nessun altro): 1 McCafé + 1 MFY
    { id: 'c1', name: 'Apertura McCafé', start: 450, end: 630, min: all(1), station: 'MCCAFE', opening: true, exact: 'start' },
    // da venerdì a domenica alle 9:00 entra il secondo McCafé, in supporto di chi ha aperto (2 persone fino alle 10:30)
    { id: 'm2', name: 'Secondo McCafé (ven–dom)', start: 540, end: 630, min: [0, 0, 0, 0, 2, 2, 2], station: 'MCCAFE' },
    { id: 'c2', name: 'Apertura MFY', start: 450, end: 630, min: all(1), station: 'CUCINA', opening: true, exact: 'start' },
    { id: 'c7', name: 'Intermedio mattina', start: 630, end: 720, min: all(2), station: null },
    { id: 'c4', name: 'Rush pranzo', start: 720, end: 900, min: [3, 3, 3, 3, 4, 5, 5], station: null },
    { id: 'c9', name: 'Picco pranzo', start: 750, end: 840, min: [4, 4, 4, 4, 6, 9, 8], station: null },
    { id: 'c8', name: 'Intermedio pomeriggio', start: 900, end: 1080, min: all(2), station: null },
    { id: 'c5', name: 'Rush cena', start: 1080, end: 1260, min: [3, 3, 3, 3, 4, 5, 5], station: null },
    { id: 'c10', name: 'Picco cena', start: 1140, end: 1230, min: [6, 6, 6, 6, 9, 11, 11], station: null },
    // squadra di chiusura (exact = alla fine della fascia devono restare esattamente questi, nessun altro):
    // lun–gio 2 MFY + 1 McCafé + 1 Sala, ven–dom 3 + 1 + 2 (la Sala può farla un'hospitality). Nessuno in front alla chiusura.
    // closing: true = contano solo i formati per la chiusura di quella postazione (sezione Aperture e chiusure)
    { id: 'c11', name: 'Chiusura McCafé', start: 1110, end: 1290, min: all(1), station: 'MCCAFE', exact: true, closing: true },
    { id: 'c12', name: 'Chiusura Sala', start: 1110, end: 1290, min: [1, 1, 1, 1, 2, 2, 2], station: 'SERVIZIO', exact: true, closing: true },
    { id: 'c13', name: 'Chiusura MFY', start: 1110, end: 1290, min: [2, 2, 2, 2, 3, 3, 3], station: 'CUCINA', exact: true, closing: true },
    // postazioni coperte (consiglio del manager, 30/10/2026): dopo l'apertura e fino alle 21:00 almeno 1 MFY, 1 OA,
    // 1 McCafé e 1 Sala (la Sala la può coprire un'hospitality). soft = consiglio: il generatore ci prova, i controlli
    // la segnalano come avviso (giallo) e non come errore. All'apertura solo McCafé + MFY, dalle 21 la squadra di chiusura.
    { id: 'p1', name: 'Postazione MFY', start: 630, end: 1260, min: all(1), station: 'CUCINA', soft: true },
    { id: 'p2', name: 'Postazione OA', start: 630, end: 1260, min: all(1), station: 'FRONT', soft: true },
    { id: 'p3', name: 'Postazione McCafé', start: 630, end: 1260, min: all(1), station: 'MCCAFE', soft: true },
    { id: 'p4', name: 'Postazione Sala', start: 630, end: 1260, min: all(1), station: 'SERVIZIO', soft: true },
    // hospitality in sala (dallo storico: sempre presenti a pranzo e a cena, il pomeriggio varia; 2 nei rush del weekend)
    { id: 'h2', name: 'Hospitality pranzo', start: 750, end: 870, min: [1, 1, 1, 1, 2, 2, 2], station: 'HOSPITALITY' },
    { id: 'h3', name: 'Hospitality cena', start: 1050, end: 1290, min: [1, 1, 1, 1, 1, 2, 1], station: 'HOSPITALITY' },
  ];
  /**
   * Fine "controllata" di una fascia: gli ultimi closeGrace minuti prima della chiusura (21:00–21:30) non contano
   * per i minimi: chi finisce alle 21:00 o 21:15 copre comunque la chiusura.
   */
  const covEnd = (cfg, r) => { if (r.night) return r.end; const close = cfg.close ?? 1290, g = cfg.closeGrace ?? 30; return r.end >= close ? Math.max(r.start + 15, Math.min(r.end, close - g)) : r.end; };
  /** Minimo richiesto da una fascia in un certo giorno. */
  const reqMin = (req, day) => (req.min ? req.min[dow(day) - 1] : req.minStaff);

  // ---------- orari e date ----------
  const pad2 = (n) => String(n).padStart(2, '0');
  // dopo mezzanotte (locale che chiude alle 1:00 = 25:00 dello stesso giorno) si scrive l'ora vera: 1:00
  const fmtTime = (m) => { const x = m > 1440 ? m % 1440 : m; return `${Math.floor(x / 60)}:${pad2(x % 60)}`; };
  function fmtDur(m) {
    const sign = m < 0 ? '-' : '';
    const a = Math.abs(m), h = Math.floor(a / 60), r = a % 60;
    return r ? `${sign}${h}h${pad2(r)}` : `${sign}${h}h`;
  }
  function parseTime(t) {
    const [h, m = '0'] = String(t).trim().split(':');
    return Number(h) * 60 + Number(m);
  }
  function parseHours(text) {
    const t = String(text).trim().replace(',', '.');
    if (!t) return null;
    if (t.includes(':')) {
      const [h, m] = t.split(':').map(Number);
      return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
    }
    const d = Number(t);
    return Number.isFinite(d) ? Math.round(d * 60) : null;
  }
  const hoursText = (min) => (min % 60 === 0 ? String(min / 60) : String(min / 60).replace('.', ','));

  const toDay = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
  const toIso = (day) => new Date(day * 864e5).toISOString().slice(0, 10);
  const dow = (day) => (((day + 3) % 7) + 7) % 7 + 1; // 1 = lunedì … 7 = domenica
  const mondayOf = (day) => day - (dow(day) - 1);
  const todayDay = () => { const n = new Date(); return Math.round(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5); };
  const parts = (day) => { const d = new Date(day * 864e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
  const shortDate = (day) => { const p = parts(day); return `${DOW_SHORT[dow(day)]} ${p.d}/${p.m}`; };
  const longDate = (day) => { const p = parts(day); return `${DOW_LONG[dow(day)]} ${p.d}/${p.m}`; };
  const itDate = (day) => { const p = parts(day); return `${pad2(p.d)}/${pad2(p.m)}/${p.y}`; };
  function weekLabel(ws) {
    const a = parts(ws), b = parts(ws + 6);
    return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  }

  // ---------- contesto settimana ----------
  const fullName = (e) => `${e.lastName} ${e.firstName}`.trim();
  const dur = (s) => s.end - s.start;
  const isDouble = (s) => !!s.doppio;
  const sumDur = (list) => list.reduce((t, s) => t + dur(s), 0);
  const absStart = (s) => s.day * 1440 + s.start;
  const absEnd = (s) => s.day * 1440 + s.end;
  const maxDaily = (cfg, type) => (type === 'CREW' ? cfg.crewMax : cfg.hospMax);
  /** Weekend = venerdì, sabato, domenica. */
  const isWeekend = (day) => dow(day) >= 5;
  /**
   * Massimo del turno normale: 5h per tutti. Da lunedì a giovedì oltre le 4h è un "turno lungo",
   * concesso a rotazione (al massimo weekdayLongPerWeek a testa a settimana).
   */
  const maxFor = (cfg, e) => (e.type !== 'CREW' ? cfg.hospMax : cfg.crewMax);
  /**
   * Turno "rigido" nel pomeriggio: almeno 3h e oltre il 70% dentro la fascia post-rush (14:30–19:00), es. 14:30–19:30.
   * Il pomeriggio va coperto con turni sfalsati che si agganciano ai rush (es. 13:00–17:00 + 17:00–21:00).
   */
  const isRigidAfternoon = (cfg, s) => {
    const a = cfg.afternoonStart ?? 870, b = cfg.afternoonEnd ?? 1140, len = s.end - s.start;
    if (len < 180) return false;
    return Math.max(0, Math.min(s.end, b) - Math.max(s.start, a)) / len > 0.7;
  };
  /**
   * Turno "ibrido" nel pomeriggio: inizia nel post-rush (14:30–16:30) e arriva fino alla sera (dopo le 19:00),
   * es. 15:30–20:30: non intercetta bene né il pranzo né la cena. Chi fa la cena entra dalle 16:30.
   */
  const isHybridAfternoon = (cfg, s) => s.end - s.start >= 150 && s.start >= (cfg.afternoonStart ?? 870) && s.start < (cfg.dinnerPreStart ?? 990) && s.end > (cfg.afternoonEnd ?? 1140);
  /**
   * Turno lungo (oltre il turno normale di 4h) che non copre un rush: deve contenere almeno 1h del picco
   * del pranzo o della cena (rush + preparazione o recupero). Fa eccezione chi apre.
   */
  const isLongWithoutRush = (cfg, s) => {
    if (s.end - s.start <= (cfg.crewMaxWeekday ?? 240) || s.start <= dayHours(cfg, s.day).open) return false;
    const ov = (p) => Math.max(0, Math.min(s.end, p[1]) - Math.max(s.start, p[0]));
    return ov(cfg.lunchPeak ?? [750, 840]) < 60 && ov(cfg.dinnerPeak ?? [1140, 1230]) < 60;
  };
  /** Il generatore non mette mai una hospitality ad aprire il McCafé (si può fare solo a mano). */
  const autoOpenOk = (e, station) => !(e.type === 'HOSPITALITY' && station === 'MCCAFE');
  /** Turno lungo in settimana: crew, da lunedì a giovedì, oltre il turno normale (4h). */
  const isLongWeekday = (cfg, e, s) => e && e.type === 'CREW' && !s.doppio && !isWeekend(s.day) && s.end - s.start > (cfg.crewMaxWeekday ?? 240);

  /**
   * Richieste del personale (sezione Richieste) accettate dal manager, per la settimana: diventano vincoli.
   * until = deve finire entro quell'ora (impegno), from = può iniziare solo da quell'ora, off = quel giorno non lavora.
   */
  function limitsFrom(requests, ws) {
    const m = new Map();
    for (const q of requests || []) {
      if (q.status !== 'accettata') continue;
      // impegni fissi ogni settimana (università, allenamenti…): fasce occupate in certi giorni, dal giorno q.day al q.to
      if (q.kind === 'fisso') {
        for (let d = ws - 2; d <= ws + 8; d++) {
          if (d < q.day || (q.to != null && d > q.to)) continue;
          for (const sl of q.slots || []) {
            if (sl.d !== dow(d)) continue;
            const k = q.employeeId + '|' + d, cur = m.get(k) || {};
            (cur.busy = cur.busy || []).push([sl.a, sl.b]);
            cur.label = [cur.label, `impegno fisso ${fmtTime(sl.a)}–${fmtTime(sl.b)}`].filter(Boolean).join(', ');
            m.set(k, cur);
          }
        }
        continue;
      }
      // turno preferito (es. solo mattina, solo pranzo/pomeriggio): lavora solo tra "from" e "until", anche per più giorni
      if (q.kind === 'turno') {
        for (let d = Math.max(q.day, ws - 2); d <= Math.min(q.to ?? q.day, ws + 8); d++) {
          const k = q.employeeId + '|' + d, cur = m.get(k) || {};
          if (q.from != null) cur.from = Math.max(cur.from ?? 0, q.from);
          if (q.until != null) cur.until = Math.min(cur.until ?? 1440, q.until);
          cur.label = [cur.label, `${q.label || 'turno'} (${fmtTime(q.from)}–${fmtTime(q.until)})`].filter(Boolean).join(', ');
          m.set(k, cur);
        }
        continue;
      }
      if (q.day < ws - 2 || q.day > ws + 8) continue;
      const k = q.employeeId + '|' + q.day, cur = m.get(k) || {};
      // impegno: il turno finisce entro "until" (prima dell'impegno) oppure inizia da "after" (dopo l'impegno)
      if (q.kind === 'impegno' && q.after != null && q.until != null) {
        (cur.busy = cur.busy || []).push([q.until, q.after]);
        cur.label = [cur.label, `finire entro le ${fmtTime(q.until)} o iniziare dalle ${fmtTime(q.after)}`].filter(Boolean).join(', ');
        m.set(k, cur);
        continue;
      }
      if (q.kind === 'libero') cur.off = true;
      if (q.until != null) cur.until = Math.min(cur.until ?? 1440, q.until);
      if (q.from != null) cur.from = Math.max(cur.from ?? 0, q.from);
      cur.label = [cur.label, q.kind === 'libero' ? 'giorno libero' : q.until != null ? `finire entro le ${fmtTime(q.until)}` : `iniziare dalle ${fmtTime(q.from)}`].filter(Boolean).join(', ');
      m.set(k, cur);
    }
    return m;
  }
  const limitOf = (ctx, id, day) => (ctx.limits ? ctx.limits.get(id + '|' + day) : null);
  /** Il turno rispetta la richiesta accettata di quella persona per quel giorno? */
  const fitsLimit = (ctx, s) => { const l = limitOf(ctx, s.employeeId, s.day); return !l || (!l.off && (l.until == null || s.end <= l.until) && (l.from == null || s.start >= l.from) && !(l.busy || []).some(([a, b]) => s.start < b && a < s.end)); };
  /** Riposi della persona nella settimana ws: quelli spostati a mano per quella settimana, altrimenti quelli fissi. */
  /** Durata massima del doppio della persona: la sua (sezione Doppi) se è impostata, altrimenti quella di Regole. */
  const doubleMaxOf = (cfg, e) => (e && e.doubleMax > 0 ? Math.min(e.doubleMax, cfg.doubleMax ?? 180) : cfg.doubleMax ?? 180);
  const restFor = (state, e, ws) => { const o = state.restWeek && state.restWeek[ws] && state.restWeek[ws][e.id]; return Array.isArray(o) ? o : e.restDays; };
  // ---------- formazione: piani di affiancamento in apertura e chiusura ----------
  /**
   * state.formazioni = [{ id, empId, tipo: 'APERTURA' | 'CHIUSURA', station: 'CUCINA' | 'MCCAFE', volte, perSettimana,
   *                       giorni: [1–7 preferiti], durata (minuti), da (giorno di inizio), fine (giorno in cui è diventato autonomo) }]
   * Il generatore mette la persona in apertura (o chiusura) in quella postazione, IN PIÙ rispetto alla squadra e accanto a un
   * formato, fino a perSettimana volte a settimana; dopo "volte" affiancamenti fatti è autonoma: apre (o chiude) da sola.
   * I turni di affiancamento hanno aff = id del piano.
   */
  const AFF_TIPI = [['APERTURA', 'CUCINA'], ['APERTURA', 'MCCAFE'], ['CHIUSURA', 'MCCAFE']];
  const affLabel = (p) => { const st = STATIONS[p.station]; return `${p.tipo === 'CHIUSURA' ? 'chiusura' : 'apertura'} ${st ? (st.label.length <= 12 ? st.label : st.short || st.label) : p.station}`; };
  /** Affiancamenti di un piano prima di un giorno (quelli già fatti, se before = oggi). */
  const affDone = (state, p, before) => (state.shifts || []).filter((x) => x.aff === p.id && x.day < before).length;
  /** Il piano è finito prima di quel giorno? (affiancamenti completati, oppure segnato autonomo a mano) */
  const affFinished = (state, p, day) => (p.fine != null && p.fine <= day) || affDone(state, p, day) >= (p.volte || 1);

  function makeCtx(state, ws) {
    applyStore(state.config);
    // riposi spostati solo per questa settimana (sezione Turni): la persona vale con quei riposi solo qui
    // (regola dello store spenta "chi è in formazione non apre e non chiude da solo": nessuno è trattato come in formazione)
    const noTrainee = state.config.traineeRule === false;
    // settimana con chiusure totali (es. Natale): il riposo fisso va nei giorni di chiusura, così le ore del contratto
    // non si perdono e si distribuiscono sugli altri giorni aperti (salvo riposi spostati a mano per questa settimana)
    const closedDows = state.config.closureRest === false ? [] : [0, 1, 2, 3, 4, 5, 6].filter((k) => (closureOf(state.eventi, ws + k) || {}).full).map((k) => k + 1);
    const closureRest = (e) => {
      const keep = e.restDays.filter((d) => !closedDows.includes(d)).slice(0, Math.max(0, e.restDays.length - closedDows.length));
      return { ...e, restDays: [...closedDows, ...keep].sort(), restMoved: true, closureRest: true };
    };
    const employees = state.employees.filter((e) => e.active && (e.endDate == null || e.endDate >= ws)).map((e) => (restFor(state, e, ws) === e.restDays ? (closedDows.length && !e.fixedShift ? closureRest(e) : e) : { ...e, restDays: restFor(state, e, ws), restMoved: true }))
      .map((e) => (noTrainee && e.trainee ? { ...e, trainee: false } : e));
    // piani di affiancamento finiti prima di questa settimana: la persona apre (o chiude) da sola in quella postazione
    const plans = (state.formazioni || []).filter((p) => p && p.empId != null);
    for (let i = 0; i < employees.length; i++) {
      const e = employees[i], done = plans.filter((p) => p.empId === e.id && affFinished(state, p, ws));
      if (!done.length) continue;
      const openings = [...new Set([...(e.openings || []), ...done.filter((p) => p.tipo === 'APERTURA').map((p) => p.station)])];
      const closings = [...new Set([...(e.closings || []), ...done.filter((p) => p.tipo === 'CHIUSURA').map((p) => p.station)])];
      employees[i] = { ...e, openings, closings };
    }
    // postazioni per cui qualcuno è segnato come formato alla chiusura (se nessuno: chiudono tutti i formati)
    const closingMarked = new Set(employees.flatMap((e) => e.closings || []));
    const ctx = {
      closingMarked,
      ws,
      days: [0, 1, 2, 3, 4, 5, 6].map((i) => ws + i),
      employees,
      byId: new Map(employees.map((e) => [e.id, e])),
      shifts: state.shifts.filter((s) => s.day >= ws && s.day <= ws + 6),
      // turni dei manager della settimana: nelle ore intermedie del pomeriggio coprono al posto dei crew
      mgr: (state.mgrShifts || []).filter((s) => s.day >= ws && s.day <= ws + 6),
      prev: state.shifts.filter((s) => s.day >= ws - 2 && s.day < ws),
      // primi giorni della settimana dopo, se già pianificati: chi chiude domenica non può aprire lunedì
      next: state.shifts.filter((s) => s.day > ws + 6 && s.day <= ws + 8),
      absences: state.absences,
      coverage: state.coverage,
      cfg: cfgWithEvents(state),
      hist: state.hist || root.TurniStorico || null, // orari reali e abitudini (turni-storico.js)
      forecast: null,
      // turni lunghi in settimana fatti nelle 4 settimane precedenti (per farli a rotazione)
      longHistory: new Map(),
      // aperture fatte nelle 3 settimane prima, per postazione: chiave "id|postazione" (per farle a rotazione)
      openHistory: new Map(),
      // hospitality: pranzi e cene fatti nelle 2 settimane prima (chiave id → { L, D }), per farli a rotazione
      sideHistory: new Map(),
      // richieste del personale accettate dal manager: chiave "id|giorno" → { until, from, off, label }
      limits: limitsFrom(state.requests, ws),
      // giorni con il locale chiuso (tutto il giorno o in parte), dalla sezione Eventi
      closures: new Map([0, 1, 2, 3, 4, 5, 6].map((i) => [ws + i, closureOf(state.eventi, ws + i)]).filter(([, c]) => c)),
    };
    for (const x of state.shifts) {
      if (x.day < ws - 28 || x.day >= ws) continue;
      const e = ctx.byId.get(x.employeeId);
      if (isLongWeekday(state.config, e, x)) ctx.longHistory.set(e.id, (ctx.longHistory.get(e.id) || 0) + 1);
      if (e && !x.doppio && x.day >= ws - 21 && x.start <= dayHours(state.config, x.day).open) { const k = e.id + '|' + x.station; ctx.openHistory.set(k, (ctx.openHistory.get(k) || 0) + 1); }
      if (e && e.type === 'HOSPITALITY' && x.day >= ws - 14) { const h = ctx.sideHistory.get(e.id) || { L: 0, D: 0 }; h[(x.start + x.end) / 2 < 960 ? 'L' : 'D']++; ctx.sideHistory.set(e.id, h); }
    }
    const fc = forecastFor(state, ws, ctx);
    if (fc) {
      ctx.forecast = fc;
      // le fasce senza postazione (rush, picchi, intermedi) prendono i minimi dalle previsioni
      ctx.coverage = state.coverage.map((r) => (r.station ? r : { ...r, min: [0, 1, 2, 3, 4, 5, 6].map((k) => forecastMin(fc, r, k) ?? (r.min ? r.min[k] : r.minStaff)), fromForecast: true }));
    }
    // VLH: nei giorni con i clienti previsti ora per ora, il fabbisogno dei crew viene dalle posizioni VLH di ogni ora
    // (per postazione e in totale), al posto delle fasce generiche e delle Ore totali distribuite col profilo.
    // Restano squadre di apertura e chiusura, presidi delle postazioni e fasce delle hospitality.
    // piani di affiancamento ancora aperti in questa settimana (left = quanti ne mancano prima di lunedì)
    ctx.formazioni = plans.filter((p) => (p.da == null || p.da <= ws + 6) && !affFinished(state, p, ws) && ctx.byId.has(p.empId))
      .map((p) => ({ ...p, left: Math.max(0, (p.volte || 1) - affDone(state, p, ws)) }));
    ctx.vlh = {};
    for (let k = 0; k < 7; k++) { const v = vlhNeeds(state, ws + k); if (v) ctx.vlh[k] = v; }
    const vlhDays = Object.keys(ctx.vlh).map(Number);
    if (vlhDays.length) {
      ctx.coverage = ctx.coverage.map((r) => {
        if (r.station || r.opening || r.closing || r.exact) return r;
        const min = [0, 1, 2, 3, 4, 5, 6].map((k) => (vlhDays.includes(k) ? 0 : (r.min ? r.min[k] : r.minStaff)));
        return { ...r, min };
      });
      const bands = new Map();
      for (const k of vlhDays) for (const [h, x] of Object.entries(ctx.vlh[k].hours)) {
        for (const [st, label] of [...VLH_STATIONS, [null, 'crew']]) {
          const n = st ? x.need[st] : x.crew;
          if (!n) continue;
          const key = `${st}|${h}|${x.from}|${x.to}`;
          if (!bands.has(key)) bands.set(key, { id: `vlh-${st || 'tot'}-${h}-${x.from}`, name: `VLH ${label}`, start: x.from, end: x.to, min: [0, 0, 0, 0, 0, 0, 0], station: st, soft: true, vlh: true });
          bands.get(key).min[k] = n;
        }
      }
      // anticipo sul picco: se in un'ora servono più persone dell'ora prima, quelle in più devono essere già dentro
      // qualche minuto prima (Regole → "Anticipo prima dei picchi"), per prepararsi invece di arrivare a picco iniziato
      const prep = ctx.cfg.peakPrep ?? 30;
      if (prep > 0) for (const k of vlhDays) {
        const hrs = ctx.vlh[k].hours;
        for (const [h, x] of Object.entries(hrs)) {
          const prev = hrs[+h - 1];
          if (!prev) continue;
          for (const [st, label] of [...VLH_STATIONS, [null, 'crew']]) {
            const n = st ? x.need[st] : x.crew, n0 = prev ? (st ? prev.need[st] : prev.crew) || 0 : 0;
            if (!n || n <= n0) continue;
            const key = `prep|${st}|${h}`, a0 = Math.max(prev.from, x.from - prep);
            if (!bands.has(key)) bands.set(key, { id: `vlh-prep-${st || 'tot'}-${h}`, name: `VLH ${label} (preparazione)`, start: a0, end: x.from, min: [0, 0, 0, 0, 0, 0, 0], station: st, soft: true, vlh: true, prep: true });
            bands.get(key).min[k] = n;
          }
        }
      }
      ctx.coverage = ctx.coverage.concat([...bands.values()]);
    }
    // locale chiuso: nessun minimo quel giorno; chiusura parziale: nessun minimo nelle fasce che la toccano
    if (ctx.closures.size) {
      ctx.coverage = ctx.coverage.map((r) => {
        const min = [0, 1, 2, 3, 4, 5, 6].map((k) => (r.min ? r.min[k] : r.minStaff));
        let changed = false;
        [0, 1, 2, 3, 4, 5, 6].forEach((k) => {
          const c = ctx.closures.get(ws + k);
          if (c && (c.full || (r.start < c.to && covEnd(ctx.cfg, r) > c.from)) && min[k]) { min[k] = 0; changed = true; }
        });
        return changed ? { ...r, min } : r;
      });
    }
    // postazioni spente nelle impostazioni dello store: le loro fasce non chiedono più nessuno
    ctx.coverage = ctx.coverage.filter((r) => !r.station || r.station === 'HOSPITALITY' || CREW_STATIONS.includes(r.station));
    // giorni con un orario diverso da quello generale (es. venerdì fino alle 23:30): le fasce di apertura e di chiusura
    // si spostano sull'orario di quel giorno (una copia della fascia solo per quel giorno)
    const base = { open: ctx.cfg.open ?? 450, close: ctx.cfg.close ?? 1290 }, extra = [];
    ctx.coverage = ctx.coverage.map((r) => {
      const isOpen = r.opening || r.exact === 'start', isClose = r.closing || r.exact === true;
      if (!isOpen && !isClose) return r;
      let min = [0, 1, 2, 3, 4, 5, 6].map((k) => (r.min ? r.min[k] : r.minStaff)), changed = false;
      for (let k = 0; k < 7; k++) {
        const h = dayHours(ctx.cfg, ws + k);
        if (h.h24 || !min[k]) continue;
        const delta = isClose ? h.close - base.close : h.open - base.open;
        if (!delta) continue;
        extra.push({ ...r, id: `${r.id}@${k}`, start: r.start + delta, end: r.end + delta, min: [0, 1, 2, 3, 4, 5, 6].map((j) => (j === k ? min[k] : 0)) });
        min = min.map((v, j) => (j === k ? 0 : v)); changed = true;
      }
      return changed ? { ...r, min } : r;
    }).concat(extra);
    // giorni 24h (impostazioni dello store): non ci sono apertura e chiusura, quindi niente squadre di apertura/chiusura,
    // e le ore della notte si coprono con due fasce in più: "notte" (da mezzanotte all'apertura normale) e
    // "sera tardi" (dalla chiusura normale a mezzanotte), con i minimi scelti nella sezione Store
    const h24 = [0, 1, 2, 3, 4, 5, 6].filter((k) => dayHours(ctx.cfg, ws + k).h24);
    if (h24.length) {
      // le fasce di apertura/chiusura restano come fasce normali (stesse persone e postazioni, senza squadra esatta
      // e senza bisogno di chi è abilitato ad aprire o chiudere): così la mattina e la sera restano coperte
      const plain = [];
      ctx.coverage = ctx.coverage.map((r) => {
        if (!(r.opening || r.closing || r.exact)) return r;
        const all = [0, 1, 2, 3, 4, 5, 6].map((k) => (r.min ? r.min[k] : r.minStaff));
        if (h24.some((k) => all[k])) plain.push({ ...r, id: r.id + '@24', name: r.name + ' (24h)', opening: false, closing: false, exact: false, min: all.map((v, k) => (h24.includes(k) ? v : 0)) });
        return { ...r, min: all.map((v, k) => (h24.includes(k) ? 0 : v)) };
      }).concat(plain);
      const n = ctx.cfg.night24 || {}, only = (v) => [0, 1, 2, 3, 4, 5, 6].map((k) => (h24.includes(k) ? v : 0));
      if (base.open > 0) ctx.coverage.push({ id: 'n24a', name: 'Notte (24h)', start: 0, end: base.open, min: only(n.early ?? 2), station: null, night: true });
      if (base.close < 1440) ctx.coverage.push({ id: 'n24b', name: 'Sera tardi (24h)', start: base.close, end: 1440, min: only(n.late ?? 2), station: null, night: true });
    }
    // giorni con orario ridotto (eventi "Orario ridotto"): le fasce si fermano alla chiusura di quel giorno e partono
    // dalla sua apertura (le squadre di apertura e chiusura sono già spostate qui sopra sull'orario del giorno)
    const special = [0, 1, 2, 3, 4, 5, 6].filter((k) => (ctx.cfg.dateHours || {})[ws + k]);
    if (special.length) {
      const clipped = [];
      ctx.coverage = ctx.coverage.map((r) => {
        let min = [0, 1, 2, 3, 4, 5, 6].map((k) => (r.min ? r.min[k] : r.minStaff)), changed = false;
        for (const k of special) {
          if (!min[k]) continue;
          const h = dayHours(ctx.cfg, ws + k);
          if (r.start >= h.open && r.end <= h.close) continue;
          const a = Math.max(r.start, h.open), b = Math.min(r.end, h.close);
          if (b - a >= 30) clipped.push({ ...r, id: `${r.id}#${k}`, start: a, end: b, min: min.map((v, j) => (j === k ? v : 0)) });
          min = min.map((v, j) => (j === k ? 0 : v)); changed = true;
        }
        return changed ? { ...r, min } : r;
      }).concat(clipped);
    }
    return ctx;
  }

  // ---------- previsioni di vendita → fabbisogno di personale ----------
  /** Previsione di un giorno (0 = lunedì): { sales, gc } oppure null. Accetta anche il vecchio formato settimana/weekend. */
  function forecastDay(f, k) {
    if (!f) return null;
    if (Array.isArray(f.days)) return f.days[k] || null;
    return (k >= 4 ? f.weekend : f.weekday) || null;
  }
  /**
   * Fabbisogno giorno per giorno dalle Crew Hours indicate (stime dell'azienda), usate così come sono.
   * Vendite previste e clienti (GC) si salvano solo come informazione. Le ore si distribuiscono nella giornata come negli orari reali
   * (profilo dello storico: lun–gio "settimana", ven–dom "weekend"). Se le ore disponibili dei crew non bastano,
   * il fabbisogno viene ridotto in proporzione e segnalato. I giorni senza previsione usano i minimi di Regole.
   */
  function forecastFor(state, ws, ctx) {
    const f = state.forecasts && state.forecasts[ws];
    const prof = (ctx.hist || {}).profile;
    if (!f || !prof) return null;
    // il fabbisogno viene solo dalle Crew Hours dell'azienda; vendite e clienti sono solo informativi
    const typeOf = (k) => (k >= 4 ? 'weekend' : 'weekday');
    const days = [0, 1, 2, 3, 4, 5, 6];
    // Le ore della previsione sono il totale senza manager (hospitality + crew + doppi):
    // per i crew si tolgono le ore hospitality tipiche di quel giorno.
    const hosp = days.map((k) => hospHours(state.shifts, ws, k));
    const need = (x, k) => (x && x.crewHours > 0 ? Math.max(x.crewHours - hosp[k], x.crewHours * 0.5) : null);
    const hours = days.map((k) => need(forecastDay(f, k), k));
    if (!hours.some((h) => h)) return null;
    const source = days.map((k) => { const x = forecastDay(f, k); return x && x.crewHours > 0 ? 'ch' : hours[k] ? 'calc' : null; });
    const base = days.map((k) => (typeOf(k) === 'weekend' ? prof.hoursWeekend : prof.hoursWeekday));
    const needed = days.reduce((tt, k) => tt + (hours[k] || base[k]), 0);
    const crew = ctx.employees.filter((e) => e.type === 'CREW');
    const available = crew.reduce((tt, e) => tt + target(ctx, e) + (e.doubleDays || 0) * doubleMaxOf(state.config, e), 0) / 60;
    // le Crew Hours dell'azienda si usano così come sono; la riduzione vale solo per i giorni calcolati da vendite/clienti
    const usesCH = source.some((x) => x === 'ch');
    const scale = !usesCH && needed > available ? available / needed : 1;
    const factor = days.map((k) => (hours[k] ? (hours[k] / base[k]) * scale : null));
    return { hours, hosp, base, needed, available, scale, factor, prof, typeOf, source, usesCH };
  }
  /**
   * Ore hospitality tipiche per il giorno k (0 = lunedì) della settimana ws: media delle 4 settimane prima
   * (stesso giorno), dai turni pianificati; senza turni, i valori medi degli orari reali (9,5 h lun–gio, 14 h ven–dom).
   */
  function hospHours(shifts, ws, k) {
    const vals = [];
    for (let w = 1; w <= 4; w++) {
      const day = ws - 7 * w + k, list = shifts.filter((s) => s.day === day);
      if (!list.length) continue;
      vals.push(list.filter((s) => s.station === 'HOSPITALITY').reduce((t, s) => t + (s.end - s.start), 0) / 60);
    }
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : k >= 4 ? 14 : 9.5;
  }
  /** Crew necessari in un quarto d'ora di un giorno (0 = lunedì) secondo le previsioni. */
  function forecastPeople(fc, k, t) {
    const i = Math.floor((t - fc.prof.start) / fc.prof.slot);
    return (fc.prof[fc.typeOf(k)][i] ?? 0) * (fc.factor[k] ?? 0);
  }
  /** Minimo di una fascia in un giorno (0 = lunedì) secondo le previsioni; null se quel giorno non ha previsione. */
  function forecastMin(fc, r, k) {
    if (!fc.factor[k]) return null;
    let mn = Infinity;
    for (let t = r.start; t < r.end; t += SLOT) mn = Math.min(mn, forecastPeople(fc, k, t));
    return mn === Infinity ? null : Math.max(1, Math.round(mn));
  }

  // ---------- VLH → fabbisogno ora per ora ----------
  /**
   * Curva tipica dei clienti nella giornata (quota di ogni ora, dalle 5:00 alle 4:00): colazione leggera, picco a pranzo
   * (12–14) e a cena (19–21). Si usa solo se il locale non ha la sua curva dai dati SmartBusiness; conta solo la parte
   * delle ore in cui il locale è aperto.
   */
  const CURVA_TIPICA = [0.005, 0.01, 0.025, 0.035, 0.035, 0.04, 0.065, 0.11, 0.105, 0.06, 0.04, 0.04, 0.05, 0.075, 0.1, 0.09, 0.055, 0.03, 0.015, 0.008, 0.004, 0.003, 0.002, 0.002];
  /**
   * Clienti (GC) previsti in un'ora, come nella sezione VLH: valore scritto a mano, oppure previsione di SmartBusiness,
   * oppure la nostra previsione del giorno distribuita con il profilo orario. { gc: numero | null, man?: true }
   */
  function vlhHourGC(state, day, h) {
    const iso = toIso(day), man = ((state.vlhGC || {})[iso] || {})[h];
    if (man != null) return { gc: man, man: true };
    if ((state.config.vlhFonte || 'nostra') === 'sb') {
      const v = (((state.autoForecast || {}).orarioSB || {})[iso] || {})[String(h)];
      return { gc: v != null ? v : null };
    }
    const fd = forecastDay((state.forecasts || {})[mondayOf(day)], dow(day) - 1);
    // curva del locale (dai dati SmartBusiness), altrimenti la curva tipica (chi scrive a mano solo i clienti del giorno)
    const prof = ((state.autoForecast || {}).profiloOrario || {})[String(dow(day))] || state.config.curvaOraria || CURVA_TIPICA;
    if (!fd || !fd.gc || !prof) return { gc: null };
    const clo = closureOf(state.eventi, day);
    const shut = (x) => clo && (clo.full || (x * 60 < clo.to && (x + 1) * 60 > clo.from));
    const dh = dayHours(cfgWithEvents(state), day), h0 = Math.floor(dh.open / 60), h1 = Math.ceil(dh.close / 60);
    let share = 0; for (let x = h0; x < h1; x++) if (!shut(x)) share += prof[(x - 5 + 24) % 24] || 0;
    if (!share || shut(h) || h < h0 || h >= h1) return { gc: 0 };
    return { gc: Math.round((fd.gc * (prof[(h - 5 + 24) % 24] || 0)) / share) };
  }
  // postazione del lineare che copre una posizione VLH (le patatine possono farle OA o MFY: contano solo nel totale)
  const VLH_STATIONS = [['CUCINA', 'Production'], ['FRONT', 'Front Counter'], ['MCCAFE', 'McCafé'], ['SERVIZIO', 'Table Server'], ['DRIVE', 'Drive']];
  function vlhStationOf(code, area) {
    if (area === 'MC') return 'MCCAFE';
    if (area === 'DT') return 'DRIVE';
    if (/^F\d/.test(code)) return null;
    if (area === 'PR') return 'CUCINA';
    if (code[0] === 'T') return 'SERVIZIO';
    return 'FRONT';
  }
  /**
   * Posizioni VLH di un giorno, ora per ora, entro le Ore totali previste per quel giorno (crew + hospitality):
   * se la VLH chiede più ore di quelle disponibili si tolgono prima le posizioni aperte "per un pelo"
   * (clienti dell'ora appena sopra la soglia), mai le prime tre. null se la VLH non c'è o mancano i clienti previsti.
   * { hours: { h: { gc, from, to, need: { CUCINA, FRONT, MCCAFE, SERVIZIO }, crew } }, want, total, budget, trimmed: [{ h, name }] }
   */
  function vlhNeeds(state, day) {
    const V = root.TurniVLH;
    if (!V || !state.vlh || !state.vlh.giorni || state.config.vlhGen === false) return null;
    const dh = dayHours(cfgWithEvents(state), day), dw = dow(day);
    const from = Math.max(dh.open, state.config.vlhFrom ?? 660);
    const h0 = Math.floor(from / 60), h1 = Math.ceil(dh.close / 60), hours = {};
    for (let h = h0; h < h1; h++) {
      const g = vlhHourGC(state, day, h);
      if (g.gc == null) continue;
      const r = V.forHour(state.vlh, dw, h, g.gc);
      if (!r) continue;
      const a = Math.max(h * 60, from), to = Math.min(h * 60 + 60, dh.close);
      if (to > a) hours[h] = { gc: g.gc, from: a, to, open: r.open.slice() };
    }
    if (!Object.keys(hours).length) return null;
    const len = (x) => (x.to - x.from) / 60;
    const sum = () => Object.values(hours).reduce((t, x) => t + x.open.length * len(x), 0);
    const want = sum();
    // tetto: le Ore totali scritte dal manager (le stime automatiche no: lì il limite sono le ore da contratto)
    const fd = forecastDay((state.forecasts || {})[mondayOf(day)], dw - 1);
    const manual = fd && fd.crewHours > 0 && !(fd.auto && fd.crewHours === fd.auto.crewHours);
    const budget = manual ? fd.crewHours : null;
    const trimmed = [];
    if (budget != null) {
      while (sum() > budget + 1e-9) {
        let best = null;
        for (const [h, x] of Object.entries(hours)) {
          const p = x.open[x.open.length - 1];
          if (!p || p.n <= 3) continue;
          const margin = x.gc - p.gc;
          if (!best || margin < best.margin || (margin === best.margin && x.gc < best.x.gc)) best = { h: +h, x, p, margin };
        }
        if (!best) break;
        best.x.open.pop();
        trimmed.push({ h: best.h, name: best.p.name });
      }
    }
    const total = sum();
    for (const x of Object.values(hours)) {
      x.need = Object.fromEntries(VLH_STATIONS.map(([st]) => [st, 0])); // anche il Drive
      x.crew = 0;
      for (const p of x.open) {
        const st = vlhStationOf(p.code, p.area);
        if (st) x.need[st]++;
        if (st !== 'SERVIZIO') x.crew++; // il servizio al tavolo lo può fare anche una hospitality
      }
      delete x.open;
    }
    return { hours, want: Math.round(want * 10) / 10, total: Math.round(total * 10) / 10, budget, trimmed };
  }

  const shiftsOf = (ctx, id, day) =>
    ctx.shifts.filter((s) => s.employeeId === id && (day === undefined || s.day === day)).sort((a, b) => a.start - b.start);
  const absenceOn = (ctx, id, day) => ctx.absences.find((a) => a.employeeId === id && day >= a.from && day <= a.to)
    || (ctx.closures && ctx.closures.has(day) && ctx.closures.get(day).full ? { employeeId: id, from: day, to: day, type: 'CHIUSURA' } : undefined);

  // ---------- eventi e chiusure (sezione Previsioni) ----------
  /** Eventi di un giorno. ev = { tipo: CHIUSURA | PARZIALE | EVENTO | ZONA, dal, al (AAAA-MM-GG), da, a (minuti, solo PARZIALE) }. */
  const eventsOn = (eventi, day) => (eventi || []).filter((ev) => ev.dal && day >= toDay(ev.dal) && day <= toDay(ev.al || ev.dal));
  /** Chiusura del giorno: { full: true } se chiuso tutto il giorno, { from, to } se chiuso in parte, null se aperto. */
  function closureOf(eventi, day) {
    const evs = eventsOn(eventi, day);
    const full = evs.find((ev) => ev.tipo === 'CHIUSURA');
    if (full) return { full: true, name: full.nome };
    const part = evs.find((ev) => ev.tipo === 'PARZIALE' && ev.a > ev.da);
    return part ? { full: false, from: part.da, to: part.a, name: part.nome } : null;
  }
  const isRest = (e, day) => e.restDays.includes(dow(day));
  /** In formazione quel giorno (fino alla data indicata, se c'è): in apertura/chiusura deve essere affiancato. */
  // spunta "in formazione" (sezione Formazione): vale solo per chi è spuntato, fino alla data indicata
  const isTrainee = (e, day) => !!e.trainee && (e.traineeUntil == null || day <= e.traineeUntil);
  /**
   * Può chiudere quella postazione? Se per la postazione è segnato qualcuno (sezione Aperture e chiusure), solo i segnati.
   * Se non è segnato nessuno, tutti i formati in quella postazione (per la Sala anche le hospitality).
   * La Sala la possono chiudere sia crew sia hospitality: nessuna delle due è obbligatoria.
   */
  const canClose = (ctx, e, station) => (e.closings || []).includes(station) ||
    (!(ctx.closingMarked && ctx.closingMarked.has(station)) && (e.trainings.includes(station) || (station === 'SERVIZIO' && e.type === 'HOSPITALITY')));
  /** In forza quel giorno? Prima della data di inizio (assunzione) non si può pianificare. */
  /** In forza quel giorno: dopo la data di inizio (assunzione) e fino all'ultimo giorno di lavoro (dimissioni, fine contratto). */
  const started = (e, day) => (e.startDate == null || day >= e.startDate) && (e.endDate == null || day <= e.endDate);
  const isAvail = (ctx, e, day) => started(e, day) && !isRest(e, day) && !absenceOn(ctx, e.id, day) && !(limitOf(ctx, e.id, day) || {}).off;
  /** Ore del contratto: contano solo i turni normali, i doppi sono ore in più. */
  const worked = (ctx, id) => sumDur(ctx.shifts.filter((s) => s.employeeId === id && !isDouble(s)));
  const doubleWorked = (ctx, id) => sumDur(ctx.shifts.filter((s) => s.employeeId === id && isDouble(s)));

  /**
   * Ore da fare. Con orario fisso: durata del turno × giorni lavorabili (senza riposi e ferie).
   * Altrimenti ore da contratto, meno la quota giornaliera per ogni giorno di ferie (18h su 6 giorni → 3h).
   */
  function target(ctx, e) {
    if (e.fixedShift) {
      const days = ctx.days.filter((d) => isAvail(ctx, e, d)).length;
      return days * (e.fixedShift.end - e.fixedShift.start);
    }
    const workable = ctx.days.filter((d) => !isRest(e, d));
    if (!workable.length) return 0;
    // ferie, assenze e giorni prima della data di inizio tolgono la quota giornaliera
    const absent = workable.filter((d) => absenceOn(ctx, e.id, d) || !started(e, d)).length;
    const t = e.weeklyMinutes - (e.weeklyMinutes / workable.length) * absent;
    return Math.round(t / 15) * 15;
  }

  /** Stacco minimo: 11h tra giorni consecutivi, 36h se c'è un giorno libero in mezzo, 0 per i doppi. */
  function requiredGap(a, b, cfg) {
    const dd = b.day - a.day;
    return dd <= 0 ? 0 : dd === 1 ? cfg.rest11 : cfg.rest36;
  }

  // ---------- regole ----------
  const RULES = {
    COVERAGE: 'Copertura', FIXED_REST: 'Riposo fisso', ABSENCE: 'Ferie / malattia', INVALID_TIME: 'Orario non valido',
    OVERLAP: 'Turni sovrapposti', DAILY_MAX: 'Ore giornaliere', SHIFT_LENGTH: 'Durata turno', REST_11H: 'Stacco 11h',
    SHORT_OFFPEAK: 'Turno breve fuori dai rush', TRAINEE: 'In formazione', START_DATE: 'Data di inizio', AFTERNOON: 'Pomeriggio', LONG_SHIFTS: 'Turni lunghi', WEEKEND_REST: 'Riposo nel weekend', CLOSING_TEAM: 'Squadra apertura/chiusura', REST_36H: 'Stacco 36h', WEEKLY_HOURS: 'Ore settimanali', TRAINING: 'Formazione', FIXED_SHIFT: 'Orario fisso',
    DOUBLES: 'Doppi', WORK_DAYS: 'Giorni lavorati', RUSH_SPLIT: 'Pranzo e cena', REQUEST: 'Richiesta del personale',
    CLOSED: 'Locale chiuso', MCCAFE_MAX: 'Persone al McCafé', VLH: 'Posizioni VLH', AFF: 'Affiancamento', LUNCH_RUSH: 'Rush del pranzo', DINNER_RUSH: 'Rush della cena', SAME_TIME: 'Tutti insieme',
  };
  const V = (rule, sev, msg, emp = null, day = null) => ({ rule, sev, msg, emp, day });

  function ruleRestAndAbsence(ctx) {
    const out = [], seen = new Set();
    for (const s of ctx.shifts) {
      const e = ctx.byId.get(s.employeeId);
      if (!e) continue;
      const a = absenceOn(ctx, e.id, s.day);
      let v = null;
      if (a) v = V('ABSENCE', 'ERROR', `${fullName(e)} è ${absenceInfo(a.type).phrase} il ${shortDate(s.day)} ma ha un turno`, e.id, s.day);
      else if (isRest(e, s.day)) v = V('FIXED_REST', 'ERROR', `${fullName(e)}: turno nel giorno di riposo fisso (${DOW_LONG[dow(s.day)]})`, e.id, s.day);
      if (v && !seen.has(v.msg)) { seen.add(v.msg); out.push(v); }
    }
    return out;
  }

  function ruleDaily(ctx) {
    const out = [], cfg = ctx.cfg;
    const dMax = cfg.doubleMax ?? 180, dGap = cfg.doubleGap ?? 120;
    for (const e of ctx.employees) for (const d of ctx.days) {
      const day = shiftsOf(ctx, e.id, d);
      if (!day.length) continue;
      const who = fullName(e), when = shortDate(d);
      for (const s of day) {
        if (s.end <= s.start) out.push(V('INVALID_TIME', 'ERROR', `${who}: orario non valido il ${when} (${fmtTime(s.start)}–${fmtTime(s.end)})`, e.id, d));
        else if (dur(s) < cfg.minShift) out.push(V('SHIFT_LENGTH', 'WARNING', `${who}: ${isDouble(s) ? 'doppio' : 'turno'} di ${fmtDur(dur(s))} il ${when} (minimo ${fmtDur(cfg.minShift)})`, e.id, d));
      }
      for (let i = 1; i < day.length; i++) {
        if (day[i].start < day[i - 1].end) out.push(V('OVERLAP', 'ERROR', `${who}: turni sovrapposti il ${when}`, e.id, d));
      }
      const main = day.filter((s) => !isDouble(s)), dbl = day.filter(isDouble);
      const total = main.reduce((t, s) => t + Math.max(0, dur(s)), 0);
      const max = maxFor(cfg, e, d);
      if (total > max) out.push(V('DAILY_MAX', 'ERROR', `${who}: turno di ${fmtDur(total)} il ${when} (massimo ${fmtDur(max)}, doppio escluso)`, e.id, d));
      if (main.length > 1) out.push(V('DAILY_MAX', 'WARNING', `${who}: ${main.length} turni il ${when}: se uno è un doppio segnalo come doppio`, e.id, d));
      if (dbl.length > 1) out.push(V('DOUBLES', 'ERROR', `${who}: più di un doppio il ${when}`, e.id, d));
      // chi apre (turno che inizia all'apertura del locale) quel giorno non fa il doppio
      if (dbl.length && day.some((s) => s.start <= dayHours(cfg, s.day).open)) out.push(V('DOUBLES', 'ERROR', `${who}: apre il ${when} e fa anche il doppio (chi apre non fa il doppio)`, e.id, d));
      for (const x of dbl) {
        if (dur(x) > doubleMaxOf(cfg, e)) out.push(V('DOUBLES', 'ERROR', `${who}: doppio di ${fmtDur(dur(x))} il ${when} (massimo ${fmtDur(doubleMaxOf(cfg, e))})`, e.id, d));
        if (!main.length) out.push(V('DOUBLES', 'WARNING', `${who}: doppio senza turno normale il ${when}`, e.id, d));
        for (const m of main) {
          const gap = Math.max(x.start - m.end, m.start - x.end);
          if (gap >= 0 && gap < dGap) out.push(V('DOUBLES', 'ERROR', `${who}: solo ${fmtDur(gap)} di pausa tra turno e doppio il ${when} (minimo ${fmtDur(dGap)})`, e.id, d));
        }
      }
    }
    return out;
  }

  function ruleRest(ctx) {
    const out = [], cfg = ctx.cfg;
    for (const e of ctx.employees) {
      const all = [...ctx.prev.filter((s) => s.employeeId === e.id), ...shiftsOf(ctx, e.id)].sort((a, b) => absStart(a) - absStart(b));
      for (let i = 1; i < all.length; i++) {
        const a = all[i - 1], b = all[i];
        if (b.day < ctx.ws) continue;
        const req = requiredGap(a, b, cfg);
        if (!req) continue;
        const gap = absStart(b) - absEnd(a);
        if (gap >= req) continue;
        const between = `${shortDate(a.day)} ${fmtTime(a.end)} e ${shortDate(b.day)} ${fmtTime(b.start)}`;
        if (b.day - a.day > 1) out.push(V('REST_36H', 'ERROR', `${fullName(e)}: dopo il riposo servono ${fmtDur(req)} di stacco, ci sono solo ${fmtDur(gap)} tra ${between}`, e.id, b.day));
        else out.push(V('REST_11H', 'ERROR', `${fullName(e)}: solo ${fmtDur(gap)} di stacco tra ${between} (minimo ${fmtDur(req)})`, e.id, b.day));
      }
    }
    return out;
  }

  function ruleWeekly(ctx) {
    const out = [];
    for (const e of ctx.employees) {
      const w = worked(ctx, e.id), t = target(ctx, e), diff = w - t;
      if (diff > 0) out.push(V('WEEKLY_HOURS', 'ERROR', `${fullName(e)}: ${fmtDur(w)} su ${fmtDur(t)}, straordinario di ${fmtDur(diff)} non ammesso`, e.id));
      else if (diff < 0) out.push(V('WEEKLY_HOURS', 'WARNING', `${fullName(e)}: ${fmtDur(w)} su ${fmtDur(t)}, mancano ${fmtDur(-diff)}`, e.id));
    }
    return out;
  }

  /** Solo per chi ha già la formazione inserita: se non è inserita non si può sapere. */
  function ruleTraining(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      const e = ctx.byId.get(s.employeeId);
      if (e && s.station !== 'HOSPITALITY' && e.trainings.length && !e.trainings.includes(s.station)) {
        out.push(V('TRAINING', 'WARNING', `${fullName(e)} non risulta formato/a in ${STATIONS[s.station].label} (${shortDate(s.day)})`, e.id, s.day));
      }
    }
    return out;
  }

  const SLOT = 15;
  /**
   * Un turno conta per una fascia? Contano chi lavora in una postazione crew (anche hospitality messe lì);
   * per la Sala contano anche le hospitality nel loro turno normale. Nelle fasce generiche le hospitality in sala non contano.
   * Nelle fasce con postazione (aperture/chiusure) chi è in formazione non conta.
   */
  function countsFor(ctx, s, req) {
    const e = ctx.byId.get(s.employeeId);
    if (!e) return false;
    if (s.aff && req && (req.opening || req.closing || req.exact)) return false; // in affiancamento: in più rispetto alla squadra
    const station = req && req.station, opening = req && req.opening;
    if (station && isTrainee(e, s.day)) return false;
    if (req && req.closing && station && !canClose(ctx, e, station)) return false;
    if (station === 'HOSPITALITY') return s.station === 'HOSPITALITY';
    if (station === 'SERVIZIO' && !opening) return s.station === 'SERVIZIO' || (ctx.cfg.hospSala !== false && s.station === 'HOSPITALITY');
    return s.station !== 'HOSPITALITY' && (!station || s.station === station) && (!opening || (e.openings || []).includes(station));
  }
  /** Persone presenti in un quarto d'ora che contano per la fascia. */
  /** Fascia intermedia del pomeriggio (tra pranzo e cena): lì contano anche i manager in più. */
  const isMidAfternoon = (r) => !!r && !r.station && (r.id === 'c8' || /intermedio pomeriggio/i.test(r.name || ''));
  /**
   * Manager in più nel quarto d'ora (oltre al responsabile di turno): nelle ore intermedie coprono loro,
   * così le ore dei crew si concentrano sui rush di pranzo e cena. Si spegne con config.mgrInIntermedi = false.
   */
  function mgrExtra(ctx, day, minute, any = false) {
    if (!ctx.mgr || (!any && ctx.cfg.mgrInIntermedi === false)) return 0;
    return Math.max(0, ctx.mgr.filter((s) => s.day === day && s.start <= minute && s.end >= minute + SLOT).length - 1);
  }
  /** Fasce "Postazione X" (almeno 1 persona per postazione durante il giorno): le può coprire anche un manager. */
  const isStationMin = (r) => !!r && r.soft && !r.vlh && !!r.station && !r.opening && !r.closing && r.station !== 'HOSPITALITY';
  const rawCount = (ctx, day, minute, req, list) => list.filter((s) => s.day === day && s.start <= minute && s.end >= minute + SLOT && countsFor(ctx, s, req)).length;
  /**
   * Manager formati su tutte le postazioni: i manager in più (oltre al responsabile di turno) coprono le postazioni
   * rimaste senza nessun crew, una postazione per manager, nell'ordine delle fasce. 1 se questa fascia è coperta da un manager.
   */
  function mgrOnStation(ctx, day, minute, req, list) {
    if (ctx.cfg.mgrInPostazioni === false) return 0;
    const free = mgrExtra(ctx, day, minute, true);
    if (!free) return 0;
    const open = ctx.coverage.filter((r) => isStationMin(r) && r.start <= minute && r.end > minute && rawCount(ctx, day, minute, r, list) === 0);
    const i = open.findIndex((r) => r.id === req.id);
    return i >= 0 && i < free ? 1 : 0;
  }
  function countAt(ctx, day, minute, req, list = ctx.shifts) {
    const n = rawCount(ctx, day, minute, req, list);
    if (isMidAfternoon(req)) return n + mgrExtra(ctx, day, minute);
    if (n === 0 && isStationMin(req)) return mgrOnStation(ctx, day, minute, req, list);
    return n;
  }
  /** Quarto d'ora in cui si controlla una squadra esatta: il primo della fascia (apertura) o l'ultimo (chiusura). */
  const teamSlot = (r) => (r.exact === 'start' ? r.start : r.end - SLOT);
  /**
   * Squadre esatte (apertura alle 7:30, chiusura alle 21:30): in quel quarto d'ora ci sono solo i previsti.
   * Restituisce null se il turno non tocca quel momento, { res: 'ok' } se ci sta, altrimenti
   * { res: 'troppi' | 'fuori squadra', t, team } (team = le fasce di quel momento).
   */
  function teamFit(ctx, cand, list) {
    const e = ctx.byId.get(cand.employeeId);
    if (!e || isTrainee(e, cand.day) || cand.aff) return null;
    const bySlot = new Map();
    for (const r of ctx.coverage) {
      if (!r.exact || !reqMin(r, cand.day)) continue; // solo le squadre di quel giorno (con orari diversi ci sono copie per giorno)
      const t = teamSlot(r);
      if (!(cand.start <= t && cand.end >= t + SLOT)) continue;
      if (!bySlot.has(t)) bySlot.set(t, []);
      bySlot.get(t).push(r);
    }
    let ok = null;
    for (const [t, team] of bySlot) {
      const r = team.find((x) => countsFor(ctx, cand, x));
      if (!r) {
        // squadre a orari diversi (cucina apre alle 7:00, McCafé alle 7:15; Sala chiude alle 0:15, cucina alle 0:30):
        // chi fa parte di una squadra che apre prima (o chiude dopo) ed è ancora nella sua fascia va bene anche qui
        const kind = team[0].exact;
        const other = ctx.coverage.some((x) => x.exact === kind && reqMin(x, cand.day) && (kind === 'start' ? teamSlot(x) < t : teamSlot(x) > t) &&
          x.start <= t && x.end >= t + SLOT && countsFor(ctx, cand, x));
        if (other) continue;
        return { res: 'fuori squadra', t, team };
      }
      const c = list.filter((x) => x !== cand && x.day === cand.day && x.start <= t && x.end >= t + SLOT && countsFor(ctx, x, r)).length;
      if (c + 1 > reqMin(r, cand.day)) return { res: 'troppi', t, team };
      ok = { res: 'ok' };
    }
    return ok;
  }
  /** Per il generatore: null, 'ok' o il motivo. */
  const closingFit = (ctx, cand, list) => { const f = teamFit(ctx, cand, list); return f ? f.res : null; };
  function coverageMin(ctx, day, req) {
    let min = Infinity;
    for (let m = req.start; m < covEnd(ctx.cfg, req); m += SLOT) min = Math.min(min, countAt(ctx, day, m, req));
    return min === Infinity ? 0 : min;
  }
  function ruleCoverage(ctx) {
    const out = [];
    for (const d of ctx.days) for (const req of ctx.coverage) {
      if (!reqMin(req, d) || req.vlh) continue; // le posizioni VLH hanno il loro riepilogo (ruleVlh)
      let runStart = null, runMin = Infinity;
      const flush = (end) => {
        if (runStart === null) return;
        const who = req.station ? `${req.opening ? 'formati apertura' : req.closing ? 'formati chiusura' : 'crew'} ${STATIONS[req.station].label}` : 'crew';
        const p = parts(d);
        out.push(V('COVERAGE', req.soft ? 'WARNING' : 'ERROR', `${req.soft ? 'Consiglio · ' : ''}${DOW_LONG[dow(d)]} ${p.d}/${p.m} · ${req.name}: ${runMin}/${reqMin(req, d)} ${who} dalle ${fmtTime(runStart)} alle ${fmtTime(end)}`, null, d));
        runStart = null; runMin = Infinity;
      };
      const endC = covEnd(ctx.cfg, req);
      for (let m = req.start; m < endC; m += SLOT) {
        const c = countAt(ctx, d, m, req);
        if (c < reqMin(req, d)) { if (runStart === null) runStart = m; runMin = Math.min(runMin, c); }
        else flush(m);
      }
      flush(endC);
    }
    return out;
  }

  /**
   * VLH: per ogni giorno le ore in cui restano posizioni scoperte (avviso: le ore che mancano non si possono inventare)
   * e, se le Ore totali previste non bastano per tutte le posizioni, quante ne sono state tolte.
   */
  function ruleVlh(ctx) {
    const out = [];
    for (const [k, v] of Object.entries(ctx.vlh || {})) {
      const d = ctx.ws + +k, p = parts(d), day = `${DOW_LONG[dow(d)]} ${p.d}/${p.m}`;
      const holes = [];
      for (const [h, x] of Object.entries(v.hours)) {
        const miss = [];
        let tot = 0;
        for (const req of ctx.coverage) {
          if (!req.vlh || req.start !== x.from || req.end !== x.to) continue;
          const need = reqMin(req, d);
          if (!need) continue;
          let worst = 0;
          for (let m = req.start; m < covEnd(ctx.cfg, req); m += SLOT) worst = Math.max(worst, need - countAt(ctx, d, m, req));
          if (worst <= 0) continue;
          if (req.station) miss.push(`${worst} ${STATIONS[req.station] ? STATIONS[req.station].short || STATIONS[req.station].label : req.station}`);
          else tot = worst;
        }
        if (miss.length || tot) holes.push(`${fmtTime(x.from)}–${fmtTime(x.to)} (${miss.length ? miss.join(', ') : tot + ' crew'})`);
      }
      if (holes.length) out.push(V('VLH', 'WARNING', `${day} · VLH: posizioni scoperte ${holes.join(', ')}`, null, d));
      if (v.trimmed.length) out.push(V('VLH', 'WARNING', `${day} · VLH: servirebbero ${String(v.want).replace('.', ',')} ore ma le Ore totali sono ${v.budget}: tolte ${v.trimmed.length} posizioni nelle ore con meno clienti`, null, d));
    }
    return out;
  }

  /**
   * Le ore si distribuiscono su tutti i giorni lavorabili (6 su 7 con un riposo): si lavora ogni giorno
   * che non è riposo o ferie. Errore se le ore sono già complete ma su meno giorni, altrimenti avviso.
   */
  function ruleWorkDays(ctx) {
    const out = [];
    for (const e of ctx.employees) {
      const avail = ctx.days.filter((d) => isAvail(ctx, e, d));
      if (!avail.length || target(ctx, e) === 0) continue;
      const missing = avail.filter((d) => !shiftsOf(ctx, e.id, d).length);
      if (!missing.length) continue;
      // giorno vuoto con una richiesta accettata (es. "solo sera", impegno fisso): spazio ridotto, basta un avviso
      const done = worked(ctx, e.id) >= target(ctx, e) && missing.some((d) => !limitOf(ctx, e.id, d));
      out.push(V('WORK_DAYS', done ? 'ERROR' : 'WARNING',
        `${fullName(e)}: lavora ${avail.length - missing.length} giorni su ${avail.length}, senza turno ${missing.map(shortDate).join(', ')}${done ? ': le ore vanno distribuite su tutti i giorni' : ''}`,
        e.id, missing[0]));
    }
    return out;
  }

  /** Formati presenti nella stessa postazione in un quarto d'ora (per la Sala valgono anche le hospitality). */
  function seniorsAt(ctx, day, minute, station, list) {
    return list.filter((x) => {
      const e = ctx.byId.get(x.employeeId);
      if (!e || x.aff || isTrainee(e, day) || x.day !== day || x.start > minute || x.end < minute + SLOT) return false;
      return x.station === station || (station === 'SERVIZIO' && x.station === 'HOSPITALITY') || (station === 'HOSPITALITY' && x.station === 'SERVIZIO');
    }).length;
  }
  /**
   * Momenti di apertura/chiusura in cui un turno in formazione resterebbe senza un formato accanto nella stessa postazione.
   * Per la chiusura si controlla fino alla chiusura vera (21:30), compresi gli ultimi minuti: chi è in formazione
   * non chiude mai da solo/a, in nessuna postazione (neanche in front, dove alla chiusura non resta nessun formato).
   */
  function unaccompanied(ctx, s, list) {
    const e = ctx.byId.get(s.employeeId);
    if (!e || !isTrainee(e, s.day)) return null;
    for (const r of ctx.coverage) {
      if (!r.station || !(r.opening || r.closing) || !reqMin(r, s.day)) continue;
      const end = r.closing ? r.end : covEnd(ctx.cfg, r);
      for (let t = Math.max(s.start, r.start); t < Math.min(s.end, end); t += SLOT) {
        if (!seniorsAt(ctx, s.day, t, s.station, list)) return { req: r, t };
      }
    }
    return null;
  }
  /**
   * Picchi di pranzo e cena e presenze per postazione: serve a dividere le persone di una postazione tra pranzo e cena
   * (es. due persone di Sala: una a pranzo e una a cena), così nessuna postazione resta scoperta in un rush.
   */
  const PEAK_STATIONS = CREW_STATIONS; // le postazioni attive del locale
  const peaksOf = (cfg) => [cfg.lunchPeak || [750, 840], cfg.dinnerPeak || [1140, 1230]];
  const overlap = (a, b, p) => Math.max(0, Math.min(b, p[1]) - Math.max(a, p[0]));
  const inPeak = (a, b, p) => overlap(a, b, p) >= (p[1] - p[0]) / 2;
  const peakStation = (st) => (st === 'HOSPITALITY' ? 'SERVIZIO' : st);
  const peakCount = (list, day, st, p, except = null) => list.filter((x) => x !== except && x.day === day && !x.doppio && peakStation(x.station) === st && inPeak(x.start, x.end, p)).length;
  function ruleRequests(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      if (fitsLimit(ctx, s)) continue;
      const e = ctx.byId.get(s.employeeId), l = limitOf(ctx, s.employeeId, s.day);
      if (!e) continue;
      out.push(V('REQUEST', 'ERROR', `${fullName(e)}: richiesta accettata per il ${shortDate(s.day)} (${l.label}), ma ha il turno ${fmtTime(s.start)}–${fmtTime(s.end)}`, e.id, s.day));
    }
    return out;
  }
  /**
   * Quante persone al McCafé al massimo nello stesso momento: 2 il sabato e la domenica dall'apertura fino a prima
   * del rush del pranzo (cfg.mcMaxFino, di default le 12:00), 1 in tutti gli altri momenti.
   */
  // limite di persone al McCafé (impostazioni dello store): di base 1, 2 nei giorni indicati prima di pranzo; si può spegnere
  const mcCafeMax = (cfg, d, m) => (cfg.mcCapOn === false ? 99 : (cfg.mcEarlyDays || [5, 6, 7]).includes(dow(d)) && m < (cfg.mcMaxFino ?? 720) ? (cfg.mcMaxEarly ?? 2) : (cfg.mcMax ?? 1));
  /** Persone al McCafé che contano per il limite: al cambio turno (chi esce entro 30 minuti e chi è appena entrato) si conta una persona sola. */
  function mcCafeLoad(list, d, m, extra = null, except = null) {
    const xs = list.filter((x) => x !== except && x.day === d && x.station === 'MCCAFE' && x.start <= m && x.end > m);
    if (extra && extra.start <= m && extra.end > m) xs.push(extra);
    const leaving = xs.filter((x) => x.end - m <= 30), arriving = xs.filter((x) => m - x.start < 30 && x.end - m > 30);
    return xs.length - Math.min(leaving.length, arriving.length);
  }
  /** Tra from e to il McCafé avrebbe più persone del necessario? */
  function mcTooMany(cfg, list, d, from, to, extra = null, except = null) {
    for (let m = Math.floor(from / 15) * 15; m < to; m += 15) if (mcCafeLoad(list, d, m, extra, except) > mcCafeMax(cfg, d, m)) return true;
    return false;
  }
  /**
   * Turni brevi (meno di 3 ore) di crew e hospitality: solo dentro i rush, con orari puliti (es. 13:00–15:00, 18:30–20:30,
   * 19:00–21:00). Vietati quelli che spezzano la giornata fuori dai picchi (es. 14:00–16:00, 15:00–17:00, 18:00–20:00).
   * Fanno eccezione l'apertura e gli orari fissi. Finestre: pranzo 11:30–15:00, cena 18:30–chiusura (modificabili).
   */
  /**
   * Turno del pranzo che esce prima della fine del rush: entra tra le 10:00 e le 13:00 ed esce prima delle 15:00
   * (es. 12:00–14:00). Il rush del pranzo va coperto fino alla fine: chi fa il pranzo resta almeno fino alle 14:15.
   * Non riguarda chi apre né i turni della mattina. Orari modificabili (lunchShiftFrom, lunchShiftTo, lunchRushEnd).
   */
  /**
   * Turno che esce durante il rush della cena (dopo l'inizio del picco, 19:00, e prima delle 21:00): es. 16–20, 17–20,
   * 18:45–20:45. A cena si resta fino alla fine del rush. Orari modificabili (dinnerRushEnd).
   */
  const leavesDinnerRush = (cfg, s) => cfg.dinnerRushRule !== false && s.start > dayHours(cfg, s.day).open &&
    s.end > (cfg.dinnerPeak || [1140, 1230])[0] && s.end < (cfg.dinnerRushEnd ?? 1260); // nessuno esce tra le 19 e le 21 (es. 16–20, 17–20)
  const leavesLunchRush = (cfg, s) => cfg.lunchRushRule !== false && s.start >= (cfg.lunchShiftFrom ?? 600) &&
    s.start < (cfg.lunchShiftTo ?? 780) && s.end < (cfg.lunchRushEnd ?? 855);
  /**
   * Orari "puliti" dei turni messi dal generatore: inizio e fine all'ora intera (es. 13–16, 19–21).
   * La mezz'ora va bene solo legata all'orario del locale: chi apre può finire alla mezz'ora (7:30–12:30),
   * chi chiude può iniziare alla mezz'ora (17:30–21:30). Mai i quarti d'ora (18:45). Si spegne con roundTimes = false.
   */
  function roundTimeOk(cfg, s, quarter = false) {
    if (cfg.roundTimes === false) return true;
    // giro "non tutti insieme": durante i rush (pranzo 11:30–15:30, cena dalle 17:30) vanno bene anche i quarti d'ora
    if (quarter) { const q = (t) => t % 15 === 0 && ((t >= 690 && t <= 930) || t >= Math.min(1050, cfg.dinnerPreStart ?? 1050)); if (q(s.start) && q(s.end)) return true; }
    const h = dayHours(cfg, s.day), opens = s.start <= h.open, closes = s.end >= h.close;
    const ok = (t, half) => t % 60 === 0 || (half && t % 30 === 0);
    // anticipo sul picco: si può entrare alle 12:30 e alle 18:30 (es. 12:30–15:00, 18:30–21:00),
    // così si arriva prima del picco invece che a picco iniziato
    const prepHalf = (cfg.peakPrep ?? 30) > 0 && (cfg.prepStarts || [750, 1050, 1110]).includes(s.start); // 12:30, 17:30 e 18:30
    const halfEnd = (cfg.halfEnds || [870]).includes(s.end); // a pranzo si può uscire alle 14:30 (a cena no)
    return (opens || ok(s.start, closes || prepHalf)) && (closes || ok(s.end, opens || halfEnd));
  }
  /**
   * Doppi: solo pranzo + cena. Chi fa il doppio entra per il rush del pranzo e rientra per il rush della cena:
   * un turno copre il picco del pranzo (12:30–14:00, entrando dalle 10:30) e l'altro il picco della cena (19:00–20:30, dalle 16:30).
   */
  const lunchShift = (cfg, s) => s.start >= (cfg.dblLunchFrom ?? 630) && s.start <= (cfg.lunchPeak || [750, 840])[0] && s.end >= (cfg.lunchPeak || [750, 840])[1] && s.end <= (cfg.dblLunchTo ?? 960);
  const dinnerShift = (cfg, s) => s.start >= (cfg.dblDinnerFrom ?? cfg.dinnerPreStart ?? 990) && s.start <= (cfg.dinnerPeak || [1140, 1230])[0] && s.end >= (cfg.dinnerPeak || [1140, 1230])[1];
  const doublePairOk = (cfg, a, b) => cfg.doubleRushRule === false || (lunchShift(cfg, a) && dinnerShift(cfg, b)) || (dinnerShift(cfg, a) && lunchShift(cfg, b));
  function shortOffPeak(cfg, s) {
    if (cfg.shortRule === false || s.end - s.start >= (cfg.shortMin ?? 180) || s.start <= dayHours(cfg, s.day).open) return false;
    const [l0, l1] = cfg.shortLunch || [690, 900], [d0, d1] = cfg.shortDinner || [1110, dayHours(cfg, s.day).close];
    return !((s.start >= l0 && s.end <= l1) || (s.start >= d0 && s.end <= d1));
  }
  function ruleDinnerRush(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      const e = ctx.byId.get(s.employeeId);
      if (!e || e.fixedShift || !leavesDinnerRush(ctx.cfg, s)) continue;
      out.push(V('DINNER_RUSH', 'WARNING', `${fullName(e)} · ${shortDate(s.day)}: ${fmtTime(s.start)}–${fmtTime(s.end)} esce prima della fine del rush della cena (${fmtTime(ctx.cfg.dinnerRushEnd ?? 1260)})`, e.id, s.day));
    }
    return out;
  }
  function ruleLunchRush(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      if (s.day < ctx.ws || s.day > ctx.ws + 6 || !leavesLunchRush(ctx.cfg, s)) continue;
      const e = ctx.byId.get(s.employeeId);
      if (!e || e.fixedShift) continue;
      const p = parts(s.day);
      out.push(V('LUNCH_RUSH', 'WARNING', `${fullName(e)} · ${DOW_LONG[dow(s.day)]} ${p.d}/${p.m}: ${fmtTime(s.start)}–${fmtTime(s.end)} esce prima della fine del rush del pranzo (${fmtTime(ctx.cfg.lunchRushEnd ?? 855)})`, e.id, s.day));
    }
    return out;
  }
  function ruleShortOffPeak(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      const e = ctx.byId.get(s.employeeId);
      if (!e || e.fixedShift || !shortOffPeak(ctx.cfg, s)) continue;
      const p = parts(s.day);
      out.push(V('SHORT_OFFPEAK', 'ERROR', `${fullName(e)} · ${DOW_LONG[dow(s.day)]} ${p.d}/${p.m}: turno breve ${fmtTime(s.start)}–${fmtTime(s.end)} fuori dai rush (i turni sotto le 3 ore vanno dentro il pranzo 11:30–15:00 o la cena dalle 18:30)`, e.id, s.day));
    }
    return out;
  }
  function ruleMcCafeMax(ctx) {
    const out = [];
    for (const d of ctx.days) {
      for (let m = 0; m < 1800; m += 15) {
        const n = mcCafeLoad(ctx.shifts, d, m), max = mcCafeMax(ctx.cfg, d, m);
        if (n > max) {
          const p = parts(d);
          out.push(V('MCCAFE_MAX', 'WARNING', `${DOW_LONG[dow(d)]} ${p.d}/${p.m} · McCafé: alle ${fmtTime(m)} ci sono ${n} persone, ne basta${max > 1 ? 'no' : ''} ${max}${max > 1 ? '' : ' (2 solo da venerdì a domenica prima del pranzo)'}`, null, d));
          break;
        }
      }
    }
    return out;
  }
  function ruleRushSplit(ctx) {
    const out = [];
    const [L, D] = peaksOf(ctx.cfg);
    for (const d of ctx.days) for (const st of PEAK_STATIONS) {
      const l = peakCount(ctx.shifts, d, st, L), n = peakCount(ctx.shifts, d, st, D);
      if ((l === 0 && n >= 2) || (n === 0 && l >= 2)) {
        const p = parts(d), label = st === 'SERVIZIO' ? 'Sala' : STATIONS[st].label;
        out.push(V('RUSH_SPLIT', 'WARNING', `${DOW_LONG[dow(d)]} ${p.d}/${p.m} · ${label}: ${l === 0 ? `a pranzo nessuno, a cena ${n}` : `a cena nessuno, a pranzo ${l}`}: meglio dividerli tra pranzo e cena`, null, d));
      }
    }
    return out;
  }
  function ruleTrainee(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      const u = unaccompanied(ctx, s, ctx.shifts);
      if (u) {
        const e = ctx.byId.get(s.employeeId);
        out.push(V('TRAINEE', 'ERROR', `${fullName(e)} è in formazione: il ${shortDate(s.day)} alle ${fmtTime(u.t)} (${u.req.name}) è da solo/a in ${STATIONS[s.station].label}, deve essere affiancato/a da un formato`, e.id, s.day));
      }
    }
    return out;
  }

  /**
   * Formazione: ogni affiancamento deve avere accanto un formato nella stessa postazione (all'apertura o alla chiusura);
   * avviso se in settimana ci sono meno affiancamenti di quelli previsti dal piano.
   */
  function ruleAffiancamenti(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      if (!s.aff || s.day < ctx.ws || s.day > ctx.ws + 6) continue;
      const p = (ctx.formazioni || []).find((x) => x.id === s.aff) || { tipo: s.end >= dayHours(ctx.cfg, s.day).close ? 'CHIUSURA' : 'APERTURA', station: s.station };
      const e = ctx.byId.get(s.employeeId);
      if (!e) continue;
      const t = p.tipo === 'CHIUSURA' ? s.end - SLOT : s.start;
      if (!seniorsAt(ctx, s.day, t, s.station, ctx.shifts)) out.push(V('AFF', 'ERROR', `${fullName(e)} è in affiancamento (${affLabel(p)}) il ${shortDate(s.day)} ma alle ${fmtTime(p.tipo === 'CHIUSURA' ? s.end : s.start)} non c'è nessun formato in ${STATIONS[s.station].label}`, e.id, s.day));
    }
    for (const p of ctx.formazioni || []) {
      const e = ctx.byId.get(p.empId), want = Math.min(p.perSettimana || p.volte || 1, p.left);
      const got = ctx.shifts.filter((x) => x.aff === p.id && x.day >= ctx.ws && x.day <= ctx.ws + 6).length;
      if (e && got < want) out.push(V('AFF', 'WARNING', `${fullName(e)} · formazione in ${affLabel(p)}: ${got} affiancamenti su ${want} previsti questa settimana (fatti finora ${p.volte - p.left} su ${p.volte})`, e.id, null));
    }
    return out;
  }

  /** In apertura e alla chiusura ci sono esattamente i previsti per postazione (chi è in formazione può esserci in più). */
  function ruleClosingTeam(ctx) {
    const out = [];
    const exact = ctx.coverage.filter((r) => r.exact);
    if (!exact.length) return out;
    const label = (r) => r.name.replace(/^(Chiusura|Apertura) /, '');
    for (const d of ctx.days) {
      for (const r of exact) {
        const t = teamSlot(r), need = reqMin(r, d);
        if (!need) continue; // squadra di un altro giorno (copia per un giorno con orario diverso)
        const c = countAt(ctx, d, t, r);
        const when = r.exact === 'start' ? `alle ${fmtTime(r.start)} ci sono` : `alle ${fmtTime(r.end)} restano`;
        if (c > need) out.push(V('CLOSING_TEAM', 'ERROR', `${DOW_LONG[dow(d)]} ${shortDate(d).split(' ')[1]} · ${r.name}: ${when} ${c} persone, previste ${need}`, null, d));
      }
      for (const s of ctx.shifts) {
        if (s.day !== d) continue;
        const f = teamFit(ctx, s, ctx.shifts);
        if (!f || f.res !== 'fuori squadra') continue;
        const e = ctx.byId.get(s.employeeId);
        const opening = f.team[0].exact === 'start';
        const st = s.station === 'HOSPITALITY' ? 'SERVIZIO' : s.station;
        const own = f.team.find((r) => r.station === st);
        if (own && own.closing && !canClose(ctx, e, st)) {
          out.push(V('CLOSING_TEAM', 'ERROR', `${fullName(e)} chiude in ${STATIONS[st].label} ma non è segnato/a per quella chiusura (sezione Aperture e chiusure)`, e.id, d));
        } else if (own && own.opening && !(e.openings || []).includes(st)) {
          out.push(V('CLOSING_TEAM', 'ERROR', `${fullName(e)} apre in ${STATIONS[st].label} ma non è segnato/a per quell'apertura (sezione Aperture e chiusure)`, e.id, d));
        } else if (opening) {
          out.push(V('CLOSING_TEAM', 'ERROR', `${fullName(e)} inizia alle ${fmtTime(s.start)} in ${STATIONS[s.station].label}: in apertura ci sono solo ${f.team.map(label).join(' e ')}`, e.id, d));
        } else {
          out.push(V('CLOSING_TEAM', 'ERROR', `${fullName(e)} resta fino alle ${fmtTime(s.end)} in ${STATIONS[s.station].label}: alla chiusura restano solo ${f.team.map(label).join(', ')}`, e.id, d));
        }
      }
    }
    return out;
  }

  /** Niente turni prima della data di inizio (assunzione). */
  /** Chiusura parziale (sezione Eventi): niente turni negli orari in cui il locale è chiuso. */
  function ruleClosedHours(ctx) {
    const out = [];
    for (const x of ctx.shifts) {
      const c = ctx.closures && ctx.closures.get(x.day), e = ctx.byId.get(x.employeeId);
      if (c && !c.full && e && x.start < c.to && x.end > c.from)
        out.push(V('CLOSED', 'ERROR', `${fullName(e)} ha un turno il ${shortDate(x.day)} dalle ${fmtTime(x.start)} alle ${fmtTime(x.end)}, ma il locale è chiuso dalle ${fmtTime(c.from)} alle ${fmtTime(c.to)} (${c.name || 'chiusura'})`, e.id, x.day));
    }
    return out;
  }

  function ruleStartDate(ctx) {
    const out = [];
    for (const x of ctx.shifts) {
      const e = ctx.byId.get(x.employeeId);
      if (e && !started(e, x.day)) out.push(V('START_DATE', 'ERROR', e.endDate != null && x.day > e.endDate
        ? `${fullName(e)} ha finito di lavorare il ${shortDate(e.endDate)}: non può avere turni il ${shortDate(x.day)}`
        : `${fullName(e)} entra il ${shortDate(e.startDate)}: non può avere turni il ${shortDate(x.day)}`, e.id, x.day));
    }
    return out;
  }

  /** Pomeriggio post-rush e turni lunghi: turni sfalsati che si agganciano ai rush, niente turni rigidi o ibridi. */
  function ruleAfternoon(ctx) {
    const out = [], cfg = ctx.cfg, a = cfg.afternoonStart ?? 870, b = cfg.afternoonEnd ?? 1140;
    for (const x of ctx.shifts) {
      const e = ctx.byId.get(x.employeeId);
      if (!e || e.fixedShift || isDouble(x)) continue;
      const t = `${fmtTime(x.start)}–${fmtTime(x.end)} il ${shortDate(x.day)}`;
      if (isRigidAfternoon(cfg, x)) out.push(V('AFTERNOON', 'WARNING', `${fullName(e)}: ${t} sta quasi tutto nel post-rush (${fmtTime(a)}–${fmtTime(b)}): meglio sfalsare, es. 13:00–17:00 e 17:00–21:00`, e.id, x.day));
      else if (e.type === 'CREW' && isHybridAfternoon(cfg, x)) out.push(V('AFTERNOON', 'WARNING', `${fullName(e)}: ${t} è un turno ibrido (entra nel post-rush e arriva alla sera): meglio uno che arriva dal pranzo (es. 13:00–17:00) e uno che entra per la cena dalle ${fmtTime(cfg.dinnerPreStart ?? 990)} (es. 17:00–21:00)`, e.id, x.day));
      else if (e.type === 'CREW' && isLongWithoutRush(cfg, x)) out.push(V('AFTERNOON', 'WARNING', `${fullName(e)}: ${t} è un turno lungo che non copre un rush: i turni oltre ${fmtDur(cfg.crewMaxWeekday ?? 240)} devono comprendere il picco del pranzo o della cena (più preparazione o recupero)`, e.id, x.day));
    }
    return out;
  }

  /**
   * Turni lunghi da lunedì a giovedì concessi a una persona: di norma weekdayLongPerWeek; di più se senza non ci stanno
   * le ore di contratto (es. settimana con chiusure e riposo spostato sui giorni chiusi): le ore di contratto vanno fatte.
   */
  function longLimitOf(ctx, e) {
    const cfg = ctx.cfg, base = cfg.weekdayLongPerWeek ?? 1, norm = cfg.crewMaxWeekday ?? 240, gain = cfg.crewMax - norm;
    if (e.type !== 'CREW') return base;
    const days = ctx.days.filter((d) => isAvail(ctx, e, d)), wd = days.filter((d) => !isWeekend(d)).length, we = days.length - wd;
    const need = target(ctx, e) - (we * cfg.crewMax + wd * norm + Math.min(base, wd) * gain);
    return need > 0 && gain > 0 ? Math.min(wd, base + Math.ceil(need / gain)) : base;
  }
  /** Turni lunghi (oltre le 4h) da lunedì a giovedì: a rotazione, al massimo N a testa a settimana. */
  function ruleLongShifts(ctx) {
    const out = [];
    for (const e of ctx.employees) {
      if (e.fixedShift) continue;
      const lim = longLimitOf(ctx, e);
      const long = ctx.shifts.filter((x) => x.employeeId === e.id && isLongWeekday(ctx.cfg, e, x));
      if (long.length > lim) out.push(V('LONG_SHIFTS', 'WARNING', `${fullName(e)} fa ${long.length} turni lunghi (oltre ${fmtDur(ctx.cfg.crewMaxWeekday ?? 240)}) da lunedì a giovedì (${long.map((x) => shortDate(x.day)).join(', ')}): a rotazione al massimo ${lim} a testa`, e.id, long[long.length - 1].day));
    }
    return out;
  }

  /** Da venerdì a domenica sono tutti a disposizione: niente riposi fissi nel weekend (salvo orari fissi). */
  function ruleWeekendRest(ctx) {
    const out = [];
    for (const e of ctx.employees) {
      // riposo spostato solo per questa settimana (a mano, o sui giorni di chiusura del locale): non è il riposo fisso
      if (e.fixedShift || e.restMoved) continue;
      const bad = e.restDays.filter((x) => x >= 5);
      if (bad.length) out.push(V('WEEKEND_REST', 'WARNING', `${fullName(e)} ha il riposo fisso di ${bad.map((x) => DOW_LONG[x]).join(' e ')}: da venerdì a domenica sono tutti a disposizione, sposta il riposo in settimana (Personale)`, e.id));
    }
    return out;
  }

  /** Chi ha un orario fisso deve fare sempre quello. */
  function ruleFixedShift(ctx) {
    const out = [];
    for (const s of ctx.shifts) {
      const e = ctx.byId.get(s.employeeId);
      if (e && e.fixedShift && (s.start !== e.fixedShift.start || s.end !== e.fixedShift.end)) {
        out.push(V('FIXED_SHIFT', 'WARNING', `${fullName(e)} ha l'orario fisso ${fmtTime(e.fixedShift.start)}–${fmtTime(e.fixedShift.end)}, ma il ${shortDate(s.day)} fa ${fmtTime(s.start)}–${fmtTime(s.end)}`, e.id, s.day));
      }
    }
    return out;
  }

  /** Doppi fatti rispetto a quelli previsti nella sezione Doppi. */
  function ruleDoubles(ctx) {
    const out = [];
    for (const e of ctx.employees) {
      const days = ctx.days.filter((d) => shiftsOf(ctx, e.id, d).some(isDouble));
      const planned = e.doubleDays || 0;
      if (days.length > planned) {
        out.push(V('DOUBLES', 'WARNING', `${fullName(e)} fa il doppio ${days.length} ${days.length === 1 ? 'giorno' : 'giorni'} (${days.map(shortDate).join(', ')}), previsti ${planned} nella sezione Doppi`, e.id, days[days.length - 1]));
      } else if (days.length < planned) {
        out.push(V('DOUBLES', 'WARNING', `${fullName(e)}: previsti ${planned} doppi, ne fa ${days.length}`, e.id));
      }
      for (const d of days) {
        const l = shiftsOf(ctx, e.id, d), dbl = l.find(isDouble), main = l.find((s) => !isDouble(s));
        if (dbl && main && !doublePairOk(ctx.cfg, main, dbl)) out.push(V('DOUBLES', 'WARNING', `${fullName(e)} · ${shortDate(d)}: il doppio va fatto pranzo + cena (${fmtTime(main.start)}–${fmtTime(main.end)} e ${fmtTime(dbl.start)}–${fmtTime(dbl.end)})`, e.id, d));
      }
    }
    return out;
  }

  /** Quanto manca alle coperture in un giorno (persone × quarti d'ora sotto il minimo). */
  function deficitOf(ctx, list, d, from = -Infinity, to = Infinity) {
    let n = 0;
    const dayList = list.filter((s) => s.day === d); // solo i turni di quel giorno: stesso risultato, molto più veloce
    for (const r of ctx.coverage) {
      const need = reqMin(r, d);
      if (!need || r.end <= from || r.start >= to) continue;
      for (let t = Math.max(r.start, from === -Infinity ? r.start : r.start + Math.ceil((from - r.start) / SLOT) * SLOT); t < r.end && t < to; t += SLOT) {
        const c = countAt(ctx, d, t, r, dayList); if (c < need) n += need - c;
      }
    }
    return n;
  }

  /** Troppe persone che entrano o escono allo stesso orario (apertura e chiusura escluse): il cambio turno diventa un buco. */
  function ruleSameTime(ctx) {
    const out = [], max = ctx.cfg.sameTimeMax ?? 2;
    if (!(max > 0)) return out;
    for (const d of ctx.days) {
      const { open, close } = dayHours(ctx.cfg, d);
      const dl = ctx.shifts.filter((s) => s.day === d && !isDouble(s));
      for (const [k, verb] of [['start', 'entrano'], ['end', 'escono']]) {
        const by = new Map();
        // esclusi apertura e chiusura, e l'uscita alla fine del rush della cena (21:00: è lì che si deve uscire)
        for (const s of dl) if (s[k] > open && s[k] < close && !(k === 'end' && s[k] === (ctx.cfg.dinnerRushEnd ?? 1260))) by.set(s[k], (by.get(s[k]) || 0) + 1);
        for (const [t, n] of by) if (n > max + 1) out.push(V('SAME_TIME', 'WARNING', `${DOW_LONG[dow(d)]} ${shortDate(d).split(' ')[1]}: ${n} persone ${verb} insieme alle ${fmtTime(t)}`, null, d));
      }
    }
    return out;
  }
  function validate(ctx) {
    const all = [ruleSameTime, ruleDinnerRush, ruleCoverage, ruleVlh, ruleLunchRush, ruleAffiancamenti, ruleRestAndAbsence, ruleDaily, ruleRest, ruleWeekly, ruleTraining, ruleFixedShift, ruleDoubles, ruleWorkDays, ruleTrainee, ruleClosingTeam, ruleWeekendRest, ruleLongShifts, ruleAfternoon, ruleStartDate, ruleRushSplit, ruleMcCafeMax, ruleShortOffPeak, ruleRequests, ruleClosedHours].flatMap((r) => r(ctx));
    const sevOrder = { ERROR: 0, WARNING: 1 };
    return all.sort((a, b) => sevOrder[a.sev] - sevOrder[b.sev] || (a.day ?? -1e9) - (b.day ?? -1e9));
  }

  /**
   * Proposta per una richiesta del personale: come se fosse accettata, ricalcola solo il giorno di quella persona
   * tenendo i turni degli altri (se la settimana è vuota la genera tutta). Non cambia niente nei dati.
   * Restituisce { proposal, current, currentOk }.
   */
  function proposeFor(state, q) {
    const ws = mondayOf(q.day);
    const others = (state.requests || []).filter((x) => x.id !== q.id);
    const st2 = { ...state, requests: [...others, { ...q, status: 'accettata' }], shifts: state.shifts.filter((x) => !(x.employeeId === q.employeeId && x.day === q.day)) };
    const ctx = makeCtx(st2, ws);
    const r = generate(ctx, { seed: 7 });
    const proposal = r.added.find((x) => x.employeeId === q.employeeId && x.day === q.day && !x.doppio) || null;
    const current = state.shifts.filter((x) => x.employeeId === q.employeeId && x.day === q.day);
    return { proposal, current, currentOk: current.every((x) => fitsLimit(ctx, x)) };
  }

  /**
   * Cambio turno per una richiesta in una settimana già pianificata: la persona prende il turno (compatibile) di un collega
   * e il collega prende il suo, così il locale resta coperto. Prova tutti i colleghi dello stesso ruolo che quel giorno
   * lavorano e sceglie lo scambio con meno problemi (tutte le regole: postazioni, aperture/chiusure, stacchi, ore).
   * Restituisce null se non serve o non è possibile, altrimenti fino a 3 scambi { partner, mine, theirs, from, with, news } ordinati
   * dal migliore: mine = turno che prende la persona, theirs = turno che prende il collega, news = problemi nuovi che crea.
   */
  function proposeSwap(state, q) {
    const ws = mondayOf(q.day);
    const st2 = { ...state, requests: [...(state.requests || []).filter((x) => x.id !== q.id), { ...q, status: 'accettata' }] };
    const ctx0 = makeCtx(st2, ws);
    const a = ctx0.shifts.find((x) => x.employeeId === q.employeeId && x.day === q.day && !x.doppio);
    if (!a || fitsLimit(ctx0, a)) return null;
    const me = ctx0.byId.get(q.employeeId);
    // controlla la settimana e anche la successiva (stacchi tra domenica e lunedì)
    const check = (list) => [...validate(makeCtx({ ...st2, shifts: list }, ws)), ...validate(makeCtx({ ...st2, shifts: list }, ws + 7)).filter((v) => v.rule === 'REST_11H' || v.rule === 'REST_36H')];
    const baseMsgs = new Set(check(state.shifts).map((v) => v.msg));
    const opts = [];
    for (const b of ctx0.shifts) {
      if (b === a || b.day !== q.day || b.doppio || b.employeeId === q.employeeId) continue;
      const other = ctx0.byId.get(b.employeeId);
      if (!other || other.type !== me.type || other.fixedShift) continue;
      if (!fitsLimit(ctx0, { ...b, employeeId: me.id }) || !fitsLimit(ctx0, { ...a, employeeId: other.id })) continue;
      // niente scambi che finiscono sopra un altro turno (es. un doppio) della stessa giornata
      const clash = (x, id, skip) => ctx0.shifts.some((y) => y !== skip && y.employeeId === id && y.day === q.day && y.start < x.end && x.start < y.end);
      if (clash(b, me.id, a) || clash(a, other.id, b)) continue;
      // postazione: se la persona non è formata in quella del turno che prende, prova le sue (non per apertura/chiusura)
      const team = (x) => x.start <= dayHours(ctx0.cfg, x.day).open || x.end >= dayHours(ctx0.cfg, x.day).close;
      // solo postazioni in cui la persona è formata (per aperture e chiusure: formata per aprire / chiudere quella postazione)
      const trained = (e, x, st) => {
        if (x.start <= dayHours(ctx0.cfg, x.day).open) return (e.openings || []).includes(st) && autoOpenOk(e, st);
        if (x.end >= dayHours(ctx0.cfg, x.day).close) return canClose(ctx0, e, st);
        if (st === 'HOSPITALITY') return e.type === 'HOSPITALITY';
        if (st === 'SERVIZIO' && e.type === 'HOSPITALITY') return true;
        return e.trainings.includes(st) || (e.type === 'CREW' && !e.trainings.length);
      };
      const stOpts = (x, e) => (team(x) || e.type === 'HOSPITALITY' ? [x.station] : [x.station, ...e.trainings.filter((t) => t !== x.station)]).filter((st) => trained(e, x, st));
      let bestHere = null;
      for (const sm of stOpts(b, me)) for (const sp of stOpts(a, other)) {
        const mine = { ...b, employeeId: me.id, station: sm }, theirs = { ...a, employeeId: other.id, station: sp };
        const list = state.shifts.map((x) => (x === a ? theirs : x === b ? mine : x));
        const news = check(list).filter((v) => !baseMsgs.has(v.msg));
        const nErr = news.filter((v) => v.sev === 'ERROR').length;
        const key = nErr * 100 + (news.length - nErr) * 3 + Math.abs(dur(a) - dur(b)) / 60 + (sm !== b.station) * 0.2 + (sp !== a.station) * 0.2;
        // solo scambi che non violano nessuna regola (stacchi 11h/36h, aperture e chiusure, ore, doppi…): al massimo avvisi
        if (nErr) continue;
        if (!bestHere || key < bestHere.key) bestHere = { key, partner: other.id, mine, theirs, from: a, with: b, news: news.map((v) => ({ sev: v.sev, msg: v.msg })) };
      }
      if (bestHere) opts.push(bestHere);
    }
    opts.sort((x, y) => x.key - y.key);
    return opts.length ? opts.slice(0, 3) : null;
  }

  // ---------- generatore ----------
  /**
   * 0. Orari fissi (es. 9:00–12:30 tutti i giorni lavorativi).
   * 1. Coperture, un quarto d'ora alla volta, partendo dai giorni più difficili (più richiesta,
   *    meno persone libere). Per ogni momento scoperto aggiunge il turno che chiude più buchi;
   *    se nessuno è libero usa un doppio di chi lo fa (sezione Doppi).
   * 2. Riempimento delle ore di contratto nei giorni ancora vuoti (tutti i giorni lavorativi).
   * 3. Doppi rimasti: nei rush, preferendo sabato e domenica.
   * 4. Rifinitura: allunga turni generati per chiudere gli avanzi.
   * Mantiene i turni già presenti; resta dentro l'orario del locale.
   */
  function generate(ctx, opts = {}) {
    const cfg = ctx.cfg, shifts = ctx.shifts.slice(), added = [], notes = [];
    // orario del locale giorno per giorno (impostazioni dello store: anche 24h)
    const OP = (d) => dayHours(cfg, d).open, CL = (d) => dayHours(cfg, d).close;
    // chiusura parziale del locale (sezione Eventi): nessun turno in quegli orari
    const inClosure = (c) => { const x = ctx.closures && ctx.closures.get(c.day); return !!x && !x.full && c.start < x.to && c.end > x.from; };
    const D_MAX = cfg.doubleMax ?? 180, D_GAP = cfg.doubleGap ?? 120;
    const emps = ctx.employees;
    const flexible = emps.filter((e) => !e.fixedShift);
    const crew = flexible.filter((e) => e.type === 'CREW');
    const mainOf = (id) => shifts.filter((s) => s.employeeId === id && !isDouble(s));
    const remaining = (e) => target(ctx, e) - sumDur(mainOf(e.id));
    const doublesLeft = (e) => (e.doubleDays || 0) - shifts.filter((s) => s.employeeId === e.id && isDouble(s)).length;
    const dayMain = (id, d) => shifts.filter((s) => s.employeeId === id && s.day === d && !isDouble(s));
    const freeDayList = (e, exceptDay) => ctx.days.filter((d) => d !== exceptDay && isAvail(ctx, e, d) && !dayMain(e.id, d).length);
    const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
    const ceilDiv = (a, b) => Math.floor((a + b - 1) / b);
    const roundUp30 = (x) => Math.floor((x + 29) / 30) * 30;
    const dayLabel = (d) => { const p = parts(d); return `${DOW_LONG[dow(d)]} ${p.d}/${p.m}`; };

    const pairOk = (a, b) => absEnd(a) <= absStart(b) && absStart(b) - absEnd(a) >= requiredGap(a, b, cfg);
    function restOk(e, cand, replacing) {
      const all = [...ctx.prev.filter((s) => s.employeeId === e.id), ...(ctx.next || []).filter((s) => s.employeeId === e.id), ...shifts.filter((s) => s.employeeId === e.id && s !== replacing), cand]
        .sort((a, b) => absStart(a) - absStart(b));
      const i = all.indexOf(cand);
      // i doppi dello stesso giorno sono controllati a parte (pausa minima); qui gli stacchi tra giorni diversi
      let j = i - 1; while (j >= 0 && all[j].day === cand.day) { if (absEnd(all[j]) > absStart(cand)) return false; j--; }
      let k = i + 1; while (k < all.length && all[k].day === cand.day) { if (absEnd(cand) > absStart(all[k])) return false; k++; }
      return (j < 0 || pairOk(all[j], cand)) && (k >= all.length || pairOk(cand, all[k]));
    }
    /**
     * Ore che una persona può ancora fare nei giorni liberi: weekend fino a 5h, da lunedì a giovedì 4h
     * più i turni lunghi che le restano (a rotazione).
     */
    // ore di contratto obbligatorie: se con i turni corti in settimana non ci stanno (es. settimana con chiusure, riposo
    // spostato sui giorni chiusi), la persona può fare in settimana tutti i turni lunghi che le servono
    const longLimMap = new Map(), overMap = new Map();
    const freeDaysAll = (e) => ctx.days.filter((d) => isAvail(ctx, e, d));
    function longLim(e) {
      if (!longLimMap.has(e.id)) longLimMap.set(e.id, longLimitOf(ctx, e));
      return longLimMap.get(e.id);
    }
    /** Le ore di contratto sono più di quelle possibili nei giorni liberi (anche con tutti i turni lunghi). */
    function overTarget(e) {
      if (!overMap.has(e.id)) overMap.set(e.id, target(ctx, e) > freeDaysAll(e).reduce((t, d) => t + maxFor(cfg, e, d), 0));
      return overMap.get(e.id);
    }
    function capacity(e, days, cand) {
      if (e.type !== 'CREW') return days.reduce((t, d) => t + maxFor(cfg, e, d), 0);
      const norm = cfg.crewMaxWeekday ?? 240, lim = longLim(e);
      const used = shifts.filter((x) => x.employeeId === e.id && isLongWeekday(cfg, e, x)).length + (cand && isLongWeekday(cfg, e, cand) ? 1 : 0);
      const wd = days.filter((d) => !isWeekend(d)).length, we = days.length - wd;
      return we * cfg.crewMax + wd * norm + Math.min(Math.max(0, lim - used), wd) * (cfg.crewMax - norm);
    }
    /** Turno normale: uno al giorno, entro il massimo, e le ore rimaste devono poter coprire tutti gli altri giorni. */
    // niente turni che finiscono negli ultimi minuti prima della chiusura (es. 21:15): o si chiude alle 21:30 o si esce prima
    const lateEnd = (b, d) => b > CL(d) - (cfg.closeGrace ?? 30) && b < CL(d);
    /**
     * Giorni di lavoro alla settimana: al massimo cfg.maxGiorni, se il locale lo imposta. Di solito non serve: si lavora
     * in tutti i giorni senza riposo fisso (regola "Giorni lavorati"), quindi senza impostazione non limita nulla.
     */
    function tooManyDays(e, day) {
      if (e.fixedShift || dayMain(e.id, day).length) return false;
      return cfg.maxGiorni != null && ctx.days.filter((d) => d !== day && dayMain(e.id, d).length).length >= cfg.maxGiorni;
    }
    function canPlace(e, cand, replacing = null) {
      if (replacing && (replacing.aff || replacing.tut)) return false; // affiancamenti e formati accanto restano come sono
      if (!cand.doppio && tooManyDays(e, cand.day)) return false;
      if (!e.fixedShift && avoided(cand.start, cand.end)) return false; // orario da evitare (es. 13:00–18:00)
      if (!e.fixedShift && (leavesLunchRush(cfg, cand) || leavesDinnerRush(cfg, cand))) return false; // si resta fino alla fine del rush (pranzo 14:15, cena 21:00)
      if (!e.fixedShift && !cand.aff && !roundTimeOk(cfg, cand)) return false; // orari all'ora intera (13–16, non 13:30–16:30)
      // chi è in formazione non va in apertura o in chiusura da solo-generatore: solo con un piano di affiancamento (o a mano)
      if (!cand.aff && isTrainee(e, cand.day) && (cand.start <= OP(cand.day) || cand.end >= CL(cand.day))) return false;
      if (!isAvail(ctx, e, cand.day)) return false;
      if (!fitsLimit(ctx, cand)) return false; // richiesta del personale accettata (es. impegno la sera)
      if (inClosure(cand)) return false;
      if (lateEnd(cand.end, cand.day) && !e.fixedShift) return false;
      if (!e.fixedShift && shortOffPeak(cfg, cand)) return false; // turni brevi solo dentro i rush
      if (!e.fixedShift && !cand.doppio && isRigidAfternoon(cfg, cand)) return false; // pomeriggio: turni sfalsati, non rigidi
      if (!e.fixedShift && !cand.doppio && e.type === 'CREW' && (isHybridAfternoon(cfg, cand) || isLongWithoutRush(cfg, cand))) return false; // niente ibridi, turni lunghi solo sul rush
      if (dur(cand) <= 0 || cand.start < 0 || cand.end > Math.max(1440, CL(cand.day))) return false;
      if (!cand.doppio && cand.start <= OP(cand.day) && shifts.some((s) => s.employeeId === e.id && s.day === cand.day && isDouble(s) && s !== replacing)) return false; // chi apre non fa il doppio
      if (!cand.doppio && !e.fixedShift) { const dd = shifts.find((s) => s.employeeId === e.id && s.day === cand.day && isDouble(s) && s !== replacing); if (dd && !doublePairOk(cfg, cand, dd)) return false; } // doppio: pranzo + cena
      const others = dayMain(e.id, cand.day).filter((s) => s !== replacing);
      if (!replacing && others.length) return false;
      if (sumDur(others) + dur(cand) > maxFor(cfg, e, cand.day)) return false;
      if (isLongWeekday(cfg, e, cand) && !e.fixedShift &&
        shifts.filter((x) => x !== replacing && x.employeeId === e.id && isLongWeekday(cfg, e, x)).length >= longLim(e)) return false;
      const extra = dur(cand) - (replacing ? dur(replacing) : 0);
      if (extra > remaining(e)) return false;
      if (!e.fixedShift) {
        const fl = freeDayList(e, cand.day), f = fl.length, after = remaining(e) - extra;
        // le ore di contratto vanno fatte: se non ci stanno comunque (es. pochi giorni liberi), si fanno tutte quelle possibili
        if (after < cfg.minShift * f || (after > capacity(e, fl, cand) && !overTarget(e))) return false;
      }
      const dbl = shifts.find((s) => s.employeeId === e.id && s.day === cand.day && isDouble(s));
      if (dbl && Math.max(dbl.start - cand.end, cand.start - dbl.end) < D_GAP) return false;
      if (!cand.aff && unaccompanied(ctx, cand, shifts)) return false; // in formazione: mai da solo in apertura/chiusura
      const cf = closingFit(ctx, cand, shifts.filter((s) => s !== replacing));
      if (cf && cf !== 'ok') return false; // squadra di chiusura esatta
      if (!e.fixedShift && mcOver(cand, replacing)) return false; // McCafé: 1 persona (2 sab/dom prima del pranzo)
      return restOk(e, cand, replacing);
    }
    /** Doppio: solo per chi lo fa, nello stesso giorno del turno normale, con la pausa minima. */
    function canPlaceDouble(e, cand) {
      if (doublesLeft(e) <= 0 || !isAvail(ctx, e, cand.day) || !fitsLimit(ctx, cand) || inClosure(cand)) return false;
      if (dur(cand) <= 0 || dur(cand) > doubleMaxOf(cfg, e) || cand.start < OP(cand.day) || cand.end > CL(cand.day)) return false;
      if (lateEnd(cand.end, cand.day)) return false;
      if (leavesLunchRush(cfg, cand) || leavesDinnerRush(cfg, cand)) return false; // anche il doppio resta fino alla fine del rush
      if (!roundTimeOk(cfg, cand)) return false; // doppio all'ora intera (19–21, non 18:45–20:45)
      if (shortOffPeak(cfg, cand)) return false; // doppi brevi solo dentro i rush
      const main = dayMain(e.id, cand.day);
      if (main.length !== 1 || shifts.some((s) => s.employeeId === e.id && s.day === cand.day && isDouble(s))) return false;
      if (cand.start <= OP(cand.day) || main[0].start <= OP(cand.day)) return false; // chi apre non fa il doppio
      if (!doublePairOk(cfg, main[0], cand)) return false; // doppio solo pranzo + cena
      if (Math.max(cand.start - main[0].end, main[0].start - cand.end) < D_GAP) return false;
      if (unaccompanied(ctx, cand, shifts)) return false;
      const cf = closingFit(ctx, cand, shifts);
      if (cf && cf !== 'ok') return false;
      if (mcOver(cand, null)) return false;
      return restOk(e, cand, null);
    }
    /** Il turno porterebbe al McCafé più persone del necessario? */
    function mcOver(cand, except) {
      if (cand.station !== 'MCCAFE') return false;
      return mcTooMany(cfg, shifts, cand.day, cand.start, cand.end, cand, except);
    }
    const place = (s) => { shifts.push(s); added.push(s); };
    function replace(old, neu) {
      shifts.splice(shifts.indexOf(old), 1); shifts.push(neu);
      added.splice(added.indexOf(old), 1); added.push(neu);
    }
    const stationFor = (e) => (e.type === 'HOSPITALITY' ? 'HOSPITALITY' : ['FRONT', 'CUCINA', 'MCCAFE', 'SERVIZIO'].find((s) => e.trainings.includes(s)) || 'FRONT');
    function pickStation(e, d, from, to) {
      if (e.type === 'HOSPITALITY') return 'HOSPITALITY';
      // al McCafé non più di 1 persona alla volta (2 da venerdì a domenica prima del pranzo)
      const mcFull = () => mcTooMany(cfg, shifts, d, from, to, { day: d, start: from, end: to, station: 'MCCAFE' });
      const opts = CREW_STATIONS.filter((s) => e.trainings.includes(s));
      const ok = opts.filter((s) => s !== 'MCCAFE' || !mcFull());
      const list = ok.length ? ok : opts.length ? opts : ['FRONT'];
      let best = list[0], bestN = Infinity;
      for (const st of list) {
        const n = shifts.filter((s) => s.day === d && s.station === st && s.start < to && s.end > from).length;
        if (n < bestN) { best = st; bestN = n; }
      }
      return best;
    }

    // ---- varietà e abitudini (dallo storico) ----
    // numeri casuali ripetibili: stessa settimana + stesso tentativo = stesso risultato; "Genera" di nuovo = variante diversa
    let seed = (opts.seed ?? ctx.ws) >>> 0;
    const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const hist = ctx.hist || {};
    // orari da evitare (es. 13:00–18:00): negli orari storici diventano quello preferito (es. 12:00–17:00)
    const AVOID = cfg.avoidShifts || [];
    const avoided = (a, b) => AVOID.some((x) => x[0] === a && x[1] === b);
    const tplCache = {};
    const tplOf = (type) => tplCache[type] || (tplCache[type] = (() => {
      const m = new Map();
      for (const [a, b, n] of (hist.templates && hist.templates[type]) || []) {
        const sw = AVOID.find((x) => x[0] === a && x[1] === b), k = sw ? sw[2] + '|' + sw[3] : a + '|' + b;
        const cur = m.get(k); m.set(k, cur ? [cur[0], cur[1], cur[2] + n] : (sw ? [sw[2], sw[3], n] : [a, b, n]));
      }
      return [...m.values()].sort((x, y) => y[2] - x[2]);
    })());
    const tplTop = { CREW: Math.max(1, ...tplOf('CREW').map((x) => x[2])), HOSPITALITY: Math.max(1, ...tplOf('HOSPITALITY').map((x) => x[2])) };
    const tplFreq = (type, a, b) => { const t = tplOf(type).find((x) => x[0] === a && x[1] === b); return t ? t[2] / tplTop[type] : 0; };
    const band = (a) => (a < 630 ? 0 : a < 780 ? 1 : a < 1020 ? 2 : 3);
    // niente abitudini delle singole persone (chi ha un vincolo lo ha come richiesta accettata): valore uguale per tutti
    /** Penalità se la persona inizia alla stessa ora il giorno prima/dopo, o se un collega dello stesso ruolo fa lo stesso identico turno. */
    function variety(e, d, a, b) {
      let p = 0;
      for (const s of shifts) {
        if (s.employeeId === e.id) { if ((s.day === d - 1 || s.day === d + 1) && s.start === a) p += 1; }
        else if (s.day === d && s.start === a && s.end === b && ctx.byId.get(s.employeeId)?.type === e.type) p += 0.5;
      }
      return p;
    }
    /** Quanto è "naturale" un turno per una persona: orario usato davvero, sua abitudine, poco ripetitivo. */
    // turno lungo in settimana: prima a chi ne ha fatti meno nelle ultime settimane (rotazione)
    const avgLong = (() => { const c = crew.filter((x) => !x.fixedShift); return c.length ? c.reduce((t, x) => t + (ctx.longHistory.get(x.id) || 0), 0) / c.length : 0; })();
    // il turno lungo costa sempre un po' (si usa solo se serve); a chi ne ha fatti più della media costa di più
    const longPenalty = (e, d, a, b) => (isLongWeekday(cfg, e, { day: d, start: a, end: b }) ? 0.8 + 2.5 * Math.max(0, (ctx.longHistory.get(e.id) || 0) - avgLong + 0.5) - 1.2 * Math.max(0, avgLong - (ctx.longHistory.get(e.id) || 0) - 0.5) : 0);
    // cambio turno complementare: se qualcuno esce quando questo entra (o entra quando esce), es. 13–17 → 17–21
    const handover = (e, d, a, b) => {
      if (a < (cfg.afternoonStart ?? 870) - 60 && b < (cfg.afternoonStart ?? 870)) return 0;
      let n = 0;
      for (const x of shifts) if (x.day === d && x.employeeId !== e.id && !isDouble(x) && (x.end === a || x.start === b)) n++;
      return Math.min(1, n * 0.5);
    };
    // hospitality: pranzo e cena a rotazione (al posto dell'abitudine): si spinge verso il lato fatto di meno,
    // contando le 2 settimane prima e quella in corso (questa pesa di più)
    function sideTurn(e, d, a, b) {
      const side = (a + b) / 2 < 960 ? 'L' : 'D', other = side === 'L' ? 'D' : 'L';
      const h = (ctx.sideHistory && ctx.sideHistory.get(e.id)) || { L: 0, D: 0 }, cur = { L: 0, D: 0 };
      for (const x of shifts) if (x.employeeId === e.id) cur[(x.start + x.end) / 2 < 960 ? 'L' : 'D']++;
      const diff = (h[other] + cur[other] * 2) - (h[side] + cur[side] * 2);
      return Math.max(-2, Math.min(2, diff * 0.5));
    }
    const natural = (e, d, a, b) => tplFreq(e.type, a, b) + (e.type === 'HOSPITALITY' && cfg.hospRotation !== false ? sideTurn(e, d, a, b) * 1.5 : 0.375) - variety(e, d, a, b) * 1.2 - longPenalty(e, d, a, b) + handover(e, d, a, b) + rnd() * 0.6;
    /**
     * Sceglie turno e persona insieme: tra le finestre che chiudono quasi più buchi possibile (≥ 80% della migliore)
     * preferisce chi ha più ore da fare e l'orario più naturale per lui/lei.
     */
    /**
     * Pranzo e cena divisi per postazione: bonus a chi porta la sua postazione in un picco dove manca,
     * penalità a chi la raddoppia in un picco mentre nell'altro non c'è nessuno di quella postazione.
     */
    function rushBalance(st, d, a, b) {
      // le hospitality hanno già le loro fasce di pranzo e cena (es. 2 a pranzo il sabato): la regola vale per i crew
      if (!st || st === 'HOSPITALITY') return 0;
      const ps = peakStation(st), [L, Dn] = peaksOf(cfg);
      let v = 0;
      for (const [P, Q] of [[L, Dn], [Dn, L]]) {
        if (!inPeak(a, b, P) || inPeak(a, b, Q)) continue;
        const cP = peakCount(shifts, d, ps, P), cQ = peakCount(shifts, d, ps, Q);
        if (cP === 0) v += 1;
        else if (cQ === 0) v -= 1.5;
        else if (cP > cQ) v -= 0.5;
      }
      return v;
    }
    function pickPair(d, wins, cands, stationFn, doppio = false, check = canPlace, bias = () => 0, share = 0.8) {
      if (!wins.length || !cands.length) return null;
      const best = Math.max(1, wins[0].gain);
      const good = wins.filter((w) => w.gain >= best * share);
      const need = (e) => (doppio ? doublesLeft(e) : remaining(e));
      const maxNeed = Math.max(1, ...cands.map(need));
      const tryList = (list) => {
        const pairs = [];
        for (const w of list) for (const e of cands) {
          const a = w.start, b = w.start + w.len;
          const stn = doppio ? null : stationFn(e, a, b);
          pairs.push({ w, e, score: (w.gain / best) * 3 + (need(e) / maxNeed) * 1.5 + natural(e, d, a, b) + bias(e) + rushBalance(stn, d, a, b) });
        }
        pairs.sort((x, y) => y.score - x.score);
        for (const p of pairs) {
          const s = { employeeId: p.e.id, day: d, start: p.w.start, end: p.w.start + p.w.len, station: stationFn(p.e, p.w.start, p.w.start + p.w.len), doppio };
          if (check(p.e, s)) return s;
        }
        return null;
      };
      return tryList(good.length ? good : wins) || (good.length && good.length < wins.length ? tryList(wins) : null);
    }

    // 0. orari fissi
    for (const e of emps.filter((x) => x.fixedShift)) {
      for (const d of ctx.days) {
        if (!isAvail(ctx, e, d) || shifts.some((s) => s.employeeId === e.id && s.day === d)) continue;
        const s = { employeeId: e.id, day: d, start: e.fixedShift.start, end: e.fixedShift.end, station: stationFor(e), doppio: false };
        if (canPlace(e, s)) place(s);
        else notes.push(`${fullName(e)}: non è stato possibile mettere l'orario fisso ${dayLabel(d)}`);
      }
    }

    // 0b. formazione: affiancamenti in apertura/chiusura programmati dal manager (in più rispetto alla squadra)
    for (const p of ctx.formazioni || []) {
      const e = ctx.byId.get(p.empId);
      if (!e || e.fixedShift) continue;
      const want = Math.min(p.perSettimana || p.volte || 1, p.left), label = `${fullName(e)} · formazione in ${affLabel(p)}`;
      if (!want) continue;
      if (!(e.trainings || []).includes(p.station)) { notes.push(`${label}: prima va segnato/a come formato/a in ${STATIONS[p.station].label} (sezione Formazione)`); continue; }
      let got = shifts.filter((x) => x.aff === p.id && x.day >= ctx.ws && x.day <= ctx.ws + 6).length;
      const pref = (p.giorni || []).length ? p.giorni : null;
      // prima i giorni scelti dal manager (nell'ordine della settimana), poi gli altri, distanziati
      // solo i giorni in cui è libero almeno un formato che apre (o chiude) quella postazione, così non resta mai da solo/a
      const tutors = (d) => ctx.employees.filter((x) => x.id !== e.id && !isTrainee(x, d) && isAvail(ctx, x, d) &&
        (p.tipo === 'CHIUSURA' ? canClose(ctx, x, p.station) : (x.openings || []).includes(p.station) && autoOpenOk(x, p.station))).length;
      const days = ctx.days.filter((d) => (p.da == null || d >= p.da) && isAvail(ctx, e, d) && (!pref || pref.includes(dow(d))) && tutors(d) > 0);
      const spread = [...days.filter((_, i) => i % 2 === 0), ...days.filter((_, i) => i % 2 === 1)];
      const order = spread.sort((a, b) => Math.min(tutors(b), 2) - Math.min(tutors(a), 2)); // prima i giorni con più formati liberi
      const closing = p.tipo === 'CHIUSURA';
      const at = (x, d, len, extra = {}) => (closing
        ? { employeeId: x.id, day: d, start: CL(d) - len, end: CL(d), station: p.station, doppio: false, ...extra }
        : { employeeId: x.id, day: d, start: OP(d), end: OP(d) + len, station: p.station, doppio: false, ...extra });
      // il formato che apre (o chiude) accanto: se non c'è già, si mette insieme all'affiancamento
      const tutorShift = (d) => {
        if (seniorsAt(ctx, d, closing ? CL(d) - SLOT : OP(d), p.station, shifts)) return 'ok';
        const pool = ctx.employees.filter((x) => x.id !== e.id && !x.fixedShift && !isTrainee(x, d) && isAvail(ctx, x, d) &&
          !shifts.some((y) => y.employeeId === x.id && y.day === d) &&
          (closing ? canClose(ctx, x, p.station) : (x.openings || []).includes(p.station) && autoOpenOk(x, p.station)))
          .sort((a, b) => remaining(b) - remaining(a));
        for (const x of pool) for (const len of [240, 210, 180, 270]) { const c = at(x, d, len, { tut: true }); if (canPlace(x, c)) return c; }
        return null;
      };
      for (const d of order) {
        if (got >= want) break;
        if (shifts.some((x) => x.employeeId === e.id && x.day === d)) continue;
        const tutor = tutorShift(d);
        if (!tutor) continue;
        for (let len = Math.min(p.durata || 240, maxFor(cfg, e, d)); len >= cfg.minShift; len -= 30) {
          const cand = at(e, d, len, { aff: p.id });
          if (canPlace(e, cand)) { if (tutor !== 'ok') place(tutor); place(cand); got++; break; }
        }
      }
      if (got < want) notes.push(`${label}: messi ${got} affiancamenti su ${want} previsti questa settimana` +
        (!ctx.days.some((d) => tutors(d) > 0) ? ` (nessun formato che ${p.tipo === 'CHIUSURA' ? 'chiude' : 'apre'} questa postazione: segnalo nella sezione Aperture e chiusure)`
          : pref ? ` (giorni scelti: ${pref.map((g) => DOW_SHORT[g]).join(', ')})` : ''));
    }

    // 1. coperture
    const LENGTHS = [180, 240, 210, 150, 270, 300, 120];
    // prima le aperture (pochi formati), poi le altre fasce con postazione, poi le generiche dalle più corte
    // per le hospitality prima la fascia lunga (in sala tutto il giorno), poi i rinforzi di pranzo e cena
    const isH = (r) => r.station === 'HOSPITALITY';
    // le posizioni VLH (un'ora ciascuna) dopo le squadre di apertura e chiusura e i presidi: prima le squadre, poi la distribuzione
    const reqs = [...ctx.coverage].sort((a, b) =>
      (a.station === null) - (b.station === null) || !!a.vlh - !!b.vlh || !a.opening - !b.opening || isH(a) - isH(b) ||
      (isH(a) && isH(b) ? (b.end - b.start) - (a.end - a.start) : (a.end - a.start) - (b.end - b.start)) || b.start - a.start);
    const generic = ctx.coverage.filter((r) => !r.station);
    const hospReqs = ctx.coverage.filter((r) => r.station === 'HOSPITALITY');
    const hospitality = flexible.filter((e) => e.type === 'HOSPITALITY');
    function benefit(d, start, end, list = generic) {
      let n = 0;
      for (const r of list) {
        const need = reqMin(r, d);
        for (let t = Math.max(start, r.start); t < Math.min(end, r.end); t += SLOT) if (countAt(ctx, d, t, r, shifts) < need) n++;
      }
      return n;
    }
    function windowsFor(d, m, lengths, reqList = generic, prefer = 0, type = 'CREW', maxLen = 300) {
      const list = [];
      for (const [a, b] of tplOf(type)) {
        if (a > m || b < m + SLOT || a < OP(d) || b > CL(d) || b - a > maxLen) continue;
        list.push({ start: a, len: b - a, gain: benefit(d, a, b, reqList) });
      }
      for (const len of lengths) {
        for (let start = m - len + SLOT; start <= m; start += SLOT) {
          const st = Math.max(OP(d), Math.min(start, CL(d) - len));
          if (st > m || st + len <= m || list.some((w) => w.start === st && w.len === len)) continue;
          list.push({ start: st, len, gain: benefit(d, st, st + len, reqList) });
        }
      }
      // a parità di buchi chiusi: durata vicina a quella preferita (o la più corta), poi l'inizio più tardi
      return list.sort((a, b) => b.gain - a.gain || Math.abs(a.len - prefer) - Math.abs(b.len - prefer) || b.start - a.start);
    }
    function coverSlot(d, m, req) {
      if (req.station === 'HOSPITALITY') {
        // hospitality in sala: turni di 3–5h dove mancano più hospitality, con orari vari come nello storico
        const cands = hospitality.filter((e) => !isTrainee(e, d));
        const wins = windowsFor(d, m, [240, 270, 300, 210, 180], hospReqs, 240, 'HOSPITALITY', cfg.hospMax);
        // le hospitality sono poche: prima la copertura piena, la varietà solo a parità di copertura
        return pickPair(d, wins, cands, () => 'HOSPITALITY', false, canPlace, () => 0, 1);
      }
      if (req.station) {
        const pool = (req.opening ? flexible.filter((e) => (e.openings || []).includes(req.station) && autoOpenOk(e, req.station))
          : req.closing ? flexible.filter((e) => canClose(ctx, e, req.station))
          : flexible.filter((e) => e.trainings.includes(req.station) || (req.station === 'SERVIZIO' && e.type === 'HOSPITALITY' && cfg.hospSala !== false)))
          .filter((e) => !isTrainee(e, d));
        const lens = [180, 210, 240, 150, 270, 300];
        if (req.station === 'MCCAFE') {
          // al McCafé basta una persona: si prova anche il turno che finisce proprio quando entra il collega successivo
          const next = Math.min(CL(d), ...shifts.filter((x) => x.day === d && x.station === 'MCCAFE' && x.start > m).map((x) => x.start));
          if (next - m >= cfg.minShift && !lens.includes(next - m)) lens.push(next - m);
        }
        // McCafé: le finestre contano anche le altre fasce obbligatorie del McCafé (es. il secondo McCafé del weekend):
        // così chi apre il venerdì–domenica resta di preferenza fino a mezzogiorno
        const mcList = req.station === 'MCCAFE' ? ctx.coverage.filter((r) => r.station === 'MCCAFE' && !r.soft && !r.closing && reqMin(r, d)) : [req];
        const wins = windowsFor(d, m, lens, mcList.length ? mcList : [req], 0, 'CREW', cfg.crewMax);
        const st = (e) => (req.station === 'SERVIZIO' && e.type === 'HOSPITALITY' && !e.trainings.includes('SERVIZIO') ? 'HOSPITALITY' : req.station);
        // aperture/chiusure: prima i crew (le hospitality servono in sala); per la Sala di chiusura crew e hospitality alla pari
        const hospBias = req.station === 'SERVIZIO' && !req.opening ? 0 : -2;
        // in apertura si preferisce chi NON è segnato per le chiusure: chi chiude serve la sera (e dopo una chiusura non può aprire)
        const closerPenalty = (e) => (req.opening && (e.closings || []).length ? -1.5 : 0);
        // chi ha un impegno la sera (richiesta accettata) è il primo candidato per l'apertura: finisce presto
        const earlyBonus = (e) => { const l = limitOf(ctx, e.id, d); return req.opening && l && l.until != null ? 2 : 0; };
        // aperture a rotazione: sulle 4 settimane (3 passate + questa) prima chi ne ha fatte meno, e in settimana non troppe alla stessa persona
        const opensWeek = (e) => shifts.filter((x) => x.employeeId === e.id && !x.doppio && x.start <= OP(x.day) && x.station === req.station).length;
        const opens4 = (e) => (ctx.openHistory.get(e.id + '|' + req.station) || 0) + opensWeek(e);
        const avgOpen = req.opening && pool.length ? pool.reduce((t, e) => t + opens4(e), 0) / pool.length : 0;
        const avgWeek = req.opening && pool.length ? pool.reduce((t, e) => t + opensWeek(e), 0) / pool.length : 0;
        const openBalance = (e) => (req.opening ? -1.2 * (opens4(e) - avgOpen) - 2 * Math.max(0, opensWeek(e) - Math.ceil(avgWeek + 0.01)) : 0);
        return pickPair(d, wins, pool, (e) => st(e), false, canPlace, (e) => (e.type === 'HOSPITALITY' ? hospBias : 0) + closerPenalty(e) + earlyBonus(e) + openBalance(e));
      }
      const s1 = pickPair(d, windowsFor(d, m, LENGTHS, generic, 0, 'CREW', cfg.crewMax), crew, (e, a, b) => pickStation(e, d, a, b));
      if (s1) return s1;
      // nessuno libero: prova un doppio
      const dCands = crew.filter((e) => doublesLeft(e) > 0);
      const dWins = windowsFor(d, m, [...new Set([D_MAX, 150, 120])].filter((l) => l <= D_MAX), generic, 0, 'CREW', D_MAX);
      return pickPair(d, dWins, dCands, (e, a, b) => pickStation(e, d, a, b), true, canPlaceDouble);
    }
    /** Allunga un turno della postazione di req che finisce a m (fino alla fine della fascia, se possibile). */
    function extendStation(d, m, req) {
      const olds = added.filter((x) => x.day === d && x.station === req.station && !x.doppio && !x.aff && !x.tut && x.end === m);
      // mai oltre la chiusura del locale (o la fine della fascia, se finisce dopo)
      const ends = [...new Set([req.end, req.end + 30, req.end - 30, m + 120, m + 90, m + 60, m + 30])].filter((t) => t > m && t <= Math.max(CL(d), req.end)).sort((a, b) => b - a);
      for (const old of olds) {
        const e = ctx.byId.get(old.employeeId);
        if (!e || e.fixedShift) continue;
        for (const end of ends) {
          const cand = { ...old, end };
          if (countsFor(ctx, cand, req) && canPlace(e, cand, old)) { replace(old, cand); return true; }
        }
      }
      return false;
    }
    const demand = (d) => generic.reduce((t, r) => t + reqMin(r, d) * (r.end - r.start), 0) / 60;
    const supply = (d) => crew.filter((e) => isAvail(ctx, e, d)).length * 3 + crew.reduce((t, e) => t + (e.doubleDays || 0), 0) * 3 / 7;
    const daysByDifficulty = [...ctx.days].sort((a, b) => (supply(a) - demand(a)) - (supply(b) - demand(b)) || a - b);
    // fasce generiche (rush, picchi, intermedi): a ogni giro una persona per giorno, nella fascia più scoperta in proporzione.
    // Così pranzo e cena (e i giorni della settimana) restano bilanciati anche quando le persone non bastano per tutto.
    const coverBalanced = (list, who) => {
      const stuck = new Set();
      const firstHole = (d, r) => { const end = covEnd(cfg, r), need = reqMin(r, d); for (let m = r.start; m < end; m += SLOT) if (countAt(ctx, d, m, r, shifts) < need) return m; return null; };
      // copertura media della fascia (presenti / richiesti sui quarti d'ora), al massimo 1
      const ratio = (d, r) => { const end = covEnd(cfg, r), need = reqMin(r, d); let t = 0, n = 0; for (let m = r.start; m < end; m += SLOT) { t += Math.min(1, countAt(ctx, d, m, r, shifts) / need); n++; } return n ? t / n : 1; };
      for (let round = 0; round < 60; round++) {
        let progress = false;
        for (const d of daysByDifficulty) {
          const open = list.filter((r) => reqMin(r, d) && !stuck.has(d + '|' + r.id) && firstHole(d, r) != null)
            .sort((x, y) => ratio(d, x) - ratio(d, y) || x.start - y.start);
          for (const r of open) {
            const m = firstHole(d, r), sl = coverSlot(d, m, r);
            if (sl) { place(sl); progress = true; break; }
            stuck.add(d + '|' + r.id);
            if (r.vlh) continue; // le posizioni VLH scoperte hanno la loro riga nella tabella: niente nota per ognuna
            const c = countAt(ctx, d, m, r, shifts), need = reqMin(r, d);
            let n = m + SLOT; const endC = covEnd(cfg, r);
            while (n < endC && countAt(ctx, d, n, r, shifts) < need) n += SLOT;
            notes.push(`${dayLabel(d)} · ${r.name}: dalle ${fmtTime(m)} alle ${fmtTime(n)} ci sono solo ${c}/${need} ${who} (nessuno disponibile)`);
          }
        }
        if (!progress) break;
      }
    };
    let genericDone = false, hospDone = false, vlhDone = false;
    // posizioni VLH per postazione: tutte insieme e a turno (un posto alla volta nell'ora più scoperta in proporzione),
    // non un'ora dopo l'altra: se le persone non bastano, pranzo e cena restano scoperti in proporzione e non solo il pranzo
    const vlhStation = ctx.coverage.filter((r) => r.vlh && r.station);
    for (const req of reqs) for (const d of daysByDifficulty) {
      if (req.vlh && req.station) { if (!vlhDone) { coverBalanced(vlhStation, 'crew'); vlhDone = true; } continue; }
      if (!req.station) { if (!genericDone) { coverBalanced(generic, 'crew'); genericDone = true; } continue; }
      // hospitality: anche loro a turno tra la fascia lunga in sala e i rinforzi di pranzo e cena
      if (isH(req)) { if (!hospDone) { coverBalanced(hospReqs, 'hospitality'); hospDone = true; } continue; }
      const need = reqMin(req, d);
      if (!need) continue;
      let m = req.start;
      // la squadra di chiusura va coperta fino alla chiusura vera; le altre fasce (es. hospitality cena) fino alle 21:00,
      // così nessuna fascia obbliga una hospitality a restare fino alle 21:30
      const endC = req.closing ? req.end : covEnd(cfg, req);
      while (m < endC) {
        const c = countAt(ctx, d, m, req, shifts);
        if (c >= need) { m += SLOT; continue; }
        // McCafé: prima si prova ad allungare il turno di chi è già al McCafé e finisce proprio adesso
        // (es. apertura 7:30–10:30 → 7:30–12:30 il weekend, quando dalle 9 servono 2 persone)
        if (req.station === 'MCCAFE' && extendStation(d, m, req)) continue;
        const s = coverSlot(d, m, req);
        if (s) { place(s); continue; }
        let n = m + SLOT;
        while (n < endC && countAt(ctx, d, n, req, shifts) < need) n += SLOT;
        const who = req.station ? ` formati ${req.opening ? 'per l\'apertura ' : 'in '}${STATIONS[req.station].label}` : '';
        notes.push(`${dayLabel(d)} · ${req.name}: dalle ${fmtTime(m)} alle ${fmtTime(n)} ci sono solo ${c}/${need} crew${who} (nessuno disponibile)`);
        m = n;
      }
    }

    /** Quanto è "affollata" una fascia: presenti / richiesti, in media sui quarti d'ora. */
    function crowding(d, start, end, reqList = generic, countReq = null) {
      let tot = 0, n = 0;
      for (let t = start; t < end; t += SLOT) {
        let want = 0.5, mid = false; // fuori dalle fasce richieste: poco utile aggiungere gente
        for (const r of reqList) if (t >= r.start && t < r.end) { want = Math.max(want, reqMin(r, d)); if (isMidAfternoon(r)) mid = true; }
        tot += (countAt(ctx, d, t, countReq, shifts) + (mid && !countReq ? mgrExtra(ctx, d, t) : 0) + 1) / want; n++;
      }
      return n ? tot / n : Infinity;
    }

    // hospitality presenti a pranzo (13:00) e a cena (20:00): le ore in più vanno dove ce ne sono meno
    const hospAt = (d, m) => shifts.filter((x) => x.day === d && x.station === 'HOSPITALITY' && x.start <= m && x.end > m).length;
    const hospBalance = (d, a, b) => {
      const lunch = a <= 780 && b > 780, dinner = a <= 1200 && b > 1200;
      if (lunch === dinner) return 0;
      const diff = hospAt(d, 780) - hospAt(d, 1200);
      return (lunch ? diff : -diff) * 2.5;
    };
    // 2. riempimento ore di contratto (prima gli orari dei rush)
    const fillStarts = {
      CREW: [720, 1080, 1110, 690, 750, 1050, 660, 780, 1140, 630, 840, 900, 540, 480, 450],
      HOSPITALITY: [1050, 1020, 990, 660, 690, 720, 750, 780, 960, 1080, 1110, 630, 450],
    };
    // con gli orari interi si provano anche tutte le altre ore piene (es. 19–21 per le ultime 2 ore del contratto)
    if (cfg.roundTimes !== false) for (const k of Object.keys(fillStarts)) for (let h = 420; h <= 1260; h += 60) if (!fillStarts[k].includes(h)) fillStarts[k].push(h);
    if (cfg.roundTimes !== false && (cfg.peakPrep ?? 30) > 0) for (const k of Object.keys(fillStarts)) for (const h of cfg.prepStarts || [750, 1110]) if (!fillStarts[k].includes(h)) fillStarts[k].push(h); // 12:30 e 18:30: prima dei picchi
    const fillHours = () => {
      for (const e of [...flexible].sort((a, b) => remaining(b) - remaining(a))) {
        let guard = 0;
        while (remaining(e) >= cfg.minShift && guard++ < 14) {
          const free = ctx.days.filter((d) => isAvail(ctx, e, d) && !dayMain(e.id, d).length);
          if (!free.length) break;
          const rem = remaining(e), max = Math.max(...free.map((d) => (e.type === 'CREW' && !isWeekend(d) ? cfg.crewMaxWeekday ?? 240 : maxFor(cfg, e, d))));
          const even = rem / free.length;
          const lens = free.length === 1 ? [rem] : [...new Set([Math.round(even / 15) * 15, roundUp30(ceilDiv(rem, free.length)), Math.floor(even / 30) * 30, Math.ceil(even / 15) * 15, Math.floor(even / 15) * 15])]
            .map((l) => Math.min(clamp(l, cfg.minShift, max), rem));
          const isHt = e.type === 'HOSPITALITY';
          const crowd = (d, a, b) => (isHt ? crowding(d, a, b, hospReqs, { station: 'HOSPITALITY' }) : crowding(d, a, b));
          let placed = null;
          // le ore in più vanno dove c'è meno gente rispetto a quella richiesta, con orari reali e vari
          for (const len of lens) {
            const opts = [];
            for (const d of free) {
              for (const st of fillStarts[e.type]) if (st >= OP(d) && st + len <= CL(d)) opts.push([d, st, st + len]);
              for (const [a, b] of tplOf(e.type)) {
                const dl = b - a;
                if (Math.abs(dl - len) <= 30 && dl <= rem && dl <= max && dl >= cfg.minShift && a >= OP(d) && b <= CL(d)) opts.push([d, a, b]);
              }
            }
            const scored = opts.map(([d, a, b]) => ({ d, a, b, sc: crowd(d, a, b) - natural(e, d, a, b) * 0.35 - rushBalance(pickStation(e, d, a, b), d, a, b) * 0.5 + (isHt ? hospBalance(d, a, b) : 0) })).sort((x, y) => x.sc - y.sc);
            for (const o of scored) {
              const s = { employeeId: e.id, day: o.d, start: o.a, end: o.b, station: pickStation(e, o.d, o.a, o.b), doppio: false };
              if (canPlace(e, s)) { placed = s; break; }
            }
            if (placed) break;
          }
          if (!placed) break;
          place(placed);
        }
      }
    };
    fillHours();

    // 3. doppi rimasti: rush di pranzo o cena, prima nel weekend
    const RUSH = [[660, 900], [1080, 1260]]; // pranzo anche 11:00/11:30–14:30, così la cena può partire alle 16:30 (stacco di 2 ore)
    const dayPref = [...ctx.days].sort((a, b) => [5, 6, 4, 0, 1, 2, 3].indexOf(dow(a) - 1) - [5, 6, 4, 0, 1, 2, 3].indexOf(dow(b) - 1));
    for (const e of flexible.filter((x) => doublesLeft(x) > 0)) {
      for (const d of dayPref) {
        if (doublesLeft(e) <= 0) break;
        const main = dayMain(e.id, d);
        if (main.length !== 1) continue;
        // il rush lontano dal turno normale; dentro il rush l'orario dove manca più gente
        const opts = [];
        // hospitality: il doppio va nel servizio (pranzo o cena) dove ce ne sono meno
        const DL = doubleMaxOf(cfg, e);
        const hb = (st) => (e.type === 'HOSPITALITY' ? -hospBalance(d, st, st + DL) * 3 : 0);
        for (const [a, b] of RUSH) for (let st = a; st + DL <= b; st += 30) opts.push({ start: st, end: st + DL, gain: (e.type === 'HOSPITALITY' ? 0 : benefit(d, st, st + DL)) + hb(st) });
        opts.sort((x, y) => y.gain - x.gain || x.start - y.start);
        for (const o of opts) {
          const s = { employeeId: e.id, day: d, start: o.start, end: o.end, station: pickStation(e, d, o.start, o.end), doppio: true };
          if (canPlaceDouble(e, s)) { place(s); break; }
        }
      }
      if (doublesLeft(e) > 0) notes.push(`${fullName(e)}: non è stato possibile mettere ${doublesLeft(e)} doppi su ${e.doubleDays}`);
    }

    // 4. rifinitura
    for (const e of flexible) {
      let rem = remaining(e);
      if (rem <= 0) continue;
      for (const s of added.filter((x) => x.employeeId === e.id && !isDouble(x)).sort((a, b) => dur(a) - dur(b))) {
        if (rem <= 0) break;
        const room = maxFor(cfg, e, s.day) - sumDur(dayMain(e.id, s.day));
        let ext = Math.floor(Math.min(rem, room) / 15) * 15;
        while (ext > 0) {
          const later = { ...s, end: s.end + ext }, earlier = { ...s, start: s.start - ext };
          const ok = [later, earlier].find((c) => c.end <= CL(c.day) && c.start >= OP(c.day) && canPlace(e, c, s));
          if (ok) { replace(s, ok); rem -= ext; break; }
          ext -= 15;
        }
      }
    }
    // 4b. ore di contratto ancora da fare (es. le ultime 2 ore con gli orari interi): un altro giro di riempimento
    if (cfg.roundTimes !== false) fillHours();
    // 5. riparazione: se resta un buco, sposta un turno dello stesso giorno (stessa durata) per chiuderlo
    //    senza aprirne altri. Con opts.moveAll sposta anche i turni che c'erano già.
    const movable = () => (opts.moveAll ? shifts : added).filter((x) => { const e = ctx.byId.get(x.employeeId); return e && !e.fixedShift && !isDouble(x) && !x.aff && !x.tut; });
    function swapIn(old, neu) {
      shifts[shifts.indexOf(old)] = neu;
      const k = added.indexOf(old);
      if (k >= 0) added[k] = neu; else if (opts.moveAll) added.push(neu);
    }
    for (let pass = 0; pass < 4; pass++) {
      let improved = false;
      for (const d of ctx.days) {
        let base = deficitOf(ctx, shifts, d);
        if (!base) continue;
        for (const r of reqs) {
          const need = reqMin(r, d);
          // le posizioni VLH non si inseguono una per una (con poche persone sarebbero migliaia di prove):
          // contano comunque nel conto dei buchi, quindi nessuno spostamento le peggiora
          if (!need || r.vlh) continue;
          for (let m = r.start; m < r.end && base; m += SLOT) {
            if (countAt(ctx, d, m, r, shifts) >= need) continue;
            let fixed = false;
            for (const old of movable().filter((x) => x.day === d)) {
              const e = ctx.byId.get(old.employeeId), len = old.end - old.start;
              let stations = [old.station];
              if (r.station) {
                const ok = r.opening ? (e.openings || []).includes(r.station) && autoOpenOk(e, r.station)
                  : r.closing ? canClose(ctx, e, r.station)
                  : e.trainings.includes(r.station) || r.station === old.station || (r.station === 'SERVIZIO' && e.type === 'HOSPITALITY');
                if (!ok || isTrainee(e, d)) continue;
                stations = [r.station === 'SERVIZIO' && e.type === 'HOSPITALITY' && !e.trainings.includes('SERVIZIO') ? 'HOSPITALITY' : r.station];
              }
              for (let a = Math.max(OP(d), m - len + SLOT); !fixed && a <= m && a + len <= CL(d); a += SLOT) {
                for (const st of stations) {
                  if (a === old.start && st === old.station) continue;
                  const cand = { ...old, start: a, end: a + len, station: st };
                  if (!countsFor(ctx, cand, r) || !canPlace(e, cand, old)) continue;
                  // lo spostamento cambia la copertura solo tra il vecchio e il nuovo orario: si ricontrolla solo lì
                  const lo = Math.min(old.start, cand.start), hi = Math.max(old.end, cand.end);
                  const before = deficitOf(ctx, shifts, d, lo, hi);
                  swapIn(old, cand);
                  const nd = base - before + deficitOf(ctx, shifts, d, lo, hi);
                  if (nd < base) { base = nd; fixed = true; improved = true; break; }
                  swapIn(cand, old);
                }
              }
              if (fixed) break;
            }
          }
        }
      }
      if (!improved) break;
    }

    // 6. squadre di chiusura incomplete: chi è segnato per chiudere spesso apre anche il giorno dopo (e allora non può chiudere).
    //    A) si sposta il suo turno della sera fino alla chiusura; B) se il giorno dopo apre, scambia quel turno con un collega
    //    che può aprire (il collega apre, lui prende il turno più tardi del collega) e così può chiudere.
    //    Si tiene il cambio solo se i buchi di copertura dei due giorni diminuiscono.
    const closingReqs = ctx.coverage.filter((r) => r.closing && r.exact && r.station);
    const movableSet = () => new Set(movable());
    const plain = (x, id) => ({ employeeId: id, day: x.day, start: x.start, end: x.end, station: x.station, doppio: false });
    const closeStation = (e, st) => (st === 'SERVIZIO' && e.type === 'HOSPITALITY' && !e.trainings.includes('SERVIZIO') ? 'HOSPITALITY' : st);
    const canDo = (e, x) => (x.start <= OP(x.day) ? (e.openings || []).includes(x.station) && autoOpenOk(e, x.station)
      : e.type === 'HOSPITALITY' ? x.station === 'HOSPITALITY' || x.station === 'SERVIZIO' : e.trainings.includes(x.station) || x.station === 'FRONT');
    // quanto manca nei giorni indicati: { team } = squadre di apertura/chiusura, { other } = tutte le altre fasce
    const lossOf = (days) => {
      const n = { team: 0, other: 0 };
      for (const x of days) for (const r of ctx.coverage) {
        const need = reqMin(r, x);
        if (!need) continue;
        const k = r.opening || r.closing ? 'team' : 'other', end = r.closing ? r.end : covEnd(cfg, r);
        for (let m = r.start; m < end; m += SLOT) n[k] += Math.max(0, need - countAt(ctx, x, m, r, shifts));
      }
      return n;
    };
    // un cambio si tiene solo se completa di più le squadre senza scoprire niente altrove
    const better = (now, base) => now.team < base.team && now.other <= base.other;
    /** Prova a far chiudere e nella postazione di r il giorno d, spostando il suo turno di quel giorno (old). */
    function closeWith(e, d, r, old) {
      const lens = [...new Set([old ? dur(old) : 0, 180, 210, 240, 270, 300].filter((l) => l >= cfg.minShift))];
      for (const len of lens) {
        const cand = { employeeId: e.id, day: d, start: CL(d) - len, end: CL(d), station: closeStation(e, r.station), doppio: false };
        if (!countsFor(ctx, cand, r)) continue;
        if (old ? canPlace(e, cand, old) : canPlace(e, cand)) { if (old) swapIn(old, cand); else place(cand); return { cand, old }; }
      }
      return null;
    }
    const undoClose = (res) => { if (res.old) swapIn(res.cand, res.old); else { shifts.splice(shifts.indexOf(res.cand), 1); added.splice(added.indexOf(res.cand), 1); } };
    for (let pass = 0; pass < 3; pass++) {
      let improved = false;
      for (const d of ctx.days) for (const r of closingReqs) {
        const t = teamSlot(r), need = reqMin(r, d);
        if (!need || countAt(ctx, d, t, r, shifts) >= need) continue;
        // il turno dopo la chiusura: il giorno dopo, oppure (se il giorno dopo è riposo) quello successivo (stacco di 36h)
        const nextDayOf = (e) => (ctx.days.includes(d + 1) && isAvail(ctx, e, d + 1) ? d + 1 : ctx.days.includes(d + 2) && !isAvail(ctx, e, d + 1) ? d + 2 : null);
        const closers = flexible.filter((e) => canClose(ctx, e, r.station) && !isTrainee(e, d) && isAvail(ctx, e, d));
        for (const e of closers) {
          if (countAt(ctx, d, t, r, shifts) >= need) break;
          const mv = movableSet();
          const old = dayMain(e.id, d)[0];
          if (old && (!mv.has(old) || old.end >= CL(old.day))) continue;
          const nd = nextDayOf(e), span = nd ? [d, nd] : [d];
          const base = lossOf(span);
          // A) solo spostando il turno della sera
          let res = closeWith(e, d, r, old);
          if (res) { if (better(lossOf(span), base)) { improved = true; continue; } undoClose(res); }
          // B) scambio con l'apertura (o il turno presto) del giorno dopo
          const nxt = nd ? dayMain(e.id, nd)[0] : null;
          if (!old || !nxt || !mv.has(nxt) || nxt.end >= CL(nxt.day)) continue;
          for (const f of flexible) {
            if (f === e || f.fixedShift || isTrainee(f, nd) || !canDo(f, nxt)) continue;
            const y = dayMain(f.id, nd)[0];
            if (!y || !mv.has(y) || y.start <= nxt.start || y.end >= CL(y.day) || !canDo(e, y)) continue;
            const yE = plain(y, e.id), nF = plain(nxt, f.id);
            if (!canPlace(e, yE, nxt)) continue;
            swapIn(nxt, yE);
            if (!canPlace(f, nF, y)) { swapIn(yE, nxt); continue; }
            swapIn(y, nF);
            res = closeWith(e, d, r, old);
            if (res && better(lossOf(span), base)) { improved = true; break; }
            if (res) undoClose(res);
            swapIn(nF, y); swapIn(yE, nxt);
          }
        }
      }
      if (!improved) break;
    }

    // 7. aperture e chiusure sempre coperte: se una squadra è ancora incompleta si copre comunque, anche con ore in più
    //    o spostando il turno di quel giorno della persona. Restano obbligatori: disponibilità (riposi, ferie, richieste),
    //    formazione per l'apertura/chiusura, ore massime al giorno, stacco tra i turni, squadra esatta.
    function canPlaceTeam(e, cand, replacing = null) {
      if (replacing && (replacing.aff || replacing.tut)) return false;
      if (!isAvail(ctx, e, cand.day) || !fitsLimit(ctx, cand) || inClosure(cand)) return false;
      if (tooManyDays(e, cand.day)) return false; // almeno un giorno libero alla settimana
      if (isTrainee(e, cand.day) || dur(cand) <= 0) return false;
      if (!e.fixedShift && shortOffPeak(cfg, cand)) return false;
      if (!cand.doppio && cand.start <= OP(cand.day) && shifts.some((s) => s.employeeId === e.id && s.day === cand.day && isDouble(s) && s !== replacing)) return false;
      const others = dayMain(e.id, cand.day).filter((s) => s !== replacing);
      if (!replacing && others.length) return false;
      if (sumDur(others) + dur(cand) > maxFor(cfg, e, cand.day)) return false;
      const dbl = shifts.find((s) => s.employeeId === e.id && s.day === cand.day && isDouble(s));
      if (dbl && Math.max(dbl.start - cand.end, cand.start - dbl.end) < D_GAP) return false;
      const cf = closingFit(ctx, cand, shifts.filter((s) => s !== replacing));
      if (cf && cf !== 'ok') return false;
      return restOk(e, cand, replacing);
    }
    const teamReqs = ctx.coverage.filter((r) => (r.opening || r.closing) && r.station);
    for (let pass = 0; pass < 2; pass++) for (const d of ctx.days) for (const r of teamReqs) {
      const need = reqMin(r, d);
      if (!need) continue;
      const endW = r.closing ? r.end : covEnd(cfg, r);
      // primo quarto d'ora scoperto della fascia (null = coperta tutta)
      const hole = () => { for (let m = r.start; m < endW; m += SLOT) if (countAt(ctx, d, m, r, shifts) < need) return m; return null; };
      const okFor = (e) => (r.opening ? (e.openings || []).includes(r.station) && autoOpenOk(e, r.station) : canClose(ctx, e, r.station));
      const mv = new Set(movable());
      for (let guard = 0; guard < 6 && hole() != null; guard++) {
        const m0 = hole();
        const inTeam = (e) => dayMain(e.id, d).some((x) => countsFor(ctx, x, r));
        const pool = flexible.filter((e) => okFor(e) && isAvail(ctx, e, d) && !isTrainee(e, d))
          // prima chi è già in questa squadra (si allunga o si sposta il suo turno), poi chi quel giorno non lavora, poi chi ha meno ore in più
          .sort((a, b) => (inTeam(b) - inTeam(a)) || (dayMain(a.id, d).length - dayMain(b.id, d).length) || (remaining(b) - remaining(a)));
        let done = false;
        for (const e of pool) {
          const old = dayMain(e.id, d)[0];
          // non si sposta un turno che sta già aprendo o chiudendo (scoprirebbe un'altra squadra)
          // (si può solo allungare o spostare il turno che serve proprio questa squadra)
          const team = (x) => x.start <= OP(x.day) || x.end >= CL(x.day);
          if (old && (!mv.has(old) || (team(old) && !countsFor(ctx, old, r)))) continue;
          const lens = [...new Set([old ? dur(old) : 0, endW - r.start, 240, 210, 180, 270, 300].filter((l) => l >= cfg.minShift))];
          for (const len of lens) {
            // apertura: dall'inizio della fascia; chiusura: fino alla chiusura, entrando entro il primo buco
            const start = r.opening ? r.start : Math.min(CL(d) - len, m0);
            if (r.opening ? start + len < Math.min(endW, m0 + SLOT) : start + len < endW) continue;
            const cand = { employeeId: e.id, day: d, start, end: start + len, station: closeStation(e, r.station), doppio: false };
            if (!countsFor(ctx, cand, r) || !canPlaceTeam(e, cand, old || null)) continue;
            if (old) swapIn(old, cand); else place(cand);
            done = true; break;
          }
          if (done) break;
        }
        if (!done) { if (pass) notes.push(`${DOW_LONG[dow(d)]} ${shortDate(d)}: ${r.name} scoperta, nessuno dei formati è disponibile (riposi, ferie, richieste o stacco di 11 ore)`); break; }
      }
    }

    // 8. McCafé troppo pieno (es. dopo aver coperto la chiusura): una delle persone in più passa a un'altra postazione
    //    in cui è formata, purché apertura e chiusura del McCafé restino coperte da chi è formato
    const mcTeam = ctx.coverage.filter((r) => r.station === 'MCCAFE' && (r.opening || r.closing));
    const inMcTeam = (s) => s.station === 'MCCAFE' && mcTeam.some((r) => reqMin(r, s.day) && countsFor(ctx, s, r));
    const teamHoles = (d) => mcTeam.reduce((t, r) => {
      const need = reqMin(r, d), end = r.closing ? r.end : covEnd(cfg, r);
      for (let m = r.start; m < end; m += SLOT) t += Math.max(0, need - countAt(ctx, d, m, r, shifts));
      return t;
    }, 0);
    const altStation = (s) => {
      const e = ctx.byId.get(s.employeeId);
      return e && CREW_STATIONS.filter((x) => x !== 'MCCAFE' && e.trainings.includes(x))
        .sort((x, y) => shifts.filter((t) => t.day === s.day && t.station === x && t.start < s.end && t.end > s.start).length - shifts.filter((t) => t.day === s.day && t.station === y && t.start < s.end && t.end > s.start).length)[0];
    };
    for (const d of ctx.days) {
      for (let guard = 0; guard < 10; guard++) {
        let m0 = null;
        for (let m = OP(d); m < CL(d) && m0 == null; m += SLOT) if (mcCafeLoad(shifts, d, m) > mcCafeMax(cfg, d, m)) m0 = m;
        if (m0 == null) break;
        // prima chi non è nella squadra di apertura/chiusura, poi il turno più corto
        const cands = added.filter((x) => x.day === d && x.station === 'MCCAFE' && !x.doppio && x.start > OP(d) && x.start <= m0 && x.end > m0 && altStation(x))
          .sort((x, y) => inMcTeam(x) - inMcTeam(y) || (x.end - x.start) - (y.end - y.start));
        const base = teamHoles(d);
        let done = false;
        for (const x of cands) {
          x.station = altStation(x);
          if (teamHoles(d) <= base) { done = true; break; }
          x.station = 'MCCAFE';
        }
        if (!done) break;
      }
    }
    // 9. McCafé vuoto in qualche ora: si scambiano le postazioni tra i crew formati già in turno (es. chi è al banco va al McCafé
    //    e chi era al McCafé va al banco) e si tiene lo scambio che lascia meno ore scoperte, senza mai superare il limite
    const mcReq = ctx.coverage.find((r) => r.station === 'MCCAFE' && !r.opening && !r.closing);
    // ore senza nessuno al McCafé (contano anche i manager in più, che coprono le postazioni scoperte)
    const mcEmpty = (d) => { let n = 0; for (let m = mcReq.start; m < mcReq.end; m += 15) if (!countAt(ctx, d, m, mcReq, shifts)) n++; return n; };
    const mcOk = (d, s) => !mcTooMany(cfg, shifts, d, s.start, s.end);
    for (const d of mcReq ? ctx.days : []) {
      if (!reqMin(mcReq, d)) continue;
      // crew, oppure hospitality che quel giorno lavora al banco (non in sala)
      const free = (s) => s.day === d && !s.doppio && s.start > OP(d) && s.end < CL(d) && (ctx.byId.get(s.employeeId)?.type === 'CREW' || !['HOSPITALITY', 'SERVIZIO'].includes(s.station));
      for (let guard = 0; guard < 10; guard++) {
        const base = mcEmpty(d);
        if (!base) break;
        let best = null, bestV = base;
        for (const s of added) {
          const e = ctx.byId.get(s.employeeId);
          if (!free(s) || s.station === 'MCCAFE' || !e.trainings.includes('MCCAFE')) continue;
          const was = s.station; s.station = 'MCCAFE';
          // chi si sovrappone al McCafé passa (se può) a un'altra postazione
          const moved = [];
          for (const t of added) {
            if (t === s || !free(t) || t.station !== 'MCCAFE' || t.start >= s.end || t.end <= s.start || inMcTeam(t)) continue;
            const alt = altStation(t);
            if (alt) { moved.push([t, t.station]); t.station = alt; }
          }
          const v = mcEmpty(d), ok = mcOk(d, s);
          if (ok && v < bestV) { best = { s, alts: moved.map(([t]) => [t, t.station]) }; bestV = v; }
          for (const [t, st0] of moved) t.station = st0;
          s.station = was;
        }
        if (!best) break;
        best.s.station = 'MCCAFE';
        for (const [t, st1] of best.alts) t.station = st1;
      }
    }

    // 10. ore di contratto obbligatorie: a chi non le ha ancora tutte si allungano i turni che ha, poi si aggiunge un turno
    //     nei giorni liberi. Restano le regole vere (disponibilità, massimo al giorno, stacchi, squadre esatte, orari interi,
    //     rush del pranzo, McCafé); non contano le preferenze (es. turni lunghi in settimana a rotazione).
    let staggering = false; // giro finale "non tutti insieme": anche i quarti d'ora durante i rush
    function canPlaceHours(e, cand, rep = null) {
      if (rep && (rep.aff || rep.tut || isDouble(rep))) return false;
      if (!rep && tooManyDays(e, cand.day)) return false; // almeno un giorno libero: si allungano gli altri turni
      if (cand.start < OP(cand.day) || cand.end > CL(cand.day) || lateEnd(cand.end, cand.day)) return false;
      if (avoided(cand.start, cand.end) || leavesLunchRush(cfg, cand) || leavesDinnerRush(cfg, cand) || !roundTimeOk(cfg, cand, staggering) || mcOver(cand, rep)) return false;
      if (!isAvail(ctx, e, cand.day) || !fitsLimit(ctx, cand) || inClosure(cand) || shortOffPeak(cfg, cand)) return false;
      if (isTrainee(e, cand.day) && (cand.start <= OP(cand.day) || cand.end >= CL(cand.day))) return false;
      if (unaccompanied(ctx, cand, shifts.filter((x) => x !== rep))) return false;
      if (dur(cand) - (rep ? dur(rep) : 0) > remaining(e)) return false;
      if (cand.start <= OP(cand.day) && shifts.some((x) => x.employeeId === e.id && x.day === cand.day && isDouble(x))) return false;
      { const dbl0 = shifts.find((x) => x.employeeId === e.id && x.day === cand.day && isDouble(x) && x !== rep); if (dbl0 && !doublePairOk(cfg, cand, dbl0)) return false; }
      const others = dayMain(e.id, cand.day).filter((x) => x !== rep);
      if (!rep && others.length) return false;
      if (sumDur(others) + dur(cand) > maxFor(cfg, e, cand.day)) return false;
      const dbl = shifts.find((x) => x.employeeId === e.id && x.day === cand.day && isDouble(x));
      if (dbl && Math.max(dbl.start - cand.end, cand.start - dbl.end) < D_GAP) return false;
      const cf = closingFit(ctx, cand, shifts.filter((x) => x !== rep));
      if (cf && cf !== 'ok') return false;
      return restOk(e, cand, rep);
    }
    // preferenze (solo nei primi giri): niente turni ibridi o rigidi nel pomeriggio, turni lunghi in settimana a rotazione
    const prefOk = (e, c, rep) => !(e.type === 'CREW' && (isHybridAfternoon(cfg, c) || isLongWithoutRush(cfg, c))) && !isRigidAfternoon(cfg, c)
      && !(isLongWeekday(cfg, e, c) && shifts.filter((x) => x !== rep && x.employeeId === e.id && isLongWeekday(cfg, e, x)).length >= longLim(e));
    const newShift = (e, strict) => {
      const rem = remaining(e), opts = [];
      for (const d of ctx.days) {
        if (!isAvail(ctx, e, d) || dayMain(e.id, d).length) continue;
        for (let len = Math.min(rem, maxFor(cfg, e, d)); len >= cfg.minShift; len -= 30)
          for (let a = OP(d); a + len <= CL(d); a += 30) opts.push({ d, a, b: a + len, g: benefit(d, a, a + len) + len / 600 });
      }
      opts.sort((x, y) => y.g - x.g);
      for (const o of opts) {
        const c = { employeeId: e.id, day: o.d, start: o.a, end: o.b, station: pickStation(e, o.d, o.a, o.b), doppio: false };
        if (canPlaceHours(e, c) && (!strict || prefOk(e, c))) { place(c); return true; }
      }
      return false;
    };
    const extend = (e, strict) => {
      const rem = remaining(e);
      for (const s of added.filter((x) => x.employeeId === e.id && !isDouble(x) && !x.aff && !x.tut).sort((a, b) => dur(a) - dur(b)))
        for (let ext = Math.floor(Math.min(rem, maxFor(cfg, e, s.day) - dur(s)) / 30) * 30; ext >= 30; ext -= 30) {
          const c = [{ ...s, end: s.end + ext }, { ...s, start: s.start - ext }].find((x) => canPlaceHours(e, x, s) && (!strict || prefOk(e, x, s)));
          if (c) { replace(s, c); return true; }
        }
      return false;
    };
    for (const e of flexible) {
      // prima un turno nei giorni liberi (le ore si distribuiscono su tutti i giorni), poi si allungano quelli che ci sono;
      // le preferenze si lasciano solo se altrimenti le ore non ci stanno
      for (let guard = 0; remaining(e) >= 30 && guard < 12; guard++)
        if (!(newShift(e, true) || extend(e, true) || newShift(e, false) || extend(e, false))) break;
    }
    // ore fatte ma un giorno disponibile senza turno: un turno lungo della persona si accorcia e le ore vanno su quel giorno
    for (const e of flexible) {
      const empty = () => ctx.days.filter((d) => isAvail(ctx, e, d) && !dayMain(e.id, d).length);
      for (let guard = 0; empty().length && remaining(e) <= 0 && guard < 3; guard++) {
        let ok = false;
        for (const L of [180, 120, 150, 240]) {
          for (const s of added.filter((x) => x.employeeId === e.id && !isDouble(x) && !x.aff && !x.tut && dur(x) - L >= cfg.minShift).sort((a, b) => dur(b) - dur(a))) {
            for (const c of [{ ...s, end: s.end - L }, { ...s, start: s.start + L }]) {
              if (!canPlaceHours(e, c, s)) continue;
              replace(s, c);
              if (newShift(e, true) || newShift(e, false)) { ok = true; break; }
              replace(c, s); // non c'è posto nel giorno vuoto: si torna come prima
            }
            if (ok) break;
          }
          if (ok) break;
        }
        if (!ok) break;
      }
    }

    // 11. non tutti insieme: se troppe persone entrano o escono allo stesso orario (es. 6 alle 14:30), alcuni turni si spostano
    //     di 15 o 30 minuti avanti o indietro, con la stessa durata (le ore non cambiano). Apertura e chiusura escluse.
    //     Si sposta solo se restano rispettate le regole vere e se le coperture obbligatorie non peggiorano.
    const maxSame = cfg.sameTimeMax ?? 2;
    if (maxSame > 0 && cfg.roundTimes !== false) {
      staggering = true;
      const hardCtx = { ...ctx, coverage: ctx.coverage.filter((r) => !r.vlh) }; // coperture e postazioni (non le posizioni VLH ora per ora)
      const movable = (x) => !isDouble(x) && !x.aff && !x.tut && !ctx.byId.get(x.employeeId).fixedShift && !shifts.some((y) => y.employeeId === x.employeeId && y.day === x.day && isDouble(y));
      for (const d of ctx.days) {
        // quante persone "in più" entrano o escono insieme (oltre il massimo), apertura e chiusura escluse
        const excess = () => {
          let n = 0;
          for (const k of ['start', 'end']) {
            const m = new Map();
            for (const x of shifts) if (x.day === d && !isDouble(x) && x[k] > OP(d) && x[k] < CL(d) && !(k === 'end' && x[k] === (cfg.dinnerRushEnd ?? 1260))) m.set(x[k], (m.get(x[k]) || 0) + 1);
            for (const c of m.values()) n += Math.max(0, c - maxSame);
          }
          return n;
        };
        for (let guard = 0; guard < 80; guard++) {
          const ex0 = excess();
          if (!ex0) break;
          const dl = shifts.filter((x) => x.day === d && !isDouble(x));
          const crowded = (x) => ['start', 'end'].some((k) => x[k] > OP(d) && x[k] < CL(d) && !(k === 'end' && x[k] === (cfg.dinnerRushEnd ?? 1260)) && dl.filter((y) => y[k] === x[k]).length > maxSame);
          let moved = false;
          for (const x of added.filter((y) => y.day === d && movable(y) && crowded(y))) {
            const e = ctx.byId.get(x.employeeId), before = deficitOf(hardCtx, shifts, d);
            for (const dm of [15, -15, 30, -30, 45, -45]) {
              const c = { ...x, start: x.start + dm, end: x.end + dm };
              if (!canPlaceHours(e, c, x)) continue;
              // niente turni "tutti nel pomeriggio" o a cavallo creati dallo spostamento
              const aft = (y) => isRigidAfternoon(cfg, y) || (e.type === 'CREW' && (isHybridAfternoon(cfg, y) || isLongWithoutRush(cfg, y)));
              if (aft(c) && !aft(x)) continue;
              replace(x, c);
              if (excess() < ex0 && deficitOf(hardCtx, shifts, d) <= before) { moved = true; break; }
              replace(c, x);
            }
            if (moved) break;
          }
          if (!moved) break;
        }
      }
      staggering = false;
    }

    for (const e of emps) {
      const left = remaining(e);
      if (left > 0) notes.push(`${fullName(e)}: mancano ${fmtDur(left)} (nessuno spazio valido trovato)`);
    }
    for (const x of added) delete x.tut; // segno usato solo durante la generazione
    return { added, notes, all: shifts };
  }

  root.Turni = {
    ABSENCE_TYPES, absenceInfo, eventsOn, closureOf, restFor, doubleMaxOf, roundTimeOk,
    STATIONS, CREW_STATIONS, DEFAULT_STATIONS, applyStore, dayHours, hoursEventOn, hoursOverlaps, dateHoursMap, cfgWithEvents, TYPES, DOW_SHORT, DOW_LONG, RULES, DEFAULT_CONFIG, DEFAULT_COVERAGE,
    fmtTime, fmtDur, parseTime, parseHours, hoursText, toDay, toIso, dow, mondayOf, todayDay, shortDate, longDate, itDate, weekLabel,
    limitsFrom, fullName, dur, isDouble, reqMin, covEnd, maxDaily, maxFor, isWeekend, isLongWeekday, isRigidAfternoon, isHybridAfternoon, isLongWithoutRush, makeCtx, shiftsOf, absenceOn, isRest, isAvail, limitOf, fitsLimit, proposeFor, proposeSwap, started, isTrainee, canClose, worked, doubleWorked, target, coverageMin, deficitOf, validate, generate, forecastPeople, forecastDay, vlhHourGC, vlhNeeds, AFF_TIPI, affLabel, affDone, affFinished,
  };
  if (typeof module !== 'undefined') module.exports = root.Turni;
})(typeof window !== 'undefined' ? window : globalThis);
