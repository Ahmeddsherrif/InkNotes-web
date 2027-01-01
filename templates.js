// Page templates, drawn in page coordinates so they pan and zoom with the ink.
export const TEMPLATES = { blank: 'Blank', ruled: 'Ruled', narrow: 'Narrow ruled', grid: 'Grid', dots: 'Dot grid', cornell: 'Cornell notes', todo: 'To-do list', week: 'Weekly planner', music: 'Music staff', dark: 'Dark blank', darkgrid: 'Dark grid' };
export const Paper = { dark: true }; // shows every paper dark, with black ink turned white
// A custom paper is a self-contained string "c|style|gap|paper|line|margin", so it syncs with its page.
export const paperString = (d) => ['c', d.style || 'blank', d.gap || 32, d.bg || '', d.line || '', d.margin ? 1 : 0].join('|');
export const parsePaper = (t) => { const [c, style, gap, bg, line, margin] = String(t).split('|'); return c === 'c' ? { style, gap: Math.max(12, +gap || 32), bg, line, margin: margin === '1' } : null; };
const luminance = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
export const isDark = (t) => { const c = parsePaper(t); return c?.bg ? luminance(c.bg) < 0.45 : Paper.dark || String(t).startsWith('dark'); };

// view: the visible rectangle {x0,y0,x1,y1}
export function drawTemplate(g, type, view) {
  const custom = parsePaper(type), dark = isDark(type), line = custom?.line || (dark ? '#3a3a39' : '#c9dbe8');
  const { x0, y0, x1, y1 } = view;
  g.fillStyle = custom?.bg || (dark ? '#1f1e1d' : '#ffffff');
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.strokeStyle = line; g.fillStyle = line; g.lineWidth = 1;
  const seg = (a, b, c, d) => { g.moveTo(a, b); g.lineTo(c, d); };
  const from = (start, step, min) => start + Math.max(0, Math.floor((min - start) / step)) * step;
  const rows = (start, step) => { for (let y = from(start, step, y0); y <= y1; y += step) seg(x0, y + 0.5, x1, y + 0.5); };
  const cols = (step) => { for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) seg(x, y0, x, y1); };
  const label = (text, x, y) => { g.fillStyle = dark ? '#8a9698' : '#7a8b96'; g.font = '600 15px sans-serif'; g.fillText(text, x, y); };
  g.beginPath();
  if (custom) {
    const { style, gap } = custom;
    if (style === 'ruled') rows(130, gap);
    if (style === 'grid') { for (let y = Math.floor(y0 / gap) * gap; y <= y1; y += gap) seg(x0, y + 0.5, x1, y + 0.5); cols(gap); }
    if (style === 'dots') for (let y = Math.floor(y0 / gap) * gap; y <= y1; y += gap) for (let x = Math.floor(x0 / gap) * gap; x <= x1; x += gap) g.fillRect(x - 1, y - 1, 2, 2);
    if (custom.margin) { g.stroke(); g.beginPath(); g.strokeStyle = '#d97b7b'; g.lineWidth = 1.5; seg(96, y0, 96, y1); }
  } else if (type === 'ruled') rows(130, 34);
  else if (type === 'narrow') rows(130, 26);
  else if (type === 'grid' || type === 'darkgrid') { for (let y = Math.floor(y0 / 28) * 28; y <= y1; y += 28) seg(x0, y, x1, y); cols(28); }
  else if (type === 'dots') {
    for (let y = Math.floor(y0 / 28) * 28; y <= y1; y += 28)
      for (let x = Math.floor(x0 / 28) * 28; x <= x1; x += 28) g.fillRect(x - 1, y - 1, 2, 2);
  } else if (type === 'cornell') {
    rows(130, 34); g.stroke(); g.beginPath(); g.strokeStyle = '#d98c8c'; g.lineWidth = 2;
    seg(240, 110, 240, 1100); seg(0, 110, 1000, 110); seg(0, 1100, 1000, 1100);
    label('Cues', 40, 130); label('Notes', 260, 130); label('Summary', 40, 1125);
  } else if (type === 'todo') {
    for (let y = from(150, 44, y0); y <= y1 + 44; y += 44) { g.rect(40, y - 24, 20, 20); seg(76, y, 900, y); }
  } else if (type === 'week') {
    ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Notes'].forEach((d, i) => {
      const x = 40 + (i % 2) * 470, y = 120 + Math.floor(i / 2) * 300;
      g.rect(x, y, 450, 280); seg(x, y + 36, x + 450, y + 36); label(d, x + 12, y + 24);
    });
  } else if (type === 'music') {
    for (let y = from(150, 110, y0 - 60); y <= y1; y += 110) for (let i = 0; i < 5; i++) seg(40, y + i * 12, 960, y + i * 12);
  }
  g.stroke();
}
