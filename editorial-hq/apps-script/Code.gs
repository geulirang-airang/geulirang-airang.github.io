/**
 * 스튜디오 예니 HQ — Google Sheets 백엔드 (Apps Script 웹앱) · v4.0
 * ---------------------------------------------------------------------------
 * 시트 탭 5개를 자동으로 만들고, 스튜디오 예니 HQ 페이지(index.html)의
 * 게시판 · 일정표(호차) · 게시물(구 콘텐츠 보드 이관)과 연결해요.
 *
 *   1) 게시판  : id | createdAt | author | category | title | body | link | status
 *   2) 댓글    : id | postId | createdAt | author | text
 *   3) 현황    : key | value | updatedAt   (status.json과 같은 값 + teams.*)
 *   4) 일정표  : id | no | date | title | viewerStatus | viewerDate | viewerTime | viewerUrl | pdfReady | downloadUrl | memo
 *   5) 게시물  : id | order | issueId | issueLabel | sectionId | title | type | status | date | time | url | owner | caption | tags | note
 *
 * 팀 구조 (업무분장 v4.0 · 2027-01-01): 예니 대표(총괄) · 편집부 하루·루비 · 마케팅부 하리·두리
 *          담당자(owner)는 미정 / 하리 / 두리 / 하루 / 루비 / 예니 대표님 중에서 배정해요.
 *
 * 사용 순서 (자세한 내용은 README.md)
 *   ① 구글 시트 → 확장 프로그램 → Apps Script 에 이 파일을 붙여넣고 저장
 *   ② 함수 목록에서 `setup` 을 한 번 실행 (시트 5개 + 예시 자료 생성)
 *   ③ 배포 → 새 배포 → 웹앱 (실행 계정: 나, 액세스 권한: 모든 사용자)
 *   ④ 웹앱 URL(…/exec)을 HQ 페이지의 [시트 연결]에 붙여넣기
 *
 * API
 *   GET  ?action=list | getAll  → { ok:true, data:{ posts, comments, status, issues, items } }
 *   GET  ?action=posts | comments | status | issues | items | ping
 *   GET  &callback=함수명  → JSONP 응답 (브라우저 CORS를 피할 때)
 *   POST (JSON 본문)  action: addPost | addComment | setStatus | updateIssue | addIssue | updatePost | addPostItem | updateBoardPost | deleteBoardPost
 *        addPost     { author, category, title, body, link, status }
 *        addComment  { postId, author, text }
 *        setStatus   { postId, status }
 *        updateIssue { id, viewerStatus?, viewerDate?, viewerTime?, viewerUrl?, title?, memo? }
 *        updatePost  { id, status?, owner?, date?, time?, url?, caption?, tags?, title?, note? }
 *        addIssue    { id?, no, date?, title, viewerStatus?, viewerDate?, viewerTime?, viewerUrl?, pdfReady?, downloadUrl?, memo? }  (같은 호차가 있으면 새로 만들지 않아요)
 *        addPostItem { title, type, status?, owner?, issueId?, issueLabel?, sectionId?, date?, time?, url?, caption?, tags?, note?, order? }
 *        updateBoardPost { id, author?, category?, title?, body?, link?, status? }
 *        deleteBoardPost { id }   (deletePost 도 같은 동작 — 게시글과 그 댓글을 함께 삭제)
 *
 * 주의: 웹앱은 배포한 사람 계정으로 시트를 읽고 씁니다. 공개 URL을 아는 사람은
 *       누구나 읽을 수 있으니, 꼭 필요하면 아래 WRITE_KEY를 정해 두세요.
 */

var CONFIG = {
  SHEET_BOARD: '게시판',
  SHEET_COMMENTS: '댓글',
  SHEET_STATUS: '현황',
  SHEET_SCHEDULE: '일정표',
  SHEET_ITEMS: '게시물',
  TIMEZONE: 'Asia/Seoul',

  // 비워 두면 누구나 쓰기(글·댓글·상태·일정·게시물 변경) 가능.
  // 값을 넣으면 HQ 페이지의 [시트 연결] → '쓰기 키'에 같은 값을 넣어야 저장돼요.
  WRITE_KEY: '',

  MAX_TITLE: 120,
  MAX_BODY: 4000,
  MAX_COMMENT: 500,
  MAX_LINK: 500,
  MAX_CAPTION: 4000,
  MAX_TAGS: 600,
  MAX_MEMO: 2000,
  MAX_NOTE: 500,

  AUTHORS: ['예니 대표님', '하루', '루비', '하리', '두리'],
  CATEGORIES: ['기획', '자료', '검수', '회의록', '공지'],
  STATUSES: ['검토중', '승인', '완료'],

  // 일정·게시물 (구 콘텐츠 보드)
  ITEM_STATUSES: ['ready', 'posted', 'reserve'],
  ITEM_TYPES: ['카드뉴스', '릴스'],
  OWNERS: ['미정', '하리', '두리', '하루', '루비', '예니 대표님'],
  VIEWER_STATUSES: ['published', 'waiting', 'scheduled', 'none'],

  BOARD_HEADERS: ['id', 'createdAt', 'author', 'category', 'title', 'body', 'link', 'status'],
  COMMENT_HEADERS: ['id', 'postId', 'createdAt', 'author', 'text'],
  STATUS_HEADERS: ['key', 'value', 'updatedAt'],
  ISSUE_HEADERS: ['id', 'no', 'date', 'title', 'viewerStatus', 'viewerDate', 'viewerTime', 'viewerUrl', 'pdfReady', 'downloadUrl', 'memo'],
  ITEM_HEADERS: ['id', 'order', 'issueId', 'issueLabel', 'sectionId', 'title', 'type', 'status', 'date', 'time', 'url', 'owner', 'caption', 'tags', 'note']
};

var DRIVE_FOLDER_URL = 'https://drive.google.com/drive/folders/1m-w__g6mAhEXkzdyg0fbGYg4pj7vSERO';
var ROLES_FOLDER_URL = 'https://drive.google.com/drive/folders/1mFNPXtvQKI5lhc_3erjLoJnXv_tn06Ex';
var WORKFLOW_V4_URL = 'https://drive.google.com/file/d/1VqHG921ruEPhnVNRpyi2da5R5c637-HJ/view?usp=drivesdk';
var VIEWER_URL = 'https://geulirang-airang.github.io/';

/* =========================================================================
 * 1. 시트 준비 (처음 한 번만 실행)
 * ========================================================================= */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('구글 시트에서 [확장 프로그램 → Apps Script]로 연 뒤 실행해 주세요.');
  }
  var board = ensureSheet_(ss, CONFIG.SHEET_BOARD, CONFIG.BOARD_HEADERS, [120, 175, 100, 80, 320, 480, 280, 80]);
  var comments = ensureSheet_(ss, CONFIG.SHEET_COMMENTS, CONFIG.COMMENT_HEADERS, [120, 80, 175, 100, 420]);
  var status = ensureSheet_(ss, CONFIG.SHEET_STATUS, CONFIG.STATUS_HEADERS, [160, 300, 175]);
  var schedule = ensureSheet_(ss, CONFIG.SHEET_SCHEDULE, CONFIG.ISSUE_HEADERS, [50, 40, 95, 260, 100, 95, 80, 260, 70, 260, 420]);
  var items = ensureSheet_(ss, CONFIG.SHEET_ITEMS, CONFIG.ITEM_HEADERS, [50, 50, 60, 80, 70, 260, 70, 80, 95, 65, 240, 85, 520, 320, 220]);

  var message = [];
  if (board.getLastRow() < 2) {
    board.getRange(2, 1, SEED_POSTS.length, SEED_POSTS[0].length).setValues(SEED_POSTS.map(function (row) {
      return row.map(forSheet_);
    }));
    message.push('게시판 예시 글 ' + SEED_POSTS.length + '개');
  }
  if (comments.getLastRow() < 2) {
    comments.getRange(2, 1, SEED_COMMENTS.length, SEED_COMMENTS[0].length).setValues(SEED_COMMENTS.map(function (row) {
      return row.map(forSheet_);
    }));
    message.push('댓글 예시 ' + SEED_COMMENTS.length + '개');
  }
  if (status.getLastRow() < 2) {
    status.getRange(2, 1, SEED_STATUS.length, SEED_STATUS[0].length).setValues(SEED_STATUS.map(function (row) {
      return row.map(forSheet_);
    }));
    message.push('현황 ' + SEED_STATUS.length + '줄');
  }
  if (schedule.getLastRow() < 2) {
    schedule.getRange(2, 1, SEED_ISSUES.length, SEED_ISSUES[0].length).setValues(SEED_ISSUES.map(function (row) {
      return row.map(forSheet_);
    }));
    message.push('일정표 호차 ' + SEED_ISSUES.length + '개');
  }
  if (items.getLastRow() < 2) {
    items.getRange(2, 1, SEED_ITEMS.length, SEED_ITEMS[0].length).setValues(SEED_ITEMS.map(function (row) {
      return row.map(forSheet_);
    }));
    message.push('게시물 ' + SEED_ITEMS.length + '개');
  }
  var text = message.length
    ? '스튜디오 예니 HQ 시트 준비 완료 — ' + message.join(', ')
    : '이미 준비돼 있어요. (게시판 ' + Math.max(board.getLastRow() - 1, 0) + '개 글 · 게시물 ' + Math.max(items.getLastRow() - 1, 0) + '개)';
  Logger.log(text);
  try { ss.toast(text, '🏢 스튜디오 예니 HQ', 6); } catch (e) {}
  return text;
}

/** 시트를 열면 메뉴에 [🏢 스튜디오 예니 HQ]가 생깁니다. */
function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('🏢 스튜디오 예니 HQ')
      .addItem('① 시트 준비하기 (setup)', 'setup')
      .addToUi();
  } catch (e) {}
}

function ensureSheet_(ss, name, headers, widths) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var headerRange = sh.getRange(1, 1, 1, headers.length);
  var current = headerRange.getValues()[0].map(function (v) { return String(v).trim(); });
  if (current.join('|') !== headers.join('|')) {
    headerRange.setValues([headers]);
  }
  headerRange
    .setFontWeight('bold')
    .setFontColor('#FFFDF8')
    .setBackground('#273E5A')
    .setVerticalAlignment('middle');
  sh.setRowHeight(1, 30);
  sh.setFrozenRows(1);
  // 글이 수식(=, +, -)으로 해석되지 않도록 모든 데이터 칸을 '일반 텍스트'로 둡니다.
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), headers.length).setNumberFormat('@');
  for (var i = 0; i < widths.length; i++) sh.setColumnWidth(i + 1, widths[i]);
  return sh;
}

/* =========================================================================
 * 2. 웹앱 진입점 (doGet / doPost)
 * ========================================================================= */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = String(p.action || 'list');
  try {
    var data;
    if (action === 'list' || action === 'all' || action === 'bootstrap' || action === 'getAll') {
      data = readAll_();
    } else if (action === 'posts') {
      data = { posts: readPosts_() };
    } else if (action === 'comments') {
      data = { comments: readComments_() };
    } else if (action === 'status') {
      data = { status: readStatus_() };
    } else if (action === 'issues') {
      data = { issues: readIssues_() };
    } else if (action === 'items') {
      data = { items: readItems_() };
    } else if (action === 'ping') {
      data = { pong: true, time: new Date().toISOString() };
    } else {
      return respond_({ ok: false, error: '지원하지 않는 action 입니다: ' + action }, p.callback);
    }
    return respond_({ ok: true, data: data, time: new Date().toISOString() }, p.callback);
  } catch (err) {
    return respond_({ ok: false, error: errorMessage_(err) }, p.callback);
  }
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      try {
        body = JSON.parse(e.postData.contents);
      } catch (parseErr) {
        return respond_({ ok: false, error: 'JSON 형식이 아니에요.' });
      }
    }
    if (e && e.parameter) {
      Object.keys(e.parameter).forEach(function (k) { if (!(k in body)) body[k] = e.parameter[k]; });
    }
    if (!body || typeof body !== 'object') {
      return respond_({ ok: false, error: '요청 내용이 비어 있어요.' });
    }
    if (CONFIG.WRITE_KEY && String(body.key || '') !== CONFIG.WRITE_KEY) {
      return respond_({ ok: false, error: '쓰기 키가 맞지 않아요.' });
    }

    var action = String(body.action || '');
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var data;
      if (action === 'addPost') data = addPost_(body);
      else if (action === 'addComment') data = addComment_(body);
      else if (action === 'setStatus') data = setPostStatus_(body);
      else if (action === 'updateIssue') data = updateIssue_(body);
      else if (action === 'addIssue') data = addIssue_(body);
      else if (action === 'updatePost') data = updatePost_(body);
      else if (action === 'addPostItem') data = addPostItem_(body);
      else if (action === 'updateBoardPost') data = updateBoardPost_(body);
      else if (action === 'deleteBoardPost' || action === 'deletePost') data = deleteBoardPost_(body);
      else return respond_({ ok: false, error: '지원하지 않는 action 입니다: ' + action });
      return respond_({ ok: true, data: data, time: new Date().toISOString() });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return respond_({ ok: false, error: errorMessage_(err) });
  }
}

function respond_(obj, callback) {
  var json = JSON.stringify(obj)
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  // JSONP: callback 이름은 안전한 함수 이름 형식만 허용 (스크립트 삽입 방지)
  if (callback && /^[A-Za-z_$][0-9A-Za-z_$]{0,60}$/.test(String(callback))) {
    return ContentService.createTextOutput(String(callback) + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/* =========================================================================
 * 3. 읽기
 * ========================================================================= */
function readAll_() {
  return { posts: readPosts_(), comments: readComments_(), status: readStatus_(), issues: readIssues_(), items: readItems_() };
}

function readPosts_() {
  var sheet = getSheet_(CONFIG.SHEET_BOARD, CONFIG.BOARD_HEADERS);
  var rows = readRows_(sheet);
  var out = [];
  rows.forEach(function (r) {
    var id = cellText_(r.id);
    if (!id) return;
    out.push(postOut_({
      id: id,
      createdAt: cellText_(r.createdAt),
      author: cellText_(r.author),
      category: cellText_(r.category),
      title: cellText_(r.title),
      body: cellText_(r.body),
      link: cellText_(r.link),
      status: cellText_(r.status)
    }));
  });
  return out;
}

function readComments_() {
  var sheet = getSheet_(CONFIG.SHEET_COMMENTS, CONFIG.COMMENT_HEADERS);
  var rows = readRows_(sheet);
  var out = [];
  rows.forEach(function (r) {
    var id = cellText_(r.id);
    var postId = cellText_(r.postId);
    if (!id || !postId) return;
    out.push(commentOut_({
      id: id,
      postId: postId,
      createdAt: cellText_(r.createdAt),
      author: cellText_(r.author),
      text: cellText_(r.text)
    }));
  });
  return out;
}

function readStatus_() {
  var sheet = getSheet_(CONFIG.SHEET_STATUS, CONFIG.STATUS_HEADERS);
  var rows = readRows_(sheet);
  var st = { statuses: {}, teams: {} };
  rows.forEach(function (r) {
    var key = cellText_(r.key).trim();
    if (!key) return;
    var val = r.value;
    if (key.indexOf('statuses.') === 0) {
      st.statuses[key.slice('statuses.'.length)] = cellText_(val);
      return;
    }
    if (key.indexOf('teams.') === 0) {
      st.teams[key.slice('teams.'.length)] = cellText_(val);
      return;
    }
    if (key === 'updatedAt' || key === 'reserveLabel' || key === 'brand' || key === 'workflow') { st[key] = cellText_(val); return; }
    if (key === 'newspaperCount' || key === 'instaPosted' || key === 'instaReady' || key === 'reserveCount') {
      st[key] = Number(val) || 0;
    }
  });
  return st;
}

function readIssues_() {
  var sheet = getSheet_(CONFIG.SHEET_SCHEDULE, CONFIG.ISSUE_HEADERS);
  var rows = readRows_(sheet);
  var out = [];
  rows.forEach(function (r) {
    var id = cellText_(r.id).trim();
    if (!id) return;
    out.push(issueOut_({
      id: id,
      no: Number(r.no) || 0,
      date: dateText_(r.date),
      title: cellText_(r.title),
      viewerStatus: cellText_(r.viewerStatus).trim() || 'none',
      viewerDate: dateText_(r.viewerDate),
      viewerTime: timeText_(r.viewerTime),
      viewerUrl: cellText_(r.viewerUrl),
      pdfReady: parseBool_(r.pdfReady),
      downloadUrl: cellText_(r.downloadUrl),
      memo: cellText_(r.memo)
    }));
  });
  return out;
}

function readItems_() {
  var sheet = getSheet_(CONFIG.SHEET_ITEMS, CONFIG.ITEM_HEADERS);
  var rows = readRows_(sheet);
  var out = [];
  rows.forEach(function (r) {
    var id = cellText_(r.id).trim();
    if (!id) return;
    var orderRaw = cellText_(r.order).trim();
    out.push(itemOut_({
      id: id,
      order: orderRaw === '' ? null : (Number(orderRaw) || null),
      issueId: cellText_(r.issueId).trim(),
      issueLabel: cellText_(r.issueLabel),
      sectionId: cellText_(r.sectionId),
      title: cellText_(r.title),
      type: cellText_(r.type).trim() || '릴스',
      status: cellText_(r.status).trim() || 'ready',
      date: dateText_(r.date),
      time: timeText_(r.time),
      url: cellText_(r.url),
      owner: cellText_(r.owner).trim() || '미정',
      caption: cellText_(r.caption),
      tags: cellText_(r.tags),
      note: cellText_(r.note)
    }));
  });
  return out;
}

/* =========================================================================
 * 4. 쓰기
 * ========================================================================= */
function addPost_(body) {
  var author = pickEnum_(body.author, CONFIG.AUTHORS, '작성자');
  var category = pickEnum_(body.category, CONFIG.CATEGORIES, '분류');
  var status = body.status === undefined || body.status === '' || body.status === null
    ? CONFIG.STATUSES[0]
    : pickEnum_(body.status, CONFIG.STATUSES, '상태');
  var title = cleanText_(body.title, CONFIG.MAX_TITLE, '제목', true);
  var text = cleanText_(body.body, CONFIG.MAX_BODY, '본문', true);
  var link = cleanLink_(body.link);
  var now = new Date();
  var id = 'p-' + Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyMMdd-HHmmss') + '-' + randomId_(4);
  var createdAt = kstIso_(now);

  var sheet = getSheet_(CONFIG.SHEET_BOARD, CONFIG.BOARD_HEADERS);
  sheet.appendRow([id, createdAt, author, category, title, text, link, status].map(forSheet_));

  return postOut_({ id: id, createdAt: createdAt, author: author, category: category, title: title, body: text, link: link, status: status });
}

function addComment_(body) {
  var postId = cleanText_(body.postId, 60, '게시글 번호', true);
  var board = getSheet_(CONFIG.SHEET_BOARD, CONFIG.BOARD_HEADERS);
  if (findRowIndex_(board, postId) < 0) throw new Error('게시글을 찾지 못했어요.');
  var author = pickEnum_(body.author, CONFIG.AUTHORS, '작성자');
  var text = cleanText_(body.text, CONFIG.MAX_COMMENT, '댓글', true);
  var now = new Date();
  var id = 'c-' + Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyMMdd-HHmmss') + '-' + randomId_(4);
  var createdAt = kstIso_(now);

  var sheet = getSheet_(CONFIG.SHEET_COMMENTS, CONFIG.COMMENT_HEADERS);
  sheet.appendRow([id, postId, createdAt, author, text].map(forSheet_));

  return commentOut_({ id: id, postId: postId, createdAt: createdAt, author: author, text: text });
}

function setPostStatus_(body) {
  var postId = cleanText_(body.postId, 60, '게시글 번호', true);
  var status = pickEnum_(body.status, CONFIG.STATUSES, '상태');
  var sheet = getSheet_(CONFIG.SHEET_BOARD, CONFIG.BOARD_HEADERS);
  var headers = CONFIG.BOARD_HEADERS;
  var statusCol = headers.indexOf('status') + 1;
  var rowIndex = findRowIndex_(sheet, postId);
  if (rowIndex < 0) throw new Error('게시글을 찾지 못했어요.');
  sheet.getRange(rowIndex, statusCol).setNumberFormat('@').setValue(status);
  return { id: postId, status: status };
}

/** 게시판 글 수정: author · category · title · body · link · status */
function updateBoardPost_(body) {
  var id = cleanText_(body.id, 60, '게시글 번호', true);
  var sheet = getSheet_(CONFIG.SHEET_BOARD, CONFIG.BOARD_HEADERS);
  var headers = CONFIG.BOARD_HEADERS;
  var rowIndex = findRowIndex_(sheet, id);
  if (rowIndex < 0) throw new Error('게시글을 찾지 못했어요: ' + id);
  var row = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  var changed = false;

  function setField(key, value) {
    var idx = headers.indexOf(key);
    if (idx < 0) return;
    row[idx] = value;
    changed = true;
  }
  if ('author' in body) setField('author', pickEnum_(body.author, CONFIG.AUTHORS, '작성자'));
  if ('category' in body) setField('category', pickEnum_(body.category, CONFIG.CATEGORIES, '분류'));
  if ('status' in body) setField('status', pickEnum_(body.status, CONFIG.STATUSES, '상태'));
  if ('title' in body) setField('title', cleanText_(body.title, CONFIG.MAX_TITLE, '제목', true));
  if ('body' in body) setField('body', cleanText_(body.body, CONFIG.MAX_BODY, '본문', true));
  if ('link' in body) setField('link', cleanLink_(body.link));
  if (!changed) throw new Error('바꿀 내용이 없어요.');

  sheet.getRange(rowIndex, 1, 1, headers.length).setNumberFormat('@').setValues([row.map(forSheet_)]);
  var out = {};
  headers.forEach(function (h, i) { out[h] = row[i]; });
  return postOut_({
    id: id, createdAt: cellText_(out.createdAt), author: cellText_(out.author), category: cellText_(out.category),
    title: cellText_(out.title), body: cellText_(out.body), link: cellText_(out.link), status: cellText_(out.status)
  });
}

/** 게시판 글 삭제 — 그 글에 달린 댓글도 함께 지워요. */
function deleteBoardPost_(body) {
  var id = cleanText_(body.id, 60, '게시글 번호', true);
  var sheet = getSheet_(CONFIG.SHEET_BOARD, CONFIG.BOARD_HEADERS);
  var rowIndex = findRowIndex_(sheet, id);
  if (rowIndex < 0) throw new Error('게시글을 찾지 못했어요: ' + id);
  var removedComments = 0;
  var cs = getSheet_(CONFIG.SHEET_COMMENTS, CONFIG.COMMENT_HEADERS);
  var lastRow = cs.getLastRow();
  if (lastRow >= 2) {
    // 아래에서부터 지워야 행 번호가 밀리지 않아요.
    var ids = cs.getRange(2, 1, lastRow - 1, 2).getValues(); // id | postId
    for (var i = ids.length - 1; i >= 0; i--) {
      if (cellText_(ids[i][1]).trim() === id) { cs.deleteRow(i + 2); removedComments++; }
    }
  }
  sheet.deleteRow(rowIndex);
  return { id: id, deleted: true, removedComments: removedComments };
}

/** 일정표(호차) 한 줄 수정: viewerStatus · viewerDate · viewerTime · viewerUrl · title · memo */
function updateIssue_(body) {
  var id = cleanText_(body.id, 40, '호차 번호', true);
  var sheet = getSheet_(CONFIG.SHEET_SCHEDULE, CONFIG.ISSUE_HEADERS);
  var headers = CONFIG.ISSUE_HEADERS;
  var rowIndex = findRowIndex_(sheet, id);
  if (rowIndex < 0) throw new Error('호차를 찾지 못했어요: ' + id);
  var row = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  var changed = false;

  function setField(key, value) {
    var idx = headers.indexOf(key);
    if (idx < 0) return;
    row[idx] = value;
    changed = true;
  }
  if ('viewerStatus' in body) setField('viewerStatus', pickEnum_(body.viewerStatus, CONFIG.VIEWER_STATUSES, '발행 상태'));
  if ('viewerDate' in body) setField('viewerDate', cleanDate_(body.viewerDate));
  if ('viewerTime' in body) setField('viewerTime', cleanTime_(body.viewerTime));
  if ('viewerUrl' in body) setField('viewerUrl', cleanLink_(body.viewerUrl));
  if ('title' in body) setField('title', cleanText_(body.title, CONFIG.MAX_TITLE, '제목', true));
  if ('memo' in body) setField('memo', cleanText_(body.memo, CONFIG.MAX_MEMO, '메모', false));
  if ('date' in body) setField('date', cleanDate_(body.date));
  if (!changed) throw new Error('바꿀 내용이 없어요.');

  sheet.getRange(rowIndex, 1, 1, headers.length).setNumberFormat('@').setValues([row.map(forSheet_)]);
  return readIssueById_(sheet, id);
}

function readIssueById_(sheet, id) {
  var headers = CONFIG.ISSUE_HEADERS;
  var rowIndex = findRowIndex_(sheet, id);
  if (rowIndex < 0) throw new Error('호차를 찾지 못했어요: ' + id);
  var r = {};
  var row = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  headers.forEach(function (h, i) { r[h] = row[i]; });
  return issueOut_({
    id: cellText_(r.id), no: Number(r.no) || 0, date: dateText_(r.date), title: cellText_(r.title),
    viewerStatus: cellText_(r.viewerStatus).trim() || 'none', viewerDate: dateText_(r.viewerDate),
    viewerTime: timeText_(r.viewerTime), viewerUrl: cellText_(r.viewerUrl), pdfReady: parseBool_(r.pdfReady),
    downloadUrl: cellText_(r.downloadUrl), memo: cellText_(r.memo)
  });
}

/** 일정표(호차) 새 줄 추가 — 다음 호차 대기 항목 자동 등록용.
 *  같은 id 또는 같은 no 의 호차가 이미 있으면 새로 만들지 않고 기존 값을 그대로 돌려줘요(중복 생성 금지). */
function addIssue_(body) {
  var sheet = getSheet_(CONFIG.SHEET_SCHEDULE, CONFIG.ISSUE_HEADERS);
  var no = Number(body.no) || 0;
  var id = cellText_(body.id).trim() || (no ? String(no) : '');
  if (!id && !no) throw new Error('호차 번호를 넣어 주세요.');
  if (no && (no < 1 || Math.floor(no) !== no)) throw new Error('호차 번호가 올바르지 않아요.');
  var rows = readRows_(sheet);
  for (var i = 0; i < rows.length; i++) {
    var exId = cellText_(rows[i].id).trim();
    if (exId === id || (no && Number(rows[i].no) === no)) return readIssueById_(sheet, exId);
  }
  var title = cleanText_(body.title, CONFIG.MAX_TITLE, '제목', true);
  var viewerStatus = body.viewerStatus === undefined || body.viewerStatus === '' || body.viewerStatus === null
    ? 'none' : pickEnum_(body.viewerStatus, CONFIG.VIEWER_STATUSES, '발행 상태');
  var date = cleanDate_(body.date);
  var viewerDate = cleanDate_(body.viewerDate);
  var viewerTime = cleanTime_(body.viewerTime);
  var viewerUrl = cleanLink_(body.viewerUrl);
  var pdfReady = /^(true|1)$/i.test(String(body.pdfReady === undefined || body.pdfReady === null ? '' : body.pdfReady));
  var downloadUrl = cleanLink_(body.downloadUrl);
  var memo = cleanText_(body.memo, CONFIG.MAX_MEMO, '메모', false);
  var row = [id, no ? no : '', date, title, viewerStatus, viewerDate, viewerTime, viewerUrl, pdfReady ? 'true' : 'false', downloadUrl, memo];
  sheet.appendRow(row.map(forSheet_));
  return readIssueById_(sheet, id);
}

/** 게시물 한 줄 수정: status · owner · date · time · url · caption · tags · title · note */
function updatePost_(body) {
  var id = cleanText_(body.id, 60, '게시물 번호', true);
  var sheet = getSheet_(CONFIG.SHEET_ITEMS, CONFIG.ITEM_HEADERS);
  var headers = CONFIG.ITEM_HEADERS;
  var rowIndex = findRowIndex_(sheet, id);
  if (rowIndex < 0) throw new Error('게시물을 찾지 못했어요: ' + id);
  var row = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  var changed = false;

  function setField(key, value) {
    var idx = headers.indexOf(key);
    if (idx < 0) return;
    row[idx] = value;
    changed = true;
  }
  if ('status' in body) setField('status', pickEnum_(body.status, CONFIG.ITEM_STATUSES, '게시 상태'));
  if ('owner' in body) setField('owner', pickEnum_(body.owner, CONFIG.OWNERS, '담당자'));
  if ('date' in body) setField('date', cleanDate_(body.date));
  if ('time' in body) setField('time', cleanTime_(body.time));
  if ('url' in body) setField('url', cleanLink_(body.url));
  if ('caption' in body) setField('caption', cleanText_(body.caption, CONFIG.MAX_CAPTION, '캡션', false));
  if ('tags' in body) setField('tags', cleanText_(body.tags, CONFIG.MAX_TAGS, '해시태그', false));
  if ('title' in body) setField('title', cleanText_(body.title, CONFIG.MAX_TITLE, '제목', true));
  if ('note' in body) setField('note', cleanText_(body.note, CONFIG.MAX_NOTE, '메모', false));
  if (!changed) throw new Error('바꿀 내용이 없어요.');

  sheet.getRange(rowIndex, 1, 1, headers.length).setNumberFormat('@').setValues([row.map(forSheet_)]);
  return readItemById_(sheet, id);
}

function readItemById_(sheet, id) {
  var headers = CONFIG.ITEM_HEADERS;
  var rowIndex = findRowIndex_(sheet, id);
  if (rowIndex < 0) throw new Error('게시물을 찾지 못했어요: ' + id);
  var r = {};
  var row = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  headers.forEach(function (h, i) { r[h] = row[i]; });
  var orderRaw = cellText_(r.order).trim();
  return itemOut_({
    id: cellText_(r.id), order: orderRaw === '' ? null : (Number(orderRaw) || null),
    issueId: cellText_(r.issueId).trim(), issueLabel: cellText_(r.issueLabel), sectionId: cellText_(r.sectionId),
    title: cellText_(r.title), type: cellText_(r.type).trim() || '릴스', status: cellText_(r.status).trim() || 'ready',
    date: dateText_(r.date), time: timeText_(r.time), url: cellText_(r.url), owner: cellText_(r.owner).trim() || '미정',
    caption: cellText_(r.caption), tags: cellText_(r.tags), note: cellText_(r.note)
  });
}

/** 게시물 새 줄 추가 (인스타 게시물·카드뉴스·릴스 항목) */
function addPostItem_(body) {
  var title = cleanText_(body.title, CONFIG.MAX_TITLE, '제목', true);
  var type = pickEnum_(body.type === undefined || body.type === '' ? '릴스' : body.type, CONFIG.ITEM_TYPES, '구분');
  var status = body.status === undefined || body.status === '' || body.status === null
    ? 'ready' : pickEnum_(body.status, CONFIG.ITEM_STATUSES, '게시 상태');
  var owner = body.owner === undefined || body.owner === '' || body.owner === null
    ? '미정' : pickEnum_(body.owner, CONFIG.OWNERS, '담당자');
  var issueId = cleanText_(body.issueId, 20, '호차 번호', false);
  var issueLabel = cleanText_(body.issueLabel, 30, '호차 이름', false) || (issueId ? '제' + issueId + '호' : '계정 소개');
  var sectionId = cleanText_(body.sectionId, 20, '꼭지 번호', false);
  var date = cleanDate_(body.date);
  var time = cleanTime_(body.time);
  var url = cleanLink_(body.url);
  var caption = cleanText_(body.caption, CONFIG.MAX_CAPTION, '캡션', false);
  var tags = cleanText_(body.tags, CONFIG.MAX_TAGS, '해시태그', false);
  var note = cleanText_(body.note, CONFIG.MAX_NOTE, '메모', false);

  var sheet = getSheet_(CONFIG.SHEET_ITEMS, CONFIG.ITEM_HEADERS);
  var order = Number(body.order);
  if (!(order > 0)) {
    var rows = readRows_(sheet);
    var maxOrder = 0;
    rows.forEach(function (r) { var n = Number(cellText_(r.order)); if (n > maxOrder) maxOrder = n; });
    order = maxOrder + 1;
  }
  var now = new Date();
  var id = 'gp-' + Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyMMdd-HHmmss') + '-' + randomId_(4);
  sheet.appendRow([id, order, issueId, issueLabel, sectionId, title, type, status, date, time, url, owner, caption, tags, note].map(forSheet_));
  return readItemById_(sheet, id);
}

/* =========================================================================
 * 5. 도우미 — 시트 읽기/쓰기, 입력 검증, HTML 이스케이프
 * ========================================================================= */
function getSheet_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('이 스크립트는 구글 시트에 연결된 상태여야 해요.');
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ensureSheet_(ss, name, headers, headers.map(function () { return 160; }));
  return sh;
}

function readRows_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  var values = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  var rows = [];
  values.forEach(function (row) {
    var blank = true;
    for (var i = 0; i < row.length; i++) { if (String(row[i]).trim() !== '') { blank = false; break; } }
    if (blank) return;
    var obj = {};
    headers.forEach(function (h, i) { if (h) obj[h] = row[i]; });
    rows.push(obj);
  });
  return rows;
}

function findRowIndex_(sheet, id) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) return i + 2; // 1-based + 헤더행
  }
  return -1;
}

function cellText_(v) {
  if (v instanceof Date) return kstIso_(v);
  return v === null || v === undefined ? '' : String(v);
}

function dateText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  var s = cellText_(v).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : '';
}

function timeText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, CONFIG.TIMEZONE, 'HH:mm');
  var s = cellText_(v).trim();
  var m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  return ('0' + m[1]).slice(-2) + ':' + m[2];
}

function parseBool_(v) {
  if (v === true) return true;
  return /^true$/i.test(cellText_(v).trim());
}

function kstIso_(d) {
  return Utilities.formatDate(d, CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function randomId_(len) {
  var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  var s = '';
  for (var i = 0; i < len; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function errorMessage_(err) {
  if (!err) return '알 수 없는 오류가 났어요.';
  var msg = String(err.message || err);
  return msg.length > 300 ? msg.slice(0, 300) : msg;
}

/** 입력 문자열 정리: 제어 문자 제거, 줄바꿈 통일, 길이 제한, 필수값 검사 */
function cleanText_(value, maxLen, label, required) {
  var s = String(value === null || value === undefined ? '' : value);
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\r\n?/g, '\n').trim();
  if (required && !s) throw new Error(label + '을(를) 입력해 주세요.');
  if (s.length > maxLen) throw new Error(label + '은(는) ' + maxLen + '자까지 넣을 수 있어요.');
  return s;
}

/** 정해진 목록에 있는 값만 허용 */
function pickEnum_(value, allowed, label) {
  var s = String(value === null || value === undefined ? '' : value).trim();
  for (var i = 0; i < allowed.length; i++) { if (allowed[i] === s) return s; }
  throw new Error(label + ' 값이 올바르지 않아요. (' + allowed.join(' / ') + ')');
}

/** 링크는 http(s) 주소만 허용 (javascript: 등 차단) */
function cleanLink_(value) {
  var s = cleanText_(value, CONFIG.MAX_LINK, '링크', false);
  if (!s) return '';
  if (!/^https?:\/\/[^\s<>"']+$/i.test(s)) {
    throw new Error('링크는 https://로 시작하는 주소만 넣을 수 있어요.');
  }
  return s;
}

/** 날짜: 비어 있거나 YYYY-MM-DD */
function cleanDate_(value) {
  var s = cleanText_(value, 10, '날짜', false);
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('날짜는 YYYY-MM-DD 형식으로 넣어 주세요.');
  return s;
}

/** 시각: 비어 있거나 HH:MM */
function cleanTime_(value) {
  var s = cleanText_(value, 5, '시각', false);
  if (!s) return '';
  var m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('시각은 HH:MM 형식으로 넣어 주세요.');
  return ('0' + m[1]).slice(-2) + ':' + m[2];
}

/** HTML에 그대로 넣어도 안전하도록 이스케이프 (titleHtml·bodyHtml·textHtml로 제공) */
function escapeHtml_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 시트에 쓸 때 수식으로 시작하는 문자열은 작은따옴표를 붙여 글자로 저장 */
function forSheet_(value) {
  var s = String(value === null || value === undefined ? '' : value);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function postOut_(p) {
  return {
    id: p.id,
    createdAt: p.createdAt,
    author: p.author,
    category: p.category,
    title: p.title,
    body: p.body,
    link: p.link,
    status: p.status,
    titleHtml: escapeHtml_(p.title),
    bodyHtml: escapeHtml_(p.body),
    linkHtml: escapeHtml_(p.link)
  };
}

function commentOut_(c) {
  return {
    id: c.id,
    postId: c.postId,
    createdAt: c.createdAt,
    author: c.author,
    text: c.text,
    textHtml: escapeHtml_(c.text)
  };
}

function issueOut_(i) {
  return {
    id: i.id,
    no: i.no,
    date: i.date,
    title: i.title,
    viewerStatus: i.viewerStatus,
    viewerDate: i.viewerDate,
    viewerTime: i.viewerTime,
    viewerUrl: i.viewerUrl,
    pdfReady: i.pdfReady,
    downloadUrl: i.downloadUrl,
    memo: i.memo,
    titleHtml: escapeHtml_(i.title),
    memoHtml: escapeHtml_(i.memo)
  };
}

function itemOut_(p) {
  return {
    id: p.id,
    order: p.order,
    issueId: p.issueId,
    issueLabel: p.issueLabel,
    sectionId: p.sectionId,
    title: p.title,
    type: p.type,
    status: p.status,
    date: p.date,
    time: p.time,
    url: p.url,
    owner: p.owner,
    caption: p.caption,
    tags: p.tags,
    note: p.note,
    titleHtml: escapeHtml_(p.title),
    captionHtml: escapeHtml_(p.caption),
    tagsHtml: escapeHtml_(p.tags),
    noteHtml: escapeHtml_(p.note)
  };
}

/* =========================================================================
 * 6. 처음 시트를 만들 때 넣어 두는 예시 자료 (실제 현황 기준 · 2027-01-01)
 * ========================================================================= */
var SEED_POSTS = [
  ['p-012', '2027-01-01T15:55:00+09:00', '하리', '공지', '스튜디오 예니 HQ 오픈 (업무분장 v4.0)',
    '예니 대표·하루·루비·하리·두리 다섯 명의 자리를 한눈에 보는 편집사무소 웹페이지예요.\n\n업무분장 v4.0 기준으로 편집부(하루·루비)와 마케팅부(하리·두리) 2부서 구조를 반영했고, 콘텐츠 보드 현황(신문 5호 · 게시완료 2건 · 게시대기 11건 · 예비 1건)과 말풍선은 status.json에서 불러와요. 게시판은 이 기기 로컬 저장소에 저장되고, 구글 시트·Apps Script를 연결하면 다섯 명이 같은 게시판을 함께 써요.',
    DRIVE_FOLDER_URL, '완료'],
  ['p-002', '2027-01-01T15:34:00+09:00', '하리', '검수', '계정 소개 낭독 릴스 게시완료 (@read.rang)',
    '38.5초 · 1080×1920 · 밝고 경쾌한 목소리와 속도감으로 만든 계정 소개 릴스.\n게시 시각 15:34, 보드 게시대기 12건 → 11건.',
    'https://www.instagram.com/reel/DhpKqZTyUpy/', '완료'],
  ['p-003', '2027-01-01T14:40:00+09:00', '루비', '자료', '통합매뉴얼 v3.0 공유',
    '주간 기획·신문 제작·카드뉴스 통합 매뉴얼 14쪽(v3.0).\n주간 기획안 9쪽 구성, 「기사 한 편에 질문 하나·근거 하나」, 카드뉴스 제작 기준을 담았어요.',
    DRIVE_FOLDER_URL, '완료'],
  ['p-004', '2027-01-01T14:20:00+09:00', '루비', '자료', '업무분장 v4.0 공유 — 스튜디오 예니',
    '예니 대표(총괄) · 편집부 하루·루비 · 마케팅부 하리·두리의 2부서 구조와 주간 운영 일정(v4.0).\n월~수 기사·독자 질문 발굴 → 목 18시 반응·일정 보고 → 목 21시 후보 제출 → 금 21~22시 편성 회의 → 공개 하루 전까지 발행 승인. 콘텐츠 회의에는 다섯 명이 같은 자격으로 참여합니다.',
    WORKFLOW_V4_URL, '완료'],
  ['p-005', '2027-01-01T13:50:00+09:00', '하루', '기획', '2027 새해 리뉴얼 카드뉴스 7세트 최종 확정본',
    '계정 소개(5장)와 제1~5호 카드뉴스를 새 디자인으로 교체했어요. 장수와 본문은 그대로, 디자인만 2027 글이랑 리뉴얼 버전으로. ZIP 7종도 재포장 완료.',
    DRIVE_FOLDER_URL, '승인'],
  ['p-006', '2027-01-01T13:10:00+09:00', '두리', '기획', '이번 주 게시 순서와 캡션 초안',
    '새 계정 안정화 기간에는 하루 1개 페이스로 제2호 카드뉴스 → 제2호 릴스 → 제3호 순서를 제안해요.\n캡션 첫 줄에는 검색 키워드 1~2개, 해시태그는 주제에 맞는 3~5개만.',
    '', '검토중'],
  ['p-007', '2027-01-01T12:30:00+09:00', '루비', '회의록', '주간 편성 회의 준비 메모',
    '금요일 21시 편성 회의 전까지: 목 21시 각 담당자 후보 제출(메인 7·서브 3), 금 12~15시 교차 평가, 금 21시 편성 회의.\n출처가 확인되지 않은 기사는 편성에서 제외하고 사유를 남깁니다.',
    '', '승인'],
  ['p-010', '2027-01-01T10:05:00+09:00', '하리', '공지', '인스타 운영지침 및 재시작 원칙 공유',
    '새 계정 @read.rang 운영 원칙\n① 모든 콘텐츠는 업로드 전 대표님 최종 확인\n② 카드뉴스·릴스는 메인 기사만\n③ 피드는 기사 모음·정보성, 릴스는 낭독·전파용\n④ 하리는 인스타·스레드에 로그인하지 않고, 업로드·소통은 대표님이 직접\n지난 계정 비활성화 경위와 재시작 원칙도 함께 정리했어요.',
    '', '완료'],
  ['p-013', '2027-01-01T09:20:00+09:00', '예니 대표님', '공지', '새해 첫 게시 순서 정했어요',
    '릴스가 전파가 잘 되니 오늘은 슈퍼문 낭독 릴스를 먼저 올려요. 점심에는 계정 소개 낭독 릴스, 저녁에는 제1호 슈퍼문 카드뉴스 7장 순서예요.\n\n피드는 차곡차곡 쌓이는 기사 모음과 정보성 게시글, 릴스는 낭독 릴스와 전파용으로 나눠 갑니다.',
    '', '완료'],
  ['p-008', '2027-01-01T08:35:00+09:00', '하리', '검수', '제1호 슈퍼문 낭독 릴스 게시완료 (@read.rang 첫 게시물)',
    '66.6초 · 1080×1920 · 새 계정 @read.rang의 첫 게시물. 게시 시각 08:35.\n보드 게시대기 13건 → 12건.',
    'https://www.instagram.com/reel/DhoaB4pSpiP/', '완료'],
  ['p-009', '2026-12-31T22:11:00+09:00', '하리', '검수', '제5호 《새해 첫 해는 어디에서 먼저 뜰까요?》 웹 뷰어 발행',
    '2027-01-01 금요일 자 제5호를 전용 웹 신문 뷰어에 22:11 발행완료.\n낭독 릴스는 66.4초 — 5번 카드에서 표와 표제목을 빼고 아래 문장만 읽어요.',
    VIEWER_URL + '#issue-5', '완료'],
  ['p-011', '2026-12-29T21:40:00+09:00', '하리', '자료', '예비 콘텐츠 — 제1호 자선냄비 카드뉴스 7장',
    '메인 기사만 카드뉴스·릴스로 만드는 원칙에 따라 제1호 자선냄비 카드뉴스 7장은 예비 콘텐츠로 보관 중.\n게시 대기 11건에는 포함되지 않아요.',
    '', '완료']
];

var SEED_COMMENTS = [
  ['c-001', 'p-002', '2027-01-01T15:40:00+09:00', '하리', '보드에 게시완료로 반영했어요. 게시대기 12건 → 11건!'],
  ['c-002', 'p-008', '2027-01-01T08:42:00+09:00', '하리', '보드에 게시완료로 반영했어요. 게시대기 13건 → 12건!'],
  ['c-003', 'p-004', '2027-01-01T14:25:00+09:00', '하루', '확인했어요. 금요일 21시 편성 회의 진행에 반영할게요.']
];

var SEED_STATUS = [
  ['updatedAt', '2027-01-01T19:00:00+09:00', '2027-01-01T19:00:00+09:00'],
  ['brand', '스튜디오 예니', '2027-01-01T19:00:00+09:00'],
  ['workflow', '업무분장 v4.0 (2027-01-01)', '2027-01-01T19:00:00+09:00'],
  ['newspaperCount', 5, '2027-01-01T19:00:00+09:00'],
  ['instaPosted', 2, '2027-01-01T19:00:00+09:00'],
  ['instaReady', 11, '2027-01-01T19:00:00+09:00'],
  ['reserveCount', 1, '2027-01-01T19:00:00+09:00'],
  ['reserveLabel', '자선냄비', '2027-01-01T19:00:00+09:00'],
  ['teams.yeni', '총괄', '2027-01-01T19:00:00+09:00'],
  ['teams.haru', '편집부', '2027-01-01T19:00:00+09:00'],
  ['teams.ruby', '편집부', '2027-01-01T19:00:00+09:00'],
  ['teams.hari', '마케팅부', '2027-01-01T19:00:00+09:00'],
  ['teams.duri', '마케팅부', '2027-01-01T19:00:00+09:00'],
  ['statuses.yeni', '운영 방향·발행 승인', '2027-01-01T19:00:00+09:00'],
  ['statuses.haru', '주간 기획·콘텐츠 제작', '2027-01-01T19:00:00+09:00'],
  ['statuses.ruby', '제작 일정·자료 관리', '2027-01-01T19:00:00+09:00'],
  ['statuses.hari', '웹·릴스·일정 조율', '2027-01-01T19:00:00+09:00'],
  ['statuses.duri', '시장 조사·성과 분석', '2027-01-01T19:00:00+09:00']
];

/* 일정표(호차) 시드 — 구 콘텐츠 보드에서 그대로 이관 (2027-01-01 기준) */
var SEED_ISSUES = [["1", 1, "2026-12-28", "보름달이 풍선처럼 부풀었을까?", "published", "2026-12-28", "20:46", "https://geulirang-airang.github.io/#issue-1", true, "https://drive.google.com/drive/folders/1NS5s4_trK_5BHKibJu0ROfBFOCa3JeYJ", "신문 PDF 2쪽 완성 · 슈퍼문·자선냄비 카드뉴스 각 7장 확정본 (5~8세) · 릴스 하리버전 완성 · 드라이브 공개 폴더에 PDF 업로드 완료(글이랑아이랑 제1호 - 보름달은 왜 풍선처럼 커 보일까 (26.12.28).pdf)"], ["2", 2, "2026-12-29", "겨울 논의 두루미와 청계천 우유병", "published", "2026-12-28", "20:46", "https://geulirang-airang.github.io/#issue-2", true, "https://drive.google.com/drive/folders/1NS5s4_trK_5BHKibJu0ROfBFOCa3JeYJ", "신문 PDF 2쪽 완성 · 드라이브 공개 폴더에 PDF 업로드 완료(글이랑아이랑 제2호 - 겨울 논의 두루미와 청계천 우유병 (26.12.29).pdf)"], ["3", 3, "2026-12-30", "어린이집 지붕에 누구 발자국이 있을까?", "published", "2026-12-29", "22:12", "https://geulirang-airang.github.io/#issue-3", true, "", "신문 PDF 2쪽 완성 · 웹 뷰어(geulirang-airang.github.io)에 12/29 22:12 발행완료 (제3호 수상한 도시의 이웃들)"], ["4", 4, "2026-12-31", "2026년 마지막 밤, 보신각 종을 누가 울릴까요?", "published", "2026-12-30", "22:15", "https://geulirang-airang.github.io/#issue-4", true, "", "신문 PDF 2쪽 최종확정본 · 웹 뷰어(geulirang-airang.github.io)에 12/30 22:15 발행완료 (제4호 2026년 마지막 밤, 보신각 종을 누가 울릴까요?)"], ["5", 5, "2027-01-01", "새해 첫 해는 어디에서 먼저 뜰까요?", "published", "2026-12-31", "22:11", "https://geulirang-airang.github.io/#issue-5", true, "", "신문 PDF 2쪽 확정본(270101_글이랑아이랑_제5호_수정본_v5.pdf) · 웹 뷰어(geulirang-airang.github.io)에 12/31 22:11 발행완료 (제5호 새해 첫 해는 어디에서 먼저 뜰까요?) · 카드뉴스 7장(새해첫해)·릴스 66.4초 완성(하루 리뉴얼 최종본)"]];

/* 게시물 시드 — 구 콘텐츠 보드 14건 그대로 이관 (게시대기 11 · 게시 완료 2 · 예비 1) */
var SEED_ITEMS = [["2", 1, "", "계정 소개", "", "계정 소개 피드 (고정)", "카드뉴스", "ready", "", "", "", "미정", "워킹맘 쌍둥이 엄마가 직접 아이들과 읽는 신문, 「글이랑 아이랑」 📰\n\n어린이신문도 구독하고 싶고 워크지도 해주고 싶지만, 현실적으로 매일 챙기기 쉽지 않잖아요.\n그래서 부담 없이 아이와 하루 5분, 한 장만 같이 읽을 수 있게 만들었어요.\n\n✔ 5~8세 문해력 읽기 본체 + 사고력 수학 퀴즈·이모지 영어 한마디 가볍게 찍먹\n✔ 눈으로 따라 읽는 카드뉴스와 또박또박 읽어주는 기사 릴스\n✔ 아빠도, 할머니도 5분만 함께 읽을 수 있는 쉬운 구성\n\n📄 실제 신문 PDF는 프로필 링크에서 바로 무료로 받아보실 수 있어요!\n📌 저장해 두고 아이와 한 장씩 꺼내 보세요.", "#글이랑아이랑 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #엄마표독서 #쌍둥이육아 #워킹맘육아 #무료워크지 #하루한장", ""], ["1", 2, "1", "제1호", "1-1", "제1호 · 슈퍼문 카드뉴스 (7장)", "카드뉴스", "ready", "", "", "", "미정", "12월 24일 밤, 올해 가장 큰 보름달이 떴어요 🌕\n\n달이 지구에 더 가까이 와서 크게 보인 '슈퍼문'이었어요.\n달 크기는 그대로, 가까워서 커 보인 거래요.\n같은 공도 눈앞에 있으면 커 보이는 것처럼요!\n\n오늘은 한 줄만 읽어도 괜찮아요. 이 한 장만 아이랑 보세요.\n👉 귤을 팔을 쭉 뻗어 들었을 때와 얼굴 가까이 댔을 때, 어느 쪽이 더 커 보이는지 해보세요.\n\n저장해 두고 천천히 꺼내 보세요 🌱\n아빠·할머니께도 보내 주세요 👨‍👩‍👧\n📄 PDF는 프로필 링크에서 바로 받아가세요!\n\n자료: 한국천문연구원 「2026년도 주목할 천문현상」", "#글이랑아이랑 #슈퍼문 #보름달 #유아문해력 #어린이신문 #5세한글 #6세한글 #7세한글 #책육아 #신문활용교육", ""], ["3", 3, "1", "제1호", "1-1", "제1호 · 슈퍼문 읽어주는 릴스 (66.6초)", "릴스", "posted", "2027-01-01", "08:35", "https://www.instagram.com/reel/DhoaB4pSpiP/", "미정", "12월 24일 밤, 올해 가장 큰 보름달이 떴어요 🌕\n바쁠 땐 아이에게 이 릴스를 틀어 주고, 한 줄씩 눈으로 따라 읽게 해 주세요!\n\n달이 왜 풍선처럼 커 보였는지, 차분한 목소리로 1분 만에 들려드려요.\n저장해 두고 잠들기 전에 꺼내 보세요 🌱\n\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n자료: 한국천문연구원 「2026년도 주목할 천문현상」", "#글이랑아이랑 #슈퍼문 #보름달 #읽어주는릴스 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", "보드에 저장된 초안 캡션 — 실제 게시할 때 쓴 최종 캡션과 다를 수 있어요."], ["5", 4, "", "계정 소개", "", "계정 홍보용 목업 릴스 (21.4초)", "릴스", "ready", "", "", "", "미정", "어린이신문도 워크지도 챙겨주고 싶은데, 매일 챙기기 쉽지 않죠 🥲\n\n그래서 워킹맘 쌍둥이 엄마가 직접 아이들과 읽는 5~8세 무료 어린이신문, 「글이랑 아이랑」을 만들었어요!\n\n✔ 눈으로 따라 읽는 카드뉴스\n✔ 바쁜 날엔 또박또박 읽어 주는 기사 릴스\n✔ 폰으로 바로 보고 집에서 A4 인쇄까지 한 번에!\n\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n📌 팔로우해 두시고 오늘부터 하루 5분만 같이 읽어봐요 🌱", "#글이랑아이랑 #어린이신문 #유아문해력 #5세 #6세 #7세 #8세 #초등문해력 #엄마표독서 #쌍둥이육아 #워킹맘육아 #무료워크지 #하루한장", ""], ["6", 5, "2", "제2호", "2-1", "제2호 · 두루미 카드뉴스 (7장)", "카드뉴스", "ready", "", "", "", "미정", "겨울 논에 누가 밥상을 차렸을까요? 🕊️\n\n머리에 빨간 점이 있는 겨울 철새 두루미가 텅 빈 논에서 찾아 먹는 ‘낙곡’ 이야기!\n왜 사람들이 철원 논에 옥수수와 쌀 600kg을 뿌렸는지, 아이랑 그림 넘기며 가볍게 읽어 보세요.\n\n저장해 두고 천천히 꺼내 보세요 🌱\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n\n자료: 뉴스탭 · 철원 두루미 먹이 지원", "#글이랑아이랑 #두루미 #겨울철새 #철원 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["7", 6, "2", "제2호", "2-1", "제2호 · 두루미 읽어주는 릴스 (57.0초)", "릴스", "ready", "", "", "", "미정", "겨울 논에 누가 밥상을 차렸을까요? 🕊️\n바쁠 땐 아이에게 이 릴스를 틀어 주고, 한 줄씩 눈으로 따라 읽게 해 주세요!\n\n머리에 빨간 점이 있는 두루미가 텅 빈 논에서 찾아 먹는 '낙곡' 이야기,\n차분한 목소리로 1분 만에 들려드려요.\n저장해 두고 잠들기 전에 꺼내 보세요 🌱\n\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n자료: 뉴스탭 · 철원 두루미 먹이 지원", "#글이랑아이랑 #두루미 #겨울철새 #철원 #읽어주는릴스 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["8", 7, "3", "제3호", "3-1", "제3호 · 수상한 도시의 이웃들 카드뉴스 (7장)", "카드뉴스", "ready", "", "", "", "미정", "어린이집 지붕에 누구 발자국이 있을까? 🐾\n\n고양이 도도와 모모를 따라 빌딩숲을 지나 습지까지!\n20분마다 낮과 밤이 바뀌는 경기북부어린이박물관 《수상한 도시의 이웃들》 전시 이야기를 아이랑 가볍게 읽어 보세요.\n\n저장해 두고 천천히 꺼내 보세요 🌱\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n\n자료: 경기북부어린이박물관 · 얼리어답터신문", "#글이랑아이랑 #수상한도시의이웃들 #경기북부어린이박물관 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["9", 8, "3", "제3호", "3-1", "제3호 · 수상한 도시의 이웃들 읽어주는 릴스 (58.9초)", "릴스", "ready", "", "", "", "미정", "어린이집 지붕에 누구 발자국이 있을까요? 🐾\n바쁠 땐 아이에게 이 릴스를 틀어 주고, 한 줄씩 눈으로 따라 읽게 해 주세요!\n\n파란 지붕에 콕콕 찍힌 고양이 발자국과 비둘기 흔적, 20분마다 낮이 됐다가 밤이 되는 《수상한 도시의 이웃들》 전시 이야기,\n차분한 목소리로 1분 만에 들려드려요.\n저장해 두고 잠들기 전에 꺼내 보세요 🌱\n\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n자료: 경기북부어린이박물관 · 얼리어답터신문", "#글이랑아이랑 #수상한도시의이웃들 #경기북부어린이박물관 #읽어주는릴스 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["10", 9, "4", "제4호", "4-1", "제4호 · 보신각 카드뉴스 (7장)", "카드뉴스", "ready", "", "", "", "미정", "2026년 마지막 밤, 보신각 종을 누가 울릴까요? 🔔\n\n열일곱 명의 시민 대표가 서른세 번의 제야의 종소리를 울리며 2027년을 맞이해요.\n보신각 바깥에 나타난 새해 상징 ‘붉은 양’ 이야기까지, 카드로 쉽게 읽어 보세요.\n\n저장해 두고 천천히 꺼내 보세요 🌱\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n\n자료: 서울특별시 · 뉴스1 · 경향신문", "#글이랑아이랑 #제야의종 #보신각 #2027년 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["11", 10, "4", "제4호", "4-1", "제4호 · 보신각 읽어주는 릴스 (59.6초)", "릴스", "ready", "", "", "", "미정", "12월 31일 밤, 보신각 종은 몇 번 울릴까요? 🔔\n바쁠 땐 아이에게 이 릴스를 틀어 주고, 한 줄씩 눈으로 따라 읽게 해 주세요!\n\n새해를 여는 밤 11시 15분 보신각 타종 행사와 열일곱 명의 시민 대표, 서른세 번 울리는 종소리 이야기,\n차분한 목소리로 1분 만에 들려드려요.\n저장해 두고 새해 전날 아이와 함께 들어 보세요 🌱\n\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n자료: 서울특별시 · 경향신문", "#글이랑아이랑 #보신각 #제야의종 #읽어주는릴스 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["12", 11, "5", "제5호", "5-1", "제5호 · 새해첫해 카드뉴스 (7장)", "카드뉴스", "ready", "", "", "", "미정", "새해 첫 해는 어디에서 먼저 뜰까요? 🌅\n\n1월 1일, 우리나라에서 새해 첫 해가 가장 먼저 뜨는 곳은 독도예요. 오전 7시 26분이지요.\n울산 간절곶 7시 31분, 부산 7시 32분, 서울 7시 47분, 인천 7시 48분에 해가 떠요.\n독도와 인천은 딱 22분 차이! 이 시각은 모두 바다 표면과 같은 높이에서 계산한 값이에요.\n\n저장해 두고 천천히 꺼내 보세요 🌱\n아빠·할머니께도 보내 주세요 👨‍👩‍👧\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n\n자료: 한국천문연구원 · 조선비즈(2026. 12. 28.)", "#글이랑아이랑 #새해 #일출 #해돋이 #독도 #간절곶 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["13", 12, "5", "제5호", "5-1", "제5호 · 새해첫해 읽어주는 릴스 (66.4초)", "릴스", "ready", "", "", "", "미정", "새해 첫 해는 어디에서 먼저 뜰까요? 🌅\n바쁠 땐 아이에게 이 릴스를 틀어 주고, 한 줄씩 눈으로 따라 읽게 해 주세요!\n\n독도 7시 26분부터 인천 7시 48분까지, 2027년 새해 첫 일출 시각을 차분한 목소리로 들려드려요.\n저장해 두고 새해 아침에 아이와 함께 들어 보세요 🌱\n\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n자료: 한국천문연구원 · 조선비즈(2026. 12. 28.)", "#글이랑아이랑 #새해 #일출 #해돋이 #독도 #읽어주는릴스 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #초등문해력 #책육아", ""], ["14", 13, "", "계정 소개", "", "계정 소개 · 읽어주는 소개 릴스 (38.5초)", "릴스", "posted", "2027-01-01", "15:34", "https://www.instagram.com/reel/DhpKqZTyUpy/", "미정", "하루 5분, 워킹맘 쌍둥이 엄마가 만든 무료 어린이신문 📰\n다섯 살부터 여덟 살까지, 아이와 하루 5분 한 장이면 충분해요!\n\n✔ 눈으로 넘기는 카드뉴스\n✔ 귀에 쏙쏙 들어오는 기사 낭독 릴스\n✔ 폰으로 보거나 A4로 인쇄하는 놀이판\n✔ 신문과 놀이판은 프로필 링크에서 무료 PDF로!\n\n📰 더 많은 기사와 놀이판은 프로필 링크에서 무료로 보고 바로 인쇄할 수 있어요!\n📌 저장해 두고 오늘부터 아이와 한 장씩 꺼내 보세요 🌱", "#글이랑아이랑 #어린이신문 #유아문해력 #5세 #6세 #7세 #8세 #초등문해력 #무료신문 #하루한장 #쌍둥이육아 #워킹맘육아", "보드에 저장된 초안 캡션 — 실제 게시할 때 쓴 최종 캡션과 다를 수 있어요."], ["4", "", "1", "제1호", "1-2", "제1호 · 자선냄비 카드뉴스 (7장)", "카드뉴스", "reserve", "", "", "", "미정", "겨울 거리에서 들리는 종소리 🔔\n빨간 냄비 속 작은 동전이 모여 누군가의 따뜻한 밥과 이불이 돼요.\n\n티끌 모아 태산처럼, 오늘 아이와 나눔 이야기 한 줄 읽어 보세요.\n📄 PDF는 프로필 링크에서 바로 받아가세요!", "#글이랑아이랑 #자선냄비 #티끌모아태산 #유아문해력 #어린이신문 #5세 #6세 #7세 #8세 #책육아", ""]];
