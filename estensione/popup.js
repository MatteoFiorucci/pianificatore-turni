// Finestrella dell'icona: dice se i nomi di oggi sono arrivati da Edison e come si usa l'estensione.
(async () => {
  const api = globalThis.browser || globalThis.chrome;
  const d = new Date(), due = (n) => String(n).padStart(2, '0'), oggi = `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
  // permesso di entrare nelle pagine di SmartBusiness (Chrome a volte lo dà solo alla pagina aperta)
  const SBP = { origins: ['https://*.smart-business.info/*'] };
  try {
    if (!(await api.permissions.contains(SBP))) {
      document.getElementById('permesso').style.display = '';
      document.getElementById('consenti').addEventListener('click', async () => {
        const ok = await api.permissions.request(SBP);
        document.getElementById('permesso').innerHTML = ok ? '✅ Fatto. Ora <b>ricarica la pagina di SmartBusiness</b>.' : 'Permesso non dato.';
      });
    }
  } catch (e) { /* niente */ }
  const s = await api.storage.local.get(null), m = s.mgr && s.mgr.iso === oggi ? s.mgr : null;
  const n = Object.keys(s).filter((k) => k.startsWith('chk:' + oggi)).length;
  const esc = (x) => String(x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  document.getElementById('stato').innerHTML = m
    ? `<span class="ok">✅ Nomi di oggi arrivati da Edison</span>${m.locale ? ' · ' + esc(m.locale) : ''}<br>Apertura: <b>${esc(m.A || '—')}</b><br>Chiusura: <b>${esc(m.C || '—')}</b>${n ? `<br>Tabelle copiate oggi: <b>${n}</b>` : ''}`
    : '<span class="no">⚠️ Nomi di oggi non ancora arrivati.</span><br>Apri Edison nel Giornaliero di oggi su questo computer.';
  document.getElementById('ver').textContent = 'v' + api.runtime.getManifest().version;
  document.getElementById('sb').addEventListener('click', () => { api.tabs.create({ url: 'https://www.smart-business.info/' }); window.close(); });
})();
