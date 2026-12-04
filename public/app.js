(function () {
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-print]');
    if (t) { e.preventDefault(); window.print(); return; }
    var c = e.target.closest('[data-copy]');
    if (c) {
      e.preventDefault();
      var el = document.getElementById(c.getAttribute('data-copy'));
      if (el && navigator.clipboard) {
        navigator.clipboard.writeText(el.innerText.trim()).then(function () {
          var old = c.textContent; c.textContent = 'Copiado'; setTimeout(function () { c.textContent = old; }, 1600);
        });
      }
    }
  });
  document.addEventListener('submit', function (e) {
    var f = e.target.closest('form[data-confirm]');
    if (f && !window.confirm(f.getAttribute('data-confirm'))) e.preventDefault();
  });

  // Horários ao vivo no fuso do navegador do aluno
  var loc = { pt: 'pt-PT', es: 'es-ES', en: 'en-GB' }[document.documentElement.lang] || 'pt-PT';
  document.querySelectorAll('time[data-local]').forEach(function (el) {
    var d = new Date(el.getAttribute('datetime'));
    if (!isNaN(d)) el.textContent = d.toLocaleString(loc, { dateStyle: 'full', timeStyle: 'short' });
  });
  // Cronômetro da prova: envia sozinho quando o tempo acaba
  var timer = document.querySelector('[data-deadline]');
  if (timer) {
    var end = Number(timer.getAttribute('data-deadline'));
    var form = document.getElementById(timer.getAttribute('data-form'));
    var clock = timer.querySelector('[data-clock]');
    var sent = false;
    var tick = function () {
      var left = Math.max(0, Math.round((end - Date.now()) / 1000));
      var m = Math.floor(left / 60), sec = left % 60;
      clock.textContent = (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
      if (left <= 0 && !sent && form) { sent = true; form.submit(); }
    };
    tick(); setInterval(tick, 1000);
  }

  // Campos de data do painel: mostram no fuso do navegador e enviam o deslocamento
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  document.querySelectorAll('input[data-utc]').forEach(function (el) {
    var d = new Date(el.getAttribute('data-utc'));
    if (!isNaN(d)) el.value = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  });
  document.querySelectorAll('form[data-tzform]').forEach(function (f) {
    f.addEventListener('submit', function () {
      var inp = f.querySelector('input[type=datetime-local]');
      var tz = f.querySelector('input[data-tz]');
      if (inp && tz) {
        var d = inp.value ? new Date(inp.value) : new Date();
        tz.value = String(d.getTimezoneOffset());
      }
    });
  });
})();

document.addEventListener('click',function(e){var b=e.target.closest('[data-menu-toggle]');if(b){document.body.classList.toggle('menu-open');}});

document.addEventListener('click',function(e){var b=e.target.closest('[data-theme-toggle]');if(!b)return;var d=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=d;try{localStorage.setItem('theme',d);}catch(x){}});

// Área de arrastar e soltar arquivos (montador de curso)
document.querySelectorAll('[data-dropzone]').forEach(function (z) {
  var input = z.querySelector('input[type=file]'), names = z.querySelector('.dz-names');
  function show() {
    var f = input.files, out = [];
    for (var i = 0; i < f.length; i++) out.push(f[i].name + ' (' + (f[i].size >= 1048576 ? (f[i].size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f[i].size / 1024)) + ' KB') + ')');
    names.textContent = out.join(' · ');
    z.classList.toggle('has-files', f.length > 0);
  }
  input.addEventListener('change', show);
  ['dragenter', 'dragover'].forEach(function (ev) { z.addEventListener(ev, function (e) { e.preventDefault(); z.classList.add('drag'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { z.addEventListener(ev, function (e) { e.preventDefault(); z.classList.remove('drag'); }); });
  z.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) { input.files = e.dataTransfer.files; show(); } });
});
document.querySelectorAll('form.dz-form').forEach(function (f) {
  f.addEventListener('submit', function () { var b = f.querySelector('button[type=submit]'); if (b) { b.disabled = true; b.textContent = b.getAttribute('data-busy') || '...'; } });
});
