# EVO CASINO — 프리미엄 가상 카지노 (프론트엔드)

Evolution 스타일의 다크·골드 라이브 카지노 UI. **가상 칩 전용**이며 현금 베팅·환전 기능이 없습니다.
`evo-api` / `evo-admin-api` (Supabase Edge Functions) 위에서 실제로 동작합니다.

- 참가자 사이트: https://j41945732-a11y.github.io/evo-casino/
- 관리자 콘솔: https://j41945732-a11y.github.io/evo-casino/admin/

## 구성

```
index.html                     참가자 SPA (해시 라우팅)
assets/css/core.css            디자인 시스템 (다크 · 골드 토큰, 공용 컴포넌트)
assets/css/player.css          로비 · 게임 테이블 · 지갑 · 기록 · 인증 화면
assets/js/api.js               참가자 API 클라이언트 (localStorage 토큰)
assets/js/ui.js                포맷 · 토스트 · 모달 · 아이콘 · 결과 문구
assets/js/art.js               자체 제작 SVG/캔버스 아트 (게임 썸네일, 로비, 휠)
assets/js/games.js             8개 게임 화면 + 서버 결과 애니메이션 + idempotency
assets/js/app.js               셸 · 라우터 · 로비 · 지갑 · 기록 · 계정 · 공지 · 인증
admin/index.html               관리자 SPA
admin/assets/css/admin.css     운영 콘솔 레이아웃
admin/assets/js/admin-api.js   관리자 API 클라이언트 (sessionStorage 전용 키)
admin/assets/js/admin.js       대시보드 · 회원 · 정산 · 게임기록 · 설정 · 공지 · 로그
```

## 게임 (8종)

바카라 · 룰렛(유러피언 싱글제로) · 블랙잭 · 식보 · 드래곤 타이거 · 슬롯머신 · 크레이지 타임 · 코인 플립.
모든 결과·지급·잔액은 서버가 계산하며, 화면은 서버 응답에 맞춰 애니메이션만 수행합니다.
베팅 1회당 `idempotency_key` 를 생성하고, 실패 시 같은 키로 재시도해 이중 차감을 막습니다.

## 보안 / 세션 분리

- 참가자 토큰: `localStorage` 의 `evo.casino.player.session.v1` (7일)
- 관리자 토큰: `sessionStorage` 의 `evo.casino.admin.session.v1` (12시간, 탭 단위)
- 두 사이트는 서로의 스토리지를 읽지 않고, 관리자 콘솔은 관리자 토큰이 없으면 로그인 화면만 렌더링합니다.
- 관리자 API는 참가자 토큰을 403으로 거부하고, 일반 회원 계정은 관리자 로그인에서 401로 차단합니다.

## 배포

`main` 과 `gh-pages` 두 브랜치에 동일한 정적 파일을 두고, GitHub Pages 는 `gh-pages` 를 바라봅니다.
빌드 과정이 없는 순수 정적 사이트이며 외부 CDN·폰트·이미지 의존성이 없습니다.
