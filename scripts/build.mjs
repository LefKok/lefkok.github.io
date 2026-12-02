import { readFile, writeFile, mkdir, cp, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { publicationRows, scholarlyArticle, buildPublicationPages } from './publications.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = async name => JSON.parse(await readFile(path.join(root, 'content', name), 'utf8'));
const papers = await readJSON('publications.json');
const media = await readJSON('media.json');
const publicationDetails = await readJSON('publication-details.json');
for (const paper of papers) {
  if (!publicationDetails[paper.id]) throw new Error(`Missing publication page content: ${paper.id}`);
  Object.assign(paper, publicationDetails[paper.id]);
  paper.projectUrl = `https://lefkok.github.io/publications/${paper.id}/`;
}
const profile = await readJSON('profile.json');
const awards = await readJSON('awards.json');
const mentorship = await readJSON('mentorship.json');
const scholar = await readJSON('scholar.json');
profile.scholarMetrics = scholar;
for (const metric of scholar.papers || []) {
  const paper = papers.find(p => p.id === metric.id);
  if (!paper) throw new Error(`Unknown Scholar publication: ${metric.id}`);
  paper.citationMetrics = metric;
}
profile.awards = awards.map(a => `${a.title}, ${a.organization}${a.detail ? ', ' + a.detail : ''}${a.year ? ', ' + a.year : ''}`);
const base = profile.url;
const esc = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const paperHTML = publicationRows(papers, media);
const writingHTML = media.writing.map(w => `<a class="writing-item" href="${esc(w.url)}"><span class="writing-year">${esc(w.date.slice(0,4))}</span><h4>${esc(w.title)}</h4><span class="writing-outlet">${esc(w.publisher)}</span><span class="writing-arrow" aria-hidden="true">↗</span></a>`).join('\n');
const allTalks = [...media.talks, ...media.additionalTalks].sort((a,b)=> (b.date || String(b.year || '')).localeCompare(a.date || String(a.year || '')));
const talkGroupDefinitions = new Map((media.talkGroups || []).map(g => [g.id,g]));
const groupedTalks = new Map();
for (const talk of allTalks) {
  const key = talk.groupId || talk.url;
  if (!groupedTalks.has(key)) groupedTalks.set(key,{title:talkGroupDefinitions.get(talk.groupId)?.title || talk.title,appearances:[]});
  groupedTalks.get(key).appearances.push(talk);
}
const talkArchive = [...groupedTalks.values()].map(group => {
  const years = group.appearances.map(t=>String(t.year || t.date?.slice(0,4) || '')).filter(Boolean).sort();
  const period = years[0] === years.at(-1) ? years[0] : `${years[0]}–${years.at(-1)}`;
  return `<article class="talk-group"><div class="talk-group-heading"><span class="mono">${esc(period)}</span><h4>${esc(group.title)}</h4>${group.appearances.length>1 ? `<span class="talk-versions">${group.appearances.length} appearances</span>` : ''}</div><div class="talk-appearances">${group.appearances.map(t=>`<a class="talk-archive-item" href="${esc(t.url)}" aria-label="${esc(t.title)}, ${esc(t.host)}, ${t.year || t.date?.slice(0,4) || ''}"><span class="talk-year">${t.year || t.date?.slice(0,4) || ''}</span><span class="talk-host">${esc(t.host)}</span><span class="talk-kind">${t.format==='Interview' ? 'Interview' : t.youtubeId || /youtu\.be|youtube\.com/.test(t.url) ? 'Recording' : 'Event page'}</span><span aria-hidden="true">↗</span></a>`).join('')}</div></article>`;
}).join('\n');
const personId = `${base}#person`;
const person = { '@type': 'Person', '@id': personId, name: profile.name, alternateName: profile.alternateName, url: base, image: `${base}assets/lefteris.jpg`, jobTitle: profile.role, description: profile.description, worksFor: { '@type': 'Organization', name: 'Mysten Labs', url: 'https://www.mystenlabs.com/' }, affiliation: { '@type': 'Organization', name: 'Sui', url: 'https://sui.io/' }, alumniOf: profile.education.map(name => ({ '@type': 'CollegeOrUniversity', name })), sameAs: Object.values(profile.links), knowsAbout: profile.expertise, award: profile.awards, email: `mailto:${profile.email}` };
const graph = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'ProfilePage', '@id': `${base}#profile`, url: base, name: `${profile.name} — Distributed Systems Research Lead`, description: profile.description, mainEntity: { '@id': personId }, dateModified: profile.updatedAt },
  person,
  ...papers.map(p => scholarlyArticle(p, base, personId)),
  ...media.writing.map(w => ({ '@type': 'Article', headline: w.title, url: w.url, datePublished: w.date, author: w.authors.map(name=> /Lefteris Kokoris/.test(name) ? { '@id': personId } : { '@type':'Person', name }), publisher: { '@type': 'Organization', name: w.publisher } })),
  { '@type': 'ItemList', name: 'Talks and interviews by Lefteris Kokoris-Kogias', numberOfItems: allTalks.length, itemListElement: allTalks.map((talk,index)=>({ '@type':'ListItem', position:index+1, item:{ '@type':'CreativeWork', name:talk.title, url:talk.url, creator:{'@id':personId} } })) }
] };
let html = await readFile(path.join(root, 'src/index.html'), 'utf8');
const scholarDate = new Intl.DateTimeFormat('en-GB', {day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(scholar.updatedAt));
const scholarHTML = `<aside class="scholar-stats" aria-labelledby="scholar-title"><div class="scholar-heading"><a class="text-link" id="scholar-title" href="${esc(scholar.sourceUrl)}">Google Scholar <span aria-hidden="true">↗</span></a><p>All time · Updated <time datetime="${esc(scholar.updatedAt)}">${esc(scholarDate)}</time></p></div><dl class="scholar-metrics">${[['citations','Citations'],['hIndex','h-index'],['i10Index','i10-index']].map(([key,label])=>`<div class="scholar-metric"><dt>${label}</dt><dd class="scholar-value">${scholar.allTime[key].toLocaleString('en-US')}</dd><dd class="scholar-recent">${scholar.recent[key].toLocaleString('en-US')} since ${scholar.recent.since}</dd></div>`).join('')}</dl></aside>`;
html = html.replace('@@SCHOLAR_STATS@@', scholarHTML);
html = html.replace('@@RESEARCH_FUNDING@@', profile.researchFunding.map(grant => `<li><strong>${esc(grant.name)}</strong><span>${esc(grant.funder)} · ${esc(grant.role)}</span>${grant.fullName ? `<p>${esc(grant.fullName)}</p>` : ''}</li>`).join(''));
html = html.replace('@@LEADERSHIP@@', profile.leadership.map(role => `<article><h4>${esc(role.organization)}</h4><p>${esc(role.summary)}</p></article>`).join(''));
html = html.replace('@@PUBLICATIONS@@', paperHTML).replace('@@PAPER_COUNT@@', papers.length).replace('@@WRITING@@', writingHTML);
html = html.replace('@@TALK_ARCHIVE@@', talkArchive).replace('@@TALK_COUNT@@', groupedTalks.size).replace('@@APPEARANCE_COUNT@@',allTalks.length);
html = html.replace('@@SELECTED_AWARDS@@', awards.filter(a => a.selected).map(a => `<li><span>${esc(a.year)}</span><p>${esc(a.title)}<strong>${esc(a.organization)}${a.detail ? ' · ' + esc(a.detail) : ''}</strong></p></li>`).join(''));
html = html.replace(/<script type="application\/ld\+json">.*?<\/script>/s, `<script type="application/ld+json">${JSON.stringify(graph).replaceAll('<', '\\u003c')}</script>`);
await mkdir(path.join(root, 'dist'), { recursive: true });
await cp(path.join(root, 'src'), path.join(root, 'dist'), { recursive: true });
await writeFile(path.join(root, 'dist/index.html'), html);
await buildPublicationPages({ root, papers, media, profile, person, homepage: html });
const awardsURL = `${base}awards/`;
const awardGraph = {'@context':'https://schema.org','@graph':[
  {'@type':'CollectionPage','@id':awardsURL,url:awardsURL,name:`Awards & Honors · ${profile.name}`,about:{'@id':personId},mainEntity:{'@id':personId}},person
]};
const awardsHTML = (await readFile(path.join(root,'src/awards/index.html'),'utf8'))
  .replace('@@AWARDS_SCHEMA@@',JSON.stringify(awardGraph).replaceAll('<','\\u003c'))
  .replace('@@AWARDS@@',awards.map(a => `<li class="award-entry" id="${esc(a.id)}"><span class="award-year">${esc(a.year || 'Competition')}</span><div><h2>${a.url ? `<a href="${esc(a.url)}">${esc(a.title)} <span aria-hidden="true">↗</span></a>` : esc(a.title)}</h2><p>${esc(a.organization)}${a.detail ? ' · ' + esc(a.detail) : ''}</p></div></li>`).join('\n'));
await writeFile(path.join(root,'dist/awards/index.html'),awardsHTML);
await writeFile(path.join(root,'dist/awards/index.md'),`# Awards & Honors · ${profile.name}\n\n${awards.map(a=>`- ${a.year ? a.year + ': ' : ''}${a.url ? `[${a.title}](${a.url})` : a.title}, ${a.organization}${a.detail ? ' · '+a.detail : ''}.`).join('\n')}\n`);
await writeFile(path.join(root,'dist/awards.json'),JSON.stringify(awards,null,2)+'\n');
const mentorshipURL = `${base}mentorship/`;
const sharedPapers = mentee => [
  ...(mentee.paperIds || []).map(id => {
    const paper = papers.find(p => p.id === id);
    if (!paper) throw new Error(`Unknown shared publication: ${id}`);
    return {...paper, label: mentorship.paperLabels?.[id] || (paper.title.includes(':') ? paper.title.split(':')[0] : paper.title)};
  }),
  ...(mentee.additionalPapers || [])
];
const mentorshipHTML = mentorship.groups.map(group => {
  const people = mentorship.people.filter(p => p.group === group.id).sort((a,b)=>a.name.localeCompare(b.name));
  if (!people.length) return '';
  return `<section class="mentorship-section" aria-labelledby="mentorship-${esc(group.id)}"><h2 id="mentorship-${esc(group.id)}">${esc(group.title)}</h2><ul class="mentorship-list">${people.map(p => {
    const work = sharedPapers(p);
    return `<li class="mentee" id="${esc(p.id)}"><div><h3>${p.url ? `<a href="${esc(p.url)}">${esc(p.name)} <span aria-hidden="true">↗</span></a>` : esc(p.name)}</h3><p class="mentee-role">${esc(p.role)}${p.period ? ' · '+esc(p.period) : ''}</p>${p.context ? `<p class="mentee-context">${esc(p.context)}</p>` : ''}</div>${work.length || p.privateResearch ? `<div class="mentee-work"><p class="mentee-paper-note">SHARED RESEARCH</p><div class="mentee-papers">${p.privateResearch ? '<span>Private research</span>' : ''}${work.map(paper=>`<a href="${esc(paper.url)}" title="${esc(paper.title)}">${esc(paper.label)} · ${esc(paper.venue || 'Preprint')} ${esc(paper.year)}</a>`).join('')}</div></div>` : ''}</li>`;
  }).join('\n')}</ul></section>`;
}).join('\n');
const mentorshipGraph = {'@context':'https://schema.org','@graph':[
  {'@type':'CollectionPage',url:mentorshipURL,name:`Mentorship · ${profile.name}`,about:{'@id':personId},mainEntity:{'@type':'ItemList',numberOfItems:mentorship.people.length,itemListElement:mentorship.people.map((p,i)=>({'@type':'ListItem',position:i+1,item:{'@type':'Person',name:p.name,...(p.url?{url:p.url}:{}),description:`${p.role}${p.period?' ('+p.period+')':''}${p.context?'; '+p.context:''}, research mentorship with ${profile.name}.${p.privateResearch ? ' Shared research is currently private.' : ''}`}}))}},person
]};
await writeFile(path.join(root,'dist/mentorship/index.html'),(await readFile(path.join(root,'src/mentorship/index.html'),'utf8')).replace('@@MENTORSHIP@@',mentorshipHTML).replace('@@MENTORSHIP_SCHEMA@@',JSON.stringify(mentorshipGraph).replaceAll('<','\\u003c')));
await writeFile(path.join(root,'dist/mentorship.json'),JSON.stringify(mentorship,null,2)+'\n');
await writeFile(path.join(root,'dist/mentorship/index.md'),`# Mentorship · ${profile.name}\n\n${mentorship.groups.map(group=>`## ${group.title}\n\n${mentorship.people.filter(p=>p.group===group.id).map(p=>`### ${p.name}\n\n${p.role}${p.period?' · '+p.period:''}.${p.context?' '+p.context+'.':''}\n\n${p.privateResearch ? '- Shared research (private).\n' : ''}${sharedPapers(p).map(paper=>`- [${paper.title}](${paper.url}), ${paper.venue || 'Preprint'} ${paper.year}.`).join('\n')}`).join('\n\n')}`).join('\n\n')}\n`);
await cp(path.join(root, 'lefteris.jpg'), path.join(root, 'dist/lefteris.jpg'));
await writeFile(path.join(root, 'dist/profile.json'), JSON.stringify(profile, null, 2) + '\n');
await writeFile(path.join(root, 'dist/scholar.json'), JSON.stringify(scholar, null, 2) + '\n');
await writeFile(path.join(root, 'dist/research.json'), JSON.stringify(papers, null, 2) + '\n');
await writeFile(path.join(root, 'dist/media.json'), JSON.stringify(media, null, 2) + '\n');
await writeFile(path.join(root, 'dist/robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${base}sitemap.xml\n`);
await writeFile(path.join(root, 'dist/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[base,awardsURL,mentorshipURL,`${base}publications/`,...papers.map(p=>`${base}publications/${p.id}/`)].map(url=>`<url><loc>${url}</loc><lastmod>${profile.updatedAt}</lastmod></url>`).join('')}</urlset>\n`);
const llms = `# ${profile.name}\n\n> ${profile.description}\n\n${profile.name} leads distributed systems research at Mysten Labs / Sui. His work spans research leadership and technology transfer: translating between academic research, protocol design, applied cryptography, and the engineering of distributed systems that run in production. Previously an Assistant Professor at IST Austria and, before that, a Research Scientist at Facebook / Meta. PhD in Computer Science from EPFL; MEng from the National Technical University of Athens.\n\n## Research leadership\n\n${profile.leadership.map(role => `### ${role.organization}\n\n${role.role}. ${role.summary}`).join('\n\n')}\n\n## Research funding at IST Austria\n\n${profile.researchFunding.map(grant => `- ${grant.name}${grant.fullName ? ' (' + grant.fullName + ')' : ''}, ${grant.funder}, ${grant.role}.`).join('\n')}\n\n## Expertise\n\n${profile.expertise.join(', ')}.\n\n## Verified impact\n\n- Consensus: co-author of ByzCoin, OmniLedger, Narwhal and Tusk, Bullshark, Mysticeti, QuePaxa, and Sui Lutris. This research has been adopted in Sui. QuePaxa powers [Cloudflare’s experimental Meerkat consensus service](https://blog.cloudflare.com/choosing-quepaxa/).\n- Key and binary transparency: co-author of Parakeet, which informed WhatsApp's deployed key transparency system, and CHAINIAC, for transparent and verifiable software updates.\n- Storage: co-author of Walrus (CCS 2026), Tidehunter (VLDB 2026), and Proof of Availability & Retrieval in a Modular Blockchain Architecture (FC 2023).\n- Threshold cryptography: co-author of ADKG (CCS 2020), Practical ADKG (IEEE S&P 2022), practical high-threshold ADKG (USENIX Security 2023), and Calypso, and the randomness research underlying drand and Cloudflare's League of Entropy.\n\n## Google Scholar statistics\n\nAs of ${scholar.updatedAt}: ${scholar.allTime.citations.toLocaleString('en-US')} citations, h-index ${scholar.allTime.hIndex}, i10-index ${scholar.allTime.i10Index}. Since ${scholar.recent.since}: ${scholar.recent.citations.toLocaleString('en-US')} citations, h-index ${scholar.recent.hIndex}, i10-index ${scholar.recent.i10Index}. Source: [Google Scholar](${scholar.sourceUrl}). [Structured statistics](${base}scholar.json).\n\n## Sources and machine-readable records\n\n- [Publication pages](${base}publications/): Individual pages for every paper, with abstracts, resources, citations, and adoption notes.\n- [Students and mentorship](${base}mentorship/): Students, interns, and links to shared papers and preprints.\n- [Mentorship data](${base}mentorship.json): Structured mentorship and shared research records.\n- [Awards and honors](${base}awards/): Complete awards, fellowships, and academic recognition.\n- [Awards data](${base}awards.json): Full structured awards record.\n- [Professional profile](${base}profile.json): Current role, expertise, education, awards, contact and source links.\n- [Research archive](${base}research.json): Complete paper titles, authors, venues, years, and original links.\n- [Talks and authored writing](${base}media.json): Source links to recordings, talks, and articles.\n- [Google Scholar](${profile.links.scholar})\n- [DBLP](${profile.links.dblp})\n- [LinkedIn](${profile.links.linkedin})\n- [GitHub](${profile.links.github})\n\n## 2026 research\n\n${papers.filter(p=>p.year===2026).map(p=>`- [${p.title}](${p.url}): ${p.venue} 2026${p.recognition ? '; ' + p.recognition : ''}${p.presentation ? '; research presentation at SBC, as confirmed by the author' : ''}.`).join('\n')}\n\n## Contact\n\n${profile.email}\n\nLast updated: ${profile.updatedAt}. Current leadership responsibility confirmed by Lefteris Kokoris-Kogias.\n`;
await writeFile(path.join(root, 'dist/llms.txt'), llms);
await writeFile(path.join(root, 'dist/index.md'), `${llms}\n## Full research archive\n\n${papers.map(p=>`### [${p.title}](${base}publications/${p.id}/)\n\n${p.authors}. ${p.venue} ${p.year}.${p.authorNote ? ' ' + p.authorNote + '.' : ''}${p.recognition ? ' ' + p.recognition + '.' : ''}${p.presentation ? ' Research presentation.' : ''}\n\n[Original paper](${p.url || p.venueUrl})\n`).join('\n')}\n## Authored writing\n\n${media.writing.map(w=>`- [${w.title}](${w.url}), ${w.publisher}, ${w.date}.`).join('\n')}\n\n## Talks\n\n${[...media.talks,...media.additionalTalks].map(t=>`- [${t.title}](${t.url}), ${t.host}, ${t.year || t.date?.slice(0,4) || 'date not listed'}.`).join('\n')}\n`);
await writeFile(path.join(root, 'dist/.nojekyll'), '');
// Version assets so returning visitors receive layout and filtering updates.
const styleVersion = createHash('sha256').update(await readFile(path.join(root, 'src/styles.css'))).digest('hex').slice(0, 12);
const scriptVersion = createHash('sha256').update(await readFile(path.join(root, 'src/app.js'))).digest('hex').slice(0, 12);
for (const file of await readdir(path.join(root, 'dist'), { recursive: true })) {
  if (!file.endsWith('.html')) continue;
  const target = path.join(root, 'dist', file);
  const page = await readFile(target, 'utf8');
  await writeFile(target, page.replace(/href="([^"?]*styles\.css)(?:\?[^"]*)?"/g, `href="$1?v=${styleVersion}"`).replace(/src="([^"?]*app\.js)(?:\?[^"]*)?"/g, `src="$1?v=${scriptVersion}"`));
}

console.log(`Built dist/: ${papers.length} research entries, ${groupedTalks.size} talk groups (${allTalks.length} appearances), ${awards.length} awards, ${media.writing.length} articles, semantic HTML and structured discovery files.`);
