'use strict';

/**
 * Bundle the page preload with esbuild so it can run in a sandboxed preload
 * context (no require of external packages) on both Electron 22 and 45.
 */

const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const SRC = path.join(__dirname, '..', 'app', 'main', 'page-preload.js');
const OUT = path.join(__dirname, '..', 'app', 'page-preload.bundle.js');

esbuild.buildSync({
  entryPoints: [SRC],
  outfile: OUT,
  bundle: true,
  platform: 'node',
  target: ['node16'],
  format: 'cjs',
  external: ['electron'],
  minify: false,
  sourcemap: false,
  legalComments: 'none',
});

const size = fs.statSync(OUT).size;
console.log('page preload bundle written:', OUT, (size / 1024).toFixed(1) + ' KB');
