/*
 * Modifiche al lineare e alla VLH del giorno fatte dai manager (senza la password del locale).
 *
 * Ogni manager vede una copia dei turni pubblicati. Quando cambia qualcosa non riscrive i dati del locale: aggiunge una
 * riga a un registro del giorno, online e cifrato con una chiave che hanno solo i manager. Gli altri manager leggono le
 * righe nuove; chi fa gli orari, quando apre il programma, le porta nei turni veri. Qui ci sono solo le regole
 * (cosa si può cambiare, come si applica, come si racconta); l'invio è in index.html.
 *
 * Un giorno è una lista di voci "chiave → valore":
 *   e:12  turni della persona 12      m:3   turno del manager 3      a:12  assenza di quel solo giorno (tipo)
 *   xe:12 / xm:3  turni barrati con la X (malato, assente)           vn:18 nomi nelle postazioni VLH delle 18    gc:18 clienti delle 18
 */
(function (root) {
  'use strict';
  const T = root.Turni;
  const FUORI = new Set(['id', 'employeeId', 'managerId', 'day']);
  const pulito = (s) => Object.fromEntries(Object.keys(s).filter((k) => !FUORI.has(k) && s[k] !== undefined && s[k] !== false).sort().map((k) => [k, s[k]]));
  const ordina = (l) => l.sort((a, b) => !!a.doppio - !!b.doppio || a.start - b.start);

  /** Le voci di un giorno: { chiave: valore }. */
  function voci(st, day) {
    const iso = T.toIso(day), out = {}, add = (k, s) => { (out[k] = out[k] || []).push(pulito(s)); };
    for (const s of st.shifts || []) if (s.day === day) add('e:' + s.employeeId, s);
    for (const s of st.mgrShifts || []) if (s.day === day) add('m:' + s.managerId, s);
    for (const x of (st.assTurni || {})[iso] || []) add((x.m ? 'xm:' : 'xe:') + x.p, x.s);
    for (const k of Object.keys(out)) ordina(out[k]);
    for (const a of st.absences || []) if (a.from === day && a.to === day && a.type !== 'CHIUSURA') out['a:' + a.employeeId] = a.type;
    for (const [h, v] of Object.entries((st.vlhNomi || {})[iso] || {})) if (Object.keys(v).length) out['vn:' + h] = { ...v };
    for (const [h, v] of Object.entries((st.vlhGC || {})[iso] || {})) out['gc:' + h] = v;
    return out;
  }
  /** Cosa è cambiato tra due liste di voci: { chiave: valore nuovo (null = tolto) }. */
  function differenze(prima, dopo) {
    const out = {};
    for (const k of new Set([...Object.keys(prima), ...Object.keys(dopo)])) if (JSON.stringify(prima[k]) !== JSON.stringify(dopo[k])) out[k] = dopo[k] === undefined ? null : dopo[k];
    return out;
  }

  const persona = (st, id) => (st.employees || []).find((x) => x.id === id);
  const mgr = (st, id) => (st.managers || []).find((x) => x.id === id);
  const intero = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
  /** Tiene solo le voci sensate: arrivano da fuori, quindi si controlla tutto (persone che esistono, orari veri…). */
  function controlla(st, ch) {
    const out = {};
    if (!ch || typeof ch !== 'object') return out;
    for (const [k, v] of Object.entries(ch).slice(0, 200)) {
      const m = /^(e|m|a|xe|xm|vn|gc):(\d{1,9})$/.exec(k); if (!m) continue;
      const t = m[1], id = +m[2];
      if (t === 'vn' || t === 'gc') {
        if (id > 31) continue;
        if (v === null) out[k] = null;
        else if (t === 'gc') { if (intero(v, 0, 5000)) out[k] = v; }
        else if (typeof v === 'object' && !Array.isArray(v)) out[k] = Object.fromEntries(Object.entries(v).filter(([c, p]) => /^[\w .+/-]{1,40}$/.test(c) && intero(p, 0, 1e9)).slice(0, 80));
        continue;
      }
      if (t === 'a') { if ((persona(st, id) || mgr(st, id)) && (v === null || (T.ABSENCE_TYPES[v] && v !== 'CHIUSURA'))) out[k] = v; continue; }
      const eMgr = t === 'm' || t === 'xm';
      if (!(eMgr ? mgr(st, id) : persona(st, id))) continue;
      if (v === null) { out[k] = null; continue; }
      if (!Array.isArray(v) || v.length > 4) continue;
      const l = v.filter((s) => s && intero(s.start, 0, 2160) && intero(s.end, 0, 2160) && s.end > s.start && (eMgr || T.STATIONS[s.station]))
        .map((s) => pulito(eMgr ? { start: s.start, end: s.end, ...(typeof s.role === 'string' ? { role: s.role.slice(0, 4) } : {}) } : { start: s.start, end: s.end, station: s.station, doppio: !!s.doppio, aff: s.aff ? true : undefined }));
      if (l.length === v.length) out[k] = l;
    }
    return out;
  }

  /** Porta le voci cambiate nei dati. newId = come si creano i numeri dei turni nuovi. */
  function applica(st, day, ch, newId) {
    const iso = T.toIso(day);
    const turni = (campo, chi, id, l) => {
      const vecchi = ordina((st[campo] || []).filter((s) => s[chi] === id && s.day === day));
      st[campo] = (st[campo] || []).filter((s) => !(s[chi] === id && s.day === day))
        .concat((l || []).map((s, i) => ({ ...(chi === 'employeeId' ? { doppio: false } : {}), ...s, id: vecchi[i] && vecchi[i].id != null ? vecchi[i].id : newId(), [chi]: id, day })));
    };
    const mappa = (campo, h, v) => {
      st[campo] = st[campo] || {}; const o = st[campo][iso] = st[campo][iso] || {};
      if (v === null) delete o[h]; else o[h] = v;
      if (!Object.keys(o).length) delete st[campo][iso];
    };
    for (const [k, v] of Object.entries(ch)) {
      const [t, n] = k.split(':'), id = +n;
      if (t === 'e') turni('shifts', 'employeeId', id, v);
      else if (t === 'm') turni('mgrShifts', 'managerId', id, v);
      else if (t === 'a') {
        st.absences = (st.absences || []).filter((a) => !(a.employeeId === id && a.from === day && a.to === day && a.type !== 'CHIUSURA'));
        if (v) st.absences.push({ id: newId(), employeeId: id, from: day, to: day, type: v, note: '' });
      } else if (t === 'xe' || t === 'xm') {
        const m = t === 'xm'; st.assTurni = st.assTurni || {};
        const l = (st.assTurni[iso] || []).filter((x) => !(x.p === id && !!x.m === m)).concat((v || []).map((s) => ({ p: id, ...(m ? { m: true } : {}), s })));
        if (l.length) st.assTurni[iso] = l; else delete st.assTurni[iso];
      } else if (t === 'vn') mappa('vlhNomi', n, v);
      else if (t === 'gc') mappa('vlhGC', n, v);
    }
  }

  /** Racconta le modifiche in parole semplici (una riga per persona). prima = voci del giorno prima della modifica. */
  function racconta(st, prima, ch) {
    const out = [], ore = (l) => (l && l.length ? l.map((s) => `${T.fmtTime(s.start)}–${T.fmtTime(s.end)}`).join(' e ') : 'nessun turno');
    const nome = (id, m) => { const p = m ? mgr(st, id) : persona(st, id) || mgr(st, id); return p ? T.fullName(p) : '?'; };
    const vlh = [], gc = [];
    for (const [k, v] of Object.entries(ch)) {
      const [t, n] = k.split(':'), id = +n;
      if (t === 'a') out.push(`${nome(id)}: ${v ? T.absenceInfo(v).label.toLowerCase() : `non è più in ${T.absenceInfo(prima[k]).label.toLowerCase()}, turno rimesso`}`);
      else if (t === 'e' || t === 'm') {
        if (('a:' + id) in ch) continue;
        const p = prima[k], st1 = p && v && p.length === 1 && v.length === 1 && t === 'e' && p[0].station !== v[0].station ? ` (${T.STATIONS[p[0].station].short} → ${T.STATIONS[v[0].station].short})` : '';
        out.push(`${nome(id, t === 'm')}: ${ore(p)} → ${ore(v)}${st1}`);
      } else if (t === 'vn') vlh.push(n); else if (t === 'gc') gc.push(`${n}:00${v === null ? '' : ' = ' + v}`);
    }
    if (vlh.length) out.push(`VLH: nomi spostati alle ${vlh.map((h) => h + ':00').join(', ')}`);
    if (gc.length) out.push(`VLH: clienti ${gc.join(', ')}`);
    return out;
  }

  /** Mette la X: i turni della persona in quei giorni escono dal lineare ma restano scritti, barrati. */
  function barra(st, id, da, a) {
    st.assTurni = st.assTurni || {};
    const via = (campo, chi, m) => {
      const l = (st[campo] || []).filter((s) => s[chi] === id && s.day >= da && s.day <= a);
      for (const s of l) { const iso = T.toIso(s.day); (st.assTurni[iso] = st.assTurni[iso] || []).push({ p: id, ...(m ? { m: true } : {}), s: pulito(s) }); }
      st[campo] = (st[campo] || []).filter((s) => !l.includes(s));
      return l.length;
    };
    return via('shifts', 'employeeId', false) + via('mgrShifts', 'managerId', true);
  }
  /** Toglie la X e rimette i turni di prima (se nel frattempo la persona non ne ha già uno). */
  function sbarra(st, id, da, a, newId) {
    for (const iso of Object.keys(st.assTurni || {})) {
      const day = T.toDay(iso); if (day < da || day > a) continue;
      const suoi = st.assTurni[iso].filter((x) => x.p === id); if (!suoi.length) continue;
      const libero = !(st.shifts || []).some((s) => s.employeeId === id && s.day === day) && !(st.mgrShifts || []).some((s) => s.managerId === id && s.day === day);
      if (libero) for (const x of suoi) { if (x.m) st.mgrShifts.push({ ...x.s, id: newId(), managerId: id, day }); else st.shifts.push({ doppio: false, ...x.s, id: newId(), employeeId: id, day }); }
      st.assTurni[iso] = st.assTurni[iso].filter((x) => x.p !== id);
      if (!st.assTurni[iso].length) delete st.assTurni[iso];
    }
  }
  /** Turni barrati di un giorno, pronti da disegnare: { …turno, x: 'Malattia' }. */
  function barrati(st, day) {
    return ((st.assTurni || {})[T.toIso(day)] || []).filter((x) => (x.m ? mgr(st, x.p) : persona(st, x.p))).map((x) => {
      const a = (st.absences || []).find((y) => y.employeeId === x.p && day >= y.from && day <= y.to);
      return { ...x.s, [x.m ? 'managerId' : 'employeeId']: x.p, day, x: a ? T.absenceInfo(a.type).label : 'Assente' };
    });
  }
  /** Nome del documento online: lo può ricavare solo chi ha la chiave. rid = `lin-2026-12-21-<impronta>-0`, `-1`, … */
  async function indirizzo(chiave, iso) {
    const h = await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`turni-lineare|${chiave}|${iso}`));
    return `lin-${iso}-${Array.from(new Uint8Array(h)).slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}-`;
  }
  const RID = /^lin-(\d{4}-\d\d-\d\d)-([0-9a-f]{24})-(\d{1,4})$/;

  root.TurniModifiche = { voci, differenze, controlla, applica, racconta, barra, sbarra, barrati, indirizzo, RID };
  if (typeof module !== 'undefined') module.exports = root.TurniModifiche;
})(typeof window !== 'undefined' ? window : globalThis);
