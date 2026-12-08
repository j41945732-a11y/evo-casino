/* EVO CASINO · 테이블 룸 레지스트리
   - 바카라 · 블랙잭 · 슬롯은 카테고리당 5개 테이블을 둔다.
   - 룸은 화면 라우팅(#/game/{slug}/{room})과 테이블 한도·테마만 나눈다.
     결과·지급·잔액은 모두 evo-api 의 기본 게임 slug 로 처리된다(서버 계약 동일).
   - 룸별 최소/최대 한도는 클라이언트에서 강제하며, 서버 게임 한도(min_bet~max_bet)
     범위를 절대 벗어나지 않는다. */

const R = (slug, id, no, name, sub, min, max, accent, extra = {}) => ({
  slug, id, no, name, sub, min, max, accent, ...extra,
});

export const ROOMS = {
  baccarat: [
    R('baccarat', 'table-1', '01', 'EVO 바카라', 'SIGNATURE', 1000, 1000000, '#2ED3A0', {
      squeeze: 'standard', hero: '대표 테이블 · 1,000 ~ 1,000,000',
    }),
  ],
  'lightning-baccarat': [
    R('lightning-baccarat', 'table-1', '01', '⚡ 라이트닝 바카라', 'LIGHTNING BACCARAT', 1000, 1000000, '#F2C14E', {
      squeeze: 'standard', hero: '20% 라이트닝 피 · 라이트닝 카드 1~5장 · 2~8배',
    }),
  ],
  'xxxtreme-baccarat': [
    R('xxxtreme-baccarat', 'table-1', '01', '⚡ XXXtreme 라이트닝 바카라', 'XXXTREME LIGHTNING BACCARAT', 1000, 1000000, '#F5A623', {
      squeeze: 'standard', hero: '50% 피 · 라이트닝 카드 4~8장 · 최대 10배',
    }),
  ],
  'lightning-roulette': [
    R('lightning-roulette', 'table-1', '01', '⚡ 라이트닝 룰렛', 'LIGHTNING ROULETTE', 1000, 1000000, '#F2C14E', {
      hero: '럭키 넘버 1~5개 · 스트레이트 최대 500배',
    }),
  ],
  'lightning-dragon-tiger': [
    R('lightning-dragon-tiger', 'table-1', '01', '⚡ 라이트닝 드래곤 타이거', 'LIGHTNING DRAGON TIGER', 1000, 1000000, '#F2A03C', {
      hero: '라이트닝 수트 2~8배 · 20% 피 · 수티드 타이 최대 1,280배',
    }),
  ],
  'race-track': [
    R('race-track', 'table-1', '01', '🏇 레이스 트랙', 'RACE TRACK', 1000, 1000000, '#3BA7E8', {
      hero: '50마리 중 6마리 경주 · 단승 · RTP 96%',
    }),
  ],
  blackjack: [
    R('blackjack', 'table-1', '01', '스피드 블랙잭', 'SPEED BLACKJACK', 1000, 1000000, '#2ED3A0', {
      hero: '8덱 · 1~5자리 · 딜러 17 스탠드 · 1,000 ~ 1,000,000',
    }),
  ],
  slots: [
    R('slots', 'table-1', '01', '골든 세븐', 'GOLDEN 7', 1000, 1000000, '#E8B84B', {
      marquee: 'GOLDEN SEVEN', hero: '대표 슬롯 · 1,000 ~ 1,000,000',
    }),
  ],
  roulette: [
    R('roulette', 'table-1', '01', '룰렛', 'ROULETTE', 1000, 1000000, '#B33A3A', {
      hero: '유러피언 싱글제로 · 1,000 ~ 1,000,000',
    }),
  ],
  sicbo: [
    R('sicbo', 'table-1', '01', '슈퍼 식보', 'SUPER SIC BO', 1000, 1000000, '#7A4FD0', {
      hero: '주사위 3개 · 슈퍼 배당 5x~888x · 1,000 ~ 1,000,000',
    }),
  ],
  'dragon-tiger': [
    R('dragon-tiger', 'table-1', '01', '드래곤 타이거', 'DRAGON TIGER', 1000, 1000000, '#D97706', {
      hero: '카드 한 장 승부 · 1,000 ~ 1,000,000',
    }),
  ],
  'crazy-time': [
    R('crazy-time', 'table-1', '01', '크레이지 타임', 'CRAZY TIME', 1000, 1000000, '#8B5CF6', {
      hero: '멀티 컬러 휠 · 1,000 ~ 1,000,000',
    }),
  ],
  'coin-flip': [
    R('coin-flip', 'table-1', '01', '코인 플립', 'COIN FLIP', 1000, 1000000, '#0EA5E9', {
      hero: '앞면 아니면 뒷면 · 1,000 ~ 1,000,000',
    }),
  ],
  crash: [
    R('crash', 'table-1', '01', '그래프 게임', 'CRASH · RTP 97%', 500, 1000000, '#22D3EE', {
      hero: '배율이 오르는 그래프 · 캐시아웃 · 최대 500×',
    }),
  ],
  hilo: [
    R('hilo', 'table-1', '01', '하이로우', 'HI-LO · RTP 97%', 1000, 1000000, '#F97316', {
      hero: '다음 카드 높음/낮음 · 누적 배당 · 상금 받기',
    }),
  ],
};

export const ROOM_CATEGORIES = [
  { key: 'all', title: '전체', icon: 'grid' },
  { key: 'baccarat', title: '바카라', icon: 'cards' },
  { key: 'blackjack', title: '블랙잭', icon: 'cards' },
  { key: 'slots', title: '슬롯', icon: 'spin' },
  { key: 'roulette', title: '룰렛', icon: 'spin' },
  { key: 'sicbo', title: '슈퍼 식보', icon: 'dice' },
  { key: 'dragon-tiger', title: '드래곤 타이거', icon: 'sparkles' },
  { key: 'show', title: '게임쇼 · 아케이드', icon: 'trophy' },
];

export function roomsFor(slug) {
  return ROOMS[slug] || [];
}

export function hasRooms(slug) {
  return roomsFor(slug).length > 0;
}

export function roomById(slug, id) {
  const list = roomsFor(slug);
  if (!list.length) return null;
  return list.find((r) => r.id === id) || list[0];
}

export function roomHref(slug, id) {
  return id ? `#/game/${slug}/${id}` : `#/game/${slug}`;
}

export const parseGameHash = (hash) => {
  const parts = String(hash || '').replace(/^#\/game\//, '').split('/');
  return { slug: parts[0] || '', roomId: parts[1] || '' };
};

/** 테이블 분위기용 관전 인원 (장식 표시 · 실제 동시 접속자 수가 아님) */
export function roomCrowd(room, roundNo = 0) {
  const seed = `${room?.id || ''}${room?.slug || ''}`;
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 4096;
  const base = 42 + (h % 96);
  const wave = Math.abs(Math.sin((Number(roundNo) || 0) * 1.7 + (h % 40))) * 46;
  return Math.round(base + wave);
}

/** 카테고리 그룹핑 (로비 필터용) */
export function categoryOf(slug) {
  if (slug === 'baccarat' || slug === 'blackjack' || slug === 'slots') return slug;
  if (slug === 'roulette') return 'roulette';
  if (slug === 'sicbo') return 'sicbo';
  if (slug === 'dragon-tiger') return 'dragon-tiger';
  /* 라이트닝 계열은 원작 카테고리에, 레이스 트랙은 게임쇼로 노출 */
  if (slug === 'lightning-baccarat' || slug === 'xxxtreme-baccarat') return 'baccarat';
  if (slug === 'lightning-roulette') return 'roulette';
  if (slug === 'lightning-dragon-tiger') return 'dragon-tiger';
  if (slug === 'race-track') return 'show';
  if (slug === 'crash' || slug === 'hilo') return 'show';
  return 'show';
}
