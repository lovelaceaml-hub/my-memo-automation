// Online Mission page map: the selectors, paths and words the autopilot relies on.
// One source of truth for both runners:
//  - the Chrome extension (content/mission.js), loaded as a plain script (sets self.MMH_MISSION),
//  - the cloud runner (cloud/online-mission.mjs), loaded with require().
// Keep it free of browser- or Node-only code. When My Memo changes a page, fix it here once.
//
// Mapped from the live pages 2026-09-27 to 2026-09-30 (see docs/HANDOFF.md "How My Memo behaves").

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MMH_MISSION = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PATHS = {
    login: '/login.wmc',
    pin: '/chk_personal_pwd.wmc', // My Memo's PIN-only screen (also shown at /login.wmc)
    home: '/main.wmc',
    stageMap: '/onlineMissionStageMap.wmc',
    attendance: '/onlineMission_v2.wmc',
  };

  const SEL = {
    // Stage Map and Today's Content
    stageCurrent: '.stage-item.step-current',
    slider: '.mission-content-slider',
    activeSlide: '.content-slide.active',
    currentNum: 'span.current',
    title: '.content-title',
    completeBtn: '.mission-complete-btn',
    refresh: '#btnRefreshRecommend',
    // Reading
    readingThumb: '.site-thumb',
    readingRow: '.content-website-row',
    stayTimer: '#g_stayTimerText',
    stayTimerDoneClass: 'complete',
    iframeBack: '.iframe-back-btn',
    iframeLayer: '#iframeLayer', // the reading window; it covers Refresh until it is closed
    // Video
    videoThumb: '.video-thumb',
    videoThumbImg: '.video-thumb img',
    heart: '.action-icon.heart',
    reply: '.action-icon.reply',
    iconOnClass: 'on',
    // Leaving Today's Content, then the attendance page
    contentClose: '.modal-header .modal-close-btn',
    back: '.btnBack',
    saveAttendance: '#btnOnlineAct',
    // "Purpose of Online Mission": a full-page sheet My Memo lays over the attendance page until
    // its own Close is pressed once (that sets the cookie onlinePurposeView_v1). A fresh browser
    // (every cloud run) sees it, and it covers Save (found 2026-10-18 in the cloud runs' pages).
    purposePage: '.page-purpose',
    purposeClose: '.page-purpose .purpose-close',
    attendanceOk: '.uk-modal-close.uk-button-primary',
    openDialog: '.uk-modal.uk-open',
    dialogContent: '.uk-modal-content',
    // Not mapped yet: what /onlineMission_v2.wmc shows once today's attendance is saved.
    // The cloud probe records candidates; until this is set, a save is "saved (unconfirmed)".
    attendanceSavedMarker: null,
  };

  // Sign-in page (cloud runner only; the extension never types credentials).
  // null = find the fields by their order in the visible form that holds the password box:
  // WATV ID, then password, then Common Key. The probe prints the real names so these can be pinned.
  const LOGIN = {
    // Pinned from the first cloud probe (2026-10-08): input#id (text), input#pass (password), input#common (number).
    id: '#id',
    password: '#pass',
    commonKey: '#common',
    submitText: /^(로그인|login|sign in)$/i,
    pcNotice: /Not available on PC/i,
    logout: 'a[href*="logout" i], [onclick*="logout" i]',
  };

  const WORDS = {
    allDone: /completed all today.s missions/i,
    popupOk: /^ok$/i,
    // My Memo's answer to "Save to Online Mission Attendance": "Saved"; anything else ("Save
    // failed", "You cannot select a past date or time.") is not a save.
    attendanceSaved: /^saved\.?$/i,
    liked: /liked|Like clicked/,
  };

  // The item's public link: a video's YouTube ID from its thumbnail, else the slide's data-key.
  function itemUrl({ video, thumbSrc, dataKey }) {
    const id = video && String(thumbSrc || '').match(/\/vi\/([\w-]+)\//);
    let url = id ? `https://www.youtube.com/watch?v=${id[1]}` : String(dataKey || '');
    if (url && !/^https?:\/\//.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    return url;
  }

  // Is the day's list finished, judged from Today's Content as it opens? My Memo opens on the first
  // unfinished item; only when all 10 are done does it open on a finished one (01/10, Completed
  // greyed, Refresh still shown, no "completed all" text; mapped 2026-10-18 from the cloud runs'
  // pages). Only valid on a fresh open: mid-run a finished item just waits for Refresh.
  function finishedOnOpen({ allDone, isDone }) {
    return !!(allDone || isDone);
  }

  // "6 readings, 4 videos, 4 liked"
  function countsText(c) {
    if (!c) return 'all items';
    const parts = [`${c.readings || 0} readings`, `${c.videos || 0} videos`];
    if (c.liked != null) parts.push(`${c.liked} liked`);
    return parts.join(', ');
  }

  return { PATHS, SEL, LOGIN, WORDS, itemUrl, countsText, finishedOnOpen, ITEMS_PER_DAY: 10 };
});
