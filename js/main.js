import { dom } from "./dom.js";
import {
  rgbToHex,
  hexToRgb,
  averageColorCenterCircle,
  toLineArt,
  recolorToPalette,
} from "./vision.js";

/* =========================
   Storage keys
========================= */
const LS_PALETTE = "crayonPalette_v1";
const LS_UI = "kkai_ui_v1";

/* =========================
   State
========================= */
let stream = null;
let videoDevices = [];
let currentDeviceId = null;
let switching = false;

/* UI state */
let ui = { theme: "dark", lang: "id" };

/* Palette state: selalu simpan sebagai {hex,r,g,b,name?} */
let palette = [];

/* offscreen capture */
const off = document.createElement("canvas");
const offCtx = off.getContext("2d", { willReadFrequently: true });

/* =========================
   Helpers
========================= */
function setInfo(html) {
  if (dom.info) dom.info.innerHTML = html || "";
}

function setGateMsg(html) {
  if (dom.gateMsg) dom.gateMsg.innerHTML = html || "";
}

function cameraErrorToMessage(e) {
  // getUserMedia butuh secure context (HTTPS atau localhost)
  const host = location.hostname;
  const isLocalhost = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  if (!window.isSecureContext && !isLocalhost) {
    return "Tidak bisa mengakses kamera karena halaman tidak dibuka lewat <b>HTTPS</b>. Coba gunakan HTTPS atau localhost.";
  }

  const name = e?.name || "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Akses kamera ditolak. Silakan izinkan kamera untuk situs ini, lalu coba lagi.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "Kamera tidak ditemukan di perangkat ini.";
    case "NotReadableError":
    case "TrackStartError":
      return "Kamera sedang digunakan aplikasi lain atau tidak bisa dibuka. Tutup aplikasi lain yang memakai kamera, lalu coba lagi.";
    case "OverconstrainedError":
      return "Tidak dapat memakai kamera yang dipilih. Coba ganti kamera atau muat ulang halaman.";
    case "AbortError":
      return "Kamera gagal menyala (timeout). Biasanya karena kamera dipakai aplikasi lain atau driver kamera bermasalah. Tutup aplikasi lain yang memakai kamera lalu coba lagi.";
    default:
      return "Gagal mengakses kamera. Pastikan izin kamera diizinkan dan halaman dibuka lewat HTTPS (atau localhost).";
  }
}

/**
 * ✅ FIX GATE:
 * Selain toggle class 'locked', kita paksa gate hilang/tampil dengan:
 * - hidden (atribut standar)
 * - style.display (mengalahkan kemungkinan inline style sebelumnya)
 */
function setLocked(locked) {
  document.body.classList.toggle("locked", locked);

  if (dom.entryGate) {
    if (locked) {
      dom.entryGate.hidden = false;
      dom.entryGate.style.display = "flex"; // paksa tampil
      dom.entryGate.setAttribute("aria-hidden", "false");
    } else {
      dom.entryGate.hidden = true;
      dom.entryGate.style.display = "none"; // paksa hilang
      dom.entryGate.setAttribute("aria-hidden", "true");
    }
  }

  // saat locked, jangan bisa klik tombol lain
  const lockTargets = [
    dom.btnStart,
    dom.btnFlip,
    dom.btnPalette,
    dom.btnSettings,
    dom.btnScan,
    dom.btnPhoto,
  ];
  lockTargets.forEach((b) => {
    if (!b) return;
    b.disabled = !!locked;
  });
}

function openSheet(sheetEl) {
  if (!sheetEl) return;
  if (sheetEl.hasAttribute("aria-hidden")) sheetEl.setAttribute("aria-hidden", "false");
  else sheetEl.hidden = false;
}

function closeSheet(sheetEl) {
  if (!sheetEl) return;
  if (sheetEl.hasAttribute("aria-hidden")) sheetEl.setAttribute("aria-hidden", "true");
  else sheetEl.hidden = true;
}

function applyTheme() {
  document.body.classList.toggle("light", ui.theme === "light");
  dom.themeDark?.classList.toggle("active", ui.theme === "dark");
  dom.themeLight?.classList.toggle("active", ui.theme === "light");
}

function loadUI() {
  try {
    const raw = localStorage.getItem(LS_UI);
    if (raw) ui = { ...ui, ...JSON.parse(raw) };
  } catch {}
}
function saveUI() {
  localStorage.setItem(LS_UI, JSON.stringify(ui));
}

/* =========================
   Palette
========================= */
function normalizePalette(rawArr) {
  const arr = Array.isArray(rawArr) ? rawArr : [];
  const out = [];

  for (const item of arr) {
    const hex =
      typeof item === "string"
        ? item
        : typeof item?.hex === "string"
        ? item.hex
        : null;

    if (!hex) continue;
    const H = hex.toUpperCase();
    const rgb = hexToRgb(H);
    if (!rgb) continue;

    out.push({ hex: H, r: rgb.r, g: rgb.g, b: rgb.b, name: item?.name || "" });
  }
  return out;
}

function loadPalette() {
  try {
    const raw = localStorage.getItem(LS_PALETTE);
    palette = raw ? normalizePalette(JSON.parse(raw)) : [];
  } catch {
    palette = [];
  }
}

function savePalette() {
  // simpan minimal (hex+name), rgb bisa dibangun lagi saat load
  const minimal = palette.map((p) => ({ hex: p.hex, name: p.name || "" }));
  localStorage.setItem(LS_PALETTE, JSON.stringify(minimal));
}

function renderSwatches() {
  if (!dom.swatches) return;
  dom.swatches.innerHTML = "";

  palette.forEach((p, idx) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.innerHTML = `
      <div class="chip" style="background:${p.hex}"></div>
      <div class="code">${p.hex}</div>
      <div class="lbl">${p.name || "Krayon"}</div>
    `;
    b.title = "Ketuk untuk menghapus warna ini";
    b.addEventListener("click", () => {
      palette.splice(idx, 1);
      savePalette();
      renderSwatches();
      setInfo(`Warna dihapus. Total palet: <b>${palette.length}</b>`);
    });
    dom.swatches.appendChild(b);
  });
}

function addColorToPalette(hex) {
  const H = String(hex || "").toUpperCase().trim();
  if (!/^#[0-9A-F]{6}$/.test(H)) return false;

  if (palette.some((p) => p.hex === H)) {
    setInfo(`Warna <b>${H}</b> sudah ada di palet.`);
    return false;
  }

  const rgb = hexToRgb(H);
  if (!rgb) return false;

  palette.push({ hex: H, r: rgb.r, g: rgb.g, b: rgb.b, name: "" });
  savePalette();
  renderSwatches();
  setInfo(`Tersimpan: <b>${H}</b> (Total: <b>${palette.length}</b>)`);
  return true;
}

/* =========================
   Camera
========================= */
async function refreshVideoDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    videoDevices = devices.filter((d) => d.kind === "videoinput");
  } catch {
    videoDevices = [];
  }
  if (dom.btnFlip) dom.btnFlip.disabled = !stream || videoDevices.length <= 1;
}

function stopTracks(s) {
  try {
    s?.getTracks?.().forEach((t) => t.stop());
  } catch {}
}

function stopCamera() {
  stopTracks(stream);
  stream = null;
  currentDeviceId = null;
  if (dom.video) dom.video.srcObject = null;

  if (dom.btnScan) dom.btnScan.disabled = true;
  if (dom.btnPhoto) dom.btnPhoto.disabled = true;
  if (dom.btnFlip) dom.btnFlip.disabled = true;

  setInfo("Kamera dimatikan.");

  // ✅ tampilkan gate lagi kalau kamera off
  if (dom.entryGate) {
    setGateMsg("Untuk masuk, izinkan akses kamera lalu ketuk tombol di bawah.");
    setLocked(true);
  }
}

async function waitVideoReady(timeoutMs = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (dom.video?.readyState >= 2 && dom.video.videoWidth && dom.video.videoHeight) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return !!(dom.video?.videoWidth && dom.video?.videoHeight);
}

function fitCanvasToVideo(canvas, maxW = 720) {
  const vw = dom.video.videoWidth || 1280;
  const vh = dom.video.videoHeight || 720;

  const w = Math.min(maxW, vw);
  const h = Math.round(w * (vh / vw));

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function fitAllCanvases() {
  [dom.cPhoto, dom.cLine, dom.cRecolor].forEach((c) => c && fitCanvasToVideo(c));
}

function snapshotImageData() {
  const vw = dom.video.videoWidth;
  const vh = dom.video.videoHeight;
  if (!vw || !vh) return null;

  off.width = vw;
  off.height = vh;
  offCtx.clearRect(0, 0, vw, vh);
  offCtx.drawImage(dom.video, 0, 0, vw, vh);
  return offCtx.getImageData(0, 0, vw, vh);
}

function drawOffToCanvas(canvas) {
  fitCanvasToVideo(canvas);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Start kamera dengan fallback agar lebih tahan AbortError/timeout:
 * - deviceId (kalau memang sudah ada)
 * - facingMode environment
 * - facingMode user
 * - video:true
 */
async function requestCameraStream(preferredDeviceId) {
  const tries = [];

  // Kalau sudah punya deviceId (misalnya setelah switch), coba exact
  if (preferredDeviceId) {
    tries.push({
      label: "deviceId",
      constraints: { audio: false, video: { deviceId: { exact: preferredDeviceId } } },
    });
  }

  // Start pertama: biasanya paling aman
  tries.push({
    label: "environment",
    constraints: {
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    },
  });

  tries.push({
    label: "user",
    constraints: { audio: false, video: { facingMode: { ideal: "user" } } },
  });

  tries.push({
    label: "any",
    constraints: { audio: false, video: true },
  });

  let lastErr = null;

  for (const t of tries) {
    try {
      const s = await navigator.mediaDevices.getUserMedia(t.constraints);
      return s;
    } catch (e) {
      lastErr = e;

      // AbortError biasanya "timeout starting video source"
      if (e?.name === "AbortError") {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      // kalau permission ditolak, nggak usah lanjut tries lain
      if (e?.name === "NotAllowedError" || e?.name === "SecurityError") break;
    }
  }

  throw lastErr;
}

async function startCamera() {
  if (dom.btnGateStart) dom.btnGateStart.disabled = true;
  if (dom.btnStart) dom.btnStart.disabled = true;

  try {
    // Basic support check
    if (!navigator.mediaDevices?.getUserMedia) {
      setGateMsg("Browser ini tidak mendukung akses kamera (getUserMedia).");
      throw new Error("NO_GETUSERMEDIA");
    }

    // Secure context check
    const host = location.hostname;
    const isLocalhost = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
    if (!window.isSecureContext && !isLocalhost) {
      setGateMsg("Akses kamera biasanya hanya berjalan di <b>HTTPS</b> (atau <b>localhost</b>).");
      throw new Error("NOT_SECURE_CONTEXT");
    }

    setInfo("Menyiapkan kamera…");
    setGateMsg("Menyiapkan kamera… Jika muncul permintaan izin, silakan pilih <b>Izinkan</b>.");

    await refreshVideoDevices();

    // penting: jangan pakai deviceId pertama sebagai default (rawan Overconstrained/timeout di beberapa device)
    const preferredId = currentDeviceId || null;

    // request stream dengan fallback
    stream = await requestCameraStream(preferredId);

    dom.video.srcObject = stream;

    // bantu beberapa browser (autoplay policy)
    dom.video.muted = true;
    dom.video.setAttribute("muted", "");

    try {
      await dom.video.play();
    } catch (e) {
      // tidak fatal
      console.warn("video.play() blocked/failed:", e);
    }

    const ok = await waitVideoReady(5000);
    if (!ok) {
      stopTracks(stream);
      stream = null;
      dom.video.srcObject = null;
      throw new Error("VIDEO_NOT_READY");
    }

    // ✅ FIX: begitu video benar-benar ready, gate harus hilang
    if (dom.entryGate) setLocked(false);

    await refreshVideoDevices();

    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings?.() || {};
    currentDeviceId = settings.deviceId || currentDeviceId;

    fitAllCanvases();

    // enable tombol aksi
    if (dom.btnScan) dom.btnScan.disabled = false;
    if (dom.btnPhoto) dom.btnPhoto.disabled = false;
    if (dom.btnPalette) dom.btnPalette.disabled = false;
    if (dom.btnSettings) dom.btnSettings.disabled = false;

    if (dom.btnFlip) dom.btnFlip.disabled = videoDevices.length <= 1;

    setInfo("Kamera siap. Arahkan ujung krayon ke lingkaran lalu tekan <b>Scan</b>.");
  } catch (e) {
    console.error(e);
    stopCamera();

    const msg =
      e?.message === "NOT_SECURE_CONTEXT"
        ? "Akses kamera biasanya hanya berjalan di <b>HTTPS</b> (atau <b>localhost</b>)."
        : e?.message === "NO_GETUSERMEDIA"
        ? "Browser ini tidak mendukung akses kamera."
        : e?.message === "VIDEO_NOT_READY"
        ? "Kamera terdeteksi, tapi video tidak berhasil mulai. Coba muat ulang halaman atau ganti browser."
        : cameraErrorToMessage(e);

    setGateMsg(msg);
    setInfo(msg);

    // pastikan gate terlihat kalau gagal
    if (dom.entryGate) setLocked(true);
  } finally {
    if (dom.btnGateStart) dom.btnGateStart.disabled = false;
    if (dom.btnStart) dom.btnStart.disabled = false;
  }
}

async function startOrStopCamera() {
  if (stream) {
    stopCamera();
    return;
  }
  await startCamera();
}

async function switchCameraSafe() {
  if (switching) return;
  switching = true;

  try {
    await refreshVideoDevices();

    if (!stream) {
      setInfo("Kamera belum aktif.");
      return;
    }
    if (videoDevices.length <= 1) {
      setInfo("Hanya satu kamera terdeteksi.");
      return;
    }

    const prevStream = stream;
    const prevId = currentDeviceId;

    const idx = videoDevices.findIndex((d) => d.deviceId === currentDeviceId);
    const nextIdx = (idx >= 0 ? idx + 1 : 0) % videoDevices.length;
    const nextDev = videoDevices[nextIdx];

    // coba buka stream baru tanpa mematikan lama dulu
    let newStream = null;
    try {
      newStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { deviceId: { exact: nextDev.deviceId } },
      });
    } catch (e1) {
      // beberapa device tidak bisa open 2 stream kamera sekaligus
      stopTracks(prevStream);
      stream = null;

      try {
        newStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { deviceId: { exact: nextDev.deviceId } },
        });
      } catch (e2) {
        // balik ke kamera lama (pakai helper fallback)
        try {
          const back = await requestCameraStream(prevId);
          stream = back;
          dom.video.srcObject = stream;
          dom.video.muted = true;
          dom.video.setAttribute("muted", "");
          try {
            await dom.video.play();
          } catch {}
          currentDeviceId = prevId;

          await waitVideoReady();
          fitAllCanvases();
          setInfo("Tidak bisa beralih kamera. Kembali ke kamera sebelumnya.");
          return;
        } catch (e3) {
          console.error(e3);
          stopCamera();
          setInfo("Kamera berhenti. Ketuk <b>Kamera</b> untuk mulai lagi.");
          return;
        }
      }
    }

    // sukses pasang stream baru
    stream = newStream;
    dom.video.srcObject = stream;
    dom.video.muted = true;
    dom.video.setAttribute("muted", "");
    try {
      await dom.video.play();
    } catch {}
    stopTracks(prevStream);

    const track = stream.getVideoTracks()[0];
    const settings = track?.getSettings?.() || {};
    currentDeviceId = settings.deviceId || nextDev.deviceId;

    await waitVideoReady();
    fitAllCanvases();
    setInfo("Kamera aktif.");
  } finally {
    switching = false;
    await refreshVideoDevices();
  }
}

/* =========================
   Views / Tabs
========================= */
function setActiveView(name) {
  const views = {
    video: dom.viewVideo,
    photo: dom.viewPhoto,
    line: dom.viewLine,
    recolor: dom.viewRecolor,
  };

  Object.entries(views).forEach(([k, el]) => el && el.classList.toggle("active", k === name));

  const tabs = [
    { el: dom.tabVideo, name: "video" },
    { el: dom.tabPhoto, name: "photo" },
    { el: dom.tabLine, name: "line" },
    { el: dom.tabRecolor, name: "recolor" },
  ];
  tabs.forEach((t) => {
    if (!t.el) return;
    const active = t.name === name;
    t.el.classList.toggle("active", active);
    t.el.setAttribute("aria-selected", active ? "true" : "false");
  });
}

function enableTabsAfterPhoto() {
  if (dom.tabPhoto) dom.tabPhoto.disabled = false;
  if (dom.tabLine) dom.tabLine.disabled = false;
  if (dom.tabRecolor) dom.tabRecolor.disabled = false;
}

/* =========================
   Actions: Scan / Photo
========================= */
function scanColor() {
  if (!stream) {
    setInfo("Aktifkan <b>Kamera</b> terlebih dahulu ya.");
    return;
  }
  if (!dom.video.videoWidth || dom.video.readyState < 2) {
    setInfo("Kamera belum siap. Tunggu sebentar lalu Scan lagi.");
    return;
  }

  const img = snapshotImageData();
  if (!img) return;

  const radius = Math.round(Math.min(img.width, img.height) * 0.16);
  const avg = averageColorCenterCircle(img, radius);
  const hex = rgbToHex(avg.r, avg.g, avg.b);

  addColorToPalette(hex);
  //openSheet(dom.paletteSheet);
}

function adaptiveThreshold(lineImg) {
  // sederhana: kalau terlalu kosong, turunkan threshold
  const d = lineImg.data;
  let black = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 30 && d[i + 1] < 30 && d[i + 2] < 30) black++;
  }
  const dens = black / (d.length / 4);
  if (dens < 0.01) return 85;
  if (dens > 0.2) return 150;
  return 120;
}

function takePhotoAndProcess() {
  if (!stream) {
    setInfo("Aktifkan <b>Kamera</b> terlebih dahulu ya.");
    return;
  }

  const img = snapshotImageData();
  if (!img) return;

  // PHOTO
  const photoData = (() => {
    off.width = img.width;
    off.height = img.height;
    offCtx.putImageData(img, 0, 0);
    return drawOffToCanvas(dom.cPhoto);
  })();

  // LINE
  const th = adaptiveThreshold(photoData);
  const line = toLineArt(photoData, { threshold: th });
  dom.cLine.width = photoData.width;
  dom.cLine.height = photoData.height;
  dom.cLine.getContext("2d", { willReadFrequently: true }).putImageData(line, 0, 0);

  // RECOLOR (pakai palet)
  const paletteRgb = palette.map((p) => ({ r: p.r, g: p.g, b: p.b }));
  const { image, counts } = recolorToPalette(photoData, paletteRgb);

  dom.cRecolor.width = photoData.width;
  dom.cRecolor.height = photoData.height;
  dom.cRecolor.getContext("2d", { willReadFrequently: true }).putImageData(image, 0, 0);

  enableTabsAfterPhoto();
  setActiveView("photo");

  if (palette.length === 0) {
    setInfo("Foto berhasil. Tapi palet kosong—Scan warna krayon dulu untuk rekomendasi.");
    return;
  }

  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const top = counts
    .map((c, i) => ({ c, i }))
    .filter((x) => x.c > 0)
    .sort((a, b) => b.c - a.c)
    .slice(0, 5);

  if (!top.length) {
    setInfo("Tidak ada rekomendasi warna (coba cahaya lebih terang / objek berbeda).");
    return;
  }

  const chips = top
    .map(({ i, c }) => {
      const pct = Math.round((c / total) * 100);
      const hex = palette[i]?.hex || "#000000";
      return `
        <span style="display:inline-flex;align-items:center;gap:6px;margin-right:10px;">
          <span style="width:14px;height:14px;border-radius:4px;border:1px solid rgba(0,0,0,.35);background:${hex};display:inline-block"></span>
          <span><b>${hex}</b> ${pct}%</span>
        </span>
      `;
    })
    .join("");

  setInfo(`<b>Rekomendasi warna:</b><br/>${chips}`);
}

/* =========================
   Settings: open/close + theme/lang
========================= */
function openSettings() {
  if (!dom.settingsSheet) return;
  openSheet(dom.settingsSheet);
}
function closeSettings() {
  closeSheet(dom.settingsSheet);
}

function initSettingsUI() {
  if (dom.btnSettings) dom.btnSettings.disabled = false;

  if (dom.langSelect) {
    dom.langSelect.value = ui.lang;
    dom.langSelect.addEventListener("change", () => {
      ui.lang = dom.langSelect.value;
      saveUI();
    });
  }

  dom.themeDark?.addEventListener("click", () => {
    ui.theme = "dark";
    saveUI();
    applyTheme();
  });
  dom.themeLight?.addEventListener("click", () => {
    ui.theme = "light";
    saveUI();
    applyTheme();
  });
}

/* =========================
   Palette reset modal
========================= */
function openResetModal() {
  if (!dom.modal) return;
  if (dom.confirmText)
    dom.confirmText.innerHTML =
      "<b>Hapus semua palet krayon?</b><br/><small>Tindakan ini tidak dapat dibatalkan.</small>";
  dom.modal.hidden = false;
}
function closeResetModal() {
  if (!dom.modal) return;
  dom.modal.hidden = true;
}
function resetPalette() {
  palette = [];
  localStorage.removeItem(LS_PALETTE);
  renderSwatches();
  setInfo("Palet telah direset.");
  closeResetModal();
}

/* =========================
   Wiring
========================= */
function wire() {
  // Gate
  dom.btnGateStart?.addEventListener("click", startOrStopCamera);

  // Camera controls
  dom.btnStart?.addEventListener("click", startOrStopCamera);
  dom.btnFlip?.addEventListener("click", switchCameraSafe);

  // Actions
  dom.btnScan?.addEventListener("click", scanColor);
  dom.btnPhoto?.addEventListener("click", takePhotoAndProcess);

  // Tabs
  [dom.tabVideo, dom.tabPhoto, dom.tabLine, dom.tabRecolor].forEach((btn) => {
    btn?.addEventListener("click", () => {
      if (btn.disabled) return;
      setActiveView(btn.dataset.view);
    });
  });

  // Palette sheet
  dom.btnPalette?.addEventListener("click", () => openSheet(dom.paletteSheet));
  dom.btnClosePalette?.addEventListener("click", () => closeSheet(dom.paletteSheet));
  dom.sheetOverlay?.addEventListener("click", () => closeSheet(dom.paletteSheet));

  // Reset
  dom.btnReset?.addEventListener("click", openResetModal);
  dom.btnNo?.addEventListener("click", closeResetModal);
  dom.btnYes?.addEventListener("click", resetPalette);

  // Settings sheet
  dom.btnSettings?.addEventListener("click", openSettings);
  dom.btnCloseSettings?.addEventListener("click", closeSettings);
  dom.settingsOverlay?.addEventListener("click", closeSettings);

  navigator.mediaDevices?.addEventListener?.("devicechange", refreshVideoDevices);
  window.addEventListener("beforeunload", () => stopCamera());
}

/* =========================
   Init
========================= */
async function init() {
  loadUI();
  applyTheme();
  initSettingsUI();

  loadPalette();
  renderSwatches();

  wire();
  setActiveView("video");

  await refreshVideoDevices();

  // default: tab selain kamera disable sampai ada foto
  if (dom.tabPhoto) dom.tabPhoto.disabled = true;
  if (dom.tabLine) dom.tabLine.disabled = true;
  if (dom.tabRecolor) dom.tabRecolor.disabled = true;

  // tombol aksi kamera disable sampai kamera nyala
  if (dom.btnScan) dom.btnScan.disabled = true;
  if (dom.btnPhoto) dom.btnPhoto.disabled = true;

  // kalau ada gate, kunci dulu
  if (dom.entryGate) {
    setLocked(true);
    setGateMsg("Untuk masuk, izinkan akses kamera lalu ketuk tombol di bawah.");
  } else {
    // tanpa gate, settings & palet tetap bisa dibuka
    if (dom.btnPalette) dom.btnPalette.disabled = false;
    if (dom.btnSettings) dom.btnSettings.disabled = false;
    setInfo("Tekan <b>Kamera</b> untuk mulai.");
  }
}

init();
