// Line icons for the ribbon, drawn for this app.
export let Icons;
(() => {
  const ICONS = {
    az: '<path d="M7 4v16m-3-3 3 3 3-3M14 10l3-6 3 6m-5-2h4M14 14h6l-6 6h6"/>',
    za: '<path d="M7 4v16m-3-3 3 3 3-3M14 4h6l-6 6h6M14 20l3-6 3 6m-5-2h4"/>',
    most: '<path d="M4 6h16M4 12h11M4 18h6"/>',
    least: '<path d="M4 6h6M4 12h11M4 18h16"/>',
    drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11z"/>',
    status: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2" stroke-dasharray="3 2.500"/>',
    letter: '<path d="m6 19 6-14 6 14M8.500 14h7"/>',
    flat: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    empty: '<circle cx="12" cy="12" r="8" stroke-dasharray="3.500 3"/>',
    merge: '<path d="M6 4v3c0 4 6 5 6 9v4M18 4v3c0 4-6 5-6 9"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
    share: '<path d="M12 15V3M8 7l4-4 4 4M8 10H5v11h14V10h-3"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.5 2.500 2 1 2.500-1 2 3.500-2 1.500v3l2 1.500-2 3.500-2.500-1-2 1-.5 2.500h-4l-.5-2.500-2-1-2.500 1-2-3.500 2-1.500v-3l-2-1.500 2-3.500 2.500 1 2-1z"/>',
    back: '<path d="m15 5-7 7 7 7"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m4 13 5 5L20 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    onenoteOut: '<path d="M5 3h10v5M5 3v18h10v-5M9 12h12m-4-4 4 4-4 4"/>',
    onenoteIn: '<path d="M9 3h10v18H9v-5M9 8V3M3 12h12m-4-4 4 4-4 4"/>',
    table: '<path d="M3 5h18v14H3zM3 10h18M3 15h18M10 10v9"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    select: '<path d="m6 3 12 11h-7l-4 6z"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    space: '<path d="M3 12h18"/><path d="M12 9V2M9 5l3-3 3 3M12 15v7m-3-3 3 3 3-3"/>',
    hspace: '<path d="M12 3v18"/><path d="M12 12H2m3-3-3 3 3 3M15 12h7m-3-3 3 3-3 3"/>',
    zone: '<rect x="4" y="5" width="16" height="14" rx="3" stroke-dasharray="3.5 3"/><path d="M12 9v6M9 12h6"/>',
    colBand: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16M15 4v16"/><path d="M10.5 8h3m-3 4h3m-3 4h3"/>',
    rowBand: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9.5h18M3 14.5h18"/><path d="M7 12h10"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    funnel: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
    rowAdd: '<rect x="3" y="4" width="18" height="7" rx="2"/><path d="M12 14v7M8.5 17.5h7"/>',
    colAdd: '<rect x="4" y="3" width="7" height="18" rx="2"/><path d="M17.5 8.5v7M14 12h7"/>',
    splitH: '<path d="M3 12h18M7 7h10M7 17h10"/>',
    splitV: '<path d="M12 3v18M7 7v10M17 7v10"/>',
    gridAdd: '<path d="M4 4h16v16H4zM4 12h16M12 4v16"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    shapes: '<circle cx="9" cy="9" r="6"/><path d="M11 11h10v10H11z"/>',
    replay: '<path d="M4 12a8 8 0 1 0 3-6M4 4v5h5"/><path d="m10 9 5 3-5 3z"/>',
    undo: '<path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="m15 5 5 5-5 5m5-5H10a6 6 0 0 0 0 12h3"/>',
    pan: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3m14-6 3 3-3 3"/>',
    lasso: '<ellipse cx="12" cy="9" rx="9" ry="6" stroke-dasharray="3 3"/><path d="M7 14c-2 3 2 4 0 7"/>',
    eraser: '<path d="m3 15 10-10 8 8-7 7H8zM8 10l8 8M14 20h7"/>',
    pen: '<path d="m4 20 1-5L16 4l4 4L9 19zM14 6l4 4"/>',
    marker: '<path d="m8 13 8-9 5 5-9 8zM8 13l-2 4 2 2 4-2"/><path d="M3 22h18" stroke="#ffe14d" stroke-width="3"/>',
    text: '<path d="M5 7V4h14v3M12 4v16M9 20h6"/>',
    page: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6m-3-3h6"/>',
    section: '<path d="M3 7h7l2 3h9v10H3zM16 3v5m-2.5-2.5h5"/>',
    inbox: '<path d="M3 13 6 4h12l3 9v7H3zM3 13h5l1.500 3h5l1.500-3h5"/>',
    book: '<path d="M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM4 19a2 2 0 0 1 2-2h13"/>',
    paper: '<path d="M4 4h16v16H4zM4 10h16M4 15h16M10 4v16"/>',
    moon: '<path d="M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z"/>',
    sort: '<path d="M7 4v16m-3-3 3 3 3-3M17 20V4m-3 3 3-3 3 3"/>',
    snap: '<path d="M5 4v8a7 7 0 0 0 14 0V4h-5v8a2 2 0 0 1-4 0V4zM5 8h5m4 0h5"/>',
    zoom: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6m-3-3v6"/>',
    list: '<path d="M3 4h18v16H3zM15 4v16M17 8h2m-2 4h2"/>',
    image: '<path d="M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4"/><circle cx="15" cy="9" r="1.5"/>',
    save: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
    open: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.5"/>',
    sync: '<path d="M20 8a8 8 0 0 0-14-2L4 9m0-5v5h5M4 16a8 8 0 0 0 14 2l2-3m0 5v-5h-5"/>',
    folder: '<path d="M3 6h7l2 3h9v10H3z"/>',
    ungroup: '<path d="M4 4h7v7H4zM13 13h7v7h-7z" stroke-dasharray="2.5 2.5"/><path d="M14 10l5-5M5 19l5-5"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/>',
    tag: '<path d="M3 12V4h8l10 10-7 7z"/><path d="M8 8.5h.01" stroke-width="3"/>',
    pin: '<path d="M9 3h6l-1 6 4 4v2H6v-2l4-4zM12 15v6"/>',
    copy: '<path d="M9 9h11v11H9zM5 15H4V4h11v1"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    zoomOut: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6M7 10h6"/>',
    clipboard: '<path d="M9 5H6v16h12V5h-3M9 3h6v4H9z"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M4 4l16 16M9.5 6.3A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3 3.5M6 7.8C3.3 9.6 2 12 2 12s3.5 6 10 6a10 10 0 0 0 3-.5"/>',
    eyeOnly: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="3.5"/>',
    collapse: '<path d="M4 14h6v6m0-6-7 7M20 10h-6V4m0 6 7-7"/>',
    expand: '<path d="M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7"/>'
  };
  // Buttons whose meaning an icon carries on its own. The words stay as the hover and screen-reader label.
  const WORDS = { Rename: ['pen'], Delete: ['trash'], Remove: ['trash'], Duplicate: ['copy'], Reset: ['undo'], 'Manage labels…': ['tag'],
    '★ Favourite': ['star', 'Favourite'], '✕': ['close', 'Close'], '✎': ['pen', 'Rename'] };
  const compact = (b) => {
    const word = WORDS[b.textContent];
    if (!word) return b;
    const label = b.title || word[1] || b.textContent;
    b.title = label; b.setAttribute('aria-label', label); b.classList.add('ico-btn'); b.innerHTML = Icons.svg(word[0]);
    return b;
  };
  Icons = { compact, svg: (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>` };
  document.querySelectorAll('[data-icon]').forEach((el) => {
    el.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[el.dataset.icon]}</svg>`);
  });
})();
