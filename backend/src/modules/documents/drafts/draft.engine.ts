import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import PDFDocument from 'pdfkit';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';
import { AppError } from '../../../errors/AppError.js';
import { FIRM_TIME_ZONE } from './draft.records.js';

const execAsync = promisify(exec);

export interface PdfRenderMetadata {
  title?: string;
  draftCode?: string;
  matterNumber?: string;
  clientName?: string;
  attorneyName?: string;
  /** Not approved yet: every page says so. */
  isDraft?: boolean;
  /** Court papers carry no firm letterhead. Default: true. */
  letterhead?: boolean;
}

const FIRM_LINES = [
  'HEUGLY & BLUDWORTH, ATTORNEYS AT LAW',
  '136 E South Temple, Suite 1400, Salt Lake City, UT 84111 • (801) 532-7300',
];
export const DRAFT_MARK = 'DRAFT - NOT APPROVED BY AN ATTORNEY';
/** The small print under information documents and under every draft that is not approved yet. */
export const AI_NOTE = 'AI can make mistakes. Please check important information.';
/** A fixed file time, so the same content always gives the same file and checksum. */
const ZIP_DATE = new Date(2026, 0, 1);
const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

export class DraftEngine {
  private static cachedSofficePath: string | null | false = null;

  /**
   * Checks whether LibreOffice (soffice) headless executable is installed on the server environment.
   */
  static async getSofficeExecutable(): Promise<string | null> {
    if (this.cachedSofficePath !== null) {
      return this.cachedSofficePath === false ? null : this.cachedSofficePath;
    }

    const candidatePaths = [
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
      '/usr/bin/soffice',
      '/usr/bin/libreoffice',
    ];

    for (const p of candidatePaths) {
      try {
        await fs.access(p);
        this.cachedSofficePath = p;
        return p;
      } catch {
        // Continue searching
      }
    }

    try {
      const isWindows = os.platform() === 'win32';
      const cmd = isWindows ? 'where soffice' : 'which soffice';
      const { stdout } = await execAsync(cmd);
      const found = stdout.trim().split(/\r?\n/)[0];
      if (found) {
        this.cachedSofficePath = found;
        return found;
      }
    } catch {
      // not found in PATH
    }

    this.cachedSofficePath = false;
    return null;
  }

  /**
   * PDF conversion is always available: uses LibreOffice if installed,
   * otherwise renders crisp legal PDFs natively via PDFKit.
   */
  static async isPdfConverterAvailable(): Promise<boolean> {
    return true;
  }

  private static escapeXml(text: string): string {
    return (text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  private static decodeXml(text: string): string {
    return (text || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  /**
   * Builds a valid OpenXML .docx binary from plain text / paragraphs (for inline template creation).
   */
  static buildDocxFromText(title: string, bodyText: string, options: { letterhead?: boolean } = {}): Buffer {
    const lines = (bodyText || '').split(/\r?\n/);
    const isHeadingLine = (line = '') => line === line.toUpperCase() && line.length > 3 && line.length < 90 && /^[A-Z][^{}_]*$/.test(line);
    const bodyParagraphs = lines
      .map((line, i) => {
        const escaped = this.escapeXml(line);
        const isHeading = isHeadingLine(line);
        const bold = isHeading ? '<w:rPr><w:b/></w:rPr>' : '';
        // A heading, and an empty line after it, move to the next page with the text below.
        const keep = isHeading || (!line && isHeadingLine(lines[i - 1]));
        return `<w:p>${keep ? '<w:pPr><w:keepNext/></w:pPr>' : ''}<w:r>${bold}<w:t xml:space="preserve">${escaped}</w:t></w:r></w:p>`;
      })
      .join('');

    // The letterhead is on the first page only; the page number is on every page.
    const { letterhead = false } = options;
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const refs = letterhead
      ? '<w:headerReference w:type="first" r:id="rId1"/><w:footerReference w:type="first" r:id="rId2"/><w:footerReference w:type="default" r:id="rId2"/>'
      : '<w:footerReference w:type="default" r:id="rId2"/>';

    const contentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}">
  <w:body>
    <w:p><w:r><w:rPr><w:b/><w:sz w:val="30"/></w:rPr><w:t>${this.escapeXml(title)}</w:t></w:r></w:p>
    <w:p><w:r><w:t></w:t></w:r></w:p>
    ${bodyParagraphs}
    <w:sectPr>${refs}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>${letterhead ? '<w:titlePg/>' : ''}</w:sectPr>
  </w:body>
</w:document>`;

    const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  ${letterhead ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}
</Types>`;

    const centred = (text: string, props: string) =>
      `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${props}</w:rPr><w:t>${this.escapeXml(text)}</w:t></w:r></w:p>`;
    const small = '<w:sz w:val="17"/>';
    const field = (code: string) =>
      `<w:r><w:rPr>${small}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr>${small}</w:rPr><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:rPr>${small}</w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
    const word = (text: string) => `<w:r><w:rPr>${small}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;

    const zip = new PizZip();
    const add = (name: string, xml: string) => zip.file(name, xml, { date: ZIP_DATE, createFolders: false });
    add('word/document.xml', contentXml);
    add('_rels/.rels', relsXml);
    add('[Content_Types].xml', contentTypesXml);
    add(
      'word/_rels/document.xml.rels',
      `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
        letterhead ? `<Relationship Id="rId1" Type="${REL}/header" Target="header1.xml"/>` : ''
      }<Relationship Id="rId2" Type="${REL}/footer" Target="footer1.xml"/></Relationships>`
    );
    add('word/footer1.xml', `${XML_HEAD}<w:ftr ${W_NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${word('Page ')}${field('PAGE')}${word(' of ')}${field('NUMPAGES')}</w:p></w:ftr>`);
    if (letterhead) {
      add('word/header1.xml', `${XML_HEAD}<w:hdr ${W_NS}>${centred(FIRM_LINES[0], '<w:b/><w:sz w:val="26"/>')}${centred(FIRM_LINES[1], small)}</w:hdr>`);
    }

    return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
  }

  /** The text of the paragraphs that are bold from start to end. */
  private static boldParagraphs(docxBuffer: Buffer): Set<string> {
    const xml: string = new PizZip(docxBuffer).file('word/document.xml')?.asText() || '';
    const out = new Set<string>();
    for (const [paragraph] of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
      const runs = (paragraph.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || []).filter((r) => /<w:t[ >]/.test(r));
      if (!runs.length || !runs.every((r) => /<w:b\/>/.test(r))) continue;
      out.add(this.decodeXml(runs.map((r) => (r.match(/<w:t[ >][\s\S]*?<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')).join('')).trim());
    }
    return out;
  }

  /** The same document with the AI note in small print under the page number. A file without our footer gets it as its last line. */
  static addAiNote(docxBuffer: Buffer): Buffer {
    const zip = new PizZip(docxBuffer);
    if (this.hasAiNote(zip)) return docxBuffer;
    const note = `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="667085"/><w:sz w:val="14"/></w:rPr><w:t>${AI_NOTE}</w:t></w:r></w:p>`;
    const footer = zip.file('word/footer1.xml')?.asText();
    const body = zip.file('word/document.xml')?.asText();
    if (footer?.includes('</w:ftr>')) {
      zip.file('word/footer1.xml', footer.replace('</w:ftr>', () => `${note}</w:ftr>`), { date: ZIP_DATE });
    } else if (body) {
      // The page settings must stay the last element of the body.
      const settings = body.lastIndexOf('<w:sectPr');
      const at = settings > body.lastIndexOf('</w:p>') ? settings : body.lastIndexOf('</w:body>');
      if (at < 0) return docxBuffer;
      zip.file('word/document.xml', body.slice(0, at) + note + body.slice(at), { date: ZIP_DATE });
    }
    return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
  }

  private static hasAiNote(zip: any): boolean {
    return ['word/footer1.xml', 'word/document.xml'].some((name) => zip.file(name)?.asText().includes(AI_NOTE));
  }

  /** The same document with a line at the top saying it is not approved. The stored file is not changed. */
  static markDocxAsDraft(docxBuffer: Buffer): Buffer {
    const zip = new PizZip(this.addAiNote(docxBuffer));
    const xml = zip.file('word/document.xml')?.asText();
    if (!xml) return docxBuffer;
    const mark = `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="B42318"/></w:rPr><w:t>${DRAFT_MARK}</w:t></w:r></w:p>`;
    zip.file('word/document.xml', xml.replace(/<w:body>/, () => `<w:body>${mark}`));
    // The PDF says "not approved" on every page; the Word file now does too, in its footer.
    const footer = zip.file('word/footer1.xml')?.asText();
    if (footer && !footer.includes(DRAFT_MARK)) {
      zip.file('word/footer1.xml', footer.replace('<w:t xml:space="preserve">Page </w:t>', () => `<w:t xml:space="preserve">${DRAFT_MARK} - Page </w:t>`));
    }
    return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
  }

  /**
   * Extracts clean ordered paragraphs from a DOCX buffer's word/document.xml.
   */
  static extractTextFromDocx(docxBuffer: Buffer): string[] {
    const zip = new PizZip(docxBuffer);
    const docXml = zip.file('word/document.xml')?.asText() || '';
    const pMatches = docXml.match(/<w:p[\s\S]*?<\/w:p>/g) || [];
    const paragraphs: string[] = [];

    for (const pXml of pMatches) {
      // A line break inside a paragraph (one item per line) must stay a line break in the PDF.
      const runs = Array.from(
        pXml.matchAll(/<w:br\s*\/>|<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g) as Iterable<RegExpMatchArray>
      ).map((m) => (m[1] === undefined ? '\n' : this.decodeXml(m[1])));
      const text = runs.join('').trim();
      if (text) {
        paragraphs.push(text);
      }
    }
    return paragraphs;
  }

  /**
   * Detects unique {{placeholder}} tags inside a DOCX template archive (handles split XML runs).
   */
  static extractPlaceholdersFromDocx(docxBuffer: Buffer): string[] {
    const paragraphs = this.extractTextFromDocx(docxBuffer);
    const joined = paragraphs.join('\n');
    const matches = joined.match(/\{\{[^}]+\}\}/g) || [];
    const cleaned = matches
      .map((tag) => tag.trim())
      .filter((tag) => !/^\{\{[#/^]/.test(tag));
    return Array.from(new Set(cleaned));
  }

  /**
   * Populates DOCX template buffer with resolved field data using Docxtemplater & PizZip.
   */
  static generateDocx(
    templateBuffer: Buffer,
    resolvedData: Record<string, any>
  ): Buffer {
    let zip: PizZip;
    try {
      zip = new PizZip(templateBuffer);
    } catch (err: any) {
      throw AppError.badRequest(
        `Failed to parse template archive: ${err.message || 'Corrupted DOCX binary'}`,
        'CORRUPTED_TEMPLATE_ARCHIVE'
      );
    }

    let doc: Docxtemplater;
    try {
      doc = new Docxtemplater(zip, {
        delimiters: { start: '{{', end: '}}' },
        paragraphLoop: true,
        linebreaks: true,
        nullGetter: () => '',
        parser: (tag: string) => {
          return {
            get: (scope: any) => {
              if (tag === '.') return scope;
              if (scope && scope[tag] !== undefined) return scope[tag];
              if (tag.includes('.')) {
                const parts = tag.split('.');
                let curr = scope;
                for (const p of parts) {
                  if (curr === null || curr === undefined) return '';
                  curr = curr[p];
                }
                if (curr !== undefined) return curr;
              }
              return '';
            },
          };
        },
      });
    } catch (err: any) {
      throw AppError.badRequest(
        `Failed to initialize template processor: ${err.message}`,
        'TEMPLATE_INITIALIZATION_ERROR'
      );
    }

    try {
      doc.render(resolvedData);
    } catch (err: any) {
      const details = err.properties?.errors || err.message;
      throw AppError.unprocessable(
        'Document template rendering failed due to syntax or unclosed tag mismatch.',
        details,
        'TEMPLATE_RENDER_ERROR'
      );
    }

    try {
      const zipped = doc.getZip();
      for (const file of Object.values(zipped.files) as any[]) file.date = ZIP_DATE;
      const outputBuffer = zipped.generate({
        type: 'nodebuffer',
        compression: 'DEFLATE',
      }) as Buffer;

      return outputBuffer;
    } catch (err: any) {
      throw AppError.internal(
        `Failed to generate final Word document archive: ${err.message}`,
        'DOCX_COMPILATION_ERROR'
      );
    }
  }

  /**
   * Renders a real, multi-page legal PDF directly from populated DOCX paragraphs via PDFKit.
   */
  static async renderDocxToPdfWithPdfKit(
    docxBuffer: Buffer,
    baseFileName: string,
    metadata?: PdfRenderMetadata
  ): Promise<Buffer> {
    const paragraphs = this.extractTextFromDocx(docxBuffer);
    const headings = this.boldParagraphs(docxBuffer);
    // Printed under the page number, unless the note is already the last line of the text.
    const aiNote = !paragraphs.includes(AI_NOTE) && (metadata?.isDraft || this.hasAiNote(new PizZip(docxBuffer)));

    return await new Promise<Buffer>((resolve, reject) => {
      const pdf = new PDFDocument({
        size: 'LETTER',
        margins: { top: 56, bottom: 56, left: 60, right: 60 },
        bufferPages: true,
        info: {
          Title: metadata?.title || baseFileName,
          Author: metadata?.attorneyName || 'Heugly & Bludworth, Attorneys at Law',
          Subject: metadata?.isDraft && metadata.matterNumber ? `Matter ${metadata.matterNumber}` : '',
        },
      });

      const chunks: Buffer[] = [];
      pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
      pdf.on('end', () => resolve(Buffer.concat(chunks)));
      pdf.on('error', (err: any) => reject(err));

      if (metadata?.isDraft) {
        pdf.font('Helvetica-Bold').fontSize(9.5).fillColor('#B42318').text(DRAFT_MARK, { align: 'center' });
        pdf.moveDown(0.4);
      }

      if (metadata?.letterhead !== false) {
        pdf.font('Helvetica-Bold').fontSize(13).fillColor('#06244B').text(FIRM_LINES[0], { align: 'center' });
        pdf.font('Helvetica').fontSize(8.5).fillColor('#475467').text(FIRM_LINES[1], { align: 'center' });
        pdf.moveDown(0.5);
        pdf.moveTo(60, pdf.y).lineTo(552, pdf.y).strokeColor('#06244B').lineWidth(1).stroke();
        pdf.moveDown(0.45);
      }

      // The software's own reference line helps reviewers; it is never printed on an approved document.
      if (metadata?.isDraft && (metadata.draftCode || metadata.matterNumber || metadata.clientName)) {
        pdf.font('Helvetica').fontSize(9).fillColor('#344054');
        const metaItems = [
          metadata.draftCode ? `Draft Code: ${metadata.draftCode}` : null,
          metadata.matterNumber ? `Matter: ${metadata.matterNumber}` : null,
          metadata.clientName ? `Client: ${metadata.clientName}` : null,
          `Generated: ${new Date().toLocaleDateString('en-US', { timeZone: FIRM_TIME_ZONE, year: 'numeric', month: 'long', day: 'numeric' })}`,
        ].filter(Boolean);
        pdf.text(metaItems.join('   |   '), { align: 'left' });
        pdf.moveDown(0.45);
      }

      // Document Title
      const heading = paragraphs[0] || metadata?.title || baseFileName;
      pdf
        .font('Helvetica-Bold')
        .fontSize(12.5)
        .fillColor('#111827')
        .text(heading, { align: 'left' });
      pdf.moveDown(0.45);

      // Body Paragraphs
      const bodyLines = paragraphs.length > 1 ? paragraphs.slice(1) : paragraphs;
      pdf.font('Helvetica').fontSize(9.5).fillColor('#1F2937');

      for (const line of bodyLines) {
        if (!line) {
          pdf.moveDown(0.22);
          continue;
        }
        // Keep signature block together only if fewer than ~45pt remain above bottom margin
        if (/^(Client |Attorney )?Signature:/i.test(line) && pdf.y > 690) {
          pdf.addPage();
        }
        // A name in capitals, such as an insurer's, is not a heading. A template with no bold text has only the capitals to go by.
        const isSectionHeader =
          line === line.toUpperCase() && line.length > 3 && line.length < 90 && /[A-Z]/.test(line) && (headings.size < 2 || headings.has(line));
        if (isSectionHeader) {
          pdf.moveDown(0.18);
          pdf.font('Helvetica-Bold').fontSize(9.5).fillColor('#06244B').text(line, { lineGap: 1.5 });
          pdf.font('Helvetica').fontSize(9.5).fillColor('#1F2937');
        } else {
          pdf.text(line, { lineGap: 1.5, align: 'left' });
        }
        pdf.moveDown(0.18);
      }

      // Page Footer numbering (temporarily zero bottom margin so PDFKit never auto-creates a footer-only page)
      const range = pdf.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        pdf.switchToPage(i);
        const prevBottomMargin = pdf.page.margins.bottom;
        pdf.page.margins.bottom = 0;
        const footerY = pdf.page.height - 36;
        pdf
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#667085')
          .text(
            `${metadata?.isDraft ? `${DRAFT_MARK} - ` : ''}Page ${i + 1} of ${range.count}`,
            60,
            footerY,
            { align: 'center', width: 492, lineBreak: false }
          );
        if (aiNote) pdf.fontSize(7).text(AI_NOTE, 60, footerY + 12, { align: 'center', width: 492, lineBreak: false });
        pdf.page.margins.bottom = prevBottomMargin;
      }

      pdf.end();
    });
  }

  /**
   * Converts a DOCX buffer to a real PDF buffer using LibreOffice if installed,
   * or falls back seamlessly to native PDFKit rendering of the populated DOCX content.
   */
  static async convertDocxToPdf(
    docxBuffer: Buffer,
    baseFileName: string,
    metadata?: PdfRenderMetadata
  ): Promise<Buffer> {
    const soffice = await this.getSofficeExecutable();

    if (soffice) {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'legal-pdf-'));
      const tempDocxPath = path.join(tempDir, `${baseFileName}.docx`);
      const tempPdfPath = path.join(tempDir, `${baseFileName}.pdf`);

      try {
        await fs.writeFile(tempDocxPath, metadata?.isDraft ? this.markDocxAsDraft(docxBuffer) : docxBuffer);
        const cmd = `"${soffice}" --headless --convert-to pdf --outdir "${tempDir}" "${tempDocxPath}"`;
        await execAsync(cmd, { timeout: 30000 });
        return await fs.readFile(tempPdfPath);
      } catch {
        // Fallback to PDFKit if LibreOffice execution fails
      } finally {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      }
    }

    try {
      return await this.renderDocxToPdfWithPdfKit(docxBuffer, baseFileName, metadata);
    } catch (err: any) {
      throw AppError.internal(
        `PDF generation failed: ${err?.message || 'Unknown PDF rendering error'}`,
        'PDF_CONVERSION_FAILED'
      );
    }
  }
}
