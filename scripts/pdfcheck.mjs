import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'fs';
const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync('/home/z/my-project/upload/test-job-orders.pdf')) }).promise;
const page = await pdf.getPage(1);
const content = await page.getTextContent();
console.log('ITEMS:', content.items.map(i => i.str).filter(s => s && s.trim()));
