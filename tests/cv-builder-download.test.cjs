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

function loadDownloadCvFile({ stage, selected = 'chosen.html', status = 200, signedOut = false, signedInButNoClient = false, session = { access_token: 'token-123' }, body = 'PDFDATA', errorBody } = {}) {
    const scriptPath = path.join(__dirname, '..', 'cv-builder', 'cv-script.js');
    const source = fs.readFileSync(scriptPath, 'utf8');
    const start = source.indexOf('async function getExportAccessToken');
    const end = source.indexOf('function blobToBase64', start);
    assert.notEqual(start, -1, 'export token helper should exist');
    assert.notEqual(end, -1, 'download function boundary should exist');

    const requests = [];
    const alerts = [];
    const notices = [];
    const sandbox = {
        FILE_WORKER_URL: 'https://worker.example',
        cvData: { personal: { name: 'Riya Shah' } },
        window: { MSCArticleshipStage: stage },
        // The page hands out the shared client only to a signed-in student; a signed-out one gets null.
        whenSyncClient: async () => (signedOut || signedInButNoClient ? null : { auth: { getSession: async () => ({ data: { session } }) } }),
        document: { getElementById: () => null, querySelector: () => null },
        toSafeFilename: (name) => name.replace(/\s+/g, '-'),
        getTemplateRenderFile: (file) => `render-${file}`,
        getSelectedTemplateFile: () => selected,
        FREE_TEMPLATES: ['render-free.html'],
        CV_SYNC: { sessionUserId: () => (signedInButNoClient ? 'user-1' : null) },
        buildPreviewPayload: (options) => {
            requests.push({ previewOptions: options });
            return { personal: { name: 'Riya Shah' }, themeAccent: '' };
        },
        deliverDownloadedBlob: async () => {},
        showToast() {},
        showNoticeModal: (title, message, isError, onDismiss) => notices.push({ title, message, isError, onDismiss }),
        toggleTemplateSidebar: (open) => notices.push({ sidebar: open }),
        alert: (message) => alerts.push(message),
        console: { error() {} },
        setTimeout: (fn) => { fn(); return 0; },
        fetch: async (url, init) => {
            requests.push({ url, init });
            if (status === 'offline') throw new TypeError('Failed to fetch');
            return new Response(status === 200 ? body : JSON.stringify(errorBody || { ok: false, error: 'Enroll in an MSC program to export premium templates' }), { status });
        },
        Response,
        TypeError,
    };
    vm.runInNewContext(`${source.slice(start, end)}
this.downloadCvFile = downloadCvFile;`, sandbox);
    return { sandbox, requests, alerts, notices };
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

test('a free template without a session token still goes to the Worker, with no Authorization header', async () => {
    const { sandbox, requests } = loadDownloadCvFile({ session: null, selected: 'free.html' });
    await sandbox.downloadCvFile('pdf');
    assert.equal(requests.find((r) => r.url).init.headers.Authorization, undefined);
});

test('a premium template with no usable session asks the student to log in instead of "enrol"', async () => {
    const { sandbox, requests, alerts, notices } = loadDownloadCvFile({ session: null, status: 403 });
    await sandbox.downloadCvFile('pdf');
    assert.equal(requests.some((r) => r.url), false, 'nothing is sent without a token');
    assert.deepEqual(alerts, []);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, 'Please log in again');
});

test('a signed-in student whose login client did not load in time is told to retry, not to enrol', async () => {
    const { sandbox, requests, notices } = loadDownloadCvFile({ signedInButNoClient: true });
    await sandbox.downloadCvFile('pdf');
    assert.equal(requests.some((r) => r.url), false);
    assert.equal(notices.length, 1);
    assert.match(notices[0].message, /could not check your login/i);
    assert.notEqual(notices[0].title, 'Premium template');
});

test('when the servers stay busy (429) it retries three times, then says so in the notice', async () => {
    const { sandbox, requests, notices } = loadDownloadCvFile({ status: 429, errorBody: { ok: false, error: 'busy' } });
    await sandbox.downloadCvFile('pdf');
    assert.equal(requests.filter((r) => r.url).length, 3);
    assert.equal(notices.length, 1);
    assert.match(notices[0].message, /servers are busy/i);
});

test('a premium template for an account without an eligible program shows a notice, then opens the template picker', async () => {
    const { sandbox, alerts, notices } = loadDownloadCvFile({ status: 403 });
    await sandbox.downloadCvFile('pdf');
    assert.deepEqual(alerts, []);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].title, 'Premium template');
    assert.match(notices[0].message, /Bold Modern, Inset Frame or Clean Rule/);
    notices[0].onDismiss();
    assert.deepEqual(notices[1], { sidebar: true });
});

test('an expired login shows a log-in notice', async () => {
    const { sandbox, alerts, notices } = loadDownloadCvFile({ status: 401, errorBody: { ok: false, error: 'Please sign in again' } });
    await sandbox.downloadCvFile('pdf');
    assert.deepEqual(alerts, []);
    assert.equal(notices[0].title, 'Please log in again');
});

test("any other failure shows the Worker's message in the page notice, not a browser alert", async () => {
    const { sandbox, alerts, notices } = loadDownloadCvFile({ status: 500, errorBody: { ok: false, error: 'Browser session limit reached' } });
    await sandbox.downloadCvFile('docx');
    assert.deepEqual(alerts, []);
    assert.equal(notices[0].title, 'Could not download your Word');
    assert.equal(notices[0].message, 'Browser session limit reached');
    assert.equal(notices[0].isError, undefined, 'the notice defaults to the error look');
});

test('a network failure says so in plain words instead of "Failed to fetch"', async () => {
    const { sandbox, notices } = loadDownloadCvFile({ status: 'offline' });
    await sandbox.downloadCvFile('pdf');
    assert.match(notices[0].message, /internet connection/);
});

test('a signed-out student sends the request without a token', async () => {
    const { sandbox, requests } = loadDownloadCvFile({ signedOut: true, selected: 'free.html' });
    await sandbox.downloadCvFile('pdf');
    const call = requests.find((r) => r.url);
    assert.equal(call.init.headers.Authorization, undefined);
    assert.equal(JSON.parse(call.init.body).template, 'render-free.html');
});
