const paths={
  settings:'M4 6h8m4 0h4M4 12h3m4 0h9M4 18h9m4 0h3M16 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9.6 9a2.5 2.5 0 1 1 3.7 2.2c-1.3.7-1.3 1.5-1.3 2.3m0 3h.01',
  shield:'M12 3 4 6v6q.5 6 8 9 7.5-3 8-9V6ZM8.5 12l2.5 2.5 4.5-5',
  upload:'M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  file:'M5 3h9l5 5v13H5ZM14 3v6h5M8.5 13h7m-7 4h5',
  text:'M4 5h16M4 10h16M4 15h16M4 20h10',
  table:'M3 4h18v16H3zM3 9h18M3 14h18M10 9v11',
  formula:'M5 19h2c2 0 2-2 2.5-5l1-6C11 5 11.5 4 14 4h1M6 10h9m0 4 5 5m0-5-5 5',
  chip:'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  offline:'M5 3h12l4 4v13H3V3zM8 3v6h8V3M8 20v-6h8v6',
  back:'M20 12H4m7-7-7 7 7 7',
  left:'M15 6l-6 6 6 6',
  right:'M9 6l6 6-6 6',
  folder:'M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v10H3zM3 10h18',
  scan:'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M2 12h20M8 8h8m-8 8h5',
  minus:'M5 12h14',plus:'M5 12h14M12 5v14',
  rotate:'M18.5 8A8 8 0 1 0 20 15m-6-7h5V3',
  layers:'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
  layout:'M3 4h18v16H3zM3 9h18M11 9v11',
  crop:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M7 8h10v8H7z',
  copy:'M8 8h12v13H8zM4 16V3h12',
  close:'M6 6l12 12M6 18 18 6',up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7',
  edit:'M4 20l4.5-1 12-12-3.5-3.5-12 12zM14 6.5l3.5 3.5',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  retry:'M5 8a8 8 0 1 1-1 8M5 3v5h5', check:'M4 12l5 5L20 6'
};
export function icon(name) {
  const el=document.createElementNS('http://www.w3.org/2000/svg','svg');
  el.setAttribute('viewBox','0 0 24 24');
  el.setAttribute('aria-hidden','true');
  const path=document.createElementNS(el.namespaceURI,'path');
  path.setAttribute('d',paths[name]||'');
  el.append(path);
  return el;
}
export function setupIcons() {
  for(const el of document.querySelectorAll('[data-i]')) el.replaceWith(icon(el.dataset.i));
}
