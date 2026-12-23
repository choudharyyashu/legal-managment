import fs from 'fs';
import path from 'path';
import PizZip from 'pizzip';

function makeDocx(title: string, net: string, lien: string): Buffer {
  const zip = new PizZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="06244B"/></w:rPr><w:t>HEUGLY &amp; BLUDWORTH, P.C.</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:sz w:val="20"/><w:color w:val="666666"/></w:rPr><w:t>Attorneys at Law • 136 E South Temple, Suite 1400, Salt Lake City, UT 84111</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="06244B"/></w:rPr><w:t>${title}</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">Pursuant to Utah Rules of Professional Conduct, Rule 1.5(c)</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">Client: Johnathan Smith (CLI-1001) | Matter: 26-PI-0101 (Smith v. Intermountain Logistics)</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">Date: November 30, 2026 | Responsible Attorney: Thomas Bludworth, Esq.</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">I. TOTAL GROSS SETTLEMENT RECOVERY: $100,000.00</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">II. ATTORNEY CONTINGENCY FEE (Signed 30.00% Agreement): -$30,000.00</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">III. ITEMIZED POSTED LITIGATION COSTS: -$3,000.00</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">   - Court Filing Fee (Salt Lake Third District Court): -$400.00</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">   - Medical Records Retrieval (Ciox Health / U of U Health): -$600.00</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">   - Expert Witness Fee (Biomechanics Analysis LLC): -$2,000.00</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">IV. RESOLVED HEALTHCARE LIENS &amp; PROVIDER BALANCES: -$${lien}</w:t></w:r></w:p>
    <w:p><w:r><w:t xml:space="preserve">   - Intermountain Healthcare Services (Asserted: $10,000.00 | Negotiated Payoff: $${lien})</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="1B5E20"/></w:rPr><w:t xml:space="preserve">V. FINAL NET PROCEEDS PAYABLE TO CLIENT: $${net}</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body>
</w:document>`;
  zip.file('word/document.xml', docXml);
  return zip.generate({ type: 'nodebuffer' });
}

const dir = path.resolve('..', 'LEGALPRO_CLIENT_DEMO_EVIDENCE');
fs.writeFileSync(path.join(dir, 'PI_Closing_Statement_Scenario_A_7000_Lien.docx'), makeDocx('OFFICIAL SETTLEMENT STATEMENT (SCENARIO A)', '60,000.00', '7,000.00'));
fs.writeFileSync(path.join(dir, 'PI_Closing_Statement_Scenario_B_6500_Lien.docx'), makeDocx('OFFICIAL SETTLEMENT STATEMENT (SCENARIO B)', '60,500.00', '6,500.00'));

console.log('Successfully generated Word DOCX Closing Statements for Scenarios A & B.');
