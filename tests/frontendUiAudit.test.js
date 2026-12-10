import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (relPath) => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

const collectFiles = (dir, ext = '.jsx') => {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, ext));
    } else if (entry.name.endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
};

test('Design CSS preserves layering tokens, dvh fallbacks, dark-mode errors, and touch targets', () => {
  const css = readSrc('src/index.css');
  assert.match(css, /--z-modal:\s*1100;/);
  assert.match(css, /--z-toast:\s*1300;/);
  assert.match(css, /min-height:\s*100dvh;/);
  assert.match(css, /height:\s*100dvh;/);
  assert.match(css, /max-height:\s*90dvh;/);
  assert.match(css, /\[data-theme="dark"\]\s+\.form-input\.error/);
  assert.match(css, /@media\s*\(pointer:\s*coarse\),\s*\(max-width:\s*1024px\)/);
  assert.match(css, /min-height:\s*44px;/);
  assert.doesNotMatch(css, /\.form-input:focus,\s*\n\.form-select:focus[\s\S]*?outline:\s*none;/);
});

test('ModalDialog primitive enforces accessible dialog attributes, Escape close, and focus trap', () => {
  const dialogSrc = readSrc('src/components/common/ModalDialog.jsx');
  assert.match(dialogSrc, /role="dialog"/);
  assert.match(dialogSrc, /aria-modal="true"/);
  assert.match(dialogSrc, /e\.key === 'Escape'/);
  assert.match(dialogSrc, /e\.key === 'Tab'/);
  assert.match(dialogSrc, /document\.body\.style\.overflow = 'hidden'/);
});

test('Frontend components contain no raw modal overlays or focus-removing inline outlines', () => {
  const jsxFiles = collectFiles(path.resolve(process.cwd(), 'src/components'), '.jsx');
  for (const file of jsxFiles) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file);
    assert.doesNotMatch(src, /className="modal-overlay"/, `Raw modal-overlay found in ${rel}`);
    assert.doesNotMatch(src, /className="candidate-drawer-overlay"/, `Raw drawer overlay found in ${rel}`);
    assert.doesNotMatch(src, /outline:\s*['"]none['"]/, `Focus-removing inline outline found in ${rel}`);
  }
});

test('StageProcessModal awaits stage save completion and WorkerTable uses semantic mobile card buttons', () => {
  const modalSrc = readSrc('src/components/dashboard/StageProcessModal.jsx');
  assert.match(modalSrc, /const handleStageSave = async/);
  assert.match(modalSrc, /await updater\(worker\.id, data\)/);

  const tableSrc = readSrc('src/components/dashboard/WorkerTable.jsx');
  assert.match(tableSrc, /className="mobile-worker-card"/);
  assert.match(tableSrc, /Clear Search &amp; Filters/);

  const ctrSrc = readSrc('src/components/admin/ContractorMaster.jsx');
  assert.doesNotMatch(ctrSrc, /<td[^>]*onClick=/);
});
