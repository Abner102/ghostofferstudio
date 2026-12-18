import { fileURLToPath } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { SaxesParser } from 'saxes';
import { unpack, utf8 } from './brain-archive.js';

function officeText(files, docx) {
  const strings = [],
    output = [];
  let length = 0;
  for (const file of files.sort((a, b) => a.path.localeCompare(b.path))) {
    const shared = file.path === 'xl/sharedStrings.xml';
    if (docx ? file.path !== 'word/document.xml' : !shared && !/^xl\/worksheets\/sheet\d+\.xml$/.test(file.path))
      continue;
    const parser = new SaxesParser({ xmlns: true });
    let tag = '',
      type = '',
      value = '';
    parser.on('doctype', () => {
      throw Error('doctype');
    });
    parser.on('opentag', (node) => {
      tag = node.local;
      if (tag === 'c') type = node.attributes.t?.value;
      if (tag === 'si') value = '';
    });
    parser.on('text', (text) => {
      if (tag !== 't' && tag !== 'v') return;
      if (shared) value += text;
      else {
        const part = type === 's' ? strings[Number(text)] || '' : text;
        if ((length += part.length) > 1000000) throw Error('size');
        output.push(part);
      }
    });
    parser.on('closetag', (node) => {
      if (node.local === 'si') strings.push(value);
      if (['p', 'row'].includes(node.local)) output.push('\n');
      tag = '';
    });
    parser.write(utf8(file.body)).close();
  }
  return output.join(' ');
}

async function extract({ body, name }) {
  if (/\.(xlsx|docx)$/i.test(name)) return officeText(await unpack(Buffer.from(body), 16000000), /\.docx$/i.test(name));
  if (!/\.pdf$/i.test(name)) return utf8(body);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const standardFontDataUrl = fileURLToPath(new URL('../../node_modules/pdfjs-dist/standard_fonts/', import.meta.url));
  const pdf = await getDocument({
    standardFontDataUrl: standardFontDataUrl.replaceAll('\\', '/'),
    data: Uint8Array.from(body),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    useWasm: false,
  }).promise;
  if (pdf.numPages > 150) throw Error('pages');
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((item) => item.str).join(' ') + '\n';
    if (text.length > 1000000) throw Error('size');
    page.cleanup();
  }
  return text;
}
const text = (await extract(workerData))
  .replace(/\0/g, '')
  .replace(/[ \t]+/g, ' ')
  .trim();
if (!text || text.length > 1000000) throw Error('Unreadable document');
parentPort.postMessage(text);
