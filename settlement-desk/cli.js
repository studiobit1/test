#!/usr/bin/env node
/* 정산 데스크 CLI. 예: node cli.js check samples/invoices.csv */
const fs = require('node:fs');
const SD = require('./core.js');
const [cmd, a, b] = process.argv.slice(2);
const flag = (name) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : null; };
const settings = flag('settings') ? JSON.parse(fs.readFileSync(flag('settings'), 'utf8')) : {};
const load = (f) => SD.parseCsv(fs.readFileSync(f, 'utf8'));
const out = (text) => { const f = flag('out'); if (f) { fs.writeFileSync(f, text); console.error(`저장: ${f}`); } else process.stdout.write(text.replace(/^﻿/, '')); };
const MARK = { pass: '통과', warn: '주의', block: '차단' };

if (cmd === 'check' && a) {
  const cases = load(a).map(SD.normalizeCase);
  let blocked = 0;
  for (const c of cases) {
    const checks = SD.preflight(c, settings, cases), lv = SD.worst(checks);
    if (lv === 'block') blocked++;
    console.log(`\n[${MARK[lv]}] ${c.id || '(송장 ID 없음)'}  ${c.beneficiary}  ${c.coin}·${c.chain}  USD ${c.amountUsd}`);
    checks.filter((k) => k.level !== 'pass').forEach((k) => console.log(`  - ${MARK[k.level]} ${k.name}: ${k.msg}`));
  }
  console.log(`\n${cases.length}건 중 차단 ${blocked}건`);
  process.exitCode = blocked ? 1 : 0;
} else if (cmd === 'recon' && a && b) {
  const r = SD.reconcile(load(a).map(SD.normalizeCase), load(b), settings);
  out(SD.toCsv(['송장ID', '기대', '수취', '차이', '상태', '조치'], r.results.map((x) => [x.id, x.expected, x.received, x.diff, x.state, x.action])));
  console.error(`미매칭 전송 ${r.unmatched.length}건, 중복 서명 ${r.dupSigs.length}건`);
} else if (cmd === 'quote' && a) {
  load(a).map(SD.normalizeCase).forEach((c) => console.log(SD.quoteText(c, settings) + '\n'));
} else if (cmd === 'tests') {
  out(SD.toCsv(SD.TEST_HEAD, SD.testMatrix(settings)));
} else if (cmd === 'policy') {
  out(SD.policyDoc(settings));
} else if (cmd === 'address' && a && b) {
  const v = SD.validateAddress(a, b); console.log(`${MARK[v.level]}: ${v.msg}`); process.exitCode = v.level === 'block' ? 1 : 0;
} else {
  console.log(`사용법:
  node cli.js check <송금건.csv>              사전 점검(차단이 있으면 종료 코드 1)
  node cli.js recon <송금건.csv> <전송내역.csv>  송장 ID 메모 기준 대사
  node cli.js quote <송금건.csv>              고객용 견적 문구
  node cli.js tests [--out tc.csv]           테스트 케이스 매트릭스
  node cli.js policy [--out policy.md]       정책 정의서 초안
  node cli.js address <체인> <주소>           주소 형식·체크섬 확인
공통: --settings settings.json`);
}
