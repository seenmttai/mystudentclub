const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function loadDownloadHelper(overrides = {}) {
    const scriptPath = path.join(__dirname, '..', 'cv-builder', 'cv-script.js');
    const source = fs.readFileSync(scriptPath, 'utf8');
    const start = source.indexOf('function triggerBlobDownload');
    const end = source.indexOf('function toggleDownloadMenu', start);

    assert.notEqual(start, -1, 'download helper should exist');
    assert.notEqual(end, -1, 'download helper boundary should exist');

    const link = {
        style: {},
        clickCalled: false,
        removed: false,
        click() {
            this.clickCalled = true;
        },
        remove() {
            this.removed = true;
        },
        ...overrides.link,
    };
    const timers = [];
    const revokedUrls = [];
    const sandbox = {
        URL: {
            createObjectURL: () => 'blob:test-download',
            revokeObjectURL: (url) => revokedUrls.push(url),
        },
        document: {
            createElement: (tagName) => {
                assert.equal(tagName, 'a');
                return link;
            },
            body: {
                appendChild: (element) => {
                    assert.equal(element, link);
                    link.appended = true;
                },
            },
        },
        setTimeout: (callback, delay) => timers.push({ callback, delay }),
    };

    vm.runInNewContext(
        `${source.slice(start, end)}\nthis.triggerBlobDownload = triggerBlobDownload;`,
        sandbox,
    );

    return { ...sandbox, link, timers, revokedUrls };
}

test('keeps the blob URL alive until the browser has accepted the download', () => {
    const context = loadDownloadHelper();
    const blob = { size: 123 };

    context.triggerBlobDownload(blob, 'resume.pdf');

    assert.equal(context.link.href, 'blob:test-download');
    assert.equal(context.link.download, 'resume.pdf');
    assert.equal(context.link.style.display, 'none');
    assert.equal(context.link.appended, true);
    assert.equal(context.link.clickCalled, true);
    assert.deepEqual(context.revokedUrls, []);
    assert.deepEqual(context.timers.map(({ delay }) => delay), [0, 60_000]);

    context.timers[0].callback();
    assert.equal(context.link.removed, true);
    assert.deepEqual(context.revokedUrls, []);

    context.timers[1].callback();
    assert.deepEqual(context.revokedUrls, ['blob:test-download']);
});

test('cleans up immediately if starting the download throws', () => {
    const downloadError = new Error('download blocked');
    const context = loadDownloadHelper({
        link: {
            click() {
                throw downloadError;
            },
        },
    });

    assert.throws(
        () => context.triggerBlobDownload({ size: 123 }, 'resume.pdf'),
        downloadError,
    );
    assert.equal(context.link.removed, true);
    assert.deepEqual(context.revokedUrls, ['blob:test-download']);
    assert.deepEqual(context.timers, []);
});

// ---- export request: the Worker renders the template itself, so the browser sends a template name and the CV data ----

function loadDownloadCvFile({ stage, status = 200, loggedIn = true, session = { access_token: 'token-123' }, body = 'PDFDATA' } = {}) {
    const scriptPath = path.join(__dirname, '..', 'cv-builder', 'cv-script.js');
    const source = fs.readFileSync(scriptPath, 'utf8');
    const start = source.indexOf('async function getExportAccessToken');
    const end = source.indexOf('// AI & Import Logic', start);
    assert.notEqual(start, -1, 'export token helper should exist');
    assert.notEqual(end, -1, 'download function boundary should exist');

    const requests = [];
    const alerts = [];
    const sandbox = {
        FILE_WORKER_URL: 'https://worker.example',
        cvData: { personal: { name: 'Riya Shah' } },
        window: { mscSupabase: { auth: { getSession: async () => ({ data: { session } }) } }, MSCArticleshipStage: stage },
        document: { getElementById: () => null, querySelector: () => null },
        requireLogin: () => loggedIn,
        openDocxInfoModal() {},
        toSafeFilename: (name) => name.replace(/\s+/g, '-'),
        getTemplateRenderFile: (file) => `render-${file}`,
        getSelectedTemplateFile: () => 'chosen.html',
        buildPreviewPayload: (options) => {
            requests.push({ previewOptions: options });
            return { personal: { name: 'Riya Shah' }, themeAccent: '' };
        },
        triggerBlobDownload() {},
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

test('nothing is sent when the student is not logged in', async () => {
    const { sandbox, requests } = loadDownloadCvFile({ loggedIn: false });
    await sandbox.downloadCvFile('pdf');
    assert.equal(requests.length, 0);
});
