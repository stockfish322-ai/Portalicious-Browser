'use strict';

/**
 * Platform detection and performance policy.
 *
 * Portalicious targets Windows 7 SP1 (Electron 22, 32/64-bit), Windows 10/11
 * (Electron 45) and Linux x64 (Electron 45). This module detects the Windows
 * release or Linux distribution, decides whether the machine should run in
 * "lite" (effects reduced) mode, and manages the GPU crash fallback.
 */

const os = require('os');
const fs = require('fs');

/** Parse /etc/os-release style KEY=value lines. */
function parseOsRelease(text) {
  const map = {};
  String(text || '').split(/\r?\n/).forEach((line) => {
    const i = line.indexOf('=');
    if (i <= 0) return;
    const key = line.slice(0, i).trim();
    let value = line.slice(i + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    map[key] = value;
  });
  return map;
}

/** Detect the Linux distribution from /etc/os-release (or /usr/lib/os-release). */
function linuxRelease(readFile) {
  const reader = typeof readFile === 'function' ? readFile : ((p) => fs.readFileSync(p, 'utf-8'));
  let text = '';
  try {
    text = reader('/etc/os-release');
  } catch {
    try { text = reader('/usr/lib/os-release'); } catch {}
  }
  const map = parseOsRelease(text);
  const name = String(map.PRETTY_NAME || map.NAME || 'Linux').replace(/\s+/g, ' ').trim() || 'Linux';
  return {
    name,
    id: map.ID || '',
    version: map.VERSION_ID || '',
    family: 'linux',
    legacy: false,
  };
}

function windowsRelease() {
  // os.release(): 6.1 = Win7, 6.2 = Win8, 6.3 = Win8.1, 10.x = Win10/11
  const parts = os.release().split('.');
  const major = Number(parts[0]) || 0;
  const minor = Number(parts[1]) || 0;
  const build = Number(parts[2]) || 0;

  if (major === 6 && minor === 1) return { major, minor, build, name: 'Windows 7', legacy: true, family: 'win7' };
  if (major === 6 && minor === 2) return { major, minor, build, name: 'Windows 8', legacy: true, family: 'win7' };
  if (major === 6 && minor === 3) return { major, minor, build, name: 'Windows 8.1', legacy: true, family: 'win7' };
  if (major === 10 && build >= 22000) return { major, minor, build, name: 'Windows 11', legacy: false, family: 'modern' };
  if (major === 10) return { major, minor, build, name: 'Windows 10', legacy: false, family: 'modern' };
  // Newer reporting kernels or unknown
  if (major > 10) return { major, minor, build, name: 'Windows', legacy: false, family: 'modern' };
  return { major, minor, build, name: 'Windows', legacy: major < 10, family: major < 10 ? 'win7' : 'modern' };
}

/** Human-readable OS info for any supported platform. */
function osRelease() {
  if (process.platform === 'linux') return linuxRelease();
  if (process.platform === 'win32') return windowsRelease();
  if (process.platform === 'darwin') {
    return { name: 'macOS ' + os.release(), family: 'mac', legacy: false };
  }
  return { name: os.type() || 'Unknown', family: process.platform || 'unknown', legacy: false };
}

function totalRamGB() {
  try {
    return Math.round((os.totalmem() / (1024 * 1024 * 1024)) * 10) / 10;
  } catch {
    return 4;
  }
}

/**
 * Heuristic: legacy OS or modest hardware starts in lite mode unless the
 * user explicitly chose otherwise (autoSet flag lets us differentiate).
 */
function recommendLiteMode() {
  const rel = osRelease();
  if (rel.legacy) return true;
  if (totalRamGB() <= 4) return true;
  return false;
}

module.exports = {
  windowsRelease,
  linuxRelease,
  osRelease,
  parseOsRelease,
  totalRamGB,
  recommendLiteMode,
};
