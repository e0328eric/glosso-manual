// Serve dist/ and start Chromium with --remote-debugging-port=9222 first.
// Optional arguments: site URL, DevTools URL. Requires Node.js 22 or newer.
// The test creates and closes its own tab; it does not use existing tabs.
import assert from "node:assert/strict";
import { referenceIndex } from "../reference-index.js";

const [siteURL = "http://127.0.0.1:8000/", devtoolsURL = "http://127.0.0.1:9222"] = process.argv.slice(2);
const response = await fetch(new URL("/json/new?about:blank", devtoolsURL), { method: "PUT" });
assert(response.ok, `Could not create browser test tab: ${response.status}`);
const tab = await response.json();
const socket = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});
let sequence = 0;
const pending = new Map();
const errors = [];
socket.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails);
  const request = pending.get(message.id);
  if (!request) return;
  pending.delete(message.id);
  clearTimeout(request.timeout);
  if (message.error) request.reject(new Error(JSON.stringify(message.error)));
  else request.resolve(message.result);
};
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Browser timed out: ${method}`));
    }, 10000);
    pending.set(id, { resolve, reject, timeout });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  assert(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
async function waitFor(expression) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await evaluate(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const state = await evaluate(`({ hash: location.hash, title: document.title, ready: document.readyState,
    references: document.querySelectorAll('.clay-reference-link').length,
    anchor: document.querySelector('.clay-symbol-anchor')?.getAttribute('href') })`);
  const history = await call("Page.getNavigationHistory");
  throw new Error(`Browser condition failed: ${expression}\nState: ${JSON.stringify(state)}\nHistory: ${JSON.stringify({ current: history.currentIndex, entries: history.entries.map(entry => entry.url) })}`);
}
const frame = () => evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
const redraw = async () => {
  await evaluate("window.dispatchEvent(new Event('resize'))");
  await frame();
};
async function openChapter(index) {
  const hash = `#/manual/${index}`;
  const title = `${referenceIndex.manual[index][0]} — Glosso`;
  await call("Page.navigate", { url: new URL(hash, siteURL).href });
  await waitFor(`location.hash === ${JSON.stringify(hash)} && document.title === ${JSON.stringify(title)}`);
  await frame();
}

async function verifyTouchScroll(selector) {
  const point = await evaluate(`(() => {
    const viewport = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(element => element.scrollWidth - element.clientWidth >= 140);
    if (!viewport) return null;
    window.layoutTestViewport = viewport;
    viewport.scrollLeft = 0;
    viewport.scrollIntoView({ block: 'center' });
    const bounds = viewport.getBoundingClientRect();
    return { x: bounds.right - 24, y: Math.max(100, bounds.top + 30), id: viewport.dataset.id };
  })()`);
  assert(point, `${selector} should scroll horizontally on mobile`);
  const touch = (type, distance = 0) => call("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: point.x - distance, y: point.y }],
  });
  await touch("touchStart");
  await touch("touchMove", 35);
  await redraw();
  assert(await evaluate("layoutTestViewport.isConnected"), `${selector} was replaced during a swipe`);
  for (const distance of [65, 95, 135]) await touch("touchMove", distance);
  await touch("touchEnd");
  await waitFor("!layoutTestViewport.isConnected");
  const scrollLeft = await evaluate(`document.querySelector('[data-id="${point.id}"]').scrollLeft`);
  assert(scrollLeft >= 90, `${selector} lost its horizontal scroll after a swipe and redraw`);
}

const indexes = [
  { hash: "#/manual", title: "Language manual", link: "document.querySelector('#scene a[href=\"#/manual/86\"]')", item: referenceIndex.manual[86][0] },
  { hash: "#/std", title: "Standard library", link: "[...document.querySelectorAll('#scene a')].find(link => link.textContent === 'Bindgen')", item: "Bindgen" },
];
const symbolRoute = name => {
  const index = referenceIndex.symbols.findIndex(symbol => symbol[0] === name);
  assert(index >= 0, `Missing reference symbol: ${name}`);
  return `#/std/${referenceIndex.symbols[index][4]}/item/${index}`;
};
const openRoute = symbolRoute("File.open");
const accessRoute = symbolRoute("File_Access");
const closeRoute = symbolRoute("File.close");
const referenceLinks = route => `[...document.querySelectorAll('#scene .clay-reference-link')].filter(link => link.getAttribute('href') === ${JSON.stringify(route)})`;
const signatureLink = `${referenceLinks(accessRoute)}.find(link => !link.closest('.clay-table, .clay-prose'))`;
const parameterLink = `${referenceLinks(accessRoute)}.find(link => link.closest('.clay-table'))`;
const proseLink = `${referenceLinks(closeRoute)}.find(link => link.closest('.clay-prose code'))`;
const onOpen = `location.hash === ${JSON.stringify(openRoute)} && !!(${parameterLink}) && !!(${proseLink})`;
const onAccess = `location.hash === ${JSON.stringify(accessRoute)} && document.title === 'File_Access — Glosso'`;

try {
  await call("Runtime.enable");
  await call("Page.enable");
  await call("Page.bringToFront");
  await call("Network.enable");
  await call("Network.setCacheDisabled", { cacheDisabled: true });
  for (const width of [1280, 390]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await call("Emulation.setTouchEmulationEnabled", { enabled: width === 390 });
    for (const index of indexes) {
      await call("Page.navigate", { url: new URL(index.hash, siteURL).href });
      const onIndex = `location.hash === ${JSON.stringify(index.hash)} && document.title === ${JSON.stringify(`${index.title} — Glosso`)}`;
      await waitFor(onIndex);
      const point = await evaluate(`(() => {
        const link = ${index.link};
        link.scrollIntoView({ block: 'center' });
        window.navigationTestLink = link;
        const bounds = link.getBoundingClientRect();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, href: link.getAttribute('href') };
      })()`);
      const mouse = type => call("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
      await mouse("mousePressed");
      // Reproduce a hover/highlighter/resize frame arriving while the link is
      // pressed. Replacing it here loses the browser's subsequent click.
      await redraw();
      assert(await evaluate("navigationTestLink.isConnected"), `${index.hash}: redraw replaced the pressed link`);
      await mouse("mouseReleased");
      const onItem = `location.hash === ${JSON.stringify(point.href)} && document.title === ${JSON.stringify(`${index.item} — Glosso`)}`;
      await waitFor(onItem);
      await evaluate("history.back()");
      await waitFor(onIndex);

      if (width === 390) {
        const touch = await evaluate(`(() => {
          const link = ${index.link}; link.scrollIntoView({ block: 'center' });
          const bounds = link.getBoundingClientRect();
          return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        })()`);
        await call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
        await redraw();
        await call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await waitFor(onItem);
        await evaluate("history.back()");
        await waitFor(onIndex);
      }

      await evaluate(`(${index.link}).focus()`);
      await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" });
      await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await waitFor(onItem);
      await evaluate("history.back()");
      await waitFor(onIndex);

      // Releasing outside a link must also resume rendering, even when the
      // browser emits no click. A later resize should replace the old nodes.
      const cancelPoint = await evaluate(`(() => {
        const link = ${index.link}; link.scrollIntoView({ block: 'center' });
        window.navigationTestLink = link;
        const bounds = link.getBoundingClientRect();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      })()`);
      await call("Input.dispatchMouseEvent", { type: "mousePressed", ...cancelPoint, button: "left", clickCount: 1 });
      await redraw();
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: width - 25, y: 70, button: "left", clickCount: 1 });
      await frame();
      await redraw();
      assert(!await evaluate("navigationTestLink.isConnected"), "Rendering remained paused after a cancelled click");
      assert(await evaluate(onIndex), "Releasing outside the link navigated unexpectedly");
    }
    console.log(`Index navigation passed at ${width}px: held mouse clicks during redraw, keyboard, Back, cancelled clicks${width === 390 ? ", and touch taps" : ""}.`);

    await call("Page.navigate", { url: new URL(openRoute, siteURL).href });
    await waitFor(onOpen);
    assert(await evaluate(`!!(${signatureLink})`), "Signature types have no documentation links");
    for (const name of ["File_Permissions", "Open_Disposition", "Open_Flags", "AsView", "Path_View"]) {
      assert(await evaluate(`${referenceLinks(symbolRoute(name))}.some(link => link.closest('.clay-table'))`),
        `Missing parameter type/default/constraint link: ${name}`);
    }
    assert(await evaluate(`(() => {
      const result = [...document.querySelectorAll('#scene .clay-text')].find(node => node.textContent === 'Fs_Error!File');
      return result?.querySelectorAll('.clay-reference-link').length === 2;
    })()`), "Both return types must link to documentation");
    assert(!await evaluate("!!document.querySelector('#scene a a, #scene button a')"), "Reference links must not nest inside controls");

    const referencePoint = await evaluate(`(() => {
      const link = ${signatureLink};
      link.scrollIntoView({ block: 'center', inline: 'center' });
      window.navigationTestLink = link;
      const bounds = link.getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mousePressed", ...referencePoint, button: "left", clickCount: 1 });
    await redraw();
    assert(await evaluate("navigationTestLink.isConnected"), "Redraw replaced a pressed inline link");
    await call("Input.dispatchMouseEvent", { type: "mouseReleased", ...referencePoint, button: "left", clickCount: 1 });
    await waitFor(onAccess);
    await evaluate("window.referenceReloadMarker = true");
    await call("Page.reload");
    await waitFor(`(${onAccess}) && !window.referenceReloadMarker`);
    await evaluate("history.back()");
    await waitFor(onOpen);

    // The same type occurs in several places. A redraw must keep focus on
    // this parameter-table occurrence rather than moving to the signature.
    await evaluate(`(${parameterLink}).focus()`);
    await redraw();
    assert(await evaluate(`document.activeElement === (${parameterLink})`), "Redraw moved focus to a different occurrence of the link");
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await waitFor(onAccess);
    await evaluate("history.back()");
    await waitFor(onOpen);

    // Reproduce a redraw between popstate and the later hashchange event.
    // replaceState supplies the changed URL without firing hashchange itself.
    for (const [route, ready] of [[accessRoute, onAccess], [openRoute, onOpen]]) {
      await evaluate(`history.replaceState(null, '', ${JSON.stringify(route)}); window.dispatchEvent(new PopStateEvent('popstate'))`);
      await redraw();
      await waitFor(ready);
    }

    const methodPoint = await evaluate(`(() => {
      const link = ${proseLink};
      link.scrollIntoView({ block: 'center', inline: 'center' });
      const bounds = link.getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    })()`);
    if (width === 390) {
      await call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [methodPoint] });
      await redraw();
      await call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await call("Input.dispatchMouseEvent", { type: "mousePressed", ...methodPoint, button: "left", clickCount: 1 });
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", ...methodPoint, button: "left", clickCount: 1 });
    }
    await waitFor(`location.hash === ${JSON.stringify(closeRoute)} && document.querySelector('.clay-symbol-anchor')?.getAttribute('href') === ${JSON.stringify(closeRoute)}`);
    console.log(`Reference navigation passed at ${width}px: signatures, return types, parameter details, prose methods, mouse, keyboard focus, reload, Back${width === 390 ? ", and touch" : ""}.`);
  }

  for (const width of [1280, 390, 320]) {
    const mobile = width < 860;
    await call("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile });
    await call("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    await openChapter(56);
    const clipped = await evaluate(`(() => {
      const articleRight = document.querySelector('.clay-code-body').getBoundingClientRect().right;
      const range = document.createRange();
      return [...document.querySelectorAll('.clay-prose:not(.clay-heading)')].filter(element => {
        range.selectNodeContents(element);
        const right = range.getBoundingClientRect().right;
        const limit = getComputedStyle(element).overflowX === 'hidden'
          ? Math.min(articleRight, element.getBoundingClientRect().right) : articleRight;
        return right > limit + 2;
      }).map(element => element.textContent);
    })()`);
    assert.deepEqual(clipped, [], `Text was clipped at ${width}px`);
    if (mobile) await verifyTouchScroll(".clay-code-body");

    await openChapter(122);
    const table = await evaluate(`(() => {
      const viewport = document.querySelector('.clay-table');
      const cells = [...viewport.querySelectorAll('.clay-text')];
      const headings = cells.filter(cell => cell.style.fontSize === '10px');
      const starts = headings.map(cell => cell.offsetLeft);
      return {
        labels: headings.map(cell => cell.textContent),
        gaps: starts.slice(1).map((left, index) => left - starts[index]),
        sectionInLastColumn: cells.some(cell => cell.offsetLeft === starts[3] && cell.textContent.includes('Constants,')),
        scrollable: viewport.scrollWidth > viewport.clientWidth + 1,
        pageFits: document.documentElement.scrollWidth === document.documentElement.clientWidth,
      };
    })()`);
    assert.deepEqual(table.labels, ["DIRECTIVE", "WRITTEN", "DOES", "EXPLAINED IN"]);
    assert(table.sectionInLastColumn, "Directive references must occupy the fourth column");
    assert(Math.max(...table.gaps) < 2 * Math.min(...table.gaps), `Unbalanced table columns at ${width}px`);
    assert.equal(table.scrollable, mobile, `Unexpected table overflow at ${width}px`);
    assert(table.pageFits, `The table caused the page to scroll horizontally at ${width}px`);
    if (mobile) await verifyTouchScroll(".clay-table");
    console.log(`Responsive layout passed at ${width}px: prose, the four-column index${mobile ? ", and touch scrolling" : ""}.`);
  }

  await call("Emulation.setDeviceMetricsOverride", { width: 320, height: 667, deviceScaleFactor: 1, mobile: true });
  for (const name of ["__FMT_DIGITS_LOWER", "__FMT_DIGITS_UPPER"]) {
    const hash = symbolRoute(name);
    await call("Page.navigate", { url: new URL(hash, siteURL).href });
    await waitFor(`location.hash === ${JSON.stringify(hash)} && document.title === ${JSON.stringify(name + " — Glosso")}`);
    assert(await evaluate("document.querySelector('#scene').textContent.includes('0123456789')"));
  }
  const headingURL = "#/manual/42?heading=direct-payload-access-allow-union-unwrap";
  await call("Page.navigate", { url: new URL(headingURL, siteURL).href });
  await waitFor("!!document.querySelector('#direct-payload-access-allow-union-unwrap')");
  assert(await evaluate("scrollY > 0"), "A desktop heading link must work at phone width");

  await openChapter(122);
  assert(await evaluate(`[...document.querySelectorAll('.clay-table [role="table"]')].some(table =>
    table.querySelector('[role="row"] [role="columnheader"]')?.textContent === 'DIRECTIVE' &&
    !!table.querySelector('[role="row"] [role="cell"]'))`), "Tables must expose rows, headers and cells");

  await openChapter(56);
  await evaluate(`(() => {
    const input = document.getElementById('search-input');
    scrollTo(0, 800);
    input.value = '';
    input.focus({ preventScroll: true });
  })()`);
  await call("Input.insertText", { text: "File" });
  const searchHash = "#/search?q=File";
  await waitFor(`location.hash === ${JSON.stringify(searchHash)} && document.title === 'Search results — Glosso'`);
  assert.equal(await evaluate("scrollY"), 0, "Typing in the toolbar must show the first result");
  const indexed = [
    ...referenceIndex.symbols.map(symbol => [symbol[0], symbol[1], symbol[3]]),
    ...referenceIndex.modules.map(module => module.slice(0, 2)),
    ...referenceIndex.manual.map(chapter => chapter.slice(0, 2)),
  ].filter(fields => fields.some(text => text.toLowerCase().includes("file"))).length;
  assert(await evaluate(`document.querySelector('#scene').textContent.includes('${indexed} MATCHES')`),
    "Search must report every indexed match");
  await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await waitFor("location.hash === '#/manual/56' && scrollY === 800 && document.activeElement.id === 'scene'");
  await evaluate("history.forward()");
  await waitFor(`location.hash === ${JSON.stringify(searchHash)} && document.title === 'Search results — Glosso'`);
  await evaluate(`[...document.querySelectorAll('#scene .clay-action:not(:disabled)')].find(button => button.textContent.trim() === 'Next page')?.click()`);
  // On phones the pager label can wrap into separate commands.
  const pageTwo = searchHash + "&page=2";
  if (await evaluate(`location.hash !== ${JSON.stringify(pageTwo)}`)) {
    await evaluate(`[...document.querySelectorAll('#scene .clay-action:not(:disabled)')].find(button => button.textContent.trim() === 'Next')?.click()`);
  }
  await waitFor(`location.hash === ${JSON.stringify(pageTwo)}`);
  const result = await evaluate(`(() => {
    const link = document.querySelector('#scene .clay-route-link');
    const href = link.getAttribute('href');
    link.click();
    return href;
  })()`);
  await waitFor(`location.hash === ${JSON.stringify(result)}`);
  await evaluate("history.back()");
  await waitFor(`location.hash === ${JSON.stringify(pageTwo)} && document.querySelector('#scene .clay-route-link')?.getAttribute('href') === ${JSON.stringify(result)}`);

  await call("Page.navigate", { url: new URL(openRoute, siteURL).href });
  await waitFor(onOpen);
  const source = await evaluate(`(() => {
    const link = document.querySelector('#scene .clay-source-link');
    const href = link.getAttribute('href');
    link.click();
    return href;
  })()`);
  assert(source.includes("?source=std%2F"));
  assert(await evaluate("document.querySelector('#source-dialog').open && document.querySelector('#source-location').textContent.startsWith('std/')"));
  await evaluate("document.querySelector('#source-dialog').close()");

  await openChapter(56);
  const selection = await evaluate(`(() => {
    const text = document.querySelector('.clay-prose:not(.clay-heading)');
    const range = document.createRange();
    range.selectNodeContents(text);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    return getSelection().toString();
  })()`);
  await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 110, y: 220 });
  await frame();
  assert(selection && await evaluate("getSelection().toString()") === selection, "Hover erased selected text");
  await redraw();
  assert.equal(await evaluate("getSelection().toString()"), selection, "A redraw erased selected text");
  await evaluate(`(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { async writeText(text) { window.copiedCode = text; } } });
    document.querySelector('.clay-code-copy').focus();
  })()`);
  await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" });
  await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await waitFor("!!window.copiedCode");
  await redraw();
  assert(await evaluate(`document.activeElement.classList.contains('clay-code-copy') && document.activeElement.textContent === 'Copied'`),
    "A redraw lost copy feedback or keyboard focus");
  console.log("Frontend regressions passed: narrow API entries, heading links, table semantics, search history, local source locations, and selection and copy.");

  assert.equal(errors.length, 0, JSON.stringify(errors));
} finally {
  socket.close();
  for (const request of pending.values()) clearTimeout(request.timeout);
  await fetch(new URL(`/json/close/${tab.id}`, devtoolsURL));
}
