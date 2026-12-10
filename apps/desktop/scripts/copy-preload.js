#!/usr/bin/env node
/**
 * Cross-platform script to copy the static files tsc does not emit:
 * webview-preload.js and the embedded browser window (src/main/embedded/chrome).
 * Works on Windows, macOS, and Linux
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const copies = [
  ['src/main/webview-preload.js', 'dist/main/webview-preload.js'],
  ['src/main/embedded/chrome', 'dist/main/embedded/chrome'],
];

try {
  for (const [from, to] of copies) {
    const source = path.join(root, from);
    const destination = path.join(root, to);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(source, destination, { recursive: true });
    console.log(`✓ Copied ${source} to ${destination}`);
  }
} catch (error) {
  console.error('Error copying preload file:', error);
  process.exit(1);
}
