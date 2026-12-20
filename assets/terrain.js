// Parallel slices of a height field. Each strip masks the lines behind its ridge.
const terrain = document.getElementById('terrain');
const { exp, sin, cos } = Math;

function surface(u, v) {
  function peak(x, z, width, depth) {
    return exp(-(((u - x) / width) ** 2 + ((v - z) / depth) ** 2));
  }
  const ridge = 132 * peak(.52, .31, .135, .23) + 71 * peak(.75, .5, .15, .26)
    + 58 * peak(.29, .56, .13, .25) + 35 * peak(.52, .81, .19, .14);
  const texture = sin(27 * u + 3 * v) * cos(13 * v + 3 * u) + .4 * sin(43 * u - 7 * v);
  const x = 25 + u * 526 + 54 * (v - .5);
  const y = 172 + v * 107 - ridge * (1 + .115 * texture) + 5 * sin(u * 15 + v * 10);
  return [x.toFixed(1), y.toFixed(1)];
}

const columns = 60;
const rows = 30;
let back;
for (let row = 0; row <= rows; row++) {
  const edge = Array.from({ length: columns + 1 }, (_, col) => surface(col / columns, row / rows));
  const strip = document.createElementNS(terrain.namespaceURI, 'path');
  const outline = 'M' + edge.join('L');
  if (back) {
    const mesh = edge.map((point, i) => 'M' + point + 'L' + back[i]).join('');
    strip.setAttribute('d', outline + 'L' + back.reverse().join('L') + 'Z' + mesh);
    strip.setAttribute('fill', 'var(--paper)');
  } else {
    strip.setAttribute('d', outline);
  }
  terrain.append(strip);
  back = edge;
}
