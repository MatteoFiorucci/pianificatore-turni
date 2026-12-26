// Edison – Checklist Turno: ponte tra la pagina di Edison e l'estensione.
// Edison manda i manager di oggi (per la checklist); l'estensione rimanda a Edison le tabelle lette dalla checklist.
// Parla solo con la pagina stessa (stessa finestra, stessa origine).
(() => {
  const api = globalThis.browser || globalThis.chrome;
  if (!api || !api.storage) return;
  const VERS = api.runtime.getManifest().version;
  const segna = () => { if (document.documentElement) document.documentElement.dataset.edisonEstensione = VERS; };
  segna(); // così Edison sa che l'estensione c'è (anche se la pagina non era ancora pronta)
  const manda = (msg) => window.postMessage(Object.assign({ da: 'edison-estensione' }, msg), location.origin);
  const tabelle = async () => {
    const tutto = await api.storage.local.get(null);
    manda({ tipo: 'tabelle', lista: Object.keys(tutto).filter((k) => k.startsWith('chk:')).map((k) => Object.assign({ chiave: k }, tutto[k])) });
  };
  window.addEventListener('message', async (ev) => {
    const d = ev.data;
    if (ev.source !== window || ev.origin !== location.origin || !d || d.da !== 'edison-app') return;
    if (d.tipo === 'manager') {
      await api.storage.local.set({ mgr: { iso: String(d.iso || ''), A: String(d.A || ''), C: String(d.C || ''), locale: String(d.locale || ''), fasce: d.fasce || null } });
    } else if (d.tipo === 'chiedi') tabelle();
    else if (d.tipo === 'togli' && typeof d.chiave === 'string' && d.chiave.startsWith('chk:')) await api.storage.local.remove(d.chiave);
  });
  api.storage.onChanged.addListener((ch, area) => { if (area === 'local' && Object.keys(ch).some((k) => k.startsWith('chk:'))) tabelle(); });
  // le tabelle più vecchie di 7 giorni si tolgono da sole
  api.storage.local.get(null).then((tutto) => {
    const lim = Date.now() - 7 * 864e5, via = Object.keys(tutto).filter((k) => k.startsWith('chk:') && (tutto[k].salvato || 0) < lim);
    if (via.length) api.storage.local.remove(via);
  });
  const pronta = () => { segna(); manda({ tipo: 'pronta', versione: VERS }); };
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', pronta); else pronta();
})();
