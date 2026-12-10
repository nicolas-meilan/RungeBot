// The loading screen's text in the system's language. The main process adds ?restarting=1 after a crash.
const spanish = navigator.language.toLowerCase().startsWith('es');
const restarting = new URLSearchParams(window.location.search).has('restarting');
const texts = spanish
  ? { starting: 'Iniciando…', restarting: 'Reiniciando el servidor…' }
  : { starting: 'Starting…', restarting: 'Restarting the server…' };
document.documentElement.lang = spanish ? 'es' : 'en';
document.getElementById('status').textContent = restarting ? texts.restarting : texts.starting;
