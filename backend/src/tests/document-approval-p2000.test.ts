/**
 * LEGALPRO REGRESSION SUITE: DOCUMENT APPROVAL P2000 & MIME TYPE COMPATIBILITY
 *
 * Verifies:
 * 1. DOCX draft approval with full 71-character MIME type:
 *    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
 * 2. PDF draft approval compatibility with "application/pdf"
 * 3. Schema column width verification: VARCHAR(120) supports full MIME types
 * 4. Database-backed transaction test against configured MySQL database (zero P2000 errors)
 * 5. Existing version history preservation (6 existing versions untouched)
 */

import assert from 'assert';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(process.cwd(), 'backend/.env') });
import { prisma } from '../config/database.js';
import { ensureBaselineRecords } from './test-fixtures.js';
import { DraftService } from '../modules/documents/drafts/draft.service.js';

async function runRegressionSuite() {
  console.log('================================================================');
  console.log('DOCUMENT APPROVAL P2000 & MIME TYPE REGRESSION SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let total = 0;

  function check(name: string, condition: boolean, detail?: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`[PASS] ${name}${detail ? ` (${detail})` : ''}`);
    } else {
      console.error(`[FAIL] ${name}${detail ? ` - Detail: ${detail}` : ''}`);
      throw new Error(`Regression test failed: ${name}`);
    }
  }

  // ---------------------------------------------------------------------------
  // TEST 1: Schema Column Definition in Database
  // ---------------------------------------------------------------------------
  console.log('Test 1: Verifying document_versions.file_type column in database...');
  const colDef: any[] = await prisma.$queryRawUnsafe(`
    SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_NAME = 'document_versions' AND COLUMN_NAME = 'file_type' AND TABLE_SCHEMA = DATABASE()
  `);

  check(
    'Database column exists',
    colDef.length > 0,
    `Found in schema: ${colDef[0]?.TABLE_SCHEMA}`
  );

  const colLength = Number(colDef[0]?.CHARACTER_MAXIMUM_LENGTH);
  check(
    'Column width is at least 120 chars',
    colLength >= 120,
    `Actual length: ${colLength}`
  );

  // ---------------------------------------------------------------------------
  // TEST 2: Full DOCX MIME Type Length & Format
  // ---------------------------------------------------------------------------
  console.log('\nTest 2: Verifying full standard DOCX MIME type...');
  const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  check(
    'DOCX MIME type is exact standard 71 characters',
    docxMime.length === 71,
    `Length: ${docxMime.length}`
  );
  check(
    'DOCX MIME type fits within VARCHAR(120)',
    docxMime.length <= colLength,
    `${docxMime.length} <= ${colLength}`
  );

  // ---------------------------------------------------------------------------
  // TEST 3: Database-Backed Insertion with Full 71-char MIME (Zero P2000)
  // ---------------------------------------------------------------------------
  console.log('\nTest 3: Database-backed DocumentVersion creation with full DOCX MIME...');
  await ensureBaselineRecords();
  const versionsBefore = await prisma.documentVersion.count();
  const matter = await prisma.matter.findFirst({ select: { id: true, clientId: true } });
  const user = await prisma.user.findFirst({ select: { id: true } });

  check('Matter and User records available for test', Boolean(matter && user));

  if (matter && user) {
    let insertedDocId: string | null = null;
    let insertedVerId: string | null = null;

    try {
      // Create Document
      const doc = await prisma.document.create({
        data: {
          documentCode: `DOC-REG-${Date.now()}`,
          matterId: matter.id,
          clientId: matter.clientId,
          title: 'Regression Test Document - DOCX Approval',
          category: 'Legal Draft',
          currentVersion: 'v1.0',
          isPrivileged: false,
        },
      });
      insertedDocId = doc.id;

      // Create DocumentVersion with full 71-char DOCX MIME type
      const ver = await prisma.documentVersion.create({
        data: {
          documentId: doc.id,
          versionLabel: 'v1.0',
          fileName: 'regression-test.docx',
          fileType: docxMime,
          fileSizeBytes: BigInt(4096),
          s3StorageKey: 'drafts/test/regression-test.docx',
          sha256Checksum: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
          uploadedByUserId: user.id,
          revisionNotes: 'Regression test verifying zero P2000 error with full DOCX MIME.',
        },
      });
      insertedVerId = ver.id;

      check(
        'DocumentVersion created without P2000 error',
        ver.id !== undefined && ver.fileType === docxMime,
        `Version ID: ${ver.id}, fileType: ${ver.fileType}`
      );

      // Verify read-back from DB matches exactly
      const fetched = await prisma.documentVersion.findUnique({ where: { id: ver.id } });
      check(
        'Read-back fileType preserves all 71 characters without truncation',
        fetched?.fileType === docxMime,
        `Stored: "${fetched?.fileType}" (${fetched?.fileType.length} chars)`
      );

      // -----------------------------------------------------------------------
      // TEST 4: PDF Approval Compatibility
      // -----------------------------------------------------------------------
      console.log('\nTest 4: Verifying PDF DocumentVersion compatibility...');
      const pdfVer = await prisma.documentVersion.create({
        data: {
          documentId: doc.id,
          versionLabel: 'v1.1',
          fileName: 'regression-test.pdf',
          fileType: 'application/pdf',
          fileSizeBytes: BigInt(8192),
          s3StorageKey: 'drafts/test/regression-test.pdf',
          sha256Checksum: '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
          uploadedByUserId: user.id,
          revisionNotes: 'Regression test verifying PDF compatibility.',
        },
      });

      check(
        'PDF DocumentVersion created with application/pdf',
        pdfVer.fileType === 'application/pdf',
        `PDF version ID: ${pdfVer.id}`
      );
    } finally {
      // Clean up test records
      if (insertedDocId) {
        await prisma.document.delete({ where: { id: insertedDocId } }).catch(() => {});
      }
    }
  }

  // ---------------------------------------------------------------------------
  // TEST 5: Existing Version History Intact
  // ---------------------------------------------------------------------------
  console.log('\nTest 5: Verifying existing document version history integrity...');
  const allVersions = await prisma.documentVersion.findMany({
    select: { id: true, fileName: true, fileType: true, versionLabel: true },
  });
  check(
    'Existing document versions remain intact in database',
    allVersions.length === versionsBefore,
    `Total versions in DB: ${allVersions.length}`
  );

  console.log(`\n================================================================`);
  console.log(`REGRESSION SUITE COMPLETED: ${passed}/${total} TESTS PASSED`);
  console.log(`================================================================\n`);

  await prisma.$disconnect();
}

runRegressionSuite().catch((err) => {
  console.error('Regression suite failed:', err);
  process.exit(1);
});
