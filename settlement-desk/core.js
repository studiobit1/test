/* 정산 데스크 코어 엔진. 브라우저(window.SD)와 Node(require) 양쪽에서 같은 코드를 쓴다.
   외부 호출이 없는 순수 함수만 둔다. 규정 수치는 설정값이며 실제 적용 전 확인이 필요하다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SD = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 해시 ----------
  const K256 = (() => {
    const k = []; let n = 2;
    const isPrime = (x) => { for (let i = 2; i * i <= x; i++) if (x % i === 0) return false; return true; };
    while (k.length < 64) { if (isPrime(n)) k.push(n); n++; }
    return k;
  })();
  const frac = (x) => ((x - Math.floor(x)) * 4294967296) >>> 0;
  const SHA_K = K256.map((p) => frac(Math.cbrt(p)));
  const SHA_H = K256.slice(0, 8).map((p) => frac(Math.sqrt(p)));
  function sha256(bytes) {
    const len = bytes.length, total = ((len + 9 + 63) >> 6) << 6;
    const m = new Uint8Array(total); m.set(bytes); m[len] = 0x80;
    const dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor(len / 536870912)); dv.setUint32(total - 4, (len * 8) >>> 0);
    const h = SHA_H.slice(), w = new Uint32Array(64);
    const rr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
      for (let i = 16; i < 64; i++) {
        const s0 = rr(w[i - 15], 7) ^ rr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rr(w[i - 2], 17) ^ rr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 64; i++) {
        const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25), ch = (e & f) ^ (~e & g);
        const t1 = (hh + S1 + ch + SHA_K[i] + w[i]) >>> 0;
        const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + mj) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      [a, b, c, d, e, f, g, hh].forEach((v, i) => { h[i] = (h[i] + v) >>> 0; });
    }
    const out = new Uint8Array(32), odv = new DataView(out.buffer);
    h.forEach((v, i) => odv.setUint32(i * 4, v));
    return out;
  }

  const M64 = (1n << 64n) - 1n;
  const KECCAK_ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  const KECCAK_RC = (() => {
    const rc = []; let R = 1;
    for (let round = 0; round < 24; round++) {
      let c = 0n;
      for (let j = 0; j < 7; j++) {
        R = ((R << 1) ^ ((R >> 7) * 0x71)) & 0xff;
        if (R & 2) c ^= 1n << ((1n << BigInt(j)) - 1n);
      }
      rc.push(c);
    }
    return rc;
  })();
  const rotl = (x, n) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);
  function keccak256(bytes) {
    const rate = 136, padLen = rate - (bytes.length % rate);
    const m = new Uint8Array(bytes.length + padLen); m.set(bytes);
    m[bytes.length] ^= 0x01; m[m.length - 1] ^= 0x80;
    const A = new Array(25).fill(0n), B = new Array(25), C = new Array(5);
    for (let o = 0; o < m.length; o += rate) {
      for (let i = 0; i < rate / 8; i++) {
        let v = 0n;
        for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(m[o + i * 8 + b]);
        A[i] ^= v;
      }
      for (let round = 0; round < 24; round++) {
        for (let x = 0; x < 5; x++) C[x] = A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20];
        for (let x = 0; x < 5; x++) {
          const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
          for (let y = 0; y < 25; y += 5) A[x + y] ^= D;
        }
        for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(A[x + 5 * y], KECCAK_ROT[x + 5 * y]);
        for (let x = 0; x < 5; x++) for (let y = 0; y < 25; y += 5) A[x + y] = B[x + y] ^ (~B[((x + 1) % 5) + y] & M64 & B[((x + 2) % 5) + y]);
        A[0] ^= KECCAK_RC[round];
      }
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 4; i++) for (let b = 0; b < 8; b++) out[i * 8 + b] = Number((A[i] >> BigInt(8 * b)) & 0xffn);
    return out;
  }
  const toHex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
  const utf8 = (s) => new TextEncoder().encode(s);

  // ---------- 주소 검증 ----------
  const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  function base58Decode(s) {
    let n = 0n;
    for (const ch of s) { const i = B58.indexOf(ch); if (i < 0) return null; n = n * 58n + BigInt(i); }
    const bytes = [];
    while (n > 0n) { bytes.unshift(Number(n & 0xffn)); n >>= 8n; }
    for (const ch of s) { if (ch === '1') bytes.unshift(0); else break; }
    return Uint8Array.from(bytes);
  }
  function guessFormat(a) {
    if (/^0x[0-9a-fA-F]{40}$/.test(a)) return 'evm';
    if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) return 'tron';
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return 'solana';
    return null;
  }
  const FORMAT_NAME = { evm: 'EVM(0x…)', tron: '트론(T…)', solana: '솔라나(base58)' };
  /** 체인에 맞는 주소인지 형식과 체크섬을 실제로 계산해 확인한다. */
  function validateAddress(chainId, addr) {
    const a = String(addr || '').trim();
    const chain = CHAINS[chainId];
    if (!a) return { level: 'block', msg: '수취 주소가 비어 있음' };
    if (!chain) return { level: 'block', msg: '알 수 없는 체인' };
    if (/\s/.test(a)) return { level: 'block', msg: '주소 안에 공백이 있음' };
    const fmt = guessFormat(a);
    if (fmt !== chain.addr) {
      return { level: 'block', msg: fmt ? `${FORMAT_NAME[fmt]} 형식 주소라 ${chain.name} 체인으로 보낼 수 없음` : `${chain.name} 주소 형식이 아님` };
    }
    if (chain.addr === 'evm') {
      const body = a.slice(2);
      if (body === body.toLowerCase() || body === body.toUpperCase()) return { level: 'warn', msg: '형식은 맞지만 대소문자 체크섬이 없어 오타를 잡을 수 없음. 체크섬 주소로 다시 받기' };
      const hash = toHex(keccak256(utf8(body.toLowerCase())));
      for (let i = 0; i < 40; i++) {
        const c = body[i];
        if (/[a-fA-F]/.test(c) && (parseInt(hash[i], 16) >= 8) !== (c === c.toUpperCase())) return { level: 'block', msg: 'EIP-55 체크섬 불일치. 주소에 오타가 있음' };
      }
      return { level: 'pass', msg: `${chain.name} 주소, EIP-55 체크섬 일치` };
    }
    if (chain.addr === 'tron') {
      const raw = base58Decode(a);
      if (!raw || raw.length !== 25 || raw[0] !== 0x41) return { level: 'block', msg: '트론 주소 길이 또는 접두 바이트가 맞지 않음' };
      const sum = sha256(sha256(raw.slice(0, 21)));
      for (let i = 0; i < 4; i++) if (sum[i] !== raw[21 + i]) return { level: 'block', msg: '트론 체크섬 불일치. 주소에 오타가 있음' };
      return { level: 'pass', msg: '트론 주소, 체크섬 일치' };
    }
    const raw = base58Decode(a);
    if (!raw || raw.length !== 32) return { level: 'block', msg: '솔라나 주소는 32바이트여야 함. 길이가 맞지 않음' };
    return { level: 'pass', msg: '솔라나 주소 형식 정상(32바이트). 솔라나 주소에는 체크섬이 없어 소액 선전송 확인을 권장' };
  }

  // ---------- 기준 데이터 ----------
  const CHAINS = {
    solana: { name: '솔라나', fast: 2, final: 13, feeUsd: 0.01, addr: 'solana', memo: true },
    ethereum: { name: '이더리움', fast: 15, final: 780, feeUsd: 1.5, addr: 'evm', memo: false },
    tron: { name: '트론', fast: 3, final: 57, feeUsd: 1.5, addr: 'tron', memo: false },
    base: { name: '베이스', fast: 2, final: 900, feeUsd: 0.01, addr: 'evm', memo: false }
  };
  const COINS = {
    USDC: { chains: ['solana', 'ethereum', 'base'], issuer: '서클' },
    USDT: { chains: ['tron', 'ethereum', 'solana'], issuer: '테더' },
    USDG: { chains: ['solana', 'ethereum'], issuer: '팍소스' }
  };
  const CORRIDORS = {
    VN: { name: '베트남', cur: 'VND', rate: 25400, offBp: 15 },
    PH: { name: '필리핀', cur: 'PHP', rate: 58.5, offBp: 20 },
    US: { name: '미국', cur: 'USD', rate: 1, offBp: 10 }
  };
  const DEFAULT_SETTINGS = {
    rate: 1450, feeBp: 40, quoteMin: 15,
    finality: 'final', partial: 'topup', refund: 'krw', fxOver: 'provider',
    travelRuleKrw: 1000000, singleLimitUsd: 500000, toleranceUsd: 0.01,
    payoutFixedKrw: 2000, prefundPct: 5, prefundDays: 1,
    wireKrw: 33000, wireUsd: 35, wireBp: 100,
    blocklist: [], highRisk: ['KP', 'IR', 'MM'], unregisteredCoins: ['USDT']
  };
  const STATUS = {
    new: '접수', quoted: '견적 확정', sent: '전송 완료', paid: '현지 지급 완료', reported: '보고 완료',
    closed: '종결', hold: '보류', rejected: '반려', refunded: '환불'
  };
  const settingsOf = (s) => Object.assign({}, DEFAULT_SETTINGS, s || {});

  // ---------- 공용 ----------
  const round2 = (n) => Math.round(n * 100) / 100;
  const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
  const pad = (v) => String(v).padStart(2, '0');
  const KST = 9 * 3600 * 1000;
  function kst(iso) {
    const t = Date.parse(iso); if (!Number.isFinite(t)) return '';
    const d = new Date(t + KST);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }
  /** 국경 간 이전 완료 다음 날 오전 11시(KST). 편람안 보도 기준이며 휴일 처리는 확정 서식을 따라야 한다. */
  function reportDeadline(iso) {
    const t = Date.parse(iso); if (!Number.isFinite(t)) return null;
    const d = new Date(t + KST);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 11, 0, 0) - KST).toISOString();
  }
  function parseCsv(text) {
    const rows = []; let row = [], cell = '', q = false;
    const s = String(text || '').replace(/^﻿/, '');
    const sep = s.split('\n')[0].includes('\t') ? '\t' : ',';
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c.trim() !== '')) rows.push(row); row = []; }
      else cell += ch;
    }
    row.push(cell); if (row.some((c) => c.trim() !== '')) rows.push(row);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.trim());
    return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
  }
  function toCsv(head, rows) {
    // 수식 주입 방지: =, +, -, @ 로 시작하는 문자열 셀은 작은따옴표로 무력화한다.
    const cell = (v) => {
      let s = v == null ? '' : String(v);
      if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s;
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  // ---------- 송금 건 ----------
  const ALIAS = {
    id: ['id', 'invoice', 'invoiceId', '송장', '송장번호', '송장ID'],
    originator: ['originator', '송금인', '송신인'],
    originatorBizNo: ['originatorBizNo', 'bizNo', '사업자번호', '사업자등록번호'],
    beneficiary: ['beneficiary', '수취인', '수신인'],
    country: ['country', 'beneficiaryCountry', '국가', '수취국가'],
    walletType: ['walletType', '지갑유형'],
    vasp: ['vasp', 'beneficiaryVasp', '상대사업자', '수취사업자'],
    address: ['address', 'wallet', '지갑주소', '수취주소', '주소'],
    coin: ['coin', 'asset', '코인', '자산'],
    chain: ['chain', 'network', '체인', '네트워크'],
    amountUsd: ['amountUsd', 'amount', '금액', '송장금액'],
    rate: ['rate', '환율'],
    purpose: ['purpose', '목적', '거래목적'],
    evidence: ['evidence', '증빙'],
    quotedAt: ['quotedAt', '견적시각'],
    note: ['note', '메모', '비고']
  };
  const CHAIN_ALIAS = { sol: 'solana', solana: 'solana', 솔라나: 'solana', eth: 'ethereum', ethereum: 'ethereum', erc20: 'ethereum', 이더리움: 'ethereum', tron: 'tron', trx: 'tron', trc20: 'tron', 트론: 'tron', base: 'base', 베이스: 'base' };
  function normalizeCase(row) {
    const c = {};
    for (const key in ALIAS) {
      const hit = ALIAS[key].find((a) => row[a] != null && String(row[a]).trim() !== '');
      c[key] = hit ? String(row[hit]).trim() : '';
    }
    c.coin = c.coin.toUpperCase();
    c.chain = CHAIN_ALIAS[c.chain.toLowerCase()] || c.chain.toLowerCase();
    c.country = c.country.toUpperCase();
    c.amountUsd = round2(num(c.amountUsd));
    c.rate = num(c.rate) || 0;
    c.walletType = /self|개인|unhosted/i.test(c.walletType) ? 'self' : 'vasp';
    c.evidence = row.evidence === true || /^(y|yes|true|1|o|있음|확인|완료)$/i.test(c.evidence);
    c.status = STATUS[row.status] ? row.status : 'new';
    c.txs = Array.isArray(row.txs) ? row.txs.map((t) => ({ sig: String(t.sig || ''), amount: round2(num(t.amount)), time: t.time || '', dir: t.dir === 'in' ? 'in' : 'out' })) : [];
    c.payoutRef = row.payoutRef || ''; c.payoutAt = row.payoutAt || ''; c.reportedAt = row.reportedAt || '';
    c.sample = !!row.sample;
    return c;
  }
  const krwOf = (c, s) => c.amountUsd * (c.rate || s.rate);

  /** 자금이 움직이기 전에 끝낼 수 있는 검사 전부. level: pass | warn | block */
  function preflight(c, settings, allCases) {
    const s = settingsOf(settings), out = [];
    const add = (id, name, level, msg, basis) => out.push({ id, name, level, msg, basis });
    const chain = CHAINS[c.chain], coin = COINS[c.coin];

    const need = { id: '송장 ID', originator: '송금인', originatorBizNo: '사업자번호', beneficiary: '수취인', country: '수취 국가', address: '수취 주소', coin: '코인', chain: '체인', purpose: '거래 목적' };
    const miss = Object.keys(need).filter((k) => !c[k]).map((k) => need[k]);
    if (!(c.amountUsd > 0)) miss.push('송장 금액');
    add('fields', '필수 항목', miss.length ? 'block' : 'pass', miss.length ? `빠진 항목: ${miss.join(', ')}` : '보고와 트래블룰에 필요한 항목이 모두 있음', '외환 이전 보고 항목');

    add('evidence', '지급 증빙', c.evidence ? 'pass' : 'block', c.evidence ? '송장·계약서 증빙 확인됨' : '증빙 확인 표시가 없음. 송장과 계약서를 받아 확인 후 진행', '외국환 지급 증빙');

    if (!coin || !chain) add('rail', '코인·체인', 'block', '지원하지 않는 코인 또는 체인', '내부 지원 목록');
    else if (!coin.chains.includes(c.chain)) add('rail', '코인·체인', 'block', `${c.coin}는 ${chain.name}에서 지원하지 않음. 가능한 체인: ${coin.chains.map((x) => CHAINS[x].name).join(', ')}`, '내부 지원 목록');
    else if (s.unregisteredCoins.includes(c.coin)) add('rail', '코인·체인', 'warn', `${c.coin}는 미신고 코인으로 표시돼 있음. 디지털자산법 시행 뒤 취급이 막힐 수 있어 대체 코인 경로 확인`, '디지털자산법안(지급토큰 승인·신고)');
    else add('rail', '코인·체인', 'pass', `${c.coin}, ${chain.name}`, '내부 지원 목록');

    if (chain) { const v = validateAddress(c.chain, c.address); add('address', '수취 주소', v.level, v.msg, '내부통제(전송은 되돌릴 수 없음)'); }

    const blocked = s.blocklist.map((x) => String(x).trim().toLowerCase()).filter(Boolean);
    if (c.address && blocked.includes(c.address.toLowerCase())) add('screen', '차단 목록·고위험 국가', 'block', '수취 주소가 자체 차단 목록과 일치. 거래 보류 후 의심거래보고 검토. 고객에게 보고 사실을 알리지 않음', '특금법 의심거래보고');
    else if (c.country && s.highRisk.includes(c.country)) add('screen', '차단 목록·고위험 국가', 'block', `수취 국가 ${c.country}는 고위험 국가로 설정돼 있음`, 'FATF 고위험 국가');
    else add('screen', '차단 목록·고위험 국가', 'pass', '자체 차단 목록과 고위험 국가에 해당 없음. 제재 목록 스크리닝은 전문 도구 결과를 따로 확인', '특금법·제재 목록');

    const krw = krwOf(c, s);
    if (krw >= s.travelRuleKrw) {
      if (c.walletType === 'self') add('travel', '트래블룰', 'warn', '개인지갑 수취. 수취인 본인 소유 증명과 위험평가 기록이 필요', '특금법 트래블룰·외환법 시행령안');
      else if (!c.vasp) add('travel', '트래블룰', 'block', `원화 환산 ${Math.round(krw).toLocaleString('ko-KR')}원으로 대상. 수취 사업자가 비어 있어 정보를 보낼 곳이 없음`, '특금법 트래블룰');
      else add('travel', '트래블룰', 'pass', `대상 거래. ${c.vasp}에 송수신인 정보 전송 필요`, '특금법 트래블룰');
    } else add('travel', '트래블룰', 'pass', `원화 환산 ${Math.round(krw).toLocaleString('ko-KR')}원으로 기준 금액 미만`, '특금법 트래블룰');

    if (chain) {
      const need2 = 90 + 15 + (s.finality === 'fast' ? chain.fast : chain.final) + 10;
      if (need2 > s.quoteMin * 60) add('quote', '견적 유효시간', 'warn', `${chain.name}는 견적부터 수취 확인까지 약 ${Math.ceil(need2 / 60)}분. 유효시간 ${s.quoteMin}분을 정상 거래도 넘김`, '약관(견적 유효시간)');
      else if (c.quotedAt && c.status === 'quoted' && Date.now() - Date.parse(c.quotedAt) > s.quoteMin * 60000) add('quote', '견적 유효시간', 'warn', '견적이 만료됨. 다시 견적 후 진행', '약관(견적 유효시간)');
      else add('quote', '견적 유효시간', 'pass', `유효 ${s.quoteMin}분 안에 처리 가능(예상 ${Math.ceil(need2 / 60)}분)`, '약관(견적 유효시간)');
    }

    const others = (allCases || []).filter((o) => o !== c);
    if (c.id && others.some((o) => o.id === c.id)) add('dup', '중복', 'block', '같은 송장 ID가 이미 있음. 이중 지급 위험', '내부통제');
    else if (others.some((o) => o.address && o.address === c.address && o.amountUsd === c.amountUsd && o.beneficiary === c.beneficiary)) add('dup', '중복', 'warn', '같은 수취인·주소·금액의 다른 건이 있음. 이중 청구 여부 확인', '내부통제');
    else add('dup', '중복', 'pass', '중복 없음', '내부통제');

    if (c.amountUsd > s.singleLimitUsd) add('limit', '건당 한도', 'warn', `건당 한도 USD ${s.singleLimitUsd.toLocaleString('en-US')} 초과. 상위 승인 필요`, '내부 한도');
    else add('limit', '건당 한도', 'pass', '한도 이내', '내부 한도');
    return out;
  }
  const worst = (checks) => (checks.some((k) => k.level === 'block') ? 'block' : checks.some((k) => k.level === 'warn') ? 'warn' : 'pass');

  function quote(c, settings) {
    const s = settingsOf(settings), chain = CHAINS[c.chain] || CHAINS.solana, co = CORRIDORS[c.country];
    const rate = c.rate || s.rate;
    const principal = c.amountUsd * rate, fee = principal * s.feeBp / 1e4;
    const netFee = chain.feeUsd * rate;
    const offFee = co ? principal * co.offBp / 1e4 : 0;
    const prefund = principal * (s.prefundPct / 100) * (s.prefundDays / 365);
    const cost = netFee + offFee + s.payoutFixedKrw + prefund;
    const wire = s.wireKrw + s.wireUsd * rate + principal * s.wireBp / 1e4;
    return {
      rate, principal, fee, debit: principal + fee,
      local: co ? c.amountUsd * co.rate : null, localCur: co ? co.cur : null,
      netFee, offFee, prefund, cost, margin: fee - cost,
      wire, saving: wire - fee, savingPct: wire > 0 ? (wire - fee) / wire * 100 : 0,
      etaSec: 90 + 15 + (s.finality === 'fast' ? chain.fast : chain.final) + 10
    };
  }

  // ---------- 대사 ----------
  /** 온체인 전송 내역(서명, 수량, 메모, 시각, 수신 주소)을 송장 ID 메모 기준으로 송금 건과 맞춘다. */
  function reconcile(cases, transfers, settings) {
    const s = settingsOf(settings);
    const seen = new Set(), dupSigs = [], used = new Set();
    const list = (transfers || []).map((t) => ({ sig: String(t.sig || t.signature || t.tx || t.txid || t.hash || '').trim(), amount: round2(num(t.amount != null ? t.amount : t.수량)), memo: String(t.memo || t.메모 || '').trim(), time: t.time || t.시각 || '', to: String(t.to || t.address || t.수신주소 || '').trim() }))
      .filter((t) => t.sig || t.amount);
    const uniq = list.filter((t) => { if (t.sig && seen.has(t.sig)) { dupSigs.push(t.sig); return false; } seen.add(t.sig); return true; });
    const results = cases.map((c) => {
      let hits = uniq.filter((t) => c.id && t.memo && t.memo.includes(c.id));
      let by = 'memo';
      if (!hits.length) { hits = uniq.filter((t) => !t.memo && t.to && t.to === c.address && !used.has(t)); by = hits.length ? 'address' : 'none'; }
      hits.forEach((t) => used.add(t));
      const got = round2(hits.reduce((a, t) => a + t.amount, 0)), diff = round2(got - c.amountUsd);
      let state, action;
      if (!hits.length) { state = '미입금'; action = c.status === 'new' || c.status === 'quoted' ? '전송 전' : '전송 기록은 있는데 내역에 없음. 서명과 메모 확인'; }
      else if (Math.abs(diff) <= s.toleranceUsd) { state = by === 'address' ? '일치(메모 없음)' : '일치'; action = by === 'address' ? '주소로만 맞춤. 메모에 송장 ID를 남기도록 송금 절차 보완' : '현지 지급 진행'; }
      else if (diff < 0) { state = '부족'; action = s.partial === 'topup' ? `지급 보류. ${Math.abs(diff).toFixed(2)} 보충 전송 요청` : `도착분 먼저 지급, 부족분 ${Math.abs(diff).toFixed(2)}은 별도 지급(대사 키 분리 주의)`; }
      else { state = '초과'; action = `${diff.toFixed(2)} 초과 입금. 반환 또는 다음 송장 상계를 고객과 확인`; }
      return { id: c.id, expected: c.amountUsd, received: got, diff, state, action, by, transfers: hits };
    });
    return { results, unmatched: uniq.filter((t) => !used.has(t)), dupSigs };
  }

  // ---------- 산출물 ----------
  function reportRows(cases, settings, now) {
    const s = settingsOf(settings), t0 = now || Date.now(), rows = [];
    for (const c of cases) for (const t of c.txs) {
      const due = reportDeadline(t.time);
      const state = c.reportedAt ? '보고 완료' : !due ? '시각 없음' : Date.parse(due) < t0 ? '기한 초과' : Date.parse(due) - t0 < 3 * 3600000 ? '3시간 이내' : '대기';
      rows.push({ dir: t.dir === 'in' ? '유입' : '유출', time: kst(t.time), coin: c.coin, chain: (CHAINS[c.chain] || {}).name || c.chain, amount: t.amount, krw: Math.round(t.amount * (c.rate || s.rate)), originator: c.originator, bizNo: c.originatorBizNo, beneficiary: c.beneficiary, country: c.country, address: c.address, vasp: c.walletType === 'self' ? '개인지갑' : c.vasp, purpose: c.purpose, invoice: c.id, sig: t.sig, due: due ? kst(due) : '', dueIso: due, state });
    }
    return rows;
  }
  const REPORT_HEAD = ['구분', '완료시각(KST)', '자산', '체인', '수량', '원화환산', '송신인', '사업자번호', '수신인', '수취국가', '수취지갑', '상대사업자', '거래목적', '송장ID', '전송서명', '보고기한(KST)', '상태'];
  const reportCsv = (rows) => toCsv(REPORT_HEAD, rows.map((r) => [r.dir, r.time, r.coin, r.chain, r.amount, r.krw, r.originator, r.bizNo, r.beneficiary, r.country, r.address, r.vasp, r.purpose, r.invoice, r.sig, r.due, r.state]));

  /** IVMS101 구조를 따른 참고용 메시지. 실제 전송은 트래블룰 솔루션 규격을 따라야 한다. */
  function ivms101(c) {
    const legal = (name, extra) => ({ legalPerson: Object.assign({ name: { nameIdentifier: [{ legalPersonName: name, legalPersonNameIdentifierType: 'LEGL' }] } }, extra) });
    return {
      originator: { originatorPersons: [legal(c.originator, { nationalIdentification: { nationalIdentifier: c.originatorBizNo, nationalIdentifierType: 'TXID', countryOfIssue: 'KR' }, countryOfRegistration: 'KR' })], accountNumber: [] },
      beneficiary: { beneficiaryPersons: [legal(c.beneficiary, { countryOfRegistration: c.country })], accountNumber: [c.address] },
      beneficiaryVASP: c.walletType === 'self' ? null : { beneficiaryVASP: legal(c.vasp) },
      transfer: { asset: c.coin, network: c.chain, amount: String(c.amountUsd), reference: c.id, purpose: c.purpose }
    };
  }
  /** 송금인(수입사) 쪽 분개. bookRate는 송장 인식일 장부환율. */
  function journal(c, settings, bookRate) {
    const q = quote(c, settings), book = c.amountUsd * (bookRate || q.rate), fx = q.principal - book;
    const rows = [['외상매입금', Math.round(book), 0, `${c.id} 수입대금 결제`], ['지급수수료', Math.round(q.fee), 0, '정산 수수료']];
    if (Math.round(fx) > 0) rows.push(['외환차손', Math.round(fx), 0, '장부환율과 결제환율 차이']);
    if (Math.round(fx) < 0) rows.push(['외환차익', 0, Math.round(-fx), '장부환율과 결제환율 차이']);
    rows.push(['보통예금', 0, Math.round(book) + Math.round(q.fee) + Math.round(fx), '원화 출금']);
    return rows;
  }
  const won = (n) => '₩' + Math.round(n).toLocaleString('ko-KR');
  function quoteText(c, settings) {
    const s = settingsOf(settings), q = quote(c, settings), chain = CHAINS[c.chain] || {};
    return [
      `[정산 견적] ${c.id}`,
      `송금인: ${c.originator} / 수취인: ${c.beneficiary}(${c.country})`,
      `송장 금액: USD ${c.amountUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
      `적용 환율: ${q.rate.toLocaleString('ko-KR')}원/달러 (유효 ${s.quoteMin}분)`,
      `수수료: ${won(q.fee)} (${s.feeBp}bp)`,
      `원화 출금액: ${won(q.debit)}`,
      q.local != null ? `현지 지급액: ${q.localCur} ${Math.round(q.local).toLocaleString('en-US')}` : null,
      `결제 레일: ${c.coin} · ${chain.name || c.chain}, 예상 소요 약 ${Math.ceil(q.etaSec / 60)}분(현지 지급 제외)`,
      `은행 전신송금 대비: ${won(q.saving)} 절감(${q.savingPct.toFixed(0)}%, 가정값 기준)`,
      `견적 초과 시: ${s.fxOver === 'provider' ? '환차는 당사 부담' : '재견적 후 고객 동의'}`
    ].filter(Boolean).join('\n');
  }
  /** 건별로 지금 해야 할 일 하나. */
  function nextAction(c, settings, allCases, recon) {
    const checks = preflight(c, settings, allCases), lv = worst(checks);
    const r = recon && recon.results.find((x) => x.id === c.id);
    if (['closed', 'rejected', 'refunded'].includes(c.status)) return { level: 'pass', text: STATUS[c.status] };
    if (c.status === 'hold') return { level: 'block', text: '보류 중. 준법 검토 결과 대기' };
    if (lv === 'block' && (c.status === 'new' || c.status === 'quoted')) return { level: 'block', text: checks.find((k) => k.level === 'block').msg };
    if (c.status === 'new') return { level: lv, text: lv === 'warn' ? '주의 항목 확인 후 견적 확정' : '견적 확정' };
    if (c.status === 'quoted') return { level: lv, text: '원화 출금 확인 후 온체인 전송, 서명 기록' };
    if (c.status === 'sent') {
      if (r && (r.state === '부족' || r.state === '초과')) return { level: 'block', text: r.action };
      return { level: 'warn', text: '수취 금액 대조 후 현지 지급' };
    }
    if (c.status === 'paid') {
      const due = c.txs.map((t) => reportDeadline(t.time)).filter(Boolean).sort()[0];
      return { level: due && Date.parse(due) < Date.now() ? 'block' : 'warn', text: `외환 이전 보고${due ? `, 기한 ${kst(due)}` : ''}` };
    }
    return { level: 'pass', text: '대사와 회계 처리 후 종결' };
  }
  function dailySummary(cases, settings, recon, now) {
    const count = (f) => cases.filter(f).length;
    const acts = cases.map((c) => ({ c, a: nextAction(c, settings, cases, recon) }));
    const rep = reportRows(cases, settings, now);
    const total = cases.filter((c) => c.txs.length).reduce((a, c) => a + c.amountUsd, 0);
    const lines = [
      `[정산 일일 요약] ${kst(new Date(now || Date.now()).toISOString())} KST`,
      `전체 ${cases.length}건: 접수 ${count((c) => c.status === 'new')}, 견적 ${count((c) => c.status === 'quoted')}, 전송 ${count((c) => c.status === 'sent')}, 지급 ${count((c) => c.status === 'paid')}, 보고 ${count((c) => c.status === 'reported')}, 종결 ${count((c) => c.status === 'closed')}`,
      `전송 금액 합계: USD ${total.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
      `보고 대기 ${rep.filter((r) => r.state !== '보고 완료').length}건(기한 초과 ${rep.filter((r) => r.state === '기한 초과').length}건)`
    ];
    const blocks = acts.filter((x) => x.a.level === 'block');
    if (blocks.length) { lines.push('', '막힌 건:'); blocks.forEach((x) => lines.push(`- ${x.c.id}: ${x.a.text}`)); }
    return lines.join('\n');
  }

  // ---------- 기획 도구 ----------
  /** 지원 레일 전체에 대해 정책 설정이 반영된 테스트 케이스를 만든다. */
  function testMatrix(settings) {
    const s = settingsOf(settings), rows = [];
    const fin = s.finality === 'fast' ? '빠른 확인' : '최종 확정';
    const scen = (ch) => [
      ['정상', '정상 송금', '모든 사전 점검 통과 건', '견적 확정 → 전송 → 대조 → 지급 → 보고', `${fin} 후 현지 지급, 대사 일치, 보고 레코드 1건 생성`, '기본 흐름'],
      ['주소', '다른 체인 형식 주소', `${ch.name} 건에 다른 체인 형식의 주소 입력`, '건 등록 후 사전 점검', '수취 주소 항목 차단, 견적 확정 불가, 자금 이동 없음', '내부통제'],
      ['주소', ch.addr === 'solana' ? '길이 오류 주소' : '체크섬 오류 주소', ch.addr === 'solana' ? '31바이트로 줄인 주소 입력' : '정상 주소에서 한 글자를 바꿔 입력', '건 등록 후 사전 점검', ch.addr === 'solana' ? '길이 오류로 차단' : '체크섬 불일치로 차단', '내부통제'],
      ['스크리닝', '차단 목록 적중', '수취 주소를 차단 목록에 등록', '건 등록 후 사전 점검', '차단, 상태를 보류로 전환, 고객 화면에 보고 사실 미노출, 자금 이동 없음', '특금법 의심거래보고'],
      ['트래블룰', '수취 사업자 누락', `원화 환산 ${s.travelRuleKrw.toLocaleString('ko-KR')}원 이상, 수취 사업자 공란`, '건 등록 후 사전 점검', '트래블룰 항목 차단', '특금법 트래블룰'],
      ['트래블룰', '기준 금액 미만', `원화 환산 ${s.travelRuleKrw.toLocaleString('ko-KR')}원 미만`, '건 등록 후 사전 점검', '트래블룰 대상 아님으로 통과', '특금법 트래블룰'],
      ['견적', '견적 만료 후 전송', `견적 확정 후 ${s.quoteMin}분 경과`, '만료 뒤 전송 시도', s.fxOver === 'provider' ? '기존 견적대로 처리, 환차는 제공자 손익에 반영' : '재견적 화면 노출, 고객 동의 전 전송 불가', '약관(견적 유효시간)'],
      ['대조', '부분 입금', '송장 금액보다 1% 적게 전송', '전송 내역 대사', s.partial === 'topup' ? '상태 부족, 지급 보류, 보충 전송 후 합산 일치 시 지급 1회, 보고 레코드 2건' : '도착분 먼저 지급, 부족분 별도 지급, 지급 참조 2개, 보고 레코드 2건', '내부통제'],
      ['대조', '초과 입금', '송장 금액보다 많게 전송', '전송 내역 대사', '상태 초과, 반환 또는 상계 확인 안내', '내부통제'],
      ['대조', ch.memo ? '메모 누락' : '메모 미지원 체인', '메모 없이 전송', '전송 내역 대사', '수신 주소로 맞추고 메모 없음으로 표시', '내부통제'],
      ['지급', '현지 지급 실패', '현지 은행이 예금주명 불일치로 반려', '지급 실패 처리', s.refund === 'krw' ? '코인 회수 후 원화 환불, 수수료 반환, 재환전 차손 고지, 보고 레코드 유입 1건 추가' : '코인 그대로 환불, 보고 레코드 유입 1건 추가', '약관(환불)'],
      ['중복', '같은 송장 ID 재등록', '이미 있는 송장 ID로 건 등록', '건 등록 후 사전 점검', '중복 항목 차단', '내부통제'],
      ['보고', '보고 기한', '전송 완료 시각 23:50(KST)', '보고 레코드 조회', '보고 기한이 다음 날 11:00(KST)으로 표시, 기한 지나면 기한 초과', '외환법 보고(편람안)']
    ];
    let n = 0;
    for (const coin in COINS) for (const chId of COINS[coin].chains) {
      const ch = CHAINS[chId];
      for (const [cat, title, pre, step, expect, basis] of scen(ch)) {
        n++;
        rows.push([`TC-STL-${String(n).padStart(3, '0')}`, cat, `${coin}·${ch.name}`, title, pre, step, expect, basis]);
      }
    }
    return rows;
  }
  const TEST_HEAD = ['TCID', '분류', '레일', '케이스', '사전조건', '절차', '기대결과', '근거'];
  function policyDoc(settings) {
    const s = settingsOf(settings);
    const rails = Object.keys(COINS).map((c) => `| ${c} | ${COINS[c].issuer} | ${COINS[c].chains.map((x) => CHAINS[x].name).join(', ')} | ${s.unregisteredCoins.includes(c) ? '미신고 표시, 대체 경로 필요' : '사용'} |`).join('\n');
    const chains = Object.values(CHAINS).map((c) => `| ${c.name} | ${c.fast}초 | ${c.final >= 60 ? Math.round(c.final / 60) + '분' : c.final + '초'} | ${c.feeUsd} | ${c.memo ? '지원' : '미지원'} |`).join('\n');
    return `# 스테이블코인 정산 정책 정의서(초안)

설정값에서 자동 생성한 문서다. 체인 수치와 규정 인용은 가정이며 확정 전 검토가 필요하다.

## 1. 처리 원칙
- 주소 검증, 차단 목록 대조, 트래블룰 확인은 원화 출금 전에 끝낸다. 온체인 전송은 되돌릴 수 없다.
- 대사 키는 송장 ID 하나다. 온체인 메모, 트래블룰 참조, 현지 지급 참조, 보고 레코드에 같은 값을 쓴다.
- 보고 레코드는 전송과 함께 만든다. 보충·회수 전송도 각각 한 건이다.

## 2. 정책
| 항목 | 값 |
|---|---|
| 견적 유효시간 | ${s.quoteMin}분 |
| 견적 초과 환차 | ${s.fxOver === 'provider' ? '제공자 부담' : '고객 재견적 후 동의'} |
| 지급 시작 기준 | ${s.finality === 'fast' ? '빠른 확인 후' : '최종 확정 후'} |
| 부분 입금 | ${s.partial === 'topup' ? '지급 보류, 보충 후 일괄 지급' : '도착분 먼저 지급'} |
| 지급 실패 환불 | ${s.refund === 'krw' ? '원화 환불(재환전 차손 고객 부담, 수수료 반환)' : '코인 그대로 환불'} |
| 수수료 | ${s.feeBp}bp |
| 트래블룰 기준 금액 | 원화 환산 ${s.travelRuleKrw.toLocaleString('ko-KR')}원 이상 |
| 건당 한도 | USD ${s.singleLimitUsd.toLocaleString('en-US')} 초과 시 상위 승인 |
| 대사 허용 오차 | USD ${s.toleranceUsd} |
| 고위험 국가 | ${s.highRisk.join(', ') || '없음'} |
| 외환 이전 보고 기한 | 이전 완료 다음 날 11:00 KST(편람안) |

## 3. 지원 레일
| 코인 | 발행사 | 체인 | 상태 |
|---|---|---|---|
${rails}

## 4. 체인 가정값
| 체인 | 빠른 확인 | 최종 확정 | 건당 수수료(USD) | 메모 |
|---|---|---|---|---|
${chains}

## 5. 예외 처리
| 상황 | 처리 | 자금 이동 |
|---|---|---|
| 주소 형식·체크섬 오류 | 반려, 송금인에게 재확인 요청 | 없음 |
| 차단 목록 적중 | 보류, 의심거래보고 검토, 고객에게 보고 사실 미통지 | 없음 |
| 트래블룰 정보 부족 | 수취 사업자 확인 전까지 진행 불가 | 없음 |
| 부분 입금 | ${s.partial === 'topup' ? '지급 보류, 보충 요청' : '도착분 지급, 부족분 별도 지급'} | 전송 ${s.partial === 'topup' ? '2건, 지급 1건' : '2건, 지급 2건'} |
| 초과 입금 | 반환 또는 다음 송장 상계를 고객과 확인 | 반환 시 유입 1건 |
| 현지 지급 실패 | ${s.refund === 'krw' ? '회수 후 원화 환불' : '코인 환불'} | 유입 1건 |
| 견적 만료 | ${s.fxOver === 'provider' ? '기존 견적 유지, 환차 내부 손익' : '재견적, 동의 전 중단'} | 정상 |
`;
  }

  return {
    sha256, keccak256, toHex, utf8, base58Decode, validateAddress, guessFormat,
    CHAINS, COINS, CORRIDORS, DEFAULT_SETTINGS, STATUS, settingsOf,
    parseCsv, toCsv, normalizeCase, preflight, worst, quote, reconcile,
    reportRows, reportCsv, REPORT_HEAD, reportDeadline, kst, ivms101, journal, quoteText,
    nextAction, dailySummary, testMatrix, TEST_HEAD, policyDoc, round2, num
  };
});
