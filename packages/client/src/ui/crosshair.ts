import type { ColorBlindMode, CrosshairSettings } from './settings.js';

/**
 * Crosshair as inline SVG, drawn from the player's settings. The HUD and the editor preview
 * share it, so what the editor shows is what the match shows.
 */
export function crosshairSvg(c: CrosshairSettings): string {
  const s = c.size;
  const g = c.gap;
  const t = c.thickness;
  const half = s + g + t + 3;
  const box = half * 2;
  const stroke = (d: string) => {
    const out = c.outline
      ? `<path d="${d}" stroke="rgba(27,31,59,0.7)" stroke-width="${t + 2}" fill="none" stroke-linecap="square"/>`
      : '';
    return `${out}<path d="${d}" stroke="${c.color}" stroke-width="${t}" fill="none" stroke-linecap="square"/>`;
  };
  const dot = (r: number) =>
    (c.outline ? `<circle cx="0" cy="0" r="${r + 1}" fill="rgba(27,31,59,0.7)"/>` : '') +
    `<circle cx="0" cy="0" r="${r}" fill="${c.color}"/>`;
  let body = '';
  if (c.style === 'cross') {
    body = stroke(`M0 ${-g}V${-g - s}M0 ${g}V${g + s}M${-g} 0H${-g - s}M${g} 0H${g + s}`);
    if (c.dot) body += dot(t / 2 + 0.5);
  } else if (c.style === 'dot') {
    body = dot(Math.max(1.5, s / 3));
  } else if (c.style === 'circle') {
    body = stroke(
      `M${g + s / 2} 0A${g + s / 2} ${g + s / 2} 0 1 0 ${-g - s / 2} 0A${g + s / 2} ${g + s / 2} 0 1 0 ${g + s / 2} 0`,
    );
    if (c.dot) body += dot(t / 2 + 0.5);
  } else {
    body = stroke(`M${-s} ${g + s}L0 ${g}L${s} ${g + s}`);
    if (c.dot) body += dot(t / 2 + 0.5);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box}" height="${box}" viewBox="${-half} ${-half} ${box} ${box}">${body}</svg>`;
}

/**
 * Colour-blind correction (daltonise): c' = c + E·(c − simulate(c)), with the Viénot dichromat
 * simulation matrices; the lost error is moved into channels the viewer can see, so team
 * colours stay apart. Applied to the canvas as an SVG colour matrix through a CSS filter.
 */
const RGB_TO_LMS = [
  [17.8824, 43.5161, 4.11935],
  [3.45565, 27.1554, 3.86714],
  [0.0299566, 0.184309, 1.46709],
];
const LMS_TO_RGB = [
  [0.0809444479, -0.130504409, 0.116721066],
  [-0.0102485335, 0.0540193266, -0.113614708],
  [-0.000365296938, -0.00412161469, 0.693511405],
];
const mul = (a: number[][], b: number[][]) =>
  [0, 1, 2].map((r) =>
    [0, 1, 2].map((c) => a[r]![0]! * b[0]![c]! + a[r]![1]! * b[1]![c]! + a[r]![2]! * b[2]![c]!),
  );

export function daltonizeMatrix(mode: Exclude<ColorBlindMode, 'off'>): number[] {
  const sim: Record<typeof mode, number[][]> = {
    protan: [
      [0, 2.02344, -2.52581],
      [0, 1, 0],
      [0, 0, 1],
    ],
    deutan: [
      [1, 0, 0],
      [0.494207, 0, 1.24827],
      [0, 0, 1],
    ],
    tritan: [
      [1, 0, 0],
      [0, 1, 0],
      [-0.395913, 0.801109, 0],
    ],
  };
  // Error is moved into the channels the viewer can see.
  const shift = [
    [0, 0, 0],
    [0.7, 1, 0],
    [0.7, 0, 1],
  ];
  // Simulation in RGB: LMS→RGB · S · RGB→LMS.
  const S = mul(LMS_TO_RGB, mul(sim[mode], RGB_TO_LMS));
  const err = [0, 1, 2].map((r) => [0, 1, 2].map((c) => (r === c ? 1 : 0) - S[r]![c]!));
  const m: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      let v = r === c ? 1 : 0;
      for (let k = 0; k < 3; k++) v += shift[r]![k]! * err[k]![c]!;
      m.push(Math.round(v * 1000) / 1000);
    }
    m.push(0, 0);
  }
  m.push(0, 0, 0, 1, 0);
  return m;
}

/** Puts (or updates) the SVG filter in the page and returns the CSS `filter` value. */
export function colorBlindFilter(mode: ColorBlindMode): string {
  if (mode === 'off') return '';
  const id = `cb-${mode}`;
  if (!document.getElementById(id)) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    svg.innerHTML = `<filter id="${id}" color-interpolation-filters="linearRGB"><feColorMatrix type="matrix" values="${daltonizeMatrix(mode).join(' ')}"/></filter>`;
    document.body.appendChild(svg);
  }
  return `url(#${id})`;
}
