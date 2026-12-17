import { parseObject, type BoardObject } from '@lienzo/shared';
import { describe, expect, it } from 'vitest';
import { escapeXml, exportSvg } from './export-svg.js';

const make = (patch: Record<string, unknown>): BoardObject => {
  const o = parseObject({
    id: '3f6c1b0e-5a2d-4d8e-9c1a-0b7f2d4e6a11',
    type: 'rect',
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    ...patch,
  });
  if (!o) throw new Error('invalid test object');
  return o;
};

describe('exportSvg', () => {
  it('produces a standalone document with every object type', () => {
    const svg = exportSvg([
      make({ type: 'rect', fill: '#ffd43b' }),
      make({ type: 'ellipse' }),
      make({ type: 'line', w: 80, h: 20 }),
      make({ type: 'arrow', w: 80, h: 20 }),
      make({ type: 'draw', points: [0, 0, 1, 1] }),
      make({ type: 'text', text: 'hola' }),
      make({ type: 'sticky', text: 'nota' }),
    ]);
    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    for (const tag of ['<rect', '<ellipse', '<path', '<text', 'hola', 'nota'])
      expect(svg).toContain(tag);
  });

  it('escapes hostile text instead of emitting markup', () => {
    const payload = '</text><script>alert(1)</script><img src=x onerror="alert(2)"> & "q" \'s\'';
    const svg = exportSvg([make({ type: 'text', text: payload, w: 2000 })]);
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<img');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).toContain('&amp;');
    expect(svg).toContain('&quot;q&quot;');
  });

  it('emits only allow-listed elements and attributes, whatever the input', () => {
    const svg = exportSvg([
      make({
        type: 'sticky',
        text: '<foreignObject><iframe src="javascript:1"></iframe></foreignObject>',
        fill: '#ffd43b',
      }),
      make({ type: 'text', text: '"><script>x</script><a href="https://evil.example">', w: 2000 }),
    ]);
    const elements = new Set(['svg', 'rect', 'ellipse', 'path', 'g', 'text', 'tspan']);
    const attributes = new Set([
      'xmlns',
      'width',
      'height',
      'viewBox',
      'x',
      'y',
      'cx',
      'cy',
      'rx',
      'ry',
      'd',
      'fill',
      'stroke',
      'stroke-width',
      'stroke-linecap',
      'stroke-linejoin',
      'transform',
      'font-family',
      'font-size',
      'dominant-baseline',
      'xml:space',
    ]);
    const body = svg.replace(/^<\?xml[^>]*\?>/, '');
    for (const tag of body.matchAll(/<\/?([A-Za-z][\w:-]*)([^>]*)>/g)) {
      expect(elements.has(tag[1] ?? ''), `element ${tag[1] ?? ''}`).toBe(true);
      for (const attr of (tag[2] ?? '').matchAll(/\s([\w:-]+)="([^"<>]*)"/g)) {
        expect(attributes.has(attr[1] ?? ''), `attribute ${attr[1] ?? ''}`).toBe(true);
        expect(attr[2]).not.toMatch(/javascript:|data:|url\(/i);
      }
    }
  });

  it('only ever uses hex colours that passed validation', () => {
    // Objects with invalid colours never reach the exporter (parseObject rejects them), and the
    // exporter re-checks anyway: simulate a bypass by forcing a bad value past the type system.
    const bad = { ...make({}), stroke: 'red" onload="alert(1)', fill: 'url(#x)' } as BoardObject;
    const svg = exportSvg([bad]);
    expect(svg).not.toContain('onload');
    expect(svg).not.toContain('url(');
    expect(svg).toContain('stroke="#1e1e1e"');
  });

  it('keeps non-finite numbers out of the output', () => {
    const svg = exportSvg([{ ...make({}), x: Number.NaN, w: Number.POSITIVE_INFINITY }]);
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it('removes characters that are illegal in XML', () => {
    expect(escapeXml('a\u0000b\u001fc\u000bd')).toBe('abcd');
    expect(escapeXml('tab\tand\nnewline')).toBe('tab\tand\nnewline');
  });

  it('exports an empty board as a valid blank document', () => {
    expect(exportSvg([])).toContain('</svg>');
  });

  it('orders objects by layer', () => {
    const svg = exportSvg([
      make({ z: 5, text: '', type: 'ellipse' }),
      make({ z: 1, type: 'rect' }),
    ]);
    expect(svg.indexOf('<rect x="-50"')).toBeLessThan(svg.indexOf('<ellipse'));
  });
});
