import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const json = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const route = paper => `/publications/${paper.id}/`;
const authorHTML = value => esc(value).replace(/(?:Eleftherios|Lefteris) Kokoris-Kogias\*?/g, '<strong>$&</strong>');

export function scholarlyArticle(paper, base, personId) {
  return {
    '@type': 'ScholarlyArticle',
    '@id': `${base}publications/${paper.id}/#article`,
    headline: paper.title,
    url: `${base}publications/${paper.id}/`,
    sameAs: paper.url,
    datePublished: String(paper.firstPublishedYear || paper.year),
    author: paper.authors.split(', ').map(name => /(?:Eleftherios|Lefteris) Kokoris-Kogias/.test(name) ? { '@id': personId } : { '@type': 'Person', name }),
    isPartOf: { '@type': 'CreativeWork', name: `${paper.venue} ${paper.year}`, url: paper.venueUrl },
    ...(paper.abstract ? { abstract: paper.abstract } : {}),
    ...(paper.summary ? { description: paper.summary } : {}),
    ...(paper.preview ? { image: `${base}${paper.preview}` } : {}),
    ...(paper.pdfUrl ? { encoding: { '@type': 'MediaObject', contentUrl: paper.pdfUrl, encodingFormat: 'application/pdf' } } : {}),
    ...(paper.recognition ? { award: paper.recognition } : {}),
    ...(paper.recordings?.length ? { associatedMedia: paper.recordings.map(recording => ({
      '@type': 'VideoObject', name: recording.title, url: recording.url,
      ...(recording.embed ? { embedUrl: `https://www.youtube-nocookie.com/embed/${recording.youtubeId}` } : {}),
      ...(recording.presenter ? { creator: recording.presenter.split(' and ').map(name => ({ '@type': 'Person', name })) } : {}),
    })) } : {}),
  };
}

function preview(paper, detail = false) {
  const source = paper.pdfUrl && paper.previewFigure ? `${paper.pdfUrl}#page=${paper.previewFigure.page}` : paper.pdfUrl || paper.url;
  const content = paper.preview
    ? `<img src="/${esc(paper.preview)}" alt="${esc(paper.previewFigure?.caption || paper.title)}" width="${paper.previewWidth || 640}" height="${paper.previewHeight || 860}" ${detail ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`
    : `<div class="paper-cover"><span>${esc(paper.venue)} · ${paper.year}</span><strong>${esc(paper.title)}</strong><span>Research paper</span></div>`;
  return `<a class="publication-preview" href="${esc(detail ? source : route(paper))}" ${detail ? `aria-label="View ${esc(paper.previewFigure?.label || 'figure')} in the paper"` : 'aria-label="Publication page for '+esc(paper.title)+'"'}>${content}</a>`;
}

function notes(paper) {
  return `${paper.citationMetrics ? `<p class="paper-citations"><a href="${esc(paper.citationMetrics.sourceUrl)}">${paper.citationMetrics.citations.toLocaleString('en-US')} citations · Google Scholar</a><span> · Updated ${esc(paper.citationMetrics.updatedAt)}</span></p>` : ''}${paper.recognition ? `<a class="paper-note" href="${esc(paper.evidenceUrl || paper.url)}">${esc(paper.recognition)}</a>` : ''}${paper.presentation ? '<p class="paper-note paper-presentation">Presented at SBC · Research presentation</p>' : ''}${paper.impact?.length ? `<div class="paper-impact">${paper.impact.map(note => note.url ? `<a href="${esc(note.url)}">${esc(note.title)}</a>` : `<span>${esc(note.title)}</span>`).join('')}</div>` : ''}`;
}

function resources(paper, { includeProject = false, talks = [] } = {}) {
  return `<nav class="paper-resources" aria-label="Resources for ${esc(paper.title)}">
    ${includeProject ? `<a href="${route(paper)}">Publication page</a>` : ''}
    <a href="${esc(paper.url)}">Paper</a>
    ${paper.codeUrl ? `<a href="${esc(paper.codeUrl)}">Code</a>` : ''}
    ${paper.recordings?.length ? `<a href="${route(paper)}#presentation">${paper.recordings.some(r => r.embed) ? 'Video' : 'Recording'}</a>` : ''}
    ${talks.length ? `<a href="${route(paper)}#talks">${talks.some(t => /youtu|vimeo/.test(t.url)) ? 'Talks & recordings' : 'Talks'}</a>` : ''}
    <a href="${route(paper)}citation.bib" download>BibTeX</a>
  </nav>`;
}

export function publicationRows(papers, media) {
  const talks = [...media.talks, ...media.additionalTalks];
  return papers.map(paper => `<article class="publication" id="paper-${paper.id}" data-selected="${Boolean(paper.selected)}" data-year="${paper.year}" data-selected-rank="${paper.selectedRank || 999}">
    ${preview(paper)}
    <div class="paper-main"><p class="paper-venue">${esc(paper.venue)} <span>${paper.year}</span></p>
      <h3><a href="${route(paper)}">${esc(paper.title)}</a></h3>
      <p class="paper-authors">${authorHTML(paper.authors)}</p>
      ${paper.authorNote ? `<p class="paper-author-note">${esc(paper.authorNote)}</p>` : ''}
      ${resources(paper, { includeProject: true, talks: talks.filter(t => paper.talkUrls?.includes(t.url) && !paper.recordings?.some(r => r.url === t.url)) })}
      ${notes(paper)}
    </div>
  </article>`).join('\n');
}

// Export the bibliographic fields we hold, without inferred DOI or page numbers.
function bibtex(paper) {
  const field = value => String(value).replaceAll('\\', '\\textbackslash{}').replaceAll('&', '\\&').replaceAll('%', '\\%').replaceAll('_', '\\_').replaceAll('#', '\\#');
  return `@${paper.presentation ? 'misc' : 'inproceedings'}{${paper.id},\n  title = {{${field(paper.title)}}},\n  author = {${field(paper.authors.split(', ').join(' and '))}},\n  ${paper.presentation ? `note = {Preprint presented at ${field(paper.venue)} ${paper.year}}` : `booktitle = {${field(paper.venue)}}`},\n  year = {${paper.presentation ? paper.firstPublishedYear || paper.year : paper.year}},\n  url = {${paper.url}}\n}\n`;
}

export async function buildPublicationPages({ root, papers, media, profile, person, homepage }) {
  const base = profile.url;
  const header = homepage.match(/<header class="site-header">[\s\S]*?<\/header>/)[0]
    .replaceAll('href="#top"', 'href="/"').replaceAll('href="#research"', 'href="/publications/" aria-current="page"')
    .replace(/href="#/g, 'href="/#').replace('href="mentorship/"', 'href="/mentorship/"');
  const document = ({ title, description, canonical, schema, body, extraHead = '' }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(profile.name)}</title><meta name="description" content="${esc(description)}"><meta name="author" content="${esc(profile.name)}">
<link rel="canonical" href="${esc(canonical)}"><link rel="alternate" type="text/markdown" href="index.md"><meta name="robots" content="index,follow">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:type" content="article"><meta property="og:image" content="${base}lefteris.jpg">
<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=DM+Serif+Display:ital@0;1&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css"><script src="/app.js" defer></script>${extraHead}<script type="application/ld+json">${json(schema)}</script></head>
<body id="top"><a class="skip-link" href="#main">Skip to content</a>${header}<main id="main">${body}</main>
<footer class="wrap site-footer"><span>© ${new Date().getUTCFullYear()} ${esc(profile.name)}</span><nav aria-label="Footer"><a href="/">Profile</a><a href="/publications/">Publications</a><a href="/mentorship/">Mentorship</a><a href="mailto:${esc(profile.email)}">Contact</a></nav></footer></body></html>`;
  const allTalks = [...media.talks, ...media.additionalTalks];
  for (const [index, paper] of papers.entries()) {
    const directory = path.join(root, 'dist/publications', paper.id);
    await mkdir(directory, { recursive: true });
    const canonical = `${base}publications/${paper.id}/`;
    const article = scholarlyArticle(paper, base, `${base}#person`);
    const schema = { '@context': 'https://schema.org', '@graph': [
      { '@type': 'WebPage', url: canonical, name: paper.title, mainEntity: { '@id': article['@id'] } }, article, person,
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Publications', item: `${base}publications/` }, { '@type': 'ListItem', position: 2, name: paper.title, item: canonical }] },
    ] };
    const recordings = paper.recordings || [];
    const talks = allTalks.filter(t => paper.talkUrls?.includes(t.url) && !recordings.some(r => r.url === t.url));
    const writing = media.writing.filter(w => paper.writingUrls?.includes(w.url));
    const citation = bibtex(paper);
    const body = `<article class="wrap publication-page">
      <nav class="paper-breadcrumb" aria-label="Breadcrumb"><a href="/publications/">All publications</a><span aria-hidden="true">/</span><span>${esc(paper.venue)} ${paper.year}</span></nav>
      <header class="publication-heading"><p class="eyebrow">${esc(paper.venue)} · ${paper.year}${paper.presentation ? ' · Research presentation' : ''}</p><h1>${esc(paper.title)}</h1>
        <p class="publication-authors">${authorHTML(paper.authors)}</p>${paper.authorNote ? `<p class="paper-author-note">${esc(paper.authorNote)}</p>` : ''}
        ${resources(paper, { talks })}${notes(paper)}</header>
      <div class="publication-body"><div class="publication-reading">
        <section class="paper-abstract" aria-labelledby="abstract"><h2 id="abstract">${paper.abstract ? 'Abstract' : 'Overview'}</h2><p>${esc(paper.abstract || paper.summary)}</p>${paper.abstractSource || paper.summarySource ? `<a class="abstract-source" href="${esc(paper.abstractSource || paper.summarySource)}">${paper.abstract ? 'Original abstract' : 'Source'}</a>` : ''}</section>
        ${paper.caseStudy ? `<section class="publication-materials research-in-practice" id="in-practice" aria-labelledby="in-practice-title"><h2 id="in-practice-title">Research in practice</h2><dl>${[['Research question', paper.caseStudy.question], ['Contribution', paper.caseStudy.contribution], ['Outcome', paper.caseStudy.outcome]].map(([label, text]) => `<dt>${label}</dt><dd>${esc(text)}</dd>`).join('')}</dl><ul>${paper.caseStudy.sources.map(source => `<li><a href="${esc(source.url)}">${esc(source.title)}</a></li>`).join('')}</ul></section>` : ''}
        ${recordings.length ? `<section class="publication-materials publication-recordings" id="presentation" aria-labelledby="presentation-title"><h2 id="presentation-title">Presentation</h2>${recordings.map(recording => `<figure>
          ${recording.embed ? `<iframe class="publication-video" src="https://www.youtube-nocookie.com/embed/${esc(recording.youtubeId)}" title="${esc(recording.title)}" width="720" height="405" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>` : ''}
          <figcaption><p>${esc(recording.presenter || 'Presentation')} · ${esc(recording.event)}</p><a href="${esc(recording.url)}">Watch on YouTube</a></figcaption>
        </figure>`).join('')}</section>` : ''}
        ${talks.length ? `<section class="publication-materials" id="talks"><h2>Talks & recordings</h2><ul>${talks.map(t => `<li><a href="${esc(t.url)}">${esc(t.title)}</a><p>${esc(t.host)} · ${t.year || t.date?.slice(0,4) || ''}</p></li>`).join('')}</ul></section>` : ''}
        ${writing.length ? `<section class="publication-materials"><h2>Related writing</h2><ul>${writing.map(w => `<li><a href="${esc(w.url)}">${esc(w.title)}</a><p>${esc(w.publisher)} · ${esc(w.date)}</p></li>`).join('')}</ul></section>` : ''}
        <section class="publication-citation" aria-labelledby="citation"><div><h2 id="citation">Citation</h2><a href="citation.bib" download>Download BibTeX</a></div><pre><code>${esc(citation)}</code></pre></section>
      </div><aside class="publication-sidebar">${preview(paper, true)}<p class="preview-caption">${paper.preview ? `${esc(paper.previewFigure.label)} · ${esc(paper.previewFigure.caption)}` : `${esc(paper.venue)} ${paper.year}`}</p><dl><div><dt>Venue</dt><dd><a href="${esc(paper.venueUrl || paper.url)}">${esc(paper.venue)} ${paper.year}</a></dd></div>${paper.firstPublishedYear ? `<div><dt>First preprint</dt><dd>${paper.firstPublishedYear}</dd></div>` : ''}<div><dt>Resources</dt><dd><a href="${esc(paper.pdfUrl || paper.url)}">Read the paper</a>${paper.codeUrl ? `<a href="${esc(paper.codeUrl)}">Source code</a>` : ''}</dd></div></dl></aside></div>
      <nav class="publication-neighbours" aria-label="More publications">${[papers[index - 1], papers[index + 1]].map((p, i) => p ? `<a href="${route(p)}"><span>${i === 0 ? 'Previous' : 'Next'} publication</span><strong>${esc(p.title)}</strong><small>${esc(p.venue)} ${p.year}</small></a>` : '<span></span>').join('')}</nav>
    </article>`;
    const extraHead = `<meta name="citation_title" content="${esc(paper.title)}">${paper.authors.split(', ').map(name => `<meta name="citation_author" content="${esc(name)}">`).join('')}<meta name="citation_publication_date" content="${paper.year}"><meta name="citation_conference_title" content="${esc(paper.venue)}">${paper.pdfUrl ? `<meta name="citation_pdf_url" content="${esc(paper.pdfUrl)}">` : ''}<link rel="alternate" type="application/x-bibtex" href="citation.bib">`;
    await writeFile(path.join(directory, 'index.html'), document({ title: paper.title, description: `${paper.title}. ${paper.authors}. ${paper.venue} ${paper.year}.`, canonical, schema, body, extraHead }));
    await writeFile(path.join(directory, 'citation.bib'), citation);
    await writeFile(path.join(directory, 'index.md'), `# ${paper.title}\n\n${paper.authors}\n\n${paper.venue} ${paper.year}.${paper.authorNote ? ' '+paper.authorNote+'.' : ''}\n\n${paper.recognition || ''}\n\n## ${paper.abstract ? 'Abstract' : 'Overview'}\n\n${paper.abstract || paper.summary}\n\n${paper.caseStudy ? `## Research in practice\n\n${paper.caseStudy.question}\n\n${paper.caseStudy.contribution}\n\n${paper.caseStudy.outcome}\n\n${paper.caseStudy.sources.map(source => `[${source.title}](${source.url})`).join(' · ')}` : ''}\n\n## Resources\n\n- [Paper](${paper.url})\n${paper.codeUrl ? `- [Code](${paper.codeUrl})\n` : ''}- [BibTeX](${canonical}citation.bib)\n\n${(paper.impact || []).map(n => `- ${n.url ? `[${n.title}](${n.url})` : n.title}`).join('\n')}\n\n${recordings.map(r => `- [${r.title}](${r.url}), ${r.presenter || 'Presentation'} · ${r.event}.`).join('\n')}\n\n${talks.map(t => `- [${t.title}](${t.url}), ${t.host}.`).join('\n')}\n\n${writing.map(w => `- [${w.title}](${w.url}), ${w.publisher}.`).join('\n')}\n`);
  }
  const directory = path.join(root, 'dist/publications');
  const canonical = `${base}publications/`;
  const body = `<section class="wrap publication-archive"><header class="archive-heading"><a class="text-link" href="/">Back to profile</a><p class="eyebrow">Research archive</p><h1>Publications</h1><p>Distributed computing, consensus, and cryptography.</p></header>
    <div class="research-controls" aria-label="Publication controls"><div class="segmented" role="group" aria-label="Publication selection"><button data-filter="all" aria-pressed="true">All publications <span>${papers.length}</span></button><button data-filter="selected" aria-pressed="false">Selected work</button><button data-filter="2026" aria-pressed="false">2026</button></div><label class="search-label"><span class="visually-hidden">Search publications</span><input type="search" placeholder="Find a paper…" id="paper-search" data-default-filter="all"></label></div>
    <p class="results-count" id="results-count" aria-live="polite">${papers.length} publications</p><div class="publications">${publicationRows(papers, media)}</div><p class="no-results" hidden>No publications match your search.</p></section>`;
  await writeFile(path.join(directory, 'index.html'), document({ title: 'Publications', description: `All ${papers.length} research publications by ${profile.name}, with abstracts, papers, code, talks, and adoption notes.`, canonical, schema: { '@context': 'https://schema.org', '@type': 'CollectionPage', url: canonical, name: 'Publications', mainEntity: { '@type': 'ItemList', numberOfItems: papers.length, itemListElement: papers.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: `${base}publications/${p.id}/` })) } }, body }));
  await writeFile(path.join(directory, 'index.md'), `# Publications · ${profile.name}\n\n${papers.map(p => `- [${p.title}](${base}publications/${p.id}/), ${p.venue} ${p.year}.`).join('\n')}\n`);
}
