declare const __GN_MOBILE_WEB_PACKAGE_VERSION__: string | undefined

const desktopMessages = {
  'r33.low': '저부하 모드',
  'r33.lowHelp': '동시 동기화를 6개에서 3개로 줄이고 닫은 페이지를 15초 후 해제합니다. 모션과 제목 자동 번역, 아침 브리핑 이미지 자동 저장을 끕니다. 수동 작업은 가능합니다.',
  'r33.calm': '차분한 읽기 모드',
  'r33.calmHelp': '사이드바 개수, 주제 수, 순위와 관심도 점수를 숨깁니다. 읽지 않음 필터와 읽던 위치는 유지합니다.',
  'r33.calmOff': '차분한 읽기 모드 끄기',
  'r33.calmOn': '차분한 읽기 모드 켜기',
  'r33.selector': '이 사이트의 본문 선택자 설정',
  'r33.clear': '사이트 규칙 지우기',
  'r33.invalid': '간단한 CSS 선택자를 입력하세요 (.article-body 또는 #content p, 최대 256자)',
  'r33.limit': '최대 100개 도메인까지 설정할 수 있습니다',
  'r33.missed': '선택자가 일치하지 않아 자동 추출 결과를 표시합니다.',
  'r33.web': '원본 페이지 보기',
  'r33.retry': '다시 추출',
}

// Desktop keys are never requested by the frozen mobile UI.
export const r33 = typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined'
  ? desktopMessages : {} as typeof desktopMessages
