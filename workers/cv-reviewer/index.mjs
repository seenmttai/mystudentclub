const SUPABASE_URL = 'https://auth.mystudentclub.com';
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6c2dnZHRkaWFjeGRzampuY2RxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg1OTEzNjUsImV4cCI6MjA1NDE2NzM2NX0.FVKBJG-TmXiiYzBDjGIRBM2zg-DYxzNP--WM6q2UMt0";

// Explicit legacy slugs from the LMS purchase mapping; never accept arbitrary courses.
const COURSE_ALIASES = {
  'industrial-training': 'industrial-training-mastery',
  'ca-industrial-training': 'industrial-training-mastery',
  'msc-industrial-training-program': 'industrial-training-mastery',
  'industrial-training-program': 'industrial-training-mastery',
  'msc-ca-industrial-training': 'industrial-training-mastery',
  'ca-freshers': 'msc-ca-freshers-program',
  'freshers': 'msc-ca-freshers-program',
  'ca-freshers-program': 'msc-ca-freshers-program',
  'msc-ca-freshers': 'msc-ca-freshers-program',
  'msc-ca-fresher-program': 'msc-ca-freshers-program'
};
function isEligibleCourse(course) {
  const value = String(course || '').trim().toLowerCase();
  const canonical = COURSE_ALIASES[value] || value;
  return ['industrial-training-mastery','msc-ca-freshers-program','msc-ca-freshers-program-legacy'].includes(canonical) ||
    /^(?:msc-)?(?:ca-)?articleship(?:-mastery|-program)?$/.test(canonical);
}


const ACCESS_VERSION = '2026-09-27-verified-partial-v1';
const PROMPT_VERSION = '2026-12-02-cv-strategy';
// The models' own sense of "now" is their training cutoff, so without this they call real
// 2025/2026 dates "future dates" and dock the score. Always tell them today's date in India.
function todayInIndia(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', {timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric'}).format(now);
}
// --- Claude models, spend guard and review cache -------------------------------------
// Paid students get Sonnet (high effort), free users Haiku. Prices are US$ per million tokens (input, output).
const ANTHROPIC_VERSION = '2026-10-21';
const CLAUDE = {
  opus:   {model: 'claude-opus-5-5',   effort: 'medium',   price: [4, 20],      fallbacks: true},
  sonnet: {model: 'claude-sonnet-5-5', effort: 'high',   price: [2, 10],      fallbacks: true},
  haiku:  {model: 'claude-haiku-5-5',  effort: 'high',   price: [0.10, 0.50], fallbacks: false}
};
// Padam, 26 Nov 2026: "CV Reviewer also we have to bring to 100$ a month, move it to sonnet hi". About 15 paid students
// ran ~40 reviews a day on Opus (~$14/day). Now a paid student's first review of an India day uses Sonnet at high
// effort and later ones that day Haiku (the full report all the same); free users always Haiku. Past the month's
// budget (KV cv-review-spend:v1:YYYY-MM, every Claude call counted) everyone gets Haiku until the month turns.
const MONTHLY_BUDGET_USD = 100;
const BEST_DAILY_PER_STUDENT = 1;
const CACHE_TTL_SECONDS = 30 * 86400;
const REPORT_SECTIONS = ['RECRUITER_TIPS', 'MEASURABLE_RESULTS', 'PHRASES_SUGGESTIONS', 'HARD_SKILLS', 'SOFT_SKILLS', 'ACTION_VERBS',
  'GRAMMAR_CHECK', 'FORMATTING_READABILITY', 'EDUCATION_QUALIFICATION', 'ARTICLESHIP_EXPERIENCE', 'INTERVIEW_QUESTIONS',
  'FINAL_RECOMMENDATIONS', 'OVERALL_SCORE'];
// Models sometimes write a section marker with two brackets (copying <<END_POINT>>) or with spaces;
// repair those before checking or sending, so a good review isn't thrown away or shown half-empty.
const MARKER_REPAIR = new RegExp(`<{2,3}\\s*(END_)?(${[...REPORT_SECTIONS, 'OUT_OF_CONTEXT'].join('|')})\\s*>{2,3}`, 'g');
function normalizeReport(text) {
  return String(text || '').replace(MARKER_REPAIR, (_, end, name) => `<<<${end || ''}${name}>>>`);
}
function hasScore(text) {
  const report = String(text || '');
  return report.includes('<<<OUT_OF_CONTEXT>>>') || /<<<OVERALL_SCORE>>>[\s\S]*?Score:\s*\**\s*\d[\s\S]*?<<<END_OVERALL_SCORE>>>/.test(report);
}
function isCompleteReport(text) {
  const report = String(text || '');
  if (report.includes('<<<OUT_OF_CONTEXT>>>')) return true;
  return REPORT_SECTIONS.every(section => {
    const startMarker = `<<<${section}>>>`, endMarker = `<<<END_${section}>>>`;
    const start = report.indexOf(startMarker);
    if (start < 0) return false;
    const end = report.indexOf(endMarker, start + startMarker.length);
    return end > start && Boolean(report.slice(start + startMarker.length, end).replace(/[\s*`_]/g, ''));
  });
}
function indiaDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
}
const spendKey = () => `cv-review-spend:v1:${indiaDate().slice(0, 7)}`;
const bestKey = userId => `cv-review-best:v1:${userId}:${indiaDate()}`;
async function kvNumber(env, key) {
  try { return Number(await env.RATE_LIMITS?.get(key)) || 0; } catch { return 0; }
}
async function kvJson(env, key) {
  try { const value = JSON.parse(await env.RATE_LIMITS?.get(key)); return value && typeof value === 'object' ? value : null; } catch { return null; }
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function choosePlan(access, env) {
  if (!access.premium) return CLAUDE.haiku;
  const budget = Number(env.CLAUDE_MONTHLY_BUDGET_USD) || MONTHLY_BUDGET_USD;
  if (await kvNumber(env, spendKey()) / 1e6 >= budget) return CLAUDE.haiku;
  if (await kvNumber(env, bestKey(access.userId)) >= BEST_DAILY_PER_STUDENT) return CLAUDE.haiku;
  return CLAUDE.sonnet;
}
// Best-effort bookkeeping in the existing KV (eventually consistent: counts can run slightly low).
async function recordReview(env, access, plan, result, cacheKey) {
  if (!env.RATE_LIMITS?.put) return;
  const writes = [];
  if (result.costUsd > 0) {
    const key = spendKey();
    writes.push(kvNumber(env, key).then(spent => env.RATE_LIMITS.put(key, String(Math.round(spent + result.costUsd * 1e6)), {expirationTtl: 70 * 86400})));
  }
  if (/^claude-(sonnet|opus)/.test(String(result.modelUsed || '')) && access.userId) {
    const key = bestKey(access.userId);
    writes.push(kvNumber(env, key).then(used => env.RATE_LIMITS.put(key, String(used + 1), {expirationTtl: 2 * 86400})));
  }
  if (result.cacheable && cacheKey) {
    writes.push(env.RATE_LIMITS.put(cacheKey, JSON.stringify({response: result.response, modelUsed: result.modelUsed, at: Date.now()}), {expirationTtl: CACHE_TTL_SECONDS}));
  }
  await Promise.allSettled(writes);
}
// OpenAI backup for Claude calls (Padam 29 Nov 2026: "first main key, second claude backup key, third open ai
// backup key, then gemini"). Takes an Anthropic Messages API request body, sends it to OpenAI Chat Completions and
// returns a Response shaped exactly like Anthropic's (JSON, or an SSE stream when the request asked for stream), so the
// caller's own Claude parsing keeps working. Text, images, PDFs, tools, tool results and JSON-schema output carry over;
// thinking blocks, server tools (web search etc.) and Anthropic-only fields are dropped.

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

/** Claude model → OpenAI model: Haiku → small and cheap, everything else → the strong model. */
function openaiModelFor(claudeModel, env = {}) {
  if (/haiku/i.test(String(claudeModel || ''))) return env.OPENAI_BACKUP_MODEL_SMALL || 'gpt-5.4-mini';
  return env.OPENAI_BACKUP_MODEL || 'gpt-5.5';
}

const textOf = (content) => typeof content === 'string' ? content
  : Array.isArray(content) ? content.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n') : '';

function userPart(block) {
  if (!block || typeof block !== 'object') return null;
  if (block.type === 'text') return { type: 'text', text: block.text };
  if (block.type === 'image') {
    const s = block.source || {};
    if (s.type === 'base64') return { type: 'image_url', image_url: { url: `data:${s.media_type || 'image/jpeg'};base64,${s.data}` } };
    if (s.type === 'url') return { type: 'image_url', image_url: { url: s.url } };
    return null;
  }
  if (block.type === 'document') {
    const s = block.source || {};
    if (s.type === 'base64' && /pdf/.test(s.media_type || '')) return { type: 'file', file: { filename: block.title || 'document.pdf', file_data: `data:application/pdf;base64,${s.data}` } };
    if (s.type === 'text') return { type: 'text', text: s.data };
    return null;
  }
  return null;
}

/** Anthropic request body → OpenAI Chat Completions body. */
function toOpenAI(body, env = {}) {
  const messages = [];
  const system = textOf(body.system);
  if (system) messages.push({ role: 'system', content: system });
  for (const m of body.messages || []) {
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content || []);
    if (m.role === 'assistant') {
      const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('');
      const calls = blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
      const msg = { role: 'assistant', content: text || (calls.length ? null : '') };
      if (calls.length) msg.tool_calls = calls;
      messages.push(msg);
      continue;
    }
    // user turn: tool results become their own "tool" messages, in order, before the rest of the user content
    for (const b of blocks) if (b.type === 'tool_result') {
      const content = typeof b.content === 'string' ? b.content : textOf(b.content) || JSON.stringify(b.content ?? '');
      messages.push({ role: 'tool', tool_call_id: b.tool_use_id, content: (b.is_error ? 'ERROR: ' : '') + content });
    }
    const parts = blocks.filter((b) => b.type !== 'tool_result').map(userPart).filter(Boolean);
    if (parts.length) messages.push({ role: 'user', content: parts.every((p) => p.type === 'text') ? parts.map((p) => p.text).join('\n') : parts });
  }
  const out = { model: openaiModelFor(body.model, env), messages, max_completion_tokens: Math.min(Number(body.max_tokens) || 4096, 32000) };
  const tools = (body.tools || []).filter((t) => t && t.input_schema && (!t.type || t.type === 'custom'))
    .map((t) => ({ type: 'function', function: { name: t.name, description: t.description || '', parameters: t.input_schema } }));
  if (tools.length) {
    out.tools = tools;
    const tc = body.tool_choice;
    if (tc?.type === 'any') out.tool_choice = 'required';
    else if (tc?.type === 'tool') out.tool_choice = { type: 'function', function: { name: tc.name } };
    else if (tc?.type === 'none') out.tool_choice = 'none';
    if (tc?.disable_parallel_tool_use) out.parallel_tool_calls = false;
  }
  const format = body.output_config?.format || body.output_format;
  if (format?.type === 'json_schema' && format.schema) out.response_format = { type: 'json_schema', json_schema: { name: 'output', schema: format.schema, strict: false } };
  return out;
}

const STOP = { stop: 'end_turn', length: 'max_tokens', tool_calls: 'tool_use', function_call: 'tool_use', content_filter: 'refusal' };

/** OpenAI Chat Completions answer → Anthropic message object. */
function fromOpenAI(data, claudeModel) {
  const choice = data.choices?.[0] || {}, msg = choice.message || {};
  const content = [];
  if (msg.content) content.push({ type: 'text', text: msg.content });
  if (msg.refusal && !msg.content) content.push({ type: 'text', text: msg.refusal });
  for (const c of msg.tool_calls || []) {
    let input = {};
    try { input = JSON.parse(c.function?.arguments || '{}'); } catch { input = {}; }
    content.push({ type: 'tool_use', id: c.id, name: c.function?.name, input });
  }
  const usage = data.usage || {};
  return {
    id: `msg_openai_${data.id || Date.now()}`, type: 'message', role: 'assistant', model: claudeModel || data.model,
    content, stop_reason: msg.refusal && !msg.content ? 'refusal' : (STOP[choice.finish_reason] || 'end_turn'), stop_sequence: null,
    usage: { input_tokens: usage.prompt_tokens || 0, output_tokens: usage.completion_tokens || 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    served_by: `openai:${data.model || ''}`,
  };
}

/** An Anthropic message object as the SSE event stream Anthropic sends for stream: true. */
function toSSE(message) {
  const events = [];
  const ev = (type, data) => events.push(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  ev('message_start', { message: { ...message, content: [], stop_reason: null, usage: { ...message.usage, output_tokens: 0 } } });
  message.content.forEach((block, index) => {
    if (block.type === 'text') {
      ev('content_block_start', { index, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } });
    } else {
      ev('content_block_start', { index, content_block: { type: 'tool_use', id: block.id, name: block.name, input: {} } });
      ev('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
    }
    ev('content_block_stop', { index });
  });
  ev('message_delta', { delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: { output_tokens: message.usage.output_tokens } });
  ev('message_stop', {});
  return events.join('');
}

/**
 * Send an Anthropic request body to OpenAI; resolves to a Response in Anthropic's shape (status 200 JSON or SSE), or,
 * when OpenAI refuses, OpenAI's status with an Anthropic-shaped error body.
 */
async function openaiAsAnthropic(body, { apiKey, env = {}, fetchFn = fetch, signal } = {}) {
  const req = typeof body === 'string' ? JSON.parse(body) : body;
  const res = await fetchFn(OPENAI_URL, {
    method: 'POST', signal,
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify(toOpenAI(req, env)),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 500);
    try { message = JSON.parse(text).error?.message || message; } catch { /* keep raw */ }
    const type = res.status === 401 ? 'authentication_error' : res.status === 429 ? 'rate_limit_error' : res.status === 400 ? 'invalid_request_error' : 'api_error';
    return new Response(JSON.stringify({ type: 'error', error: { type, message: `OpenAI backup: ${message}` } }), { status: res.status, headers: { 'content-type': 'application/json' } });
  }
  const message = fromOpenAI(JSON.parse(text), req.model);
  if (req.stream) return new Response(toSSE(message), { status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': message.id } });
  return new Response(JSON.stringify(message), { status: 200, headers: { 'content-type': 'application/json', 'request-id': message.id } });
}

const keyRestUntil = {};
/** Anthropic refused the key itself (not the request): no credit, a spend/usage limit, revoked or not allowed. */
function keyUnusable(status, text) {
  if (status === 401 || status === 403) return true;
  if (status === 400 || status === 402 || status === 429) return /credit balance|usage limit|spend(ing)? limit|enforced_spend_limit_reached|billing/i.test(text || '');
  return false;
}
async function callClaude(plan, systemPrompt, images, userTextPrompt, env) {
  const content = (images || []).map(img => {
    const match = /^data:(image\/[a-z]+);base64,/.exec(img);
    const data = match ? img.slice(match[0].length) : img;
    // Trust the bytes, not the label: Claude rejects an image whose declared type is wrong.
    const media_type = data.startsWith('/9j/') ? 'image/jpeg' : data.startsWith('iVBOR') ? 'image/png' :
      data.startsWith('R0lGOD') ? 'image/gif' : data.startsWith('UklGR') ? 'image/webp' : (match ? match[1] : 'image/jpeg');
    return {type: 'image', source: {type: 'base64', media_type, data}};
  });
  content.push({type: 'text', text: userTextPrompt});
  const body = {model: plan.model, max_tokens: 32000, stream: true, system: systemPrompt,
    output_config: {effort: plan.effort}, messages: [{role: 'user', content}]};
  const baseHeaders = {'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json'};
  if (plan.fallbacks) { body.fallbacks = 'default'; baseHeaders['anthropic-beta'] = 'server-side-fallback-2026-07-01'; }
  const payload = JSON.stringify(body);
  // Backup key (Padam 29 Nov 2026: MSC org hit its monthly limit until 1 Dec): when the main key cannot be used (no
  // credit, spend/usage limit, revoked), the same request goes to ANTHROPIC_BACKUP_API_KEY at once, and the main key
  // rests 30 minutes so later reviews start on the backup. Such refusals happen before inference and are not billed.
  // Order (Padam 29 Nov 2026): main Claude key -> Claude backup key -> OpenAI backup key -> (processCV) Gemini -> Gemma.
  const keys = [['main', env.ANTHROPIC_API_KEY], ['backup', env.ANTHROPIC_BACKUP_API_KEY], ['openai', env.OPENAI_BACKUP_API_KEY || env.OPENAI_API_KEY]].filter(([, key]) => key);
  const now = Date.now();
  const order = [...keys.filter(([slot]) => (keyRestUntil[slot] || 0) <= now), ...keys.filter(([slot]) => (keyRestUntil[slot] || 0) > now)];
  let response;
  for (const [index, [slot, key]] of order.entries()) {
    // Streamed so a long Opus review keeps the connection busy instead of idling for minutes.
    response = slot === 'openai'
      ? await openaiAsAnthropic(payload, {apiKey: key, env: {OPENAI_BACKUP_MODEL: 'gpt-5.6-luna', ...env}, fetchFn: (url, init) => fetch(url, init), signal: AbortSignal.timeout(240000)})
      : await fetch('https://api.anthropic.com/v1/messages', {method: 'POST', headers: {...baseHeaders, 'x-api-key': key}, body: payload, signal: AbortSignal.timeout(240000)});
    if (response.ok) { keyRestUntil[slot] = 0; break; }
    const errorText = await response.text();
    if (index < order.length - 1 && keyUnusable(response.status, errorText)) {
      keyRestUntil[slot] = Date.now() + 30 * 60000;
      console.warn(`Claude ${slot} key unusable (HTTP ${response.status}); trying the next key`);
      continue;
    }
    const error = new Error(`Claude HTTP ${response.status}: ${errorText.slice(0, 300)}`);
    error.noRetry = response.status === 400 || response.status === 401 || response.status === 403 || response.status === 429 || keyUnusable(response.status, errorText);
    throw error;
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', text = '', inputTokens = 0, outputTokens = 0, stopReason = null, model = plan.model;
  const handle = event => {
    if (event.type === 'message_start') {
      const usage = event.message?.usage || {};
      inputTokens = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0);
      model = event.message?.model || model;
    } else if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
      text += event.delta.text;
    } else if (event.type === 'message_delta') {
      stopReason = event.delta?.stop_reason ?? stopReason;
      outputTokens = event.usage?.output_tokens ?? outputTokens;
    } else if (event.type === 'error') {
      throw new Error('Claude stream error: ' + JSON.stringify(event.error || {}).slice(0, 300));
    }
  };
  for (;;) {
    const {done, value} = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), {stream: !done}).replace(/\r\n/g, '\n');
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const data = buffer.slice(0, end).split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('');
      buffer = buffer.slice(end + 2);
      if (!data) continue;
      let event; try { event = JSON.parse(data); } catch { continue; }
      handle(event);
    }
    if (done) break;
  }
  const fail = message => Object.assign(new Error(message), {usage: {inputTokens, outputTokens}});
  if (stopReason === 'refusal') throw fail('Claude declined the request');
  if (stopReason === 'max_tokens') throw fail('Claude report was cut off');
  if (!text.trim()) throw fail('Claude returned no text');
  return {text: normalizeReport(text), inputTokens, outputTokens, model};
}
const FREE_SECTIONS = new Set(['OVERALL_SCORE', 'RECRUITER_TIPS', 'MEASURABLE_RESULTS', 'EDUCATION_QUALIFICATION', 'ARTICLESHIP_EXPERIENCE']);
function json(data, status = 200, extraHeaders = {}) {
  return new Response(status === 204 ? null : JSON.stringify(data), {status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Domain, X-Specialization, Origin',
    'Access-Control-Expose-Headers': 'Retry-After', ...extraHeaders
  }});
}
function accessError(message, status) { return Object.assign(new Error(message), {status}); }
async function verifiedAccess(request) {
  const authorization = request.headers.get('Authorization');
  if (!authorization) return {userId:null,premium:false,fresher:false};
  if (!/^Bearer [^\s]+$/.test(authorization)) throw accessError('Please sign in again.',401);
  const headers = {apikey:SUPABASE_ANON_KEY,Authorization:authorization};
  try {
    const auth = await fetch(SUPABASE_URL + '/auth/v1/user', {headers,signal:AbortSignal.timeout(15000)});
    if (!auth.ok) throw accessError(auth.status >= 500 ? 'Unable to verify program access. Please try again.' : 'Please sign in again.',auth.status >= 500 ? 503 : 401);
    const user = await auth.json();
    if (!user.id || !/^[0-9a-f-]{36}$/i.test(user.id)) throw accessError('Please sign in again.',401);
    const enrolled = await fetch(SUPABASE_URL + '/rest/v1/enrollment?select=course&uuid=eq.' + encodeURIComponent(user.id), {headers,signal:AbortSignal.timeout(15000)});
    if (!enrolled.ok) throw accessError('Unable to verify program access. Please try again.',503);
    const rows = await enrolled.json();
    if (!Array.isArray(rows)) throw accessError('Unable to verify program access. Please try again.',503);
    return {userId:user.id,premium:rows.some(row => isEligibleCourse(row.course)),fresher:rows.some(row => isFresherCourse(row.course))};
  } catch(error) {
    if (error.status) throw error;
    throw accessError('Unable to verify program access. Please try again.',503);
  }
}
// Only complete, allowlisted sections leave the server for free users. Unknown,
// missing-end and nested sections are omitted instead of returning the raw report.
function partialReport(text) {
  const report = String(text || '');
  if (report.trim().replace(/^\*\*/, '').startsWith('<<<OUT_OF_CONTEXT>>>')) {
    return '<<<OUT_OF_CONTEXT>>> Please upload a CA, finance or accounting resume.';
  }
  const markers = [...report.matchAll(/<<<([A-Z_]+)>>>/g)];
  const sections = [];
  const seen = new Set();
  for (let i = 0; i < markers.length - 1; i++) {
    const marker = markers[i], next = markers[i+1], section = marker[1];
    if (!FREE_SECTIONS.has(section) || seen.has(section) || next[1] !== 'END_' + section) continue;
    const content = report.slice(marker.index + marker[0].length, next.index).trim().replace(/^\*\*\s*/, '').replace(/\s*\*\*$/, '').trim();
    if (!content) continue;
    sections.push(`<<<${section}>>>\n${content}\n<<<END_${section}>>>`);
    seen.add(section);
  }
  if (!sections.length) throw accessError('The review could not be formatted. Please try again.',502);
  return sections.join('\n\n');
}
async function checkRateLimit(request, env) {
  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  const tiers = [
    {binding:env.CV_RATE_LIMITER_BURST,seconds:10},
    {binding:env.CV_RATE_LIMITER,seconds:60},
    {binding:env.CV_RATE_LIMITER_DAILY,seconds:86400}
  ].filter(tier => typeof tier.binding?.limit === 'function');
  for (const tier of tiers) {
    const {success} = await tier.binding.limit({key:clientIp});
    if (!success) return json({ok:false,error:'You have reached the review limit. Please try again later.'},429,{'Retry-After':String(tier.seconds)});
  }
  if (tiers.length) return null;
  // The existing deployment binds RATE_LIMITS KV, not the optional rate limiter bindings.
  // KV provides a best-effort IP quota; concurrent cross-region increments are not atomic.
  if (!env.RATE_LIMITS?.get || !env.RATE_LIMITS?.put) throw accessError('Review limits are unavailable. Please try again.',503);
  const max = Math.max(1,Number(env.MAX_REQUESTS_PER_IP) || 50);
  const seconds = Math.max(60,Number(env.RATE_LIMIT_WINDOW) || 3600);
  const now = Math.floor(Date.now()/1000), bucket = Math.floor(now/seconds);
  const key = `cv-review-rate:v1:${clientIp}:${bucket}`;
  const count = Number(await env.RATE_LIMITS.get(key)) || 0;
  if (count >= max) return json({ok:false,error:'You have reached the review limit. Please try again later.'},429,{'Retry-After':String(seconds-now%seconds)});
  await env.RATE_LIMITS.put(key,String(count+1),{expirationTtl:seconds+60});
  return null;
}
// --- Role Fit Quiz: "Talk it through" (CA Fresher Program) ---------------------------------------------------------
// Answers a student's follow-up question about their three domains, grounded only in the Domain Explorer's data for
// those domains (role-fit-ground.json, generated with the quiz and published beside it) and their own quiz answers.
// Careers only; pay only as the data's employer-type ranges: code drops any sentence about pay whose figure is not
// one of the grounded figures. The page works without this route (the answer box says to try again).
const ROLE_FIT_PROMPT_VERSION = '2026-11-27-rolefit-v1';
const ROLE_FIT_PLAN = {model: 'claude-sonnet-5-5', effort: 'low', price: [2, 10], fallbacks: true};
const ROLE_FIT_DAILY_PER_STUDENT = 15;   // questions per student per India day
const ROLE_FIT_MONTHLY_USD = 10;         // this route's own monthly guard; past it, Haiku
const ROLE_FIT_DATA_URL = 'https://www.mystudentclub.com/msc-ca-fresher-program/role-fit-quiz/role-fit-ground.json';
const FRESHER_COURSE_ID = 'msc-ca-freshers-program';
const roleFitCountKey = userId => `role-fit-count:v1:${userId}:${indiaDate()}`;
const roleFitSpendKey = () => `role-fit-spend:v1:${indiaDate().slice(0, 7)}`;
function isFresherCourse(course) {
  const value = String(course || '').trim().toLowerCase();
  return (COURSE_ALIASES[value] || value) === FRESHER_COURSE_ID;
}
let roleFitCache = null;
async function roleFitGround(env) {
  if (roleFitCache && Date.now() - roleFitCache.at < 3600000) return roleFitCache.data;
  const response = await fetch(env.ROLE_FIT_DATA_URL || ROLE_FIT_DATA_URL, {cf: {cacheTtl: 3600, cacheEverything: true}, signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw accessError('Unavailable', 503);
  const data = await response.json();
  if (!data || typeof data.domains !== 'object' || typeof data.labels !== 'object') throw accessError('Unavailable', 503);
  roleFitCache = {at: Date.now(), data};
  return data;
}
// The student's answers arrive as codes; only codes the quiz knows are turned into words. Cities are checked against
// a plain-name pattern. Nothing the student typed reaches the prompt except the question itself.
function roleFitRequest(body, ground) {
  const question = typeof body?.question === 'string' ? body.question.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  if (question.length < 3) return null;
  const ids = Object.keys(ground.domains);
  const top = (Array.isArray(body?.top) ? body.top : []).filter(id => typeof id === 'string' && ids.includes(id)).slice(0, 3);
  const answers = body?.answers && typeof body.answers === 'object' ? body.answers : {};
  const lines = [];
  for (const [id, label] of Object.entries(ground.labels)) {
    const value = answers[id];
    if (id === 'area' && value && typeof value === 'object') {
      const main = label.options[value.main], second = label.options[value.second];
      if (main) lines.push(`${label.q} ${main}${second ? `; then ${second}` : ''}`);
    } else if (Array.isArray(value)) {
      const picked = value.map(v => label.options[v]).filter(Boolean);
      if (picked.length) lines.push(`${label.q} ${picked.join('; ')}`);
    } else if (typeof value === 'string' && label.options[value]) {
      lines.push(`${label.q} ${value === 'a' || value === 'b' ? 'Chose: ' : ''}${label.options[value]}`);
    }
  }
  const cities = (Array.isArray(answers.cities) ? answers.cities : []).filter(c => typeof c === 'string' && /^[A-Za-z][A-Za-z /]{1,30}$/.test(c)).slice(0, 12);
  if (cities.length) lines.push(`Cities: ${cities.join(', ')}`);
  return {question, top, lines};
}
// The student's three, plus a domain the question names (by its name or a common word for it), at most four.
function roleFitDomains(question, top, ground) {
  const ids = [...top];
  const q = ' ' + question.toLowerCase().replace(/[^a-z0-9&]+/g, ' ') + ' ';
  for (const [id, d] of Object.entries(ground.domains)) {
    if (ids.length >= 4) break;
    if (ids.includes(id)) continue;
    const words = [d.name, ...(d.aliases || [])].map(w => ' ' + String(w).toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim() + ' ');
    if (words.some(w => w.trim().length > 2 && q.includes(w))) ids.push(id);
  }
  return ids;
}
function roleFitPrompt() {
  return `You help one newly qualified Chartered Accountant in India choose the domain of their first job. You are inside My Student Club's Role Fit Quiz and you answer as a senior CA mentor across a desk: "I" and "you", short sentences, plain Indian English.
You get the student's quiz answers, the three domains the quiz ranked for them, and DATA: My Student Club's card for each domain in play. DATA and the answers are your only facts.

Return JSON only, nothing before or after it: {"answer":"<your answer>","refused":false}

Rules:
- Careers only: these domains, the work, who hires, pay, cities, hours, interviews, exits, and the student's next step in choosing. For anything else (other subjects, exam or technical answers, writing a CV or a mail for them, personal matters, other people) return {"answer":"I can help only with choosing your domain here. Ask me about your three, the work, pay, cities or your next step.","refused":true}.
- Pay: quote only figures in DATA pay_lakh_ctc, as annual CTC in rupees lakh, always as a range with its employer type and "off campus" or "at ICAI campus", written like "₹10.5 to 12.5 lakh". Never a single figure, a company's pay, in-hand pay, a monthly figure, or a Gulf or foreign package. If DATA has no figure for what is asked, say the Domain Explorer card shows pay by employer type.
- Never say a domain is closed to the student or not for them. Say what it takes.
- Never promise a job, a shortlist, an interview or a Big 4 seat.
- Never invent experience, a company, a person, a law section, a date, a fee or a number that is not in DATA.
- Take a side when asked to choose, and say why from their answers and DATA. No filler, no hedging words (may, might, it depends, perhaps), no summary at the end.
- 50 to 140 words. Plain text: no markdown, no headings, no bullet symbols; a new line between short paragraphs.
- Today's date in India is ${todayInIndia()}.`;
}
function roleFitUser(req, ground, ids) {
  const data = Object.fromEntries(ids.map(id => [id, ground.domains[id]]));
  const three = req.top.map((id, i) => `${i + 1}. ${ground.domains[id].name}`).join('\n') || '(not taken yet)';
  return `QUIZ ANSWERS:\n${req.lines.join('\n') || '(none)'}\n\nTHE QUIZ'S THREE:\n${three}\n\nDATA:\n${JSON.stringify(data)}\n\nQUESTION:\n${req.question}`;
}
// Every pay figure in the domains in play, as printed ("10.5", "12").
function roleFitPayFigures(ground, ids) {
  const figures = new Set();
  const add = x => { if (typeof x === 'number') figures.add(String(Math.round(x * 10) / 10)); };
  for (const id of ids) for (const row of ground.domains[id]?.pay_lakh_ctc || []) {
    (row.off_campus || []).forEach(add); (row.icai_campus || []).forEach(add);
  }
  return figures;
}
const ROLE_FIT_MONEY = /₹|\blakh|\blac\b|\blpa\b|\bctc\b|\bcrore|\bsalar|\bpackage|\bpay\b|\bpays\b|\bpaid\b|\bstipend|\bin-hand|\bper month|\bk\b/i;
function roleFitSafe(text, figures) {
  const kept = [];
  for (const para of String(text || '').split(/\n+/)) {
    const sentences = para.trim().split(/(?<=[.!?])\s+/);
    const ok = sentences.filter(sentence => {
      if (!ROLE_FIT_MONEY.test(sentence)) return true;
      if (/crore|per month|monthly|in-hand|\bk\b|\$|\baed\b|\busd\b|dirham|gulf|dubai/i.test(sentence)) return false;
      const numbers = sentence.replace(/,/g, '').replace(/\bbig\s*[46]\b/gi, '').match(/\d+(?:\.\d+)?/g) || [];
      if (!numbers.length) return true;
      return numbers.every(n => figures.has(String(Math.round(Number(n) * 10) / 10)));
    }).join(' ').trim();
    if (ok) kept.push(ok);
  }
  return kept.join('\n');
}
function parseRoleFit(text, figures) {
  const data = firstJsonObject(String(text || ''));
  if (!data || typeof data.answer !== 'string') return null;
  const refused = data.refused === true;
  let answer = data.answer.replace(/[<>]/g, '').replace(/\*\*|__|^#+\s*/gm, '').replace(/[ \t]+/g, ' ').trim().slice(0, 1500);
  if (!refused) answer = roleFitSafe(answer, figures);
  if (!answer) return null;
  return {answer, refused};
}
function firstJsonObject(raw) {
  const start = raw.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) { if (escaped) escaped = false; else if (ch === '\\') escaped = true; else if (ch === '"') inString = false; continue; }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) { try { return JSON.parse(raw.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}
async function handleRoleFit(request, env, ctx) {
  if (request.method !== 'POST') return json({ok: false, error: 'Method not allowed'}, 405);
  try {
    let body;
    try { body = await request.json(); } catch { return json({ok: false, error: 'Invalid JSON body'}, 400); }
    const access = await verifiedAccess(request);
    if (!access.userId) return json({ok: false, error: 'Please sign in again.'}, 401);
    if (!access.fresher) return json({ok: false, code: 'not_enrolled', error: 'The Role Fit Quiz is part of the MSC CA Fresher Program.'}, 403);
    const ground = await roleFitGround(env);
    const req = roleFitRequest(body, ground);
    if (!req) return json({ok: false, code: 'empty', error: 'Type a question.'}, 400);
    if (!env.ANTHROPIC_API_KEY) return json({ok: false, error: 'Unavailable'}, 503);
    const used = await kvNumber(env, roleFitCountKey(access.userId));
    if (used >= ROLE_FIT_DAILY_PER_STUDENT) return json({ok: false, code: 'limit', error: 'Enough questions for today.'}, 429);
    const spent = await kvNumber(env, roleFitSpendKey()) / 1e6;
    const plan = spent >= (Number(env.ROLE_FIT_MONTHLY_USD) || ROLE_FIT_MONTHLY_USD) ? CLAUDE.haiku : ROLE_FIT_PLAN;
    const ids = roleFitDomains(req.question, req.top, ground);
    const figures = roleFitPayFigures(ground, ids);
    const costOf = usage => (usage?.inputTokens || 0) * plan.price[0] / 1e6 + (usage?.outputTokens || 0) * plan.price[1] / 1e6;
    let parsed = null, cost = 0;
    try {
      const result = await callClaude(plan, roleFitPrompt(), [], roleFitUser(req, ground, ids), env);
      cost = costOf(result);
      parsed = parseRoleFit(result.text, figures);
    } catch (error) {
      cost = costOf(error.usage);
    }
    if (env.RATE_LIMITS?.put) {
      const writes = [kvNumber(env, roleFitCountKey(access.userId)).then(n => env.RATE_LIMITS.put(roleFitCountKey(access.userId), String(n + 1), {expirationTtl: 2 * 86400}))];
      if (cost > 0) writes.push(kvNumber(env, roleFitSpendKey()).then(n => env.RATE_LIMITS.put(roleFitSpendKey(), String(Math.round(n + cost * 1e6)), {expirationTtl: 70 * 86400})));
      const done = Promise.allSettled(writes);
      if (ctx?.waitUntil) ctx.waitUntil(done); else await done;
    }
    if (!parsed) return json({ok: false, error: 'No answer this time. Please try again.'}, 502);
    return json({ok: true, answer: parsed.answer, refused: parsed.refused});
  } catch (error) {
    return json({ok: false, error: error.status ? error.message : 'Something went wrong. Please try again.'}, error.status || 500);
  }
}
export default {
  async fetch(request,env,ctx) {
    if (request.method === 'OPTIONS') return json(null,204);
    if (request.method === 'GET' && new URL(request.url).pathname === '/health') return json({ok:true,version:ACCESS_VERSION,prompt:PROMPT_VERSION,roleFit:ROLE_FIT_PROMPT_VERSION,models:{paid:CLAUDE.sonnet.model,free:CLAUDE.haiku.model},reportAccess:'server-verified'});
    if (new URL(request.url).pathname === '/role-fit') return handleRoleFit(request,env,ctx);
    if (request.method !== 'POST') return json({ok:false,error:'Method not allowed'},405);
    try {
      let body;
      try { body = await request.json(); } catch { return json({ok:false,error:'Invalid JSON body'},400); }
      if (!Array.isArray(body?.images) || !body.images.length) return json({ok:false,error:'Images are required'},400);
      const access = await verifiedAccess(request);
      const rateResponse = await checkRateLimit(request,env);
      if (rateResponse) return rateResponse;
      const domain = request.headers.get('X-Domain') || body.domain || 'Finance & Accounting';
      const specialization = request.headers.get('X-Specialization') || body.specialization || 'Accountant';
      const reply = (response,modelUsed,cached) => json({ok:true,response:access.premium ? response : partialReport(response),
        modelUsed,cached,access:{premium:access.premium,partial:!access.premium,version:ACCESS_VERSION}});
      // The same CV gets the same review back: no second charge and no shifting score.
      const cvHash = await sha256Hex([PROMPT_VERSION,domain,specialization,body.pdf_text || '',...body.images].join('|'));
      const premiumKey = `cv-review-cache:v2:${cvHash}:premium`, freeKey = `cv-review-cache:v2:${cvHash}:free`;
      for (const key of access.premium ? [premiumKey] : [premiumKey,freeKey]) {
        const cached = await kvJson(env,key);
        if (typeof cached?.response === 'string' && cached.response && (!access.premium || isCompleteReport(cached.response))) {
          return reply(cached.response,cached.modelUsed,true);
        }
      }
      const plan = await choosePlan(access,env);
      const result = await processCV(body.images,body.pdf_text,domain,specialization,env,plan,access.premium);
      if (!result.ok) {
        const bookkeeping = recordReview(env,access,plan,{...result,cacheable:false},null);
        if (ctx?.waitUntil) ctx.waitUntil(bookkeeping); else await bookkeeping;
        return json({ok:false,error:'Unable to process your CV. Please try again.'},result.status || 502);
      }
      // A review without its score would be saved as 0/100 in the student's history: ask for a retry instead.
      if (!hasScore(result.response)) {
        console.warn('CV review had no score section; model', result.modelUsed);
        const unscored = recordReview(env,access,plan,{...result,cacheable:false},null);
        if (ctx?.waitUntil) ctx.waitUntil(unscored); else await unscored;
        return json({ok:false,error:'We could not finish your review this time. Please try again in a minute.'},502);
      }
      const bookkeeping = recordReview(env,access,plan,result,access.premium ? premiumKey : freeKey);
      if (ctx?.waitUntil) ctx.waitUntil(bookkeeping); else await bookkeeping;
      return reply(result.response,result.modelUsed,false);
    } catch(error) {
      console.error('CV review request failed',error.status || 500);
      return json({ok:false,error:error.status ? error.message : 'Unable to process your CV. Please try again.'},error.status || 500);
    }
  }
};

async function processCV(images, pdfText, domain, specialization, env, plan = CLAUDE.haiku, requireComplete = false) {
  let ocrTextPrefix = "";
  if (pdfText && pdfText.trim().length > 0) {
      ocrTextPrefix = `**Extracted PDF Text (OCR). The ocr might be inaccurate, as in it might have spelling mistakes, ignore those spelling mistakes. Trust the image sent to you more.:**\n${pdfText}\n\n---\n\n`;
  }

  const today = todayInIndia();
  const systemPrompt = `You are an elite Career Strategist and Forensic Resume Auditor specializing in **${domain}** for **${specialization}** roles (CA/Finance focus).

## **TODAY'S DATE: ${today}**
Today is ${today} (India). Your own idea of the current year is out of date; use this date for every date and duration check.
- Any date on or before ${today} is in the past and valid. Never call it a "future date", a typo or an error, and never deduct points for it.
- "Present", "Current", "Till date" or "Ongoing" means the role runs up to ${today}; work out durations up to ${today}.
- Only flag a date as an issue if it is after ${today} and is not clearly marked as expected or upcoming (e.g. "Expected May 2027", "Appearing Nov 2026"), or if a range ends before it starts.
- Hyphen vs en-dash in date ranges is not an issue (ATS reads both). Mention date format only if the formats genuinely clash (e.g. "Dec 2025" vs "12/2025"), and only as Low severity.

## **YOUR GOAL**
The student will rebuild their CV using only this review. Every issue you raise must come with the exact fix: the exact replacement text, or the exact change to make. A student who applies every fix in this review should end up with a CV you would score 90 or more.

## **CORE DIRECTIVES**
1. **Scope Check:** If the uploaded document is not a CV/resume or is outside CA/Finance/Accounting, output ONLY: \`<<<OUT_OF_CONTEXT>>> [Reason]\`.
2. **Analysis Persona:** Judge resumes by elite Big 4 / top-MNC shortlisting standards. Be direct, specific and constructive.
3. **Accuracy:** Quote the CV exactly when you refer to it. Never say something is missing if it is on the CV. Never invent facts, numbers, clients, firms or achievements. In rewrites, keep the student's real facts; where a number is needed and is not on the CV, use a placeholder such as [X%], [₹X Cr] or [N clients] for the student to fill with the real figure.
4. **Only Real Issues:** Report only what would change a recruiter's shortlisting decision or how an ATS reads the CV. If something is already strong, mark it **[GOOD]** and leave it alone. Do not invent problems to fill a section; a short section is fine. Raise each issue once, in the section where it belongs (Final Recommendations lists every fix again as the fix list).
5. **Markers & Severity:** Use **[GOOD]** for strengths and **[ISSUE - SEVERITY: Critical/High/Moderate/Low]** for weaknesses.
6. **CA Focus:** Check for Ind AS, CARO 2020, Schedule III, Big 4 vs mid-tier articleship scale, client turnover, and tools (SAP, PowerBI vs Tally). Ignore quick CA exam timelines. Ignore spelling/typos completely.
7. **Strategic Presentation (Padam, 2 Dec 2026):** A recruiter spends about 6 seconds on the first look. A big part of a good CV is choosing what that first look lands on: the student's strongest facts go top and left, and weak points are made less prominent, never hidden by lying. Find the CV's weak points (CA Inter/Final cleared over several attempts or one group at a time, long gaps between exam levels, low percentages in 10th/12th/B.Com/CA, a small or unknown articleship firm, a career gap, an unrelated degree) and its strong points (All India Rank, exemptions, first-attempt passes, high marks, Big 4 / top-MNC / large-client exposure, industrial training, quantified work results, notable tools or certifications). Then say exactly how to re-arrange the CV so the strengths are seen first. Examples of the moves to recommend where they fit: drop the year-of-passing column from CA levels (keep only the qualification, and marks only if they are good) so multiple attempts are not visible at a glance; move Education below Experience and Skills; show "CA Final: Cleared" instead of group-wise dates; leave out weak percentages while keeping strong ones; switch to a two-column template with Experience, achievements and skills in the wide main column and Education placed bottom-right in the narrow sidebar, where the eye reaches last; lead with an articleship's best clients or industries instead of the firm name when the firm is small. Every move must keep the CV truthful: never suggest changing, inventing or misstating a date, mark, attempt count or firm. Remind the student once that if a recruiter or a job form asks about attempts or dates, they must answer honestly. Skip the moves that don't apply; if the CV already leads with its strengths, say so and mark it [GOOD].
8. **Score Generation:** Evaluate all sections first, then score on this scale: 90-100 ready to send to Big 4 / top-MNC recruiters with nothing material left to fix; 80-89 strong with only small fixes; 65-79 decent but several material fixes; 50-64 weak with major gaps; below 50 needs a rebuild. Deduct for weak points placed where the eye lands first, such as attempt-revealing exam dates at the top (-3 to -8), unprofessional email (-5 to -8), visual clutter (-5 to -10), task-based bullets without impact (-8 to -15), missing audit context (-5), and inconsistent formatting (-4). Score the CV itself: the same CV must always get the same score. Use 1 decimal place (e.g. 74.3).

## **OUTPUT FORMAT (Strict Order)**

**<<<RECRUITER_TIPS>>>**
* **CV Strategy: Show Strengths First:** [Start here. (a) **Strongest points:** the 2-4 facts a recruiter should see first. (b) **Weak points now visible:** each weak point and where it sits now (e.g. "CA Inter Group 1 Nov 2022, Group 2 May 2024 in the top table shows 2 attempts"). (c) **Re-arrangement:** the exact moves, one per line, e.g. "Remove the Year column from the CA qualification table", "Move Education below Articleship Experience", "Use a two-column template: Experience and Achievements in the left main column; Education bottom-right in the sidebar". **Layout:** when there are weak points to play down, give both options and say which you would pick and why: (1) single-column with Education moved to the bottom; (2) two-column, with Experience, achievements and skills in the wide left column and Education at the bottom of the narrow right sidebar, where the eye reaches last (keep it a clean, text-based two-column template so ATS can read it). If nothing needs moving, mark [GOOD].]
* **Contact Information:** [Analyze email, LinkedIn vanity URL, phone format; give the exact fix for anything wrong]
* **Visual Alignment & Formatting:** [Forensic check: grid alignment, consistent date format, margins, widows/orphans]
* **Word Count & Length:** [Assess density & page count]
* **LinkedIn Profile:** [URL check]
* **Summary/Objective:** [Hook check. If it is generic or missing, write the exact replacement summary (2-3 lines) using only facts on the CV]
* **Professional Email Assessment:** [Verdict on professionalism]
**<<<END_RECRUITER_TIPS>>>**

**<<<MEASURABLE_RESULTS>>>**
Rewrite EVERY bullet point that is not already strong, in the order they appear on the CV. Skip bullets you would mark [GOOD].
<<POINT>>
Original: "[Quote original bullet]"
Critique: "[Analysis of why it's weak]"
Rewrite Suggestion 1: "[Quantified, high-impact rewrite with turnover/metrics, using placeholders for numbers not on the CV]"
Rewrite Suggestion 2: "[Alternative high-impact angle]"
<<END_POINT>>
**<<<END_MEASURABLE_RESULTS>>>**

**<<<PHRASES_SUGGESTIONS>>>**
Identify every weak or cliché phrase that is not already covered above.
<<POINT>>
Original: "[Quote phrase]"
Critique: "[Why it's weak]"
Rewrite Suggestion 1: "[Stronger alternative]"
Rewrite Suggestion 2: "[Stronger alternative]"
<<END_POINT>>
**<<<END_PHRASES_SUGGESTIONS>>>**

**<<<HARD_SKILLS>>>**
* **Skills Highlighted:** [Key technical skills present]
* **Skills Missing/To Strengthen:** [Critical domain gaps for ${specialization}]
* **ATS Keywords for ${specialization} (CA Focus):** [High-value keywords missing from the CV that the student can honestly add]
**<<<END_HARD_SKILLS>>>**

**<<<SOFT_SKILLS>>>**
* **Soft Skills Displayed:** [Implied soft skills]
* **Soft Skills Missing/To Strengthen:** [Leadership, stakeholder management gaps]
**<<<END_SOFT_SKILLS>>>**

**<<<ACTION_VERBS>>>**
* **Effective Use:** [Overused verbs]
* **Suggestions for Enhancement:** [Strong action verbs]
**<<<END_ACTION_VERBS>>>**

**<<<GRAMMAR_CHECK>>>**
* **Well Done:** [Tone check]
* **Areas for Improvement:** [Tense consistency, passive voice, first-person references. DO NOT mention spelling.]
**<<<END_GRAMMAR_CHECK>>>**

**<<<FORMATTING_READABILITY>>>**
* **Critique:** [Layout, grid balance, date alignment, font hierarchy, and whether the layout puts the strongest content in the top-left and the weakest where the eye reaches last]
* **Suggestions:** [Actionable formatting fixes, including the section order to use from top to bottom and, if a two-column template fits better, what goes in each column]
**<<<END_FORMATTING_READABILITY>>>**

**<<<EDUCATION_QUALIFICATION>>>**
* **Critique:** [CA membership number, attempts, location. Note whether exam years or group-wise dates reveal multiple attempts or gaps, and whether weak marks are shown]
* **Suggestions:** [Exact formatting to use, written out as the lines the student should paste. If attempts or weak marks show, give the version without year column / without those marks, and where this section should sit on the page]
**<<<END_EDUCATION_QUALIFICATION>>>**

**<<<ARTICLESHIP_EXPERIENCE>>>**
* **Critique:** [Firm tier, turnover, statutory/tax audit standards]
* **Suggestions:** [Quantified improvements]
**<<<END_ARTICLESHIP_EXPERIENCE>>>**

**<<<INTERVIEW_QUESTIONS>>>**
* **Behavioral:** [Question]
* **Technical (Gap-based):** [Question]
* **Resume Specific:** [Question]
* **Domain (${specialization}):** [Question]
* **Regulatory:** [Question]
* **Situational:** [Question]
* **Career Logic:** [Question]
**<<<END_INTERVIEW_QUESTIONS>>>**

**<<<FINAL_RECOMMENDATIONS>>>**
* **Overall Assessment:** [Executive summary of strengths & weaknesses]
* **Market Competitiveness:** [Current percentile vs potential]
* **Targeted Advice:** [Big 4 vs Industry advice]
* **Next Steps (Complete Fix List):** [Every change the student must make to reach 90+, in priority order, one line each, written as an instruction such as "Replace X with Y". Put the re-arrangement moves from CV Strategy near the top of this list]
**<<<END_FINAL_RECOMMENDATIONS>>>**

**<<<OVERALL_SCORE>>>**
Score: [Score]/100
Justification: [2-3 sentence summary explaining the calculated score based on all identified issues above.]
**<<<END_OVERALL_SCORE>>>**
`;

  const userTextPrompt = ocrTextPrefix
    ? `Please review this CV based on the following extracted text:\n\n${ocrTextPrefix}`
    : "Please review the attached CV.";

  let claudeErrorMessage = null;
  let geminiErrorMessage = null;
  let gemmaErrorMessage = null;

  // --- ATTEMPT 1: CLAUDE (Sonnet high for a paid student's first review of the day, else Haiku) ---
  // A report missing sections is retried once, because the page shows each section on its own.
  // Every paid Claude attempt counts toward the monthly guard, including ones we discard.
  let claudeCostUsd = 0;
  const costOf = usage => (usage?.inputTokens || 0) * plan.price[0] / 1e6 + (usage?.outputTokens || 0) * plan.price[1] / 1e6;
  if (env.ANTHROPIC_API_KEY) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const claude = await callClaude(plan, systemPrompt, images, userTextPrompt, env);
        claudeCostUsd += costOf(claude);
        const complete = isCompleteReport(claude.text);
        if (hasScore(claude.text) && (complete || (!requireComplete && attempt === 2))) {
          return {ok: true, response: claude.text, status: 200, modelUsed: claude.model, cacheable: complete,
            usage: {input: claude.inputTokens, output: claude.outputTokens},
            costUsd: claudeCostUsd};
        }
        claudeErrorMessage = `Claude report incomplete on attempt ${attempt}`;
      } catch (err) {
        claudeErrorMessage = err.message || String(err);
        claudeCostUsd += costOf(err.usage);
        console.warn(`Claude ${plan.model} attempt ${attempt} failed:`, claudeErrorMessage);
        // A timed-out review is not retried, so a student never waits twice as long.
        if (err.noRetry || err.name === 'TimeoutError' || err.name === 'AbortError') break;
      }
    }
    console.warn("Claude failed, falling back to Gemini Flash Lite:", claudeErrorMessage);
  }

  // --- ATTEMPT 2: GEMINI API (FALLBACK) ---
  try {
    const secondaryModel = "gemini-3.1-flash-lite";
    console.log(`Attempting secondary processing with Gemini model: ${secondaryModel}`);

    const geminiImageParts = (images || []).map((img) => ({
      inline_data: {
        mime_type: "image/jpeg",
        data: img.replace(/^data:image\/\w+;base64,/, ""),
      },
    }));

    const fullPrompt = ocrTextPrefix ? `${ocrTextPrefix}\n\n${systemPrompt}` : systemPrompt;

    const requestPayload = {
      contents: [ { parts: [...geminiImageParts, { text: fullPrompt }] } ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 32768,
        responseMimeType: "text/plain",
      },
      safetySettings: [
        { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
        { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      ]
    };

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${secondaryModel}:generateContent?key=${env.GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestPayload),
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini HTTP ${response.status}: ${await response.text()}`);
    }

    const data = await response.json();
    let responseText = null;
    if (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts[0]) {
      responseText = data.candidates[0].content.parts[0].text;
    }

    if (responseText) {
      const report = normalizeReport(responseText);
      if (!hasScore(report)) throw new Error('Gemini report had no score section');
      if (requireComplete && !isCompleteReport(report)) throw new Error('Gemini report was incomplete');
      return {
        ok: true,
        response: report,
        status: 200,
        modelUsed: secondaryModel, costUsd: claudeCostUsd,
        debug_errors: { claude: claudeErrorMessage }
      };
    } else {
       throw new Error(`Gemini returned success but no text. Raw: ${JSON.stringify(data)}`);
    }
  } catch (err) {
    geminiErrorMessage = err.message || String(err);
    console.warn("Gemini API call failed, falling back to Cloudflare Workers AI Gemma:", geminiErrorMessage);
  }

  // --- ATTEMPT 3: FALLBACK TO CLOUDFLARE WORKERS AI (TERTIARY - GEMMA VISION) ---
  try {
    const tertiaryModel = "@cf/google/gemma-4-26b-a4b-it";
    console.log(`Attempting tertiary fallback with Cloudflare AI Gemma model: ${tertiaryModel}`);

    const gemmaImageParts = (images || []).map((img) => {
      const base64Str = img.startsWith("data:") ? img : `data:image/jpeg;base64,${img}`;
      return {
        type: "image_url",
        image_url: { url: base64Str }
      };
    });

    const gemmaMessages = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: userTextPrompt },
          ...gemmaImageParts
        ]
      }
    ];

    const gemmaResponse = await env.AI.run(tertiaryModel, { messages: gemmaMessages });
    const replyText = gemmaResponse.response || (gemmaResponse.choices && gemmaResponse.choices[0]?.message?.content);

    if (replyText) {
      const report = normalizeReport(replyText);
      if (!hasScore(report)) throw new Error('Gemma report had no score section');
      if (requireComplete && !isCompleteReport(report)) throw new Error('Gemma report was incomplete');
      return {
        ok: true,
        response: report,
        status: 200,
        modelUsed: tertiaryModel, costUsd: claudeCostUsd,
        debug_errors: { claude: claudeErrorMessage, gemini: geminiErrorMessage } // THIS TELLS YOU WHY IT FELL BACK TO GEMMA
      };
    } else {
       throw new Error(`Gemma returned success but no text. Raw: ${JSON.stringify(gemmaResponse)}`);
    }
  } catch (err) {
    gemmaErrorMessage = err.message || String(err);
    console.error("Cloudflare AI Gemma fallback failed:", gemmaErrorMessage);
  }

  // If ALL models fail, return 500 with all error strings
  return {
    ok: false,
    status: 500,
    error: "Failed to process CV across all AI models (Claude, Gemini, and Gemma).",
    modelUsed: claudeCostUsd > 0 ? plan.model : null,
    costUsd: claudeCostUsd,
    debug_errors: {
      claude: claudeErrorMessage,
      gemini: geminiErrorMessage,
      gemma: gemmaErrorMessage
    }
  };
}
