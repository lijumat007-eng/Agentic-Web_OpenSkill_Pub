// Drawings for the shop's own catalogue items. No downloaded pictures.
const leaf = (x, y, r = 0) => `<path transform="translate(${x} ${y}) rotate(${r})" d="M0 0c6-13 22-16 32-12-4 12-18 20-32 12z" fill="#3f8f3a"/><path transform="translate(${x} ${y}) rotate(${r})" d="M2-1c9-3 17-6 26-10" stroke="#2c6b2b" stroke-width="1.5" fill="none"/>`;
const stem = (d) => `<path d="${d}" stroke="#6b4423" stroke-width="5" stroke-linecap="round" fill="none"/>`;
const shadow = '<ellipse cx="60" cy="108" rx="38" ry="5" fill="#16271f" opacity=".12"/>';
const fade = (id, from, to) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`;

const grape = (x, y) => `<circle cx="${x}" cy="${y}" r="11" fill="#a9cf4c"/><circle cx="${x + 2}" cy="${y + 2}" r="9" fill="#93bd38"/><circle cx="${x - 4}" cy="${y - 4}" r="2.6" fill="#e4f3b4"/>`;
const eyes = [0, 1, 2, 3].flatMap((row) => [0, 1, 2].map((col) => [42 + col * 14 + (row % 2) * 7, 54 + row * 13])).filter(([x, y]) => ((x - 60) / 22) ** 2 + ((y - 74) / 30) ** 2 < 0.85);

const ART = {
  "apple-shimla": `${fade("a1", "#e8412f", "#a8161d")}${stem("M60 36c0-8 3-14 8-19")}${leaf(64, 30, -8)}<path d="M60 38c-10-8-38-6-38 24 0 26 18 44 29 44 4 0 6-2 9-2s5 2 9 2c11 0 29-18 29-44 0-30-28-32-38-24z" fill="url(#a1)"/><path d="M33 56c1-9 7-13 13-13" stroke="#ffb3a1" stroke-width="5" stroke-linecap="round" fill="none"/>`,
  "banana-nendran": `<path d="M47 20c-4 30 2 58 46 70 6 2 9-6 4-9C70 66 60 46 58 19z" fill="#f0b51c"/><path d="M43 22C32 50 36 84 78 99c7 2 10-5 5-9C56 74 49 50 54 21z" fill="#ffd23f"/><path d="M40 24C20 48 18 84 54 105c6 3 11-3 6-8C40 76 40 50 51 23z" fill="#ffdc5e"/><path d="M30 62c2 14 9 26 19 35" stroke="#e0a313" stroke-width="2" fill="none"/><path d="M39 25l4-13h13l3 8c-6 4-13 5-20 5z" fill="#7a5a20"/>`,
  "mango-alphonso": `${fade("m1", "#ffc21f", "#ef6a1c")}${stem("M72 28l5-12")}${leaf(76, 24, 8)}<path d="M74 27c22 4 30 26 22 47-8 22-30 34-50 29-21-5-28-25-17-43 10-17 23-37 45-33z" fill="url(#m1)"/><path d="M38 62c5-9 12-17 21-21" stroke="#ffe59a" stroke-width="5" stroke-linecap="round" fill="none"/>`,
  "mango-totapuri": `${fade("m2", "#d7cf3a", "#e79a24")}${stem("M42 24l-5-11")}${leaf(42, 22, -4)}<path d="M42 23c17-4 33 8 42 26 7 14 12 25 23 37 4 5 0 10-6 9-9-2-14 5-28 5-26 0-46-19-49-42-2-17 4-31 18-35z" fill="url(#m2)"/><path d="M35 47c1-8 5-12 11-13" stroke="#f7f2ab" stroke-width="5" stroke-linecap="round" fill="none"/>`,
  "orange-nagpur": `${fade("o1", "#ffa63a", "#e8680c")}${leaf(60, 30, -4)}<circle cx="60" cy="66" r="39" fill="url(#o1)"/><path d="M60 27l-5 5m5-5l5 5" stroke="#2c6b2b" stroke-width="4" stroke-linecap="round"/><path d="M33 57c2-9 8-15 16-18" stroke="#ffd9a3" stroke-width="5" stroke-linecap="round" fill="none"/><g fill="#c9550a" opacity=".5"><circle cx="72" cy="58" r="1.5"/><circle cx="80" cy="72" r="1.5"/><circle cx="66" cy="80" r="1.5"/><circle cx="52" cy="90" r="1.5"/><circle cx="54" cy="68" r="1.5"/></g>`,
  "grapes-green": `${stem("M60 32V14")}${leaf(62, 26, -6)}${[[36, 44], [52, 42], [68, 42], [84, 44], [44, 58], [60, 57], [76, 58], [52, 73], [68, 73], [60, 88]].map(([x, y]) => grape(x, y)).join("")}`,
  papaya: `${fade("p1", "#ff9d45", "#f26a2e")}<path d="M60 12c20 0 34 28 34 54 0 24-15 41-34 41S26 90 26 66c0-26 14-54 34-54z" fill="#7f9c33"/><path d="M60 18c16 0 28 25 28 48 0 20-12 35-28 35S32 86 32 66c0-23 12-48 28-48z" fill="url(#p1)"/><path d="M60 44c9 0 14 11 14 23s-6 20-14 20-14-8-14-20 5-23 14-23z" fill="#c9481b"/><g fill="#1d2a24">${[[55, 54], [64, 55], [59, 62], [52, 65], [67, 65], [60, 71], [53, 75], [66, 76], [60, 81]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join("")}</g>`,
  pineapple: `<g fill="#3f8f3a"><path d="M60 46C52 32 50 18 54 6c7 10 9 24 6 40z"/><path d="M60 46c8-14 10-26 8-38-9 8-12 22-8 38z" fill="#2f7a2f"/><path d="M58 46C46 40 36 30 34 18c12 4 21 14 24 28z"/><path d="M62 46c12-6 22-16 24-28-12 4-21 14-24 28z"/></g><ellipse cx="60" cy="74" rx="27" ry="33" fill="#eaa51d"/><g stroke="#b9740f" stroke-width="1.8" fill="none"><path d="M37 56l37 45M46 45l38 45M62 41l25 30M83 56l-37 45M74 45L36 90M58 41L33 71"/></g><g fill="#8a560b">${eyes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8"/>`).join("")}</g>`,
};
const BOX = `<path d="M26 48h68l-7 54H33z" fill="#c98f4e"/><path d="M26 48h68l-2 12H28z" fill="#a87038"/>`;

/** The drawing for a catalogue item, or a plain basket for one without a drawing. */
export function art(id) {
  return `<svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">${shadow}${Object.hasOwn(ART, id) ? ART[id] : BOX}</svg>`;
}
