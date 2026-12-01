const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const SD = require('./core.js');

const cases = SD.parseCsv(fs.readFileSync(path.join(__dirname, 'samples/invoices.csv'), 'utf8')).map(SD.normalizeCase);
const byId = (id) => cases.find((c) => c.id === id);
const check = (c, id, s) => SD.preflight(c, s, cases).find((k) => k.id === id);

test('해시가 표준 구현과 같다', () => {
  for (const n of [0, 1, 55, 56, 64, 135, 136, 137, 500]) {
    const b = crypto.randomBytes(n);
    assert.equal(SD.toHex(SD.sha256(b)), crypto.createHash('sha256').update(b).digest('hex'));
  }
  assert.equal(SD.toHex(SD.keccak256(new Uint8Array(0))), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(SD.toHex(SD.keccak256(SD.utf8('abc'))), '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
});

test('주소 검증: 체인별 형식과 체크섬', () => {
  assert.equal(SD.validateAddress('ethereum', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed').level, 'pass');
  assert.equal(SD.validateAddress('ethereum', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD').level, 'block');
  assert.equal(SD.validateAddress('base', '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed').level, 'warn');
  assert.equal(SD.validateAddress('tron', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t').level, 'pass');
  assert.equal(SD.validateAddress('tron', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u').level, 'block');
  assert.equal(SD.validateAddress('solana', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v').level, 'pass');
  assert.equal(SD.validateAddress('solana', '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed').level, 'block');
  assert.equal(SD.validateAddress('ethereum', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v').level, 'block');
  assert.equal(SD.validateAddress('solana', '').level, 'block');
});

test('사전 점검: 샘플 6건의 판정', () => {
  assert.equal(SD.worst(SD.preflight(byId('INV-2026-1201'), {}, cases)), 'pass');
  assert.equal(check(byId('INV-2026-1202'), 'address').level, 'block'); // 체크섬 오타
  assert.equal(check(byId('INV-2026-1203'), 'travel').level, 'block'); // 수취 사업자 없음
  assert.equal(check(byId('INV-2026-1203'), 'rail').level, 'warn'); // USDT 미신고 표시
  assert.equal(check(byId('INV-2026-1202'), 'quote').level, 'warn'); // 베이스 최종 확정 15분 + 처리 > 15분
  assert.equal(check(byId('INV-2026-1204'), 'quote').level, 'pass');
  assert.equal(check(byId('INV-2026-1205'), 'address').level, 'block'); // 솔라나 주소를 이더리움으로
  assert.equal(check(byId('INV-2026-1205'), 'evidence').level, 'block');
  assert.equal(check(byId('INV-2026-1206'), 'travel').level, 'pass'); // 928,000원, 기준 미만
  const blocked = { blocklist: [byId('INV-2026-1201').address] };
  assert.equal(check(byId('INV-2026-1201'), 'screen', blocked).level, 'block');
  assert.equal(check(Object.assign({}, byId('INV-2026-1201'), { country: 'KP' }), 'screen').level, 'block');
});

test('중복 송장 ID는 차단', () => {
  const dup = Object.assign({}, byId('INV-2026-1201'));
  assert.equal(SD.preflight(dup, {}, cases.concat([dup])).find((k) => k.id === 'dup').level, 'block');
});

test('견적 계산', () => {
  const q = SD.quote(byId('INV-2026-1201'), {});
  assert.equal(q.principal, 72500000);
  assert.equal(q.fee, 290000);
  assert.equal(q.debit, 72790000);
  assert.equal(q.local, 1270000000);
  assert.equal(Math.round(q.wire), 33000 + 35 * 1450 + 725000);
  assert.ok(q.margin > 0 && q.margin < q.fee);
});

test('대사: 부족, 메모 없는 일치, 미매칭, 중복 서명', () => {
  const tx = SD.parseCsv(fs.readFileSync(path.join(__dirname, 'samples/onchain.csv'), 'utf8'));
  const r = SD.reconcile(cases, tx, {});
  const get = (id) => r.results.find((x) => x.id === id);
  assert.equal(get('INV-2026-1201').state, '부족');
  assert.equal(get('INV-2026-1201').diff, -500);
  assert.equal(get('INV-2026-1204').state, '일치(메모 없음)');
  assert.equal(get('INV-2026-1206').state, '미입금');
  assert.equal(r.unmatched.length, 1);
  assert.deepEqual(r.dupSigs, ['5sampleSigAAA111']);
});

test('보고 기한: 완료 다음 날 11:00 KST', () => {
  assert.equal(SD.kst(SD.reportDeadline('2026-12-01T14:50:00Z')), '2026-12-02 11:00'); // KST 12/1 23:50
  assert.equal(SD.kst(SD.reportDeadline('2026-12-01T15:10:00Z')), '2026-12-03 11:00'); // KST 12/2 00:10
  const c = Object.assign({}, byId('INV-2026-1204'), { txs: [{ sig: 's', amount: 126000, time: '2026-11-30T14:50:00Z', dir: 'out' }] });
  const rows = SD.reportRows([c], {}, Date.parse('2026-12-01T03:00:00Z'));
  assert.equal(rows[0].state, '기한 초과');
  assert.equal(rows[0].krw, 126000 * 1448);
  assert.ok(SD.reportCsv(rows).includes('INV-2026-1204'));
});

test('CSV: 따옴표, 탭 구분, 수식 주입 방지', () => {
  assert.deepEqual(SD.parseCsv('a,b\n"x, ""y""",2\n'), [{ a: 'x, "y"', b: '2' }]);
  assert.deepEqual(SD.parseCsv('a\tb\n1\t2'), [{ a: '1', b: '2' }]);
  assert.ok(SD.toCsv(['h'], [['=SUM(A1)']]).includes("'=SUM(A1)"));
  assert.ok(SD.toCsv(['h'], [[-5]]).includes('\r\n-5\r\n'));
});

test('산출물: IVMS101, 분개 대차 일치, 테스트 매트릭스, 정책 문서', () => {
  const c = byId('INV-2026-1201');
  const m = SD.ivms101(c);
  assert.equal(m.beneficiary.accountNumber[0], c.address);
  assert.equal(m.transfer.reference, c.id);
  for (const book of [1440, 1450, 1460]) {
    const j = SD.journal(c, {}, book);
    assert.equal(j.reduce((a, r) => a + r[1], 0), j.reduce((a, r) => a + r[2], 0));
  }
  const tm = SD.testMatrix({});
  assert.equal(tm.length, 8 * 13);
  assert.equal(new Set(tm.map((r) => r[0])).size, tm.length);
  assert.ok(SD.testMatrix({ partial: 'prorata' }).some((r) => r[6].includes('도착분 먼저')));
  assert.ok(SD.policyDoc({ quoteMin: 30 }).includes('| 견적 유효시간 | 30분 |'));
  assert.ok(SD.dailySummary(cases, {}, null, Date.parse('2026-12-01T03:00:00Z')).includes('막힌 건'));
});
