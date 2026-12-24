/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Writes values into the fields of an official PDF form.
 *
 * The values are added to the agency's own file the way a PDF viewer saves a filled-in form: its pages, its other
 * fields and its protection are not changed, and the open fields can still be completed by hand.
 */

export interface FillResult {
  pdf: Buffer;
  filled: string[];
  refused: Array<{ field: string; reason: string }>;
}

export async function openForm(blank: Buffer): Promise<any> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs' as string);
  return pdfjs.getDocument({ data: new Uint8Array(blank), verbosity: 0, isEvalSupported: false }).promise;
}

/** Every field of the form with its boxes on the pages. */
export async function formFields(doc: any): Promise<Map<string, any[]>> {
  const fields = new Map<string, any[]>();
  for (let n = 1; n <= doc.numPages; n++) {
    for (const a of await (await doc.getPage(n)).getAnnotations()) {
      if (a.subtype === 'Widget' && a.fieldName) fields.set(a.fieldName, [...(fields.get(a.fieldName) || []), a]);
    }
  }
  return fields;
}

/** values: field name -> text, or true to tick a box. */
export async function fillForm(blank: Buffer, values: Map<string, string | true>): Promise<FillResult> {
  const doc = await openForm(blank);
  try {
    const fields = await formFields(doc);
    const filled: string[] = [];
    const refused: FillResult['refused'] = [];
    for (const [name, wanted] of values) {
      const boxes = fields.get(name);
      const box = boxes?.[0];
      let value: any = wanted;
      let reason = '';
      if (!box) reason = 'the form has no such field';
      else if (box.combo) {
        const option = box.options.find((o: any) => [o.exportValue, o.displayValue].some((t: string) => t.trim().toLowerCase() === String(wanted).toLowerCase()));
        if (option) value = option.exportValue;
        else reason = 'the value is not in the list of the form';
      } else if (typeof wanted === 'string' && box.maxLen && wanted.length > box.maxLen) reason = `the form allows ${box.maxLen} characters`;

      if (reason) refused.push({ field: name, reason });
      else {
        for (const b of boxes!) doc.annotationStorage.setValue(b.id, { value });
        filled.push(name);
      }
    }
    return { pdf: filled.length ? Buffer.from(await doc.saveDocument()) : blank, filled, refused };
  } finally {
    await doc.destroy();
  }
}
