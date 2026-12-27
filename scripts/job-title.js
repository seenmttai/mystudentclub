/**
 * The job title a card or job window shows: the vacancy's own Job_Title, made safe for HTML.
 * Titles come from outside posts, so they are always escaped here. A vacancy without one gets its portal's usual label.
 */
const PORTAL_LABELS = {
    'Industrial Training Job Portal': 'Industrial Trainee',
    'Articleship Jobs': 'Articleship'
};

const escapeHtml = text => text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/** Plain text, for search and messages. '' when the vacancy has no usable title. */
export function plainJobTitle(job) {
    let title = String((job && job.Job_Title) || '')
        .normalize('NFKC')
        .replace(/#(?=\w)/g, '')
        .replace(/\s*\|\|\s*/g, ' – ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s\-–—|:,.]+|[\s\-–—|:,]+$/g, '');
    if (title.length > 90) title = title.slice(0, 90).replace(/\s+\S*$/, '') + '…';
    return title;
}

/** HTML-safe title, or the portal's label when there is none. */
export function jobTitleHtml(job, table) {
    return escapeHtml(plainJobTitle(job)) || PORTAL_LABELS[table] || 'Professional';
}
