/* ============================================================
   Flash & Frame — Retro Photobooth
   app.js
   ============================================================ */

'use strict';

// ── State ────────────────────────────────────────────────────
let mode          = 'polaroid';
let currentFilter = 'vintage';
let stream        = null;
let stripShots    = [];   // array of ImageBitmap / canvas for strip mode
let finalCanvas   = null; // the last rendered output canvas

// ── DOM Refs ─────────────────────────────────────────────────
const video       = document.getElementById('cam');
const noCamEl     = document.getElementById('no-cam');
const flashEl     = document.getElementById('flash');
const counterEl   = document.getElementById('counter-el');
const shutterBtn  = document.getElementById('shutter-btn');
const stripCount  = document.getElementById('strip-count');
const shotN       = document.getElementById('shot-n');
const resultWrap  = document.getElementById('result-wrap');
const dlBtn       = document.getElementById('dl-btn');
const outputLabel = document.getElementById('output-label');

// ── Year in footer ────────────────────────────────────────────
document.getElementById('yr').textContent = new Date().getFullYear();

// ── Camera ───────────────────────────────────────────────────
async function startCam() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false
    });
    video.srcObject = stream;
    video.style.display = 'block';
    noCamEl.style.display = 'none';
  } catch (err) {
    console.warn('Camera unavailable:', err);
    video.style.display = 'none';
    noCamEl.style.display = 'flex';
  }
}

document.getElementById('enable-cam-btn').addEventListener('click', startCam);
startCam();

// ── Mode Selection ────────────────────────────────────────────
document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    mode = btn.dataset.mode;
    document.querySelectorAll('.mode-btn').forEach(b => {
      b.classList.remove('active');
      b.setAttribute('aria-pressed', 'false');
    });
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');

    outputLabel.textContent = mode === 'polaroid' ? 'Polaroid Preview' : 'Photo Strip Preview';
    stripCount.style.display = mode === 'strip' ? 'block' : 'none';

    // Reset
    stripShots = [];
    shotN.textContent = '0';
    finalCanvas = null;
    dlBtn.style.display = 'none';
    resultWrap.innerHTML = '<div class="empty-state">Awaiting your shot&hellip;</div>';
  });
});

// ── Filter Selection ──────────────────────────────────────────
document.querySelectorAll('.filter-pill').forEach(pill => {
  pill.addEventListener('click', () => {
    currentFilter = pill.dataset.filter;
    document.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
  });
});

// ── Filter Logic ──────────────────────────────────────────────
function applyFilter(ctx, w, h) {
  if (currentFilter === 'none') return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];

    if (currentFilter === 'vintage') {
      // warm sepia tone + slight vignette-ready contrast
      r = Math.min(255, r * 1.08 + 18);
      g = Math.min(255, g * 0.96 + 8);
      b = Math.min(255, b * 0.74);
    } else if (currentFilter === 'bw') {
      const grey = 0.299 * r + 0.587 * g + 0.114 * b;
      r = g = b = grey;
    } else if (currentFilter === 'warm') {
      r = Math.min(255, r * 1.18);
      g = Math.min(255, g * 1.04);
      b = Math.min(255, b * 0.82);
    } else if (currentFilter === 'fade') {
      // lift shadows, pull down highlights
      r = Math.min(255, r * 0.82 + 34);
      g = Math.min(255, g * 0.82 + 34);
      b = Math.min(255, b * 0.82 + 34);
    }

    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }

  ctx.putImageData(imgData, 0, 0);
}

// Soft vignette on top of the image
function applyVignette(ctx, w, h) {
  const grad = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, h * 0.85);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

// ── Capture a Frame from Video ────────────────────────────────
function captureFrame(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // mirror to match natural selfie orientation
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, w, h);
  ctx.restore();

  applyFilter(ctx, w, h);
  applyVignette(ctx, w, h);

  return c;
}

// ── Flash ─────────────────────────────────────────────────────
function flashEffect() {
  flashEl.classList.add('go');
  setTimeout(() => {
    flashEl.classList.remove('go');
    flashEl.classList.add('fade');
  }, 80);
  setTimeout(() => flashEl.classList.remove('fade'), 550);
}

// ── Countdown then shoot ──────────────────────────────────────
function countdownThen(n, cb) {
  if (n < 0) { flashEffect(); setTimeout(cb, 160); return; }

  counterEl.textContent = n === 0 ? '📸' : n;
  counterEl.classList.remove('show');
  // Force reflow to restart animation
  void counterEl.offsetWidth;
  counterEl.classList.add('show');

  setTimeout(() => countdownThen(n - 1, cb), n === 0 ? 400 : 700);
}

// ── Shutter Trigger ───────────────────────────────────────────
shutterBtn.addEventListener('click', () => {
  if (!stream) { startCam(); return; }

  shutterBtn.disabled = true;
  countdownThen(3, () => {
    doCapture();
    shutterBtn.disabled = false;
  });
});

function doCapture() {
  if (mode === 'polaroid') {
    const frame = captureFrame(720, 540);
    renderPolaroid(frame);
  } else {
    const frame = captureFrame(480, 360);
    stripShots.push(frame);
    if (stripShots.length > 3) stripShots.shift();
    shotN.textContent = stripShots.length;
    renderStrip();
  }
}

// ── Render Polaroid ───────────────────────────────────────────
function renderPolaroid(frameCanvas) {
  const BORDER = 12;
  const BOTTOM = 56;
  const IW = 400, IH = 300;
  const W = IW + BORDER * 2;
  const H = IH + BORDER + BOTTOM;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Polaroid background (slightly off-white, aged)
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(0, 0, W, H);

  // Subtle inner shadow on edges
  const edgeShadow = ctx.createLinearGradient(0, 0, 0, 20);
  edgeShadow.addColorStop(0, 'rgba(0,0,0,0.12)');
  edgeShadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = edgeShadow;
  ctx.fillRect(0, 0, W, 20);

  // Draw photo
  ctx.drawImage(frameCanvas, BORDER, BORDER, IW, IH);

  // Subtle scratches / texture lines on the photo
  ctx.globalAlpha = 0.03;
  for (let i = 0; i < 8; i++) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const x = Math.random() * IW + BORDER;
    ctx.moveTo(x, BORDER);
    ctx.lineTo(x + (Math.random() - 0.5) * 20, BORDER + IH);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Date stamp on the white area
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const now = new Date();
  const dateStr = `${months[now.getMonth()]} ${now.getFullYear()}`;

  ctx.font = "italic 15px 'Georgia', serif";
  ctx.fillStyle = '#7a6050';
  ctx.textAlign = 'center';
  ctx.fillText(dateStr, W / 2, H - 14);

  // Faint border on the polaroid
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

  finalCanvas = c;

  // ── Render to DOM ──
  resultWrap.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'polaroid-frame';

  const img = document.createElement('img');
  img.src = c.toDataURL('image/jpeg', 0.92);
  img.alt = 'Your polaroid photo';
  wrap.appendChild(img);

  resultWrap.appendChild(wrap);
  dlBtn.style.display = 'inline-block';
}

// ── Render Photo Strip ────────────────────────────────────────
function renderStrip() {
  if (stripShots.length === 0) return;

  const PAD = 8, GAP = 5;
  const SW = 200, SH = 150;
  const ROWS = 3;
  const W = SW + PAD * 2;
  const H = PAD * 2 + ROWS * SH + (ROWS - 1) * GAP + 22;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Strip background
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(0, 0, W, H);

  for (let i = 0; i < ROWS; i++) {
    const y = PAD + i * (SH + GAP);

    if (stripShots[i]) {
      ctx.drawImage(stripShots[i], PAD, y, SW, SH);
    } else {
      // Empty placeholder
      ctx.fillStyle = '#ddd5be';
      ctx.fillRect(PAD, y, SW, SH);
      ctx.fillStyle = '#b0a080';
      ctx.font = "13px 'Georgia', serif";
      ctx.textAlign = 'center';
      ctx.fillText('— empty —', PAD + SW / 2, y + SH / 2 + 5);
    }

    // Thin separator lines between shots
    if (i < ROWS - 1) {
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, y + SH + GAP / 2);
      ctx.lineTo(PAD + SW, y + SH + GAP / 2);
      ctx.stroke();
    }
  }

  // Footer text
  const now = new Date();
  ctx.font = "italic 11px 'Georgia', serif";
  ctx.fillStyle = '#7a6050';
  ctx.textAlign = 'center';
  ctx.fillText(`Flash & Frame · ${now.getFullYear()}`, W / 2, H - 5);

  // Outer border
  ctx.strokeStyle = 'rgba(0,0,0,0.1)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);

  finalCanvas = c;

  // ── Render to DOM ──
  resultWrap.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'strip-frame';

  const img = document.createElement('img');
  img.src = c.toDataURL('image/jpeg', 0.92);
  img.alt = 'Your photo strip';
  wrap.appendChild(img);

  resultWrap.appendChild(wrap);
  dlBtn.style.display = 'inline-block';
}

// ── Download ──────────────────────────────────────────────────
dlBtn.addEventListener('click', () => {
  if (!finalCanvas) return;
  const filename = mode === 'polaroid' ? 'flashframe-polaroid.jpg' : 'flashframe-strip.jpg';
  const a = document.createElement('a');
  a.download = filename;
  a.href = finalCanvas.toDataURL('image/jpeg', 0.95);
  a.click();
});