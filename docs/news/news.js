/*
 * 最新消息（訊息＋圖）共用模組：首頁與 news/index.html 都會載入。
 * 資料來源：Google Sheet「公開」分頁發佈成的 CSV（無 DB）。
 * CSV 欄位順序固定為：id, 類型, 標題, 發佈日期, 內文, 圖片（第一列為標題列）。
 */
(function () {
  'use strict';

  // ====== 設定區（第二階段：把這裡換成 Sheet「發佈到網路」的 CSV 網址）======
  var CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRTM__CpdF1zz1UFR3_GFDmYfVLGNh7nDZQyq9tyVaT-QblWd9eAR5MjA9VW7sxV6Im4vioyOQ95Ooh/pub?gid=1123415856&single=true&output=csv';
  var CACHE_KEY = 'swNewsCacheV1';
  // ==========================================================================

  // 相對路徑一律以本檔（news/news.js）所在位置為基準，首頁與子頁都能共用
  var BASE = (document.currentScript && document.currentScript.src) || location.href;
  function abs(u) { return new URL(u, BASE).href; }

  // ---- CSV 解析（支援引號、欄位內換行、CRLF、BOM）----
  function parseCSV(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var rows = [], row = [], f = '', q = false, c;
    for (var i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
      } else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  // 日期統一成 YYYY-MM-DD（容許 2026/12/6、2026-12-06）
  function normDate(s) {
    var m = String(s || '').trim().match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
    if (!m) return '';
    return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  }

  function normalize(rows) {
    if (rows.length && String(rows[0][0]).trim().toLowerCase() === 'id') rows = rows.slice(1);
    var items = rows.map(function (r) {
      return {
        id: (r[0] || '').trim(),
        type: (r[1] || '').trim(),
        title: (r[2] || '').trim(),
        date: normDate(r[3]),
        body: r[4] || '',
        image: (r[5] || '').trim()
      };
    }).filter(function (x) { return x.id && x.title; });
    // 發佈日期新到舊，同日以 id（提交時間）新到舊
    items.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
    });
    return items;
  }

  // 讀取 CSV；失敗時退回 localStorage 的最後一次成功資料
  function load() {
    return fetch(abs(CSV_URL))
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.text(); })
      .then(function (t) {
        var rows = normalize(parseCSV(t));
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(rows)); } catch (e) {}
        return { rows: rows, fromCache: false, error: false };
      })
      .catch(function () {
        var c = null;
        try { c = JSON.parse(localStorage.getItem(CACHE_KEY)); } catch (e) {}
        if (c && c.length) return { rows: c, fromCache: true, error: false };
        return { rows: [], fromCache: false, error: true };
      });
  }

  // Form 上傳的圖片是 Drive 連結 → 轉成可直接顯示的縮圖網址；其他網址／相對路徑原樣使用
  function imageUrl(raw, width) {
    if (!raw) return '';
    var first = raw.split(/,\s*/)[0].trim();
    var m = first.match(/[?&]id=([\w-]+)/) || first.match(/\/d\/([\w-]+)/);
    if (m && /(drive|docs)\.google\.com/.test(first)) {
      return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w' + (width || 1600);
    }
    return abs(first);
  }

  var WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  function weekday(date) {
    var m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    return WEEK[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  }

  // 內文：純文字、空行分段、網址自動變連結（全程 textContent，無 XSS）
  function appendText(parent, text) {
    var re = /https?:\/\/[^\s<>"'，。；、）)]+/g, last = 0, m;
    while ((m = re.exec(text))) {
      var url = m[0].replace(/[.,;:!?]+$/, '');
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = document.createElement('a');
      a.href = url; a.textContent = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      parent.appendChild(a);
      last = m.index + url.length;
      re.lastIndex = last;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }
  function renderBody(container, text) {
    text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).forEach(function (para) {
      para = para.trim();
      if (!para) return;
      var p = document.createElement('p');
      para.split('\n').forEach(function (line, i) {
        if (i) p.appendChild(document.createElement('br'));
        appendText(p, line);
      });
      container.appendChild(p);
    });
  }

  function typeClass(type) {
    return type === '教會活動' ? ' is-event' : type === '教會公告' ? ' is-notice' : '';
  }

  // 一列消息（首頁與列表頁共用）
  function listRow(item, href, nav) {
    var a = document.createElement('a');
    a.className = 'nl-row'; a.href = href;
    if (nav) a.setAttribute('data-nav', '');
    var d = document.createElement('span'); d.className = 'nl-date'; d.textContent = item.date;
    var t = document.createElement('span'); t.className = 'nl-type';
    var b = document.createElement('b'); b.className = 'nl-badge' + typeClass(item.type); b.textContent = item.type || '消息';
    t.appendChild(b);
    var s = document.createElement('span'); s.className = 'nl-title'; s.textContent = item.title;
    a.appendChild(d); a.appendChild(t); a.appendChild(s);
    return a;
  }

  window.SWNews = {
    load: load, imageUrl: imageUrl, weekday: weekday,
    renderBody: renderBody, listRow: listRow, typeClass: typeClass
  };
})();
