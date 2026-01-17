const $ = (sel) => document.querySelector(sel);

export const dom = {
  // Gate
  entryGate: $("#entryGate"),
  btnGateStart: $("#btnGateStart"),
  gateMsg: $("#gateMsg"),

  // Views
  viewVideo: $("#viewVideo"),
  viewPhoto: $("#viewPhoto"),
  viewLine: $("#viewLine"),
  viewRecolor: $("#viewRecolor"),

  // Tabs
  tabVideo: $("#tabVideo"),
  tabPhoto: $("#tabPhoto"),
  tabLine: $("#tabLine"),
  tabRecolor: $("#tabRecolor"),

  // Media
  video: $("#video"),

  // Canvases
  cPhoto: $("#cPhoto"),
  cLine: $("#cLine"),
  cRecolor: $("#cRecolor"),

  // Buttons
  btnStart: $("#btnStart"),
  btnFlip: $("#btnFlip"),
  btnScan: $("#btnScan"),
  btnPhoto: $("#btnPhoto"),
  btnPalette: $("#btnPalette"),
  btnSettings: $("#btnSettings"),

  // Palette sheet
  paletteSheet: $("#paletteSheet"),
  sheetOverlay: $("#sheetOverlay"),
  btnClosePalette: $("#btnClosePalette"),
  swatches: $("#swatches"),
  btnReset: $("#btnReset"),

  // Settings sheet
  settingsSheet: $("#settingsSheet"),
  settingsOverlay: $("#settingsOverlay"),
  btnCloseSettings: $("#btnCloseSettings"),
  langSelect: $("#langSelect"),
  themeDark: $("#themeDark"),
  themeLight: $("#themeLight"),

  // Info
  info: $("#colorInfo"),

  // Modal reset
  modal: $("#confirmModal"),
  confirmText: $("#confirmText"),
  btnNo: $("#btnNo"),
  btnYes: $("#btnYes"),
};
