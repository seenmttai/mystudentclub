/**
 * Common CV Logic for template rendering
 * Handles 'update-cv' messages from the editor (index.html)
 */

window.addEventListener('message', (event) => {
    // Only the CV Builder page (this site) may drive a template. A message from any other origin (another site
    // framing this page) is dropped, and the templates' own message listeners (registered after this one) never
    // see it.
    if (!cvMessageFromThisSite(event)) {
        event.stopImmediatePropagation();
        return;
    }
    const data = event.data;
    if (!data || data.type !== 'update-cv') return;
    // CV text can come from an imported file (the AI's reading of it): every string that holds markup is cleaned
    // IN PLACE, before this or any template listener renders it.
    sanitizeCvPayload(data.payload);

    window._hasReceivedData = true;
    renderCV(data.payload);
});

// A message from this site: its origin is ours, or (an engine that leaves `origin` empty) it comes from our own
// parent window and that parent is on this site. A page on another site that frames a template is never accepted.
function cvMessageFromThisSite(event) {
    if (event.origin === window.location.origin) return true;
    if (event.origin) return false;
    try {
        return event.source === window.parent && window.parent !== window && window.parent.location.origin === window.location.origin;
    } catch (e) {
        return false;   // a parent on another site: its location can't even be read
    }
}

// The markup a CV may carry into a template: formatting tags only. Anything that can load or run something is
// removed with its content; other unknown tags are unwrapped (their text stays). Attributes: class, a style without
// url()/expression(), and on links an http(s)/mailto/tel href. Strings with no tag in them are left exactly as they are.
const CV_SAFE_TAGS = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'UL', 'OL', 'LI', 'A', 'SPAN', 'DIV', 'SUB', 'SUP', 'MARK', 'SMALL']);
const CV_DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'TEMPLATE', 'NOSCRIPT',
    'SVG', 'MATH', 'LINK', 'META', 'BASE', 'FORM', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'BUTTON', 'IMG', 'IMAGE', 'PICTURE',
    'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'CANVAS', 'PORTAL', 'TITLE', 'HEAD', 'BODY', 'HTML', 'XMP', 'PLAINTEXT', 'NOEMBED', 'NOFRAMES']);

function sanitizeCvHTML(value) {
    const raw = String(value);
    if (!/<[A-Za-z!\/?]/.test(raw)) return raw;
    const tpl = document.createElement('template');   // inert: nothing parsed here loads or runs
    tpl.innerHTML = raw;
    const clean = (node) => {
        Array.from(node.childNodes).forEach((child) => {
            if (child.nodeType === Node.COMMENT_NODE || child.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
                child.remove();
                return;
            }
            if (child.nodeType !== Node.ELEMENT_NODE) return;
            const tag = String(child.tagName || '').toUpperCase();
            if (CV_DROP_TAGS.has(tag) || child.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
                child.remove();
                return;
            }
            clean(child);
            if (!CV_SAFE_TAGS.has(tag)) {
                child.replaceWith(...Array.from(child.childNodes));
                return;
            }
            Array.from(child.attributes).forEach((attr) => {
                const name = attr.name.toLowerCase();
                const v = String(attr.value || '');
                let keep = false;
                if (name === 'class') keep = true;
                else if (name === 'style') keep = !/url\s*\(|expression\s*\(|@import|javascript:|behavior\s*:|-moz-binding/i.test(v);
                else if (tag === 'A' && name === 'href') keep = /^(https?:|mailto:|tel:)/i.test(v.trim());
                else if (tag === 'A' && (name === 'target' || name === 'rel')) keep = true;
                if (!keep) child.removeAttribute(attr.name);
            });
            if (tag === 'A' && child.getAttribute('target')) child.setAttribute('rel', 'noopener noreferrer');
        });
    };
    clean(tpl.content);
    return tpl.innerHTML;
}

// Cleans every string of a CV payload in place (objects and arrays, up to 12 levels deep). Anything nested deeper
// than that is no CV field: it is dropped (set to null), never left unsanitised.
function sanitizeCvPayload(value, depth = 0) {
    if (!value || typeof value !== 'object') return value;
    Object.keys(value).forEach((key) => {
        const v = value[key];
        if (typeof v === 'string') value[key] = sanitizeCvHTML(v);
        else if (v && typeof v === 'object') {
            if (depth >= 12) value[key] = null;
            else sanitizeCvPayload(v, depth + 1);
        }
    });
    return value;
}

// Initialize with empty data on load, but only if we don't get a message immediately
document.addEventListener('DOMContentLoaded', () => {
    // We notify the parent we are ready to receive data
    window.parent.postMessage({ type: 'cv-frame-ready' }, '*');
    
    // Initial blank state - but don't force hide if data might be coming
    setTimeout(() => {
        if (!window._hasReceivedData) {
            renderCV({
                personal: {},
                summary: '',
                education: [],
                experience: [],
                projects: [],
                certifications: [],
                achievements: [],
                leadership: [],
                interests: [],
                skills: '',
                customSections: []
            });
        }
    }, 50);
});

function renderCV(data) {
    if (!data) return;
    window.__currentCVData = data;

    ensureRichTextGuards();
    ensureUniversalSections();
    ensureSectionWrappers();
    applyTemplateAccent(data.themeAccent || '');
    applyTemplateFont(data.themeFont || '');
    syncDocumentTitle(data);

    // 1. Personal Info
    setHTML('[data-field="name"]', data.personal?.name);
    setHTML('[data-field="tagline"]', data.personal?.tagline);
    setHTML('[data-field="contact"]', data.personal?.contact);
    // Highlight banners logic
    const h1Val = (data.personal?.highlight1 !== undefined && data.personal?.highlight1 !== null) ? data.personal.highlight1 : 'Top Academic Performer';
    const h2Val = (data.personal?.highlight2 !== undefined && data.personal?.highlight2 !== null) ? data.personal.highlight2 : 'Article Trainee Experience';
    const h3Val = (data.personal?.highlight3 !== undefined && data.personal?.highlight3 !== null) ? data.personal.highlight3 : 'Leadership & Awards';

    const h1El = document.querySelector('[data-field="highlight1"]');
    const h2El = document.querySelector('[data-field="highlight2"]');
    const h3El = document.querySelector('[data-field="highlight3"]');

    if (h1El) {
        h1El.innerHTML = h1Val;
        h1El.style.display = h1Val.trim() ? '' : 'none';
    }
    if (h2El) {
        h2El.innerHTML = h2Val;
        h2El.style.display = h2Val.trim() ? '' : 'none';
    }
    if (h3El) {
        h3El.innerHTML = h3Val;
        h3El.style.display = h3Val.trim() ? '' : 'none';
    }

    const highlightsContainer = document.querySelector('.highlights');
    if (highlightsContainer) {
        const hasAnyHighlight = !!(h1Val.trim() || h2Val.trim() || h3Val.trim());
        highlightsContainer.style.display = hasAnyHighlight ? '' : 'none';
    }
    const phoneVal = formatPhoneNumber(data.personal?.phone);
    setHTML('[data-field="phone"]', isRealPhone(phoneVal) ? phoneVal : '');
    setHTML('[data-field="email"]', data.personal?.email);
    setHTML('[data-field="linkedin"]', data.personal?.linkedin);
    setHTML('[data-field="location"]', data.personal?.location);
    
    // Hide contact-block if all contact details are empty (CV-5 pattern)
    const hasContactDetails = !!(
        isRealPhone(phoneVal) ||
        data.personal?.email ||
        data.personal?.linkedin ||
        data.personal?.location ||
        (Array.isArray(data.personal?.socialLinks) && data.personal.socialLinks.some(link => (link?.url || '').trim()))
    );
    const contactBlock = document.querySelector('.contact-block');
    if (contactBlock) {
        contactBlock.style.display = hasContactDetails ? '' : 'none';
    }

    // Standardize contact rendering with icons (phone/email/linkedin) across templates.
    renderContactWithIcons(data.personal || {});
    
    // Also hide contact-row items individually when empty
    document.querySelectorAll('.contact-row').forEach(row => {
        const valueEl = row.querySelector('.contact-value');
        if (valueEl) {
            const hasValue = valueEl.innerHTML.trim() !== '';
            row.style.display = hasValue ? '' : 'none';
        }
    });

    // 2. Summary
    const hasSummary = !!(data.summary && data.summary.trim());
    setHTML('[data-field="summary"]', data.summary);
    toggleSectionByContent('[data-field="summary"]', hasSummary);

    // 3. Education
    const hasEdu = data.education && data.education.length > 0;
    updateList('education-list', data.education, hasEdu, (row, item) => {
        setHTMLIn(row, '[data-field="degree"]', item.degree);
        setHTMLIn(row, '[data-field="year"]', item.year);
        // Map both 'institute' and 'institution' field names for compatibility across templates and worker output
        setHTMLIn(row, '[data-field="institution"]', item.institute || item.institution);
        setHTMLIn(row, '[data-field="institute"]', item.institute || item.institution);
        const marksEl = row.querySelector('[data-field="marks"]');
        const remarksEl = row.querySelector('[data-field="remarks"]');

        if (marksEl) {
            const marksVal = item.marks || item.score || item.result || item.percentage || item.gpa || '';
            setHTMLIn(row, '[data-field="marks"]', marksVal);
            if (marksEl.tagName === 'TD' || marksEl.closest('tr')) {
                marksEl.style.display = '';
            } else {
                marksEl.style.display = stripTags(String(marksVal)).trim() ? '' : 'none';
            }
        }
        if (remarksEl) {
            setHTMLIn(row, '[data-field="remarks"]', item.remarks);
            const remarksVal = (item.remarks || '').trim();
            if (remarksEl.tagName === 'TD' || remarksEl.closest('tr')) {
                remarksEl.style.display = '';
            } else {
                remarksEl.style.display = stripTags(remarksVal).trim() ? '' : 'none';
            }
        }

        const instHeader = row.querySelector('[data-field="institution-header"]');
        const instEl = row.querySelector('[data-field="institution"], [data-field="institute"], .edu-inst, .card-subtitle');
        const isMerged = !!item.mergedWithPrevious || !!item.mergeWithPrevious;
        if (isMerged) {
            if (instHeader) instHeader.style.display = 'none';
            if (instEl) instEl.style.display = 'none';
        } else {
            if (instHeader) instHeader.style.display = '';
            if (instEl) instEl.style.display = '';
        }
    });
    applyEducationInstituteMerges(data.education || []);
    
    // 3b. Grouped Education (CV8/CV9) - groups entries by institution
    const groupedEduContainer = document.getElementById('education-grouped-list');
    if (groupedEduContainer && hasEdu) {
        // Detect if we're in CV9 (has bullet-list class in the page)
        const isCV9Style = document.querySelector('.section-header-2') !== null;
        
        // Group education entries by institution
        const grouped = {};
        const order = [];
        data.education.forEach(edu => {
            const inst = edu.institute || edu.institution || '';
            if (!grouped[inst]) {
                grouped[inst] = [];
                order.push(inst);
            }
            grouped[inst].push(edu);
        });
        
        // Render grouped entries
        let html = '';
        order.forEach(inst => {
            html += `<div class="edu-item">`;
            if (inst) {
                html += `<div class="edu-institution">${inst}</div>`;
            }
            
            if (isCV9Style) {
                // CV9 style: Each entry shows degree with date, then its marks as bullet points
                const entries = grouped[inst];
                entries.forEach(entry => {
                    const degree = entry.degree || '';
                    const year = entry.year || '';
                    const marks = entry.marks || entry.remarks || '';
                    
                    // Show degree + year line
                    html += `<div class="edu-row">
                        <span class="edu-qual">${degree}</span>
                        <span class="edu-date">${year}</span>
                    </div>`;
                    
                    // Show marks/remarks as bullet points - split by comma if multiple
                    if (marks) {
                        // Split by comma and trim each item
                        const marksList = marks.split(',').map(m => m.trim()).filter(m => m);
                        if (marksList.length > 0) {
                            html += `<ul class="bullet-list">`;
                            marksList.forEach(mark => {
                                html += `<li>${mark}</li>`;
                            });
                            html += `</ul>`;
                        }
                    }
                });
            } else {
                // CV8 style: Each entry inline with | separator (Degree | Marks | Remarks)
                grouped[inst].forEach(edu => {
                    const degree = edu.degree || '';
                    const marks = edu.marks || '';
                    const remarks = edu.remarks || '';
                    const year = edu.year || '';
                    
                    // Build the qualification string with | separators
                    let qualParts = [degree];
                    if (marks) qualParts.push(marks);
                    if (remarks) qualParts.push(remarks);
                    const qualStr = qualParts.join(' | ');
                    
                    html += `<div class="edu-row">
                        <span class="edu-qual">${qualStr}</span>
                        <span class="edu-date">${year}</span>
                    </div>`;
                });
            }
            html += `</div>`;
        });
        groupedEduContainer.innerHTML = html;
        toggleSectionElement(groupedEduContainer, true);
    } else if (groupedEduContainer) {
        groupedEduContainer.innerHTML = '';
        // No education entries: hide the whole section, not just its list, so no empty heading bar is left behind
        toggleSectionElement(groupedEduContainer, false);
    }

    // 4. Experience
    const renderedExperience = buildRenderedExperience(data.experience || []);
    const hasExp = renderedExperience.length > 0;
    updateList('experience-list', renderedExperience, hasExp, (block, item) => {
        setHTMLIn(block, '[data-field="role"]', item.role);
        setHTMLIn(block, '[data-field="company"]', (item.company || '') + entryLinkChipHTML(item.link));
        setHTMLIn(block, '[data-field="dates"]', item.dates);
        setHTMLIn(block, '[data-field="intro"]', item.intro); // Role/firm intro shown once under the header
        setHTMLIn(block, '[data-field="category"]', item.category); // Department/Area like "Business Finance"
        applyExperienceTitleMergeDisplayV2(block, item);

        const roleEl = block.querySelector('[data-field="role"]');
        if (roleEl) roleEl.style.display = stripTags(item.role || '').trim() ? '' : 'none';
        const categoryEl = block.querySelector('[data-field="category"]');
        if (categoryEl) {
            const categoryEmpty = !stripTags(item.category || '').trim();
            categoryEl.style.display = categoryEmpty ? 'none' : '';
            // When category is hidden, let the bullets column fill the full row width
            const bulletsCell = categoryEl.nextElementSibling;
            if (bulletsCell && /^TD$/i.test(bulletsCell.tagName || '')) {
                if (categoryEmpty) {
                    bulletsCell.setAttribute('colspan', '2');
                    bulletsCell.style.setProperty('width', '100%', 'important');
                } else {
                    bulletsCell.removeAttribute('colspan');
                    bulletsCell.style.removeProperty('width');
                }
            }
        }
        // Intro belongs to the header, so only the primary entry shows it; subsections hide it.
        const introEl = block.querySelector('[data-field="intro"]');
        if (introEl) introEl.style.display = (stripTags(item.intro || '').trim() && !item.titleMergedWithPrevious) ? '' : 'none';
        if (item.titleMergedWithPrevious) {
            if (roleEl) roleEl.style.display = 'none';
            if (introEl) introEl.style.display = 'none';
            const companyEl = block.querySelector('[data-field="company"]');
            const datesEl = block.querySelector('[data-field="dates"]');
            if (companyEl) companyEl.style.display = 'none';
            if (datesEl) datesEl.style.display = 'none';
            block.querySelectorAll('.subhead-bar, .exp-subhead-bar, .exp-role-row, .exp-header-row, .exp-subhead-top, .exp-company-title, .exp-role-title').forEach(h => h.style.display = 'none');
        }

        const ul = block.querySelector('[data-list="bullets"]');
        if (ul) {
            if (item.bullets && Array.isArray(item.bullets) && item.bullets.length > 0) {
                ul.innerHTML = item.bullets.map(b => `<li>${b}</li>`).join('');
            } else {
                ul.innerHTML = '';
            }
        }
    });

    // 4b. Projects (CV-9)
    const hasProjects = data.projects && data.projects.length > 0;
    updateList('projects-list', data.projects, hasProjects, (block, item) => {
        setHTMLIn(block, '[data-field="title"]', (item.title || '') + entryLinkChipHTML(item.titleLink));

        const titleText = stripTags(item.title || '').trim();
        const hasTitle = Boolean(titleText || item.titleLink);
        const titleEls = block.querySelectorAll('[data-field="title"]');

        titleEls.forEach(titleEl => {
            titleEl.style.display = hasTitle ? '' : 'none';

            // 1. If title is in a table cell acting as a 2-column label cell (e.g. grid-docket, composite-ledger, clean-ledger)
            const titleCell = titleEl.closest('td, th');
            if (titleCell && !titleCell.querySelector('[data-field="description"], [data-list="bullets"]')) {
                if (titleCell === titleEl || titleCell.children.length <= 1) {
                    titleCell.style.display = hasTitle ? '' : 'none';
                    const nextCell = titleCell.nextElementSibling;
                    if (nextCell && /^(TD|TH)$/i.test(nextCell.tagName)) {
                        if (!hasTitle) {
                            nextCell.setAttribute('colspan', '2');
                            nextCell.style.setProperty('width', '100%', 'important');
                        } else {
                            nextCell.removeAttribute('colspan');
                            nextCell.style.removeProperty('width');
                        }
                    }
                }
            }

            // 2. Find closest title-specific header row/container that does NOT contain description or bullets
            const headerContainer = titleEl.closest(
                '.project-title-row, .job-headers-container, .job-header, .job-title-row, .job-list-header, .job-title-block, .job-row, ' +
                '.exp-header-row, .experience-header, .experience-card-header, .entry-header-row, ' +
                '.exp-subhead-bar, .exp-subhead-top, .exp-role-row, .cell-sub-header, .work-subheader, ' +
                '.item-header, .item-row, .work-exp-header, .sub-header, .band-row, .exp-heading-row, ' +
                '.experience-header-row, .sub-section-header, .extra-header-row, .subhead-bar, tr'
            );

            if (headerContainer && headerContainer !== block && !headerContainer.querySelector('[data-field="description"], [data-list="bullets"]')) {
                headerContainer.style.display = hasTitle ? '' : 'none';
            }

            // 3. Hide wrapper parent elements between titleEl and headerContainer/block
            let parent = titleEl.parentElement;
            while (parent && parent !== block && !parent.querySelector('[data-field="description"], [data-list="bullets"]')) {
                parent.style.display = hasTitle ? '' : 'none';
                parent = parent.parentElement;
            }
        });

        const descSpan = block.querySelector('[data-field="description"]');
        if (descSpan) {
            const descriptionText = item.description || '';
            const normalized = normalizeRichFieldHTML(descriptionText);
            const host = ensureFieldHostSupportsRichContent(descSpan, normalized);
            host.innerHTML = normalized;

            // If description is empty, hide its host element
            const descEmpty = !stripTags(descriptionText).trim();
            host.style.display = descEmpty ? 'none' : '';

            // Find the parent TD containing the description if description is in its own column
            const descCell = host.closest('td');
            if (descCell) {
                const ulInSameCell = descCell.querySelector('[data-list="bullets"]');
                if (!ulInSameCell) {
                    descCell.style.display = descEmpty ? 'none' : '';
                    
                    const bulletsCell = descCell.nextElementSibling;
                    if (bulletsCell && /^TD$/i.test(bulletsCell.tagName || '')) {
                        if (descEmpty) {
                            bulletsCell.setAttribute('colspan', '2');
                            bulletsCell.style.setProperty('width', '100%', 'important');
                        } else {
                            bulletsCell.removeAttribute('colspan');
                            bulletsCell.style.removeProperty('width');
                        }
                    }
                } else {
                    descCell.style.display = '';
                }
            }
        }

        const ul = block.querySelector('[data-list="bullets"]');
        if (ul) {
            if (item.bullets && Array.isArray(item.bullets) && item.bullets.length > 0) {
                ul.innerHTML = item.bullets.map(b => `<li>${b}</li>`).join('');
            } else {
                ul.innerHTML = '';
            }
        }
    });

    // 5. Certifications (Generic List)
    const hasCerts = data.certifications && data.certifications.length > 0;
    updateList('cert-list', data.certifications, hasCerts, (row, item) => {
        // Try simple string or object mapping
        const text = typeof item === 'string' ? item : (item.name + (item.issuer ? ' - ' + item.issuer : ''));
        if (row.tagName === 'LI') row.innerHTML = text;
        else setHTMLIn(row, '[data-field="cert"]', text);
    });
    
    // Handle certifications rendered as simple list (data-list="certifications")
    const certContainer = document.querySelector('[data-list="certifications"]');
    if (certContainer) {
        if (hasCerts) {
            certContainer.innerHTML = data.certifications.map(c => {
                // Handle both string format and object format (name + issuer)
                if (typeof c === 'string') {
                    return `<li>${c}</li>`;
                }
                // Object format: use name, optionally append issuer if it exists and is non-empty
                const name = c.name || '';
                const issuer = c.issuer && c.issuer.trim() ? ' - ' + c.issuer : '';
                return `<li>${name}${issuer}</li>`;
            }).join('');
            toggleSectionElement(certContainer, true);
        } else {
            certContainer.innerHTML = '';
            toggleSectionElement(certContainer, false);
        }
    }

    // 6. Achievements (Simple List)
    renderSimpleList(data.achievements, '[data-list="achievements"]');

    // 7. Leadership (Simple List)
    renderSimpleList(data.leadership, '[data-list="leadership"]');

    // 8. Interests (Simple List)
    renderSimpleList(data.interests, '[data-list="interests"]');

    // 9. Skills
    const skillsHTML = renderSkillsContent(data.skills || '');
    const hasSkills = !!(stripTags(skillsHTML).trim());
    setHTML('[data-field="skills"]', skillsHTML);
    toggleSectionByContent('[data-field="skills"]', hasSkills);

    // 10. Custom sections
    renderCustomSections(data.customSections || []);

    // 11. Section ordering
    applySectionOrder(data.sectionOrder || []);
    normalizeClassicBlueDetailSections();
    const groupingSupported = normalizeSectionGrouping(data.sectionGroups || {}, data.sectionLabels || {});
    try {
        window.parent.postMessage({ type: 'section-grouping-capability', supported: groupingSupported }, '*');
    } catch (e) { /* cross-origin — ignore */ }
    enforceExperienceOnlyLeftLabels();
    stabilizeSectionLayouts();
    applyTableFormatSettings(data.tableSettings || {});
    try {
        window.parent.postMessage({ type: 'education-columns-capability', ...(window.__educationColumnInfo || { reorderable: false, nativeOrder: null }) }, '*');
    } catch (e) { /* cross-origin — ignore */ }

    // 12. Configurable section labels (rename / hide the grey left-label cells)
    applySectionLabels(data.sectionLabels || {});

    // 13. Configurable section titles (rename section headings, or fall back to template default)
    applySectionTitles(data.sectionTitles || {});
    try {
        const staticGroup = getStaticSectionGroup();
        window.parent.postMessage({
            type: 'section-title-group-capability',
            group: staticGroup ? { id: staticGroup.id, members: staticGroup.members, defaultTitle: staticGroup.defaultTitle } : null
        }, '*');
    } catch (e) { /* cross-origin — ignore */ }
    renderArticleshipAcademicResults(data);
    renderArticleshipBranding(data);

    // 14. Recalculate Layout (Scale/Shrink)
    // These functions exist in the templates script block
    // Use requestAnimationFrame to ensure DOM is fully updated before recalculating
    requestAnimationFrame(() => {
        applySectionTitles(data.sectionTitles || {});
        applyTemplateAccent(data.themeAccent || '');
        applyTemplateFont(data.themeFont || '');
        renderCvPhoto(data);
        if (typeof window.shrinkContentToFit === 'function') {
            window.shrinkContentToFit();
        }
        if (typeof window.scaleToFit === 'function') {
            window.scaleToFit();
        }
        // Composite-ledger specific: linkify contact fields + build exp-subhead (no-op in all other templates)
        if (typeof window.__clContactFix === 'function') {
            window.__clContactFix(data);
        }
    });
}

function renderArticleshipAcademicResults(data) {
    document.querySelectorAll('[data-msc-academic-results]').forEach(element => element.remove());
    if (!data.articleshipApplicant && !data.articleshipGallery) return;
    const education = document.querySelector('.sortable-section[data-section-id="education"]');
    if (!education) return;
    education.querySelectorAll('th').forEach(header => {
        const text = header.textContent.trim();
        if (/^(?:%\/?CGPA|marks(?:\s*\/\s*(?:score|CGPA|percentage))?|percentage(?:\s*\/\s*CGPA)?|score(?:\s*\(%\)|\s*\/\s*result)?|performance|grade|results?)$/i.test(text)) header.textContent = 'Marks';
        // The Guidebook's columns (ch 3): Qualification · Year · Institute · Marks · Remarks.
        if (/^(?:year(?: of passing)?|session \/ year|session)$/i.test(text)) header.textContent = 'Year';
        if (/^(?:remarks?|attempt)$/i.test(text)) header.textContent = 'Remarks';
    });
    education.querySelectorAll('table').forEach(table => {
        const template = table.querySelector('tbody tr');
        if (!template) return;
        const labels = { marks: 'Marks', remarks: 'Remarks', year: 'Year', degree: 'Qualification', institute: 'Institute' };
        const columns = new Map();
        Object.keys(labels).forEach(field => {
            const host = template.querySelector(`[data-field="${field}"]`);
            const cell = host?.closest('td');
            if (!cell) return;
            const index = Array.from(cell.parentElement.children).indexOf(cell);
            if (!columns.has(index)) columns.set(index, []);
            columns.get(index).push(labels[field]);
        });
        columns.forEach((labels, index) => {
            const header = table.querySelectorAll('thead th')[index];
            if (header) header.textContent = labels.join(' / ');
        });
    });
    const text = value => stripTags(String(value || '')).replace(/\s+/g, ' ').trim();
    const visibleValue = (field, value) => Array.from(education.querySelectorAll(`[data-field="${field}"]`))
        .some(element => element.getClientRects().length > 0 && text(element.textContent) === text(value));
    const lines = [];
    (data.education || []).filter(item => /\bCA\s+Inter(?:mediate)?\b/i.test(text(item.degree))).forEach(item => {
        const marks = item.marks || item.score || item.result || item.percentage || item.gpa || '';
        const attempt = item.remarks || '';
        const missing = [];
        if (text(marks) && !visibleValue('marks', marks)) missing.push(`Marks: ${text(marks)}`);
        if (text(attempt) && !visibleValue('remarks', attempt)) missing.push(`Remarks: ${text(attempt)}`);
        if (missing.length) lines.push(`${text(item.degree)} | ${missing.join(' | ')}`);
    });
    if (!lines.length) return;
    const block = document.createElement('div');
    block.setAttribute('data-msc-academic-results', '');
    block.style.cssText = 'font-size:.9em;line-height:1.35;margin-top:6px;';
    lines.forEach(line => {
        const row = document.createElement('div');
        row.textContent = line;
        block.appendChild(row);
    });
    education.appendChild(block);
}

function renderArticleshipBranding(data) {
    document.querySelectorAll('[data-msc-program-brand]').forEach(element => element.remove());
    const page = getPageContainer();
    if (!page) return;
    const active = Boolean(data.articleshipApplicant || data.articleshipGallery);
    page.classList.toggle('msc-articleship-template', active);
    document.body.classList.toggle('msc-articleship-print', active);
    if (active && !document.getElementById('msc-articleship-print-style')) {
        const style = document.createElement('style');
        style.id = 'msc-articleship-print-style';
        style.textContent = `@media print {
            html:has(body.msc-articleship-print), body.msc-articleship-print {
                width:210mm!important;height:297mm!important;min-height:0!important;
                margin:0!important;padding:0!important;overflow:hidden!important;background:#fff!important;
            }
            body.msc-articleship-print #zoom-wrapper {
                width:210mm!important;height:297mm!important;min-height:0!important;
                margin:0!important;padding:0!important;display:block!important;overflow:hidden!important;
            }
            #cv-page.msc-articleship-template {
                width:1000px!important;min-width:1000px!important;height:1412px!important;
                min-height:1412px!important;max-height:1412px!important;position:relative!important;
                transform:none!important;zoom:.7937!important;margin:0!important;box-shadow:none!important;
                padding-top:var(--msc-pad-top)!important;padding-bottom:var(--msc-pad-bottom)!important;
                padding-left:var(--msc-pad-left)!important;padding-right:var(--msc-pad-right)!important;
            }
        }`;
        document.head.appendChild(style);
    }
    if (!active) {
        if (page.__mscBrandPadding) {
            page.style.paddingTop = page.__mscBrandPadding.inlineTop;
            page.style.paddingBottom = page.__mscBrandPadding.inlineBottom;
            delete page.__mscBrandPadding;
        }
        Array.from(page.children).forEach(child => {
            if (!child.__mscMinHeight) return;
            child.style.minHeight = child.__mscMinHeight.inline;
            delete child.__mscMinHeight;
        });
        return;
    }
    // Keep the brand lines out of row-based CV layouts; extra flex items squeeze their columns.
    if (!page.__mscBrandPadding) {
        const style = getComputedStyle(page);
        page.__mscBrandPadding = {
            inlineTop: page.style.paddingTop, inlineBottom: page.style.paddingBottom,
            top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0,
            left: parseFloat(style.paddingLeft) || 24, right: parseFloat(style.paddingRight) || 24,
            padLeft: parseFloat(style.paddingLeft) || 0, padRight: parseFloat(style.paddingRight) || 0
        };
    }
    const inset = page.__mscBrandPadding;
    page.style.setProperty('--msc-pad-top', `${inset.top + 18}px`);
    page.style.setProperty('--msc-pad-bottom', `${inset.bottom + 18}px`);
    page.style.setProperty('--msc-pad-left', `${inset.padLeft}px`);
    page.style.setProperty('--msc-pad-right', `${inset.padRight}px`);
    page.style.paddingTop = `${inset.top + 18}px`;
    page.style.paddingBottom = `${inset.bottom + 18}px`;
    // A block sized to fill the page inside its own padding (a framed sheet) gives the brand lines their room, or the
    // page runs past A4 and the layout shrinks its text to the floor.
    Array.from(page.children).forEach(child => {
        if (child.hasAttribute('data-msc-program-brand')) return;
        if (!child.__mscMinHeight) {
            const value = parseFloat(getComputedStyle(child).minHeight) || 0;
            if (value < 900) return;
            child.__mscMinHeight = { inline: child.style.minHeight, value };
        }
        child.style.minHeight = `${child.__mscMinHeight.value - 36}px`;
    });
    const makeLine = (text, position) => {
        const line = document.createElement('div');
        line.setAttribute('data-msc-program-brand', position);
        line.textContent = text;
        line.style.cssText = `position:absolute;left:${inset.left}px;right:${inset.right}px;font:10px Arial,sans-serif;color:#475569;background:#fff;line-height:1.4;height:14px;z-index:1;`;
        return line;
    };
    const heading = makeLine(`MSC Articleship Program | ${data.articleshipLayoutName || 'CV template'}`, 'header');
    heading.style.top = `${inset.top}px`;
    const footer = makeLine('CA Padam Bhansali | My Student Club', 'footer');
    footer.style.bottom = `${inset.bottom}px`;
    // Both lines go first: layouts that fit the page by measuring their last block must never measure the footer.
    // The export asks for the CV without the programme lines; the page keeps the room they take.
    if (data.omitProgramBrand) return;
    page.prepend(heading, footer);
}

function syncDocumentTitle(data) {
    const name = stripTags(data?.personal?.name || '').trim();
    document.title = name ? `${name} CV` : 'My Student Club CV';
}

// Helper: Set innerHTML safely
function setHTML(selector, value) {
    const el = document.querySelector(selector);
    if (!el) return;
    const normalized = normalizeRichFieldHTML(value || '');
    const host = ensureFieldHostSupportsRichContent(el, normalized);
    host.innerHTML = normalized;
}

// Helper: Set innerHTML inside a container
function setHTMLIn(container, selector, value) {
    const el = container.querySelector(selector);
    if (!el) return;
    const normalized = normalizeRichFieldHTML(value || '');
    const host = ensureFieldHostSupportsRichContent(el, normalized);
    host.innerHTML = normalized;
}

function ensureFieldHostSupportsRichContent(el, html) {
    if (!el) return el;
    const raw = String(html || '');
    // Only normalize when incoming content has block-level markup.
    if (!/<(?:ul|ol|li|p|div|table|h[1-6]|blockquote|pre)\b/i.test(raw)) return el;

    const tag = (el.tagName || '').toUpperCase();
    // <p>/<span> hosts are fragile for rich content in print/PDF engines.
    if (tag !== 'P' && tag !== 'SPAN') return el;

    const replacement = document.createElement('div');
    Array.from(el.attributes).forEach(attr => replacement.setAttribute(attr.name, attr.value));
    el.replaceWith(replacement);
    return replacement;
}

function appendInlineStyle(el, styleText) {
    if (!el || !styleText) return;
    const existing = (el.getAttribute('style') || '').trim();
    if (!existing) {
        el.setAttribute('style', styleText);
        return;
    }
    const merged = `${existing}${existing.endsWith(';') ? '' : ';'} ${styleText}`;
    el.setAttribute('style', merged);
}

function normalizeRichFieldHTML(value) {
    const raw = String(value || '');
    if (!raw.trim()) return '';
    if (!/<(ul|ol|li|p|br|strong|em|u|a)\b/i.test(raw)) return raw;

    const tpl = document.createElement('template');
    tpl.innerHTML = raw;

    // Quill/print-safe list rendering with inline style so PDF engines remain consistent.
    tpl.content.querySelectorAll('ul').forEach(ul => {
        appendInlineStyle(ul, 'list-style-type: disc; list-style-position: outside; padding-left: 14px; margin: 2px 0 2px 4px;');
    });
    tpl.content.querySelectorAll('ol').forEach(ol => {
        appendInlineStyle(ol, 'list-style-type: decimal; list-style-position: outside; padding-left: 14px; margin: 2px 0 2px 4px;');
    });
    tpl.content.querySelectorAll('li').forEach(li => {
        appendInlineStyle(li, 'margin: 1px 0;');
    });
    tpl.content.querySelectorAll('p').forEach(p => {
        appendInlineStyle(p, 'margin: 1px 0;');
    });

    return tpl.innerHTML;
}

// Renders an optional "[Link]" chip after an entry title/company when a URL is set.
// Returns '' when no URL, so plain-text titles pass through unchanged.
// The result is a real <a>, so it flows into the preview, PDF and DOCX export.
function entryLinkChipHTML(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const href = /^(https?:\/\/|mailto:|tel:)/i.test(raw) ? raw : `https://${raw}`;
    return ` <a class="cv-entry-link" href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:none;font-weight:500;white-space:nowrap;">[Link]</a>`;
}

function applyEducationInstituteMerges(educationList) {
    if (!Array.isArray(educationList) || educationList.length === 0) return;
    const eduListContainer = document.getElementById('education-list');
    if (!eduListContainer) return;

    const rows = Array.from(eduListContainer.children).filter(child => child && !child.classList.contains('template') && child.tagName !== 'THEAD');

    for (let i = 0; i < educationList.length; i++) {
        const item = educationList[i];
        const row = rows[i];
        if (!row) continue;

        const isMerged = !!item.mergedWithPrevious || !!item.mergeWithPrevious;
        const instHeader = row.querySelector('[data-field="institution-header"]');
        const instEl = row.querySelector('[data-field="institution"], [data-field="institute"], .edu-inst, .card-subtitle');

        if (isMerged) {
            if (instHeader) instHeader.style.display = 'none';
            if (instEl) instEl.style.display = 'none';
        } else {
            if (instHeader) instHeader.style.display = '';
            if (instEl) instEl.style.display = '';
        }

        const marksEl = row.querySelector('[data-field="marks"]');
        const remarksEl = row.querySelector('[data-field="remarks"]');
        if (marksEl && marksEl.tagName !== 'TD' && !marksEl.closest('tr')) {
            const marksVal = (item.marks || '').trim();
            marksEl.style.display = stripTags(marksVal).trim() ? '' : 'none';
        }
        if (remarksEl && remarksEl.tagName !== 'TD' && !remarksEl.closest('tr')) {
            const remarksVal = (item.remarks || '').trim();
            remarksEl.style.display = stripTags(remarksVal).trim() ? '' : 'none';
        }
    }
}

function enforceExperienceOnlyLeftLabels() {
    const labelSelectors = ['.category-label', '.skills-col-label', '.work-label', '.col-left', '.details-label', '.grey-label'];
    const nonExpSections = document.querySelectorAll('.sortable-section[data-section-id]:not([data-section-id="experience"])');

    nonExpSections.forEach(section => {
        const labelCells = section.querySelectorAll(labelSelectors.map(s => `td${s}, th${s}`).join(', '));
        labelCells.forEach(labelCell => {
            const row = labelCell.closest('tr');
            if (!row) return;
            const contentCell = labelCell.nextElementSibling;
            if (!contentCell || !/^(TD|TH)$/i.test(contentCell.tagName)) {
                labelCell.remove();
                return;
            }

            // If bindings ended up in the label cell, move them to content cell.
            const boundNodes = labelCell.querySelectorAll('[data-list], [data-field]');
            if (boundNodes.length > 0) {
                boundNodes.forEach(node => contentCell.appendChild(node));
            } else {
                // Fallback: move structural lists if content cell is empty.
                const contentEmpty = !contentCell.textContent.trim() && contentCell.children.length === 0;
                if (contentEmpty) {
                    const structural = labelCell.querySelectorAll('ul, ol, div, p');
                    structural.forEach(node => contentCell.appendChild(node));
                }
            }

            labelCell.remove();
        });

        // If section tables have a 2-col colgroup, remove first col so content spans full width.
        // Skip tables that explicitly preserve label columns (e.g. grid-docket ledger tables).
        section.querySelectorAll('table:not([data-preserve-label-columns]) colgroup').forEach(colgroup => {
            const cols = colgroup.querySelectorAll('col');
            if (cols.length === 2) {
                // Removing only the first col can leave the remaining col at width:80%.
                // Drop the whole colgroup so browser recalculates to full-width.
                colgroup.remove();
            }
        });

        const sectionId = section.getAttribute('data-section-id') || '';
        if (sectionId !== 'education') {
            section.querySelectorAll('table').forEach(table => {
                if (table.classList.contains('section-detail-table') || table.hasAttribute('data-preserve-label-columns')) {
                    return;
                }
                const colCount = Math.max(1, table.querySelectorAll('colgroup col').length);
                table.querySelectorAll('tr').forEach(row => {
                    const cells = Array.from(row.children).filter(el => /^(TD|TH)$/i.test(el.tagName));
                    if (!cells.length) return;
                    if (cells.some(c => Number(c.getAttribute('colspan') || '1') > 1)) return;

                    // Common case causing right-gap: one cell row inside 2-col table.
                    if (cells.length === 1 && colCount > 1) {
                        cells[0].setAttribute('colspan', String(colCount));
                        cells[0].style.setProperty('width', '100%', 'important');
                        return;
                    }

                    if (cells.length !== 2) return;

                    const [first, second] = cells;
                    const firstScore = getCellContentScore(first);
                    const secondScore = getCellContentScore(second);

                    // Prefer keeping the content-rich/right cell if scores tie.
                    const keep = secondScore >= firstScore ? second : first;
                    const drop = keep === first ? second : first;

                    // Preserve any bound nodes if they exist in the dropped cell.
                    const dropBound = drop.querySelectorAll('[data-list], [data-field]');
                    const keepBound = keep.querySelectorAll('[data-list], [data-field]');
                    if (dropBound.length > 0 && keepBound.length === 0) {
                        dropBound.forEach(node => keep.appendChild(node));
                    }

                    keep.setAttribute('colspan', String(Math.max(2, colCount)));
                    keep.style.setProperty('width', '100%', 'important');
                    drop.remove();
                });

                // Final safety: if any non-header row has a single cell, force it full width.
                table.querySelectorAll('tr').forEach(row => {
                    const cells = Array.from(row.children).filter(el => /^(TD|TH)$/i.test(el.tagName));
                    if (cells.length !== 1) return;
                    const onlyCell = cells[0];
                    const hasSectionHeader = onlyCell.classList.contains('section-header');
                    if (!hasSectionHeader) {
                        onlyCell.setAttribute('colspan', onlyCell.getAttribute('colspan') || '99');
                    }
                    onlyCell.style.setProperty('width', '100%', 'important');
                    onlyCell.style.setProperty('max-width', '100%', 'important');
                });
            });
        }
    });
}

function stabilizeSectionLayouts() {
    // Keep table columns fluid so content adapts on zoom and during import-heavy payloads.
    document.querySelectorAll('.sortable-section table:not(.ledger-table):not([data-preserve-label-columns])').forEach(table => {
        table.style.setProperty('width', '100%', 'important');
        table.style.setProperty('table-layout', 'auto', 'important');
        table.style.setProperty('max-width', '100%', 'important');
    });

    // Apply word-wrap hardening, but skip cells inside preserved-label tables
    // so their explicit width constraints (26% / 74%) are not blown out.
    document.querySelectorAll('.sortable-section td:not(.ledger-table td):not([data-preserve-label-columns] td), .sortable-section th:not(.ledger-table th):not([data-preserve-label-columns] th)').forEach(cell => {
        cell.style.setProperty('max-width', '100%', 'important');
        cell.style.setProperty('overflow-wrap', 'anywhere', 'important');
        cell.style.setProperty('word-break', 'break-word', 'important');
        if (cell.style.whiteSpace === 'nowrap') {
            cell.style.setProperty('white-space', 'normal', 'important');
        }
    });

    // Also apply word-wrap to ledger-table cells but WITHOUT overriding width/max-width.
    document.querySelectorAll('.ledger-table td, [data-preserve-label-columns] td, .ledger-table th, [data-preserve-label-columns] th').forEach(cell => {
        cell.style.setProperty('overflow-wrap', 'anywhere', 'important');
        cell.style.setProperty('word-break', 'break-word', 'important');
        if (cell.style.whiteSpace === 'nowrap') {
            cell.style.setProperty('white-space', 'normal', 'important');
        }
    });

    // Experience-specific hardening for merged stints and zoomed rendering.
    document.querySelectorAll('.sortable-section[data-section-id="experience"] [data-field="company"], .sortable-section[data-section-id="experience"] [data-field="dates"], .sortable-section[data-section-id="experience"] .entry-title, .sortable-section[data-section-id="experience"] .entry-location, .sortable-section[data-section-id="experience"] .entry-dates').forEach(el => {
        el.style.setProperty('max-width', '100%', 'important');
        el.style.setProperty('overflow-wrap', 'anywhere', 'important');
        el.style.setProperty('word-break', 'break-word', 'important');
        el.style.setProperty('white-space', 'normal', 'important');
    });
}

function applyTableFormatSettings(tableSettings) {
    applyEducationTableFormat(tableSettings?.education?.columns || {});
}

/**
 * Apply user-configurable label text and visibility to the grey left-label cells
 * in Certifications, Interests, Skills, Achievements, Leadership sections.
 *
 * Works for ALL templates by detecting label cells heuristically (2-cell table rows
 * where one cell has no data binding and the adjacent one does).
 *
 * Classic Blue special-case: normalizeClassicBlueDetailSections() moves the visible
 * rows into a .classic-blue-detail-group table tagged with data-detail-source, and
 * hides the original sections. We must apply label changes to those rows too.
 */
function applySectionLabels(sectionLabels) {
    const LABEL_SECTIONS = ['certifications', 'interests', 'skills', 'achievements', 'leadership'];

    // Helper: apply text + visibility to a single 2-cell table/div row
    function applyToRow(row, customText, visible) {
        let cells;
        if (row.tagName === 'TR') {
            cells = Array.from(row.children).filter(el => /^(TD|TH)$/i.test(el.tagName));
        } else {
            // For div-based rows (like Serif Split)
            cells = Array.from(row.children).filter(el => /^(DIV|TD|TH)$/i.test(el.tagName) && !el.classList.contains('template'));
        }
        if (cells.length !== 2) return;

        const [first, second] = cells;
        const firstHasBinding = !!(first.querySelector('[data-list], [data-field]'));
        const secondHasBinding = !!(second.querySelector('[data-list], [data-field]'));

        let labelCell, contentCell;
        if (!firstHasBinding && secondHasBinding) {
            labelCell = first;
            contentCell = second;
        } else if (firstHasBinding && !secondHasBinding) {
            labelCell = second;
            contentCell = first;
        } else {
            return; // Both or neither have bindings — skip
        }

        // Apply custom text if provided. Prefer writing into a nested title
        // element (e.g. .section-header-title) so decorative siblings like
        // .section-header-bar aren't destroyed; only fall back to overwriting
        // the whole label cell when it has no such nested title element.
        if (customText !== null && customText !== '') {
            const titleEl = labelCell.querySelector('.section-header-title, .section-header, .section-header-2, .section-title, .gray-bar, .pill-banner, .section-banner, .right-title-text') || labelCell;
            const currentText = (titleEl.textContent || '').trim();
            if (currentText !== customText) {
                titleEl.textContent = customText;
            }
        }

        // Toggle label visibility
        if (!visible) {
            labelCell.style.display = 'none';
            contentCell.setAttribute('colspan', '2');
            contentCell.style.setProperty('width', '100%', 'important');
        } else {
            labelCell.style.display = '';
            contentCell.removeAttribute('colspan');
            contentCell.style.removeProperty('width');
        }
    }

    // Classic Blue groups certifications/interests/skills/achievements/leadership
    // into a single table with rows tagged data-detail-source="sectionId".
    // These are the VISIBLE rows; the original sections are hidden.
    const classicBlueGroup = document.querySelector('.sortable-section.classic-blue-detail-group');

    // Combine built-in sections + any custom section IDs that have label config
    const customSectionIds = Object.keys(sectionLabels).filter(id => !LABEL_SECTIONS.includes(id));

    // --- Process built-in label sections ---
    LABEL_SECTIONS.forEach(sectionId => {
        const config = sectionLabels[sectionId];
        const customText = config?.text || null;
        const visible = config?.visible !== false; // default visible

        // --- Pass 1: Classic Blue detail group rows (visible in Classic Blue) ---
        if (classicBlueGroup) {
            const detailRow = classicBlueGroup.querySelector(`tr[data-detail-source="${sectionId}"]`);
            if (detailRow) applyToRow(detailRow, customText, visible);
        }

        // --- Pass 2: All other templates — look inside the sortable-section wrapper ---
        // Special case: combined table where sections are inside a single table row rather than separate sortable-sections
        const combinedBoundEl = document.querySelector(`table[data-preserve-label-columns] [data-field="${sectionId}"], table[data-preserve-label-columns] [data-list="${sectionId}"]`);
        if (combinedBoundEl) {
            const combinedRow = combinedBoundEl.closest('tr');
            if (combinedRow) {
                applyToRow(combinedRow, customText, visible);
                return;
            }
        }

        const section = document.querySelector(`.sortable-section[data-section-id="${sectionId}"]`);
        if (!section) return;
        // Skip the section if it is hidden (Classic Blue hides originals after grouping)
        if (section.style.display === 'none') return;

        const rows = section.querySelectorAll('tr');
        if (rows.length > 0) {
            rows.forEach(row => applyToRow(row, customText, visible));
        } else {
            // If there are no tr elements, the section container itself acts as the 2-column row (e.g. Serif Split)
            applyToRow(section, customText, visible);
        }
    });

    // --- Process custom section labels ---
    const LABEL_SELECTORS = ['.category-label', '.skills-col-label', '.work-label', '.col-left', '.details-label', '.section-label', '.category'];

    customSectionIds.forEach(sectionId => {
        const config = sectionLabels[sectionId];
        if (!config) return;
        const customText = config.text || null;
        const visible = config.visible !== false;

        // Classic Blue: custom section rows are keyed as "custom-{id}" in the detail group
        if (classicBlueGroup) {
            const detailRow = classicBlueGroup.querySelector(`tr[data-detail-source="custom-${sectionId}"]`);
            if (detailRow) applyToRow(detailRow, customText, visible);
        }

        // Other templates: find the wrapper by data-custom-section-root attribute
        const wrapper = document.querySelector(`[data-custom-section-root="${sectionId}"]`);
        if (!wrapper || wrapper.style.display === 'none') return;

        // Find label element using the same selectors as setSectionBodyLabel
        let labelEl = null;
        for (const sel of LABEL_SELECTORS) {
            labelEl = wrapper.querySelector(sel);
            if (labelEl) break;
        }
        if (!labelEl) return;

        // Apply custom text
        if (customText !== null && customText !== '') {
            labelEl.textContent = customText;
        }

        // Toggle visibility
        if (!visible) {
            labelEl.style.display = 'none';
            // Try to expand the sibling content cell
            const contentEl = labelEl.nextElementSibling || labelEl.parentElement?.querySelector('[data-list]')?.closest('td, .section-content');
            if (contentEl) {
                if (contentEl.tagName === 'TD' || contentEl.tagName === 'TH') {
                    contentEl.setAttribute('colspan', '2');
                    contentEl.style.setProperty('width', '100%', 'important');
                }
            }
        } else {
            labelEl.style.display = '';
            const contentEl = labelEl.nextElementSibling;
            if (contentEl) {
                contentEl.removeAttribute('colspan');
                contentEl.style.removeProperty('width');
            }
        }
    });
}

// Some templates (Ledger Layout, Hybrid Grid, Structured Grid) put Position of Responsibility, Skills, Certifications,
// Extra-Curricular and Achievements under ONE fixed banner. None of those sections owns a heading of its own, so the
// banner is its own title, kept under the group's id in sectionTitles.
function getStaticSectionGroup() {
    const block = document.querySelector('.grouped-support-block[data-section-id]');
    const banner = block ? Array.from(block.children).find(el => el.classList && el.classList.contains('section-banner')) : null;
    if (!banner) return null;
    if (!banner.hasAttribute('data-default-title')) banner.setAttribute('data-default-title', banner.textContent.trim());
    return {
        banner,
        id: block.getAttribute('data-section-id'),
        members: Array.from(block.querySelectorAll('.sortable-section[data-section-id]')).map(el => el.getAttribute('data-section-id')),
        defaultTitle: banner.getAttribute('data-default-title') || ''
    };
}

function applySectionTitles(sectionTitles) {
    const titles = (sectionTitles && typeof sectionTitles === 'object') ? sectionTitles : {};
    const SECTION_IDS = ['summary', 'education', 'experience', 'projects', 'certifications', 'achievements', 'leadership', 'interests', 'skills'];

    const TITLE_SELECTORS = [
        '.section-header-title',
        '.right-title-text',
        '.section-banner-row td',
        '.banner-row td',
        '.section-banner',
        '.section-header p span',
        '.section-header p',
        '.section-header',
        '.section-header-2',
        '.section-title',
        '.pill-banner',
        '.gray-bar',
        '.sec-head',
        '.sec-title',
        '.heading',
        '.section-heading',
        'h2',
        'h3'
    ];

    const IGNORE_CONTAINERS = '#experience-list, #education-list, #projects-list, #social-links-container, .experience-item, .job-group, .education-item, .project-item, .list-item, tbody[id], .sub-header-row, .sub-header-cell, .sub-header-content, .sub-section-header, .exp-category, .category-cell';

    SECTION_IDS.forEach(sectionId => {
        const customTitle = (titles[sectionId] || '').trim();
        const section = document.querySelector(`.sortable-section[data-section-id="${sectionId}"]`);
        if (!section) return;

        let titleEl = null;
        for (const selector of TITLE_SELECTORS) {
            const elements = section.querySelectorAll(selector);
            for (const el of elements) {
                if (!el.closest(IGNORE_CONTAINERS)) {
                    titleEl = el;
                    break;
                }
            }
            if (titleEl) break;
        }

        if (!titleEl) return;

        if (!titleEl.hasAttribute('data-default-title')) {
            titleEl.setAttribute('data-default-title', titleEl.textContent.trim());
        }

        const defaultTitle = titleEl.getAttribute('data-default-title') || '';
        const targetTitle = customTitle || defaultTitle;

        if (titleEl.textContent.trim() !== targetTitle) {
            titleEl.textContent = targetTitle;
        }
    });

    const staticGroup = getStaticSectionGroup();
    if (staticGroup) {
        const groupTitle = String(titles[staticGroup.id] || '').trim() || staticGroup.defaultTitle;
        if (staticGroup.banner.textContent.trim() !== groupTitle) staticGroup.banner.textContent = groupTitle;
    }

    // Custom sections
    const customSections = window.__currentCVData?.customSections || [];
    customSections.forEach(cs => {
        if (!cs || !cs.id) return;
        const customTitle = (titles[cs.id] !== undefined ? titles[cs.id] : (cs.title || '')).trim();
        const section = document.querySelector(`[data-custom-section-root="${cs.id}"], .sortable-section[data-section-id="${cs.id}"]`);
        if (!section) return;
        let titleEl = null;
        for (const selector of TITLE_SELECTORS) {
            const elements = section.querySelectorAll(selector);
            for (const el of elements) {
                if (!el.closest(IGNORE_CONTAINERS)) {
                    titleEl = el;
                    break;
                }
            }
            if (titleEl) break;
        }
        if (titleEl && customTitle) {
            if (!titleEl.hasAttribute('data-default-title')) {
                titleEl.setAttribute('data-default-title', titleEl.textContent.trim());
            }
            titleEl.textContent = customTitle;
        }
    });
}

// --- Education column order -------------------------------------------------
// tableSettings.education.order (e.g. ['year', 'degree', 'institution', 'marks', 'remarks'])
// lets the user move education columns left/right. Without it each template keeps its own
// column order. Header cells, data cells and <col> widths move together, so widths and
// visibility (applied by field below) stay with their column.
const EDUCATION_COLUMN_FIELDS = ['degree', 'year', 'institution', 'marks', 'remarks'];

function normalizeEducationColumnOrder(order) {
    if (!Array.isArray(order)) return null;
    const seen = new Set();
    const result = [];
    order.forEach((key) => {
        const field = key === 'institute' ? 'institution' : key;
        if (EDUCATION_COLUMN_FIELDS.includes(field) && !seen.has(field)) {
            seen.add(field);
            result.push(field);
        }
    });
    if (!result.length) return null;
    EDUCATION_COLUMN_FIELDS.forEach((field) => {
        if (!seen.has(field)) result.push(field);
    });
    return result;
}

function getEducationCellFields(cell) {
    const tagged = cell.getAttribute('data-edu-col');
    if (tagged) return tagged.split(' ').filter(Boolean);
    const fields = [];
    if (cell.hasAttribute('data-field')) fields.push(cell.getAttribute('data-field'));
    cell.querySelectorAll('[data-field]').forEach(el => fields.push(el.getAttribute('data-field')));
    const result = [];
    fields.forEach((raw) => {
        const field = raw === 'institute' ? 'institution' : raw;
        if (EDUCATION_COLUMN_FIELDS.includes(field) && !result.includes(field)) result.push(field);
    });
    return result;
}

function getEducationRowCells(row) {
    return Array.from(row.children).filter(el => /^(TD|TH)$/i.test(el.tagName));
}

function getCellSpan(cell) {
    return Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10) || 1);
}

function reorderEducationCells(cells, rankOf) {
    if (cells.length < 2) return;
    const ranked = cells.map((cell, index) => ({ cell, index, rank: rankOf(cell) }));
    if (ranked.some(item => item.rank === null)) return;
    const sorted = ranked.slice().sort((a, b) => (a.rank - b.rank) || (a.index - b.index));
    if (sorted.every((item, i) => item.cell === cells[i])) return;
    const parent = cells[0].parentNode;
    const anchor = cells[cells.length - 1].nextSibling;
    sorted.forEach(item => parent.insertBefore(item.cell, anchor));
}

// Returns { reorderable, nativeOrder } so the editor can show the template's own order.
function applyEducationColumnOrder(section, customOrder) {
    const listEl = document.getElementById('education-list');
    if (!listEl || listEl.tagName !== 'TBODY' || !section.contains(listEl)) return { reorderable: false, nativeOrder: null, layout: 'cards' };
    const table = listEl.closest('table');
    const templateRow = listEl.querySelector(':scope > tr.template') || listEl.querySelector(':scope > tr');
    if (!table || !templateRow) return { reorderable: false, nativeOrder: null, layout: 'table' };

    // First render of this template: remember its own column order and tag the header row
    // and <col>s with the field each one belongs to (they carry no data-field of their own).
    if (!table.hasAttribute('data-edu-native-order')) {
        let native = '';
        const cells = getEducationRowCells(templateRow);
        const cellFields = cells.map(getEducationCellFields);
        if (cells.length > 1 && cellFields.every(fields => fields.length)) {
            const matchesTemplate = (row) => {
                const rowCells = getEducationRowCells(row);
                return rowCells.length === cells.length && rowCells.every((cell, i) => getCellSpan(cell) === getCellSpan(cells[i]));
            };
            const otherRows = Array.from(table.rows).filter(row => row.parentNode !== listEl && getEducationRowCells(row).length > 1);
            const headerRows = otherRows.filter(matchesTemplate);
            // Any other multi-cell row (unknown layout) would fall out of line: leave this table alone.
            if (headerRows.length === otherRows.length) {
                cells.forEach((cell, i) => cell.setAttribute('data-edu-col', cellFields[i].join(' ')));
                headerRows.forEach(row => getEducationRowCells(row).forEach((cell, i) => cell.setAttribute('data-edu-col', cellFields[i].join(' '))));
                const cols = Array.from(table.querySelectorAll(':scope > colgroup > col'));
                const totalSpan = cells.reduce((sum, cell) => sum + getCellSpan(cell), 0);
                if (cols.length === cells.length && totalSpan === cells.length) {
                    cols.forEach((col, i) => col.setAttribute('data-edu-col', cellFields[i].join(' ')));
                }
                native = normalizeEducationColumnOrder(cellFields.map(fields => fields[0])).join(' ');
            }
        }
        table.setAttribute('data-edu-native-order', native);
    }

    const nativeOrder = table.getAttribute('data-edu-native-order').split(' ').filter(Boolean);
    if (!nativeOrder.length) return { reorderable: false, nativeOrder: null, layout: 'table' };

    const order = normalizeEducationColumnOrder(customOrder) || nativeOrder;
    const rank = new Map(order.map((field, index) => [field, index]));
    const rankOf = (cell) => {
        const fields = getEducationCellFields(cell);
        if (!fields.length) return null;
        return Math.min(...fields.map(field => (rank.has(field) ? rank.get(field) : EDUCATION_COLUMN_FIELDS.length)));
    };

    Array.from(table.rows).forEach((row) => {
        const cells = getEducationRowCells(row);
        if (row.parentNode !== listEl && !cells.every(cell => cell.hasAttribute('data-edu-col'))) return;
        reorderEducationCells(cells, rankOf);
    });
    const taggedCols = Array.from(table.querySelectorAll(':scope > colgroup > col[data-edu-col]'));
    if (taggedCols.length) reorderEducationCells(taggedCols, rankOf);

    return { reorderable: true, nativeOrder };
}

function applyEducationTableFormat(columns) {
    const section = document.querySelector('.sortable-section[data-section-id="education"]');
    if (!section) {
        window.__educationColumnInfo = { reorderable: false, nativeOrder: null, layout: 'none' };
        return;
    }
    window.__educationColumnInfo = applyEducationColumnOrder(section, window.__currentCVData?.tableSettings?.education?.order);

    const defaults = {
        degree: { visible: true, width: 22 },
        year: { visible: true, width: 12 },
        institution: { visible: true, width: 36 },
        marks: { visible: true, width: 14 },
        remarks: { visible: true, width: 16 }
    };
    const limits = {
        degree: { min: 12, max: 42 },
        year: { min: 8, max: 28 },
        institution: { min: 18, max: 50 },
        marks: { min: 10, max: 30 },
        remarks: { min: 10, max: 35 }
    };

    const config = {};
    Object.keys(defaults).forEach((key) => {
        const explicitVisible = columns && Object.prototype.hasOwnProperty.call(columns, key) && Object.prototype.hasOwnProperty.call(columns[key] || {}, 'visible');
        const rawWidth = Number(columns?.[key]?.width);
        const boundedWidth = Number.isFinite(rawWidth)
            ? Math.max(limits[key].min, Math.min(limits[key].max, rawWidth))
            : defaults[key].width;
        config[key] = {
            visible: explicitVisible ? columns?.[key]?.visible !== false : true,
            width: boundedWidth
        };
    });

    ['degree', 'year', 'institution', 'marks', 'remarks'].forEach((field) => {
        section.querySelectorAll(`[data-field="${field}"]`).forEach((el) => {
            el.style.display = config[field].visible ? '' : 'none';
        });
    });

    section.querySelectorAll('table').forEach((table) => {
        const templateRow = table.querySelector('.template') || table.querySelector('tr');
        if (!templateRow) return;
        const sourceRow = templateRow.matches('tr') ? templateRow : templateRow.closest('tr');
        if (!sourceRow) return;

        const indexMap = {};
        ['degree', 'year', 'institution', 'marks', 'remarks'].forEach((field) => {
            const fieldHost = sourceRow.querySelector(`[data-field="${field}"]`);
            if (!fieldHost) return;
            const fieldCell = fieldHost.closest('td, th') || fieldHost;
            const index = Array.from(sourceRow.children).indexOf(fieldCell) + 1;
            if (index < 1) return;
            indexMap[field] = index;
        });

        const currentEdu = window.__currentCVData?.education || [];
        const hasValue = (field) => {
            if (field === 'degree' || field === 'institution') return true;
            return currentEdu.some(item => {
                const val = field === 'institution' 
                    ? (item.institute || item.institution) 
                    : (field === 'marks' ? (item.marks || item.score || item.result || item.percentage || item.gpa) : item[field]);
                return !!(val && String(val).trim());
            });
        };

        const visibleEntries = Object.entries(indexMap)
            .filter(([field]) => (config[field]?.visible !== false) && hasValue(field))
            .map(([field, index]) => ({ field, index, width: config[field].width }));
        const totalWidth = visibleEntries.reduce((sum, entry) => sum + entry.width, 0) || 1;

        table.style.setProperty('table-layout', 'fixed', 'important');
        table.style.setProperty('width', '100%', 'important');

        Object.entries(indexMap).forEach(([field, index]) => {
            const isVisible = (config[field]?.visible !== false) && hasValue(field);
            const percent = isVisible ? `${((config[field].width / totalWidth) * 100).toFixed(2)}%` : '0%';

            table.querySelectorAll(`thead tr > *:nth-child(${index})`).forEach((th) => {
                th.style.display = isVisible ? '' : 'none';
                th.style.setProperty('width', percent, 'important');
                th.style.setProperty('max-width', percent, 'important');
            });

            const selectors = field === 'institution'
                ? '[data-field="institution"], [data-field="institute"]'
                : `[data-field="${field}"]`;

            table.querySelectorAll(`tbody tr`).forEach((tr) => {
                const fieldEl = tr.querySelector(selectors);
                if (!fieldEl) return;
                const cell = fieldEl.closest('td, th') || fieldEl;
                if (!cell) return;
                cell.style.display = isVisible ? '' : 'none';
                cell.style.setProperty('width', percent, 'important');
                cell.style.setProperty('max-width', percent, 'important');
                cell.style.setProperty('overflow-wrap', 'anywhere', 'important');
                cell.style.setProperty('word-break', 'break-word', 'important');
                cell.style.setProperty('white-space', 'normal', 'important');
            });
        });

        // Keep education header labels readable (avoid vertical letter stacking like "R e m a r k s")
        table.querySelectorAll('thead th').forEach((th) => {
            th.style.setProperty('overflow-wrap', 'normal', 'important');
            th.style.setProperty('word-break', 'normal', 'important');
            th.style.setProperty('white-space', 'nowrap', 'important');
        });
    });
}

function hasMeaningfulCellContent(cell) {
    if (!cell) return false;
    if (cell.querySelector('[data-list], [data-field], ul, ol, p, div, span, a')) return true;
    return !!cell.textContent.trim();
}

function getCellContentScore(cell) {
    if (!cell) return 0;
    let score = 0;
    if (cell.querySelector('[data-list], [data-field]')) score += 4;
    if (cell.querySelector('ul, ol, li, p, div, span, a')) score += 2;
    const textLen = (cell.textContent || '').replace(/\s+/g, ' ').trim().length;
    if (textLen > 0) score += Math.min(3, Math.ceil(textLen / 24));
    return score;
}

function renderSkillsContent(rawValue) {
    const raw = String(rawValue || '').trim();
    if (!raw) return '';

    // If user provided rich content already, preserve it (sanitized upstream)
    if (/<(ul|ol|li|p|br)\b/i.test(raw)) {
        return raw;
    }

    const normalized = raw.replace(/\r\n/g, '\n');
    const lineParts = normalized.split('\n').map(v => v.trim()).filter(Boolean);

    // Newline means explicit bullet-style input
    if (lineParts.length > 1) {
        return `<ul class="cv-skills-list">${lineParts.map(item => `<li>${escapeHTML(item)}</li>`).join('')}</ul>`;
    }

    // Comma-separated input: if many tokens, render bullets for better alignment
    const commaParts = normalized.split(',').map(v => v.trim()).filter(Boolean);
    if (commaParts.length >= 3) {
        return `<ul class="cv-skills-list">${commaParts.map(item => `<li>${escapeHTML(item)}</li>`).join('')}</ul>`;
    }

    // Fallback to plain text with spacing
    return `<span class="cv-skills-inline">${escapeHTML(raw)}</span>`;
}

function applyTemplateAccent(accent) {
    const color = normalizeHexColor(accent);
    const root = document.documentElement;
    if (!root) return;

    if (!color) {
        ['--blue-header', '--header-bg', '--accent-color', '--blue-deep', '--blue-text', '--section-bg', '--header-bg-dark', '--sub-header-bg', '--sub-bg', '--grey-bg', '--label-bg', '--blueshade-color', '--blue-shade', '--frame', '--navy', '--purple']
            .forEach(name => root.style.removeProperty(name));
        clearAccentInlineStyles();
        return;
    }

    const light = mixHex(color, '#FFFFFF', 0.82);
    const softer = mixHex(color, '#FFFFFF', 0.68);
    const deep = mixHex(color, '#000000', 0.18);

    root.style.setProperty('--blue-header', color);
    root.style.setProperty('--header-bg', color);
    root.style.setProperty('--accent-color', color);
    root.style.setProperty('--navy', color);
    root.style.setProperty('--purple', softer);
    root.style.setProperty('--frame', light);
    root.style.setProperty('--blue-deep', color);
    root.style.setProperty('--blue-text', color);
    root.style.setProperty('--header-bg-dark', color);
    root.style.setProperty('--section-bg', softer);
    root.style.setProperty('--sub-header-bg', light);
    root.style.setProperty('--sub-bg', light);
    root.style.setProperty('--grey-bg', light);
    root.style.setProperty('--label-bg', light);
    root.style.setProperty('--blueshade-color', light);
    root.style.setProperty('--blue-shade', softer);
    applyAccentInlineStyles(color, light, softer, deep);
}

function normalizeHexColor(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const withHash = raw.startsWith('#') ? raw : `#${raw}`;
    const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(withHash);
    if (shortMatch) {
        return `#${shortMatch[1].split('').map(ch => ch + ch).join('')}`.toUpperCase();
    }
    const fullMatch = /^#([0-9a-fA-F]{6})$/.exec(withHash);
    return fullMatch ? `#${fullMatch[1].toUpperCase()}` : '';
}

function mixHex(base, target, ratio) {
    const a = hexToRgb(base);
    const b = hexToRgb(target);
    if (!a || !b) return base;
    const t = Math.max(0, Math.min(1, Number(ratio) || 0));
    const r = Math.round(a.r + (b.r - a.r) * t);
    const g = Math.round(a.g + (b.g - a.g) * t);
    const bl = Math.round(a.b + (b.b - a.b) * t);
    return `#${[r, g, bl].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function hexToRgb(hex) {
    const normalized = normalizeHexColor(hex);
    if (!normalized) return null;
    return {
        r: parseInt(normalized.slice(1, 3), 16),
        g: parseInt(normalized.slice(3, 5), 16),
        b: parseInt(normalized.slice(5, 7), 16)
    };
}

function applyAccentInlineStyles(color, light, softer, deep) {
    setInlineStyles('.section-header, .section-header-2, .header-name-box', {
        backgroundColor: color,
        color: '#ffffff',
        borderColor: deep
    });
    setInlineStyles('.contact-bar, .work-company-row, .qual-table th, .extra-table td.category, .section-detail-table td.section-label, .role-col, .summary-box, .summary-content, .header-bg-lite, .project-title-row, .work-exp-header, .contact-container .contact-icon-item', {
        backgroundColor: light,
        borderColor: deep
    });
    setInlineStyles('.edu-institution', {
        color: color
    });
}

function clearAccentInlineStyles() {
    clearInlineStyles('.section-header, .section-header-2, .header-name-box', ['backgroundColor', 'color', 'borderColor']);
    clearInlineStyles('.contact-bar, .work-company-row, .qual-table th, .extra-table td.category, .section-detail-table td.section-label, .role-col, .summary-box, .summary-content, .header-bg-lite, .project-title-row, .work-exp-header, .contact-container .contact-icon-item', ['backgroundColor', 'borderColor']);
    clearInlineStyles('.edu-institution', ['color']);
}

function setInlineStyles(selector, styles) {
    document.querySelectorAll(selector).forEach(node => {
        Object.entries(styles).forEach(([key, value]) => {
            node.style[key] = value;
        });
    });
}

function clearInlineStyles(selector, keys) {
    document.querySelectorAll(selector).forEach(node => {
        keys.forEach(key => {
            node.style[key] = '';
        });
    });
}

const CV_FONT_CONFIGS = {
    'calibri': {
        name: 'Calibri',
        cssFamily: "Calibri, 'Segoe UI', Arial, sans-serif"
    },
    'cambria': {
        name: 'Cambria',
        cssFamily: "Cambria, Georgia, 'Times New Roman', serif"
    },
    'times': {
        name: 'Times New Roman',
        cssFamily: "'Times New Roman', Times, serif"
    },
    'times new roman': {
        name: 'Times New Roman',
        cssFamily: "'Times New Roman', Times, serif"
    },
    'georgia': {
        name: 'Georgia',
        cssFamily: "Georgia, 'Times New Roman', serif"
    },
    'garamond': {
        name: 'Garamond',
        cssFamily: "Garamond, 'EB Garamond', Georgia, serif",
        googleFont: 'EB+Garamond:wght@400;600;700'
    },
    'eb garamond': {
        name: 'Garamond',
        cssFamily: "Garamond, 'EB Garamond', Georgia, serif",
        googleFont: 'EB+Garamond:wght@400;600;700'
    },
    'arial': {
        name: 'Arial',
        cssFamily: "Arial, Helvetica, sans-serif"
    },
    'inter': {
        name: 'Inter',
        cssFamily: "'Inter', sans-serif",
        googleFont: 'Inter:wght@400;500;600;700'
    },
    'roboto': {
        name: 'Roboto',
        cssFamily: "'Roboto', sans-serif",
        googleFont: 'Roboto:wght@400;500;700'
    },
    'open sans': {
        name: 'Open Sans',
        cssFamily: "'Open Sans', sans-serif",
        googleFont: 'Open+Sans:wght@400;600;700'
    },
    'lato': {
        name: 'Lato',
        cssFamily: "'Lato', sans-serif",
        googleFont: 'Lato:wght@400;700'
    },
    'montserrat': {
        name: 'Montserrat',
        cssFamily: "'Montserrat', sans-serif",
        googleFont: 'Montserrat:wght@400;500;600;700'
    },
    'poppins': {
        name: 'Poppins',
        cssFamily: "'Poppins', sans-serif",
        googleFont: 'Poppins:wght@400;500;600;700'
    },
    'outfit': {
        name: 'Outfit',
        cssFamily: "'Outfit', sans-serif",
        googleFont: 'Outfit:wght@400;500;600;700'
    },
    'nunito': {
        name: 'Nunito',
        cssFamily: "'Nunito', sans-serif",
        googleFont: 'Nunito:wght@400;600;700'
    },
    'raleway': {
        name: 'Raleway',
        cssFamily: "'Raleway', sans-serif",
        googleFont: 'Raleway:wght@400;500;600;700'
    },
    'trebuchet': {
        name: 'Trebuchet MS',
        cssFamily: "'Trebuchet MS', 'Lucida Sans', sans-serif"
    },
    'trebuchet ms': {
        name: 'Trebuchet MS',
        cssFamily: "'Trebuchet MS', 'Lucida Sans', sans-serif"
    },
    'century gothic': {
        name: 'Century Gothic',
        cssFamily: "'Century Gothic', Arial, sans-serif"
    },
    'merriweather': {
        name: 'Merriweather',
        cssFamily: "'Merriweather', serif",
        googleFont: 'Merriweather:wght@400;700'
    },
    'playfair display': {
        name: 'Playfair Display',
        cssFamily: "'Playfair Display', Georgia, serif",
        googleFont: 'Playfair+Display:wght@400;600;700'
    },
    'lora': {
        name: 'Lora',
        cssFamily: "'Lora', Georgia, serif",
        googleFont: 'Lora:wght@400;500;600'
    },
    'libre baskerville': {
        name: 'Libre Baskerville',
        cssFamily: "'Libre Baskerville', Georgia, serif",
        googleFont: 'Libre+Baskerville:wght@400;700'
    },
    'pt serif': {
        name: 'PT Serif',
        cssFamily: "'PT Serif', Georgia, serif",
        googleFont: 'PT+Serif:wght@400;700'
    },
    'palatino': {
        name: 'Palatino',
        cssFamily: "'Palatino Linotype', 'Book Antiqua', Palatino, serif"
    },
    'cinzel': {
        name: 'Cinzel',
        cssFamily: "'Cinzel', Georgia, serif",
        googleFont: 'Cinzel:wght@400;600;700'
    }
};

function ensureGoogleFontLoaded(fontQuery) {
    if (!fontQuery) return;
    const linkId = 'cv-google-font-' + fontQuery.replace(/[^a-zA-Z0-9]/g, '-');
    if (document.getElementById(linkId)) return;
    const link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + fontQuery + '&display=swap';
    document.head.appendChild(link);
}

function applyTemplateFont(fontKey) {
    const key = String(fontKey || '').trim().toLowerCase();
    const root = document.documentElement;
    const page = document.getElementById('cv-page');
    let customStyle = document.getElementById('cv-custom-font-style');

    if (!key || key === 'default') {
        if (customStyle) customStyle.remove();
        if (page) page.style.removeProperty('font-family');
        ['--font-main', '--font-body', '--font-heading', '--font-serif', '--font-tahoma', '--font-treb', '--font-name']
            .forEach(name => root && root.style && root.style.removeProperty(name));
        return;
    }

    const config = CV_FONT_CONFIGS[key] || { cssFamily: fontKey };
    if (config.googleFont) {
        ensureGoogleFontLoaded(config.googleFont);
    }

    if (!customStyle) {
        customStyle = document.createElement('style');
        customStyle.id = 'cv-custom-font-style';
        document.head.appendChild(customStyle);
    }

    customStyle.textContent = `
        #cv-page, #cv-page *:not(.fa):not(.fas):not(.far):not(.fab):not([class*="icon"]):not(svg):not(path) {
            font-family: ${config.cssFamily} !important;
        }
    `;

    if (root && root.style) {
        ['--font-main', '--font-body', '--font-heading', '--font-serif', '--font-tahoma', '--font-treb', '--font-name']
            .forEach(name => root.style.setProperty(name, config.cssFamily));
    }

    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
        document.fonts.ready.then(() => {
            if (typeof window.shrinkContentToFit === 'function') window.shrinkContentToFit();
            if (typeof window.scaleToFit === 'function') window.scaleToFit();
        });
    }
}

function buildRenderedExperience(items) {
    const source = Array.isArray(items) ? items : [];
    const groups = [];

    const extractCategoryLines = (value) => {
        const tmp = document.createElement('div');
        tmp.innerHTML = String(value || '').replace(/<br\s*\/?>/gi, '\n');
        return (tmp.textContent || '')
            .replace(/\r/g, '')
            .split('\n')
            .map(line => line.trim())
            .filter(Boolean);
    };

    source.forEach((entry, index) => {
        const safeEntry = entry && typeof entry === 'object' ? entry : {};
        const mergeIntoPrevious = !!safeEntry.mergedWithPrevious && index > 0 && groups.length > 0;
        if (!mergeIntoPrevious) {
            groups.push([safeEntry]);
            return;
        }
        groups[groups.length - 1].push(safeEntry);
    });

    return groups.map(group => {
        const primary = group[0] || {};
        if (group.length === 1) {
            return {
                ...primary,
                titleMergedWithPrevious: !!primary.titleMergedWithPrevious
            };
        }

        const companyLines = group.map(item => {
            const company = item.company || '';
            const role = item.role || '';
            if (company && role) return `${company} - ${role}`;
            return company || role || '';
        }).filter(Boolean);

        const dateLines = group.map(item => item.dates || '').filter(Boolean);
        const mergedCategories = [];
        group.forEach(item => {
            extractCategoryLines(item.category).forEach(line => {
                if (!mergedCategories.includes(line)) mergedCategories.push(line);
            });
        });
        const mergedBullets = [];
        group.forEach(item => {
            const bullets = Array.isArray(item.bullets) ? item.bullets : [];
            bullets.forEach(bullet => {
                const normalized = String(bullet || '').trim();
                if (!normalized) return;
                if (!mergedBullets.includes(normalized)) mergedBullets.push(normalized);
            });
        });
        const mergedCategoryHTML = mergedCategories.join('<br>');

        return {
            ...primary,
            role: mergedCategoryHTML || '',
            company: companyLines.join('<br>'),
            dates: dateLines.join('<br>'),
            category: mergedCategoryHTML,
            bullets: mergedBullets,
            titleMergedWithPrevious: false
        };
    });
}

function applyExperienceTitleMergeDisplay(block, item) {
    if (!block) return;
    const hideTitle = !!item?.titleMergedWithPrevious;
    block.classList.toggle('experience-title-merged', hideTitle);

    const titleFields = [
        block.querySelector('[data-field="role"]'),
        block.querySelector('[data-field="company"]'),
        block.querySelector('[data-field="dates"]')
    ].filter(Boolean);

    titleFields.forEach(el => {
        el.style.display = hideTitle ? 'none' : '';
    });

    const wrapperSelectors = [
        '.work-exp-header',
        '.sub-header',
        '.sub-header-title',
        '.sub-header-date',
        '.item-main-title',
        '.item-date',
        '.exp-title',
        '.job-header',
        '.job-header-row',
        '.entry-header'
    ];

    wrapperSelectors.forEach(selector => {
        block.querySelectorAll(selector).forEach(el => {
            if (!hideTitle) {
                el.style.display = '';
                return;
            }
            const text = (el.textContent || '').replace(/[\s\|\-–—:\[\]\(\)]/g, '');
            el.style.display = text ? '' : 'none';
        });
    });
}

function applyExperienceTitleMergeDisplayV2(block, item) {
    if (!block) return;
    const hideTitle = !!item?.titleMergedWithPrevious;
    block.classList.toggle('experience-title-merged', hideTitle);

    const titleFields = ['role', 'company', 'dates']
        .map(field => block.querySelector(`[data-field="${field}"]`))
        .filter(Boolean);
    const wrappersToToggle = new Set();

    const addWrapper = (el) => {
        if (el && el !== block) wrappersToToggle.add(el);
    };

    titleFields.forEach(el => {
        el.style.display = hideTitle ? 'none' : '';
        addWrapper(el.closest('.work-exp-header'));
        addWrapper(el.closest('.work-exp-row'));
        addWrapper(el.closest('.sub-header'));
        addWrapper(el.closest('.sub-header-title'));
        addWrapper(el.closest('.sub-header-date'));
        addWrapper(el.closest('.item-main-title'));
        addWrapper(el.closest('.item-date'));
        addWrapper(el.closest('.exp-title'));
        addWrapper(el.closest('.sub-header-cell'));
        addWrapper(el.closest('.sub-header-row'));
        addWrapper(el.closest('.job-title-row'));
        addWrapper(el.closest('.job-header'));
        addWrapper(el.closest('.exp-header-details'));
        addWrapper(el.closest('.work-subheader'));
        addWrapper(el.closest('.work-box-header'));
        addWrapper(el.closest('.work-box-header-row'));
        addWrapper(el.closest('.subhead-bar'));
        addWrapper(el.closest('.exp-subhead-bar'));
        addWrapper(el.closest('.exp-role-row'));
        addWrapper(el.closest('.exp-header-row'));
        addWrapper(el.closest('.exp-subhead-top'));
        addWrapper(el.closest('.exp-company-title'));
        addWrapper(el.closest('.exp-role-title'));
        addWrapper(el.closest('.exp-titlebar'));
    });

    wrappersToToggle.forEach(el => {
        el.style.display = hideTitle ? 'none' : '';
        const row = el.closest('tr');
        if (row && row !== block && (row.querySelector('.sub-header-cell') || row.querySelector('.exp-titlebar') || row.classList.contains('sub-header-row'))) {
            row.style.display = hideTitle ? 'none' : '';
        }
    });

    block.querySelectorAll('.work-exp-content > div:first-child, .details-grid, .work-box-header + .work-table').forEach(el => {
        if (el.matches('.details-grid')) {
            el.style.borderTop = hideTitle ? 'none' : '';
            return;
        }
        if (el.matches('.work-box-header + .work-table')) {
            el.style.marginTop = hideTitle ? '0' : '';
            return;
        }
        if (!(el.textContent || '').trim()) {
            el.style.display = hideTitle ? 'none' : '';
        }
    });
}

// Helper: Update a list of items based on a template
function updateList(listId, dataArray, hasData, fillFn) {
    const listContainer = document.getElementById(listId);
    if (!listContainer) return;

    // Visibility Toggle Logic for the entire List Section
    // We look for the closest container (Table or Div) and its preceding Header
    let sectionContainer = listContainer.tagName === 'TBODY' ? listContainer.closest('table') : listContainer;
    // Special case for some templates where the list is inside a plain div
    if (sectionContainer.parentNode.classList.contains('section-container')) {
        sectionContainer = sectionContainer.parentNode;
    }

    toggleSectionElement(sectionContainer, hasData);

    if (!hasData) return; // Stop if hidden

    // Existing Logic to render items...
    if (!dataArray || !Array.isArray(dataArray)) return;

    // Find the template item (we mark it with class 'template' or use the first child)
    let template = listContainer.querySelector('.template');

    // If no explicit template class, try to use the first element as a template, 
    // but ensure we haven't already deleted everything.
    if (!template && listContainer.children.length > 0) {
        template = listContainer.children[0];
        template.classList.add('template');
    }

    if (!template) return; // Can't render without a blueprint

    // Make sure template is hidden
    template.style.display = 'none';

    // Remove all NON-template items
    Array.from(listContainer.children).forEach(child => {
        if (child !== template) {
            child.remove();
        }
    });

    // Generate new items
    dataArray.forEach(dataItem => {
        const clone = template.cloneNode(true);
        clone.classList.remove('template');
        clone.style.display = ''; // Reset display

        fillFn(clone, dataItem);
        listContainer.appendChild(clone);
    });
}

function applyEducationInstituteMerges(educationItems) {
    const listContainer = document.getElementById('education-list');
    if (!listContainer) return;

    const rows = Array.from(listContainer.children)
        .filter(row => row.tagName === 'TR' && !row.classList.contains('template'));
    if (rows.length !== educationItems.length) return; // row/data mismatch — leave table untouched

    const instituteCellOf = (row) => {
        const field = row.querySelector('[data-field="institution"], [data-field="institute"]');
        return field ? field.closest('td') : null;
    };

    for (let i = 0; i < rows.length; i++) {
        if (educationItems[i]?.mergedWithPrevious) continue; // handled as part of an earlier run

        // Count how many following rows merge into this one.
        let runEnd = i + 1;
        while (runEnd < rows.length && educationItems[runEnd]?.mergedWithPrevious) runEnd++;
        const span = runEnd - i;
        if (span < 2) continue;

        const anchorCell = instituteCellOf(rows[i]);
        if (!anchorCell) continue; // template doesn't use a table cell for institute — skip

        anchorCell.setAttribute('rowspan', String(span));
        anchorCell.style.verticalAlign = 'middle';

        for (let j = i + 1; j < runEnd; j++) {
            instituteCellOf(rows[j])?.remove();
        }
        i = runEnd - 1;
    }
    const tableSettings = window.__currentCVData?.tableSettings || {};
    applyEducationTableFormat(tableSettings?.education?.columns || {});
}

function renderSimpleList(items, selector) {
    const container = document.querySelector(selector);
    if (!container) return;

    const normalizedItems = (Array.isArray(items) ? items : [])
        .map(item => String(item || '').trim())
        .filter(Boolean);
    const hasItems = normalizedItems.length > 0;
    toggleSectionElement(container, hasItems);

    container.innerHTML = hasItems
        ? normalizedItems.map(item => `<li>${item}</li>`).join('')
        : '';
}

// Helper: Toggle visibility of a section based on content presence
function toggleSectionByContent(selector, isVisible) {
    const el = document.querySelector(selector);
    if (!el) return;

    // Walk up to find the main container for this field
    // Usually a p, div, or li
    let container = el;
    // If it's a specific field inside a larger block, we might want to hide the block? 
    // For Summary/Skills, usually the field IS the block or direct child.

    // Find associated Header
    toggleSectionElement(container, isVisible);
}

// Core toggler that finds headers and hides entire sections
function toggleSectionElement(element, isVisible) {
    if (!element) return;

    const sortableWrapper = element.closest('.sortable-section[data-section-id]');
    if (sortableWrapper) {
        if (sortableWrapper.classList.contains('footer-col')) {
            sortableWrapper.style.display = isVisible ? '' : 'none';
            const footerGrid = sortableWrapper.closest('.footer-grid');
            if (footerGrid) rebuildFooterGrid(footerGrid);
        } else {
            sortableWrapper.style.display = isVisible ? '' : 'none';
        }
        return;
    }

    // 1. Toggle the element itself
    element.style.display = isVisible ? '' : 'none';

    // 2. Find the appropriate container to hide
    // Walk up the DOM to find a proper section container
    let containerToHide = element;
    let headerToHide = null;

    // GUARD: If element is inside a footer-col (CV-11 grid layout),
    // only hide the footer-col at most — never walk higher.
    // This prevents hiding .footer-grid or .content-padding when a single
    // grid column's content is empty.
    const footerCol = element.closest('.footer-col');
    if (footerCol) {
        containerToHide = footerCol;
        containerToHide.style.display = isVisible ? '' : 'none';
        
        // Dynamically rebuild the grid based on which columns are visible
        const footerGrid = footerCol.closest('.footer-grid');
        if (footerGrid) {
            rebuildFooterGrid(footerGrid);
        }
        return;
    }

    // Check if element is inside a content-block div (CV-5)
    const contentBlock = element.closest('.content-block');
    if (contentBlock) {
        containerToHide = contentBlock;
    }

    // Check if element is inside a section-content div (CV-7)
    const sectionContent = element.closest('.section-content');
    if (sectionContent) {
        containerToHide = sectionContent;
    }

    // Check if element is inside a content-padding div (CV-6)
    // BUT only if it's ALSO inside a section-container — otherwise this
    // would match the outermost content wrapper and hide everything.
    const contentPadding = element.closest('.content-padding');
    if (contentPadding) {
        // Only use content-padding as containerToHide if the element is
        // directly a child of it (CV-6 pattern) and not nested inside
        // other structural elements like grids or tables.
        const hasSpecificWrapper = element.closest('.section-container, .section, .footer-grid');
        if (!hasSpecificWrapper) {
            containerToHide = contentPadding;
        }
    }

    // Check if element is inside a section-container (CV-6)
    // These wrap both the title and content
    const sectionContainer = element.closest('.section-container');
    if (sectionContainer) {
        containerToHide = sectionContainer;
        // The section-title is inside, so we need to find it
        headerToHide = sectionContainer.querySelector('.section-title');
    }
    
    // Check if element is inside a .section wrapper (CV-8, CV-9)
    // These wrap both the section-header and content
    const sectionWrapper = element.closest('.section');
    if (sectionWrapper) {
        containerToHide = sectionWrapper;
        // The section-header or section-header-2 is inside
        headerToHide = sectionWrapper.querySelector('.section-header, .section-header-2');
    }

    // Check if element is inside a generic styled div wrapper (CV4 pattern)
    // These are divs with inline styles like border, padding that wrap the content
    let parent = element.parentElement;
    if (parent && parent.tagName === 'DIV' && 
        !containerToHide.classList.contains('section-container') &&
        parent.id !== 'cv-page' && 
        !parent.classList.contains('cv-page') &&
        !parent.classList.contains('resume-container') &&
        !parent.classList.contains('main-container') &&
        !parent.classList.contains('page') &&
        !parent.classList.contains('content-block') &&
        !parent.classList.contains('section-content') &&
        !parent.classList.contains('content-padding') &&
        !parent.classList.contains('footer-grid') &&
        !parent.classList.contains('footer-col') &&
        parent.getAttribute('style')) {
        containerToHide = parent;
    }

    // Check if element is inside a table cell
    const parentTd = element.closest('td');
    if (parentTd) {
        const parentTr = parentTd.closest('tr');
        const parentTable = parentTd.closest('table');
        
        if (parentTr && parentTable) {
            // Always set the row visibility first
            parentTr.style.display = isVisible ? '' : 'none';
            
            // If we're SHOWING content, make sure the table and header are also visible
            if (isVisible) {
                parentTable.style.display = '';
                
                // Also find and show the section header
                let tableHeader = parentTable.previousElementSibling;
                let searchCount = 5;
                while (tableHeader && searchCount > 0) {
                    if (
                        tableHeader.classList.contains('section-header') ||
                        tableHeader.classList.contains('section-header-container') ||
                        tableHeader.classList.contains('section-title') ||
                        tableHeader.tagName === 'H2' ||
                        tableHeader.tagName === 'H3'
                    ) {
                        tableHeader.style.display = '';
                        break;
                    }
                    tableHeader = tableHeader.previousElementSibling;
                    searchCount--;
                }
                return;
            }
            
            // If we're HIDING, check if all rows in the table are now hidden
            const tbody = parentTable.querySelector('tbody') || parentTable;
            const allRows = Array.from(tbody.querySelectorAll('tr'));
            const visibleRows = allRows.filter(tr => 
                tr.style.display !== 'none' && !tr.classList.contains('template')
            );
            
            // If no visible rows remain, hide the table and its header
            if (visibleRows.length === 0) {
                containerToHide = parentTable;
            } else {
                // There are still visible rows, don't hide table or header
                return;
            }
        }
    }

    // 3. Find and hide the associated header
    // Walk up to find the container that has a section-header sibling
    let current = containerToHide;
    let searchLimit = 10;
    
    while (current && searchLimit > 0) {
        // Check previous siblings for a header
        let sibling = current.previousElementSibling;
        let siblingLimit = 5;
        
        while (sibling && siblingLimit > 0) {
            if (
                sibling.classList.contains('section-header') ||
                sibling.classList.contains('section-header-2') ||
                sibling.classList.contains('section-header-container') ||
                sibling.classList.contains('section-title') ||
                sibling.classList.contains('gray-bar') ||
                sibling.tagName === 'H2' ||
                sibling.tagName === 'H3'
            ) {
                headerToHide = sibling;
                break;
            }
            sibling = sibling.previousElementSibling;
            siblingLimit--;
        }
        
        if (headerToHide) break;
        
        // Move up to parent, but stop at known CV page containers
        if (current.id === 'cv-page' || 
            current.id === 'zoom-wrapper' ||
            current.classList.contains('cv-page') || 
            current.classList.contains('resume-container') ||
            current.classList.contains('main-container') ||
            current.classList.contains('content-padding') ||
            current.classList.contains('footer-grid') ||
            current.classList.contains('page') ||
            current.tagName === 'BODY') {
            break;
        }
        current = current.parentElement;
        searchLimit--;
    }

    // 4. Apply visibility to container and header
    if (containerToHide && containerToHide !== element) {
        containerToHide.style.display = isVisible ? '' : 'none';
    }
    
    if (headerToHide) {
        headerToHide.style.display = isVisible ? '' : 'none';
        
        // Also check if there's a section-header before the gray-bar/section-title
        // This handles CV-7's pattern: section-header → gray-bar → section-content
        if (headerToHide.classList.contains('gray-bar')) {
            const mainHeader = headerToHide.previousElementSibling;
            if (mainHeader && mainHeader.classList.contains('section-header')) {
                mainHeader.style.display = isVisible ? '' : 'none';
            }
        }
    }
}

/**
 * Rebuilds the footer-grid layout dynamically based on which footer-col
 * children are visible. Hides/shows vertical-border dividers and sets
 * a new grid-template-columns so visible columns share space equally.
 */
function rebuildFooterGrid(grid) {
    const children = Array.from(grid.children);

    // First pass: determine which footer-cols are visible
    const visibleCols = [];
    children.forEach(child => {
        if (child.classList.contains('footer-col')) {
            if (child.style.display !== 'none') {
                visibleCols.push(child);
            }
        }
    });

    // Second pass: hide all vertical borders, then selectively show
    children.forEach(child => {
        if (child.classList.contains('vertical-border')) {
            child.style.display = 'none';
        }
    });

    // Show borders only BETWEEN two visible footer-cols
    for (let i = 0; i < visibleCols.length - 1; i++) {
        // Walk from one visible col to the next, showing the first border found
        let el = visibleCols[i].nextElementSibling;
        while (el && el !== visibleCols[i + 1]) {
            if (el.classList.contains('vertical-border')) {
                el.style.display = '';
                break;
            }
            el = el.nextElementSibling;
        }
    }

    // Build new grid-template-columns for only visible items
    const cols = [];
    children.forEach(child => {
        if (child.style.display === 'none') return;
        if (child.classList.contains('footer-col')) {
            cols.push('minmax(0, 1fr)');
        } else if (child.classList.contains('vertical-border')) {
            cols.push('auto');
        }
    });

    if (cols.length > 0) {
        grid.style.gridTemplateColumns = cols.join(' ');
        grid.style.display = '';
    } else {
        // All columns hidden — hide the entire grid
        grid.style.display = 'none';
    }
}

function getPageContainer() {
    return document.getElementById('cv-page') || document.querySelector('.cv-page') || document.querySelector('.resume-container');
}

function getSectionAppendHost() {
    const page = getPageContainer();
    if (!page) return null;

    // Template-level override: lets split layouts (e.g. 2-column resumes)
    // force injected/custom sections into a specific column container.
    const explicitHost = page.querySelector('[data-section-append-host]');
    if (explicitHost) return explicitHost;

    const directMainContainer = Array.from(page.children).find(child => child.classList && child.classList.contains('main-container'));
    if (directMainContainer) return directMainContainer;

    const directContentPadding = Array.from(page.children).find(child => child.classList && child.classList.contains('content-padding'));
    if (directContentPadding) return directContentPadding;

    const directInnerContent = Array.from(page.children).find(child => child.classList && child.classList.contains('inner-content'));
    if (directInnerContent) return directInnerContent;

    return page;
}

function ensureRichTextGuards() {
    if (document.getElementById('cv-richtext-guard-style')) return;
    const style = document.createElement('style');
    style.id = 'cv-richtext-guard-style';
    style.textContent = `
        [data-field="summary"] {
            max-width: 100%;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        [data-field="summary"] p,
        [data-field="summary"] ul,
        [data-field="summary"] ol {
            margin: 0.25em 0;
            max-width: 100%;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        [data-field="summary"] ul,
        [data-field="summary"] ol {
            padding-left: 1.2em;
            margin-left: 0.2em;
        }
        [data-field="summary"] li {
            margin: 0.15em 0;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        [data-field="skills"] {
            max-width: 100%;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        [data-field="skills"] .cv-skills-list,
        [data-field="skills"] ul,
        [data-field="skills"] ol {
            margin: 0.2em 0;
            padding-left: 1.15em;
            margin-left: 0.25em;
            max-width: 100%;
        }
        [data-field="skills"] li {
            margin: 0.12em 0;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        [data-field="skills"] .cv-skills-inline {
            display: inline-block;
            padding-left: 0.35em;
        }
        /* Global rich text guard: keep nested ul/ol stable in preview + print */
        [data-field] ul,
        [data-field] ol,
        [data-list] li ul,
        [data-list] li ol {
            list-style-position: outside;
            padding-left: 1.2em;
            margin: 0.2em 0 0.2em 0.2em;
            max-width: 100%;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        [data-field] li,
        [data-list] li li {
            margin: 0.12em 0;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        .sortable-section table {
            width: 100%;
            max-width: 100%;
            table-layout: auto;
        }
        .sortable-section td,
        .sortable-section th {
            max-width: 100%;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        .sortable-section[data-section-id="experience"] [data-field="company"],
        .sortable-section[data-section-id="experience"] [data-field="dates"],
        .sortable-section[data-section-id="experience"] .entry-title,
        .sortable-section[data-section-id="experience"] .entry-location,
        .sortable-section[data-section-id="experience"] .entry-dates {
            white-space: normal !important;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        .contact-icon-item {
            display: inline-flex;
            align-items: center;
            gap: 0.28em;
            vertical-align: middle;
            line-height: 1.25;
            max-width: 100%;
        }
        .contact-icon-glyph {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 1.15em;
            min-width: 1.15em;
            height: 1.15em;
            flex: 0 0 1.15em;
            color: currentColor;
            opacity: 0.9;
        }
        .contact-icon-glyph svg {
            display: block;
            width: 100%;
            height: 100%;
        }
        .contact-icon-glyph-linkedin {
            width: 1.2em;
            min-width: 1.2em;
            height: 1.2em;
            flex-basis: 1.2em;
            margin-bottom: 0.20em;
        }
        .contact-icon-text {
            display: inline-flex;
            align-items: center;
            min-width: 0;
            overflow-wrap: anywhere;
            word-break: break-word;
        }
        .contact-value .contact-icon-item {
            display: flex;
            align-items: center;
        }
    `;
    document.head.appendChild(style);
}

function formatPhoneNumber(phone) {
    if (!phone) return '';
    const trimmed = phone.trim();
    const digits = trimmed.replace(/[^\d]/g, '');
    if (digits.length === 10 && !trimmed.startsWith('+') && !trimmed.startsWith('0')) {
        return '+91 ' + trimmed;
    }
    return trimmed;
}

function isRealPhone(phone) {
    if (!phone) return false;
    const trimmed = phone.trim();
    if (trimmed === '' || trimmed === '+91' || trimmed === '+91 ') return false;
    const digits = trimmed.replace(/[^\d]/g, '');
    return digits.length > 2;
}

function renderContactWithIcons(personal) {
    const phone = formatPhoneNumber(personal.phone || '');
    const email = (personal.email || '').trim();
    const linkedin = (personal.linkedin || '').trim();
    const location = (personal.location || '').trim();
    const socialLinks = Array.isArray(personal.socialLinks) ? personal.socialLinks : [];

    const iconStyle = 'display:inline-flex;align-items:center;justify-content:center;width:1em;height:1em;vertical-align:-0.12em;margin-right:0.28em;color:currentColor;opacity:0.9;';
    const sep = '<span class="contact-sep" style="margin:0 0.4em;opacity:0.65;">|</span>';
    const items = [];

    const contactLinkStyle = 'color:inherit;text-decoration:none;border-bottom:none;padding-bottom:0;';

    if (isRealPhone(phone)) {
        const tel = phone.replace(/[^\d+]/g, '');
        items.push(`
            <span class="contact-icon-item" style="display:inline-flex;align-items:center;">
                <span style="${iconStyle}">
                    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.11 4.18 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.62 2.62a2 2 0 0 1-.45 2.11L8 9.91a16 16 0 0 0 6.09 6.09l1.46-1.27a2 2 0 0 1 2.11-.45c.84.29 1.72.5 2.62.62A2 2 0 0 1 22 16.92z"></path>
                    </svg>
                </span>
                <a href="tel:${escapeAttr(tel)}" style="${contactLinkStyle}">${escapeHTML(phone)}</a>
            </span>
        `);
    }

    if (email) {
        items.push(`
            <span class="contact-icon-item" style="display:inline-flex;align-items:center;">
                <span style="${iconStyle}">
                    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"></path>
                        <path d="m22 6-10 7L2 6"></path>
                    </svg>
                </span>
                <a href="mailto:${escapeAttr(email)}" style="${contactLinkStyle}">${escapeHTML(email)}</a>
            </span>
        `);
    }

    if (linkedin) {
        let href = linkedin;
        if (!/^https?:\/\//i.test(href)) href = 'https://' + href;
        items.push(`
            <span class="contact-icon-item" style="display:inline-flex;align-items:center;">
                <span class="contact-icon-glyph contact-icon-glyph-linkedin">
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM8.34 18H5.96V10.35h2.38V18zM7.15 9.31A1.38 1.38 0 1 1 7.15 6.55a1.38 1.38 0 0 1 0 2.76zM18.04 18h-2.38v-3.72c0-.89-.02-2.03-1.24-2.03-1.24 0-1.43.97-1.43 1.97V18h-2.38V10.35h2.28v1.05h.03c.32-.6 1.09-1.24 2.25-1.24 2.41 0 2.87 1.59 2.87 3.66V18z"></path>
                    </svg>
                </span>
                <a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" style="${contactLinkStyle}">${escapeHTML(linkedin)}</a>
            </span>
        `);
    }

    if (location) {
        items.push(`
            <span class="contact-icon-item" style="display:inline-flex;align-items:center;">
                <span style="${iconStyle}">
                    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <path d="M21 10c0 6-9 12-9 12s-9-6-9-12a9 9 0 1 1 18 0z"></path>
                        <circle cx="12" cy="10" r="3"></circle>
                    </svg>
                </span>
                <span>${escapeHTML(location)}</span>
            </span>
        `);
    }

    socialLinks.forEach(link => {
        const rawUrl = (link && link.url ? String(link.url) : '').trim();
        if (!rawUrl) return;
        const href = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        const label = (link && link.label ? String(link.label).trim() : '') || rawUrl;
        items.push(`
            <span class="contact-icon-item" style="display:inline-flex;align-items:center;">
                <a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" style="${contactLinkStyle}">${escapeHTML(label)}</a>
            </span>
        `);
    });

    const rawContact = stripTags(personal.contact || '');
    const extras = rawContact
        .split('|')
        .map(part => part.trim())
        .filter(Boolean)
        // Structured fields (phone/email/linkedin) are authoritative.
        // Avoid rendering these again from legacy/free-text contact input.
        .filter(part => !isPhoneLike(part) && !isEmailLike(part) && !isLinkedInLike(part))
        .filter(part => {
            const low = part.toLowerCase();
            const checks = [phone, email, linkedin, location, ...socialLinks.map(l => (l && l.url) || ''), ...socialLinks.map(l => (l && l.label) || '')]
                .filter(Boolean)
                .map(v => v.toLowerCase());
            return !checks.some(v => low.includes(v) || v.includes(low));
        });

    extras.forEach(extra => {
        items.push(`<span class="contact-icon-item" style="display:inline-flex;align-items:center;">${linkifyContactText(extra)}</span>`);
    });

    const contactNodes = document.querySelectorAll('[data-field="contact"]');
    contactNodes.forEach(el => {
        el.innerHTML = items.length ? items.join(sep) : '';
    });

    renderStandaloneContactField('phone', isRealPhone(phone) ? `
        <span class="contact-icon-item">
            <span class="contact-icon-glyph">
                <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.11 4.18 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.62 2.62a2 2 0 0 1-.45 2.11L8 9.91a16 16 0 0 0 6.09 6.09l1.46-1.27a2 2 0 0 1 2.11-.45c.84.29 1.72.5 2.62.62A2 2 0 0 1 22 16.92z"></path>
                </svg>
            </span>
            <a class="contact-icon-text" href="tel:${escapeAttr(phone.replace(/[^\d+]/g, ''))}" style="${contactLinkStyle}">${escapeHTML(phone)}</a>
        </span>
    ` : '');
    renderStandaloneContactField('email', email ? `
        <span class="contact-icon-item">
            <span class="contact-icon-glyph">
                <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"></path>
                    <path d="m22 6-10 7L2 6"></path>
                </svg>
            </span>
            <a class="contact-icon-text" href="mailto:${escapeAttr(email)}" style="${contactLinkStyle}">${escapeHTML(email)}</a>
        </span>
    ` : '');
    renderStandaloneContactField('linkedin', linkedin ? `
        <span class="contact-icon-item">
            <span class="contact-icon-glyph contact-icon-glyph-linkedin">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM8.34 18H5.96V10.35h2.38V18zM7.15 9.31A1.38 1.38 0 1 1 7.15 6.55a1.38 1.38 0 0 1 0 2.76zM18.04 18h-2.38v-3.72c0-.89-.02-2.03-1.24-2.03-1.24 0-1.43.97-1.43 1.97V18h-2.38V10.35h2.28v1.05h.03c.32-.6 1.09-1.24 2.25-1.24 2.41 0 2.87 1.59 2.87 3.66V18z"></path>
                </svg>
            </span>
            <a class="contact-icon-text" href="${escapeAttr(/^https?:\/\//i.test(linkedin) ? linkedin : 'https://' + linkedin)}" target="_blank" rel="noopener noreferrer" style="${contactLinkStyle}">${escapeHTML(linkedin)}</a>
        </span>
    ` : '');
    renderStandaloneContactField('location', location ? `
        <span class="contact-icon-item">
            <span class="contact-icon-glyph">
                <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                    <path d="M21 10c0 6-9 12-9 12s-9-6-9-12a9 9 0 1 1 18 0z"></path>
                    <circle cx="12" cy="10" r="3"></circle>
                </svg>
            </span>
            <span class="contact-icon-text">${escapeHTML(location)}</span>
        </span>
    ` : '');
}

function renderStandaloneContactField(fieldName, html) {
    document.querySelectorAll(`.contact-value[data-field="${fieldName}"]`).forEach(el => {
        el.innerHTML = html || '';
    });
}

function escapeHTML(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
    return escapeHTML(value);
}

function stripTags(value) {
    return String(value || '').replace(/<[^>]*>/g, ' ');
}

function isEmailLike(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function isPhoneLike(value) {
    const compact = String(value || '').trim().replace(/[^\d+]/g, '');
    return /^\+?\d{8,15}$/.test(compact);
}

function isLinkedInLike(value) {
    return /(^|:\/\/|www\.)linkedin\.com/i.test(String(value || '').trim());
}

function linkifyContactText(value) {
    const text = String(value || '').trim();
    if (!text) return '';

    // URL
    if (/^(https?:\/\/|www\.)/i.test(text) || /^(linkedin\.com|github\.com|x\.com|twitter\.com|medium\.com|behance\.net|dribbble\.com)/i.test(text)) {
        const href = /^https?:\/\//i.test(text) ? text : `https://${text}`;
        return `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;text-decoration:none;border-bottom:1px solid rgba(37,99,235,0.45);padding-bottom:1px;font-weight:500;">${escapeHTML(text)}</a>`;
    }

    // Email
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
        return `<a href="mailto:${escapeAttr(text)}" style="color:#2563eb;text-decoration:none;border-bottom:1px solid rgba(37,99,235,0.45);padding-bottom:1px;font-weight:500;">${escapeHTML(text)}</a>`;
    }

    // Phone-like value
    const compact = text.replace(/[^\d+]/g, '');
    if (/^\+?\d{8,15}$/.test(compact)) {
        return `<a href="tel:${escapeAttr(compact)}" style="color:#2563eb;text-decoration:none;border-bottom:1px solid rgba(37,99,235,0.45);padding-bottom:1px;font-weight:500;">${escapeHTML(text)}</a>`;
    }

    return escapeHTML(text);
}

function getTemplateHeaderClass() {
    const page = getPageContainer();
    if (!page) return 'section-header';
    const header = page.querySelector('.section-header, .section-header-2, .section-title');
    if (!header) return 'section-header';
    if (header.classList.contains('section-header-2')) return 'section-header-2';
    if (header.classList.contains('section-title')) return 'section-title';
    return 'section-header';
}

function isClassicBlueTemplate() {
    // Match classic-blue.html only — NOT classic.html (which is a separate template
    // that uses the standard per-section grouping, not the forced classic-blue detail group).
    return /(^|\/)classic-blue\.html$/i.test(String(window.location.pathname || ''));
}

function isClassicBlueDetailSectionKey(key) {
    return ['achievements', 'certifications', 'leadership', 'interests'].includes(String(key || '').toLowerCase());
}

function buildClassicBlueDetailSection(title, listAttr) {
    const safeTitle = escapeHTML(title || 'Custom Section');
    return `
        <table class="extra-table section-detail-table">
            <tbody>
                <tr>
                    <td class="section-label">${safeTitle}</td>
                    <td class="section-content">
                        <ul class="bullet-list" data-list="${escapeAttr(listAttr)}"></ul>
                    </td>
                </tr>
            </tbody>
        </table>
    `;
}

function toReadableSectionLabel(text) {
    const raw = String(text || '').trim();
    if (!raw) return 'Custom Section';
    const compact = raw.replace(/\s+/g, ' ').trim();
    if (compact === compact.toUpperCase()) {
        return compact.toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase());
    }
    return compact;
}

function getSectionHeaderElement(section) {
    return section?.querySelector('.section-header, .section-header-2, .section-title, .gray-bar, h2, h3, .banner-row td, tr.banner-row td') || null;
}

function getClassicBlueSectionLabel(section, fallbackTitle) {
    const explicit = section?.getAttribute('data-section-label');
    if (explicit) return explicit;
    const header = getSectionHeaderElement(section);
    const headerText = header?.textContent || '';
    return toReadableSectionLabel(headerText || fallbackTitle);
}

function buildClassicBlueGroupHeader(labels) {
    const cleaned = Array.from(new Set((labels || []).map(label => String(label || '').trim()).filter(Boolean)));
    if (cleaned.length === 0) return 'ADDITIONAL INFORMATION';
    if (cleaned.length === 1) return cleaned[0].toUpperCase();
    if (cleaned.length === 2) return `${cleaned[0]} & ${cleaned[1]}`.toUpperCase();
    return `${cleaned.slice(0, -1).join(', ')} & ${cleaned[cleaned.length - 1]}`.toUpperCase();
}

const GROUPABLE_SECTION_DEFAULT_LABELS = {
    certifications: 'Certifications',
    interests: 'Interests',
    skills: 'Skills',
    achievements: 'Highlights',
    leadership: 'Positions of Responsibility'
};
const GROUPABLE_SECTIONS = Object.keys(GROUPABLE_SECTION_DEFAULT_LABELS);

/**
 * Lets the user merge Certifications/Achievements/Leadership/Interests/Skills sections so
 * they share one heading (mirroring Classic Blue's built-in grouping) instead of each getting
 * its own banner. Driven by cvData.sectionGroups: { [sectionId]: true } means "grouped with
 * whatever groupable section precedes it in the current section order." Reuses the anchor
 * section's own real header element rather than inventing a new one, so the merged heading
 * automatically matches each template's visual style.
 */
function getHeaderToggleTarget(header) {
    // Headers embedded in a table row (colspan banner) must hide the whole <tr>,
    // otherwise an empty row remains. Div-based headers toggle directly.
    return header.closest('tr') || header;
}


function templateSupportsSectionGrouping() {
    if (!document.querySelector('body[data-section-grouping]')) return false;
    if (isClassicBlueTemplate()) return true;
    return GROUPABLE_SECTIONS.some(id => {
        const section = document.querySelector(`.sortable-section[data-section-id="${id}"]`);
        return !!(section && section.querySelector('.section-label'));
    });
}

// Returns true when this template supports grouping (so the editor can show/hide the toggle).
function normalizeSectionGrouping(sectionGroups, sectionLabels) {
    if (!templateSupportsSectionGrouping()) return false;

    const groups = sectionGroups || {};
    const labels = sectionLabels || {};
    // Custom sections have no static default label, so fall back to their own left-label cell
    // (populated by setSectionBodyLabel from the user's section title).
    const labelFor = (member) => {
        const custom = labels[member.id]?.text;
        if (custom && String(custom).trim()) return String(custom).trim();
        if (GROUPABLE_SECTION_DEFAULT_LABELS[member.id]) return GROUPABLE_SECTION_DEFAULT_LABELS[member.id];
        const labelCell = member.section.querySelector('.section-label');
        return toReadableSectionLabel(labelCell?.textContent || 'Custom Section');
    };

    const orderedSections = Array.from(document.querySelectorAll('.sortable-section[data-section-id]'))
        .filter(section => GROUPABLE_SECTIONS.includes(section.getAttribute('data-section-id'))
            || section.hasAttribute('data-custom-section-root'));

    let anchor = null;
    let anchorMembers = [];

    const flushAnchorHeader = () => {
        if (anchor && anchorMembers.length > 1) {
            const header = getSectionHeaderElement(anchor);
            if (header) header.textContent = buildClassicBlueGroupHeader(anchorMembers.map(labelFor));
        }
    };

    orderedSections.forEach(section => {
        const id = section.getAttribute('data-section-id');
        if (section.style.display === 'none') return; // empty sections don't join the chain

        section.classList.remove('section-grouped-continuation');
        const header = getSectionHeaderElement(section);
        if (header) getHeaderToggleTarget(header).style.display = '';

        const grouped = !!groups[id] && !!anchor;
        if (!grouped) {
            flushAnchorHeader();
            anchor = section;
            anchorMembers = [{ section, id }];
            return;
        }

        section.classList.add('section-grouped-continuation');
        if (header) getHeaderToggleTarget(header).style.display = 'none';
        anchorMembers.push({ section, id });
    });
    flushAnchorHeader();
    return true;
}

function hasMeaningfulRenderedContent(node) {
    if (!node) return false;
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) return true;
    return !!node.querySelector('li, p, div, span, a, br, ul, ol');
}

function normalizeClassicBlueDetailSections() {
    if (!isClassicBlueTemplate()) return;

    const detailDefs = [
        { key: 'certifications', label: 'Certifications' },
        { key: 'achievements', label: 'Achievements' },
        { key: 'leadership', label: 'Leadership' },
        { key: 'interests', label: 'Interests' },
        { key: 'skills', label: 'Skills' }
    ];
    const labelMap = new Map(detailDefs.map(def => [def.key, def.label]));

    const orderedSourceSections = Array.from(document.querySelectorAll('.sortable-section'))
        .filter(section => {
            if (section.classList.contains('classic-blue-detail-group')) return false;
            const sectionId = section.getAttribute('data-section-id') || '';
            return labelMap.has(sectionId) || section.hasAttribute('data-custom-section-root');
        });

    const anchorSection = orderedSourceSections[0] || null;
    if (!anchorSection) return;

    let group = document.querySelector('.sortable-section.classic-blue-detail-group');
    if (!group) {
        group = document.createElement('div');
        group.className = 'sortable-section classic-blue-detail-group';
        group.setAttribute('data-section-id', 'classic-blue-detail-group');

        const header = document.createElement('div');
        header.className = 'section-header';
        header.textContent = 'ADDITIONAL INFORMATION';
        group.appendChild(header);

        const table = document.createElement('table');
        table.className = 'extra-table section-detail-table';
        table.setAttribute('data-preserve-label-columns', '');

        const tbody = document.createElement('tbody');
        table.appendChild(tbody);
        group.appendChild(table);
    }

    anchorSection.parentElement?.insertBefore(group, anchorSection);
    const tbody = group.querySelector('tbody');
    if (!tbody) return;

    const orderedRows = [];
    const getExistingRow = (key) => group.querySelector(`tr[data-detail-source="${key}"]`);

    const ensureRow = (key, label, bodyType) => {
        let row = getExistingRow(key);
        if (!row) {
            const holder = document.createElement('tbody');
            holder.innerHTML = bodyType === 'skills'
                ? `
                    <tr data-detail-source="${escapeAttr(key)}">
                        <td class="section-label">${escapeHTML(label)}</td>
                        <td class="section-content">
                            <div data-field="skills"></div>
                        </td>
                    </tr>
                `
                : `
                    <tr data-detail-source="${escapeAttr(key)}">
                        <td class="section-label">${escapeHTML(label)}</td>
                        <td class="section-content">
                            <ul class="bullet-list" data-list="${escapeAttr(key)}"></ul>
                        </td>
                    </tr>
                `;
            row = holder.querySelector('tr');
        }
        const labelCell = row.querySelector('.section-label');
        if (labelCell) labelCell.textContent = label;
        return row;
    };

    orderedSourceSections.forEach((section, index) => {
        const customRoot = section.getAttribute('data-custom-section-root');
        const key = customRoot ? `custom-${customRoot || index}` : (section.getAttribute('data-section-id') || '');
        const label = customRoot
            ? getClassicBlueSectionLabel(section, 'Custom Section')
            : getClassicBlueSectionLabel(section, labelMap.get(key) || 'Section');
        const row = ensureRow(key, label, !customRoot && key === 'skills' ? 'skills' : 'list');
        let sourceHasContent = false;

        if (!customRoot && key === 'skills') {
            const sourceField = section.querySelector('[data-field="skills"]');
            const targetField = row.querySelector('[data-field="skills"]');
            if (sourceField && targetField && sourceField !== targetField && sourceField.innerHTML.trim()) {
                targetField.innerHTML = sourceField.innerHTML;
            }
            sourceHasContent = hasMeaningfulRenderedContent(sourceField) || hasMeaningfulRenderedContent(targetField);
        } else {
            const sourceList = customRoot
                ? section.querySelector('[data-list="custom-items"]')
                : section.querySelector(`[data-list="${key}"]`);
            const targetList = row.querySelector(`[data-list="${key}"]`);
            if (sourceList && targetList && sourceList !== targetList && sourceList.innerHTML.trim()) {
                targetList.innerHTML = sourceList.innerHTML;
            }
            sourceHasContent = hasMeaningfulRenderedContent(sourceList) || hasMeaningfulRenderedContent(targetList);
        }
        row.style.display = sourceHasContent ? '' : 'none';
        if (customRoot) row.setAttribute('data-custom-detail-row', 'true');
        orderedRows.push(row);
        if (customRoot) {
            section.remove();
        } else {
            section.style.display = 'none';
        }
    });

    Array.from(tbody.querySelectorAll('tr[data-detail-source]')).forEach(row => {
        if (!orderedRows.includes(row)) row.remove();
    });
    orderedRows.forEach(row => tbody.appendChild(row));

    const visibleRows = orderedRows.filter(row => row.style.display !== 'none');
    const header = group.querySelector('.section-header');
    if (header) {
        const headerLabels = visibleRows.map(row => {
            if (row.hasAttribute('data-custom-detail-row')) return 'Additional';
            return toReadableSectionLabel(row.querySelector('.section-label')?.textContent || '');
        });
        header.textContent = buildClassicBlueGroupHeader(headerLabels);
    }
    group.style.display = visibleRows.length > 0 ? '' : 'none';
}

function createInjectedSection(title, contentHTML, key) {
    const wrapper = document.createElement('div');
    wrapper.className = 'section sortable-section universal-injected';
    wrapper.setAttribute('data-universal-section', key);
    wrapper.setAttribute('data-section-id', key);
    wrapper.style.display = 'none';

    const header = document.createElement('div');
    header.className = getTemplateHeaderClass();
    header.textContent = title.toUpperCase();
    wrapper.appendChild(header);

    const body = document.createElement('div');
    body.innerHTML = isClassicBlueTemplate() && isClassicBlueDetailSectionKey(key)
        ? buildClassicBlueDetailSection(title, key)
        : contentHTML;
    Array.from(body.childNodes).forEach(node => wrapper.appendChild(node));
    return wrapper;
}

const UNIVERSAL_SECTION_SCHEMA = [
    { key: 'summary', anchorSelector: '[data-field="summary"]' },
    { key: 'education', anchorSelector: '#education-list, #education-grouped-list' },
    { key: 'experience', anchorSelector: '#experience-list' },
    { key: 'projects', anchorSelector: '#projects-list' },
    { key: 'certifications', anchorSelector: '#cert-list, [data-list="certifications"]' },
    { key: 'achievements', anchorSelector: '[data-list="achievements"]' },
    { key: 'leadership', anchorSelector: '[data-list="leadership"]' },
    { key: 'interests', anchorSelector: '[data-list="interests"]' },
    { key: 'skills', anchorSelector: '[data-field="skills"]' }
];

function findSectionRoot(anchor) {
    if (!anchor) return null;

    const footerCol = anchor.closest('.footer-col');
    if (footerCol) return footerCol;

    // Table-based sections usually store rows in tbody/div list markers.
    if (anchor.id === 'education-list') return anchor.closest('table') || anchor;
    if (anchor.id === 'experience-list') {
        const table = anchor.closest('table');
        return table || anchor;
    }
    if (anchor.id === 'projects-list') return anchor.closest('.section, .section-container, table') || anchor;
    if (anchor.id === 'cert-list') return anchor.closest('table, .section, .section-container') || anchor;
    if (anchor.matches('[data-field="skills"]')) {
        return anchor.closest('tr, .content-block, .section-content, .summary-section, .summary-box, td, ul, div') || anchor;
    }
    if (anchor.matches('[data-field="summary"]')) {
        return anchor.closest('tr, .summary-section, .summary-box, .content-block, .section-content, td, p, div') || anchor;
    }
    if (anchor.matches('[data-list="achievements"], [data-list="leadership"], [data-list="interests"], [data-list="certifications"]')) {
        return anchor.closest('tr, ul, .section, .section-container, .content-block, .section-content, div') || anchor;
    }

    const directSection = anchor.closest('.sortable-section[data-section-id]');
    if (directSection) return directSection;

    const knownWrappers = anchor.closest('.section, .section-container, .content-block, .section-content, .summary-section, .summary-box, .skills-section, .skills-box');
    if (knownWrappers) return knownWrappers;

    const table = anchor.closest('table');
    if (table) return table;

    const tr = anchor.closest('tr');
    if (tr) return tr;

    return anchor;
}

function findSectionHeaderSibling(root) {
    if (!root || !root.previousElementSibling) return null;
    const prev = root.previousElementSibling;
    if (
        prev.classList.contains('section-header') ||
        prev.classList.contains('section-header-2') ||
        prev.classList.contains('section-header-container') ||
        prev.classList.contains('section-title') ||
        prev.classList.contains('gray-bar') ||
        prev.tagName === 'H2' ||
        prev.tagName === 'H3'
    ) {
        return prev;
    }
    return null;
}

function markSectionWrapper(sectionId, root) {
    if (!root) return;
    root.classList.add('sortable-section');
    root.setAttribute('data-section-id', sectionId);
}

function ensureSectionWrappers() {
    UNIVERSAL_SECTION_SCHEMA.forEach(section => {
        if (document.querySelector(`.sortable-section[data-section-id="${section.key}"]`)) return;

        const anchor = document.querySelector(section.anchorSelector);
        if (!anchor) return;

        const root = findSectionRoot(anchor);
        if (!root) return;

        const nonWrappableContainers = ['cv-page', 'zoom-wrapper'];
        if (
            nonWrappableContainers.includes(root.id) ||
            root.classList.contains('cv-page') ||
            root.classList.contains('resume-container') ||
            root.classList.contains('main-container') ||
            root.classList.contains('content-padding') ||
            root.classList.contains('footer-grid')
        ) {
            markSectionWrapper(section.key, anchor);
            return;
        }

        if (root.classList.contains('footer-col')) {
            markSectionWrapper(section.key, root);
            return;
        }

        const header = findSectionHeaderSibling(root);
        if (header && header.parentNode === root.parentNode) {
            const wrapper = document.createElement('div');
            wrapper.className = 'sortable-section';
            wrapper.setAttribute('data-section-id', section.key);
            root.parentNode.insertBefore(wrapper, header);
            wrapper.appendChild(header);
            wrapper.appendChild(root);
            return;
        }

        markSectionWrapper(section.key, root);
    });
}

function ensureUniversalSections() {
    const host = getSectionAppendHost();
    if (!host) return;

    const sectionDefs = [
        {
            key: 'summary',
            exists: () => !!document.querySelector('[data-field="summary"]'),
            build: () => createStyledUniversalSection('summary', 'Career Objective', 'summary') || createInjectedSection('Career Objective', '<div data-field="summary"></div>', 'summary')
        },
        {
            key: 'projects',
            exists: () => !!document.getElementById('projects-list'),
            build: () => createStyledUniversalSection('projects', 'Projects', 'projects') || createInjectedSection('Projects', `
                <div id="projects-list">
                    <div class="template" style="margin-bottom: 8px;">
                        <div style="display:flex; justify-content:space-between; font-weight:bold;">
                            <span data-field="title"></span>
                        </div>
                        <div style="font-style:italic; font-size:0.9em; margin-bottom:4px;" data-field="description"></div>
                        <ul data-list="bullets" style="margin-top: 4px; padding-left: 20px;"></ul>
                    </div>
                </div>
            `, 'projects')
        },
        {
            key: 'certifications',
            exists: () => !!document.getElementById('cert-list') || !!document.querySelector('[data-list="certifications"]'),
            build: () => createInjectedSection('Certifications', '<ul data-list="certifications"></ul>', 'certifications')
        },
        {
            key: 'achievements',
            exists: () => !!document.querySelector('[data-list="achievements"]'),
            build: () => createInjectedSection('Achievements & Awards', '<ul data-list="achievements"></ul>', 'achievements')
        },
        {
            key: 'leadership',
            exists: () => !!document.querySelector('[data-list="leadership"]'),
            build: () => createInjectedSection('Leadership', '<ul data-list="leadership"></ul>', 'leadership')
        },
        {
            key: 'interests',
            exists: () => !!document.querySelector('[data-list="interests"]'),
            build: () => createInjectedSection('Interests & Hobbies', '<ul data-list="interests"></ul>', 'interests')
        },
        {
            key: 'skills',
            exists: () => !!document.querySelector('[data-field="skills"]'),
            build: () => createInjectedSection('Skills', '<div data-field="skills"></div>', 'skills')
        }
    ];

    sectionDefs.forEach(def => {
        const existingInjected = document.querySelector(`[data-universal-section="${def.key}"]`);
        if (!def.exists() && !existingInjected) {
            host.appendChild(def.build());
        }
    });
}

function renderCustomSections(customSections) {
    document.querySelectorAll('[data-custom-section-root]').forEach(el => el.remove());

    const host = getSectionAppendHost();
    if (!host) return;

    (customSections || []).forEach(section => {
        if (!section) return;
        const items = (section.items || []).map(item => (item || '').trim()).filter(Boolean);
        const wrapper = createStyledCustomSection(section, items) || createFallbackCustomSection(section, items);
        host.appendChild(wrapper);
    });
}

function getUniversalReferenceSection() {
    return (
        getCustomSectionReference() ||
        document.querySelector('.sortable-section[data-section-id="skills"]') ||
        document.querySelector('.sortable-section[data-section-id="experience"]') ||
        document.querySelector('.sortable-section[data-section-id="education"]') ||
        document.querySelector('.sortable-section') ||
        null
    );
}

function getPrimaryBodyHost(root) {
    const listHost = root.querySelector('[data-list]');
    if (listHost) return listHost.parentElement || root;

    const skillField = root.querySelector('[data-field="skills"]');
    if (skillField) return skillField.parentElement || root;

    const contentHost = root.querySelector('.details-content, .content-block, .section-content, .content-padding, .skills-col-content, .col-right, td, .footer-col, p');
    return contentHost || root;
}

function buildProjectsTemplateNode() {
    const projectsRoot = document.createElement('div');
    projectsRoot.id = 'projects-list';

    const row = document.createElement('div');
    row.className = 'template';
    row.style.marginBottom = '8px';
    row.innerHTML = `
        <div style="display:flex; justify-content:space-between; font-weight:bold;">
            <span data-field="title"></span>
        </div>
        <div style="font-style:italic; font-size:0.9em; margin-bottom:4px;" data-field="description"></div>
        <ul data-list="bullets" style="margin-top: 4px; padding-left: 20px;"></ul>
    `;
    projectsRoot.appendChild(row);
    return projectsRoot;
}

function createStyledUniversalSection(key, title, kind) {
    const reference = getUniversalReferenceSection();
    if (!reference) return null;

    const wrapper = reference.cloneNode(true);
    wrapper.classList.add('universal-injected');
    wrapper.setAttribute('data-universal-section', key);
    wrapper.setAttribute('data-section-id', key);
    wrapper.style.display = 'none';

    clearHiddenDisplayStyles(wrapper);
    wrapper.querySelectorAll('.template').forEach(el => el.remove());
    setSectionHeaderText(wrapper, title);
    setSectionBodyLabel(wrapper, title);

    const bodyHost = getPrimaryBodyHost(wrapper);
    if (!bodyHost) return null;

    if (kind === 'summary') {
        bodyHost.innerHTML = '';
        const summary = document.createElement('div');
        summary.setAttribute('data-field', 'summary');
        bodyHost.appendChild(summary);
        return wrapper;
    }

    if (kind === 'projects') {
        bodyHost.innerHTML = '';
        bodyHost.appendChild(buildProjectsTemplateNode());
        return wrapper;
    }

    return null;
}

function getCustomSectionReference() {
    const refIds = ['achievements', 'leadership', 'interests', 'certifications'];
    for (const id of refIds) {
        const ref = document.querySelector(`.sortable-section[data-section-id="${id}"]`);
        if (ref) return ref;
    }
    return null;
}

function clearHiddenDisplayStyles(root) {
    if (root.style && root.style.display === 'none') root.style.display = '';
    root.querySelectorAll('*').forEach(el => {
        if (el.style && el.style.display === 'none') el.style.display = '';
    });
}

function setSectionHeaderText(root, title) {
    const text = (title || 'Custom Section').toUpperCase();
    const selectors = [
        '.section-header',
        '.section-header-2',
        '.section-title',
        '.section-banner',
        '.section-header-title',
        '.gray-bar',
        'td.section-header',
        'th.section-header',
        'h2',
        'h3'
    ];
    for (const selector of selectors) {
        const el = root.querySelector(selector);
        if (el) {
            el.textContent = text;
            return;
        }
    }
}

function setSectionBodyLabel(root, title) {
    const label = title || 'Custom Section';
    const labelSelectors = ['.category-label', '.skills-col-label', '.work-label', '.col-left', '.details-label', '.section-label', '.category'];
    for (const selector of labelSelectors) {
        const el = root.querySelector(selector);
        if (el) {
            el.textContent = label;
            return;
        }
    }
}

function getOrCreateListHost(root) {
    const lists = Array.from(root.querySelectorAll('[data-list]'));
    if (lists.length > 0) {
        const primary = lists[0];
        lists.slice(1).forEach(el => {
            el.innerHTML = '';
            el.removeAttribute('data-list');
        });
        primary.setAttribute('data-list', 'custom-items');
        return primary;
    }

    const container = root.querySelector('.content-block, .section-content, .content-padding, .details, .details-content, td, .footer-col, .summary-box') || root;
    const list = document.createElement('ul');
    list.setAttribute('data-list', 'custom-items');
    container.appendChild(list);
    return list;
}

function createStyledCustomSection(section, items) {
    const reference = getCustomSectionReference();
    if (!reference) return null;

    const wrapper = reference.cloneNode(true);
    wrapper.classList.add('custom-section-injected');
    wrapper.setAttribute('data-custom-section-root', section.id || '');
    wrapper.setAttribute('data-section-id', section.id || '');
    wrapper.style.display = items.length > 0 ? '' : 'none';

    clearHiddenDisplayStyles(wrapper);
    wrapper.querySelectorAll('.template').forEach(el => el.remove());
    setSectionHeaderText(wrapper, section.title || 'Custom Section');
    setSectionBodyLabel(wrapper, section.title || 'Custom Section');

    const listHost = getOrCreateListHost(wrapper);
    const bodyHost = listHost.parentElement || wrapper;
    Array.from(bodyHost.children).forEach(child => {
        if (child !== listHost && !child.classList?.contains('section-header') && !child.classList?.contains('section-header-2') && !child.classList?.contains('section-title') && !child.classList?.contains('section-banner') && !child.classList?.contains('section-divider')) child.remove();
    });
    listHost.classList.add('bullet-list');
    listHost.innerHTML = items.map(item => `<li>${item}</li>`).join('');

    return wrapper;
}

function createFallbackCustomSection(section, items) {
    const wrapper = document.createElement('div');
    wrapper.className = 'section sortable-section custom-section-injected';
    wrapper.setAttribute('data-custom-section-root', section.id || '');
    wrapper.setAttribute('data-section-id', section.id || '');
    wrapper.style.display = items.length > 0 ? '' : 'none';

    const header = document.createElement('div');
    header.className = getTemplateHeaderClass();
    header.textContent = (section.title || 'Custom Section').toUpperCase();
    wrapper.appendChild(header);

    if (isClassicBlueTemplate()) {
        const body = document.createElement('div');
        body.innerHTML = buildClassicBlueDetailSection(section.title || 'Custom Section', 'custom-items');
        Array.from(body.childNodes).forEach(node => wrapper.appendChild(node));
        const list = wrapper.querySelector('[data-list="custom-items"]');
        if (list) {
            list.innerHTML = items.map(item => `<li>${item}</li>`).join('');
        }
        return wrapper;
    }

    const list = document.createElement('ul');
    list.className = 'bullet-list';
    list.innerHTML = items.map(item => `<li>${item}</li>`).join('');
    wrapper.appendChild(list);

    return wrapper;
}

function applySectionOrder(sectionOrder) {
    if (!Array.isArray(sectionOrder) || sectionOrder.length === 0) return;

    const wrappers = Array.from(document.querySelectorAll('.sortable-section[data-section-id]'));
    if (wrappers.length === 0) return;

    const orderIndex = new Map(sectionOrder.map((id, idx) => [id, idx]));
    const parentMap = new Map();

    wrappers.forEach((wrapper, originalIndex) => {
        const sectionId = wrapper.getAttribute('data-section-id');
        if (sectionId === 'personal' || sectionId === 'contact') return;

        const parent = wrapper.parentElement;
        if (!parent) return;
        if (!parentMap.has(parent)) parentMap.set(parent, []);
        parentMap.get(parent).push({ wrapper, originalIndex });
    });

    parentMap.forEach(items => {
        items.sort((a, b) => {
            const aOrder = orderIndex.has(a.wrapper.getAttribute('data-section-id'))
                ? orderIndex.get(a.wrapper.getAttribute('data-section-id'))
                : Number.MAX_SAFE_INTEGER;
            const bOrder = orderIndex.has(b.wrapper.getAttribute('data-section-id'))
                ? orderIndex.get(b.wrapper.getAttribute('data-section-id'))
                : Number.MAX_SAFE_INTEGER;
            if (aOrder !== bOrder) return aOrder - bOrder;
            return a.originalIndex - b.originalIndex;
        });

        items.forEach(item => item.wrapper.parentElement.appendChild(item.wrapper));
    });
}

// ---------- Optional profile photo ----------
// A student may add a photo in the editor (personal.photo, a small JPEG data URL). Every template gets it through
// this one layer: the photo sits beside the name inside the template's own header, or above the name in sidebar
// layouts, and the header makes room for it. With no photo the template renders exactly as before.

const CV_PHOTO_PATTERN = /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i;
const CV_PHOTO_HOST_PROPS = ['position', 'paddingLeft', 'paddingRight', 'minHeight', 'flexShrink'];
const CV_PHOTO_SECTION_SELECTOR = '.sortable-section, [data-section-id], [data-universal-section], section';

// Per-template placement. Anything not listed is placed automatically.
//   mode:  'beside' (photo next to the header text) or 'stack' (photo above the name, for sidebars)
//   side:  'left' | 'right'      shape: 'rect' (passport 3:4) | 'circle'
//   host:  selector of the block the photo belongs to (default: the largest block around the name with no sections)
const CV_PHOTO_LAYOUTS = {
    'standard-ledger.html': { name: '#template32-name' },
    // The three free templates: a wider gap between the photo and the header text, and (Bold Modern)
    // a photo that stops short of the first section heading.
    'bold-modern.html': { size: 96, gap: 30 },
    'inset-frame.html': { gap: 30 },
    'clean-rule.html': { gap: 30 },
    'banner-executive-split.html': { shape: 'circle' },
    'dotted-split.html': { shape: 'circle' },
    'dual-columns.html': { shape: 'circle' },
    'executive-header-split.html': { shape: 'circle' },
    'horizon-split.html': { shape: 'circle' },
    'modern-bold.html': { shape: 'circle' },
    'modern-split.html': { shape: 'circle' },
    'pill-header-split.html': { shape: 'circle' },
    'profile-sidebar.html': { shape: 'circle' },
    'side-panel.html': { shape: 'circle' },
    'sidebar-panel-split.html': { shape: 'circle' },
    'split-banner.html': { shape: 'circle' },
    'timeline-flow-split.html': { shape: 'circle' },
    'wave-grid.html': { shape: 'circle' },
    // Templates only on the mobile site
    'blue-horizon-split.html': { shape: 'circle' },
    'modern-deep-blue.html': { shape: 'circle' },
    'slate-split.html': { shape: 'circle' },
};

function getCvTemplateFile() {
    // Cloudflare Pages serves /cv-builder/x.html as /cv-builder/x (308), so the page may have no .html in its path.
    const file = (window.location.pathname.split('/').pop() || '').toLowerCase();
    return file && !file.endsWith('.html') ? `${file}.html` : file;
}

function ensureCvPhotoStyles() {
    if (document.getElementById('cv-photo-style')) return;
    const style = document.createElement('style');
    style.id = 'cv-photo-style';
    style.textContent = `
        .cv-photo { position:absolute; top:50%; transform:translateY(-50%); overflow:hidden; box-sizing:border-box;
            background:#e5e7eb; z-index:2; margin:0; padding:0; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        .cv-photo img { display:block; width:100%; height:100%; object-fit:cover; object-position:50% 25%; border:0; }
        .cv-photo--rect { border-radius:4px; }
        .cv-photo--circle { border-radius:50%; }
        .cv-photo--light { border:1px solid rgba(15,23,42,.18); }
        .cv-photo--dark { border:3px solid rgba(255,255,255,.92); }
        .cv-photo--stack { position:relative; top:auto; transform:none; }
    `;
    document.head.appendChild(style);
}

function isValidCvPhoto(value) {
    return typeof value === 'string' && value.length < 400000 && CV_PHOTO_PATTERN.test(value);
}

function clearCvPhoto() {
    document.querySelectorAll('[data-cv-photo]').forEach(el => el.remove());
    document.querySelectorAll('[data-cv-photo-host]').forEach(host => {
        // Put back only what this layer changed: the template may have set other inline styles since (accent colours).
        const saved = host.__cvPhotoStyle || {};
        CV_PHOTO_HOST_PROPS.forEach(key => { host.style[key] = saved[key] || ''; });
        if (saved.hadStyle === false && !host.getAttribute('style')) host.removeAttribute('style');
        delete host.__cvPhotoStyle;
        host.removeAttribute('data-cv-photo-host');
    });
    // Undo any wrapper this layer added around loose header lines.
    document.querySelectorAll('[data-cv-photo-wrap]').forEach(wrap => {
        while (wrap.firstChild) wrap.parentNode.insertBefore(wrap.firstChild, wrap);
        wrap.remove();
    });
    const page = getPageContainer();
    if (page) page.classList.remove('cv-has-photo');
    document.body.classList.remove('cv-has-photo');
}

function isCvElementVisible(el) {
    return !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
}

function findCvPhotoNameElement(selector) {
    const names = Array.from(document.querySelectorAll(selector || '[data-field="name"]'));
    return names.find(isCvElementVisible) || null;
}

function cvNodeHasSections(node) {
    return node.nodeType === 1 && (node.matches(CV_PHOTO_SECTION_SELECTOR) || !!node.querySelector(CV_PHOTO_SECTION_SELECTOR));
}

function wrapCvPhotoNodes(nodes) {
    const wrap = document.createElement('div');
    wrap.setAttribute('data-cv-photo-wrap', '');
    // flow-root keeps the lines' own margins inside the block, so its measured height is the height you see.
    wrap.style.display = 'flow-root';
    nodes[0].parentNode.insertBefore(wrap, nodes[0]);
    nodes.forEach(node => wrap.appendChild(node));
    return wrap;
}

// The header block the photo belongs to: the largest block around the name that holds no CV sections. When the name
// stands alone (its tagline and contact lines are loose siblings) those lines are wrapped into one block first.
function findCvPhotoHost(nameEl, page) {
    let host = nameEl;
    let el = nameEl.parentElement;
    while (el && el !== page && page.contains(el) && !cvNodeHasSections(el)) {
        host = el;
        el = el.parentElement;
    }
    if (['TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH'].includes(host.tagName)) {
        const table = host.tagName === 'TABLE' ? host : host.closest('table');
        return table ? wrapCvPhotoNodes([table]) : host;
    }
    const holdsHeaderLines = host !== nameEl && host.querySelector('[data-field="tagline"], [data-field="contact"], [data-field="email"], [data-field="phone"]');
    if (holdsHeaderLines) return host;
    const nodes = [host];
    let next = host.nextSibling;
    while (next && !(next.nodeType === 1 && (cvNodeHasSections(next) || next.tagName === 'TABLE' || next.hasAttribute('data-section-append-host')))) {
        if (next.nodeType === 1 && next.matches('[data-msc-program-brand], script, style')) break;
        nodes.push(next);
        next = next.nextSibling;
    }
    while (nodes.length > 1 && nodes[nodes.length - 1].nodeType !== 1) nodes.pop();
    return wrapCvPhotoNodes(nodes);
}

function cvColourIsDark(colour) {
    const m = String(colour || '').match(/rgba?\(([^)]+)\)/);
    if (!m) return false;
    const [r, g, b, a = 1] = m[1].split(',').map(v => parseFloat(v));
    if (a < 0.5) return false;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
}

function cvEffectiveBackground(el) {
    let node = el;
    while (node && node !== document.documentElement) {
        const bg = getComputedStyle(node).backgroundColor;
        const m = String(bg).match(/rgba?\(([^)]+)\)/);
        if (m && (m[1].split(',')[3] === undefined || parseFloat(m[1].split(',')[3]) >= 0.5)) return bg;
        node = node.parentElement;
    }
    return 'rgb(255,255,255)';
}

// Templates shrink their text to fit one page through a CSS variable (--content-scale or --cs). Sizes given here follow
// that variable, so the photo and the room kept for it shrink together with the header text.
function cvPhotoScaledSize() {
    const root = document.documentElement;
    const name = ['--content-scale', '--cs'].find(v => root.style.getPropertyValue(v) || getComputedStyle(root).getPropertyValue(v));
    if (!name) return px => `${Math.round(px)}px`;
    const current = parseFloat(root.style.getPropertyValue(name) || getComputedStyle(root).getPropertyValue(name)) || 1;
    return px => `calc(${(px / current).toFixed(2)}px * var(${name}, 1))`;
}

function renderCvPhoto(data) {
    clearCvPhoto();
    const src = data?.personal?.photo;
    if (!isValidCvPhoto(src)) return;
    const page = getPageContainer();
    const layout = CV_PHOTO_LAYOUTS[getCvTemplateFile()] || {};
    const nameEl = findCvPhotoNameElement(layout.name);
    if (!page || !nameEl) return;
    ensureCvPhotoStyles();

    let host = layout.host ? page.querySelector(layout.host) : null;
    if (!host) host = findCvPhotoHost(nameEl, page);
    if (!host) return;

    // Measure in layout pixels: the preview page is visually scaled with a CSS transform.
    const pageRect = page.getBoundingClientRect();
    const scale = page.offsetWidth ? (pageRect.width / page.offsetWidth) || 1 : 1;
    const hostRect = host.getBoundingClientRect();
    const nameRect = nameEl.getBoundingClientRect();
    const hostStyle = getComputedStyle(host);
    const hostWidth = hostRect.width / scale;
    const pageWidth = pageRect.width / scale;
    const nameAlign = getComputedStyle(nameEl.closest('h1,h2,div,p,td,header') || nameEl).textAlign;
    const centred = nameAlign === 'center' || nameAlign === '-webkit-center';

    const mode = layout.mode || (hostWidth < pageWidth * 0.5 ? 'stack' : 'beside');
    const shape = layout.shape || 'rect';
    const dark = cvColourIsDark(cvEffectiveBackground(host));

    const photo = document.createElement('div');
    photo.setAttribute('data-cv-photo', '');
    photo.className = `cv-photo cv-photo--${shape} ${dark ? 'cv-photo--dark' : 'cv-photo--light'}`;
    const img = document.createElement('img');
    img.alt = '';
    img.src = src;
    photo.appendChild(img);

    host.__cvPhotoStyle = { hadStyle: host.hasAttribute('style') };
    CV_PHOTO_HOST_PROPS.forEach(key => { host.__cvPhotoStyle[key] = host.style[key]; });
    host.setAttribute('data-cv-photo-host', '');
    page.classList.add('cv-has-photo');
    document.body.classList.add('cv-has-photo');

    if (mode === 'stack') {
        const size = layout.size || (shape === 'circle' ? 120 : 112);
        photo.classList.add('cv-photo--stack');
        const sized = cvPhotoScaledSize();
        photo.style.width = sized(shape === 'circle' ? size : Math.round(size * 0.78));
        photo.style.height = sized(size);
        const align = layout.align || (centred ? 'center' : 'left');
        photo.style.margin = align === 'center' ? '0 auto 14px' : '0 0 14px 0';
        host.parentElement.insertBefore(photo, host);
        return;
    }

    const padTop = parseFloat(hostStyle.paddingTop) || 0;
    const padBottom = parseFloat(hostStyle.paddingBottom) || 0;
    const padLeft = parseFloat(hostStyle.paddingLeft) || 0;
    const padRight = parseFloat(hostStyle.paddingRight) || 0;
    // Use the header's own height (its text plus some of its padding) so the header grows as little as possible:
    // many templates size their body to the page minus a fixed header height.
    const contentHeight = hostRect.height / scale - padTop - padBottom;
    const hostHeight = hostRect.height / scale;
    const usable = Math.min(contentHeight + Math.min(padTop, 14) + Math.min(padBottom, 14), hostHeight - 12);
    const height = layout.size || Math.round(Math.min(128, Math.max(shape === 'circle' ? 92 : 100, usable)));
    const width = shape === 'circle' ? height : Math.round(height * 0.78);
    const gap = layout.gap || 20;
    const side = layout.side || 'left';

    if (hostStyle.position === 'static') host.style.position = 'relative';
    const sized = cvPhotoScaledSize();
    photo.style.width = sized(width);
    photo.style.height = sized(height);

    // A header with its own background or frame needs the photo kept off its edge; a bare block lines up with the page.
    const boxed = !/rgba\(0, 0, 0, 0\)|transparent/.test(hostStyle.backgroundColor) || parseFloat(hostStyle.borderLeftWidth) > 0;
    const edge = (pad) => (pad >= 12 || !boxed ? pad : 24);
    if (side === 'right') {
        const inset = layout.inset !== undefined ? layout.inset : edge(padRight);
        photo.style.right = `${inset}px`;
        host.style.paddingRight = `calc(${padRight}px + ${sized(width + gap)})`;
        if (centred) host.style.paddingLeft = `calc(${padLeft}px + ${sized(width + gap)})`;
    } else {
        const nameOffset = (nameRect.left - hostRect.left) / scale;
        let inset = layout.inset;
        if (inset === undefined) inset = centred ? edge(padLeft) : Math.max(nameOffset, edge(padLeft));
        photo.style.left = `${inset}px`;
        const extra = centred ? 0 : Math.max(0, inset - Math.max(nameOffset, padLeft));
        host.style.paddingLeft = `calc(${padLeft + extra}px + ${sized(width + gap)})`;
        if (centred) host.style.paddingRight = `calc(${padRight}px + ${sized(width + gap)})`;
    }

    host.appendChild(photo);
    // Always reserve the photo's height: templates shrink their text to fit the page after this runs.
    const needed = height + 12;
    // An explicit min-height replaces a flex item's own "never smaller than my text" floor; keep that floor.
    host.style.flexShrink = '0';
    host.style.minHeight = hostStyle.boxSizing === 'border-box'
        ? sized(needed)
        : sized(Math.max(height, needed - padTop - padBottom));
}
