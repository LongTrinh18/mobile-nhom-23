// Product review helpers (services/reviews.ts). Run: npm run test:reviews
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const file = path.join(__dirname, '..', 'src/services/reviews.ts');
const mod = new Module(file, module);
mod.filename = file; mod.paths = module.paths;
mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: file }).outputText, file);
const reviews = mod.exports;

test('reviewer names are shortened for privacy', () => {
  assert.equal(reviews.maskReviewerName('Nguyễn Văn an'), 'Nguyễn A.');
  assert.equal(reviews.maskReviewerName('admin'), 'a***n');
  assert.equal(reviews.maskReviewerName('Lê'), 'L*');
  assert.equal(reviews.maskReviewerName('  '), 'Khách hàng');
});

test('stars round to the nearest half and labels match the score', () => {
  assert.deepEqual(reviews.starSlots(4.3), ['full', 'full', 'full', 'full', 'half'], '4.3 rounds to 4.5');
  assert.deepEqual(reviews.starSlots(4.2), ['full', 'full', 'full', 'full', 'empty']);
  assert.deepEqual(reviews.starSlots(0), Array(5).fill('empty'));
  assert.deepEqual(reviews.starSlots(9), Array(5).fill('full'));
  assert.equal(reviews.ratingLabel(5), 'Tuyệt vời');
  assert.equal(reviews.ratingLabel(1), 'Rất tệ');
  assert.equal(reviews.formatRating('4.75'), '4,8');
  assert.equal(reviews.formatRating(null), '–');
});

test('distribution bars from the summary view', () => {
  const rows = reviews.distribution({ review_count: 4, star_5: 2, star_4: 1, star_3: 0, star_2: 0, star_1: 1 });
  assert.deepEqual(rows.map(r => [r.star, r.count, r.percent]), [[5, 2, 50], [4, 1, 25], [3, 0, 0], [2, 0, 0], [1, 1, 25]]);
  assert.ok(reviews.distribution(null).every(r => r.count === 0 && r.percent === 0));
});

test('form rules mirror the database (1–5 stars, 1000 chars, 5 tags)', () => {
  assert.match(reviews.validateReview(0, '', []), /số sao/);
  assert.match(reviews.validateReview(5, 'x'.repeat(1001), []), /1000/);
  assert.equal(reviews.validateReview(5, '  ', []), null);
  let tags = [];
  for (const tag of reviews.REVIEW_TAGS) tags = reviews.toggleTag(tags, tag);
  assert.equal(tags.length, reviews.REVIEW_MAX_TAGS, 'never more than 5');
  assert.deepEqual(reviews.toggleTag(['Đúng size', 'Vải đẹp'], 'Đúng size'), ['Vải đẹp']);
});
