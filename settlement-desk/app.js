/* 정산 데스크 화면. 계산은 전부 core.js(SD)가 하고, 여기서는 상태 저장과 그리기만 한다. */
(() => {
  'use strict';
  const SD = window.SD;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const won = (n) => '₩' + Math.round(n).toLocaleString('ko-KR');
  const usd = (n) => 'USD ' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const LV = { block: '차단', warn: '주의', pass: '통과' };
  const chip = (lv, text) => `<span class="chip ${lv}">${esc(text || LV[lv])}</span>`;
  const short = (s) => (s && s.length > 18 ? s.slice(0, 8) + '…' + s.slice(-6) : s || '');

  const state = { cases: [], txText: '', settings: {}, view: 'today', open: new Set(), recon: null };
  let store = null; // {load, save, label}
  let downloads = null;

  // ---------- 예시 ----------
  function sampleCases() {
    const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
    const base = (o) => SD.normalizeCase(Object.assign({ originator: '가람무역(주)', originatorBizNo: '000-00-00001', purpose: '수입대금 지급', evidence: 'Y', rate: 1450, sample: true }, o));
    return [
      base({ id: 'INV-2026-1201', beneficiary: 'Mekong Weave Co. Ltd.', country: 'VN', vasp: 'Saigon Digital Pay (가상)', address: '9EEABDAJRrK1G2FFnKLkeicWeBSqeRj43CPdbixD76mR', coin: 'USDC', chain: 'solana', amountUsd: 50000, status: 'sent', txs: [{ sig: '5sampleSigAAA111', amount: 49500, time: ago(2), dir: 'out' }] }),
      base({ id: 'INV-2026-1202', originator: '한빛전자부품(주)', originatorBizNo: '000-00-00002', beneficiary: 'Luzon Harbor Trading Inc.', country: 'PH', vasp: 'Manila Coin Desk (가상)', address: '0x3524D9e9af303B6855e4A319Ebb88089B75697Ab', coin: 'USDC', chain: 'base', amountUsd: 18400 }),
      base({ id: 'INV-2026-1203', beneficiary: 'Cascade Parts LLC', country: 'US', vasp: '', address: 'TXCDDZBGT31aaB9RPVoCV4tZb1KNit3Tu5', coin: 'USDT', chain: 'tron', amountUsd: 7200 }),
      base({ id: 'INV-2026-1204', originator: '동해식품(주)', originatorBizNo: '000-00-00003', beneficiary: 'Mekong Weave Co. Ltd.', country: 'VN', vasp: 'Saigon Digital Pay (가상)', address: '0xd96CA4ce97e32e0F5E06075244b859e502B7F1B4', coin: 'USDG', chain: 'ethereum', amountUsd: 126000, rate: 1448, status: 'paid', payoutRef: 'PAYOUT-INV-2026-1204', txs: [{ sig: '0xsamplesigbbb222', amount: 126000, time: ago(30), dir: 'out' }] }),
      base({ id: 'INV-2026-1205', originator: '한빛전자부품(주)', originatorBizNo: '000-00-00002', beneficiary: 'Luzon Harbor Trading Inc.', country: 'PH', vasp: 'Manila Coin Desk (가상)', address: 'C9ttFN2XQ1wEco3CZXGpYB2DT9zdHB3aP8Z1fxqxs4mx', coin: 'USDC', chain: 'ethereum', amountUsd: 3100, evidence: '' }),
      base({ id: 'INV-2026-1206', originator: '동해식품(주)', originatorBizNo: '000-00-00003', beneficiary: 'Harbor Nine Pte.', country: 'VN', walletType: 'self', address: 'HMEBfRV1EjAUXA1kWwkDnhWRrXmKWZRXGzbsmcKs4jYe', coin: 'USDC', chain: 'solana', amountUsd: 640, purpose: '샘플 대금', status: 'quoted', quotedAt: ago(0.05) })
    ];
  }
  const SAMPLE_TX = () => ['sig,amount,memo,time,to',
    `5sampleSigAAA111,49500,INV-2026-1201,${new Date(Date.now() - 2 * 3600000).toISOString()},9EEABDAJRrK1G2FFnKLkeicWeBSqeRj43CPdbixD76mR`,
    `0xsamplesigbbb222,126000,,${new Date(Date.now() - 30 * 3600000).toISOString()},0xd96CA4ce97e32e0F5E06075244b859e502B7F1B4`,
    `5sampleSigCCC333,900,INV-2026-9999,${new Date(Date.now() - 3600000).toISOString()},HMEBfRV1EjAUXA1kWwkDnhWRrXmKWZRXGzbsmcKs4jYe`].join('\n');

  // ---------- 저장 ----------
  const LS_KEY = 'settlement-desk-v1';
  const localStore = {
    label: '이 기기에만 저장',
    async load() { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; } },
    async save(data) { localStorage.setItem(LS_KEY, JSON.stringify(data)); }
  };
  async function pickStore() {
    if (!(window.claude && typeof window.claude.use === 'function')) return localStore;
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      const id = db && user ? await user.id() : null;
      if (!id) return localStore;
      const ref = db.collection('data/users/' + id).doc('workspace');
      return {
        label: '내 계정에 저장(나만 보임)',
        async load() { const snap = await ref.get(); return snap.exists ? snap.data() : null; },
        async save(data) { await ref.set(data); }
      };
    } catch (e) { return localStore; }
  }
  const snapshot = () => JSON.parse(JSON.stringify({ kind: 'workspace', v: 1, cases: state.cases, txText: state.txText, settings: state.settings, updatedAt: new Date().toISOString() }));
  let saveTimer = null, saving = false, dirty = false;
  function persist() {
    dirty = true;
    $('#saveState').textContent = '저장 중';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 600);
  }
  async function flush() {
    if (saving || !store) return;
    saving = true; dirty = false;
    try { await store.save(snapshot()); $('#saveState').textContent = store.label; }
    catch (e) {
      if (store !== localStore) { store = localStore; dirty = true; }
      else $('#saveState').textContent = '저장하지 못함. 설정 탭에서 내보내기로 백업하세요';
    }
    saving = false;
    if (dirty) flush();
  }
  function adopt(data) {
    if (!data || !Array.isArray(data.cases)) return false;
    state.cases = data.cases.map(SD.normalizeCase);
    state.txText = typeof data.txText === 'string' ? data.txText : '';
    state.settings = data.settings && typeof data.settings === 'object' ? data.settings : {};
    return true;
  }

  // ---------- 파생 ----------
  const S = () => SD.settingsOf(state.settings);
  function runRecon() {
    const tx = SD.parseCsv(state.txText);
    state.recon = tx.length ? SD.reconcile(state.cases, tx, state.settings) : null;
  }
  const actions = () => state.cases.map((c) => ({ c, a: SD.nextAction(c, state.settings, state.cases, state.recon) }));

  // ---------- 그리기 ----------
  function table(head, rows, numCols) {
    const nc = numCols || [];
    return `<div class="tablewrap"><table><thead><tr>${head.map((h, i) => `<th${nc.includes(i) ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => '<tr>' + r.map((d, i) => `<td${nc.includes(i) ? ' class="num"' : ''}>${d}</td>`).join('') + '</tr>').join('')}</tbody></table></div>`;
  }
  function renderToday() {
    const acts = actions(), rep = SD.reportRows(state.cases, state.settings);
    const blocked = acts.filter((x) => x.a.level === 'block').length;
    const live = state.cases.filter((c) => ['quoted', 'sent', 'paid'].includes(c.status)).length;
    const repWait = rep.filter((r) => r.state !== '보고 완료'), repLate = repWait.filter((r) => r.state === '기한 초과').length;
    const mism = state.recon ? state.recon.results.filter((r) => r.state === '부족' || r.state === '초과').length + state.recon.unmatched.length : 0;
    const order = { block: 0, warn: 1, pass: 2 };
    const todo = acts.filter((x) => !['closed', 'rejected', 'refunded'].includes(x.c.status)).sort((p, q) => order[p.a.level] - order[q.a.level]);
    $('#v-today').innerHTML = `
      <dl class="stats">
        <div><dt>막힌 건</dt><dd class="${blocked ? 'bad' : ''}">${blocked}<small> / ${state.cases.length}건</small></dd></div>
        <div><dt>진행 중</dt><dd>${live}</dd></div>
        <div><dt>보고 대기</dt><dd class="${repLate ? 'bad' : ''}">${repWait.length}${repLate ? `<small> 기한 초과 ${repLate}</small>` : ''}</dd></div>
        <div><dt>대사 불일치</dt><dd class="${mism ? 'bad' : ''}">${state.recon ? mism : '<small>내역 없음</small>'}</dd></div>
      </dl>
      <div class="block"><h2>지금 할 일</h2>
        ${todo.length ? `<ul class="todo">${todo.map((x) => `<li><button type="button" data-go="${esc(x.c.id)}">${chip(x.a.level)}<span><span class="who">${esc(x.c.id)} · ${esc(x.c.beneficiary)}</span><span class="what">${esc(x.a.text)}</span></span></button></li>`).join('')}</ul>` : '<p class="empty">처리할 건이 없습니다. 송금 건 탭에서 한 건을 추가하거나 CSV를 가져오세요.</p>'}
      </div>
      <div class="block"><h2>일일 요약</h2>
        <p class="hint">슬랙이나 메일에 붙일 수 있는 문구입니다.</p>
        <div class="row"><button class="b main" type="button" data-copy="daily">요약 복사</button><button class="b" type="button" data-show="daily">내용 보기</button></div>
      </div>`;
  }
  function caseHtml(c) {
    const checks = SD.preflight(c, state.settings, state.cases), lv = SD.worst(checks);
    const q = SD.quote(c, state.settings), a = SD.nextAction(c, state.settings, state.cases, state.recon);
    const chain = SD.CHAINS[c.chain], id = esc(c.id);
    const r = state.recon && state.recon.results.find((x) => x.id === c.id);
    const locked = lv === 'block';
    const statusOpts = Object.keys(SD.STATUS).map((k) => `<option value="${k}"${k === c.status ? ' selected' : ''}${locked && ['quoted', 'sent', 'paid'].includes(k) && k !== c.status ? ' disabled' : ''}>${SD.STATUS[k]}</option>`).join('');
    const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    return `<details class="case" data-id="${id}"${state.open.has(c.id) ? ' open' : ''}>
      <summary>${chip(a.level === 'block' ? 'block' : lv)}<span class="id">${id}</span><span class="amt">${esc(usd(c.amountUsd))}</span>
        <span class="sub">${esc(c.beneficiary || '수취인 없음')} · ${esc(c.coin)} ${esc(chain ? chain.name : c.chain)} · ${esc(SD.STATUS[c.status])}${c.sample ? ' · 예시' : ''}</span></summary>
      <div class="body">
        <p class="next">다음: ${esc(a.text)}</p>
        <ul class="checks">${checks.map((k) => `<li>${chip(k.level)}<span><span class="nm">${esc(k.name)}</span> ${esc(k.msg)}<span class="basis">${esc(k.basis)}</span></span></li>`).join('')}</ul>
        <div class="block"><p class="sub-h">견적</p>
          <dl class="kv">
            <dt>원화 출금액</dt><dd><strong>${won(q.debit)}</strong> (수수료 ${won(q.fee)} 포함, ${q.rate.toLocaleString('ko-KR')}원/달러)</dd>
            ${q.local != null ? `<dt>현지 지급액</dt><dd>${esc(q.localCur)} ${Math.round(q.local).toLocaleString('en-US')}</dd>` : ''}
            <dt>전신송금 대비</dt><dd>${won(q.saving)} 절감 (${q.savingPct.toFixed(0)}%)</dd>
            <dt>건당 원가·마진</dt><dd>${won(q.cost)} · ${won(q.margin)}</dd>
            <dt>수취 주소</dt><dd class="mono">${esc(c.address)}</dd>
            ${r ? `<dt>대사</dt><dd>${esc(r.state)}, 수취 ${esc(usd(r.received))}</dd>` : ''}
          </dl>
        </div>
        <div class="block"><p class="sub-h">처리</p>
          <div class="row">
            <label class="f" style="flex:0 1 170px">상태<select data-act="status" data-id="${id}" id="st-${id}">${statusOpts}</select></label>
            <label class="f" style="flex:0 1 190px">현지 지급 참조<input data-act="payout" data-id="${id}" id="po-${id}" value="${esc(c.payoutRef)}"></label>
          </div>
          ${locked ? '<p class="hint">차단 항목이 풀리기 전에는 견적 확정과 전송으로 넘길 수 없습니다.</p>' : ''}
          ${c.txs.length ? table(['구분', '서명', '수량', '시각(KST)', ''], c.txs.map((t, i) => [t.dir === 'in' ? '유입' : '유출', `<span class="mono">${esc(short(t.sig))}</span>`, esc(t.amount.toLocaleString('en-US')), esc(SD.kst(t.time)), `<button class="b" type="button" data-act="deltx" data-id="${id}" data-i="${i}">지움</button>`]), [2]) : ''}
          <div class="row">
            <label class="f" style="flex:2 1 180px">전송 서명<input id="tx-sig-${id}" class="mono" spellcheck="false"></label>
            <label class="f" style="flex:1 1 110px">수량<input id="tx-amt-${id}" type="number" inputmode="decimal" step="0.01" value="${c.amountUsd}"></label>
            <label class="f" style="flex:1 1 170px">완료 시각<input id="tx-time-${id}" type="datetime-local" value="${now}"></label>
            <label class="f" style="flex:0 1 100px">구분<select id="tx-dir-${id}"><option value="out">유출</option><option value="in">유입(회수)</option></select></label>
            <button class="b" type="button" data-act="addtx" data-id="${id}"${locked && !c.txs.length ? ' disabled' : ''}>전송 기록</button>
          </div>
        </div>
        <div class="row">
          <button class="b main" type="button" data-copy="quote" data-id="${id}">견적 문구 복사</button>
          <button class="b" type="button" data-show="ivms" data-id="${id}">트래블룰 JSON</button>
          <button class="b" type="button" data-show="journal" data-id="${id}">분개</button>
          <button class="b" type="button" data-act="edit" data-id="${id}">수정</button>
          <button class="b danger" type="button" data-act="del" data-id="${id}">삭제</button>
        </div>
      </div></details>`;
  }
  function renderCases() {
    $('#caseList').innerHTML = state.cases.length ? state.cases.map(caseHtml).join('') : '<p class="empty">아직 송금 건이 없습니다. 아래에서 한 건을 추가하거나 CSV를 가져오세요.</p>';
  }
  function renderRecon() {
    const r = state.recon;
    if (!r) { $('#reconOut').innerHTML = '<p class="empty">전송 내역을 붙여 넣고 대사 실행을 누르세요.</p>'; return; }
    const lv = (s) => (s.startsWith('일치') ? 'pass' : s === '미입금' ? 'plain' : 'block');
    let html = '<h2>결과</h2>' + table(['송장 ID', '기대', '수취', '차이', '상태', '조치'], r.results.map((x) => [esc(x.id), esc(x.expected.toLocaleString('en-US')), esc(x.received.toLocaleString('en-US')), esc(x.diff.toLocaleString('en-US')), chip(lv(x.state), x.state), esc(x.action)]), [1, 2, 3]);
    if (r.unmatched.length) html += '<h2>어느 건에도 맞지 않는 전송</h2>' + table(['서명', '수량', '메모', '수신 주소'], r.unmatched.map((t) => [`<span class="mono">${esc(short(t.sig))}</span>`, esc(t.amount.toLocaleString('en-US')), esc(t.memo), `<span class="mono">${esc(short(t.to))}</span>`]), [1]);
    if (r.dupSigs.length) html += `<p class="hint">같은 서명이 두 번 들어와 한 번만 셌습니다: ${esc(r.dupSigs.map(short).join(', '))}</p>`;
    $('#reconOut').innerHTML = html;
  }
  function renderReport() {
    const rows = SD.reportRows(state.cases, state.settings);
    const lv = (s) => (s === '기한 초과' ? 'block' : s === '3시간 이내' ? 'warn' : s === '보고 완료' ? 'pass' : 'plain');
    $('#reportOut').innerHTML = rows.length ? table(['상태', '보고 기한', '구분', '송장 ID', '자산', '수량', '원화 환산', '수신인', '완료 시각'], rows.map((r) => [chip(lv(r.state), r.state), esc(r.due), esc(r.dir), esc(r.invoice), esc(r.coin + ' ' + r.chain), esc(r.amount.toLocaleString('en-US')), esc(won(r.krw)), esc(r.beneficiary), esc(r.time)]), [5, 6]) : '<p class="empty">전송이 기록된 건이 없습니다. 송금 건에서 전송 서명을 기록하면 여기에 레코드가 생깁니다.</p>';
  }
  function renderPlan() {
    const tm = SD.testMatrix(state.settings);
    $('#tcOut').innerHTML = `<p class="hint">${tm.length}건 생성. 앞 6건 미리보기:</p>` + table(SD.TEST_HEAD.slice(0, 4).concat(['기대결과']), tm.slice(0, 6).map((r) => [r[0], r[1], r[2], r[3], r[6]].map(esc)));
  }
  function renderSetup() {
    const s = S();
    document.querySelectorAll('#setForm [data-k]').forEach((el) => { el.value = s[el.dataset.k]; });
    $('#s-block').value = s.blocklist.join('\n'); $('#s-risk').value = s.highRisk.join(', '); $('#s-unreg').value = s.unregisteredCoins.join(', ');
  }
  const RENDER = { today: renderToday, cases: renderCases, recon: renderRecon, report: renderReport, plan: renderPlan, setup: renderSetup };
  function render() {
    document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.v === state.view ? 'true' : 'false'));
    Object.keys(RENDER).forEach((v) => { $('#v-' + v).hidden = v !== state.view; });
    $('#sampleBanner').hidden = !state.cases.some((c) => c.sample);
    RENDER[state.view]();
  }
  function go(view) { state.view = RENDER[view] ? view : 'today'; try { if (location.hash.slice(1) !== state.view) location.hash = state.view; } catch (e) { /* 해시를 못 쓰는 화면 */ } render(); }
  function changed() { runRecon(); persist(); render(); }

  // ---------- 내보내기 ----------
  const today = () => SD.kst(new Date().toISOString()).slice(0, 10);
  const findCase = (id) => state.cases.find((c) => c.id === id);
  function produce(kind, id) {
    const c = id ? findCase(id) : null;
    switch (kind) {
      case 'daily': return { title: '일일 요약', text: SD.dailySummary(state.cases, state.settings, state.recon), file: `정산요약-${today()}.txt` };
      case 'quote': return { title: `견적 ${id}`, text: SD.quoteText(c, state.settings), file: `견적-${id}.txt` };
      case 'ivms': return { title: `트래블룰 참고 JSON ${id}`, text: JSON.stringify(SD.ivms101(c), null, 2), file: `ivms101-${id}.json` };
      case 'journal': {
        if (c) return { title: `분개 ${id}`, text: SD.journal(c, state.settings).map((r) => `${r[0]}\t차변 ${r[1].toLocaleString('ko-KR')}\t대변 ${r[2].toLocaleString('ko-KR')}\t${r[3]}`).join('\n'), file: `분개-${id}.txt` };
        const rows = []; state.cases.filter((x) => x.txs.length).forEach((x) => SD.journal(x, state.settings).forEach((r) => rows.push([x.id].concat(r))));
        return { title: '분개', text: SD.toCsv(['송장ID', '계정', '차변', '대변', '적요'], rows), file: `분개-${today()}.csv`, empty: !rows.length };
      }
      case 'report': { const rows = SD.reportRows(state.cases, state.settings); return { title: '보고 레코드', text: SD.reportCsv(rows), file: `외환이전보고-${today()}.csv`, empty: !rows.length }; }
      case 'recon': { const r = state.recon; return { title: '대사 결과', text: SD.toCsv(['송장ID', '기대', '수취', '차이', '상태', '조치'], r ? r.results.map((x) => [x.id, x.expected, x.received, x.diff, x.state, x.action]) : []), file: `대사-${today()}.csv`, empty: !r }; }
      case 'tests': { const tm = SD.testMatrix(state.settings); return { title: '테스트 케이스', text: SD.toCsv(SD.TEST_HEAD, tm), tsv: [SD.TEST_HEAD].concat(tm).map((r) => r.join('\t')).join('\n'), file: 'TC-정산.csv' }; }
      case 'policy': return { title: '정책 정의서 초안', text: SD.policyDoc(state.settings), file: '정산-정책정의서.md' };
      case 'backup': return { title: '백업', text: JSON.stringify(snapshot(), null, 2), file: `정산데스크-백업-${today()}.json` };
    }
    return null;
  }
  function showOut(title, text) {
    $('#outTitle').textContent = title; $('#outText').value = text; $('#outBox').hidden = false;
    $('#outBox').scrollIntoView({ block: 'nearest' }); $('#outText').focus(); $('#outText').select();
  }
  function flash(btn, text) { const old = btn.textContent; btn.textContent = text; setTimeout(() => { btn.textContent = old; }, 1400); }
  async function copy(btn, p) {
    const text = (p.tsv || p.text).replace(/^﻿/, '');
    try { await navigator.clipboard.writeText(text); flash(btn, '복사됨'); }
    catch (e) { showOut(p.title + ' (직접 복사하세요)', text); }
  }
  async function save(btn, p) {
    if (p.empty) { flash(btn, '저장할 내용 없음'); return; }
    if (!downloads) { showOut(p.title + ' (파일 저장을 쓸 수 없어 내용을 표시합니다)', p.text.replace(/^﻿/, '')); return; }
    try { await downloads.save({ filename: p.file, data: p.text }); flash(btn, '저장됨'); }
    catch (e) {
      const code = e && e.code;
      if (code === 'declined') return;
      if (code === 'rate_limited') { flash(btn, '잠시 뒤 다시'); return; }
      showOut(p.title + (code === 'host_unavailable' ? ' (이 앱에서는 파일 저장이 안 됩니다. 브라우저에서 열거나 아래 내용을 복사하세요)' : ' (저장하지 못해 내용을 표시합니다)'), p.text.replace(/^﻿/, ''));
    }
  }

  // ---------- 이벤트 ----------
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.v) return go(b.dataset.v);
    if (b.dataset.go) { state.open.add(b.dataset.go); go('cases'); const el = document.querySelector(`details.case[data-id="${CSS.escape(b.dataset.go)}"]`); if (el) el.scrollIntoView({ block: 'start' }); return; }
    if (b.dataset.copy) return copy(b, produce(b.dataset.copy, b.dataset.id));
    if (b.dataset.show) { const p = produce(b.dataset.show, b.dataset.id); return showOut(p.title, p.text); }
    if (b.dataset.save) return save(b, produce(b.dataset.save, b.dataset.id));
    const c = b.dataset.id ? findCase(b.dataset.id) : null;
    if (b.dataset.act === 'addtx' && c) {
      const id = CSS.escape(c.id), sig = $('#tx-sig-' + id).value.trim(), amount = SD.round2(SD.num($('#tx-amt-' + id).value)), t = $('#tx-time-' + id).value;
      if (!sig || !(amount > 0)) { flash(b, '서명과 수량 필요'); return; }
      c.txs.push({ sig, amount, time: t ? new Date(t).toISOString() : new Date().toISOString(), dir: $('#tx-dir-' + id).value });
      if (c.status === 'new' || c.status === 'quoted') c.status = 'sent';
      return changed();
    }
    if (b.dataset.act === 'edit' && c) {
      const f = $('#addForm'); state.editing = c;
      ['id', 'originator', 'originatorBizNo', 'beneficiary', 'country', 'walletType', 'vasp', 'coin', 'amountUsd', 'purpose', 'address'].forEach((k) => { if (k === 'coin') { f.elements.coin.value = c.coin; fillChains(); f.elements.chain.value = c.chain; } else f.elements[k].value = c[k]; });
      f.elements.rate.value = c.rate || ''; f.elements.evidence.value = c.evidence ? 'Y' : '';
      $('#addSubmit').textContent = '수정 저장하고 점검'; $('#addFold').open = true; liveAddr(); $('#addFold').scrollIntoView({ block: 'start' }); return;
    }
    if (b.dataset.act === 'deltx' && c) { c.txs.splice(+b.dataset.i, 1); return changed(); }
    if (b.dataset.act === 'del' && c) {
      if (b.dataset.sure) { state.cases = state.cases.filter((x) => x !== c); state.open.delete(c.id); return changed(); }
      b.dataset.sure = '1'; b.textContent = '한 번 더 누르면 삭제'; return;
    }
  });
  document.addEventListener('toggle', (e) => {
    const d = e.target; if (!d.matches || !d.matches('details.case')) return;
    if (d.open) state.open.add(d.dataset.id); else state.open.delete(d.dataset.id);
  }, true);
  document.addEventListener('change', (e) => {
    const el = e.target, c = el.dataset && el.dataset.id ? findCase(el.dataset.id) : null;
    if (el.dataset.act === 'status' && c) {
      c.status = el.value;
      if (el.value === 'quoted') c.quotedAt = new Date().toISOString();
      if (el.value === 'reported') c.reportedAt = new Date().toISOString();
      if (['new', 'quoted', 'sent', 'paid'].includes(el.value)) c.reportedAt = '';
      return changed();
    }
    if (el.dataset.act === 'payout' && c) { c.payoutRef = el.value.trim(); runRecon(); persist(); return; }
    if (el.dataset.k) {
      const v = el.tagName === 'SELECT' ? el.value : SD.num(el.value);
      if (el.tagName !== 'SELECT' && !(v >= 0)) return;
      state.settings[el.dataset.k] = v; runRecon(); persist(); return;
    }
    const list = (v, sep) => v.split(sep).map((x) => x.trim()).filter(Boolean);
    if (el.id === 's-block') { state.settings.blocklist = list(el.value, /\n/); persist(); }
    if (el.id === 's-risk') { state.settings.highRisk = list(el.value.toUpperCase(), /,/); persist(); }
    if (el.id === 's-unreg') { state.settings.unregisteredCoins = list(el.value.toUpperCase(), /,/); persist(); }
    if (el.id === 'a-coin') fillChains();
  });
  $('#outClose').addEventListener('click', () => { $('#outBox').hidden = true; });
  $('#clearSample').addEventListener('click', () => { state.cases = state.cases.filter((c) => !c.sample); if (state.txText.includes('sampleSig')) state.txText = ''; $('#txIn').value = state.txText; changed(); });

  function fillChains() {
    const coin = $('#a-coin').value, prev = $('#a-chain').value;
    $('#a-chain').innerHTML = SD.COINS[coin].chains.map((id) => `<option value="${id}">${SD.CHAINS[id].name}</option>`).join('');
    if (SD.COINS[coin].chains.includes(prev)) $('#a-chain').value = prev;
  }
  function liveAddr() {
    const a = $('#a-address').value.trim();
    if (!a) { $('#addrLive').textContent = ''; return; }
    const v = SD.validateAddress($('#a-chain').value, a); $('#addrLive').textContent = `${LV[v.level]}: ${v.msg}`;
  }
  $('#a-address').addEventListener('input', liveAddr); $('#a-chain').addEventListener('change', liveAddr);
  $('#addForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const row = Object.fromEntries(new FormData(e.target).entries());
    const c = SD.normalizeCase(row), old = state.editing;
    if (old && state.cases.includes(old)) {
      Object.assign(c, { status: old.status, txs: old.txs, payoutRef: old.payoutRef, quotedAt: old.quotedAt, reportedAt: old.reportedAt, note: old.note });
      state.cases[state.cases.indexOf(old)] = c; state.open.delete(old.id);
    } else state.cases.unshift(c);
    state.editing = null; $('#addSubmit').textContent = '추가하고 점검'; state.open.add(c.id);
    e.target.reset(); fillChains(); $('#addrLive').textContent = ''; $('#addFold').open = false;
    changed();
  });
  function importCsv(text) {
    const rows = SD.parseCsv(text).map(SD.normalizeCase).filter((c) => c.id || c.address || c.amountUsd);
    if (!rows.length) { $('#csvMsg').textContent = '읽을 수 있는 줄이 없습니다. 첫 줄에 열 이름이 있는지 확인하세요.'; return; }
    state.cases = rows.concat(state.cases);
    const blocked = rows.filter((c) => SD.worst(SD.preflight(c, state.settings, state.cases)) === 'block').length;
    $('#csvMsg').textContent = `${rows.length}건을 가져왔습니다. 차단 ${blocked}건.`;
    $('#csvIn').value = ''; changed();
  }
  $('#csvGo').addEventListener('click', () => {
    const f = $('#csvFile').files[0];
    if (f) { const r = new FileReader(); r.onload = () => { importCsv(String(r.result)); $('#csvFile').value = ''; }; r.readAsText(f); }
    else importCsv($('#csvIn').value);
  });
  $('#txGo').addEventListener('click', () => {
    state.txText = $('#txIn').value; runRecon(); persist(); renderRecon();
    $('#txMsg').textContent = state.recon ? `전송 ${SD.parseCsv(state.txText).length}줄을 ${state.cases.length}건과 맞췄습니다.` : '읽을 수 있는 전송 내역이 없습니다.';
  });
  $('#txApply').addEventListener('click', () => {
    if (!state.recon) { $('#txMsg').textContent = '먼저 대사를 실행하세요.'; return; }
    let n = 0;
    state.recon.results.forEach((r) => {
      const c = findCase(r.id); if (!c) return;
      r.transfers.forEach((t) => {
        if (!t.sig || c.txs.some((x) => x.sig === t.sig)) return;
        const time = Number.isFinite(Date.parse(t.time)) ? new Date(t.time).toISOString() : new Date().toISOString();
        c.txs.push({ sig: t.sig, amount: t.amount, time, dir: 'out' }); n++;
        if (c.status === 'new' || c.status === 'quoted') c.status = 'sent';
      });
    });
    $('#txMsg').textContent = n ? `전송 ${n}건을 송금 건에 기록했습니다.` : '새로 기록할 전송이 없습니다.';
    if (n) { runRecon(); persist(); renderRecon(); }
  });
  $('#markReported').addEventListener('click', () => {
    const now = new Date().toISOString(); let n = 0;
    state.cases.forEach((c) => { if (c.status === 'paid') { c.status = 'reported'; c.reportedAt = now; n++; } });
    if (n) changed(); else flash($('#markReported'), '지급 완료 건 없음');
  });
  function quick() { const a = $('#q-addr').value.trim(); if (!a) { $('#q-out').textContent = ''; return; } const v = SD.validateAddress($('#q-chain').value, a); $('#q-out').textContent = `${LV[v.level]}: ${v.msg}`; }
  $('#q-addr').addEventListener('input', quick); $('#q-chain').addEventListener('change', quick);
  $('#restoreGo').addEventListener('click', () => {
    const f = $('#restoreFile').files[0]; if (!f) { $('#setMsg').textContent = '백업 파일을 먼저 고르세요.'; return; }
    const r = new FileReader();
    r.onload = () => { let ok = false; try { ok = adopt(JSON.parse(String(r.result))); } catch (e) { ok = false; } $('#setMsg').textContent = ok ? `${state.cases.length}건을 불러왔습니다.` : '백업 파일 형식이 아닙니다.'; if (ok) { $('#txIn').value = state.txText; changed(); } };
    r.readAsText(f);
  });
  $('#wipe').addEventListener('click', () => { $('#wipeYes').hidden = false; });
  $('#wipeYes').addEventListener('click', () => { state.cases = []; state.txText = ''; $('#txIn').value = ''; $('#wipeYes').hidden = true; $('#setMsg').textContent = '모든 건을 지웠습니다.'; changed(); });
  window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (RENDER[v] && v !== state.view) { state.view = v; render(); } });

  // ---------- 시작 ----------
  const opt = (o) => Object.keys(o).map((k) => `<option value="${k}">${esc(o[k].name || k)}</option>`).join('');
  $('#a-country').innerHTML = opt(SD.CORRIDORS) + '<option value="">기타(CSV로 입력)</option>';
  $('#a-coin').innerHTML = Object.keys(SD.COINS).map((k) => `<option>${k}</option>`).join('');
  $('#q-chain').innerHTML = opt(SD.CHAINS);
  fillChains();
  const h = location.hash.slice(1); if (RENDER[h]) state.view = h;
  // 저장소가 답하기 전에도 화면이 비지 않도록 예시로 먼저 그린다.
  state.cases = sampleCases(); state.txText = SAMPLE_TX(); $('#txIn').value = state.txText; runRecon(); render();
  (async () => {
    const timeout = new Promise((res) => setTimeout(() => res(localStore), 10000));
    store = await Promise.race([pickStore(), timeout]);
    let data = null;
    try { data = await store.load(); } catch (e) { store = localStore; try { data = await store.load(); } catch (e2) { data = null; } }
    if (adopt(data)) { $('#txIn').value = state.txText; runRecon(); render(); }
    $('#saveState').textContent = store.label;
    if (window.claude && typeof window.claude.use === 'function') window.claude.use('downloads').then((d) => { downloads = d; }).catch(() => {});
  })();
})();
