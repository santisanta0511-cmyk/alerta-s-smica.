// Copia al proyecto la librería del globo y las texturas, para que la app no dependa de internet ni de CDN.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const out = 'www/globe/vendor';
mkdirSync(out, { recursive: true });

const files = [
  ['node_modules/globe.gl/dist/globe.gl.min.js', 'globe.gl.min.js'],
  ['node_modules/three-globe/example/img/earth-night.jpg', 'earth-night.jpg'],
  ['node_modules/three-globe/example/img/earth-topology.png', 'earth-topology.png'],
];

for (const [from, name] of files) {
  if (!existsSync(from)) {
    console.error(`Falta ${from}. ¿Se ejecutó "npm install"?`);
    process.exit(1);
  }
  copyFileSync(from, `${out}/${name}`);
  console.log('Copiado', name);
}
