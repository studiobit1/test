# 정산 데스크

스테이블코인 해외 송금 건을 전송 전 점검부터 외환 이전 보고 레코드까지 처리하는 업무 도구.
정산 시뮬레이터 v2의 12단계 흐름을, 가상 시나리오 대신 실제 송금 건 데이터로 돌리도록 다시 만들었다.

## 하는 일

| 기능 | 내용 |
|---|---|
| 사전 점검 | 필수 항목, 증빙, 코인·체인, 주소 형식과 체크섬(EIP-55, 트론 base58check, 솔라나 32바이트), 자체 차단 목록·고위험 국가, 트래블룰 대상 여부, 견적 유효시간, 중복, 건당 한도 |
| 견적 | 원화 출금액, 현지 지급액, 전신송금 대비 절감, 건당 원가와 마진, 고객용 견적 문구 |
| 대사 | 온체인 전송 내역을 송장 ID 메모(없으면 수신 주소)로 맞춰 일치·부족·초과·미입금, 미매칭 전송, 중복 서명 표시 |
| 보고 | 전송 한 건당 레코드 한 줄, 보고 기한(완료 다음 날 11:00 KST, 편람안) 계산, CSV |
| 산출물 | IVMS101 참고 JSON, 분개, 일일 요약 |
| 기획 도구 | 레일 8개 × 예외 13종 테스트 케이스 CSV, 정책 정의서 마크다운 |

## 파일

- `core.js` 계산 엔진. 브라우저와 Node에서 같이 쓴다. 외부 호출 없음
- `app.js`, `desk.html` 화면(claude.ai 아티팩트로 게시)
- `cli.js` 명령줄
- `test.js` 테스트, `samples/` 가상 예시 데이터

## 명령줄

```
node cli.js check samples/invoices.csv
node cli.js recon samples/invoices.csv samples/onchain.csv
node cli.js quote samples/invoices.csv
node cli.js tests --out tc.csv
node cli.js policy --out policy.md
node cli.js address ethereum 0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed
node --test test.js
```

`check`는 차단 건이 있으면 종료 코드 1을 돌려준다.

## 한계

- 제재 목록 스크리닝은 하지 않는다. 자체 차단 목록과 고위험 국가만 대조한다.
- 트래블룰 JSON은 IVMS101 구조를 따른 참고용이다. 실제 전송은 솔루션 규격을 따른다.
- 온체인 조회를 직접 하지 않는다. 전송 내역은 내보낸 CSV를 붙여 넣는다.
- 체인 확정 시간·수수료, 보고 기한(편람안), 트래블룰 기준 금액은 설정값이며 적용 전 확인이 필요하다.
- 예시의 회사명과 주소는 가상이다.
