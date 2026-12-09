import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import jsPDF from 'jspdf';
import { PDFDocument, StandardFonts, rgb, PDFName, PDFString, type PDFFont } from 'pdf-lib';
import './AdminDashboard.css';

interface Candidate {
  id: string;
  created_at: string;
  first_name: string; last_name: string; email: string; contact_number: string;
  id_number: string; age: string; date_of_birth: string; physical_address: string;
  driver_license_code: string; social_security_number: string;
  smoking: string; alcohol: string; english_proficient: string;
  health_issues: string; criminal_record: string;
  marital_status: string; spouse_name: string; spouse_contact: string;
  spouse_email: string; spouse_dob: string; date_of_marriage: string; usa_relatives: string;
  nok_name: string; nok_relationship: string; nok_contact: string;
  nok_email: string; nok_address: string;
  passport_number: string; passport_issued: string; passport_expiry: string;
  previous_visa_application: string; visa_outcome: string;
  highest_education: string; tertiary_education: string;
  current_employer: string; current_start_date: string;
  current_contact_person: string; current_job_duties: string;
  previous_employer: string; previous_start_date: string;
  previous_end_date: string; previous_contact_person: string; previous_job_duties: string;
  tractors: string; combines: string; tillage_cultivation: string; silage_haymaking: string;
  sprayers: string; other_farm_equipment: string; earthmoving: string; trucks: string;
  other_skills: string; mechanical_skills: string; livestock_farming: string;
  crop_farming: string; irrigation_farming: string;
  doc_photo: string; doc_passport: string; doc_id: string;
  doc_drivers_licence: string; doc_h2a_visas: string; doc_criminal_record: string;
  other_qualifications: Qualification[] | null;
  is_complete: boolean;
  admin_note: string | null;
  is_blocked: boolean;
  blocked_reason: string | null;
  blocked_at: string | null;
}

// Must match public.normalize_identity() in the database.
function normalizeIdentity(v: string | null | undefined): string {
  return (v ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

// Application fields the profession/skills keyword search scans.
const SKILL_FIELDS: [keyof Candidate, string][] = [
  ['current_job_duties', 'Current Job Duties'],
  ['previous_job_duties', 'Previous Job Duties'],
  ['other_skills', 'Other Skills'],
  ['mechanical_skills', 'Mechanical Skills'],
  ['tertiary_education', 'Tertiary Education'],
  ['current_employer', 'Current Employer'],
  ['previous_employer', 'Previous Employer'],
  ['highest_education', 'Highest School Education'],
  ['tractors', 'Tractors'],
  ['combines', 'Combines / Harvesters'],
  ['tillage_cultivation', 'Tillage / Cultivation'],
  ['silage_haymaking', 'Silage / Haymaking'],
  ['sprayers', 'Sprayers'],
  ['other_farm_equipment', 'Other Farm Equipment'],
  ['earthmoving', 'Earthmoving Equipment'],
  ['trucks', 'Trucks'],
  ['livestock_farming', 'Livestock Farming'],
  ['crop_farming', 'Crop Farming'],
  ['irrigation_farming', 'Irrigation Farming'],
  ['driver_license_code', "Driver's Licence Code"],
  ['admin_note', 'Admin Note'],
];

interface SkillMatch {
  label: string;
  snippet: string;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Trims one common ending so a keyword finds its word family:
// boilermaker(s) → "boilermak" (boilermaking), welder → "weld" (welding), plumber → "plumb".
function stemKeyword(t: string): string {
  if (t.length <= 5) return t;
  for (const suffix of ['ers', 'ing', 'er', 's']) {
    if (t.endsWith(suffix) && t.length - suffix.length >= 4) return t.slice(0, -suffix.length);
  }
  return t;
}

// Commas separate keywords (all must match); spaces inside one are ignored so
// "boiler maker" behaves like "boilermaker". "Boilermakers, welder" → ["boilermak", "weld"]
function parseKeywords(input: string): string[] {
  return input
    .split(/[,;]+/)
    .map(t => stemKeyword(squash(t)))
    .filter(Boolean);
}

// Also matches across spaces/hyphens: "boilermaker" finds "boiler-maker" and "Boiler Maker".
function textHasTerm(text: string, term: string): boolean {
  return text.toLowerCase().includes(term) || squash(text).includes(term);
}

function makeSnippet(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  const at = terms.map(t => lower.indexOf(t)).filter(i => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, at - 40);
  const end = Math.min(text.length, at + 80);
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '');
}

// Every keyword must appear somewhere in the application; returns where each was found.
// null = not a match.
function findSkillMatches(c: Candidate, terms: string[]): SkillMatch[] | null {
  const sources: [string, string][] = SKILL_FIELDS
    .map(([field, label]) => [label, String(c[field] ?? '')] as [string, string])
    .concat(parseQualifications(c.other_qualifications).map(q => ['Qualification', q.title] as [string, string]))
    .filter(([, text]) => text.trim());

  if (!terms.every(term => sources.some(([, text]) => textHasTerm(text, term)))) return null;

  return sources
    .filter(([, text]) => terms.some(term => textHasTerm(text, term)))
    .map(([label, text]) => ({ label, snippet: makeSnippet(text, terms) }));
}

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  const pattern = new RegExp(`(${terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return (
    <>
      {text.split(pattern).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part))}
    </>
  );
}

type ShowFilter = 'all' | 'complete' | 'incomplete' | 'blocked';
type SortOption = 'recent' | 'newest' | 'oldest' | 'az' | 'za';

// candidateId → timestamp of when this browser last opened/edited them.
const RECENT_KEY = 'admin_recently_worked';

function loadRecentlyWorked(): Record<string, number> {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function compareCandidates(a: Candidate, b: Candidate, sortBy: SortOption, recent: Record<string, number>): number {
  const created = (c: Candidate) => (c.created_at ? new Date(c.created_at).getTime() : 0);
  const name = (c: Candidate) => `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim();
  switch (sortBy) {
    case 'recent':
      // Worked-on candidates first (latest at top), then everyone else newest first.
      return (recent[b.id] ?? 0) - (recent[a.id] ?? 0) || created(b) - created(a);
    case 'newest':
      return created(b) - created(a);
    case 'oldest':
      return created(a) - created(b);
    case 'az':
      return name(a).localeCompare(name(b), 'en', { sensitivity: 'base' });
    case 'za':
      return name(b).localeCompare(name(a), 'en', { sensitivity: 'base' });
  }
}

// Unblocked candidates whose ID or passport number matches a blocked candidate
// (e.g. the same person registered twice before being blocked).
function findBlockedMatches(candidates: Candidate[]): Map<string, Candidate> {
  const blockedBy = new Map<string, Candidate>();
  for (const c of candidates) {
    if (!c.is_blocked) continue;
    const id = normalizeIdentity(c.id_number);
    const pp = normalizeIdentity(c.passport_number);
    if (id) blockedBy.set('id:' + id, c);
    if (pp) blockedBy.set('pp:' + pp, c);
  }
  const matches = new Map<string, Candidate>();
  for (const c of candidates) {
    if (c.is_blocked) continue;
    const id = normalizeIdentity(c.id_number);
    const pp = normalizeIdentity(c.passport_number);
    const hit = (id && blockedBy.get('id:' + id)) || (pp && blockedBy.get('pp:' + pp));
    if (hit) matches.set(c.id, hit);
  }
  return matches;
}

interface Qualification {
  title: string;
  url: string;
}

function parseQualifications(raw: Qualification[] | null | undefined): Qualification[] {
  return Array.isArray(raw) ? raw.filter(q => q && q.title && q.url) : [];
}

function Field({ label, value }: { label: string; value: string | undefined }) {
  if (!value) return null;
  return (
    <div className="detail-field">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{value}</span>
    </div>
  );
}

function DocLink({ label, url }: { label: string; url: string | undefined }) {
  if (!url) return null;
  return (
    <div className="detail-field">
      <span className="detail-label">{label}</span>
      <a href={url} target="_blank" rel="noopener noreferrer" className="doc-link">View document ↗</a>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="detail-section">
      <h3 className="detail-section-title">{title}</h3>
      <div className="detail-fields">{children}</div>
    </div>
  );
}

async function exportToPdf(c: Candidate) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = 210;
  const margin = 18;
  const colW = (pageW - margin * 2) / 2;
  let y = 0;

  // NS Pinnacle brand colours
  const GREEN_DARK = '#1b5e20';
  const GREEN      = '#2e7d32';
  const GOLD       = '#c8a84b';
  const GREY       = '#888888';
  const LINE       = '#d4e8d4';

  function hexToRgb(hex: string): [number, number, number] {
    return [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16)];
  }

  // Fetch logo and shrink it — the source PNG is ~2.3 MB, but it's printed at
  // 24 mm square, so 300 px is plenty (≈300 dpi) and only a few KB.
  let logoDataUrl: string | null = null;
  try {
    const res = await fetch('/images/ns-logo.png');
    const blob = await res.blob();
    const img = await loadImage(blob);
    const size = 300;
    const canvas = document.createElement('canvas');
    const s = Math.min(size / img.naturalWidth, size / img.naturalHeight, 1);
    canvas.width = Math.round(img.naturalWidth * s);
    canvas.height = Math.round(img.naturalHeight * s);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    logoDataUrl = canvas.toDataURL('image/png');
  } catch { /* logo unavailable — skip it */ }

  function checkPage(needed = 10) {
    if (y + needed > 275) {
      doc.addPage();
      y = margin;
    }
  }

  function drawHeader() {
    // Green banner
    doc.setFillColor(...hexToRgb(GREEN_DARK));
    doc.rect(0, 0, pageW, 28, 'F');

    // Gold accent stripe
    doc.setFillColor(...hexToRgb(GOLD));
    doc.rect(0, 28, pageW, 1.5, 'F');

    // Logo (square, top-left of banner)
    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'PNG', margin, 2, 24, 24, 'ns-logo', 'FAST');
    }

    // Title text to the right of the logo
    const textX = logoDataUrl ? margin + 28 : margin;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text('NS Pinnacle Recruit', textX, 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...hexToRgb(GOLD));
    doc.text('Candidate Profile', textX, 21);

    y = 38;
  }

  function drawCandidateHeader() {
    doc.setFillColor(240, 248, 240);
    doc.roundedRect(margin, y, pageW - margin * 2, 22, 3, 3, 'F');
    doc.setDrawColor(...hexToRgb(GREEN));
    doc.setLineWidth(0.5);
    doc.roundedRect(margin, y, pageW - margin * 2, 22, 3, 3, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...hexToRgb(GREEN_DARK));
    doc.text(`${c.first_name} ${c.last_name}`, margin + 4, y + 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...hexToRgb(GREY));
    doc.text(`${c.email}   ·   Registered ${new Date(c.created_at).toLocaleDateString('en-ZA')}`, margin + 4, y + 17);
    y += 28;
  }

  function drawSectionTitle(title: string) {
    checkPage(14);
    doc.setFillColor(...hexToRgb(GREEN));
    doc.rect(margin, y, pageW - margin * 2, 7.5, 'F');
    // Gold left accent bar
    doc.setFillColor(...hexToRgb(GOLD));
    doc.rect(margin, y, 3, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text(title.toUpperCase(), margin + 6, y + 5.2);
    y += 11;
  }

  // Fields that wrap to more lines than this are too tall for the two-up
  // column layout to paginate safely as one atomic block (a single
  // doc.text(lines, ...) call cannot itself break across pages — any line
  // that ends up past the page's printable area is drawn off the physical
  // page and is simply gone from the PDF, hidden under/below the footer).
  // These get rendered full-width instead, with every line checked for a
  // page break individually, so long free-text answers can never overflow.
  const LONG_LINE_THRESHOLD = 4;

  function drawShortRow(rowFields: { label: string; value: string | undefined }[]) {
    // Set the value rendering font BEFORE splitTextToSize so the line-wrap
    // calculation matches what jsPDF will actually render (9pt normal).
    // Without this the split runs at whatever font was last set (7.5pt bold
    // from the previous label), producing too few lines and an underestimated
    // rowHeight — causing the value to overflow into the footer.
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const row = rowFields.map(f => ({
      field: f,
      lines: doc.splitTextToSize(f.value!, colW - 4) as string[],
    }));
    const maxLines = Math.max(...row.map(r => r.lines.length), 1);
    const rowHeight = 13 + (maxLines > 1 ? (maxLines - 1) * 5 : 0);

    // Page-break check against the row's actual running position — not
    // the section's stale starting y — so tall/wrapped rows near the
    // bottom of a page move to a new page instead of overflowing it.
    // Threshold is 265 (not 275) to keep a safe gap above the footer bar.
    if (y + rowHeight > 265) {
      doc.addPage();
      y = margin;
    }

    row.forEach(({ field, lines }, col) => {
      const x = margin + col * colW;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...hexToRgb(GREY));
      doc.text(field.label.toUpperCase(), x, y + 4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(34, 34, 34);
      doc.text(lines, x, y + 9);
    });

    y += rowHeight;
  }

  function drawFullWidthField(field: { label: string; value: string | undefined }) {
    const fullW = pageW - margin * 2 - 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(field.value!, fullW) as string[];
    const lineHeight = 5;

    if (y + 9 > 265) {
      doc.addPage();
      y = margin;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...hexToRgb(GREY));
    doc.text(field.label.toUpperCase(), margin, y + 4);
    y += 9;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(34, 34, 34);
    // Checked and paginated one line at a time — unlike the short-row path,
    // this is what actually lets a very long answer (a whole paragraph of
    // job duties, say) span as many pages as it needs without losing text.
    for (const line of lines) {
      if (y + lineHeight > 265) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += lineHeight;
    }
    y += 4;
  }

  function drawFields(fields: { label: string; value: string | undefined }[]) {
    const filled = fields.filter(f => f.value);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const prepared = filled.map(f => ({
      field: f,
      colLines: doc.splitTextToSize(f.value!, colW - 4) as string[],
    }));

    let i = 0;
    while (i < prepared.length) {
      if (prepared[i].colLines.length > LONG_LINE_THRESHOLD) {
        drawFullWidthField(prepared[i].field);
        i += 1;
        continue;
      }
      const rowFields = [prepared[i].field];
      if (prepared[i + 1] && prepared[i + 1].colLines.length <= LONG_LINE_THRESHOLD) {
        rowFields.push(prepared[i + 1].field);
        i += 2;
      } else {
        i += 1;
      }
      drawShortRow(rowFields);
    }

    doc.setDrawColor(...hexToRgb(LINE));
    doc.setLineWidth(0.3);
    doc.line(margin, y, pageW - margin, y);
    y += 6;
  }

  function documentList(): { label: string; url: string | undefined }[] {
    // Fixed document slots always appear — even when not yet uploaded — so
    // legally-sensitive items like the SAPS check and visa copies are never
    // silently absent from the export.
    const docs: { label: string; url: string | undefined }[] = [
      { label: 'Head & Shoulder Photo', url: c.doc_photo },
      { label: 'Passport Copy', url: c.doc_passport },
      { label: 'ID Document', url: c.doc_id },
      { label: "Driver's Licence", url: c.doc_drivers_licence },
      { label: 'SAPS Criminal Record Check', url: c.doc_criminal_record },
    ];

    if (c.doc_h2a_visas) {
      c.doc_h2a_visas.split(',').forEach((u, i) => {
        docs.push({ label: `H-2A Visa Copy ${i + 1}`, url: u.trim() });
      });
    } else {
      docs.push({ label: 'H-2A Visa Copy', url: undefined });
    }

    parseQualifications(c.other_qualifications).forEach(q => {
      docs.push({ label: q.title, url: q.url });
    });

    return docs;
  }

  function drawDocuments() {
    const docs = documentList();
    drawSectionTitle('Uploaded Documents');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...hexToRgb(GREY));
    doc.text('Full copies of the documents below are attached on the following pages.', margin, y + 3);
    y += 8;
    docs.forEach(d => {
      checkPage(8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      if (d.url) {
        doc.setTextColor(...hexToRgb(GREEN));
        doc.text(`•  ${d.label}`, margin, y + 4);
      } else {
        doc.setTextColor(...hexToRgb(GREY));
        doc.text(`•  ${d.label}  (not yet uploaded)`, margin, y + 4);
      }
      y += 7;
    });
    y += 4;
  }

  function drawFooter() {
    const totalPages = (doc as jsPDF & { internal: { getNumberOfPages(): number } }).internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      // Footer bar
      doc.setFillColor(...hexToRgb(GREEN_DARK));
      doc.rect(0, 285, pageW, 12, 'F');
      doc.setFontSize(7.5);
      doc.setTextColor(...hexToRgb(GOLD));
      doc.text(`Generated ${new Date().toLocaleString('en-ZA')}`, margin, 292);
      doc.text(`Page ${i} of ${totalPages}`, pageW - margin, 292, { align: 'right' });
    }
  }

  drawHeader();
  drawCandidateHeader();

  drawSectionTitle('Personal Information');
  drawFields([
    { label: 'First Name', value: c.first_name },
    { label: 'Last Name', value: c.last_name },
    { label: 'Email', value: c.email },
    { label: 'Contact Number', value: c.contact_number },
    { label: 'ID Number', value: c.id_number },
    { label: 'Age', value: c.age },
    { label: 'Date of Birth', value: c.date_of_birth },
    { label: 'Physical Address', value: c.physical_address },
    { label: "Driver's Licence Code", value: c.driver_license_code },
    { label: 'Social Security Number', value: c.social_security_number },
  ]);

  drawSectionTitle('Lifestyle & Health');
  drawFields([
    { label: 'Smoking', value: c.smoking },
    { label: 'Alcohol', value: c.alcohol },
    { label: 'English Proficient', value: c.english_proficient },
    { label: 'Health Issues', value: c.health_issues },
    { label: 'Criminal Record', value: c.criminal_record },
  ]);

  drawSectionTitle('Family Information');
  drawFields([
    { label: 'Marital Status', value: c.marital_status },
    { label: 'USA Relatives', value: c.usa_relatives },
    { label: 'Spouse Name', value: c.spouse_name },
    { label: 'Spouse Contact', value: c.spouse_contact },
    { label: 'Spouse Email', value: c.spouse_email },
    { label: 'Spouse DOB', value: c.spouse_dob },
    { label: 'Date of Marriage', value: c.date_of_marriage },
  ]);

  drawSectionTitle('Next of Kin');
  drawFields([
    { label: 'Full Name', value: c.nok_name },
    { label: 'Relationship', value: c.nok_relationship },
    { label: 'Contact Number', value: c.nok_contact },
    { label: 'Email', value: c.nok_email },
    { label: 'Physical Address', value: c.nok_address },
  ]);

  drawSectionTitle('Passport & Visa');
  drawFields([
    { label: 'Passport Number', value: c.passport_number },
    { label: 'Passport Issued', value: c.passport_issued },
    { label: 'Passport Expiry', value: c.passport_expiry },
    { label: 'Previous Visa Application', value: c.previous_visa_application },
    { label: 'Visa Outcome', value: c.visa_outcome },
  ]);

  drawSectionTitle('Education & Employment');
  drawFields([
    { label: 'Highest School Education', value: c.highest_education },
    { label: 'Tertiary Education', value: c.tertiary_education },
    { label: 'Current Employer', value: c.current_employer },
    { label: 'Current Start Date', value: c.current_start_date },
    { label: 'Current Contact Person', value: c.current_contact_person },
    { label: 'Current Job Duties', value: c.current_job_duties },
    { label: 'Previous Employer', value: c.previous_employer },
    { label: 'Previous Start Date', value: c.previous_start_date },
    { label: 'Previous End Date', value: c.previous_end_date },
    { label: 'Previous Contact Person', value: c.previous_contact_person },
    { label: 'Previous Job Duties', value: c.previous_job_duties },
  ]);

  drawSectionTitle('Equipment & Machinery Experience');
  drawFields([
    { label: 'Tractors', value: c.tractors },
    { label: 'Combines / Harvesters', value: c.combines },
    { label: 'Tillage / Cultivation', value: c.tillage_cultivation },
    { label: 'Silage / Haymaking', value: c.silage_haymaking },
    { label: 'Sprayers', value: c.sprayers },
    { label: 'Other Farm Equipment', value: c.other_farm_equipment },
    { label: 'Earthmoving Equipment', value: c.earthmoving },
    { label: 'Trucks', value: c.trucks },
  ]);

  drawSectionTitle('Additional Skills');
  drawFields([
    { label: 'Other Skills', value: c.other_skills },
    { label: 'Mechanical Skills', value: c.mechanical_skills },
    { label: 'Livestock Farming', value: c.livestock_farming },
    { label: 'Crop Farming', value: c.crop_farming },
    { label: 'Irrigation Farming', value: c.irrigation_farming },
  ]);

  const docs = documentList();
  drawDocuments();
  drawFooter();

  // Merge the actual uploaded documents (images/PDFs) in as full pages
  const finalPdf = await PDFDocument.load(doc.output('arraybuffer'));
  const labelFont = await finalPdf.embedFont(StandardFonts.HelveticaBold);
  const [GREEN_R, GREEN_G, GREEN_B] = hexToRgb(GREEN_DARK).map(v => v / 255);
  const [GOLD_R, GOLD_G, GOLD_B] = hexToRgb(GOLD).map(v => v / 255);

  for (const d of docs) {
    await appendDocumentPages(finalPdf, labelFont, d.label, d.url, {
      GREEN_R, GREEN_G, GREEN_B, GOLD_R, GOLD_G, GOLD_B,
    });
  }

  const mergedBytes = await finalPdf.save();
  const blob = new Blob([mergedBytes as BlobPart], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = `NS-Pinnacle-${c.first_name}-${c.last_name}.pdf`;
  a.click();
  URL.revokeObjectURL(blobUrl);
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const blobUrl = URL.createObjectURL(blob);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Browser could not decode image'));
    el.src = blobUrl;
  }).finally(() => URL.revokeObjectURL(blobUrl));
}

// Decode any browser-readable image, scale it so its long edge is at most
// `maxDim` px, and re-encode as JPEG. Transparent areas are filled white
// (JPEG has no alpha, and documents are printed on white anyway).
async function compressImage(bytes: ArrayBuffer, contentType: string, maxDim: number, quality: number): Promise<ArrayBuffer> {
  const img = await loadImage(new Blob([bytes], { type: contentType || 'image/jpeg' }));
  const scale = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight, 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('JPEG encode failed'))), 'image/jpeg', quality),
  );
  return blob.arrayBuffer();
}

// Render every page of a PDF to a JPEG (long edge ≤ maxDim px). Returns each
// page's JPEG bytes plus its original size in PDF points, so the replacement
// page keeps the same dimensions. pdf.js is loaded on demand so it only
// downloads when an admin actually exports.
async function rasterizePdf(bytes: ArrayBuffer, maxDim: number, quality: number) {
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  // pdf.js takes ownership of (detaches) the buffer it's given — pass a copy.
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  const out: { jpeg: ArrayBuffer; width: number; height: number }[] = [];
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(maxDim / Math.max(base.width, base.height), 3);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('JPEG encode failed'))), 'image/jpeg', quality),
      );
      out.push({ jpeg: await blob.arrayBuffer(), width: base.width, height: base.height });
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }
  return out;
}

async function appendDocumentPages(
  finalPdf: PDFDocument,
  labelFont: PDFFont,
  label: string,
  url: string | undefined,
  colors: { GREEN_R: number; GREEN_G: number; GREEN_B: number; GOLD_R: number; GOLD_G: number; GOLD_B: number },
) {
  const A4: [number, number] = [595.28, 841.89];

  function drawLabelBanner(page: ReturnType<PDFDocument['addPage']>, text: string) {
    const { width } = page.getSize();
    page.drawRectangle({ x: 0, y: page.getHeight() - 26, width, height: 26, color: rgb(colors.GREEN_R, colors.GREEN_G, colors.GREEN_B) });
    page.drawRectangle({ x: 0, y: page.getHeight() - 27.5, width, height: 1.5, color: rgb(colors.GOLD_R, colors.GOLD_G, colors.GOLD_B) });
    page.drawText(text.toUpperCase(), {
      x: 18,
      y: page.getHeight() - 17,
      size: 10,
      font: labelFont,
      color: rgb(1, 1, 1),
    });
  }

  if (!url) {
    const page = finalPdf.addPage(A4);
    drawLabelBanner(page, label);
    page.drawText('This document has not been uploaded yet.', { x: 30, y: A4[1] - 70, size: 11, font: labelFont });
    return;
  }

  try {
    // Fetch via a server-side proxy to avoid CORS restrictions on Supabase
    // storage URLs when the request comes from a browser on the Netlify domain.
    // Falls back to a direct fetch so local dev (vite dev, no proxy) still works.
    const token = sessionStorage.getItem('admin_token') ?? '';
    const proxyUrl = `/.netlify/functions/proxy-doc?url=${encodeURIComponent(url)}`;
    let res: Response | null = null;
    try {
      res = await fetch(proxyUrl, { headers: { Authorization: `Bearer ${token}` } });
    } catch {
      // Proxy not available (local dev) — will try direct fetch below
    }
    if (!res || !res.ok) {
      res = await fetch(url);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') ?? '';
    const bytes = await res.arrayBuffer();
    const ext = (url.split('?')[0].split('.').pop() ?? '').toLowerCase();
    // Prefer the server-reported content type over the URL's file extension —
    // the extension comes from whatever name the uploader's device gave the
    // file and doesn't always match the actual bytes.
    const isPdf = contentType.includes('pdf') || (!contentType && ext === 'pdf');

    let embedded = false;

    if (isPdf) {
      try {
        const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
        // Heavy PDFs (> ~400 KB per page) are almost always scans/photos
        // saved as PDF. Re-render those pages as compressed JPEGs. Light PDFs
        // (real text documents) are copied as-is so their text stays sharp
        // and selectable.
        const perPage = bytes.byteLength / Math.max(1, srcPdf.getPageCount());
        if (perPage > 400 * 1024) {
          try {
            const pages = await rasterizePdf(bytes, 1600, 0.72);
            for (let i = 0; i < pages.length; i++) {
              const { jpeg, width, height } = pages[i];
              const img = await finalPdf.embedJpg(jpeg);
              const page = finalPdf.addPage([width, height]);
              page.drawImage(img, { x: 0, y: 0, width, height });
              if (i === 0) drawLabelBanner(page, label);
            }
            embedded = true;
          } catch (err) {
            console.warn(`Could not compress PDF "${label}", embedding original:`, err);
          }
        }
        if (!embedded) {
          const copiedPages = await finalPdf.copyPages(srcPdf, srcPdf.getPageIndices());
          copiedPages.forEach((p, i) => {
            finalPdf.addPage(p);
            if (i === 0) drawLabelBanner(p, label);
          });
          embedded = true;
        }
      } catch {
        // PDF parse failed — bytes are probably an image with a wrong/missing
        // content-type header. Fall through and try image embedding below.
      }
    }

    if (!embedded) {
      // Phone photos are often 4000×3000 px / 3–5 MB (and PNGs far more), but
      // they print inside an A4 page — so always downscale and re-encode as
      // JPEG. 1600 px on the long edge ≈ 190 dpi on A4: still sharp for IDs
      // and passports, but typically 200–400 KB instead of several MB.
      let image;
      try {
        const jpegBuf = await compressImage(bytes, contentType, 1600, 0.72);
        image = await finalPdf.embedJpg(jpegBuf);
      } catch {
        // Browser couldn't decode it — fall back to embedding the raw bytes.
        try { image = await finalPdf.embedJpg(bytes); } catch { /* not JPEG */ }
        if (!image) image = await finalPdf.embedPng(bytes);
      }

      const page = finalPdf.addPage(A4);
      const margin = 30;
      const topOffset = 40;
      const maxW = A4[0] - margin * 2;
      const maxH = A4[1] - margin - topOffset;
      const scale = Math.min(maxW / image!.width, maxH / image!.height, 1);
      const w = image!.width * scale;
      const h = image!.height * scale;
      page.drawImage(image!, { x: (A4[0] - w) / 2, y: (A4[1] - topOffset - h) / 2, width: w, height: h });
      drawLabelBanner(page, label);
    }
  } catch (err) {
    // Document couldn't be fetched/embedded (e.g. an unsupported image format
    // like HEIC/WEBP, or a network error) — add a fallback page noting the
    // issue and a direct link, instead of silently dropping it.
    console.error(`Failed to embed document "${label}":`, err);
    const page = finalPdf.addPage(A4);
    drawLabelBanner(page, label);
    page.drawText('This document could not be embedded automatically.', { x: 30, y: A4[1] - 70, size: 11, font: labelFont, color: rgb(0.1, 0.1, 0.1) });
    page.drawText('The file may be in HEIC format. Please re-upload as JPEG or PDF.', { x: 30, y: A4[1] - 86, size: 9, font: labelFont, color: rgb(0.5, 0.5, 0.5) });
    page.drawText('Tap / click to open the document directly:', { x: 30, y: A4[1] - 108, size: 10, font: labelFont, color: rgb(0.1, 0.1, 0.1) });
    // Truncate URL for display only — the annotation carries the full URL
    const displayUrl = url.length > 90 ? url.slice(0, 87) + '…' : url;
    page.drawText(displayUrl, { x: 30, y: A4[1] - 124, size: 8, font: labelFont, color: rgb(colors.GREEN_R, colors.GREEN_G, colors.GREEN_B) });
    // Clickable hyperlink annotation over the URL text
    const linkAnnot = finalPdf.context.obj({
      Type: 'Annot', Subtype: 'Link',
      Rect: [30, A4[1] - 132, A4[0] - 30, A4[1] - 114],
      Border: [0, 0, 0],
      A: finalPdf.context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(url) }),
    });
    page.node.set(PDFName.of('Annots'), finalPdf.context.obj([linkAnnot]));
  }
}

type DocField = 'doc_photo' | 'doc_passport' | 'doc_id' | 'doc_drivers_licence' | 'doc_criminal_record' | 'doc_h2a_visas';

// HEIC/HEIF excluded — pdf-lib cannot embed them and most Windows browsers
// lack the codec to canvas-convert them. Accepted: JPEG, PNG, PDF only.
const ACCEPTED_IMAGES = 'image/jpeg,image/png';
const ACCEPTED_DOCS = `application/pdf,${ACCEPTED_IMAGES}`;

const DOC_TYPES: { label: string; field: DocField; folder: string; accept: string }[] = [
  { label: 'Head & Shoulder Photo', field: 'doc_photo', folder: 'photo', accept: ACCEPTED_IMAGES },
  { label: 'Passport Copy', field: 'doc_passport', folder: 'passport', accept: ACCEPTED_DOCS },
  { label: 'ID Document', field: 'doc_id', folder: 'id', accept: ACCEPTED_DOCS },
  { label: "Driver's Licence", field: 'doc_drivers_licence', folder: 'drivers-licence', accept: ACCEPTED_DOCS },
  { label: 'SAPS Criminal Record Check', field: 'doc_criminal_record', folder: 'criminal-record', accept: ACCEPTED_DOCS },
];

async function uploadDocForCandidate(
  candidateId: string,
  folder: string,
  field: DocField,
  file: File,
  multi = false,
): Promise<string> {
  const token = sessionStorage.getItem('admin_token') ?? '';

  const signRes = await fetch('/.netlify/functions/admin-upload-doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'sign', candidateId, folder, filename: file.name }),
  });
  if (!signRes.ok) throw new Error((await signRes.json().catch(() => null))?.error ?? 'Failed to get upload URL');
  const { path, token: uploadToken } = await signRes.json();

  const { error: uploadError } = await supabase.storage
    .from('candidate-documents')
    .uploadToSignedUrl(path, uploadToken, file);
  if (uploadError) throw new Error(uploadError.message);

  const { data } = supabase.storage.from('candidate-documents').getPublicUrl(path);

  const commitRes = await fetch('/.netlify/functions/admin-upload-doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'commit', candidateId, field, url: data.publicUrl, multi }),
  });
  if (!commitRes.ok) throw new Error((await commitRes.json().catch(() => null))?.error ?? 'Failed to save document reference');
  const { value } = await commitRes.json();
  return value as string;
}

async function uploadQualificationForCandidate(
  candidateId: string,
  title: string,
  file: File,
): Promise<Qualification[]> {
  const token = sessionStorage.getItem('admin_token') ?? '';

  const signRes = await fetch('/.netlify/functions/admin-upload-doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'sign', candidateId, folder: 'qualifications', filename: file.name }),
  });
  if (!signRes.ok) throw new Error((await signRes.json().catch(() => null))?.error ?? 'Failed to get upload URL');
  const { path, token: uploadToken } = await signRes.json();

  const { error: uploadError } = await supabase.storage
    .from('candidate-documents')
    .uploadToSignedUrl(path, uploadToken, file);
  if (uploadError) throw new Error(uploadError.message);

  const { data } = supabase.storage.from('candidate-documents').getPublicUrl(path);

  const commitRes = await fetch('/.netlify/functions/admin-upload-doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'commit', candidateId, field: 'other_qualifications', url: data.publicUrl, title }),
  });
  if (!commitRes.ok) throw new Error((await commitRes.json().catch(() => null))?.error ?? 'Failed to save qualification');
  const { value } = await commitRes.json();
  return value as Qualification[];
}

function BlockPanel({ c, matchedBlocked, onUpdate }: { c: Candidate; matchedBlocked?: Candidate; onUpdate: (updated: Candidate) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(action: 'block' | 'unblock') {
    if (action === 'block' && !reason.trim()) {
      setError('Please enter a reason.');
      return;
    }
    if (action === 'unblock' && !window.confirm(`Unblock ${c.first_name} ${c.last_name}? They will be able to sign in again, and their ID / passport number will be allowed to register.`)) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const token = sessionStorage.getItem('admin_token') ?? '';
      const res = await fetch('/.netlify/functions/admin-block-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ candidateId: c.id, action, reason: reason.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? res.statusText);
        return;
      }
      onUpdate({ ...c, is_blocked: body.is_blocked, blocked_reason: body.blocked_reason, blocked_at: body.blocked_at });
      setOpen(false);
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  if (c.is_blocked) {
    return (
      <div className="block-panel block-panel-blocked">
        <div className="block-panel-body">
          <strong>⛔ Blocked{c.blocked_at ? ` on ${new Date(c.blocked_at).toLocaleDateString('en-ZA')}` : ''}</strong>
          {c.blocked_reason && <p className="block-panel-reason">{c.blocked_reason}</p>}
          <p className="block-panel-hint">This candidate cannot sign in, and their ID / passport number cannot be used to register again.</p>
          {error && <p className="block-panel-error">{error}</p>}
        </div>
        <button className="block-panel-btn unblock" disabled={busy} onClick={() => submit('unblock')}>
          {busy ? 'Working…' : 'Unblock'}
        </button>
      </div>
    );
  }

  return (
    <div className="block-panel">
      {matchedBlocked && (
        <p className="block-panel-warning">
          ⚠ This candidate's ID or passport number matches blocked candidate {matchedBlocked.first_name} {matchedBlocked.last_name}.
        </p>
      )}
      {!open ? (
        <button className="block-panel-btn" onClick={() => setOpen(true)}>⚑ Flag &amp; Block Candidate</button>
      ) : (
        <div className="block-panel-form">
          <label>Reason for blocking (staff only — the candidate never sees this)</label>
          <textarea
            value={reason}
            onChange={e => setReason(e.target.value)}
            rows={3}
            placeholder="e.g. Absconded from employer in USA, March 2026"
          />
          <p className="block-panel-hint">
            Blocking stops this candidate signing in and blocks
            {c.id_number ? ` ID number ${c.id_number}` : ''}{c.id_number && c.passport_number ? ' and' : ''}{c.passport_number ? ` passport ${c.passport_number}` : ''}
            {!c.id_number && !c.passport_number ? ' their account (no ID or passport number on file)' : ''} from registering again.
          </p>
          {error && <p className="block-panel-error">{error}</p>}
          <div className="block-panel-actions">
            <button className="block-panel-btn" disabled={busy} onClick={() => submit('block')}>
              {busy ? 'Blocking…' : 'Confirm Block'}
            </button>
            <button className="block-panel-cancel" disabled={busy} onClick={() => { setOpen(false); setError(''); }}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

type EditableKey = keyof Omit<Candidate,
  'id' | 'created_at' | 'is_complete' | 'admin_note' | 'other_qualifications' |
  'is_blocked' | 'blocked_reason' | 'blocked_at' |
  'doc_photo' | 'doc_passport' | 'doc_id' | 'doc_drivers_licence' | 'doc_h2a_visas' | 'doc_criminal_record'>;

interface EditFieldDef {
  key: EditableKey;
  label: string;
  type?: 'text' | 'email' | 'date' | 'textarea' | 'select';
  options?: { value: string; label: string }[];
  full?: boolean;
}

const YES_NO = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];

const EDIT_SECTIONS: { title: string; fields: EditFieldDef[] }[] = [
  {
    title: 'Personal Information',
    fields: [
      { key: 'first_name', label: 'First Name *' },
      { key: 'last_name', label: 'Last Name *' },
      { key: 'email', label: 'Email', type: 'email' },
      { key: 'contact_number', label: 'Contact Number *' },
      { key: 'id_number', label: 'ID Number' },
      { key: 'age', label: 'Age' },
      { key: 'date_of_birth', label: 'Date of Birth', type: 'date' },
      { key: 'driver_license_code', label: "Driver's Licence Code" },
      { key: 'social_security_number', label: 'Social Security Number' },
      { key: 'physical_address', label: 'Physical Address', type: 'textarea', full: true },
    ],
  },
  {
    title: 'Lifestyle & Health',
    fields: [
      { key: 'smoking', label: 'Smoking', type: 'select', options: [...YES_NO, { value: 'vape', label: 'Vape' }] },
      { key: 'alcohol', label: 'Alcohol', type: 'select', options: YES_NO },
      { key: 'english_proficient', label: 'English Proficient', type: 'select', options: YES_NO },
      { key: 'health_issues', label: 'Health Issues', type: 'textarea', full: true },
      { key: 'criminal_record', label: 'Criminal Record', type: 'textarea', full: true },
    ],
  },
  {
    title: 'Family Information',
    fields: [
      {
        key: 'marital_status', label: 'Marital Status', type: 'select',
        options: ['Single', 'Married', 'Divorced', 'Widowed'].map(s => ({ value: s.toLowerCase(), label: s })),
      },
      { key: 'usa_relatives', label: 'USA Relatives', type: 'select', options: YES_NO },
      { key: 'spouse_name', label: 'Spouse Name' },
      { key: 'spouse_contact', label: 'Spouse Contact' },
      { key: 'spouse_email', label: 'Spouse Email', type: 'email' },
      { key: 'spouse_dob', label: 'Spouse DOB', type: 'date' },
      { key: 'date_of_marriage', label: 'Date of Marriage', type: 'date' },
    ],
  },
  {
    title: 'Next of Kin',
    fields: [
      { key: 'nok_name', label: 'Full Name' },
      { key: 'nok_relationship', label: 'Relationship' },
      { key: 'nok_contact', label: 'Contact Number' },
      { key: 'nok_email', label: 'Email', type: 'email' },
      { key: 'nok_address', label: 'Physical Address', type: 'textarea', full: true },
    ],
  },
  {
    title: 'Passport & Visa',
    fields: [
      { key: 'passport_number', label: 'Passport Number' },
      { key: 'passport_issued', label: 'Passport Issued', type: 'date' },
      { key: 'passport_expiry', label: 'Passport Expiry', type: 'date' },
      {
        key: 'visa_outcome', label: 'Visa Outcome', type: 'select',
        options: [{ value: 'approved', label: 'Approved' }, { value: 'denied', label: 'Denied' }, { value: 'na', label: 'N/A' }],
      },
      { key: 'previous_visa_application', label: 'Previous Visa Application', type: 'textarea', full: true },
    ],
  },
  {
    title: 'Education & Employment',
    fields: [
      { key: 'highest_education', label: 'Highest School Education' },
      { key: 'tertiary_education', label: 'Tertiary Education' },
      { key: 'current_employer', label: 'Current Employer' },
      { key: 'current_start_date', label: 'Current Start Date', type: 'date' },
      { key: 'current_contact_person', label: 'Current Contact Person' },
      { key: 'current_job_duties', label: 'Current Job Duties', type: 'textarea', full: true },
      { key: 'previous_employer', label: 'Previous Employer' },
      { key: 'previous_contact_person', label: 'Previous Contact Person' },
      { key: 'previous_start_date', label: 'Previous Start Date', type: 'date' },
      { key: 'previous_end_date', label: 'Previous End Date', type: 'date' },
      { key: 'previous_job_duties', label: 'Previous Job Duties', type: 'textarea', full: true },
    ],
  },
  {
    title: 'Equipment & Machinery Experience',
    fields: [
      { key: 'tractors', label: 'Tractors', type: 'textarea' },
      { key: 'combines', label: 'Combines / Harvesters', type: 'textarea' },
      { key: 'tillage_cultivation', label: 'Tillage / Cultivation', type: 'textarea' },
      { key: 'silage_haymaking', label: 'Silage / Haymaking', type: 'textarea' },
      { key: 'sprayers', label: 'Sprayers', type: 'textarea' },
      { key: 'other_farm_equipment', label: 'Other Farm Equipment', type: 'textarea' },
      { key: 'earthmoving', label: 'Earthmoving Equipment', type: 'textarea' },
      { key: 'trucks', label: 'Trucks', type: 'textarea' },
    ],
  },
  {
    title: 'Additional Skills',
    fields: [
      { key: 'other_skills', label: 'Other Skills', type: 'textarea' },
      { key: 'mechanical_skills', label: 'Mechanical Skills', type: 'textarea' },
      { key: 'livestock_farming', label: 'Livestock Farming', type: 'textarea' },
      { key: 'crop_farming', label: 'Crop Farming', type: 'textarea' },
      { key: 'irrigation_farming', label: 'Irrigation Farming', type: 'textarea' },
    ],
  },
];

function toDraft(c: Candidate): Record<EditableKey, string> {
  const draft = {} as Record<EditableKey, string>;
  for (const s of EDIT_SECTIONS) {
    for (const f of s.fields) {
      const raw = c[f.key] ?? '';
      draft[f.key] = f.type === 'date' ? String(raw).slice(0, 10) : String(raw);
    }
  }
  return draft;
}

function CandidateEditForm({ c, onCancel, onSaved }: { c: Candidate; onCancel: () => void; onSaved: (updated: Candidate) => void }) {
  const [draft, setDraft] = useState<Record<EditableKey, string>>(() => toDraft(c));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const original = toDraft(c);
  const changedKeys = (Object.keys(draft) as EditableKey[]).filter(k => draft[k] !== original[k]);

  async function handleSave() {
    setError('');
    if (!draft.first_name.trim() || !draft.last_name.trim()) { setError('First and last name are required.'); return; }
    if (!draft.contact_number.trim()) { setError('Contact number is required.'); return; }
    if (changedKeys.length === 0) { onCancel(); return; }

    const values: Record<string, string> = {};
    changedKeys.forEach(k => { values[k] = draft[k]; });

    setSaving(true);
    try {
      const token = sessionStorage.getItem('admin_token') ?? '';
      const res = await fetch('/.netlify/functions/admin-update-candidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ candidateId: c.id, values }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) { setError('Failed to save: ' + (body?.error ?? res.statusText)); return; }
      onSaved({ ...c, ...body });
    } catch (err) {
      setError('Failed to save: ' + (err instanceof Error ? err.message : 'Unknown error'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="edit-form">
      <div className="edit-banner">
        <strong>Editing application.</strong> Fill in or correct any field, then click <em>Save changes</em>.
        Changing the email here updates the application record only — not the email the candidate signs in with.
      </div>

      {EDIT_SECTIONS.map(section => (
        <div className="detail-section" key={section.title}>
          <h3 className="detail-section-title">{section.title}</h3>
          <div className="edit-grid">
            {section.fields.map(f => {
              const value = draft[f.key];
              const changed = value !== original[f.key];
              const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
                setDraft(prev => ({ ...prev, [f.key]: e.target.value }));
              return (
                <label key={f.key} className={`edit-field${f.full ? ' edit-field-full' : ''}${changed ? ' edit-field-changed' : ''}`}>
                  <span className="detail-label">{f.label}</span>
                  {f.type === 'textarea' ? (
                    <textarea rows={f.full ? 3 : 2} value={value} onChange={onChange} disabled={saving} />
                  ) : f.type === 'select' ? (
                    <select value={value} onChange={onChange} disabled={saving}>
                      <option value="">— Not specified —</option>
                      {f.options!.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      {value && !f.options!.some(o => o.value === value) && <option value={value}>{value}</option>}
                    </select>
                  ) : (
                    <input type={f.type ?? 'text'} value={value} onChange={onChange} disabled={saving} />
                  )}
                </label>
              );
            })}
          </div>
        </div>
      ))}

      <div className="edit-actions">
        {error && <div className="admin-upload-error">{error}</div>}
        <span className="edit-changed-count">
          {changedKeys.length === 0 ? 'No changes yet' : `${changedKeys.length} field${changedKeys.length === 1 ? '' : 's'} changed`}
        </span>
        <button className="edit-cancel-btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button className="edit-save-btn" onClick={handleSave} disabled={saving || changedKeys.length === 0}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}

function CandidateDetail({ c, matchedBlocked, onBack, onUpdate }: { c: Candidate; matchedBlocked?: Candidate; onBack: () => void; onUpdate: (updated: Candidate) => void }) {
  const h2aUrls = c.doc_h2a_visas ? c.doc_h2a_visas.split(',') : [];
  const [editing, setEditing] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [exporting, setExporting] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [qualTitle, setQualTitle] = useState('');
  const [uploadingQual, setUploadingQual] = useState(false);

  async function handleExport() {
    setExporting(true);
    try { await exportToPdf(c); } finally { setExporting(false); }
  }

  async function handleUpload(folder: string, field: DocField, file: File, multi = false) {
    setUploadingField(field);
    setUploadError('');
    try {
      const newValue = await uploadDocForCandidate(c.id, folder, field, file, multi);
      onUpdate({ ...c, [field]: newValue });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingField(null);
    }
  }

  async function handleAddQualification(file: File) {
    if (!qualTitle.trim()) {
      setUploadError('Enter a title for the document before uploading.');
      return;
    }
    setUploadingQual(true);
    setUploadError('');
    try {
      const updated = await uploadQualificationForCandidate(c.id, qualTitle.trim(), file);
      onUpdate({ ...c, other_qualifications: updated });
      setQualTitle('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingQual(false);
    }
  }

  return (
    <div className="candidate-detail">
      <div className="detail-top-bar">
        <button className="back-btn" onClick={onBack}>← Back to list</button>
        <div className="detail-top-actions">
          {!editing && (
            <button className="edit-btn" onClick={() => { setEditing(true); setSavedMsg(''); }}>
              ✎ Edit application
            </button>
          )}
          <button className="export-pdf-btn" onClick={handleExport} disabled={exporting || editing}>
            {exporting ? 'Generating…' : 'Export to PDF ↓'}
          </button>
        </div>
      </div>

      <div className="detail-header">
        <div className="detail-avatar">{(c.first_name?.[0] ?? '?').toUpperCase()}</div>
        <div>
          <h2 className="detail-name">
            {c.first_name} {c.last_name}
            {!c.is_complete && <span className="incomplete-badge" style={{ marginLeft: 10 }}>Incomplete</span>}
          </h2>
          <p className="detail-meta">{c.email} · Registered {new Date(c.created_at).toLocaleDateString('en-ZA')}</p>
        </div>
      </div>

      <BlockPanel c={c} matchedBlocked={matchedBlocked} onUpdate={onUpdate} />

      {savedMsg && <div className="edit-saved-msg">{savedMsg}</div>}

      {editing ? (
        <CandidateEditForm
          c={c}
          onCancel={() => setEditing(false)}
          onSaved={updated => {
            onUpdate(updated);
            setEditing(false);
            setSavedMsg('✓ Application updated successfully.');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      ) : (<>
      <Section title="Personal Information">
        <Field label="First Name" value={c.first_name} />
        <Field label="Last Name" value={c.last_name} />
        <Field label="Email" value={c.email} />
        <Field label="Contact Number" value={c.contact_number} />
        <Field label="ID Number" value={c.id_number} />
        <Field label="Age" value={c.age} />
        <Field label="Date of Birth" value={c.date_of_birth} />
        <Field label="Physical Address" value={c.physical_address} />
        <Field label="Driver's Licence Code" value={c.driver_license_code} />
        <Field label="Social Security Number" value={c.social_security_number} />
      </Section>

      <Section title="Lifestyle & Health">
        <Field label="Smoking" value={c.smoking} />
        <Field label="Alcohol" value={c.alcohol} />
        <Field label="English Proficient" value={c.english_proficient} />
        <Field label="Health Issues" value={c.health_issues} />
        <Field label="Criminal Record" value={c.criminal_record} />
      </Section>

      <Section title="Family Information">
        <Field label="Marital Status" value={c.marital_status} />
        <Field label="USA Relatives" value={c.usa_relatives} />
        <Field label="Spouse Name" value={c.spouse_name} />
        <Field label="Spouse Contact" value={c.spouse_contact} />
        <Field label="Spouse Email" value={c.spouse_email} />
        <Field label="Spouse DOB" value={c.spouse_dob} />
        <Field label="Date of Marriage" value={c.date_of_marriage} />
      </Section>

      <Section title="Next of Kin">
        <Field label="Full Name" value={c.nok_name} />
        <Field label="Relationship" value={c.nok_relationship} />
        <Field label="Contact Number" value={c.nok_contact} />
        <Field label="Email" value={c.nok_email} />
        <Field label="Physical Address" value={c.nok_address} />
      </Section>

      <Section title="Passport & Visa">
        <Field label="Passport Number" value={c.passport_number} />
        <Field label="Passport Issued" value={c.passport_issued} />
        <Field label="Passport Expiry" value={c.passport_expiry} />
        <Field label="Previous Visa Application" value={c.previous_visa_application} />
        <Field label="Visa Outcome" value={c.visa_outcome} />
      </Section>

      <Section title="Education & Employment">
        <Field label="Highest School Education" value={c.highest_education} />
        <Field label="Tertiary Education" value={c.tertiary_education} />
        <Field label="Current Employer" value={c.current_employer} />
        <Field label="Current Start Date" value={c.current_start_date} />
        <Field label="Current Contact Person" value={c.current_contact_person} />
        <Field label="Current Job Duties" value={c.current_job_duties} />
        <Field label="Previous Employer" value={c.previous_employer} />
        <Field label="Previous Start Date" value={c.previous_start_date} />
        <Field label="Previous End Date" value={c.previous_end_date} />
        <Field label="Previous Contact Person" value={c.previous_contact_person} />
        <Field label="Previous Job Duties" value={c.previous_job_duties} />
      </Section>

      <Section title="Equipment & Machinery Experience">
        <Field label="Tractors" value={c.tractors} />
        <Field label="Combines / Harvesters" value={c.combines} />
        <Field label="Tillage / Cultivation" value={c.tillage_cultivation} />
        <Field label="Silage / Haymaking" value={c.silage_haymaking} />
        <Field label="Sprayers" value={c.sprayers} />
        <Field label="Other Farm Equipment" value={c.other_farm_equipment} />
        <Field label="Earthmoving Equipment" value={c.earthmoving} />
        <Field label="Trucks" value={c.trucks} />
      </Section>

      <Section title="Additional Skills">
        <Field label="Other Skills" value={c.other_skills} />
        <Field label="Mechanical Skills" value={c.mechanical_skills} />
        <Field label="Livestock Farming" value={c.livestock_farming} />
        <Field label="Crop Farming" value={c.crop_farming} />
        <Field label="Irrigation Farming" value={c.irrigation_farming} />
      </Section>
      </>)}

      <Section title="Uploaded Documents">
        <DocLink label="Head & Shoulder Photo" url={c.doc_photo} />
        <DocLink label="Passport Copy" url={c.doc_passport} />
        <DocLink label="ID Document" url={c.doc_id} />
        <DocLink label="Driver's Licence" url={c.doc_drivers_licence} />
        {h2aUrls.map((url, i) => (
          <DocLink key={i} label={`H-2A Visa ${i + 1}`} url={url.trim()} />
        ))}
        <DocLink label="SAPS Criminal Record Check" url={c.doc_criminal_record} />
      </Section>

      <Section title="Other Qualifications">
        {parseQualifications(c.other_qualifications).length === 0 ? (
          <span className="detail-value" style={{ color: 'var(--text-light)' }}>None uploaded.</span>
        ) : (
          parseQualifications(c.other_qualifications).map((q, i) => (
            <DocLink key={i} label={q.title} url={q.url} />
          ))
        )}
      </Section>

      <div className="detail-section">
        <h3 className="detail-section-title">Upload Documents (Admin)</h3>
        {uploadError && <div className="admin-upload-error">{uploadError}</div>}
        <div className="admin-upload-grid">
          {DOC_TYPES.map(({ label, field, folder, accept }) => (
            <div key={field} className="admin-upload-item">
              <div className="admin-upload-header">
                <span className="admin-upload-label">{label}</span>
                {c[field] && (
                  <a href={c[field] as string} target="_blank" rel="noopener noreferrer" className="admin-upload-view">
                    View current ↗
                  </a>
                )}
              </div>
              <div className={`admin-upload-status ${c[field] ? 'uploaded' : 'missing'}`}>
                {c[field] ? '✓ Uploaded' : '✗ Not uploaded'}
              </div>
              <label className="admin-upload-btn">
                {uploadingField === field ? 'Uploading…' : c[field] ? 'Replace file' : 'Upload file'}
                <input
                  type="file"
                  accept={accept}
                  style={{ display: 'none' }}
                  disabled={uploadingField !== null}
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) handleUpload(folder, field, file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          ))}

          <div className="admin-upload-item">
            <div className="admin-upload-header">
              <span className="admin-upload-label">H-2A Visa Copies</span>
              {h2aUrls.length > 0 && <span className="admin-upload-count">{h2aUrls.length} file(s)</span>}
            </div>
            <div className={`admin-upload-status ${h2aUrls.length ? 'uploaded' : 'missing'}`}>
              {h2aUrls.length ? '✓ Uploaded' : '✗ Not uploaded'}
            </div>
            <label className="admin-upload-btn">
              {uploadingField === 'doc_h2a_visas' ? 'Uploading…' : 'Add visa file'}
              <input
                type="file"
                accept={ACCEPTED_DOCS}
                style={{ display: 'none' }}
                disabled={uploadingField !== null}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) handleUpload('h2a-visas', 'doc_h2a_visas', file, true);
                  e.target.value = '';
                }}
              />
            </label>
            <p style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>JPEG, PNG or PDF only — no HEIC/iPhone photos</p>
          </div>

          <div className="admin-upload-item">
            <div className="admin-upload-header">
              <span className="admin-upload-label">Additional Certificate / Document</span>
            </div>
            <input
              type="text"
              className="qual-title-input"
              placeholder="Document title, e.g. Welding Certificate"
              value={qualTitle}
              onChange={e => setQualTitle(e.target.value)}
              disabled={uploadingQual}
            />
            <label className={`admin-upload-btn${!qualTitle.trim() ? ' admin-upload-btn-disabled' : ''}`}>
              {uploadingQual ? 'Uploading…' : 'Upload file'}
              <input
                type="file"
                accept={ACCEPTED_DOCS}
                style={{ display: 'none' }}
                disabled={uploadingQual || !qualTitle.trim()}
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) handleAddQualification(file);
                  e.target.value = '';
                }}
              />
            </label>
            <p style={{ fontSize: '11px', color: '#888', marginTop: '4px' }}>JPEG, PNG or PDF only — enter a title first, then choose a file</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);
  const [skillSearch, setSkillSearch] = useState('');
  const [show, setShow] = useState<ShowFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('recent');
  const [recent, setRecent] = useState<Record<string, number>>(loadRecentlyWorked);

  // Remember when a candidate was last opened or edited so they float to the top.
  const markWorkedOn = (candidateId: string) => {
    setRecent(prev => {
      const next = { ...prev, [candidateId]: Date.now() };
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
      return next;
    });
  };

  const openCandidate = (c: Candidate) => {
    markWorkedOn(c.id);
    setSelected(c);
  };

  const fetchCandidates = async () => {
    const token = sessionStorage.getItem('admin_token') ?? '';
    try {
      const res = await fetch('/.netlify/functions/admin-candidates', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError('Failed to load candidates: ' + (body?.error ?? res.statusText));
        return;
      }
      const data = await res.json();
      setCandidates(data ?? []);
      setError('');
    } catch (err) {
      setError('Failed to load candidates: ' + (err instanceof Error ? err.message : 'Unknown error'));
    }
  };

  useEffect(() => {
    const token = sessionStorage.getItem('admin_token');
    const ADMIN_TOKEN = import.meta.env.VITE_ADMIN_TOKEN ?? 'ns-admin-secret-2024';
    if (!token || token !== ADMIN_TOKEN) { navigate('/admin'); return; }

    fetchCandidates().then(() => setLoading(false));
  }, [navigate]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchCandidates();
    setRefreshing(false);
  };

  const handleSaveNote = async (candidateId: string) => {
    const note = (noteDrafts[candidateId] ?? '').trim();
    setSavingNoteId(candidateId);
    try {
      const token = sessionStorage.getItem('admin_token') ?? '';
      const res = await fetch('/.netlify/functions/admin-update-note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ candidateId, note }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError('Failed to save note: ' + (body?.error ?? res.statusText));
        return;
      }
      setCandidates(prev => prev.map(c => (c.id === candidateId ? { ...c, admin_note: note } : c)));
      markWorkedOn(candidateId);
      setNoteDrafts(prev => {
        const next = { ...prev };
        delete next[candidateId];
        return next;
      });
    } catch (err) {
      setError('Failed to save note: ' + (err instanceof Error ? err.message : 'Unknown error'));
    } finally {
      setSavingNoteId(null);
    }
  };

  const handleSignOut = () => {
    sessionStorage.removeItem('admin_token');
    window.location.href = '/';
  };

  const blockedMatches = findBlockedMatches(candidates);

  const skillTerms = parseKeywords(skillSearch);
  const skillMatchesById = new Map<string, SkillMatch[]>();
  if (skillTerms.length > 0) {
    for (const c of candidates) {
      const matches = findSkillMatches(c, skillTerms);
      if (matches) skillMatchesById.set(c.id, matches);
    }
  }

  const filtered = candidates.filter(c => {
    if (skillTerms.length > 0 && !skillMatchesById.has(c.id)) return false;
    if (show === 'complete' && (!c.is_complete || c.is_blocked)) return false;
    if (show === 'incomplete' && (c.is_complete || c.is_blocked)) return false;
    if (show === 'blocked' && !c.is_blocked) return false;
    const q = search.toLowerCase();
    return (
      `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) ||
      c.email?.toLowerCase().includes(q) ||
      c.id_number?.toLowerCase().includes(q) ||
      c.contact_number?.includes(q)
    );
  }).sort((a, b) => compareCandidates(a, b, sortBy, recent));

  if (selected) {
    return (
      <div className="admin-layout">
        <header className="admin-header">
          <span className="admin-brand">NS Pinnacle Recruit — Admin</span>
          <button className="admin-signout" onClick={handleSignOut}>Sign Out</button>
        </header>
        <main className="admin-main">
          <CandidateDetail
            c={selected}
            matchedBlocked={blockedMatches.get(selected.id)}
            onBack={() => setSelected(null)}
            onUpdate={updated => {
              markWorkedOn(updated.id);
              setSelected(updated);
              setCandidates(prev => prev.map(x => (x.id === updated.id ? updated : x)));
            }}
          />
        </main>
      </div>
    );
  }

  return (
    <div className="admin-layout">
      <header className="admin-header">
        <span className="admin-brand">NS Pinnacle Recruit — Management Portal</span>
        <button className="admin-signout" onClick={handleSignOut}>Sign Out</button>
      </header>

      <main className="admin-main">
        <div className="admin-toolbar">
          <h1 className="admin-page-title">
            Registered Candidates
            {!loading && <span className="candidate-count">{candidates.length}</span>}
          </h1>
          <div className="admin-toolbar-actions">
            <button className="admin-refresh-btn" onClick={handleRefresh} disabled={refreshing}>
              {refreshing ? 'Refreshing…' : '↻ Refresh'}
            </button>
            <input
              className="admin-search"
              type="text"
              placeholder="Search by name, email, ID or phone…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <input
              className="admin-search admin-skill-search"
              type="search"
              placeholder="Profession / skill, e.g. boilermaker"
              title="Searches job duties, skills, education, equipment, qualifications and notes. Separate several keywords with commas, e.g. boilermaker, code 14"
              value={skillSearch}
              onChange={e => setSkillSearch(e.target.value)}
            />
            <label className="admin-select-label">
              Show
              <select className="admin-select" value={show} onChange={e => setShow(e.target.value as ShowFilter)}>
                <option value="all">All candidates</option>
                <option value="complete">Complete applications</option>
                <option value="incomplete">Incomplete applications</option>
                <option value="blocked">Blocked</option>
              </select>
            </label>
            <label className="admin-select-label">
              Sort by
              <select className="admin-select" value={sortBy} onChange={e => setSortBy(e.target.value as SortOption)}>
                <option value="recent">Recently worked on</option>
                <option value="newest">Newest registered</option>
                <option value="oldest">Oldest registered</option>
                <option value="az">Name A–Z</option>
                <option value="za">Name Z–A</option>
              </select>
            </label>
          </div>
        </div>

        {error && <div className="admin-error">{error}</div>}

        {!loading && skillTerms.length > 0 && (
          <div className="skill-search-summary">
            <strong>{filtered.length}</strong> candidate{filtered.length !== 1 ? 's' : ''} mention “{skillSearch.trim()}” in their
            job duties, skills, education, equipment experience, qualifications or admin notes.
            <span className="skill-search-hint"> Uploaded documents (PDFs/photos) are not searched.</span>
          </div>
        )}

        {loading ? (
          <div className="admin-loading">Loading candidates…</div>
        ) : filtered.length === 0 ? (
          <div className="admin-empty">
            {search || skillSearch.trim() || show !== 'all' ? 'No candidates match your search or filter.' : 'No candidates registered yet.'}
          </div>
        ) : (
          <div className="candidates-table-wrap">
            <table className="candidates-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Contact</th>
                  <th>ID Number</th>
                  <th>Passport</th>
                  <th>Registered</th>
                  <th>Docs</th>
                  <th className="th-view"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c, i) => {
                  const docCount = [
                    c.doc_photo, c.doc_passport, c.doc_id,
                    c.doc_drivers_licence, c.doc_criminal_record,
                  ].filter(Boolean).length
                    + (c.doc_h2a_visas ? c.doc_h2a_visas.split(',').length : 0)
                    + parseQualifications(c.other_qualifications).length;

                  const noteDraft = noteDrafts[c.id] ?? c.admin_note ?? '';
                  const noteDirty = noteDraft !== (c.admin_note ?? '');

                  return (
                    <tr key={c.id} onClick={() => openCandidate(c)} className={`candidate-row${c.is_blocked ? ' candidate-row-blocked' : ''}`}>
                      <td className="td-num">{i + 1}</td>
                      <td className="td-name">
                        <div className="row-avatar">{(c.first_name?.[0] ?? '?').toUpperCase()}</div>
                        <div className="td-name-stack">
                          <div className="td-name-line">
                            <span>{c.first_name} {c.last_name}</span>
                            {c.is_blocked && (
                              <span className="blocked-badge" title={c.blocked_reason ?? 'Blocked'}>Blocked</span>
                            )}
                            {blockedMatches.has(c.id) && (
                              <span className="blocked-match-badge" title="ID or passport number matches a blocked candidate">Matches blocked</span>
                            )}
                            {!c.is_complete && (
                              <span className="incomplete-badge" title="This profile is incomplete and will not be considered">Incomplete</span>
                            )}
                          </div>
                          {skillMatchesById.has(c.id) && (
                            <ul className="row-matches">
                              {skillMatchesById.get(c.id)!.slice(0, 2).map((m, mi) => (
                                <li key={mi}>
                                  <span className="row-match-label">{m.label}:</span> <Highlight text={m.snippet} terms={skillTerms} />
                                </li>
                              ))}
                              {skillMatchesById.get(c.id)!.length > 2 && (
                                <li className="row-match-more">+{skillMatchesById.get(c.id)!.length - 2} more place{skillMatchesById.get(c.id)!.length - 2 !== 1 ? 's' : ''}</li>
                              )}
                            </ul>
                          )}
                          <div className="row-note" onClick={e => e.stopPropagation()}>
                            <input
                              type="text"
                              className="note-input"
                              placeholder="+ Add note…"
                              value={noteDraft}
                              onChange={e => setNoteDrafts(prev => ({ ...prev, [c.id]: e.target.value }))}
                              onKeyDown={e => { if (e.key === 'Enter') handleSaveNote(c.id); }}
                            />
                            {noteDirty && (
                              <button
                                className="note-save-btn"
                                disabled={savingNoteId === c.id}
                                onClick={() => handleSaveNote(c.id)}
                              >
                                {savingNoteId === c.id ? '…' : 'Save'}
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>{c.email}</td>
                      <td>{c.contact_number}</td>
                      <td>{c.id_number}</td>
                      <td>{c.passport_number}</td>
                      <td>{c.created_at ? new Date(c.created_at).toLocaleDateString('en-ZA') : '—'}</td>
                      <td>
                        <span className={`doc-badge ${docCount >= 3 ? 'doc-badge-ok' : 'doc-badge-warn'}`}>
                          {docCount} file{docCount !== 1 ? 's' : ''}
                        </span>
                      </td>
                      <td className="td-view"><button className="view-btn" onClick={e => { e.stopPropagation(); openCandidate(c); }}>View →</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
