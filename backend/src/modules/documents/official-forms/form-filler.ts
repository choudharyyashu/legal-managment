/**
 * HEUGLY & BLUDWORTH Legal Practice Management SaaS
 * Writes values into the fields of an official PDF form.
 *
 * The values are added to the agency's own file the way a PDF viewer saves a filled-in form: its pages, its other
 * fields and its protection are not changed, and the open fields can still be completed by hand.
 */

/**
 * Text, true to tick a box that stands alone, or the meanings of the one box to tick among several, best first.
 * Some forms give two unrelated blanks one name; { text, page } prints on one page only.
 */
export type FieldValue = string | true | { tick: string[]; page?: number } | { text: string; page: number };

/** A line of text on a form the agency publishes without fields. Measured in points from the lower left corner. */
export interface Print {
  page: number;
  x: number;
  y: number;
  text: string;
  /** Points; 9 when not given. */
  size?: number;
}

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
      if (a.subtype === 'Widget' && a.fieldName) fields.set(a.fieldName, [...(fields.get(a.fieldName) || []), { ...a, page: n }]);
    }
  }
  return fields;
}

/** The box whose own value is the first of the wanted ones. Null when none has it, or more than one. */
export function boxToTick(boxes: any[], wanted: string[], page?: number): any | null {
  const meaning = (b: any) => String(b.exportValue ?? b.buttonValue ?? '').trim().toLowerCase();
  for (const w of wanted.map((x) => x.toLowerCase())) {
    // "On" says nothing about the meaning, so it counts only beside a box that does.
    if (w === 'on' && boxes.length < 2) continue;
    const found = boxes.filter((b) => meaning(b) === w && (!page || b.page === page));
    if (found.length) return found.length === 1 ? found[0] : null;
  }
  return null;
}

/** Some forms hold a box twice, one on top of the other. */
const samePlace = (a: any, b: any): boolean => a.page === b.page && a.rect.every((x: number, i: number) => Math.abs(x - b.rect[i]) < 6);

export async function fillForm(blank: Buffer, values: Map<string, FieldValue>, prints: Print[] = []): Promise<FillResult> {
  const doc = await openForm(blank);
  try {
    const fields = await formFields(doc);
    const filled: string[] = [];
    const refused: FillResult['refused'] = [];
    for (const [name, given] of values) {
      const onPage = typeof given === 'object' && 'text' in given ? given.page : 0;
      const wanted = typeof given === 'object' && 'text' in given ? given.text : given;
      const boxes = fields.get(name)?.filter((b) => !onPage || b.page === onPage);
      const box = boxes?.[0];
      let value: any = wanted;
      let reason = '';
      if (!box) reason = 'the form has no such field';
      else if (typeof wanted === 'object') {
        const one = boxToTick(boxes!, wanted.tick, wanted.page);
        if (one) {
          doc.annotationStorage.setValue(one.id, { value: true });
          filled.push(name);
          continue;
        }
        reason = 'the PDF does not tell its boxes apart; tick it by hand';
      } else if (wanted === true && !boxes!.every((b) => samePlace(b, box))) reason = 'the PDF does not tell its boxes apart; tick it by hand';
      else if (box.combo) {
        const option = box.options.find((o: any) => [o.exportValue, o.displayValue].some((t: string) => t.trim().toLowerCase() === String(wanted).toLowerCase()));
        if (option) value = option.exportValue;
        else reason = 'the value is not in the list of the form';
      } else if (typeof wanted === 'string' && box.maxLen && wanted.length > box.maxLen) reason = `the form allows ${box.maxLen} characters`;

      if (reason) refused.push({ field: name, reason });
      else {
        for (const b of boxes!) doc.annotationStorage.setValue(b.id, { value });
        if (value !== '') filled.push(name);
      }
    }
    if (prints.length) {
      const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs' as string);
      prints.forEach((p, i) => {
        const size = p.size || 9;
        doc.annotationStorage.setValue(`pdfjs_internal_editor_${i}`, {
          annotationType: pdfjs.AnnotationEditorType.FREETEXT, color: [0, 0, 0], fontSize: size, value: p.text, pageIndex: p.page - 1,
          rect: [p.x, p.y - size / 3, p.x + 12 + p.text.length * size * 0.62, p.y + size], rotation: 0, structTreeParentId: null, id: null,
        });
      });
    }
    return { pdf: filled.length || prints.length ? Buffer.from(await doc.saveDocument()) : blank, filled, refused };
  } finally {
    await doc.destroy();
  }
}
