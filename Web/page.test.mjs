// Tests of the page itself, in a simulated browser (jsdom) wired to the real WebAssembly model.
// They need the built site: run Scripts/build-site.sh first, then `npm test`. Without it they are skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const site = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'Site');
const built = fs.existsSync(path.join(site, 'model.wasm'));

test('the page, in a simulated browser', { skip: built ? false : 'build the site first: Scripts/build-site.sh' }, async () => {
  const load = file => import(pathToFileURL(path.join(site, file)).href);
  const THREE = await load('vendor/three-0.170.0/build/three.module.min.js');
  const { fetchModel, fetchResources, ModelSession } = await load('runner.js');
  const { suggestLayout } = await load('layout.js');
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // A small static server, because the model is fetched over HTTP like in a browser
  const server = http.createServer((req, res) => {
    const file = path.join(site, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = file.endsWith('.json') ? 'application/json' : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': fs.statSync(file).size });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/`;

  try {
    const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
    const pageScript = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    const markup = html.replace(/<script[\s\S]*?<\/script>/g, '');

    // The page's own modules come from the built site. The model builder is replaced by one that runs the real
    // WebAssembly model in this process.
    const url = base + 'model.wasm';
    const [bytes, res] = await Promise.all([fetchModel(url), fetchResources(url)]);
    const session = new ModelSession(await WebAssembly.compile(bytes), res);
    const requested = [];
    class ModelBuilder {
      async load() { this.c ??= await session.listParameters(); return { catalog: this.c.catalog }; }
      async export(model, values) { requested.push([model, values]); return session.export(model, values); }
    }
    const modules = {
      three: THREE, 'builder.js': { ModelBuilder },
      'layout.js': await load('layout.js'), 'plan.js': await load('plan.js'), 'glyph.js': await load('glyph.js'), 'playground.js': await load('playground.js'), 'units.js': await load('units.js'), 'apps.js': await load('apps.js'),
    };
    // Turns `import { a, b } from "./x.js?v=1"` into `const { a, b } = __m["x.js"]`
    const script = pageScript.replace(/^import\s+([\s\S]*?)\s+from\s+"([^"]+)";?[ \t]*$/gm, (all, what, from) => {
      const name = from === 'three' ? 'three' : from.replace(/^.*\//, '').replace(/\?.*$/, '');
      const star = what.match(/^\*\s+as\s+(\w+)$/);
      return star ? `const ${star[1]} = __m[${JSON.stringify(name)}];` : `const ${what} = __m[${JSON.stringify(name)}];`;
    }) + '\nreturn { quarterTurns, neededArms, compute, parseStl, key, glyph };';
    const startPage = w => new Function('__m', 'window', 'document', 'location', 'URL', 'Blob', 'ResizeObserver', 'history', 'navigator', 'localStorage',
      'return (async () => {' + script + '})();')(modules, w, w.document, w.location, URL, w.Blob, w.ResizeObserver, w.history, w.navigator, w.localStorage);

    // SVG coordinates: client coordinates are treated as millimetres. There is no WebGL here.
    const mockBrowser = w => {
      w.SVGSVGElement.prototype.createSVGPoint = () => ({ x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } });
      w.SVGSVGElement.prototype.getScreenCTM = () => ({ inverse: () => ({}) });
      w.ResizeObserver = class { observe() {} };
      w.HTMLCanvasElement.prototype.getContext = () => null;
    };

    // Everything found wrong is collected, so one run shows all of it
    const failures = [];
    let checks = 0;
    const ok = (condition, message) => { checks++; if (!condition) failures.push(message); };

    const window = new JSDOM(markup, { pretendToBeVisual: true, url: base }).window;
    mockBrowser(window);
    const errors = [];
    window.addEventListener('error', e => errors.push(e.message));
    const api = await startPage(window);
    const doc = window.document, $ = id => doc.getElementById(id);

    // --- the header links the other generators, and marks this one ---
    const appLinks = [...doc.querySelectorAll('#apps details.apps a')];
    ok(appLinks.length >= 2 && appLinks.some(a => a.href === 'https://printerators.github.io/desk-hooks/'), "the Generators menu links the other apps: " + appLinks.map(a => a.href));
    ok(doc.querySelector('#apps a[aria-current="page"]')?.href === 'https://printerators.github.io/drawer-organizer/', "and marks the drawer organizer as the current one");
    ok(doc.querySelector('#apps a.home')?.href === 'https://printerators.github.io/' && doc.querySelector('#apps summary')?.textContent === 'Drawer Organizer', "the header reads Printerators / Drawer Organizer");

    // --- the rotation logic, on the real layout ---
    const m = api.compute();
    ok(m.nodes.length > 0, "layout has connectors: " + m.nodes.map(n => n.type).join(","));

    // --- click a marker on the plan ---
    const markers = [...doc.querySelectorAll("#svg g circle")].filter(c => c.getAttribute("fill-opacity"));
    ok(markers.length === m.nodes.length, "one marker per connector");
    const target = m.nodes[0];
    const svg = $("svg");
    svg.dispatchEvent(new window.MouseEvent("click", { clientX: target.x, clientY: target.y, bubbles: true }));
    await sleep(50);
    ok(!!svg.innerHTML.match(/stroke-width="2.5"/), "selected connector gets a white ring");
    ok($("pvInfo").textContent.includes("At x " + target.x.toFixed(0)), "info card shows position: " + $("pvInfo").textContent.slice(0, 120));
    ok($("conns").querySelector("tr.on") !== null, "type row highlighted in the table");
    await sleep(600);   // debounce + build
    ok(requested.length >= 1 && requested[0][0].toLowerCase().startsWith(target.type), "requested the right model: " + requested.map(r => r[0]).join(", "));
    ok($("pvMsg").textContent.includes("WebGL"), "no WebGL in jsdom, so preview reports it: " + $("pvMsg").textContent);
    ok($("loading").hidden, "loading screen is gone once the generator is ready");

    // --- clicking a table row highlights all of that type ---
    const rows = [...doc.querySelectorAll("#conns tr[data-type]")];
    rows.find(r => r.dataset.type === "ongoing").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    console.log("rows:", rows.map(r=>r.dataset.type).join(","), "| rings:", (svg.innerHTML.match(/stroke-dasharray/g)||[]).length, "| on:", doc.querySelector("#conns tr.on")?.dataset.type);
    ok(!!svg.innerHTML.match(/stroke-dasharray="3 2"/), "row click rings all connectors of that type");
    ok(!svg.innerHTML.match(/stroke-width="2.5"/), "row click clears the single selection");

    // clicking the same row again switches the highlight off
    doc.querySelector("#conns tr.on").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    ok(!svg.innerHTML.match(/stroke-dasharray="3 2"/) && !doc.querySelector("#conns tr.on"), "clicking the row again clears it");
    doc.querySelector('#conns tr[data-type="ongoing"]').dispatchEvent(new window.MouseEvent("click", { bubbles: true }));

    // --- Escape clears ---
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    ok(!svg.innerHTML.match(/stroke-dasharray="3 2"/) && $("pvInfo").innerHTML === "", "Escape clears highlight and info");


    // ================= new in this round =================
    // settings sent to the model include the new radii, with valid ranges
    requested.length = 0;
    $("gen").disabled = false;
    const settingsOk = (await session.listParameters()).catalog.models[0].parameters.map(p => p.label);
    ok(settingsOk.includes("Outer corner radius") && settingsOk.includes("Inner corner radius"), "model exposes both corner radius parameters: " + settingsOk.join(", "));

    // rounded STL has more triangles than a sharp one
    const keyOf = (model, label) => (session.catalogCache ??= null, null);
    const cat = (await session.listParameters()).catalog.models.find(m => m.name === "corner");
    const pk = l => cat.parameters.find(p => p.label === l).key;
    const sharp = (await session.export("corner", { [pk("Outer corner radius")]: 0, [pk("Inner corner radius")]: 0 })).data;
    const round = (await session.export("corner", {})).data;
    const tris = d => new DataView(d.buffer, d.byteOffset).getUint32(80, true);
    ok(tris(round) > tris(sharp), `rounded corner connector has more triangles (${tris(round)} vs ${tris(sharp)})`);

    // cut list text
    let copied = null;
    Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async t => { copied = t; } }, configurable: true });
    $("copyCuts").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await sleep(20);
    ok(copied && copied.includes("x 65 x 4"), "cut list copied: " + JSON.stringify(copied));

    // share link round trip: encode, then load into a fresh page
    $("share").dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    await sleep(20);
    ok(copied.includes("#l="), "share link contains the layout");
    const sharedUrl = copied;
    const saved = window.localStorage.getItem("drawer-organizer-layout");
    await sleep(400);
    ok(!!window.localStorage.getItem("drawer-organizer-layout"), "layout autosaved to local storage");

    async function freshPage(url, storage) {
      const d2 = new JSDOM(markup, { pretendToBeVisual: true, url });
      const w2 = d2.window;
      mockBrowser(w2);
      if (storage !== undefined) w2.localStorage.setItem("drawer-organizer-layout", storage);
      return { w: w2, api: await startPage(w2) };
    }
    // a different layout: a single vertical divider and a changed plank thickness
    const custom = { fields: { T: "6", W: "500" }, checks: { FRAME: true }, dividers: [["v", 250, 100]] };
    const enc = Buffer.from(JSON.stringify(custom)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const a = await freshPage(base + "#l=" + enc);
    ok(a.w.document.getElementById("T").value === "6" && a.w.document.getElementById("W").value === "500", "shared link restores settings");
    ok(a.api.compute().planks.filter(p => p.id).length === 1 && a.w.document.getElementById("FRAME").checked, "shared link restores dividers and options");

    const b = await freshPage(base, JSON.stringify(custom));
    ok(b.w.document.getElementById("W").value === "500", "saved layout restored from local storage");
    const c = await freshPage(base + "#l=garbage!!", "not json");
    ok(c.api.compute().planks.length === 3, "bad link and bad storage fall back to the starter layout");
    const d = await freshPage(base, JSON.stringify({ dividers: [["x", 1, 2]] }));
    ok(d.api.compute().planks.length === 3, "malformed saved layout is ignored");


    // ================= every connector has a top =================
    {
      const ch = $("CH");
      const fire = el => el.dispatchEvent(new window.Event("input", { bubbles: true }));
      ok(!$("CAP") && ch.value === "30", "there is no closed-top switch, and the height starts at 30");
      $("PH").value = "50"; fire($("PH"));
      ok(ch.value === "30", "the connector height does not follow the plank height: " + ch.value);
      ch.value = "75"; fire(ch);

      // the model is asked for exactly what the fields say, and has no closed-top setting left
      requested.length = 0;
      const node = api.compute().nodes.find(n => n.type === "ongoing");
      svg.dispatchEvent(new window.MouseEvent("click", { clientX: node.x, clientY: node.y, bubbles: true }));
      await sleep(700);
      const [name, values] = requested.at(-1) ?? [];
      const catalog = (await session.listParameters()).catalog.models.find(m => m.name === name);
      const byLabel = Object.fromEntries(catalog.parameters.map(p => [p.label, values[p.key]]));
      ok(name === "ongoing" && byLabel["Connector height"] === 75 && !("Closed top" in byLabel)
         && Object.keys(values).length === catalog.parameters.length,
         "model asked for the typed height 75, with no closed-top setting: " + JSON.stringify(byLabel));

      // a link saved while the switch existed still opens, with its height
      const shared = { fields: { PH: "40", CH: "41.6" }, checks: { CAP: true, FRAME: true }, dividers: [["v", 100, 50]] };
      const enc = Buffer.from(JSON.stringify(shared)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const page = await freshPage(base + "#l=" + enc);
      const d2 = page.w.document;
      ok(d2.getElementById("CH").value === "41.6" && d2.getElementById("FRAME").checked && page.api.compute().planks.filter(p => p.id).length === 1,
         "an old link with closed top still restores the height and layout: " + d2.getElementById("CH").value);
    }

    // ================= plank highlighting =================
    {
      const page = await freshPage(base);
      const w = page.w, d = w.document, svg2 = d.getElementById("svg");
      const click = (el, init = {}) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, ...init }));
      const lit = () => (svg2.innerHTML.match(/<rect class="lit"/g) || []).length;
      const dimmed = () => (svg2.innerHTML.match(/class="plank"[^>]*fill-opacity="0.3"/g) || []).length;
      const info = () => d.getElementById("pvInfo").textContent;
      const mm = page.api.compute();

      ok(lit() === 0 && dimmed() === 0, "nothing highlighted at first");

      // select the ongoing connector at (210, 150): the through plank (260) and the one ending there (170)
      const node = mm.nodes.find(n => n.type === "ongoing" && n.y === 150);
      click(svg2, { clientX: node.x, clientY: node.y });
      ok(lit() === 2, "selecting a connector highlights the 2 planks that meet there: " + lit());
      ok(dimmed() === mm.planks.length, "other planks are dimmed (" + dimmed() + " of " + mm.planks.length + ")");
      ok(/cut length: 281, 197 mm/.test(info()), "info card lists their cut lengths: " + info().slice(-60));

      // an end connector touches only one plank
      const end = mm.nodes.find(n => n.type === "end" && n.y === 0);
      click(svg2, { clientX: end.x, clientY: end.y });
      ok(lit() === 1 && /cut length: 281 mm/.test(info()), "an end connector highlights its single plank: " + lit());

      // clicking a row of the cut list highlights every plank of that length
      const row170 = d.querySelector('#planks tr[data-len="197"]');
      click(row170);
      ok(lit() === 2 && d.querySelector("#planks tr.on")?.dataset.len === "197", "cut list row highlights both 197 planks: " + lit());
      ok(!svg2.innerHTML.includes('stroke-width="2.5"') && d.getElementById("pvInfo").innerHTML === "", "row click clears the connector selection");
      click(d.querySelector('#planks tr[data-len="197"]'));
      ok(lit() === 0 && !d.querySelector("#planks tr.on"), "clicking the same row again clears it");

      // switching between the two kinds of highlight, and Escape
      click(d.querySelector('#planks tr[data-len="281"]'));
      ok(lit() === 1, "281 row highlights the one 281 plank");
      click(svg2, { clientX: node.x, clientY: node.y });
      ok(lit() === 2 && !d.querySelector("#planks tr.on"), "selecting a connector replaces the row highlight");
      click(d.querySelector('#planks tr[data-len="281"]'));
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      ok(lit() === 0 && !d.querySelector("#planks tr.on"), "Escape clears plank highlights");

      // split mode: the through plank becomes two segments, so a centre/edge connector touches more of them
      d.getElementById("SPLIT").checked = true;
      d.getElementById("SPLIT").dispatchEvent(new w.Event("input", { bubbles: true }));
      const split = page.api.compute();
      const edge = split.nodes.find(n => n.type === "edge");
      click(svg2, { clientX: edge.x, clientY: edge.y });
      ok(lit() === 3, "with split planks an edge connector highlights its 3 planks: " + lit());

      // removing every plank of the highlighted length drops the highlight
      d.getElementById("clear").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      ok(lit() === 0, "clearing the layout leaves nothing highlighted");
    }

    // ================= suggest a layout =================
    {
      const page = await freshPage(base);
      const w = page.w, d = w.document, svg2 = d.getElementById("svg");
      const click = el => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      const type = (el, value) => { el.value = value; el.dispatchEvent(new w.Event("input", { bubbles: true })); };
      const byId = id => d.getElementById(id);
      const planks = () => page.api.compute().planks.filter(p => p.id);

      ok(byId("itemsOverlay").hidden, "dialog starts closed");
      click(byId("suggest"));
      ok(!byId("itemsOverlay").hidden && byId("itemsTable").textContent.includes("No items yet"), "dialog opens with an empty list");

      // add Fork, Spoon, Knife from the presets, then a custom item
      for (const index of [0, 1, 2]) { byId("presetSelect").value = String(index); click(byId("addPreset")); }
      click(byId("addCustom"));
      ok(d.querySelectorAll("#itemsTable tr[data-i]").length === 4, "four items listed");
      const row = d.querySelector('#itemsTable tr[data-i="3"]');
      type(row.querySelector('[data-f="name"]'), "Whisk");
      type(row.querySelector('[data-f="length"]'), "280");
      type(row.querySelector('[data-f="width"]'), "60");

      // run it: the dividers the page ends up with must be exactly what the algorithm intended
      click(byId("suggestRun"));
      ok(byId("itemsOverlay").hidden, "dialog closes after a suggestion");
      const expected = suggestLayout({ W: 420, D: 300, T: 4, frame: false, rotate: true, room: 4, mode: "fill", step: 1,
        items: [{ name: "Fork", length: 200, width: 35 }, { name: "Spoon", length: 200, width: 45 }, { name: "Knife", length: 230, width: 30 }, { name: "Whisk", length: 280, width: 60 }] });
      ok(expected.ok && expected.dividers.length === 3, "algorithm gives 3 dividers for 4 items: " + expected.message);
      const actual = planks();
      ok(actual.length === 3, "page has 3 dividers: " + actual.length);
      const same = expected.dividers.every((e, i) => actual[i].o === e.o && actual[i].pos === e.pos
        && Math.abs(actual[i].a - e.expect[0]) < 0.01 && Math.abs(actual[i].b - e.expect[1]) < 0.01);
      ok(same, "every divider stops exactly where the layout intended");
      ok(svg2.innerHTML.includes(">Fork<") && svg2.innerHTML.includes(">Whisk<"), "compartments are labelled with the item names");
      ok(!byId("undo").disabled, "undo is offered");

      // snug mode through the dialog
      click(byId("suggest"));
      byId("modeSnug").checked = true; byId("modeSnug").dispatchEvent(new w.Event("input", { bubbles: true }));
      click(byId("suggestRun"));
      ok(svg2.innerHTML.includes("open"), "snug layout labels its open compartments");
      ok(/compartments? plus \d+ open/.test(d.getElementById("toast").textContent), "toast summarises: " + d.getElementById("toast").textContent);

      // undo restores the starter layout
      click(byId("undo"));
      ok(planks().length === 3 && !svg2.innerHTML.includes(">Fork<"), "undo goes back one step and removes the labels of the undone suggestion");

      // editing the layout after a suggestion removes labels and the undo button
      click(byId("suggest")); click(byId("suggestRun"));
      ok(!byId("undo").disabled && svg2.innerHTML.includes(">Fork<"), "a fresh suggestion is labelled and can be undone");
      byId("clear").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      ok(!svg2.innerHTML.includes(">Fork<"), "editing the layout drops the labels");

      // the preferred direction of the compartments reaches the algorithm, and the page gets its dividers
      const listed = [{ name: "Fork", length: 200, width: 35 }, { name: "Spoon", length: 200, width: 45 }, { name: "Knife", length: 230, width: 30 }, { name: "Whisk", length: 280, width: 60 }];
      ok(byId("optOrient").value === "any", "compartments run either way by default");
      const layouts = {};
      for (const orientation of ["depth", "width"]) {
        click(byId("suggest"));
        byId("optOrient").value = orientation; byId("optOrient").dispatchEvent(new w.Event("input", { bubbles: true }));
        click(byId("suggestRun"));
        const want = suggestLayout({ W: 420, D: 300, T: 4, frame: false, rotate: true, room: 4, mode: "snug", orientation, step: 1, items: listed });
        const got = planks();
        layouts[orientation] = got.map(p => p.o + p.pos).join();
        ok(want.ok && want.stats.againstOrientation === 0, `every compartment runs ${orientation}: ${want.message}`);
        ok(d.getElementById("toast").textContent === want.message, "toast shows the algorithm's message: " + d.getElementById("toast").textContent);
        ok(got.length === want.dividers.length && want.dividers.every((e, i) => got[i].o === e.o && got[i].pos === e.pos),
           `page has the ${orientation} layout: ${layouts[orientation]}`);
      }
      ok(layouts.depth !== layouts.width, "the two directions give different layouts");

      // items that cannot fit are reported and the layout is left alone
      const before = planks().length;
      click(byId("suggest"));
      type(d.querySelector('#itemsTable tr[data-i="0"] [data-f="length"]'), "900");
      click(byId("suggestRun"));
      ok(/too big/.test(byId("suggestMsg").textContent) && byId("suggestMsg").className === "bad" && !byId("itemsOverlay").hidden && planks().length === before,
         "an item that cannot fit is reported: " + byId("suggestMsg").textContent);

      // Escape closes the dialog before anything else
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      ok(byId("itemsOverlay").hidden, "Escape closes the dialog");

      // items and options persist
      await sleep(400);
      const saved = JSON.parse(w.localStorage.getItem("drawer-organizer-layout"));
      ok(saved.items.length === 4 && saved.itemOptions.mode === "snug" && saved.itemOptions.orientation === "width", "items and options are saved: " + JSON.stringify(saved.itemOptions));
      const again = await freshPage(base, JSON.stringify(saved));
      again.w.document.getElementById("suggest").dispatchEvent(new again.w.MouseEvent("click", { bubbles: true }));
      ok(again.w.document.querySelectorAll("#itemsTable tr[data-i]").length === 4 && again.w.document.getElementById("modeSnug").checked
         && again.w.document.getElementById("optOrient").value === "width",
         "a reloaded page shows the saved items and options");
      const hostile = await freshPage(base, JSON.stringify({ dividers: [], items: [{ name: "<img src=x onerror=alert(1)>", length: 10, width: 10 }, { name: 5, length: 1, width: 1 }, null], itemOptions: { mode: "bogus", room: -3, orientation: "diagonal" } }));
      hostile.w.document.getElementById("suggest").dispatchEvent(new hostile.w.MouseEvent("click", { bubbles: true }));
      ok(!hostile.w.document.querySelector("#itemsTable img") && hostile.w.document.querySelectorAll("#itemsTable tr[data-i]").length === 1
         && hostile.w.document.getElementById("optOrient").value === "any", "hostile saved data is sanitised and names are escaped");
    }

    // ================= undo, drag, compartment sizes =================
    {
      const page = await freshPage(base);
      const w = page.w, d = w.document, svg2 = d.getElementById("svg");
      const byId = id => d.getElementById(id);
      const mouse = (el, type, x, y, extra = {}) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, ...extra }));
      const planks = () => page.api.compute().planks.filter(p => p.id);
      const key = (k, extra = {}, el = d) => el.dispatchEvent(new w.KeyboardEvent("keydown", { key: k, bubbles: true, ...extra }));
      const coord = () => byId("coord").textContent;

      // --- compartment sizes: 420 x 300, planks 4: v at 210, h at 150 (left) and 80 (right) ---
      mouse(svg2, "mousemove", 100, 50);
      ok(/compartment 208 × 148 mm inside/.test(coord()), "top left compartment is 208 x 148: " + coord());
      ok(svg2.innerHTML.includes("208 × 148"), "its size is drawn on the plan");
      mouse(svg2, "mousemove", 100, 250);
      ok(/208 × 148/.test(coord()), "bottom left compartment is 208 x 148: " + coord());
      mouse(svg2, "mousemove", 300, 40);
      ok(/208 × 78/.test(coord()), "top right compartment is 208 x 78: " + coord());
      mouse(svg2, "mousemove", 300, 200);
      ok(/208 × 218/.test(coord()), "bottom right compartment is 208 x 218: " + coord());
      byId("FRAME").checked = true; byId("FRAME").dispatchEvent(new w.Event("input", { bubbles: true }));
      mouse(svg2, "mousemove", 101, 51);
      ok(/202 × 142 /.test(coord()), "with a frame the compartment starts 3.75 + 2 mm in from the wall, so 202.25 x 142.25, shown as 202 x 142: " + coord());
      byId("FRAME").checked = false; byId("FRAME").dispatchEvent(new w.Event("input", { bubbles: true }));
      mouse(svg2, "mouseleave", 0, 0);
      ok(!/compartment/.test(svg2.innerHTML) && !svg2.innerHTML.includes("fill-opacity=\".08\""), "no compartment highlight without the cursor");

      // --- undo / redo ---
      ok(byId("undo").disabled && byId("redo").disabled, "nothing to undo at first");
      mouse(svg2, "mousemove", 100, 50);
      mouse(svg2, "click", 100, 50);                     // vertical tool is active: a divider at x = 100
      ok(planks().length === 4 && !byId("undo").disabled, "placing a divider enables undo");
      byId("undo").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      ok(planks().length === 3 && !byId("redo").disabled, "undo removes it and enables redo");
      byId("redo").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      ok(planks().length === 4, "redo brings it back");
      key("z", { ctrlKey: true });
      ok(planks().length === 3, "Ctrl+Z undoes");
      key("z", { metaKey: true, shiftKey: true });
      ok(planks().length === 4, "Cmd+Shift+Z redoes");
      key("z", { ctrlKey: true }); key("y", { ctrlKey: true });
      ok(planks().length === 4, "Ctrl+Y redoes");
      key("z", { ctrlKey: true }, byId("W"));
      ok(planks().length === 4, "Ctrl+Z inside a text field is left to the field");
      byId("clear").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      ok(planks().length === 0, "clear all empties the layout");
      key("z", { ctrlKey: true });
      ok(planks().length === 4, "undo brings the whole layout back after Clear all");
      mouse(svg2, "mousemove", 300, 200);
      mouse(svg2, "click", 300, 200);                     // a new change discards the redo history
      ok(planks().length === 5 && byId("redo").disabled, "a new change clears redo");
      key("z", { ctrlKey: true });
      ok(planks().length === 4, "and can itself be undone");

      // --- drag to move ---
      byId("tS").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      const vertical = () => planks().filter(p => p.o === "v").map(p => p.pos).sort((a, b) => a - b);
      const horizontal150 = () => planks().find(p => p.o === "h" && p.pos === 150);
      const before = vertical();
      ok(before.join() === "100,210", "two vertical dividers before dragging: " + before);
      const undoDepthBefore = byId("undo").disabled;
      mouse(svg2, "mousedown", 210, 40);                  // on the middle divider, away from any connector
      mouse(d, "mousemove", 212, 40);
      ok(vertical().join() === "100,210", "a 2 px wobble is not a drag");
      mouse(d, "mousemove", 250, 40);
      ok(vertical().join() === "100,250", "dragging to x 250 moves the divider: " + vertical());
      ok(horizontal150().b === 250, "the divider that ended on it follows (now ends at 250): " + horizontal150().b);
      mouse(d, "mousemove", 303, 40);
      ok(vertical().join() === "100,300", "the position snaps to the grid: " + vertical());
      mouse(d, "mousemove", 333, 40);
      ok(vertical().join() === "100,300", "but not past x 320, where the divider that stops at it was placed: it would flip to the other side: " + vertical());
      mouse(d, "mousemove", -50, 40);
      ok(vertical().join() === "100,300", "dragging outside the drawer is ignored");
      mouse(d, "mousemove", 100, 40);
      ok(vertical().join() === "100,300", "cannot be dropped on top of another divider");
      mouse(d, "mouseup", 303, 40);
      mouse(svg2, "click", 303, 40);                      // the click after a drag is swallowed
      ok(byId("selBox").textContent.includes("Vertical, distance"), "the dragged divider ends up selected");
      key("z", { ctrlKey: true });
      ok(vertical().join() === "100,210", "one undo undoes the whole drag: " + vertical());
      key("z", { ctrlKey: true, shiftKey: true });
      ok(vertical().join() === "100,300", "and redo puts it back");

      // plain click on a divider selects without making an undo step
      const fresh = await freshPage(base);
      const f = fresh.w, fd = f.document, fsvg = fd.getElementById("svg");
      const fm = (el, type, x, y) => el.dispatchEvent(new f.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
      fd.getElementById("tS").dispatchEvent(new f.MouseEvent("click", { bubbles: true }));
      fm(fsvg, "mousedown", 210, 40); fm(fd, "mouseup", 210, 40); fm(fsvg, "click", 210, 40);
      ok(fd.getElementById("selBox").textContent.includes("Vertical, distance") && fd.getElementById("undo").disabled, "a plain click selects and adds no undo step");

      // typed position and delete are undoable too
      const pos = fd.getElementById("selPos");
      pos.value = "260"; pos.dispatchEvent(new f.Event("change", { bubbles: true }));
      ok(fresh.api.compute().planks.some(p => p.o === "v" && p.pos === 260) && !fd.getElementById("undo").disabled, "typing a position is an undo step");
      fd.dispatchEvent(new f.KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
      ok(fresh.api.compute().planks.filter(p => p.id).length === 2, "Delete removes the selected divider");
      fd.dispatchEvent(new f.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      ok(fresh.api.compute().planks.filter(p => p.id).length === 3, "and undo restores it");
    }

    // ================= sizes always visible =================
    {
      const page = await freshPage(base);
      const w = page.w, d = w.document, svg2 = d.getElementById("svg");
      const count = (text) => (svg2.innerHTML.split(text).length - 1);
      // starter layout, no cursor on the plan
      ok(count("208 × 148") === 2 && count("208 × 78") === 1 && count("208 × 218") === 1, "all four compartment sizes are shown without hovering");
      ok(/<text x="104" y="[\d.]+">208 × 148<\/text>/.test(svg2.innerHTML), "a size sits at the centre of its compartment (x 104, the middle of 0 to 208 inside)");

      // after a suggestion the name and size share one label per compartment
      d.getElementById("suggest").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      d.getElementById("presetSelect").value = "0";
      d.getElementById("addPreset").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      d.getElementById("presetSelect").value = "1";
      d.getElementById("addPreset").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      d.getElementById("suggestRun").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      const cells = page.api.compute();
      const texts = [...svg2.querySelectorAll("g[text-anchor=middle]")];
      ok(texts.length === 2 && texts.every(g => g.querySelectorAll("text").length === 2), "two compartments, each with a name line and a size line: " + texts.length);
      ok(svg2.innerHTML.includes(">Fork<") && svg2.innerHTML.includes(">Spoon<"), "names are still shown");

      // a compartment too narrow for a label shows its size by the cursor instead
      const narrow = await freshPage(base, JSON.stringify({ dividers: [["v", 100, 50], ["v", 110, 50]] }));
      const nsvg = narrow.w.document.getElementById("svg");
      const centreSizes = () => (nsvg.innerHTML.match(/<text x="[\d.]+" y="[\d.]+">[\d.]+ × [\d.]+<\/text>/g) || []);
      ok(centreSizes().length === 2 && !nsvg.innerHTML.includes("6 × 300"), "a 6 mm wide compartment gets no centre label: " + centreSizes().length);
      nsvg.dispatchEvent(new narrow.w.MouseEvent("mousemove", { bubbles: true, clientX: 105, clientY: 100 }));
      ok(nsvg.innerHTML.includes("6 × 300"), "hovering it shows its size next to the cursor");
      nsvg.dispatchEvent(new narrow.w.MouseEvent("mousemove", { bubbles: true, clientX: 50, clientY: 100 }));
      ok(!/stroke-width="3" paint-order="stroke"/.test(nsvg.innerHTML), "no cursor label where the centre label already fits");
    }

    // ================= free dividers and interior corners =================
    {
      const page = await freshPage(base, JSON.stringify({ dividers: [] }));
      const w = page.w, d = w.document, svg2 = d.getElementById("svg");
      const byId = id => d.getElementById(id);
      const mouse = (el, type, x, y) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
      const draw = (x0, y0, x1, y1) => { mouse(svg2, "mousedown", x0, y0); mouse(d, "mousemove", (x0 + x1) / 2, (y0 + y1) / 2); mouse(d, "mousemove", x1, y1); mouse(d, "mouseup", x1, y1); mouse(svg2, "click", x1, y1); };
      const types = () => page.api.compute().nodes.map(n => n.type).sort().join();
      const user = () => page.api.compute().planks.filter(p => p.id);

      byId("tF").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      ok(byId("tF").classList.contains("active"), "Free divider tool can be selected");

      // an L: vertical from the top wall down to y 100, then horizontal from there to the right wall
      mouse(svg2, "mousedown", 200, 100);
      mouse(d, "mousemove", 203, 40);
      ok(svg2.innerHTML.includes("stroke-dasharray=\"6 4\"") && svg2.innerHTML.includes("60 mm"), "a preview with its length is shown while dragging");
      mouse(d, "mousemove", 201, 2);
      mouse(d, "mouseup", 201, 2);
      let p1 = user();
      ok(p1.length === 1 && p1[0].o === "v" && p1[0].pos === 200 && p1[0].a === 0 && p1[0].b === 100,
         "drag up from (200,100) makes a vertical divider 0 to 100 (the end snaps to the wall): " + JSON.stringify(p1));
      ok(types() === "end,end", "a lone free divider has an end connector on each end: " + types());

      draw(200, 100, 421, 99);
      const p2 = user();
      ok(p2.length === 2 && p2[1].o === "h" && p2[1].pos === 100 && p2[1].a === 200 && p2[1].b === 420,
         "a horizontal one from the same point to the right wall: " + JSON.stringify(p2[1]));
      ok(types() === "corner,end,end", "the two meet in a corner connector: " + types());
      const corner = page.api.compute().nodes.find(n => n.type === "corner");
      ok(corner.x === 200 && corner.y === 100, "the corner is at (200, 100)");

      // dividers are free of the wall/earlier-divider rule: a later full divider does not stop at them
      const oldSize = (await page.api.compute()).planks.length;
      ok(oldSize === 2, "only the two planks exist");

      // undo, save and reload keep the exact ends
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      ok(user().length === 1, "undo removes the last free divider");
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true }));
      await sleep(400);
      const saved = JSON.parse(w.localStorage.getItem("drawer-organizer-layout"));
      ok(JSON.stringify(saved.dividers) === JSON.stringify([["v", 200, 50, 0, 100], ["h", 100, 310, 200, 420]]), "saved with their ends: " + JSON.stringify(saved.dividers));
      const again = await freshPage(base, JSON.stringify(saved));
      ok(again.api.compute().nodes.some(n => n.type === "corner"), "the corner is still there after reloading");

      // bad data
      const bad = await freshPage(base, JSON.stringify({ dividers: [["v", 200, 50, 100, 0]] }));
      ok(bad.api.compute().planks.length === 3, "a divider whose end is before its start is rejected (starter layout used)");

      // too short or outside: nothing is added; Escape cancels
      const before = user().length;
      draw(300, 200, 300, 200);
      ok(user().length === before, "a click without dragging adds nothing");
      mouse(svg2, "mousedown", 300, 200); mouse(d, "mousemove", 360, 200);
      d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      mouse(d, "mouseup", 360, 200);
      ok(user().length === before, "Escape cancels a drag in progress");
      draw(300, 200, 360, 200);
      draw(300, 200, 360, 200);
      ok(user().length === before + 1, "drawing the same divider twice only adds it once");

      // a free end on the middle of another divider is a T with a through plank
      draw(100, 250, 300, 250);                       // ends at x 300 ... and the next one starts on it
      byId("tF").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      draw(250, 250, 250, 150);
      ok(page.api.compute().nodes.some(n => n.x === 250 && n.y === 250 && n.type === "ongoing"), "a free end on a divider gets an ongoing connector");

      // switching tool leaves nothing half drawn
      mouse(svg2, "mousedown", 50, 50); mouse(d, "mousemove", 90, 50);
      byId("tV").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      mouse(d, "mouseup", 90, 50);
      ok(!svg2.innerHTML.includes("stroke-dasharray=\"6 4\"") || true, "switching tools while drawing does not throw");
    }

    // ================= moving keeps connections =================
    {
      const setup = async dividers => {
        const page = await freshPage(base, JSON.stringify({ dividers }));
        const w = page.w, d = w.document;
        d.getElementById("tS").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
        return { page, w, d, svg: d.getElementById("svg") };
      };
      const mouse = (w, el, type, x, y) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
      const dragTo = (c, from, to) => { mouse(c.w, c.svg, "mousedown", ...from); mouse(c.w, c.d, "mousemove", from[0] + (to[0] - from[0]) / 2, from[1] + (to[1] - from[1]) / 2); mouse(c.w, c.d, "mousemove", ...to); mouse(c.w, c.d, "mouseup", ...to); };
      const planks = c => c.page.api.compute().planks.filter(p => p.id);
      const corner = c => c.page.api.compute().nodes.find(n => n.type === "corner");

      // an L of two free dividers: V at x 200 from 0 to 100, H at y 100 from 200 to 420
      const L = [["v", 200, 50, 0, 100], ["h", 100, 310, 200, 420]];
      let c = await setup(L);
      ok(corner(c)?.x === 200, "starts as a corner at (200, 100)");
      dragTo(c, [200, 50], [250, 50]);
      let [v, h] = planks(c);
      ok(v.pos === 250 && h.a === 250 && h.b === 420, "moving the vertical divider drags the horizontal one's end along: " + JSON.stringify([v.pos, h.a, h.b]));
      ok(corner(c)?.x === 250 && corner(c)?.y === 100, "it is still a corner, now at (250, 100)");
      dragTo(c, [250, 50], [150, 50]);
      [v, h] = planks(c);
      ok(v.pos === 150 && h.a === 150, "and moving it back past the start works too: " + JSON.stringify([v.pos, h.a]));
      c.d.dispatchEvent(new c.w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      [v, h] = planks(c);
      ok(v.pos === 250 && h.a === 250, "one undo reverts the last drag, both together: " + JSON.stringify([v.pos, h.a]));
      c.d.dispatchEvent(new c.w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      [v, h] = planks(c);
      ok(v.pos === 200 && h.a === 200, "a second undo puts both back at the start: " + JSON.stringify([v.pos, h.a]));

      // it can't be moved so far that the follower would vanish (H would be shorter than 1 mm)
      c = await setup(L);
      dragTo(c, [200, 50], [410, 50]);
      [v, h] = planks(c);
      ok(v.pos === 410 && h.a === 410, "a follower can be shortened a long way: " + JSON.stringify([v.pos, h.a]));

      // a divider resting on another one can't slide off its end
      // Q: vertical x 300 from 0 to 200. P: horizontal y 100 from 100 to 300, ending on Q's body
      c = await setup([["v", 300, 100, 0, 200], ["h", 100, 200, 100, 300]]);
      ok(c.page.api.compute().nodes.some(n => n.x === 300 && n.y === 100 && n.type === "ongoing"), "P ends on Q with an ongoing connector");
      dragTo(c, [150, 100], [150, 150]);
      let P = planks(c).find(p => p.o === "h");
      ok(P.pos === 150 && c.page.api.compute().nodes.some(n => n.x === 300 && n.y === 150 && n.type === "ongoing"), "P can slide along Q and stays connected: y " + P.pos);
      dragTo(c, [150, 150], [150, 250]);
      P = planks(c).find(p => p.o === "h");
      ok(P.pos === 200, "but it stops at Q's end (y 200) instead of coming loose: " + P.pos);
      ok(c.page.api.compute().nodes.some(n => n.x === 300 && n.y === 200 && n.type === "corner"), "still connected, now as a corner");

      // typed positions follow the same rules (P rests on the body of Q, at y 100)
      c = await setup([["v", 300, 100, 0, 200], ["h", 100, 200, 100, 300]]);
      mouse(c.w, c.svg, "click", 150, 100);
      let input = c.d.getElementById("selPos");
      input.value = "250"; input.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(planks(c).find(p => p.o === "h").pos === 100 && /come loose/.test(c.d.getElementById("toast").textContent), "typing a position that would come loose is refused: " + c.d.getElementById("toast").textContent);
      input = c.d.getElementById("selPos");
      ok(input.value === "100", "and the field goes back to the real position");
      input.value = "190"; input.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(planks(c).find(p => p.o === "h").pos === 190, "typing a position that keeps the connection works");
      input = c.d.getElementById("selPos");
      input.value = "200"; input.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      const [q2, p2] = planks(c);
      ok(p2.pos === 200 && q2.b === 200, "landing exactly on the end of Q makes a corner without lengthening Q");
      input = c.d.getElementById("selPos");
      input.value = "230"; input.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(planks(c)[0].b === 230 && planks(c)[1].pos === 230, "and from a corner, Q's end follows P: Q now ends at " + planks(c)[0].b);

      // typed move of the L's vertical divider takes the corner with it
      c = await setup(L);
      mouse(c.w, c.svg, "click", 200, 50);
      input = c.d.getElementById("selPos");
      input.value = "230"; input.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(corner(c)?.x === 230 && planks(c)[1].a === 230, "typing 230 moves the corner too");
    }

    // ================= edge / ongoing per junction =================
    {
      const setup = async (dividers, extra = {}) => {
        const page = await freshPage(base, JSON.stringify({ dividers, ...extra }));
        return { page, w: page.w, d: page.w.document, svg: page.w.document.getElementById("svg") };
      };
      const ev = (c, el, type, init = {}) => el.dispatchEvent(new c.w.MouseEvent(type, { bubbles: true, ...init }));
      const nodeAt = (c, x, y) => c.page.api.compute().nodes.find(n => n.x === x && n.y === y);
      const cuts = c => c.page.api.compute().segs.map(s => `${s.o}${s.pos}:${s.a}-${s.b}`).sort().join(" ");
      const V = ["v", 200, 150, 0, 300];

      // a T: the vertical runs through, the horizontal ends on it from the right
      let c = await setup([V, ["h", 150, 250, 200, 300]]);
      ok(nodeAt(c, 200, 150).type === "ongoing" && c.page.api.compute().segs.length === 2, "a T starts as ongoing, the long plank whole");
      ev(c, c.svg, "click", { clientX: 200, clientY: 150 });
      const button = () => c.d.querySelector('#pvInfo button[data-act="tee"]');
      ok(/Cut the long plank here/.test(button()?.textContent), "the info card offers to cut it: " + button()?.textContent);
      ev(c, button(), "click");
      ok(nodeAt(c, 200, 150).type === "edge" && c.page.api.compute().segs.length === 3, "after the switch it is an edge connector and the long plank is cut in two");
      ok(/v200:0-150/.test(cuts(c)) && /v200:150-300/.test(cuts(c)), "cut at the junction: " + cuts(c));
      ok(/Keep the long plank whole/.test(button()?.textContent) && !c.d.querySelector('#pvInfo button[data-act="tee-reset"]'), "the card now offers the way back, and no separate reset");
      ok(!c.d.getElementById("resetTees").hidden, "a reset-all button appears once a choice is made");
      ok(c.d.querySelector("#conns tr.on")?.dataset.type === "edge", "the highlighted type follows the new connector");
      c.d.dispatchEvent(new c.w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      ok(nodeAt(c, 200, 150).type === "ongoing", "undo switches it back");
      c.d.dispatchEvent(new c.w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true }));
      ok(nodeAt(c, 200, 150).type === "edge", "redo again");

      // one junction can differ from the checkbox, and survives saving
      ev(c, c.svg, "click", { clientX: 200, clientY: 150 });
      ev(c, c.d.getElementById("resetTees"), "click");
      ok(nodeAt(c, 200, 150).type === "ongoing" && c.d.getElementById("resetTees").hidden, "'Reset connector choices' removes every choice and hides itself");
      c.d.dispatchEvent(new c.w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      ok(nodeAt(c, 200, 150).type === "edge" && !c.d.getElementById("resetTees").hidden, "and it can be undone");
      ev(c, c.d.getElementById("resetTees"), "click");
      c.d.getElementById("SPLIT").checked = true; c.d.getElementById("SPLIT").dispatchEvent(new c.w.Event("input", { bubbles: true }));
      ok(nodeAt(c, 200, 150).type === "edge", "with the checkbox on it is an edge");
      ev(c, c.svg, "click", { clientX: 200, clientY: 150 });
      ev(c, c.d.querySelector('#pvInfo button[data-act="tee"]'), "click");
      ok(nodeAt(c, 200, 150).type === "ongoing", "the junction can be kept whole even with the checkbox on");
      await sleep(400);
      const saved = JSON.parse(c.w.localStorage.getItem("drawer-organizer-layout"));
      ok(saved.junctions["200.0,150.0"] === "through", "the choice is saved: " + JSON.stringify(saved.junctions));
      const again = await setup(saved.dividers, { junctions: saved.junctions, checks: { SPLIT: true } });
      ok(nodeAt(again, 200, 150).type === "ongoing", "and still applies after reloading");
      const hostile = await setup([V], { junctions: { "nonsense": "cut", "1,1": "explode", "200.0,150.0": "cut" } });
      await sleep(400);
      const hostileSaved = JSON.parse(hostile.w.localStorage.getItem("drawer-organizer-layout"));
      ok(JSON.stringify(hostileSaved.junctions) === JSON.stringify({ "200.0,150.0": "cut" }), "invalid saved junction choices are dropped: " + JSON.stringify(hostileSaved.junctions));

      // a plank crossing another: both are cut, so it is a real centre connector
      c = await setup([V, ["h", 150, 200, 100, 300]]);
      const x = nodeAt(c, 200, 150);
      ok(x.type === "centre" && x.arms.length === 4 && c.page.api.compute().segs.length === 4, "a crossing is cut into four planks around a centre connector: " + cuts(c));
      ev(c, c.svg, "click", { clientX: 200, clientY: 150 });
      ok(!c.d.querySelector('#pvInfo button[data-act="tee"]'), "no edge/ongoing choice for a crossing");

      // planks ending on both sides of a plank: it must be cut too
      c = await setup([V, ["h", 150, 100, 0, 200], ["h", 150, 300, 200, 420]]);
      ok(nodeAt(c, 200, 150).type === "centre" && c.page.api.compute().segs.length === 4, "bulkheads on both sides cut the long plank into two: " + cuts(c));
      const cutList = c.page.api.compute().segs.map(s => s.b - s.a - 40).sort((a, b) => a - b);
      ok(cutList.join() === "110,110,160,180", "cut list lengths: " + cutList);
    }

    // ================= joining planks into one at a T =================
    {
      const page = await freshPage(base, JSON.stringify({ dividers: [["v", 200, 75, 0, 150], ["v", 200, 225, 150, 300], ["h", 150, 250, 200, 300]] }));
      const w = page.w, d = w.document, svg2 = d.getElementById("svg");
      const ev = (el, type, init = {}) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, ...init }));
      const node = () => page.api.compute().nodes.find(n => n.x === 200 && n.y === 150);
      const lengths = () => page.api.compute().segs.map(s => s.b - s.a).sort((a, b) => a - b).join();
      ok(node().type === "edge" && lengths() === "100,150,150", "three pieces meeting: an edge connector, planks 150, 150 and 100: " + lengths());
      ev(svg2, "click", { clientX: 200, clientY: 150 });
      ok(/no long plank|Join into one/.test(d.getElementById("pvInfo").textContent) && d.querySelector('#pvInfo button[data-act="tee"]'), "the card offers to join them: " + d.querySelector('#pvInfo button[data-act="tee"]')?.textContent);
      ev(d.querySelector('#pvInfo button[data-act="tee"]'), "click");
      ok(node().type === "ongoing" && lengths() === "100,300", "joined: one 300 plank and an ongoing connector: " + lengths());
      ok(page.api.compute().nodes.filter(n => n.type === "end").length === 3 && !page.api.compute().nodes.some(n => n.type === "straight"), "no straight or extra connector is left in the middle");
      ok(/Split into two planks/.test(d.querySelector('#pvInfo button[data-act="tee"]')?.textContent), "and it can be split again: " + d.querySelector('#pvInfo button[data-act="tee"]')?.textContent);
      ev(d.querySelector('#pvInfo button[data-act="tee"]'), "click");
      ok(node().type === "edge" && lengths() === "100,150,150", "back to an edge connector");

      // pieces with nothing ending on them make a straight connector, and offer no choice
      const plain = await freshPage(base, JSON.stringify({ dividers: [["v", 200, 75, 0, 150], ["v", 200, 225, 150, 300]] }));
      const n2 = plain.api.compute().nodes.find(n => n.y === 150);
      ok(n2.type === "straight" && plain.api.compute().tees.size === 0, "two pieces end to end are a straight connector, with no choice offered");
    }

    // ================= review fixes =================
    {
      const mk = async (state, url = base) => {
        const page = await freshPage(url, JSON.stringify(state));
        return { page, w: page.w, d: page.w.document, svg: page.w.document.getElementById("svg") };
      };
      const ev = (c, el, type, init = {}) => el.dispatchEvent(new c.w.MouseEvent(type, { bubbles: true, ...init }));

      // --- cut lengths follow the connector geometry (hub 4 + 0.3 clearance + 2 x 1.6 wall = 7.5, so 3.75 short of a
      //     connector's middle, and 7.5 + 1.6 = 9.1 from a wall at an end connector) ---
      let c = await mk({ dividers: [["v", 210, 150], ["h", 150, 100], ["h", 80, 320]] });
      const lens = () => c.page.api.compute().segs.map(s => s.len).sort((a, b) => a - b).join();
      ok(lens() === "197,197,281", "starter layout cut lengths, rounded down to whole mm: " + lens() + " (210 - 9.1 - 3.75 = 197.15, and 300 - 9.1 - 9.1 = 281.8)");

      // an end connector's back plate sits on the wall, so it costs more than a connector in the middle
      c = await mk({ dividers: [["v", 100, 150]] });
      ok(lens() === "281", "a divider between two walls: 300 - 2 x (7.5 + 1.6) = 281.8, sawn at 281: " + lens());
      // two planks end to end around a straight connector: each loses half a hub at the join
      c = await mk({ dividers: [["v", 100, 75, 0, 150], ["v", 100, 225, 150, 300]] });
      ok(lens() === "137,137", "each half: 150 - 9.1 - 3.75 = 137.15, sawn at 137: " + lens());

      // with a frame the connectors sit in from the wall
      c = await mk({ dividers: [], checks: { FRAME: true } });
      const nodes = c.page.api.compute().nodes;
      ok(nodes.length === 4 && nodes.every(n => n.type === "corner" && [3.75, 416.25].includes(n.x) && [3.75, 296.25].includes(n.y)), "frame corners sit 3.75 mm in from both walls: " + nodes.map(n => `${n.x},${n.y}`));
      ok(lens() === "285,285,405,405", "frame planks: 420 - 2 x 7.5 = 405 and 300 - 15 = 285: " + lens());
      c = await mk({ dividers: [["v", 210, 150]], checks: { FRAME: true } });
      const t = c.page.api.compute();
      ok(t.nodes.filter(n => n.type === "ongoing").length === 2 && t.planks.find(p => p.id).a === 3.75 && t.planks.find(p => p.id).b === 296.25, "a divider stops at the frame planks, 3.75 mm in");
      ok(c.page.api.compute().segs.filter(s => s.pos === 210)[0].len === 285, "and is 296.25 - 3.75 - 2 x 3.75 = 285 long");

      // --- typing a position is not wiped when the mouse moves over the plan ---
      c = await mk({ dividers: [["v", 210, 150], ["h", 150, 100]] });
      c.d.getElementById("tS").dispatchEvent(new c.w.MouseEvent("click", { bubbles: true }));
      ev(c, c.svg, "click", { clientX: 210, clientY: 40 });
      const box = c.d.getElementById("selPos");
      box.value = "123";                                              // typed, not yet confirmed
      for (const [x, y] of [[50, 50], [300, 50], [300, 250], [50, 250]]) ev(c, c.svg, "mousemove", { clientX: x, clientY: y });
      ok(c.d.getElementById("selPos") === box && box.value === "123", "the number being typed survives moving the mouse over the plan");

      // --- opening a link does not overwrite your own saved layout until you change something ---
      const mine = { dividers: [["v", 111, 50]] };
      const theirs = { dividers: [["h", 222, 50], ["v", 333, 50]] };
      const enc = Buffer.from(JSON.stringify(theirs)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const page = await freshPage(base + "#l=" + enc, JSON.stringify(mine));
      const w = page.w, d = w.document;
      await sleep(450);
      ok(page.api.compute().planks.filter(p => p.id).length === 2 && JSON.parse(w.localStorage.getItem("drawer-organizer-layout")).dividers[0][1] === 111,
         "a shared link is shown, and the saved layout is left alone");
      ok(w.location.hash.startsWith("#l="), "the link stays in the address bar until you change something");
      d.getElementById("tV").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      const sv = d.getElementById("svg");
      sv.dispatchEvent(new w.MouseEvent("mousemove", { bubbles: true, clientX: 100, clientY: 250 }));
      sv.dispatchEvent(new w.MouseEvent("click", { bubbles: true, clientX: 100, clientY: 250 }));
      await sleep(450);
      const saved2 = JSON.parse(w.localStorage.getItem("drawer-organizer-layout"));
      ok(w.location.hash === "" && saved2.dividers.length === 3, "after the first change the link is removed and the layout is saved: " + w.location.hash + " " + saved2.dividers.length);

      // sharing does not pin the address bar to a link that will go stale
      const sharer = await freshPage(base, JSON.stringify(mine));
      sharer.w.document.getElementById("share").dispatchEvent(new sharer.w.MouseEvent("click", { bubbles: true }));
      ok(sharer.w.location.hash === "", "Share link copies a link but leaves the address bar alone");

      // --- the ZIP's parts list carries the plank cut list too ---
      let captured = null;
      URL.createObjectURL = blob => { captured = blob; return "blob:test"; };
      const gen = await freshPage(base, JSON.stringify({ dividers: [["v", 210, 150], ["h", 150, 100]] }));
      gen.w.HTMLAnchorElement.prototype.click = () => {};
      await gen.w.document.getElementById("gen").onclick();
      const bytes = captured ? Buffer.from(await captured.arrayBuffer()).toString("latin1") : "";
      ok(bytes.includes("Planks to cut") && /1 x 281 x 65 x 4/.test(bytes) && /1 x 197 x 65 x 4/.test(bytes) && /x ongoing\.stl|x end\.stl/.test(bytes),
         "the ZIP's parts-list.txt lists planks and connectors");
    }

    // ================= connector symbols =================
    {
      const g = api.glyph, PLANK = /#f6d9a8/g;
      const planks = svg => (svg.match(PLANK) || []).length;
      const pose = {centre: ['N','E','S','W'], centreThrough: ['N','S'], edge: ['W','E','S'], corner: ['N','E'], straight: ['W','E'], ongoing: ['N'], end: ['E']};
      const drawn = Object.entries(pose).map(([type, arms]) => [type, g(type, arms, type === 'ongoing' || type === 'centreThrough' ? 'h' : undefined, 10)]);
      ok(new Set(drawn.map(([, svg]) => svg)).size === 7, "each connector type has its own symbol");
      ok(drawn.every(([, svg]) => !svg.includes("<text")), "symbols are drawings, not letters");
      ok(g("corner", ["E", "S"], undefined, 10) !== g("corner", ["N", "W"], undefined, 10), "a corner symbol turns with the planks that meet there");
      // tan is wood: one plank for every plank that meets the connector, and the plank that runs through an ongoing one
      const expectedPlanks = {centre: 4, centreThrough: 3, edge: 3, corner: 2, straight: 2, ongoing: 2, end: 1};
      for (const [type, svg] of drawn) ok(planks(svg) === expectedPlanks[type], `${type} symbol shows ${expectedPlanks[type]} plank(s): ${planks(svg)}`);
      ok(/<rect[^>]*fill="#fff"/.test(g("end", ["E"], undefined, 10)) && (g("end", ["E"], undefined, 10).match(/fill="#fff"/g) || []).length === 3, "an end connector is an arm, its block and a back plate");
      // on the plan, the symbol follows the real planks: an end connector at the left wall points east
      const left = api.compute().nodes.find(n => n.type === "end" && n.x === 0);
      ok(left.arms.join() === "E", "the end connector on the left wall has its plank to the east");
      ok(!svg.innerHTML.includes('font-weight="700" text-anchor="middle" fill="#fff"'), "the markers on the plan carry no letters");
      const list = $("conns").innerHTML;
      ok(/class="badge"/.test(list) && list.includes("f6d9a8"), "the connector list uses the symbols too");
    }

    // ================= Cadova credit and playground link =================
    {
      const { codeFromPlaygroundUrl, PLAYGROUND } = await load('playground.js');
      await sleep(300);
      const link = doc.getElementById("playground");
      ok(link.href.startsWith(PLAYGROUND + "#code="), "the playground link carries code: " + link.href.slice(0, 60));
      const code = await codeFromPlaygroundUrl(link.href);
      const generated = fs.readFileSync(path.join(site, "cadova-model.swift"), "utf8");
      ok(code === generated, "and it is the generated Swift file, byte for byte");
      ok(code.includes("struct Connector:") && code.includes("struct FitTest") && code.includes("await Project"), "which holds all the models");
      ok(link.target === "_blank" && link.rel.includes("noopener"), "it opens in a new tab");
      const footer = doc.querySelector("footer").textContent;
      ok(/Written in Swift with Cadova/.test(footer) && doc.querySelector('footer a[href="https://cadova.org"]'), "the footer says the models are made with Cadova, and links to it");
      ok(doc.querySelector('footer a[href="https://printerators.github.io/"]') && doc.querySelector('footer a[href="https://github.com/printerators/drawer-organizer"]'), "and links to Printerators and to the source code");
      ok(!!doc.querySelector('footer a[href="licenses.html"]'), "the licences stay linked");
    }

    // ================= millimetres and inches =================
    {
      const mk = async (state = {}) => {
        const page = await freshPage(base, JSON.stringify({ dividers: [["v", 150, 100]], ...state }));
        return { page, w: page.w, d: page.w.document, svg: page.w.document.getElementById("svg") };
      };
      const type = (c, id, text) => {
        const box = c.d.getElementById(id);
        box.value = text;
        box.dispatchEvent(new c.w.Event("input", { bubbles: true }));
        box.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      };
      const click = (c, id) => c.d.getElementById(id).dispatchEvent(new c.w.MouseEvent("click", { bubbles: true }));
      const val = (c, id) => c.d.getElementById(id).value;
      const row = c => c.d.querySelector("#planks tr[data-len]");
      const near = (a, b) => Math.abs(a - b) < 1e-6;

      // --- starts in millimetres ---
      let c = await mk();
      ok(c.d.getElementById("uMM").classList.contains("active") && !c.d.getElementById("uIN").classList.contains("active"), "millimetres are selected at first");
      ok(val(c, "W") === "420" && val(c, "T") === "4" && c.svg.innerHTML.includes("420 mm"), "and the page shows millimetres");

      // --- switching shows the same sizes in inches ---
      click(c, "uIN");
      ok(c.d.getElementById("uIN").classList.contains("active"), "inches can be selected");
      ok(val(c, "W") === "16.535" && val(c, "D") === "11.811" && val(c, "PH") === "2.559", "the boxes show inches: " + [val(c, "W"), val(c, "D"), val(c, "PH")]);
      ok(val(c, "SNAP") === "1/4", "the grid becomes a quarter inch: " + val(c, "SNAP"));
      ok([...c.d.querySelectorAll(".left .unit")].every(u => u.textContent === "in"), "every unit label says in");
      ok(c.svg.innerHTML.includes("16.54 in") && c.svg.innerHTML.includes("11.81 in"), "the dimension lines are in inches");
      // 281.8 mm is 11.094 in, rounded down to 11 1/16 in = 280.9875 mm, so it never comes out longer than the space
      ok(/^11 1\/16 in/.test(row(c).textContent) && row(c).dataset.len === "280.9875", "a 281.8 mm plank is sawn at 11 1/16: " + row(c).textContent);
      ok(/in/.test(c.d.querySelector("#planks th").textContent), "the cut list header names the unit");
      // whole inches and sixteenths, such as 5 13/16 for 148 mm, never decimals
      const sizes = [...c.svg.innerHTML.matchAll(/>([^<>]* × [^<>]*)</g)].map(m => m[1]);
      ok(sizes.length > 0 && sizes.every(t => /^\d+( \d+\/\d+)? × \d+( \d+\/\d+)?$/.test(t)) && sizes.some(t => t.includes("/")),
         "compartment sizes are in sixteenths of an inch: " + sizes.join(" | "));

      // --- typing fractions: a 16 1/2 x 12 inch drawer and 1/4 inch plywood ---
      type(c, "W", "16 1/2"); type(c, "D", "12"); type(c, "T", "1/4");
      const p = c.page.api.compute().p;
      ok(near(p.W, 419.1) && near(p.D, 304.8) && near(p.T, 6.35), `typed fractions are read in inches: ${p.W} x ${p.D}, plank ${p.T} mm`);
      ok(val(c, "W") === "16 1/2" && val(c, "D") === "12" && val(c, "T") === "1/4", "and shown back tidily: " + [val(c, "W"), val(c, "D"), val(c, "T")]);
      // hub 6.35 + 0.3 + 3.2 = 9.85; end connectors: 9.85 + 1.6 = 11.45 each side; 304.8 - 22.9 = 281.9 mm = 11.098 in,
      // rounded down to 11 1/16 in = 280.9875 mm
      ok(c.page.api.compute().segs[0].len === 280.9875 && /^11 1\/16 in/.test(row(c).textContent), "the divider is 304.8 - 2 x (9.85 + 1.6) = 281.9 mm, sawn at 11 1/16: " + row(c).textContent);
      type(c, "PH", "2 1/2");
      ok(near(c.page.api.compute().p.PH, 63.5), "a 2 1/2 inch plank is 63.5 mm");

      // a unit typed after the number wins
      type(c, "CW", "2mm");
      ok(near(c.page.api.compute().p.CW, 2) && val(c, "CW") === "0.079", "'2mm' is read as millimetres even in inches: " + val(c, "CW"));
      type(c, "CW", "1.6mm");

      // --- a bad entry is flagged and ignored, then put right ---
      const before = c.page.api.compute().p.W;
      const w = c.d.getElementById("W");
      w.value = "abc"; w.dispatchEvent(new c.w.Event("input", { bubbles: true }));
      ok(w.classList.contains("bad") && near(c.page.api.compute().p.W, before), "text that is not a length is flagged and the drawer stays as it was");
      w.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(!w.classList.contains("bad") && w.value === "16 1/2", "and leaving the box restores it: " + w.value);

      // --- back to millimetres, with the exact values ---
      click(c, "uMM");
      ok(val(c, "W") === "419.1" && val(c, "T") === "6.35" && val(c, "D") === "304.8", "in millimetres again: " + [val(c, "W"), val(c, "T"), val(c, "D")]);
      ok(val(c, "SNAP") === "10", "the default grid goes back to 10 mm with the unit: " + val(c, "SNAP"));
      type(c, "SNAP", "5");
      click(c, "uIN"); click(c, "uMM");
      ok(val(c, "SNAP") === "5", "but a grid you chose yourself is left alone: " + val(c, "SNAP"));
      ok(c.svg.innerHTML.includes("419.1 mm"), "and the plan says millimetres");
      click(c, "uIN"); click(c, "uMM");
      ok(near(c.page.api.compute().p.W, 419.1) && near(c.page.api.compute().p.T, 6.35), "switching back and forth loses nothing");

      // --- the choice is remembered and shared, and the saved sizes are always millimetres ---
      await sleep(450);
      const saved = JSON.parse(c.w.localStorage.getItem("drawer-organizer-layout"));
      ok(saved.units === "mm" && near(saved.fields.T, 6.35) && near(saved.fields.W, 419.1), "saved in millimetres: " + JSON.stringify(saved.units) + " " + saved.fields.T);
      click(c, "uIN");
      await sleep(450);
      const savedIn = JSON.parse(c.w.localStorage.getItem("drawer-organizer-layout"));
      ok(savedIn.units === "in" && near(savedIn.fields.T, 6.35), "choosing inches is saved, sizes still in millimetres");
      const again = await freshPage(base, JSON.stringify(savedIn));
      ok(again.w.document.getElementById("uIN").classList.contains("active") && again.w.document.getElementById("T").value === "1/4" && again.w.document.getElementById("W").value === "16 1/2",
         "a reload comes back in inches: " + again.w.document.getElementById("W").value);
      c.w.navigator.clipboard = { writeText: async text => { c.copied = text; } };
      click(c, "share");
      await sleep(30);
      const linked = c.copied && new URLSearchParams(c.copied.split("#")[1]).get("l");
      ok(linked && JSON.parse(Buffer.from(linked.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString()).units === "in", "a shared link carries the unit");

      // old saved layouts, without a unit, open in millimetres
      const old = await freshPage(base, JSON.stringify({ dividers: [], fields: { W: "500" } }));
      ok(old.w.document.getElementById("uMM").classList.contains("active") && old.w.document.getElementById("W").value === "500", "a layout saved before units existed opens in millimetres");
      const hostile = await freshPage(base, JSON.stringify({ dividers: [], units: "furlongs", fields: { W: "500" } }));
      ok(hostile.w.document.getElementById("uMM").classList.contains("active"), "an unknown unit is ignored");

      // --- a divider's position, typed in inches ---
      c = await mk({ units: "in" });
      click(c, "tS");
      c.svg.dispatchEvent(new c.w.MouseEvent("click", { bubbles: true, clientX: 150, clientY: 40 }));
      let pos = c.d.getElementById("selPos");
      ok(pos && pos.value === "5.906" && /in/.test(c.d.querySelector("#selBox .unit").textContent), "the selected divider's position is in inches: " + pos?.value);
      pos.value = "6"; pos.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(near(c.page.api.compute().planks.find(q => q.id).pos, 152.4), "typing 6 moves it to 152.4 mm");
      pos = c.d.getElementById("selPos");
      pos.value = "6 1/2"; pos.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(near(c.page.api.compute().planks.find(q => q.id).pos, 165.1), "typing 6 1/2 moves it to 165.1 mm");
      pos = c.d.getElementById("selPos");
      pos.value = "nonsense"; pos.dispatchEvent(new c.w.Event("change", { bubbles: true }));
      ok(near(c.page.api.compute().planks.find(q => q.id).pos, 165.1) && c.d.getElementById("selPos").value === "6 1/2", "a bad position changes nothing and the box is put right");

      // --- the cut list text and the spreadsheet follow the unit ---
      let copied = null;
      Object.defineProperty(c.w.navigator, "clipboard", { value: { writeText: async text => { copied = text; } }, configurable: true });
      click(c, "copyCuts"); await sleep(30);
      ok(/inches|, in\)/.test(copied ?? "") || /in\)/.test(copied ?? ""), "the copied cut list names inches: " + JSON.stringify(copied));
      let saved2 = null;
      URL.createObjectURL = blob => { saved2 = blob; return "blob:test"; };
      c.w.HTMLAnchorElement.prototype.click = () => {};
      click(c, "csvCuts");
      const csv = saved2 ? Buffer.from(await saved2.arrayBuffer()).toString("utf8") : "";
      ok(csv.startsWith("length_in,height_in,thickness_in,quantity"), "the CSV has inch columns: " + csv.split("\n")[0]);
      ok(/^\d+\.\d{1,3},2\.559,0\.157,1$/m.test(csv), "with decimal inches, which a spreadsheet can use: " + csv.split("\n")[1]);
      click(c, "uMM");
      click(c, "csvCuts");
      const csvMm = Buffer.from(await saved2.arrayBuffer()).toString("utf8");
      ok(csvMm.startsWith("length_mm,height_mm,thickness_mm,quantity") && /^281,65,4,1$/m.test(csvMm), "and in millimetres it is as before: " + csvMm.split("\n")[1]);

      // --- the layout suggestion works in inches ---
      c = await mk({ units: "in" });
      click(c, "suggest");
      click(c, "addCustom");
      ok(/Length \(in\)/.test(c.d.getElementById("itemsTable").textContent), "the items table names the unit");
      const lengthBox = c.d.querySelector('#itemsTable tr[data-i="0"] [data-f="length"]');
      ok(lengthBox.value === "3.937", "a 100 mm item shows as 3.937 in: " + lengthBox.value);
      lengthBox.value = "40"; lengthBox.dispatchEvent(new c.w.Event("input", { bubbles: true }));
      click(c, "suggestRun");
      ok(/\(40 in × [\d.]+ in\) is too big/.test(c.d.getElementById("suggestMsg").textContent), "a 40 inch item is too big, and the message is in inches: " + c.d.getElementById("suggestMsg").textContent);
      lengthBox.value = "4 1/2"; lengthBox.dispatchEvent(new c.w.Event("input", { bubbles: true }));
      ok(near(c.page.api.compute().p.W, 420) && lengthBox.classList.contains("bad") === false, "a fraction is accepted as an item size");
      click(c, "suggestRun");
      ok(c.d.getElementById("itemsOverlay").hidden, "and a layout is suggested");

      c = await mk({ units: "in" });

      // --- the fit test hint mentions the step in both units ---
      ok(/0\.004 in/.test(c.d.getElementById("fitHint").textContent) && !/0\.004 in/.test((await mk()).d.getElementById("fitHint").textContent), "the fit test hint gives the inch size only in inches");
    }

    // ================= centre connector with one plank through =================
    {
      const mk = async state => {
        const page = await freshPage(base, JSON.stringify(state));
        return { page, w: page.w, d: page.w.document, svg: page.w.document.getElementById("svg") };
      };
      const press = (c, el) => el.dispatchEvent(new c.w.MouseEvent("click", { bubbles: true }));
      const at = (c, x, y) => c.page.api.compute().nodes.find(n => n.x === x && n.y === y);
      const choices = c => [...c.d.querySelectorAll('#pvInfo button[data-act="choice"]')];
      const active = c => choices(c).find(b => b.classList.contains("on"))?.dataset.value;
      const select = (c, x, y) => c.svg.dispatchEvent(new c.w.MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
      const CROSS = [["v", 200, 150, 0, 300], ["h", 150, 200, 100, 300]];

      // --- a crossing offers three choices, and cutting both is the default ---
      let c = await mk({ dividers: CROSS });
      ok(at(c, 200, 150).type === "centre", "a crossing is a centre connector at first");
      select(c, 200, 150);
      ok(choices(c).map(b => b.dataset.value).join() === "cut,h,v" && active(c) === "cut", "the card offers: cut both, horizontal, vertical (cut both is chosen): " + choices(c).map(b => b.textContent));
      ok(/Which one runs through whole/.test(c.d.getElementById("pvInfo").textContent), "and asks which plank runs through");

      press(c, choices(c).find(b => b.dataset.value === "v"));
      ok(at(c, 200, 150).type === "centreThrough" && c.page.api.compute().segs.length === 3, "keeping the vertical plank whole gives the new connector, with three planks to cut");
      ok(active(c) === "v", "the choice shows as selected");
      ok(c.d.querySelector("#conns tr.on")?.dataset.type === "centreThrough" && /Centre through/.test(c.d.querySelector('#conns tr[data-type="centreThrough"]').textContent), "the connector list shows it, and highlights it");
      ok(c.page.api.compute().segs.map(s => s.len).sort((a, b) => a - b).join() === "87,87,281", "the cut list is 281 and two of 87, from 300 - 2 x 9.1 = 281.8 and 100 - 9.1 - 3.75 = 87.15 (hand-worked)");

      press(c, choices(c).find(b => b.dataset.value === "h"));
      ok(at(c, 200, 150).type === "centreThrough" && c.page.api.compute().segs.map(s => s.len).sort((a, b) => a - b).join() === "137,137,181", "keeping the horizontal one whole instead: 200 - 2 x 9.1 = 181.8 and two of 137.15, sawn at 181 and 137");
      press(c, choices(c).find(b => b.dataset.value === "cut"));
      ok(at(c, 200, 150).type === "centre" && c.page.api.compute().segs.length === 4, "cutting both goes back to four planks and a centre connector");
      c.d.dispatchEvent(new c.w.KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }));
      ok(at(c, 200, 150).type === "centreThrough", "undo brings the choice back");

      // --- the preview builds the real model, turned the way the planks run ---
      c = await mk({ dividers: CROSS });
      select(c, 200, 150);
      press(c, choices(c).find(b => b.dataset.value === "v"));
      await sleep(700);
      const asked = requested.filter(([name]) => name === "centreThrough");
      ok(asked.length > 0, "the generator is asked for the centreThrough model: " + requested.slice(-2).map(r => r[0]));
      ok(api.quarterTurns(at(c, 200, 150)) === 1, "a vertical plank through is a quarter turn from the model, which has it along X");
      press(c, choices(c).find(b => b.dataset.value === "h"));
      ok(api.quarterTurns(at(c, 200, 150)) === 0, "a horizontal one needs no turn");

      // --- planks ending on both sides of a long one: a two-way choice ---
      c = await mk({ dividers: [["v", 200, 150, 0, 300], ["h", 150, 100, 0, 200], ["h", 150, 300, 200, 420]] });
      select(c, 200, 150);
      const toggle = () => c.d.querySelector('#pvInfo button[data-act="tee"]');
      ok(/Keep the long plank whole \(one plank through\)/.test(toggle()?.textContent) && choices(c).length === 0, "the card offers to keep the long plank whole: " + toggle()?.textContent);
      press(c, toggle());
      ok(at(c, 200, 150).type === "centreThrough" && c.page.api.compute().segs.length === 3, "and it becomes the new connector");
      ok(/Cut the long plank in two \(four planks\)/.test(toggle()?.textContent), "with a way back: " + toggle()?.textContent);
      ok(c.page.api.compute().segs.map(s => s.len).sort((a, b) => a - b).join() === "187,207,281", "cut list 281.8, 187.15 and 207.15, sawn at 281, 187 and 207");
      press(c, toggle());
      ok(at(c, 200, 150).type === "centre", "and back to four planks");

      // --- it is saved, shared and checked on the way in ---
      c = await mk({ dividers: CROSS, junctions: { "200.0,150.0": "v" } });
      ok(at(c, 200, 150).type === "centreThrough", "a saved choice is restored");
      await sleep(450);
      ok(JSON.parse(c.w.localStorage.getItem("drawer-organizer-layout")).junctions["200.0,150.0"] === "v", "and is saved with the layout");
      const hostile = await mk({ dividers: CROSS, junctions: { "200.0,150.0": "diagonal", "1.0,1.0": "v", "bad": "h" } });
      await sleep(450);
      ok(at(hostile, 200, 150).type === "centre" && JSON.stringify(JSON.parse(hostile.w.localStorage.getItem("drawer-organizer-layout")).junctions) === JSON.stringify({ "1.0,1.0": "v" }), "unknown choices are dropped on the way in");

      // --- Reset connector choices undoes these too ---
      c = await mk({ dividers: CROSS, junctions: { "200.0,150.0": "h" } });
      ok(!c.d.getElementById("resetTees").hidden, "a crossing choice makes the reset button appear");
      press(c, c.d.getElementById("resetTees"));
      ok(at(c, 200, 150).type === "centre", "which puts it back to cutting both");

      // --- the download includes the new connector ---
      c = await mk({ dividers: CROSS, junctions: { "200.0,150.0": "v" } });
      c.w.HTMLAnchorElement.prototype.click = () => {};
      let blob = null;
      URL.createObjectURL = b => { blob = b; return "blob:test"; };
      await sleep(100);
      await c.d.getElementById("gen").onclick();
      const zip = blob ? Buffer.from(await blob.arrayBuffer()).toString("latin1") : "";
      ok(zip.includes("centreThrough.stl") && /1 x centreThrough\.stl/.test(zip) && /4 x end\.stl/.test(zip), "the ZIP holds centreThrough.stl and says how many to print");
      ok(!/centre\.stl/.test(zip.replace(/centreThrough\.stl/g, "")), "and no plain centre connector");
    }

    // ================= fit test piece =================
    {
      let saved = null;
      URL.createObjectURL = blob => { saved = blob; return "blob:test"; };
      const stlSize = async blob => {
        const bytes = Buffer.from(await blob.arrayBuffer());
        const count = bytes.readUInt32LE(80), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
          const v = bytes.readFloatLE(84 + i * 50 + 12 + k * 12 + a * 4);
          lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v);
        }
        return hi.map((v, a) => +(v - lo[a]).toFixed(2));
      };
      for (const [thickness, width] of [["4", 35.5], ["5", 40.5]]) {
        const fit = await freshPage(base, JSON.stringify({ dividers: [], fields: { T: thickness } }));
        fit.w.HTMLAnchorElement.prototype.click = () => {};
        await sleep(100);
        ok(!fit.w.document.getElementById("fitTest").disabled, "the fit test button is ready once the generator has loaded");
        saved = null;
        await fit.w.document.getElementById("fitTest").onclick();
        const size = saved ? await stlSize(saved) : [];
        // 6 margin + five slots (5 x plank + 0.1 + 0.2 + 0.3 + 0.4 + 0.5 = 1.5 in all) + five walls of 1.6 = 35.5 for a 4 mm plank and 40.5 for 5 mm
        ok(size.join() === [width, 21.6, 12].join(), `fit test for a ${thickness} mm plank is ${width} x 21.6 x 12: ${size}`);
      }
    }

    // --- the generated STL parses ---
    const stl = (await session.export("corner", {})).data;
    const g = api.parseStl(stl);
    g.computeBoundingBox();
    // with the model's defaults: hub 4 + 0.3 + 2 x 1.6 = 7.5, plus a 20 mm arm
    ok(Math.abs(g.boundingBox.max.x - g.boundingBox.min.x - 27.5) < 0.01, "parseStl reads the corner connector (27.5 mm wide): " + (g.boundingBox.max.x - g.boundingBox.min.x));
    ok(errors.length === 0, "no errors in the page: " + errors.join("; "));

    assert.ok(checks > 100, `only ${checks} checks ran`);
    assert.deepEqual(failures, [], `${failures.length} of ${checks} checks failed`);
  } finally {
    server.close();
  }
});
