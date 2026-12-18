import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { zipSync, strToU8 } from 'fflate';

function pdf() {
  const stream = 'BT /F1 14 Tf 50 130 Td (Clementines) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 210 210] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let result = '%PDF-1.4\n';
  const offsets = objects.map((s, i) => {
    const offset = String(result.length).padStart(10, '0');
    result += i + 1 + ' 0 obj\n' + s + '\nendobj\n';
    return offset + ' 00000 n \n';
  });
  const start = result.length;
  return strToU8(
    result +
      'xref\n0 6\n0000000000 65535 f \n' +
      offsets.join('') +
      'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' +
      start +
      '\n%%EOF\n',
  );
}

for (const [name, body] of Object.entries({
  'a.docx': zipSync({
    'word/document.xml': strToU8('<w:document xmlns:w="urn:word"><w:p><w:t>Clementines</w:t></w:p></w:document>'),
  }),
  'a.xlsx': zipSync({
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Clementines</t></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8('<worksheet><row><c t="s"><v>0</v></c></row></worksheet>'),
  }),
  'a.pdf': pdf(),
  'a.txt': strToU8('Clementines'),
})) {
  const worker = new Worker(new URL('../src/services/brain-extract.js', import.meta.url), {
    workerData: { name, body },
    env: {},
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  });
  try {
    const output = await new Promise((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
    });
    assert.match(output, /Clementines/);
    console.log('PASS ' + name);
  } finally {
    await worker.terminate();
  }
}
