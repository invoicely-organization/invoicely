// Builds apps/api/fixtures/en16931/ubl-validation.json.gz: what the tests check every UBL file against, with no Java
// and no network (apps/api/src/modules/invoicing/sales-document-samples.test.ts).
//
//   rules: the official schematron rules of CEN/TC 434 for EN 16931 in UBL (ConnectingEurope/eInvoicing-EN16931, the
//     release below), its xslt/EN16931-UBL-validation.xslt compiled once by xslt3 to the SEF that saxon-js runs.
//   xsd: the UBL 2.1 schemas of OASIS (os-UBL-2.1, xsdrt: the ones without the annotations) of Invoice and CreditNote
//     with everything they import, checked with xmllint-wasm.
//
// Run by hand when the release of the rules changes: `node tools/en16931/build.mjs`. It needs the network, `unzip` and
// `npx`. Each download is checked against its SHA-256 here; the file it writes is checked by the test against the
// SHA-256 this prints (BUNDLE_SHA256 there), because the SEF carries the moment it was compiled.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const RULES = {
  release: 'validation-1.3.17',
  url: 'https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/download/validation-1.3.17/en16931-ubl-1.3.17.zip',
  sha256: 'bf02a0e3f6cbe692a4a28e70be7bdcaded5612b4169b543e13d6cb4f33c29e92',
};
const UBL = {
  release: 'os-UBL-2.1',
  url: 'https://docs.oasis-open.org/ubl/os-UBL-2.1/UBL-2.1.zip',
  sha256: '60b80d76394a8a2add90723ecb8e0e2e9d826775de9749df37a72d60703f86ed',
};
const XSLT3 = 'xslt3@2.7.0';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../apps/api/fixtures/en16931/ubl-validation.json.gz');

const { fetch } = globalThis;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// The zip of `source` in a folder of its own under `work`, checked and unpacked; the folder.
async function unpacked(work, name, source, ...only) {
  const response = await fetch(source.url);
  if (!response.ok) throw new Error(`${source.url}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== source.sha256) throw new Error(`${source.url}: SHA-256 is ${sha256(bytes)}, not ${source.sha256}`);
  const folder = join(work, name);
  mkdirSync(folder);
  writeFileSync(join(folder, 'source.zip'), bytes);
  execFileSync('unzip', ['-q', 'source.zip', ...only], { cwd: folder });
  return folder;
}

const work = mkdtempSync(join(tmpdir(), 'en16931-'));
try {
  const rules = await unpacked(work, 'rules', RULES, 'xslt/*');
  const ubl = await unpacked(work, 'ubl', UBL, 'xsdrt/common/*', 'xsdrt/maindoc/UBL-Invoice-2.1.xsd', 'xsdrt/maindoc/UBL-CreditNote-2.1.xsd');

  const sef = join(work, 'rules.sef.json');
  execFileSync('npx', ['--yes', XSLT3, `-xsl:${join(rules, 'xslt/EN16931-UBL-validation.xslt')}`, `-export:${sef}`, '-nogo', '-relocate:on'], { cwd: work, stdio: 'inherit' });

  // The schemas by the path each is imported with, from the folder of the main one.
  const xsd = {};
  for (const [folder, prefix] of [['maindoc', ''], ['common', '../common/']]) {
    for (const file of readdirSync(join(ubl, 'xsdrt', folder)).sort()) xsd[prefix + file] = readFileSync(join(ubl, 'xsdrt', folder, file), 'utf8');
  }

  const bundle = gzipSync(JSON.stringify({ rules: RULES.release, ubl: UBL.release, sef: JSON.parse(readFileSync(sef, 'utf8')), xsd }), { level: 9 });
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, bundle);
  console.log(`${OUT}\n${bundle.length} bytes\nBUNDLE_SHA256 = '${sha256(bundle)}'`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
