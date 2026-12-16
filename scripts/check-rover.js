'use strict';

// Focused check for the Rover panel and the Windows 7 Aero theme pack.
// Run with: ./node_modules/.bin/electron scripts/check-rover.js <tempUserDataDir>

const { app, webContents, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const dir = process.argv[process.argv.length - 1];
if (dir && dir !== __filename) {
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
}

const freeAssistant = require(path.join(__dirname, '..', 'app', 'main', 'free-assistant.js'));

require(path.join(__dirname, '..', 'app', 'main.js'));

app.whenReady().then(async () => {
  let chrome = null;
  for (let i = 0; i < 60 && !chrome; i++) {
    await sleep(500);
    chrome = webContents.getAllWebContents().find((w) => w.getURL().endsWith('index.html'));
  }
  record('chrome window loaded', !!chrome);
  if (!chrome) return finish();

  for (let i = 0; i < 40 && chrome.isLoading(); i++) await sleep(250);
  await sleep(1500);

  const info = await chrome.executeJavaScript(`(async () => ({
    roverPanel: !!document.getElementById('rover-panel'),
    roverButton: !!document.getElementById('rover-btn'),
    themeOptions: [...document.querySelectorAll('#settings-theme option')].map(o => o.value),
    providerOptions: [...document.querySelectorAll('#settings-rover-provider option')].map(o => o.value),
    roverPage: !!document.querySelector('.settings-page[data-page="rover"]'),
    status: await window.aerosurf.roverStatus(),
  }))()`).catch((err) => ({ error: String(err) }));

  record('Rover panel and button exist', info.roverPanel && info.roverButton, JSON.stringify(info.error || ''));
  record('Rover settings page exists', info.roverPage === true);
  record('Windows 7 themes in the theme list',
    Array.isArray(info.themeOptions) && info.themeOptions.includes('win7-aero') && info.themeOptions.includes('win7-basic'),
    JSON.stringify(info.themeOptions));
  record('Free option exists in assistant settings',
    Array.isArray(info.providerOptions) && info.providerOptions.includes('free'),
    JSON.stringify(info.providerOptions));
  record('Rover defaults to free mode without a key',
    !!info.status && info.status.provider === 'free' && info.status.hasKey === false,
    JSON.stringify(info.status));

  const freeGreet = await chrome.executeJavaScript('window.aerosurf.roverAsk([{role:"user",content:"hello"}])')
    .catch((err) => ({ error: String(err) }));
  record('Assistant answers greetings for free without a key',
    freeGreet && freeGreet.ok === true && typeof freeGreet.text === 'string' && freeGreet.text.length > 0,
    JSON.stringify(freeGreet));

  const freeMath = await chrome.executeJavaScript('window.aerosurf.roverAsk([{role:"user",content:"12 * 5"}])')
    .catch((err) => ({ error: String(err) }));
  record('Assistant solves quick math for free',
    freeMath && freeMath.ok === true && /60/.test(freeMath.text || ''),
    JSON.stringify(freeMath));

  const smartCases = [
    ['Whats 2+2', /^2\+2 = 4\.$/],
    ["what's 10 times 5", /^10 \* 5 = 50\.$/],
    ['20% of 150', /30/],
    ['5 squared', /25/],
    ['what is two plus three', /5/],
    ['10 km to miles', /6\.213712/],
    ['what is 100 c in f', /212/],
  ];
  for (const [q, re] of smartCases) {
    const res = await chrome.executeJavaScript('window.aerosurf.roverAsk([{role:"user",content:' + JSON.stringify(q) + '}])')
      .catch((err) => ({ error: String(err) }));
    record('Smart answer: ' + q, res && res.ok === true && re.test(res.text || ''), JSON.stringify(res));
  }

  // ---- WEB SEARCH ANSWERS (deterministic mock, no live network) ----
  const mockCapital = async (url) => {
    if (url.includes('api.duckduckgo.com')) return { AbstractText: '', RelatedTopics: [] };
    if (url.includes('simple.wikipedia.org')) {
      return {
        query: {
          search: [
            { title: 'Capital of France', snippet: 'article is about the French national capital in general. For the current capital, see Paris. The capital of France is <b>Paris</b>. In the course of history, the national' },
            { title: 'Paris', snippet: '<b>Paris</b> is the capital city of France, and the largest city in France.' },
          ],
        },
      };
    }
    if (url.includes('en.wikipedia.org')) {
      return { query: { search: [{ title: 'Paris', snippet: 'Paris is the capital of France.' }] } };
    }
    return null;
  };
  const webCapital = await freeAssistant._test.lookupPublicKnowledge("what's the capital of france", mockCapital);
  record('Web search answers "whats the capital of france" with Paris',
    typeof webCapital === 'string' && /^The capital of France is Paris\.$/.test(webCapital),
    JSON.stringify(webCapital));

  const mockPlanet = async (url) => {
    if (url.includes('api.duckduckgo.com')) return { AbstractText: '', RelatedTopics: [] };
    if (url.includes('simple.wikipedia.org')) {
      return {
        query: {
          search: [
            { title: 'List of planets', snippet: 'called the &quot;red planet&quot; and &quot;the brother of Earth&quot;. Giant planets Jupiter – The largest planet in the Solar System. Saturn – Sixth planet from the Sun.' },
          ],
        },
      };
    }
    return null;
  };
  const webPlanet = await freeAssistant._test.lookupPublicKnowledge('what is the largest planet', mockPlanet);
  record('Web search picks the answer sentence for largest planet',
    typeof webPlanet === 'string' && /^Jupiter: The largest planet in the Solar System\.$/.test(webPlanet),
    JSON.stringify(webPlanet));

  const mockSummary = async (url) => {
    if (url.includes('api.duckduckgo.com')) return { AbstractText: '', RelatedTopics: [] };
    if (url.includes('simple.wikipedia.org/w/api.php')) return { query: { search: [] } };
    if (url.includes('en.wikipedia.org/w/api.php')) {
      return { query: { search: [{ title: 'Hamlet', snippet: 'Hamlet is a tragedy by William Shakespeare.' }] } };
    }
    if (url.includes('en.wikipedia.org/api/rest_v1/page/summary/Hamlet')) {
      return { extract: 'Hamlet is a tragedy written by William Shakespeare sometime between 1599 and 1601. It is his longest play.', type: 'standard' };
    }
    return null;
  };
  const webHamlet = await freeAssistant._test.lookupPublicKnowledge('who wrote hamlet', mockSummary);
  record('Web search uses a Wikipedia summary when snippets are not enough',
    typeof webHamlet === 'string' && /Shakespeare/.test(webHamlet) && /written by/.test(webHamlet),
    JSON.stringify(webHamlet));

  const mockPresident = async (url) => {
    if (url.includes('api.duckduckgo.com')) return { AbstractText: '', RelatedTopics: [] };
    if (url.includes('simple.wikipedia.org')) {
      return {
        query: {
          search: [
            { title: 'President of the French Republic', snippet: 'The President of the French Republic is the head of state of France. The current President is <b>Emmanuel Macron</b> since 14 May 2017 defeating Marine Le Pen in the second round of the presidential election on 7 May 2017.' },
            { title: 'Prime Minister of France', snippet: 'The Prime Minister of France is the head of government. They are appointed by the President of France.' },
          ],
        },
      };
    }
    return null;
  };
  const webPresident = await freeAssistant._test.lookupPublicKnowledge('who is the president of france', mockPresident);
  record('Web search finds the current office holder',
    typeof webPresident === 'string' && /Emmanuel Macron/.test(webPresident) && /current President/i.test(webPresident),
    JSON.stringify(webPresident));

  const offState = await chrome.executeJavaScript(`(async () => {
    await window.aerosurf.roverSet('off', null);
    const res = await window.aerosurf.roverAsk([{role:"user",content:"hello"}]);
    await window.aerosurf.roverSet('free', null);
    return res;
  })()`).catch((err) => ({ error: String(err) }));
  record('Turning assistant off returns a clear message',
    offState && offState.ok === false && /off/i.test(offState.error || ''),
    JSON.stringify(offState));

  const themed = await chrome.executeJavaScript(`(async () => {
    const sel = document.getElementById('settings-theme');
    sel.value = 'win7-aero';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 300));
    return document.documentElement.getAttribute('data-theme');
  })()`).catch((err) => String(err));
  record('Windows 7 Aero theme applies', themed === 'win7-aero', String(themed));

  const character = await chrome.executeJavaScript(`(async () => {
    const sel = document.getElementById('settings-assistant-character');
    if (!sel) return { error: 'no select' };
    sel.value = 'Clippy';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (document.querySelector('.clippy')) break;
    }
    const el = document.querySelector('.clippy');
    return { el: !!el, width: el ? el.getBoundingClientRect().width : 0 };
  })()`).catch((err) => ({ error: String(err) }));
  record('Clippy character loads and shows', character && character.el === true, JSON.stringify(character));

  // Open a tab so there is a page view for the panel to sit next to.
  await chrome.executeJavaScript('window.aerosurf.createTab("aero://home", true)');
  await sleep(1800);

  // The panel is drawn by the page. The page view must shrink, or the view
  // covers the panel and the Rover button looks broken.
  const panelOpen = await chrome.executeJavaScript(`(async () => {
    document.getElementById('rover-btn').click();
    await new Promise((r) => setTimeout(r, 500));
    const p = document.getElementById('rover-panel');
    return { open: !p.classList.contains('hidden'), display: getComputedStyle(p).display };
  })()`).catch((err) => ({ error: String(err) }));
  record('Rover button opens the panel', panelOpen && panelOpen.open === true && panelOpen.display === 'flex',
    JSON.stringify(panelOpen));

  const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'));
  const view = win && win.getBrowserViews()[0];
  if (view) {
    const content = win.getContentBounds();
    const viewBounds = view.getBounds();
    record('Page view makes room for the panel', content.width - viewBounds.width >= 350,
      `view ${viewBounds.width} of ${content.width}`);
  } else {
    record('Page view makes room for the panel', false, 'no browser view');
  }

  const panelClosed = await chrome.executeJavaScript(`(async () => {
    document.getElementById('rover-close-btn').click();
    await new Promise((r) => setTimeout(r, 500));
    const p = document.getElementById('rover-panel');
    return { hidden: p.classList.contains('hidden') };
  })()`).catch((err) => ({ error: String(err) }));
  record('Rover close button closes the panel', panelClosed && panelClosed.hidden === true, JSON.stringify(panelClosed));
  if (view) {
    const content = win.getContentBounds();
    const viewBounds = view.getBounds();
    record('Page view returns to full width', Math.abs(content.width - viewBounds.width) <= 2,
      `view ${viewBounds.width} of ${content.width}`);
  } else {
    record('Page view returns to full width', false, 'no browser view');
  }

  // Save a picture of the chrome so the look can be checked by eye.
  try {
    await sleep(1500);
    const image = await chrome.capturePage();
    const file = path.join(os.tmpdir(), 'portalicious-chrome.png');
    fs.writeFileSync(file, image.toPNG());
    console.log('SCREENSHOT  ' + file);
  } catch (err) {
    console.log('SCREENSHOT FAILED  ' + err.message);
  }

  return finish();
});

function finish() {
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nCHECK RESULT: ${passed}/${results.length} passed`);
  app.exit(passed === results.length ? 0 : 1);
}
