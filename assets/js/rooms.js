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
  blackjack: [
    R('blackjack', 'table-1', '01', '클래식 블랙잭', 'CLASSIC', 1000, 1000000, '#2ED3A0', {
      hero: '6덱 · 딜러 17 스탠드 · 1,000 ~ 1,000,000',
    }),
  ],
  slots: [
    R('slots', 'table-1', '01', '골든 세븐', 'GOLDEN 7', 1000, 1000000, '#E8B84B', {
      marquee: 'GOLDEN SEVEN', hero: '대표 슬롯 · 1,000 ~ 1,000,000',
    }),
  ],
};

export const ROOM_CATEGORIES = [
  { key: 'all', title: '전체', icon: 'grid' },
  { key: 'baccarat', title: '바카라', icon: 'cards' },
  { key: 'blackjack', title: '블랙잭', icon: 'cards' },
  { key: 'slots', title: '슬롯', icon: 'spin' },
  { key: 'roulette', title: '룰렛', icon: 'spin' },
  { key: 'sicbo', title: '식보', icon: 'dice' },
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
  return 'show';
}
