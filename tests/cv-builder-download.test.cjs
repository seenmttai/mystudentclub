// Adapted from canonical master tests/cv-builder-download.test.cjs for the Airy Flow mobile CV builder.
// Master exposes triggerBlobDownload(); the mobile builder's equivalent is deliverDownloadedBlob() with the Flutter
// blobToBase64Handler bridge (kept as-is). These assertions pin the same contract: the blob URL must outlive the
// click, cleanup must still run when the click throws, and the native bridge receives base64 + filename.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'cv-builder', 'cv-script.js'), 'utf8').replace(/\r\n/g, '\n');

function loadHelper(overrides = {}) {
    const start = source.indexOf('function blobToBase64');
    const end = source.indexOf('async function deliverDownloadedBlob', start);
    const endFn = source.indexOf('\n}\n', end) + 3;
    assert.notEqual(start, -1, 'blobToBase64 helper should exist');
    assert.notEqual(end, -1, 'deliverDownloadedBlob should exist');

    const link = { style: {}, clickCalled: false, removed: false, click() { this.clickCalled = true; }, remove() { this.removed = true; }, ...overrides.link };
    const timers = [];
    const revokedUrls = [];
    class FakeReader {
        readAsDataURL() { this.result = 'data:application/pdf;base64,QUJD'; setTimeout(() => this.onload && this.onload(), 0); }
    }
    const sandbox = {
        window: { flutter_inappwebview: overrides.bridge },
        URL: { createObjectURL: () => 'blob:test-download', revokeObjectURL: (u) => revokedUrls.push(u) },
        document: { createElement: (t) => { assert.equal(t, 'a'); return link; }, body: { appendChild: (el) => { assert.equal(el, link); link.appended = true; } } },
        setTimeout: (cb, delay) => { timers.push({ cb, delay }); if (delay === 0) cb(); },
        FileReader: FakeReader, String, Error, Promise,
    };
    vm.runInNewContext(`${source.slice(start, endFn)}\nthis.deliverDownloadedBlob = deliverDownloadedBlob;`, sandbox);
    return { ...sandbox, link, timers, revokedUrls };
}

test('keeps the blob URL alive until the browser has accepted the download', async () => {
    const ctx = loadHelper();
    await ctx.deliverDownloadedBlob({ size: 123 }, 'resume.pdf');
    assert.equal(ctx.link.href, 'blob:test-download');
    assert.equal(ctx.link.download, 'resume.pdf');
    assert.equal(ctx.link.clickCalled, true);
    assert.equal(ctx.link.removed, true);
    assert.deepEqual(ctx.revokedUrls, []);
    const revoke = ctx.timers.find((t) => t.delay >= 60000);
    assert.ok(revoke, 'revocation must be delayed');
    revoke.cb();
    assert.deepEqual(ctx.revokedUrls, ['blob:test-download']);
});

test('removes the link even if starting the download throws', async () => {
    const err = new Error('download blocked');
    const ctx = loadHelper({ link: { click() { throw err; } } });
    await assert.rejects(() => ctx.deliverDownloadedBlob({ size: 1 }, 'resume.pdf'), err);
    assert.equal(ctx.link.removed, true);
});

test('hands the file to the Flutter bridge when running in the app', async () => {
    const calls = [];
    const ctx = loadHelper({ bridge: { callHandler: async (name, b64, filename) => { calls.push([name, b64, filename]); } } });
    await ctx.deliverDownloadedBlob({ size: 3 }, 'resume.pdf');
    assert.deepEqual(calls, [['blobToBase64Handler', 'QUJD', 'resume.pdf']]);
    assert.equal(ctx.link.clickCalled, false);
});

// ---- export request: the Worker renders the template itself, so the browser sends a template name and the CV data ----

function loadDownloadCvFile({ stage, status = 200, signedOut = false, session = { access_token: 'token-123' }, body = 'PDFDATA' } = {}) {
    const scriptPath = path.join(__dirname, '..', 'cv-builder', 'cv-script.js');
    const source = fs.readFileSync(scriptPath, 'utf8');
    const start = source.indexOf('async function getExportAccessToken');
    const end = source.indexOf('function blobToBase64', start);
    assert.notEqual(start, -1, 'export token helper should exist');
    assert.notEqual(end, -1, 'download function boundary should exist');

    const requests = [];
    const alerts = [];
    const sandbox = {
        FILE_WORKER_URL: 'https://worker.example',
        cvData: { personal: { name: 'Riya Shah' } },
        window: { MSCArticleshipStage: stage },
        // The page hands out the shared client only to a signed-in student; a signed-out one gets null.
        whenSyncClient: async () => (signedOut ? null : { auth: { getSession: async () => ({ data: { session } }) } }),
        document: { getElementById: () => null, querySelector: () => null },
        toSafeFilename: (name) => name.replace(/\s+/g, '-'),
        getTemplateRenderFile: (file) => `render-${file}`,
        getSelectedTemplateFile: () => 'chosen.html',
        buildPreviewPayload: (options) => {
            requests.push({ previewOptions: options });
            return { personal: { name: 'Riya Shah' }, themeAccent: '' };
        },
        deliverDownloadedBlob: async () => {},
        showToast() {},
        alert: (message) => alerts.push(message),
        console: { error() {} },
        setTimeout,
        fetch: async (url, init) => {
            requests.push({ url, init });
            return new Response(status === 200 ? body : JSON.stringify({ ok: false, error: 'Enroll in an MSC program to export premium templates' }), { status });
        },
        Response,
    };
    vm.runInNewContext(`${source.slice(start, end)}\nthis.downloadCvFile = downloadCvFile;`, sandbox);
    return { sandbox, requests, alerts };
}

test('export sends the chosen template, the CV data and the session token, never HTML', async () => {
    const { sandbox, requests, alerts } = loadDownloadCvFile();
    await sandbox.downloadCvFile('pdf');

    const call = requests.find((r) => r.url);
    assert.equal(call.url, 'https://worker.example/pdf');
    assert.equal(call.init.method, 'POST');
    assert.equal(call.init.headers.Authorization, 'Bearer token-123');
    const sent = JSON.parse(call.init.body);
    assert.equal(sent.template, 'render-chosen.html');
    assert.equal(sent.filename, 'Riya-Shah.pdf');
    assert.equal(sent.data.personal.name, 'Riya Shah');
    assert.equal(sent.html, undefined);
    assert.equal(requests.find((r) => r.previewOptions).previewOptions.useDemoFallback, false, 'the student\'s own CV, not the demo');
    assert.deepEqual(alerts, []);
});

test('Word export goes to the docx route', async () => {
    const { sandbox, requests } = loadDownloadCvFile();
    await sandbox.downloadCvFile('docx');
    const call = requests.find((r) => r.url);
    assert.equal(call.url, 'https://worker.example/docx');
    assert.equal(JSON.parse(call.init.body).filename, 'Riya-Shah.docx');
});

test('export asks for no programme header and footer only when the Articleship stage is loaded', async () => {
    const withStage = loadDownloadCvFile({ stage: { exportData(data) { data.omitProgramBrand = true; return data; } } });
    await withStage.sandbox.downloadCvFile('pdf');
    assert.equal(JSON.parse(withStage.requests.find((r) => r.url).init.body).data.omitProgramBrand, true);

    const withoutStage = loadDownloadCvFile();
    await withoutStage.sandbox.downloadCvFile('pdf');
    assert.equal(JSON.parse(withoutStage.requests.find((r) => r.url).init.body).data.omitProgramBrand, undefined);
});

test('a missing session sends no Authorization header, and a refusal reaches the student as the Worker\'s message', async () => {
    const { sandbox, requests, alerts } = loadDownloadCvFile({ session: null, status: 403 });
    await sandbox.downloadCvFile('pdf');
    assert.equal(requests.find((r) => r.url).init.headers.Authorization, undefined);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /Enroll in an MSC program to export premium templates/);
});

test('a signed-out student sends the request without a token', async () => {
    const { sandbox, requests } = loadDownloadCvFile({ signedOut: true });
    await sandbox.downloadCvFile('pdf');
    const call = requests.find((r) => r.url);
    assert.equal(call.init.headers.Authorization, undefined);
    assert.equal(JSON.parse(call.init.body).template, 'render-chosen.html');
});
