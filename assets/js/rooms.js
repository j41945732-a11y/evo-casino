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
    R('baccarat', 'table-1', '01', '스피드 바카라', 'SPEED', 1000, 100000, '#2ED3A0', {
      pace: 'fast', squeeze: 'quick', hero: '빠른 딜링 연출 · 낮은 최소 베팅',
    }),
    R('baccarat', 'table-2', '02', '그랜드 바카라', 'GRAND', 5000, 500000, '#D0A94B', {
      squeeze: 'drama', hero: '메인 스튜디오 테이블 · 표준 한도',
    }),
    R('baccarat', 'table-3', '03', 'VIP 바카라', 'VIP', 50000, 1000000, '#A78BFA', {
      vip: true, squeeze: 'drama', hero: '고액 전용 · 최소 50,000 칩',
    }),
    R('baccarat', 'table-4', '04', '네온 바카라', 'NEON', 1000, 200000, '#22D3EE', {
      squeeze: 'standard', hero: '네온 조명 연출 · 1,000 칩부터',
    }),
    R('baccarat', 'table-5', '05', '살롱 프라이베', 'SALON', 100000, 1000000, '#F472B6', {
      vip: true, pace: 'fast', squeeze: 'drama', hero: '프라이빗 살롱 · 최소 100,000 칩',
    }),
  ],
  blackjack: [
    R('blackjack', 'table-1', '01', '클래식 블랙잭', 'CLASSIC', 1000, 200000, '#2ED3A0', {
      hero: '6덱 · 딜러 17 스탠드',
    }),
    R('blackjack', 'table-2', '02', '스피드 블랙잭', 'SPEED', 1000, 100000, '#22D3EE', {
      pace: 'fast', hero: '빠른 딜링 연출 · 낮은 최소 베팅',
    }),
    R('blackjack', 'table-3', '03', '인피니트 블랙잭', 'INFINITE', 5000, 500000, '#D0A94B', {
      hero: '표준 한도 · 중급 테이블',
    }),
    R('blackjack', 'table-4', '04', 'VIP 블랙잭', 'VIP', 50000, 1000000, '#A78BFA', {
      vip: true, hero: '고액 전용 · 최소 50,000 칩',
    }),
    R('blackjack', 'table-5', '05', '살롱 프라이베 블랙잭', 'SALON', 100000, 1000000, '#F472B6', {
      vip: true, hero: '프라이빗 살롱 · 최소 100,000 칩',
    }),
  ],
  slots: [
    R('slots', 'table-1', '01', '골든 세븐', 'GOLDEN 7', 100, 10000, '#E8B84B', {
      marquee: 'GOLDEN SEVEN', hero: '골드 릴 · 100 칩부터',
    }),
    R('slots', 'table-2', '02', '네온 잭팟', 'NEON JACKPOT', 100, 50000, '#F04E9E', {
      marquee: 'NEON JACKPOT', hero: '네온 릴 · 최대 50,000 칩',
    }),
    R('slots', 'table-3', '03', '드래곤 포춘', 'DRAGON FORTUNE', 500, 100000, '#F0603C', {
      marquee: 'DRAGON FORTUNE', hero: '레드 골드 릴 · 최대 100,000 칩',
    }),
    R('slots', 'table-4', '04', '로얄 크라운', 'ROYAL CROWN', 1000, 100000, '#A78BFA', {
      marquee: 'ROYAL CROWN', hero: '로열 퍼플 릴 · 1,000 칩부터',
    }),
    R('slots', 'table-5', '05', '다이아 러시', 'DIAMOND RUSH', 200, 20000, '#38D6F0', {
      marquee: 'DIAMOND RUSH', hero: '아이스 블루 릴 · 200 칩부터',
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
