/* EVO CASINO · touch-guard.js
   모바일(특히 iOS Safari)에서 같은 자리를 빠르게 두 번 탭할 때 화면이 확대되는 것을 막는다.

   - 1차 방어: CSS `touch-action: manipulation` (core.css) + viewport meta
   - 2차 방어: 이 파일 — touch-action 을 무시하는 구형 iOS(13 이전)·인앱 브라우저에서
     300ms 안에 두 번째 touchend 가 오면 기본 동작(더블탭 확대)만 취소한다.

   중요: 버튼·링크 같은 조작 요소에서는 아무 것도 막지 않는다.
   빠르게 연타하는 칩·베팅 버튼의 클릭이 그대로 두 번 들어가야 하기 때문이다.
   (Safari 도 조작 요소에서는 더블탭 확대를 하지 않는다.)
   스크롤·핀치 확대·드래그는 건드리지 않는다. */
(function () {
  'use strict';
  if (typeof document === 'undefined' || !('ontouchstart' in window)) return;

  var DOUBLE_TAP_MS = 320;   // iOS 가 더블탭으로 보는 간격(약 300ms)
  var MOVE_TOLERANCE = 12;   // 이보다 많이 움직이면 탭이 아니라 스크롤·드래그
  var CONTROLS = 'a,button,input,select,textarea,label,summary,option,' +
    '[role="button"],[role="link"],[role="switch"],[role="checkbox"],[role="tab"],' +
    '[contenteditable="true"]';

  var lastEndAt = 0;
  var start = null;

  function isControl(target) {
    if (!target || typeof target.closest !== 'function') return false;
    try { return !!target.closest(CONTROLS); } catch (e) { return false; }
  }

  document.addEventListener('touchstart', function (e) {
    if (e.touches && e.touches.length > 1) { start = null; lastEndAt = 0; return; }
    var t = e.changedTouches && e.changedTouches[0];
    start = t ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true, capture: true });

  document.addEventListener('touchmove', function (e) {
    if (!start) return;
    var t = e.changedTouches && e.changedTouches[0];
    if (!t) { start = null; return; }
    if (Math.abs(t.clientX - start.x) > MOVE_TOLERANCE || Math.abs(t.clientY - start.y) > MOVE_TOLERANCE) {
      start = null;
      lastEndAt = 0;   // 스크롤·드래그 뒤에는 더블탭으로 보지 않는다
    }
  }, { passive: true, capture: true });

  document.addEventListener('touchend', function (e) {
    var moved = !start;
    start = null;
    if (moved) return;
    if (e.touches && e.touches.length > 0) return;      // 손가락이 아직 남아 있음

    var now = Date.now();
    var gap = now - lastEndAt;
    lastEndAt = now;

    if (gap > DOUBLE_TAP_MS) return;                    // 첫 탭 — 그대로 둔다
    if (isControl(e.target)) return;                    // 조작 요소 연타는 그대로 통과(클릭 2번)
    e.preventDefault();                                 // 빈 영역 더블탭 확대만 취소
  }, { passive: false, capture: false });
})();
