import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimize } from 'svgo';

// Exercise SVGO's selector adapter with the patched css-select and css-what versions.
test('SVG optimization applies class and positional rules to the intended paths', () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <style>g > path.icon { fill: red } g > path:nth-child(2) { stroke: blue }</style>
    <g><path class="icon" d="M0 0h5v6"/><path d="M3 4h5v6"/></g>
  </svg>`;
  const { data } = optimize(svg, { plugins: ['inlineStyles'] });
  const paths = data.match(/<path\b[^>]*>/g);
  assert.equal(paths.length, 2);
  assert.match(paths[0], /fill:\s*red/);
  assert.doesNotMatch(paths[0], /stroke:/);
  assert.match(paths[1], /stroke:\s*blue/);
  assert.doesNotMatch(paths[1], /fill:/);
});
