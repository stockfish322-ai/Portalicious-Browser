'use strict';

// Lists the windows the app opens at startup, so the logon screen can be
// checked by machine. Run: ./node_modules/.bin/electron scripts/check-startup.js <tempUserDataDir>

const { app, BrowserWindow } = require('electron');
const path = require('path');

const dir = process.argv[process.argv.length - 1];
if (dir && dir !== __filename) {
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

require(path.join(__dirname, '..', 'app', 'main.js'));

app.whenReady().then(async () => {
  await sleep(8000);
  const windows = BrowserWindow.getAllWindows().map((w) => ({
    title: w.getTitle(),
    url: w.webContents.getURL().split('/').pop(),
    visible: w.isVisible(),
  }));
  console.log('WINDOWS ' + JSON.stringify(windows));
  const logon = windows.some((w) => /Log on/i.test(w.title));
  console.log((logon ? 'PASS' : 'FAIL') + '  logon window is open at startup');

  let frameOk = false;
  const logonWin = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('login-screen.html'));
  if (logonWin) {
    const frame = await logonWin.webContents.executeJavaScript(`(() => {
      const outer = document.querySelector('.win7-avatar-frame');
      const mat = document.querySelector('.win7-avatar-inner-mat');
      const img = mat ? mat.querySelector('img') : null;
      const after = mat ? getComputedStyle(mat, '::after') : null;
      const ocs = outer ? getComputedStyle(outer) : null;
      const mcs = mat ? getComputedStyle(mat) : null;
      const ics = img ? getComputedStyle(img) : null;
      return {
        outer: ocs ? { w: ocs.width, h: ocs.height, radius: ocs.borderRadius, padding: ocs.padding, borderColor: ocs.borderTopColor, borderWidth: ocs.borderTopWidth, bg: ocs.backgroundImage, shadow: ocs.boxShadow } : null,
        mat: mcs ? { width: mcs.width, height: mcs.height, radius: mcs.borderRadius, shadow: mcs.boxShadow, padding: mcs.padding } : null,
        afterShadow: after ? after.boxShadow : '',
        img: ics ? { w: ics.width, h: ics.height, fit: ics.objectFit, radius: ics.borderRadius, shadow: ics.boxShadow } : null,
      };
    })()`).catch((err) => ({ error: String(err) }));
    if (frame && frame.outer && frame.mat && frame.img) {
      const o = frame.outer;
      const m = frame.mat;
      const i = frame.img;
      frameOk =
        o.w === '140px' && o.h === '140px' && o.padding === '10px' && o.radius === '16px' &&
        parseFloat(o.borderWidth) > 0 && parseFloat(o.borderWidth) <= 1 && o.borderColor === 'rgb(142, 168, 195)' &&
        /linear-gradient\(rgb\(255, 255, 255\) 0%, rgb\(238, 245, 252\) 55%, rgb\(214, 230, 245\) 100%\)/.test(o.bg) &&
        /inset/.test(o.shadow) && /rgb\(255, 255, 255\) 0px 2px 2px/.test(o.shadow) && /rgba\(0, 0, 0, 0.35\) 0px 4px 12px/.test(o.shadow) &&
        m.padding === '3px' && m.radius === '10px' && /rgb\(200, 218, 236\) 0px 0px 0px 2px inset/.test(m.shadow) && /rgb\(255, 255, 255\) 0px 0px 0px 3px inset/.test(m.shadow) &&
        /rgba\(0, 0, 0, 0.4\) 0px 1px 3px/.test(frame.afterShadow) &&
        parseFloat(i.w) > 100 && parseFloat(i.w) < parseFloat(m.width) && Math.abs(parseFloat(i.w) - parseFloat(i.h)) < 0.1 &&
        i.fit === 'cover' && i.radius === '10px' && /rgba\(0, 0, 0, 0.4\) 0px 1px 3px/.test(i.shadow);
    }
    console.log((frameOk ? 'PASS' : 'FAIL') + '  profile frame has the classic glossy white/ice-blue double-bevel geometry  — ' + JSON.stringify(frame));
  } else {
    console.log('FAIL  profile frame could not be inspected');
  }
  app.exit(logon && frameOk ? 0 : 1);
});
