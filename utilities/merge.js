// Merge PDFs in the browser with pdf-lib. Files are read locally and never uploaded.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var drop = $('drop'), input = $('file-input'), listEl = $('files'), form = $('merge-form');
  var nameInput = $('out-name'), button = $('merge-btn'), status = $('status');
  var files = [];   // { name, size, pages, bytes }
  var dragFrom = -1;

  function fmtSize(n) {
    return n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  function setStatus(msg, isError) { status.textContent = msg; status.classList.toggle('is-error', !!isError); }

  function update() {
    listEl.textContent = '';
    files.forEach(function (f, i) {
      var li = document.createElement('li');
      li.className = 'file';
      li.draggable = true;

      var n = document.createElement('span');
      n.className = 'file-num'; n.textContent = i + 1;
      var name = document.createElement('span');
      name.className = 'file-name'; name.textContent = f.name;
      var meta = document.createElement('span');
      meta.className = 'file-meta';
      meta.textContent = f.pages + (f.pages === 1 ? ' page, ' : ' pages, ') + fmtSize(f.size);

      var actions = document.createElement('span');
      actions.className = 'file-actions';
      actions.appendChild(btn('Up', 'Move ' + f.name + ' up', i === 0, function () { move(i, i - 1); }));
      actions.appendChild(btn('Down', 'Move ' + f.name + ' down', i === files.length - 1, function () { move(i, i + 1); }));
      actions.appendChild(btn('Remove', 'Remove ' + f.name, false, function () { files.splice(i, 1); update(); }));

      li.addEventListener('dragstart', function (e) { dragFrom = i; li.classList.add('is-dragging'); e.dataTransfer.effectAllowed = 'move'; });
      li.addEventListener('dragend', function () { dragFrom = -1; li.classList.remove('is-dragging'); });
      li.addEventListener('dragover', function (e) { if (dragFrom >= 0) { e.preventDefault(); li.classList.add('is-target'); } });
      li.addEventListener('dragleave', function () { li.classList.remove('is-target'); });
      li.addEventListener('drop', function (e) {
        if (dragFrom < 0) return;
        e.preventDefault(); e.stopPropagation();
        move(dragFrom, i);
      });

      li.appendChild(n); li.appendChild(name); li.appendChild(meta); li.appendChild(actions);
      listEl.appendChild(li);
    });

    var pages = files.reduce(function (s, f) { return s + f.pages; }, 0);
    button.disabled = files.length < 2;
    button.textContent = files.length >= 2 ? 'Merge ' + files.length + ' PDFs' : 'Merge PDFs';
    if (!status.classList.contains('is-error') || !files.length) {
      setStatus(files.length < 2 ? 'Add at least two PDFs to merge.' :
        files.length + ' PDFs, ' + pages + ' pages in total. Drag them or use Up and Down to change the order.');
    }
  }

  function btn(label, aria, disabled, onClick) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'file-btn'; b.textContent = label;
    b.setAttribute('aria-label', aria); b.disabled = disabled;
    b.addEventListener('click', onClick);
    return b;
  }

  function move(from, to) {
    if (to < 0 || to >= files.length || from === to) return;
    var f = files.splice(from, 1)[0];
    files.splice(to, 0, f);
    update();
  }

  async function add(list) {
    var bad = [];
    for (var i = 0; i < list.length; i++) {
      var file = list[i];
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { bad.push(file.name + ' is not a PDF'); continue; }
      try {
        var bytes = await file.arrayBuffer();
        var doc = await PDFLib.PDFDocument.load(bytes);
        files.push({ name: file.name, size: file.size, pages: doc.getPageCount(), bytes: bytes });
      } catch (e) {
        bad.push(file.name + ' could not be read (it may be password-protected or damaged)');
      }
    }
    status.classList.remove('is-error');
    update();
    if (bad.length) setStatus('Skipped: ' + bad.join('; ') + '.', true);
    if (files.length === 1 && !bad.length) nameInput.value = files[0].name.replace(/\.pdf$/i, '') + '-merged';
  }

  input.addEventListener('change', function () { var picked = Array.from(input.files); input.value = ''; add(picked); });

  ['dragenter', 'dragover'].forEach(function (t) {
    drop.addEventListener(t, function (e) { if (dragFrom < 0) { e.preventDefault(); drop.classList.add('is-over'); } });
  });
  ['dragleave', 'drop'].forEach(function (t) {
    drop.addEventListener(t, function () { drop.classList.remove('is-over'); });
  });
  drop.addEventListener('drop', function (e) {
    if (dragFrom >= 0) return;
    e.preventDefault();
    add(Array.from(e.dataTransfer.files));
  });
  // Dropping a file anywhere else on the page should not navigate away from it.
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('drop', function (e) { e.preventDefault(); });

  function cleanName(s) {
    s = s.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s || 'merged';
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (files.length < 2) return;
    var name = cleanName(nameInput.value) + '.pdf';
    button.disabled = true;
    setStatus('Merging…');
    try {
      var out = await PDFLib.PDFDocument.create();
      for (var i = 0; i < files.length; i++) {
        var src = await PDFLib.PDFDocument.load(files[i].bytes);
        var pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach(function (p) { out.addPage(p); });
      }
      var bytes = await out.save();
      var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      setStatus('Merged ' + files.length + ' PDFs (' + out.getPageCount() + ' pages) into ' + name + '.');
    } catch (err) {
      setStatus('The merge failed: ' + (err && err.message ? err.message : 'unknown error') + '.', true);
    }
    button.disabled = files.length < 2;
  });

  update();
})();
