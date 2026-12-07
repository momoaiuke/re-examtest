/**
 * ============================================================================
 * 📁 code.gs — 通用型跨科目線上測驗與補考系統後端 (Google Apps Script)
 * ============================================================================
 * 免填試算表 ID！自動綁定「目前這份 Google 試算表」（適合建立公版 /copy 副本推廣給全校同事）
 *
 * 【特色】
 * 1. 自動初始化：首次呼叫時自動建立「系統設定」、「題庫」、「成績登錄」三個分頁，
 *    並自動寫入已解析好的考卷題庫與 AI 初擬答案，無需手動執行初始化。
 * 2. 方案 B 安全架構：題庫與正確答案皆存放於 Google Sheet，後端抽題並於後端批改計分，
 *    前台無法偷看答案；老師在試算表修改題目或答案後，公開網頁立即生效。
 * 3. 不限科目擴充：在「題庫」分頁新增任何科目列（如健康、台文、手語），網頁自動出現科目選單。
 * 4. 重考防呆不覆寫：同科目、同班級、同座號重複作答時，先回傳提醒確認，
 *    確認後直接插入在該生紀錄的下一列並標示「⚠️修改分數」。
 * 5. 教師管理後台 (預設密碼 5466)：支援即時排名、隨機代碼保護、完整 CRUD 成績管理。
 *
 * 【部署方式】
 * 1. 在 Google Sheet 點選「擴充功能 → Apps Script」，將本檔案完整貼入 code.gs 並儲存。
 * 2. 點選右上角「部署 → 新增部署作業 → 類型選『網頁應用程式』」。
 * 3. 執行身分：「我」；誰可以存取：「所有人」。
 * 4. 部署後複製「網頁應用程式網址 (https://script.google.com/macros/s/.../exec)」，
 *    貼到 index.html 最上方的 GAS_WEB_APP_URL 即可！
 * ============================================================================
 */

const SPREADSHEET_ID = ''; // 留空 = 自動使用目前綁定的試算表（免找暗碼 ID！）
const MAKER_PAGE_URL = 'https://momoaiuke.github.io/re-examtest/maker.html';

const SHEET_NAMES = {
  SETTINGS: '系統設定',
  QUESTIONS: '題庫',
  SCORES: '成績登錄'
};

const DEFAULT_SETTINGS = [
  ['設定項目', '設定值', '說明'],
  ['教師自助建立中心', MAKER_PAGE_URL, '點此開啟網頁：複製標準 12 欄 AI 提示詞、產生專屬測驗網址與 QR Code'],
  ['測驗標題', '期末補考線上測驗系統', '顯示於網頁首頁與瀏覽器分頁的主標題'],
  ['副標題', '系統將由題庫隨機抽題並打亂選項，每次作答題目皆不相同', '首頁簡介文字'],
  ['命題教師', '教學團隊', '顯示於首頁的命題／設計者名稱'],
  ['每次抽題數', 20, '每次測驗從所選科目隨機抽取的題數（預設 20 題，每題 5 分，滿分 100 分）'],
  ['及格分數', 60, '達此分數（含）即判定為及格'],
  ['選項隨機洗牌', 'TRUE', 'TRUE：打亂 A/B/C/D 選項順序；FALSE：維持試算表原順序'],
  ['交卷顯示詳解', 'TRUE', 'TRUE：交卷後顯示逐題對錯與詳解；FALSE：僅顯示總分'],
  ['管理員密碼', '5466', '前台開啟「教師管理／即時排名」之密碼']
];

const QUESTION_HEADERS = [
  '題號', '科目', '單元', '題目', '選項A', '選項B', '選項C', '選項D', '正確答案', '詳解', '啟用', '核對狀態'
];

const SCORE_HEADERS = [
  '記錄ID', '提交時間', '科目', '班級', '座號', '姓名', '隨機代碼', '答對題數', '總題數', '分數', '是否及格', '備註', '作答明細'
];

/**
 * 預載題庫：由 AI 依老師上傳之考卷自動解析（略過題組與含圖片題目）
 * 老師可在 Google Sheet「題庫」分頁直接核對、修改答案或新增其他科目。
 */
const INITIAL_QUESTIONS = [
  ['EX001', '範例科目(可覆蓋)', '範例單元', '這是格式範例列：請將 AI 轉出的 12 欄題目直接從 A2 覆蓋貼上！', '選項A文字', '選項B文字', '選項C文字', '選項D文字', 'A', '正確答案欄請填單一大寫字母 A、B、C 或 D。', true, '範例列(可刪除)']
];

/* ============================================================================
 * HTTP 入口點 (給 GitHub Pages 公開網頁透過 fetch 呼叫)
 * ============================================================================ */

function doGet(e) {
  try {
    ensureSheetsInitialized_();
    const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : 'ping';

    if (action === 'getInit') {
      return jsonResponse_(handleGetInit_());
    }

    return jsonResponse_({
      ok: true,
      message: 'GAS 測驗系統後端運作正常！已自動檢查並初始化 Google Sheet 分頁（系統設定、題庫、成績登錄）。',
      spreadsheetId: getSpreadsheet_().getId(),
      timestamp: formatNow_()
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    ensureSheetsInitialized_();
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(raw);
    const action = String(payload.action || '');

    switch (action) {
      case 'getInit':
        return jsonResponse_(handleGetInit_());
      case 'startQuiz':
        return jsonResponse_(handleStartQuiz_(payload));
      case 'submitQuiz':
        return jsonResponse_(handleSubmitQuiz_(payload));
      case 'adminList':
        return jsonResponse_(handleAdminList_(payload));
      case 'adminCreate':
        return jsonResponse_(handleAdminCreate_(payload));
      case 'adminUpdate':
        return jsonResponse_(handleAdminUpdate_(payload));
      case 'adminDelete':
        return jsonResponse_(handleAdminDelete_(payload));
      case 'adminUpdateSettings':
        return jsonResponse_(handleAdminUpdateSettings_(payload));
      default:
        return jsonResponse_({ ok: false, error: '未知的操作指令：' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================================
 * 自動初始化機制（免手動按執行）
 * ============================================================================ */

function getSpreadsheet_() {
  if (SPREADSHEET_ID && String(SPREADSHEET_ID).trim()) {
    return SpreadsheetApp.openById(String(SPREADSHEET_ID).trim());
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('找不到綁定的試算表，請確認此程式是從 Google 試算表的「擴充功能 → Apps Script」開啟。');
  }
  return active;
}

/**
 * 打開試算表時自動出現「📚 補考系統工具」選單，方便老師一鍵初始化與檢查題庫格式
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('📚 補考系統工具')
    .addItem('🌐 開啟「教師自助建立中心」（複製提示詞／產生網址）', 'menuOpenMakerPage')
    .addSeparator()
    .addItem('🚀 一鍵初始化分頁（系統設定／題庫／成績登錄）', 'menuInitSheets')
    .addItem('🧹 檢查題庫格式是否正確', 'menuValidateQuestions')
    .addToUi();
}

function menuOpenMakerPage() {
  const html = HtmlService.createHtmlOutput(
    '<div style="font-family:Microsoft JhengHei,sans-serif; padding:12px; line-height:1.7;">' +
    '<p style="margin-top:0;">請點擊下方按鈕前往<strong>教師自助建立中心</strong>，即可一鍵複製「標準 12 欄 AI 題庫提示詞」，並於部署後產生專屬學生測驗網址與 QR Code：</p>' +
    '<p style="text-align:center; margin:18px 0;">' +
    '<a href="' + MAKER_PAGE_URL + '" target="_blank" rel="noopener" ' +
    'style="display:inline-block; background:#2563eb; color:#fff; text-decoration:none; font-weight:bold; padding:10px 22px; border-radius:8px;">' +
    '🚀 開啟教師自助建立中心</a></p>' +
    '<p style="font-size:12px; color:#64748b; word-break:break-all;">網址：' + MAKER_PAGE_URL + '</p>' +
    '</div>'
  ).setWidth(420).setHeight(210);
  SpreadsheetApp.getUi().showModalDialog(html, '🎓 教師線上題庫測驗自助建立中心');
}

function menuInitSheets() {
  ensureSheetsInitialized_();
  SpreadsheetApp.getUi().alert('✅ 初始化完成！\n\n已確認「系統設定」、「題庫」、「成績登錄」三個分頁皆已就緒。\n\n接下來請：\n1. 將 AI 轉好的 12 欄題目貼入「題庫」分頁（從 A2 開始）。\n2. 點選「擴充功能 → Apps Script → 部署 → 新增部署作業 → 網頁應用程式（存取權選：所有人）」。\n3. 複製 /exec 網址貼到「教師專屬網址產生器」即可開考！');
}

function menuValidateQuestions() {
  ensureSheetsInitialized_();
  const sheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.QUESTIONS);
  const values = sheet.getDataRange().getValues();
  const issues = [];
  const subjectCounts = {};
  let activeCount = 0;

  for (let i = 1; i < values.length; i++) {
    const rowNum = i + 1;
    const r = values[i];
    const hasAny = r.some(function (cell) { return String(cell || '').trim() !== ''; });
    if (!hasAny) continue;

    const id = String(r[0] || '').trim();
    const subject = String(r[1] || '').trim();
    const question = String(r[3] || '').trim();
    const optA = String(r[4] || '').trim();
    const optB = String(r[5] || '').trim();
    const optC = String(r[6] || '').trim();
    const optD = String(r[7] || '').trim();
    const ans = String(r[8] || '').trim().toUpperCase();
    const enabledRaw = r[10];
    const enabled = (enabledRaw === true) || (String(enabledRaw).trim().toUpperCase() === 'TRUE') || (String(enabledRaw).trim() === '1');

    if (!id) issues.push('第 ' + rowNum + ' 列：缺少「題號」(A欄)');
    if (!subject) issues.push('第 ' + rowNum + ' 列：缺少「科目」(B欄)');
    if (!question) issues.push('第 ' + rowNum + ' 列：缺少「題目」(D欄)');
    if (!optA || !optB || !optC || !optD) issues.push('第 ' + rowNum + ' 列：選項 A～D 有空白(E~H欄)');
    if (!['A', 'B', 'C', 'D'].includes(ans)) issues.push('第 ' + rowNum + ' 列：「正確答案」(I欄) 必須是 A/B/C/D，目前為「' + r[8] + '」');

    if (id && subject && question && optA && optB && optC && optD && ['A', 'B', 'C', 'D'].includes(ans) && enabled) {
      activeCount++;
      subjectCounts[subject] = (subjectCounts[subject] || 0) + 1;
    }
  }

  const summaryLines = Object.keys(subjectCounts).map(function (k) {
    return '・' + k + '：' + subjectCounts[k] + ' 題';
  });

  if (issues.length === 0) {
    SpreadsheetApp.getUi().alert(
      '✅ 題庫格式完全正確！\n\n目前啟用中的有效題目共 ' + activeCount + ' 題：\n' +
      (summaryLines.length ? summaryLines.join('\n') : '（目前尚無啟用題目）') +
      '\n\n您可以放心部署並讓學生開始測驗！'
    );
  } else {
    SpreadsheetApp.getUi().alert(
      '⚠️ 發現 ' + issues.length + ' 處格式問題（有效題目目前 ' + activeCount + ' 題）：\n\n' +
      issues.slice(0, 12).join('\n') +
      (issues.length > 12 ? '\n...（僅顯示前 12 筆）' : '') +
      '\n\n請修正後再執行一次檢查。'
    );
  }
}

function ensureSheetsInitialized_() {
  const ss = getSpreadsheet_();

  // 1. 系統設定
  let settingsSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  if (!settingsSheet) {
    settingsSheet = ss.insertSheet(SHEET_NAMES.SETTINGS);
  }
  if (settingsSheet.getLastRow() === 0) {
    settingsSheet.getRange(1, 1, DEFAULT_SETTINGS.length, 3).setValues(DEFAULT_SETTINGS);
    styleHeaderRow_(settingsSheet, 3, '#1e3a5f');
    settingsSheet.setColumnWidth(1, 160);
    settingsSheet.setColumnWidth(2, 340);
    settingsSheet.setColumnWidth(3, 420);
  }

  // 2. 題庫
  let qSheet = ss.getSheetByName(SHEET_NAMES.QUESTIONS);
  if (!qSheet) {
    qSheet = ss.insertSheet(SHEET_NAMES.QUESTIONS);
  }
  if (qSheet.getLastRow() === 0) {
    qSheet.getRange(1, 1, 1, QUESTION_HEADERS.length).setValues([QUESTION_HEADERS]);
    if (INITIAL_QUESTIONS.length > 0) {
      qSheet.getRange(2, 1, INITIAL_QUESTIONS.length, QUESTION_HEADERS.length).setValues(INITIAL_QUESTIONS);
      // 標示「核對狀態」為淡黃色，方便老師核對
      qSheet.getRange(2, 12, INITIAL_QUESTIONS.length, 1).setBackground('#FFF8DC');
      // 設定啟用欄為核取方塊
      qSheet.getRange(2, 11, INITIAL_QUESTIONS.length, 1).insertCheckboxes();
    }
    styleHeaderRow_(qSheet, QUESTION_HEADERS.length, '#0f5132');
    qSheet.setColumnWidth(1, 90);
    qSheet.setColumnWidth(2, 150);
    qSheet.setColumnWidth(3, 140);
    qSheet.setColumnWidth(4, 380);
    qSheet.setColumnWidth(5, 180);
    qSheet.setColumnWidth(6, 180);
    qSheet.setColumnWidth(7, 180);
    qSheet.setColumnWidth(8, 180);
    qSheet.setColumnWidth(9, 85);
    qSheet.setColumnWidth(10, 320);
    qSheet.setColumnWidth(11, 65);
    qSheet.setColumnWidth(12, 130);
    qSheet.getRange(2, 1, Math.max(1, INITIAL_QUESTIONS.length), QUESTION_HEADERS.length).setWrap(true);
  }

  // 3. 成績登錄
  let scoreSheet = ss.getSheetByName(SHEET_NAMES.SCORES);
  if (!scoreSheet) {
    scoreSheet = ss.insertSheet(SHEET_NAMES.SCORES);
  }
  if (scoreSheet.getLastRow() === 0) {
    scoreSheet.getRange(1, 1, 1, SCORE_HEADERS.length).setValues([SCORE_HEADERS]);
    styleHeaderRow_(scoreSheet, SCORE_HEADERS.length, '#3b2f63');
    scoreSheet.setColumnWidth(1, 130);
    scoreSheet.setColumnWidth(2, 165);
    scoreSheet.setColumnWidth(3, 150);
    scoreSheet.setColumnWidth(4, 90);
    scoreSheet.setColumnWidth(5, 70);
    scoreSheet.setColumnWidth(6, 100);
    scoreSheet.setColumnWidth(7, 100);
    scoreSheet.setColumnWidth(8, 85);
    scoreSheet.setColumnWidth(9, 75);
    scoreSheet.setColumnWidth(10, 75);
    scoreSheet.setColumnWidth(11, 85);
    scoreSheet.setColumnWidth(12, 130);
    scoreSheet.setColumnWidth(13, 300);
  }
}

function styleHeaderRow_(sheet, colCount, bgHex) {
  const headerRange = sheet.getRange(1, 1, 1, colCount);
  headerRange
    .setBackground(bgHex)
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 32);
  sheet.setFrozenRows(1);
}

/* ============================================================================
 * 讀取設定與題庫工具函式
 * ============================================================================ */

function getSettings_() {
  const sheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.SETTINGS);
  const values = sheet.getDataRange().getValues();
  const map = {};
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || '').trim();
    if (key) map[key] = values[i][1];
  }
  return {
    title: String(map['測驗標題'] || '期末補考線上測驗系統'),
    subtitle: String(map['副標題'] || '系統將由題庫隨機抽題'),
    designer: String(map['命題教師'] || '教學團隊'),
    drawCount: Math.max(1, parseInt(map['每次抽題數'], 10) || 20),
    passScore: Math.max(0, Math.min(100, parseInt(map['及格分數'], 10) || 60)),
    shuffleOptions: String(map['選項隨機洗牌'] === undefined ? 'TRUE' : map['選項隨機洗牌']).toUpperCase() !== 'FALSE',
    showExplanation: String(map['交卷顯示詳解'] === undefined ? 'TRUE' : map['交卷顯示詳解']).toUpperCase() !== 'FALSE',
    adminPassword: String(map['管理員密碼'] || '5466').trim()
  };
}

function getAllEnabledQuestions_(subjectFilter) {
  const sheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.QUESTIONS);
  const values = sheet.getDataRange().getValues();
  const list = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const id = String(row[0] || '').trim();
    const subject = String(row[1] || '').trim();
    const unit = String(row[2] || '').trim();
    const question = String(row[3] || '').trim();
    const optA = String(row[4] || '').trim();
    const optB = String(row[5] || '').trim();
    const optC = String(row[6] || '').trim();
    const optD = String(row[7] || '').trim();
    const answer = String(row[8] || '').trim().toUpperCase();
    const explanation = String(row[9] || '').trim();
    const enabledRaw = row[10];
    const enabled = (enabledRaw === true) || (String(enabledRaw).trim().toUpperCase() === 'TRUE') || (String(enabledRaw).trim() === '1');

    if (!id || !question || !enabled) continue;
    if (!['A', 'B', 'C', 'D'].includes(answer)) continue;
    if (subjectFilter && subject !== subjectFilter) continue;

    list.push({
      id: id,
      subject: subject || '未分類科目',
      unit: unit || '一般',
      question: question,
      options: { A: optA, B: optB, C: optC, D: optD },
      answer: answer,
      explanation: explanation
    });
  }
  return list;
}

function getSubjectsSummary_() {
  const all = getAllEnabledQuestions_(null);
  const map = {};
  all.forEach(function (q) {
    if (!map[q.subject]) {
      map[q.subject] = { name: q.subject, count: 0, units: {} };
    }
    map[q.subject].count++;
    map[q.subject].units[q.unit] = true;
  });
  return Object.keys(map).map(function (name) {
    return {
      name: name,
      count: map[name].count,
      units: Object.keys(map[name].units)
    };
  });
}

function shuffleArray_(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function normalizeKey_(v) {
  return String(v === undefined || v === null ? '' : v).trim();
}

function formatNow_() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
}

function generateRecordId_() {
  const ts = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyMMddHHmmss');
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return 'REC-' + ts + '-' + rnd;
}

function generateRandomCode_() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const a = letters.charAt(Math.floor(Math.random() * letters.length));
  const b = letters.charAt(Math.floor(Math.random() * letters.length));
  const num = Math.floor(1000 + Math.random() * 9000);
  return a + b + '-' + num;
}

/* ============================================================================
 * 前台核心功能：初始化 / 隨機抽題 / 後端批改與寫入成績
 * ============================================================================ */

function handleGetInit_() {
  const settings = getSettings_();
  const subjects = getSubjectsSummary_();
  return {
    ok: true,
    config: {
      title: settings.title,
      subtitle: settings.subtitle,
      designer: settings.designer,
      drawCount: settings.drawCount,
      passScore: settings.passScore,
      shuffleOptions: settings.shuffleOptions,
      showExplanation: settings.showExplanation
    },
    subjects: subjects
  };
}

function findExistingStudentRecords_(scoreSheet, subject, className, seatNo) {
  const values = scoreSheet.getDataRange().getValues();
  const targetSub = normalizeKey_(subject);
  const targetCls = normalizeKey_(className);
  const targetSeat = normalizeKey_(seatNo);

  let lastRowIndex = -1;
  let count = 0;
  let lastScore = null;
  let lastTime = '';
  let existingCode = '';

  for (let i = 1; i < values.length; i++) {
    const rowSub = normalizeKey_(values[i][2]);
    const rowCls = normalizeKey_(values[i][3]);
    const rowSeat = normalizeKey_(values[i][4]);
    if (rowSub === targetSub && rowCls === targetCls && rowSeat === targetSeat) {
      count++;
      lastRowIndex = i + 1; // 1-based sheet row
      lastScore = values[i][9];
      lastTime = String(values[i][1] || '');
      if (values[i][6]) existingCode = String(values[i][6]);
    }
  }
  return {
    exists: count > 0,
    count: count,
    lastRowIndex: lastRowIndex,
    lastScore: lastScore,
    lastTime: lastTime,
    existingCode: existingCode
  };
}

function handleStartQuiz_(payload) {
  const subject = normalizeKey_(payload.subject);
  const className = normalizeKey_(payload.className);
  const seatNo = normalizeKey_(payload.seatNo);
  const studentName = normalizeKey_(payload.studentName);

  if (!subject || !className || !seatNo || !studentName) {
    return { ok: false, error: '請完整填寫科目、班級、座號與姓名。' };
  }

  const settings = getSettings_();
  const pool = getAllEnabledQuestions_(subject);
  if (pool.length === 0) {
    return { ok: false, error: '目前「' + subject + '」沒有可用的啟用題目，請檢查 Google Sheet 題庫分頁。' };
  }

  const drawCount = Math.min(settings.drawCount, pool.length);
  const picked = shuffleArray_(pool).slice(0, drawCount);

  // 僅回傳題目與選項（絕對不回傳正確答案與詳解，防止從瀏覽器偷看答案）
  const clientQuestions = picked.map(function (q, idx) {
    const optionEntries = ['A', 'B', 'C', 'D'].map(function (k) {
      return { origKey: k, text: q.options[k] };
    });
    const finalOptions = settings.shuffleOptions ? shuffleArray_(optionEntries) : optionEntries;

    return {
      no: idx + 1,
      id: q.id,
      unit: q.unit,
      question: q.question,
      options: finalOptions
    };
  });

  const scoreSheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.SCORES);
  const existing = findExistingStudentRecords_(scoreSheet, subject, className, seatNo);

  return {
    ok: true,
    subject: subject,
    totalQuestions: clientQuestions.length,
    passScore: settings.passScore,
    questions: clientQuestions,
    existingRecord: {
      exists: existing.exists,
      count: existing.count,
      lastScore: existing.lastScore,
      lastTime: existing.lastTime
    }
  };
}

function handleSubmitQuiz_(payload) {
  const subject = normalizeKey_(payload.subject);
  const className = normalizeKey_(payload.className);
  const seatNo = normalizeKey_(payload.seatNo);
  const studentName = normalizeKey_(payload.studentName);
  const answers = Array.isArray(payload.answers) ? payload.answers : [];
  const confirmModify = Boolean(payload.confirmModify);

  if (!subject || !className || !seatNo || !studentName || answers.length === 0) {
    return { ok: false, error: '提交資料不完整，請重新確認作答內容。' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const settings = getSettings_();
    const ss = getSpreadsheet_();
    const scoreSheet = ss.getSheetByName(SHEET_NAMES.SCORES);
    const existing = findExistingStudentRecords_(scoreSheet, subject, className, seatNo);

    // 同座號重複測驗防呆確認
    if (existing.exists && !confirmModify) {
      return {
        ok: true,
        needConfirm: true,
        message: '您已經有成績，請確認是否修改您的成績',
        existingScore: existing.lastScore,
        existingTime: existing.lastTime
      };
    }

    // 讀取最新題庫進行後端批改
    const questionPool = getAllEnabledQuestions_(subject);
    const qMap = {};
    questionPool.forEach(function (q) { qMap[q.id] = q; });

    let correctCount = 0;
    const review = [];
    const detailSummary = [];

    answers.forEach(function (item, idx) {
      const q = qMap[String(item.id || '').trim()];
      if (!q) return;

      const selectedOrigKey = String(item.selectedOrigKey || '').trim().toUpperCase();
      const isCorrect = (selectedOrigKey === q.answer);
      if (isCorrect) correctCount++;

      detailSummary.push(q.id + ':' + (selectedOrigKey || '-') + (isCorrect ? '✓' : '✗(' + q.answer + ')'));

      review.push({
        no: idx + 1,
        id: q.id,
        unit: q.unit,
        question: q.question,
        selectedOrigKey: selectedOrigKey,
        selectedText: selectedOrigKey && q.options[selectedOrigKey] ? q.options[selectedOrigKey] : '（未作答）',
        correctOrigKey: q.answer,
        correctText: q.options[q.answer],
        isCorrect: isCorrect,
        explanation: q.explanation
      });
    });

    const totalQuestions = review.length || answers.length;
    const score = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
    const passed = score >= settings.passScore;
    const recordId = generateRecordId_();
    const nowStr = formatNow_();
    const randomCode = existing.existingCode || generateRandomCode_();
    const isModified = existing.exists;
    const note = isModified ? '⚠️修改分數' : '初次作答';

    const rowData = [
      recordId,
      nowStr,
      subject,
      className,
      seatNo,
      studentName,
      randomCode,
      correctCount,
      totalQuestions,
      score,
      passed ? '及格' : '未及格',
      note,
      detailSummary.join(' | ')
    ];

    let writtenRow = 0;
    if (isModified && existing.lastRowIndex > 0) {
      // 不覆寫原紀錄，直接插入於同座號測驗者下一列並標示「⚠️修改分數」
      scoreSheet.insertRowAfter(existing.lastRowIndex);
      writtenRow = existing.lastRowIndex + 1;
      scoreSheet.getRange(writtenRow, 1, 1, rowData.length).setValues([rowData]);
      scoreSheet.getRange(writtenRow, 12).setBackground('#FFF3CD').setFontWeight('bold');
    } else {
      scoreSheet.appendRow(rowData);
      writtenRow = scoreSheet.getLastRow();
    }

    // 及格/未及格視覺標示
    scoreSheet.getRange(writtenRow, 11)
      .setBackground(passed ? '#D1E7DD' : '#F8D7DA')
      .setFontColor(passed ? '#0F5132' : '#842029')
      .setFontWeight('bold');

    return {
      ok: true,
      needConfirm: false,
      recordId: recordId,
      submittedAt: nowStr,
      randomCode: randomCode,
      correctCount: correctCount,
      totalQuestions: totalQuestions,
      score: score,
      passed: passed,
      passScore: settings.passScore,
      isModified: isModified,
      note: note,
      review: settings.showExplanation ? review : null
    };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * 教師管理模式（密碼驗證 + 排名 + 完整 CRUD）
 * ============================================================================ */

function assertAdmin_(payload) {
  const settings = getSettings_();
  const pwd = String(payload.password || '').trim();
  if (!pwd || pwd !== settings.adminPassword) {
    throw new Error('管理密碼錯誤，無法存取教師後台。');
  }
  return settings;
}

function handleAdminList_(payload) {
  const settings = assertAdmin_(payload);
  const scoreSheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.SCORES);
  const values = scoreSheet.getDataRange().getValues();
  const records = [];

  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!r[0] && !r[5]) continue;
    records.push({
      rowNumber: i + 1,
      recordId: String(r[0] || ''),
      submittedAt: String(r[1] || ''),
      subject: String(r[2] || ''),
      className: String(r[3] || ''),
      seatNo: String(r[4] || ''),
      studentName: String(r[5] || ''),
      randomCode: String(r[6] || ''),
      correctCount: Number(r[7] || 0),
      totalQuestions: Number(r[8] || 0),
      score: Number(r[9] || 0),
      passStatus: String(r[10] || ''),
      note: String(r[11] || ''),
      detail: String(r[12] || '')
    });
  }

  // 依分數由高至低排名（同分依提交時間先後）
  const ranked = records.slice().sort(function (a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return a.submittedAt.localeCompare(b.submittedAt);
  });

  let currentRank = 0;
  let prevScore = null;
  ranked.forEach(function (rec, idx) {
    if (rec.score !== prevScore) {
      currentRank = idx + 1;
      prevScore = rec.score;
    }
    rec.rank = currentRank;
  });

  const totalCount = ranked.length;
  const passCount = ranked.filter(function (r) { return r.score >= settings.passScore; }).length;
  const avgScore = totalCount > 0
    ? Math.round((ranked.reduce(function (s, r) { return s + r.score; }, 0) / totalCount) * 10) / 10
    : 0;
  const maxScore = totalCount > 0 ? ranked[0].score : 0;

  return {
    ok: true,
    records: ranked,
    stats: {
      totalCount: totalCount,
      passCount: passCount,
      passRate: totalCount > 0 ? Math.round((passCount / totalCount) * 100) : 0,
      avgScore: avgScore,
      maxScore: maxScore
    },
    subjects: getSubjectsSummary_(),
    settings: {
      title: settings.title,
      subtitle: settings.subtitle,
      designer: settings.designer,
      drawCount: settings.drawCount,
      passScore: settings.passScore,
      shuffleOptions: settings.shuffleOptions,
      showExplanation: settings.showExplanation
    }
  };
}

function handleAdminCreate_(payload) {
  const settings = assertAdmin_(payload);
  const data = payload.record || {};
  const subject = normalizeKey_(data.subject) || '未分類科目';
  const className = normalizeKey_(data.className);
  const seatNo = normalizeKey_(data.seatNo);
  const studentName = normalizeKey_(data.studentName);
  const score = Math.max(0, Math.min(100, Number(data.score || 0)));
  const totalQuestions = Math.max(1, Number(data.totalQuestions || settings.drawCount));
  const correctCount = Math.round((score / 100) * totalQuestions);
  const note = normalizeKey_(data.note) || '教師手動新增';

  if (!className || !seatNo || !studentName) {
    return { ok: false, error: '新增紀錄需填寫班級、座號與姓名。' };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const scoreSheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.SCORES);
    const passed = score >= settings.passScore;
    const recordId = generateRecordId_();
    const randomCode = generateRandomCode_();

    scoreSheet.appendRow([
      recordId,
      formatNow_(),
      subject,
      className,
      seatNo,
      studentName,
      randomCode,
      correctCount,
      totalQuestions,
      score,
      passed ? '及格' : '未及格',
      note,
      '手動登錄'
    ]);
    const writtenRow = scoreSheet.getLastRow();
    scoreSheet.getRange(writtenRow, 11)
      .setBackground(passed ? '#D1E7DD' : '#F8D7DA')
      .setFontColor(passed ? '#0F5132' : '#842029')
      .setFontWeight('bold');

    return { ok: true, recordId: recordId };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminUpdate_(payload) {
  const settings = assertAdmin_(payload);
  const data = payload.record || {};
  const recordId = normalizeKey_(data.recordId);
  if (!recordId) return { ok: false, error: '缺少記錄ID。' };

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const scoreSheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.SCORES);
    const values = scoreSheet.getDataRange().getValues();
    let targetRow = -1;
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][0]).trim() === recordId) {
        targetRow = i + 1;
        break;
      }
    }
    if (targetRow === -1) return { ok: false, error: '找不到該筆成績紀錄。' };

    const row = values[targetRow - 1];
    const newSubject = data.subject !== undefined ? normalizeKey_(data.subject) : row[2];
    const newClass = data.className !== undefined ? normalizeKey_(data.className) : row[3];
    const newSeat = data.seatNo !== undefined ? normalizeKey_(data.seatNo) : row[4];
    const newName = data.studentName !== undefined ? normalizeKey_(data.studentName) : row[5];
    const newScore = data.score !== undefined ? Math.max(0, Math.min(100, Number(data.score))) : Number(row[9]);
    const totalQ = Number(row[8]) || settings.drawCount;
    const newCorrect = Math.round((newScore / 100) * totalQ);
    const passed = newScore >= settings.passScore;
    const newNote = data.note !== undefined ? normalizeKey_(data.note) : row[11];

    scoreSheet.getRange(targetRow, 3, 1, 10).setValues([[
      newSubject,
      newClass,
      newSeat,
      newName,
      row[6],
      newCorrect,
      totalQ,
      newScore,
      passed ? '及格' : '未及格',
      newNote
    ]]);
    scoreSheet.getRange(targetRow, 11)
      .setBackground(passed ? '#D1E7DD' : '#F8D7DA')
      .setFontColor(passed ? '#0F5132' : '#842029')
      .setFontWeight('bold');

    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminDelete_(payload) {
  assertAdmin_(payload);
  const recordId = normalizeKey_(payload.recordId);
  if (!recordId) return { ok: false, error: '缺少記錄ID。' };

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const scoreSheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.SCORES);
    const values = scoreSheet.getDataRange().getValues();
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][0]).trim() === recordId) {
        scoreSheet.deleteRow(i + 1);
        return { ok: true };
      }
    }
    return { ok: false, error: '找不到該筆成績紀錄。' };
  } finally {
    lock.releaseLock();
  }
}

function handleAdminUpdateSettings_(payload) {
  assertAdmin_(payload);
  const updates = payload.settings || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sheet = getSpreadsheet_().getSheetByName(SHEET_NAMES.SETTINGS);
    const values = sheet.getDataRange().getValues();
    const mapping = {
      title: '測驗標題',
      subtitle: '副標題',
      designer: '命題教師',
      drawCount: '每次抽題數',
      passScore: '及格分數',
      shuffleOptions: '選項隨機洗牌',
      showExplanation: '交卷顯示詳解'
    };

    Object.keys(mapping).forEach(function (field) {
      if (updates[field] === undefined) return;
      const keyName = mapping[field];
      let val = updates[field];
      if (typeof val === 'boolean') val = val ? 'TRUE' : 'FALSE';
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][0]).trim() === keyName) {
          sheet.getRange(i + 1, 2).setValue(val);
          break;
        }
      }
    });
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}
