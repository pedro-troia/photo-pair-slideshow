'use strict';
const $ = id => document.getElementById(id);
let photos = [], slides = [], singles = new Set(), thumbs = [], index = 0, busy = false, revision = 0;
const status = s => $('status').textContent = s;
const buttons = ['shuffle', 'zip', 'video', 'prev', 'next'];

function controls() {
  for (const id of buttons)
    $(id).disabled = busy || !photos.length;
  for (const id of ['folder', 'files', 'resolution', 'bg', 'seconds'])
    $(id).disabled = busy;
  for (const el of $('gallery').querySelectorAll('input'))
    el.disabled = busy;
}

function randomize(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function shuffle() {
  const paired = randomize(photos.filter(f => !singles.has(f)));
  slides = [];
  for (let i = 0; i < paired.length; i += 2)
    slides.push(paired.slice(i, i + 2));
  for (const f of singles)
    slides.push([f]);
  randomize(slides);
  index = 0;
  summary();
  preview();
}

function summary() {
  $('selectionCount').textContent = `${singles.size} marked individual · ${slides.length} slides`;
}

function gallery() {
  const root = $('gallery');
  root.replaceChildren();
  thumbs.forEach(URL.revokeObjectURL);
  thumbs = [];
  for (const f of photos) {
    const label = document.createElement('label');
    label.className = 'photo';
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = f.name;
    img.src = URL.createObjectURL(f);
    thumbs.push(img.src);
    const name = document.createElement('span');
    name.textContent = f.name;
    name.title = f.name;
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = singles.has(f);
    check.onchange = () => {
      if (check.checked)
        singles.add(f);
      else
        singles.delete(f);
      shuffle();
    };
    const line = document.createElement('span');
    line.append(check, ' Display individually');
    label.append(img, name, line);
    root.append(label);
  }
}

async function load(files) {
  busy = true;
  controls();
  photos = [];
  singles.clear();
  slides = [];
  let skipped = 0;
  for (const f of files) {
    if (!/\.(jpe?g|png|webp|heic|heif|avif|gif|bmp)$/i.test(f.name) && !f.type.startsWith('image/'))
      continue;
    try {
      const b = await createImageBitmap(f);
      b.close();
      photos.push(f);
    }
    catch {
      skipped++;
    }
  }
  busy = false;
  controls();
  gallery();
  shuffle();
  status(`${photos.length} photos loaded, ${slides.length} slides. ${skipped} unreadable images skipped.`);
}

function config() {
  return { width: Number($('resolution').value), bg: $('bg').value, seconds: Math.max(1, Math.min(60, Number($('seconds').value) || 7)) };
}

async function draw(canvas, i, c) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, w, h);
  const pair = slides[i] || [];
  const imgs = await Promise.all(pair.map(f => createImageBitmap(f)));
  try {
    const slot = imgs.length === 1 ? w : w / 2;
    imgs.forEach((b, j) => {
      const scale = Math.min(slot / b.width, h / b.height);
      const bw = b.width * scale, bh = b.height * scale;
      const center = imgs.length === 1 ? w / 2 : slot * (j + 0.5);
      ctx.drawImage(b, center - bw / 2, (h - bh) / 2, bw, bh);
    });
  }
  finally {
    imgs.forEach(b => b.close());
  }
}

async function preview() {
  const token = ++revision;
  const temp = document.createElement('canvas');
  temp.width = 960;
  temp.height = 540;
  try {
    await draw(temp, index, config());
    if (token !== revision)
      return;
    $('preview').getContext('2d').drawImage(temp, 0, 0);
    $('counter').textContent = photos.length ? `${index + 1} / ${slides.length}` : '0 / 0';
  }
  catch (e) {
    status(e.message);
  }
}

function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function canvasFor(c) {
  const canvas = document.createElement('canvas');
  canvas.width = c.width;
  canvas.height = c.width * 9 / 16;
  return canvas;
}

async function run(fn) {
  busy = true;
  controls();
  try {
    await fn();
  }
  catch (e) {
    status('Export failed: ' + e.message);
  }
  finally {
    busy = false;
    controls();
  }
}
$('folder').onchange = e => load(e.target.files);
$('files').onchange = e => load(e.target.files);
$('shuffle').onclick = shuffle;
$('prev').onclick = () => {
  index = Math.max(0, index - 1);
  preview();
};
$('next').onclick = () => {
  index = Math.min(slides.length - 1, index + 1);
  preview();
};
for (const id of ['resolution', 'bg'])
  $(id).onchange = preview;
$('zip').onclick = () => run(async () => {
  if (!window.JSZip)
    throw Error('ZIP library unavailable. Check your internet connection.');
  const zip = new JSZip(), c = config(), canvas = canvasFor(c), n = slides.length;
  for (let i = 0; i < n; i++) {
    await draw(canvas, i, c);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .94));
    if (!blob)
      throw Error('JPEG encoding failed');
    zip.file(`slide-${String(i + 1).padStart(5, '0')}.jpg`, blob);
    status(`Creating JPG ${i + 1}/${n}`);
  }
  download(await zip.generateAsync({ type: 'blob' }), 'photo-pairs.zip');
  status('ZIP ready.');
});
$('video').onclick = () => run(async () => {
  if (!window.MediaRecorder)
    throw Error('Video recording unsupported');
  const c = config(), canvas = canvasFor(c), n = slides.length;
  const mime = ['video/mp4;codecs=avc1.420034', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  if (!mime)
    throw Error('No supported video format');
  await draw(canvas, 0, c);
  const stream = canvas.captureStream(25), chunks = [];
  let rec;
  try {
    rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: c.width === 3840 ? 16000000 : 6000000 });
    const done = new Promise((resolve, reject) => {
      rec.ondataavailable = e => {
        if (e.data.size)
          chunks.push(e.data);
      };
      rec.onstop = resolve;
      rec.onerror = e => reject(e.error || Error('Recording failed'));
    });
    done.catch(() => {
    });
    rec.start(1000);
    for (let i = 0; i < n; i++) {
      if (i)
        await draw(canvas, i, c);
      status(`Recording slide ${i + 1}/${n}. Keep tab open.`);
      await new Promise(r => setTimeout(r, c.seconds * 1000));
    }
    rec.stop();
    await done;
    const type = rec.mimeType || mime;
    download(new Blob(chunks, { type }), type.includes('mp4') ? 'slideshow.mp4' : 'slideshow.webm');
    status('Video ready. Test playback and loop on your TV.');
  }
  finally {
    if (rec && rec.state !== 'inactive')
      rec.stop();
    stream.getTracks().forEach(t => t.stop());
  }
});
controls();
