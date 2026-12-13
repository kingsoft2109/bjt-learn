/* ============ GENERIC EXAM ENGINE ============
   Replaces 21 duplicated per-day JS blocks with one shared engine.
   Each day registers its config into window.EXAM_DAYS via data/exams/dayN.js.
   The engine reads that config and drives the entire exam flow. */

(function(){
'use strict';

if(!window.EXAM_DAYS) window.EXAM_DAYS = {};

var engines = {};

function el(id){ return document.getElementById(id); }

function ExamEngine(cfg){
  this.cfg = cfg;
  this.id = cfg.id;
  this.p = cfg.id.replace('day','d');
  this.qCount = cfg.questions.length;
  this.segNums = [];
  var seen = {};
  cfg.questions.forEach(function(q){ if(!seen[q.seg]){ seen[q.seg]=1; this.segNums.push(q.seg); } }.bind(this));

  this.sel = {};
  this.flag = {};
  this.current = 1;
  this.started = false;
  this.submitted = false;
  this.mode = 'real';
  // Daily Days use the same one-question-at-a-time display as the mocks
  // (Dang, 13 Dec 2026); mock6 already opted in via cfg.singleQ.
  this.singleQ = (cfg.singleQ === true) || /^day\d+$/.test(cfg.id);
  // Optional 練習 (unscored practice) items, one per segment/section.
  // Schema (see data/exams/SCHEMA.md): cfg.practice[] items keyed by `seg`
  // (Daily Days: the segment number they precede) or legacy `section` +
  // `beforeN` (mock6). Each item is a full worked example: q/question, opts/
  // options, ans/answer, explain*, audio, img, visual/mat (document HTML),
  // subject/body (reading passage), lines/vi/en/ja (transcript),
  // spokenOptions/spokenStem. Exams without cfg.practice are unaffected.
  this.practice = null;
  this.practiceBySeg = {};
  this.pracPlays = {};
  this.pracSeen = {};
  this.showingPractice = null;
  this.revealed = {};
  this.paused = false;
  this.audioKey = null;
  this.pendingSeek = null;
  if(cfg.practice && cfg.practice.length){
    var firstQOfSeg = {}, firstQOfSection = {};
    cfg.questions.forEach(function(q){
      if(!(q.seg in firstQOfSeg)) firstQOfSeg[q.seg] = q.n;
      if(q.section && !(q.section in firstQOfSection)) firstQOfSection[q.section] = q.n;
    });
    this.practice = cfg.practice.map(function(pr){
      var item = {};
      for(var k in pr) item[k] = pr[k];
      item.q = pr.q || pr.question || '';
      item.opts = pr.opts || pr.options || [];
      item.ans = String(pr.ans || pr.answer || '');
      if(item.seg == null && pr.beforeN != null){
        var bq = cfg.questions[pr.beforeN - 1];
        if(bq) item.seg = bq.seg;
      }
      if(item.beforeN == null){
        item.beforeN = (item.seg != null && firstQOfSeg[item.seg]) ||
          (pr.section && firstQOfSection[pr.section]) || 1;
      }
      if(item.seg == null){
        var fq = cfg.questions[item.beforeN - 1];
        item.seg = fq ? fq.seg : this.segNums[0];
      }
      item.title = pr.title || '練習';
      return item;
    }.bind(this));
    this.practice.forEach(function(pr, i){
      if(!(pr.seg in this.practiceBySeg)) this.practiceBySeg[pr.seg] = { item: pr, idx: i };
    }.bind(this));
  }
  this.remain = cfg.timeSeconds;
  this.timerId = null;
  this.isDay = /^day\d+$/.test(cfg.id);
  this.autoTimer = null;
  this.countTimer = null;

  this.hasAudio = (cfg.type === 'choukai' || cfg.type === 'choudokkai' || cfg.type === 'mixed');
  if(this.hasAudio){
    this.plays = {};
    this.segNums.forEach(function(s){ this.plays[s] = 0; }.bind(this));
    this.qPlays = {};
    this.speaking = false;
    this.audioSeg = 0;
    this.audioQ = 0;
    this.player = null;
    this.playWatchdog = null;
  }
}

// Official section instructions, same wording as the mocks (mock7 groups /
// de-thi Part 2 banner). Daily Days must not leak the situation or answers
// in segment titles/descs (Dang, 13 Dec 2026: daily format = mock format).
var OFFICIAL_DESC = {
  '場面把握': '絵を見て、4つの文を聞いてください。絵と合っている文を1つ選びなさい。',
  '発言聴解': '発言を聞いて、質問に答えてください。いちばんよい答えを1つ選びなさい。',
  '総合聴解': '会話を聞いて、質問に答えてください。いちばんよい答えを1つ選びなさい。',
  '状況把握': 'このセクションでは、音声を聴きながら、写真を見て答えてください。質問をよく聴いて、問題用紙に書かれている１、２、３、４の中から最もよいものを１つ選んでください。',
  '資料聴読解': 'このセクションでは、音声を聴きながら、資料を見て答えてください。質問をよく聴いて、１、２、３、４の中から最もよいものを１つ選んでください。',
  '総合聴読解': 'このセクションでは、音声を聴きながら、資料を見て答えてください。質問をよく聴いて、１、２、３、４の中から最もよいものを１つ選んでください。',
  '語彙・文法': '文の（　）に入るいちばんよい言葉を1つ選びなさい。',
  '表現読解': '文章を読んで、（　）に入るいちばんよい表現を1つ選びなさい。',
  '総合読解': '文章を読んで、質問に答えてください。いちばんよい答えを1つ選びなさい。'
};
var FORMAT_KEYS = ['場面把握','発言聴解','総合聴解','状況把握','資料聴読解','総合聴読解','語彙・文法','表現読解','総合読解'];
ExamEngine.prototype.segFormat = function(seg, segNum){
  // Explicit schema field wins: segments[N].format (or .fmt).
  if(seg && (seg.format || seg.fmt)) return seg.format || seg.fmt;
  var t = (seg && seg.title) || '';
  for(var i=0;i<FORMAT_KEYS.length;i++){ if(t.indexOf(FORMAT_KEYS[i])>=0) return FORMAT_KEYS[i]; }
  // Legacy segNames may carry the format (array form, Day 33/35/39).
  var sn = this.rawSegName(segNum);
  if(sn && FORMAT_KEYS.indexOf(sn) >= 0) return sn;
  if(this.cfg.type === 'choukai') return '総合聴解';
  if(this.cfg.type === 'choudokkai'){
    if(seg && seg.visual) return '資料聴読解';
    // The desc is the strongest legacy signal: document sets say
    // 「〜を見ながら」; 状況把握 sets have no document. (Fixes the sets the
    // title-only heuristic misread, e.g. 売上報告 / 機器レンタル / 申請書.)
    var d = (seg && seg.desc) || '';
    if(/見ながら/.test(d)) return '資料聴読解';
    if(/資料はありません|会話を聞いて|音声だけ/.test(d)) return '状況把握';
    if(/表|グラフ|メール|カタログ|見積|広告|スケジュール|議事録|メモ|申込|申請|料金|注文|日程|報告|レンタル|チラシ|依頼書|案内|書類/.test(t)) return '資料聴読解';
    return '状況把握';
  }
  if(/穴埋め|文法|語彙/.test(t)) return '語彙・文法';
  if(/表現|敬語|丁寧/.test(t)) return '表現読解';
  return '総合読解';
};
// segNames comes in two shapes: object {"1": name} and array [name, ...]
// (0-based). Reading an array by segment number shifts every name by one.
ExamEngine.prototype.rawSegName = function(segNum){
  var sn = this.cfg.segNames;
  if(!sn || segNum == null) return '';
  return (Array.isArray(sn) ? sn[segNum - 1] : sn[segNum]) || '';
};
ExamEngine.prototype.segNameOf = function(segNum){
  // Daily Days show only the format, never the stored topic name (it leaks
  // the situation, same rule as the segment banner).
  if(this.isDay) return this.segFormat(this.cfg.segments[segNum], segNum);
  return this.rawSegName(segNum);
};

ExamEngine.prototype.setMode = function(m){
  this.cancelAuto();
  if(this.hasAudio) this.stopAudio();
  if(this.started && !this.submitted) return;
  this.mode = m;
  var realBtn = el('modeReal' + this.idSuffix());
  var pracBtn = el('modePrac' + this.idSuffix());
  if(realBtn) realBtn.classList.toggle('active', m==='real');
  if(pracBtn) pracBtn.classList.toggle('active', m==='practice');
  var g = el(this.p + 'Groups');
  if(g && g.children.length){ try{ this.buildGroups(); }catch(e){ if(this.hasAudio) this.refreshPlayUI(); } }
  else if(this.hasAudio) this.refreshPlayUI();
};

ExamEngine.prototype.idSuffix = function(){
  return this.id === 'day1' ? '' : this.id.replace('day','');
};

ExamEngine.prototype.openExam = function(){
  var sp = el(this.p + 'Start');
  var ex = el(this.p + 'Exam');
  if(sp){ sp.classList.add('hidden'); sp.style.display = 'none'; }
  if(ex){ ex.classList.remove('hidden'); ex.style.display = ''; }
};

ExamEngine.prototype.start = function(){
  if(this.started && !this.submitted) return;
  var status = el(this.p + 'StartStatus');
  if(status) status.textContent = t('opening');
  this.started = true;
  var self = this;
  try{
    this.openExam();
    try{ this.buildGroups(); }catch(e1){}
    try{ this.renderPalette(); }catch(e2){}
    try{ this.updateSubmitHint(); }catch(e2b){}
    clearInterval(this.timerId);
    this.timerId = setInterval(function(){
      if(self.remain<=0){ clearInterval(self.timerId); el(self.p+'Timer').textContent='00:00'; if(!self.submitted) self.grade(true); return; }
      self.remain--;
      var t = el(self.p+'Timer');
      t.textContent = fmtT(self.remain);
      if(self.remain<=60) t.classList.add('warn');
    },1000);
    safeScrollToEl(el(this.p+'Exam'));
    var q1 = this.cfg.questions[0];
    var pr0 = q1 && this.practiceBySeg[q1.seg];
    if(pr0 && this.singleQ) this.enterPractice(pr0.idx);
    else this.scheduleAuto();
    if(status) status.textContent = '';
    setTimeout(function(){
      var ex = el(self.p+'Exam');
      if(ex && ex.classList.contains('hidden')){ ex.classList.remove('hidden'); ex.style.display='block'; safeScrollToEl(ex); }
    }, 400);
  }catch(err){
    try{
      this.openExam();
      try{ this.buildGroups(); this.renderPalette(); this.updateSubmitHint(); }catch(e3){}
      if(status) status.textContent = t('opened');
    }catch(e4){}
  }
};

ExamEngine.prototype.buildGroups = function(){
  var wrap = el(this.p + 'Groups');
  if(!wrap) return;
  wrap.innerHTML = '';
  var self = this;
  var cfg = this.cfg;
  var isReading = (cfg.type === 'dokkai');

  this.segNums.forEach(function(segNum){
    var seg = cfg.segments[segNum];
    var group = document.createElement('div');
    group.className = 'seg-group'; group.id = self.p + 'SegGroup' + segNum;

    var banner = document.createElement('div'); banner.className = 'seg-banner';
    var st = document.createElement('div'); st.className = 'seg-title jp';
    var sd = document.createElement('div'); sd.className = 'seg-desc';
    if(self.isDay){
      // Mock format: banner is section name + official instruction only.
      // Stored Day titles/descs leak the situation, numbers and hints.
      var fmt = self.segFormat(seg, segNum);
      st.textContent = 'セット' + segNum + ' — ' + fmt;
      sd.textContent = OFFICIAL_DESC[fmt] + (self.hasAudio ? (self.mode==='real' ? t('modeRealNote') : t('modePracNote')) : '');
    } else {
      st.textContent = seg.title;
      if(self.hasAudio){
        sd.textContent = seg.desc + (self.mode==='real' ? t('modeRealNote') : t('modePracNote'));
      } else {
        sd.textContent = seg.desc;
      }
    }
    banner.appendChild(st); banner.appendChild(sd);

    if(self.hasAudio && seg.mp3){
      banner.appendChild(self.buildAudioRow('seg' + segNum,
        self.p + 'playBtn' + segNum, self.p + 'playState' + segNum,
        t('audioLabel') + ' ' + segNum,
        (function(s){ return function(){ self.playSegment(s); }; })(segNum)));
    }

    group.appendChild(banner);

    var prEntry = self.practiceBySeg[segNum];
    if(prEntry) group.appendChild(self.buildPracticeCard(prEntry.item, prEntry.idx));

    if(isReading && seg.subject){
      var passage = document.createElement('div'); passage.className = 'read-passage jp seg-material';
      var subj = document.createElement('span'); subj.className = 'subj'; subj.textContent = seg.subject;
      passage.appendChild(subj);
      passage.appendChild(document.createTextNode('\n\n' + seg.body));
      group.appendChild(passage);
    }

    if((cfg.type === 'choudokkai' || cfg.type === 'choukai') && seg.visual){
      var vis = document.createElement('div'); vis.className = 'visual-material seg-material';
      vis.innerHTML = seg.visual;
      group.appendChild(vis);
    }

    cfg.questions.forEach(function(item){
      if(item.seg !== segNum) return;
      var card = document.createElement('div');
      card.className = 'qcard'; card.id = self.p + 'qcard-' + item.n;

      var meta = document.createElement('div'); meta.className = 'q-meta';
      var qn = document.createElement('span'); qn.className = 'q-num';
      var segLabel = cfg.segLabel || (isReading ? 'セット' : 'セット');
      var segName = self.segNameOf(item.seg);
      qn.textContent = t('questionWord') + ' ' + item.n + ' / ' + self.qCount + ' · ' + segLabel + ' ' + item.seg + (segName ? ' — ' + segName : '');

      var fb = document.createElement('button');
      fb.type = 'button'; fb.className = 'flag-btn'; fb.id = self.p + 'flagBtn' + item.n;
      (function(n){ fb.addEventListener('click', function(){ self.toggleFlag(n); }); })(item.n);
      meta.appendChild(qn); meta.appendChild(fb);

      var qt = document.createElement('p'); qt.className = 'q-text jp';
      // Listening+reading Days follow Part 2 of the real exam: the question
      // is heard, never printed (mock de-thi hides it for part===2).
      var itemFmt = self.segFormat(cfg.segments[item.seg], item.seg);
      var hideStem = item.spokenStem || (self.isDay && ['状況把握','資料聴読解','総合聴読解'].indexOf(itemFmt) >= 0);
      if(hideStem){ qt.textContent = '質問をよく聴いて、１、２、３、４の中から最もよいものを１つ選んでください。'; }
      else { qt.textContent = item.q; }
      var opts = document.createElement('div');
      opts.className = 'options'; opts.id = self.p + 'qOptions' + item.n;
      opts.setAttribute('role','radiogroup'); opts.setAttribute('aria-label','問題の答え ' + item.n);

      card.appendChild(meta);
      if(item.subject || item.body){
        var qp = document.createElement('div'); qp.className = 'read-passage jp';
        if(item.subject){ var qs = document.createElement('span'); qs.className = 'subj'; qs.textContent = item.subject; qp.appendChild(qs); }
        qp.appendChild(document.createTextNode('\n\n' + (item.body || '')));
        card.appendChild(qp);
      }
      if(item.visual || item.mat){
        var qv = document.createElement('div'); qv.className = 'visual-material';
        qv.innerHTML = item.visual || item.mat;
        card.appendChild(qv);
      }
      if(item.img){
        var qimg = document.createElement('div');
        qimg.style.cssText = 'margin:18px 22px 2px;text-align:center';
        var qim = document.createElement('img');
        qim.src = bjtMediaUrl(item.img); qim.alt = '場面の絵';
        qim.style.cssText = 'max-width:100%;height:auto;border:1px solid var(--line);border-radius:10px';
        qimg.appendChild(qim); card.appendChild(qimg);
      }
      if(self.hasAudio && item.audio){
        card.appendChild(self.buildAudioRow('q' + item.n,
          self.p + 'qPlayBtn' + item.n, self.p + 'qPlayState' + item.n,
          t('audioOfQ') + item.n + '）',
          (function(n){ return function(){ self.playQuestion(n); }; })(item.n)));
      }
      card.appendChild(qt); card.appendChild(opts);
      if(self.mode === 'practice' && !self.submitted){
        var rvBtn = document.createElement('button');
        rvBtn.type = 'button'; rvBtn.className = 'reveal-btn nav-btn';
        rvBtn.id = self.p + 'revealBtn' + item.n;
        rvBtn.style.cssText = 'margin:12px 22px 16px';
        rvBtn.textContent = '答えを見る';
        var rvPanel = document.createElement('div');
        rvPanel.className = 'reveal-panel'; rvPanel.id = self.p + 'revealPanel' + item.n;
        rvPanel.style.cssText = 'display:none;margin:0 22px 16px;padding:12px 14px;border:1px solid var(--line);border-radius:10px';
        (function(n){ rvBtn.addEventListener('click', function(ev){ ev.stopPropagation(); self.toggleReveal(n); }); })(item.n);
        card.appendChild(rvBtn); card.appendChild(rvPanel);
        if(self.revealed[item.n]){ rvPanel.style.display = ''; rvBtn.textContent = '答えを隠す'; self.fillReveal(item.n, rvPanel); }
      }
      (function(n){ card.addEventListener('click', function(){ self.setActiveQ(n, false); }); })(item.n);
      group.appendChild(card);
    });
    wrap.appendChild(group);
  });

  for(var i=1;i<=this.qCount;i++) this.updateQuestion(i);
  this.markActiveCard();
  if(this.hasAudio) this.refreshPlayUI();
};

function fmtClock(sec){
  if(!isFinite(sec) || sec < 0) sec = 0;
  var m = Math.floor(sec / 60), ss = Math.floor(sec % 60);
  return m + ':' + (ss < 10 ? '0' : '') + ss;
}

// Audio row: play button + state, plus (practice mode only, Dang 13 Dec
// 2026) a seek bar the learner can drag freely. Real mode renders no seek
// bar at all, so test-mode audio cannot be scrubbed.
ExamEngine.prototype.buildAudioRow = function(key, btnId, stateId, label, playFn){
  var self = this;
  var row = document.createElement('div'); row.className = 'audio-row';
  var pb = document.createElement('button');
  pb.type = 'button'; pb.className = 'play-btn'; pb.id = btnId;
  pb.innerHTML = '<span class="tri">▶</span><span></span>';
  pb.querySelector('span:last-child').textContent = label;
  pb.addEventListener('click', function(ev){ ev.stopPropagation(); playFn(); });
  var ps = document.createElement('span'); ps.className = 'play-state'; ps.id = stateId;
  row.appendChild(pb); row.appendChild(ps);
  if(this.mode === 'practice'){
    var wrap = document.createElement('span'); wrap.className = 'seek-wrap';
    wrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px;margin-left:10px;vertical-align:middle';
    var seek = document.createElement('input');
    seek.type = 'range'; seek.className = 'seek-bar'; seek.id = this.p + 'seek-' + key;
    seek.min = '0'; seek.max = '1000'; seek.value = '0'; seek.step = '1';
    seek.setAttribute('aria-label', '音声の再生位置');
    seek.style.cssText = 'width:min(260px,55vw)';
    var tm = document.createElement('span'); tm.className = 'seek-time'; tm.id = this.p + 'seekTime-' + key;
    tm.style.cssText = 'font-variant-numeric:tabular-nums;font-size:13px;color:var(--muted)';
    tm.textContent = '0:00 / 0:00';
    seek.addEventListener('click', function(ev){ ev.stopPropagation(); });
    seek.addEventListener('input', function(){
      var frac = Number(seek.value) / 1000;
      if(self.player && self.audioKey === key && isFinite(self.player.duration) && self.player.duration > 0){
        self.player.currentTime = frac * self.player.duration;
        self.updateSeek(key, self.player);
      } else {
        // Not playing yet: start this audio, then jump to the dragged spot.
        self.pendingSeek = { key: key, frac: frac };
        playFn();
      }
    });
    wrap.appendChild(seek); wrap.appendChild(tm);
    row.appendChild(wrap);
  }
  return row;
};

ExamEngine.prototype.updateSeek = function(key, a){
  var seek = el(this.p + 'seek-' + key), tm = el(this.p + 'seekTime-' + key);
  if(!seek || !a) return;
  var dur = isFinite(a.duration) ? a.duration : 0;
  if(document.activeElement !== seek) seek.value = dur > 0 ? String(Math.round(1000 * (a.currentTime || 0) / dur)) : '0';
  if(tm) tm.textContent = fmtClock(a.currentTime || 0) + ' / ' + fmtClock(dur);
};

// Practice mode only: reveal this question's answer + explanation +
// transcript in place, without submitting the whole exam (Dang 13 Dec 2026).
ExamEngine.prototype.toggleReveal = function(n){
  if(this.mode !== 'practice' || this.submitted) return;
  this.revealed[n] = !this.revealed[n];
  var panel = el(this.p + 'revealPanel' + n), btn = el(this.p + 'revealBtn' + n);
  if(panel){ panel.style.display = this.revealed[n] ? '' : 'none'; if(this.revealed[n]) this.fillReveal(n, panel); }
  if(btn) btn.textContent = this.revealed[n] ? '答えを隠す' : '答えを見る';
  this.updateQuestion(n);
};

ExamEngine.prototype.fillReveal = function(n, panel){
  var item = this.cfg.questions[n-1];
  if(!item || !panel) return;
  panel.innerHTML = '';
  var ansLine = document.createElement('p');
  ansLine.style.cssText = 'margin:0 0 6px;font-weight:700';
  ansLine.appendChild(document.createTextNode('正解：' + item.ans + ' — '));
  var as = document.createElement('span'); as.className = 'jp';
  as.textContent = item.opts['1234'.indexOf(item.ans)] || '';
  ansLine.appendChild(as);
  panel.appendChild(ansLine);
  if(item.spokenStem || item.spokenOptions){
    var stem = document.createElement('p'); stem.className = 'jp';
    stem.style.cssText = 'margin:0 0 6px';
    stem.textContent = item.q || '';
    panel.appendChild(stem);
    var ol = document.createElement('div'); ol.className = 'jp';
    ol.style.cssText = 'margin:0 0 6px;white-space:pre-line';
    ol.textContent = item.opts.map(function(o, i){ return (i+1) + '. ' + o; }).join('\n');
    panel.appendChild(ol);
  }
  var ex = document.createElement('p'); ex.style.cssText = 'margin:0 0 6px';
  ex.textContent = (typeof pickExpl === 'function') ? pickExpl(item) : (item.explain || '');
  if(typeof regExpl === 'function') ex.setAttribute('data-expl-idx', regExpl(item));
  panel.appendChild(ex);
  if(item.trap){
    var tp = document.createElement('p'); tp.style.cssText = 'margin:0 0 6px;color:var(--muted)';
    tp.textContent = '注意：' + item.trap;
    panel.appendChild(tp);
  }
  var seg = this.cfg.segments[item.seg];
  var trSrc = (item.lines && item.lines.length) ? item : (seg && seg.lines && seg.lines.length ? seg : null);
  if(trSrc){
    var tr = document.createElement('div'); tr.className = 'transcript jp';
    tr.style.margin = '6px 0 0';
    tr.textContent = '';
    var hd = document.createElement('strong');
    hd.textContent = trSrc === item ? 'Transcript:' : 'Transcript（セット' + item.seg + '）:';
    tr.appendChild(hd);
    tr.appendChild(document.createTextNode('\n' + trSrc.lines.map(function(l){ return (typeof l === 'string') ? l : (l.text || ''); }).join('\n')));
    panel.appendChild(tr);
    if(typeof viTrHtml === 'function'){
      var holder = document.createElement('div');
      holder.innerHTML = viTrHtml(trSrc, 'Transcript の翻訳');
      if(holder.firstChild) panel.appendChild(holder.firstChild);
    }
  }
};

// Builds one 練習 (practice) card: a worked example shown at the start of a
// section, with its correct answer marked and its explanation visible. It is
// never scored and never enters cfg.questions, the palette, or the counters.
ExamEngine.prototype.buildPracticeCard = function(item, idx){
  var self = this;
  var card = document.createElement('div');
  card.className = 'qcard practice-card'; card.id = this.p + 'pcard-' + idx;
  card.style.cssText = 'border:2px dashed var(--accent)';

  var meta = document.createElement('div'); meta.className = 'q-meta';
  var qn = document.createElement('span'); qn.className = 'q-num';
  qn.textContent = item.title + '（採点対象外）' + (item.section ? ' · ' + item.section : ' · セット' + item.seg + ' — ' + this.segFormat(this.cfg.segments[item.seg], item.seg));
  meta.appendChild(qn);
  card.appendChild(meta);

  if(item.desc){
    var ds = document.createElement('p'); ds.className = 'q-text jp';
    ds.style.cssText = 'font-size:15px;color:var(--muted);margin:10px 22px 0';
    ds.textContent = item.desc;
    card.appendChild(ds);
  }
  if(item.subject || item.body){
    var pp = document.createElement('div'); pp.className = 'read-passage jp';
    if(item.subject){ var psu = document.createElement('span'); psu.className = 'subj'; psu.textContent = item.subject; pp.appendChild(psu); }
    pp.appendChild(document.createTextNode('\n\n' + (item.body || '')));
    card.appendChild(pp);
  }
  if(item.visual || item.mat){
    var pv = document.createElement('div'); pv.className = 'visual-material';
    pv.innerHTML = item.visual || item.mat;
    card.appendChild(pv);
  }
  if(item.img){
    var qimg = document.createElement('div');
    qimg.style.cssText = 'margin:18px 22px 2px;text-align:center';
    var qim = document.createElement('img');
    qim.src = bjtMediaUrl(item.img); qim.alt = '場面の絵';
    qim.style.cssText = 'max-width:100%;height:auto;border:1px solid var(--line);border-radius:10px';
    qimg.appendChild(qim); card.appendChild(qimg);
  }
  if(item.audio){
    card.appendChild(this.buildAudioRow('prac' + idx,
      this.p + 'pPlayBtn' + idx, this.p + 'pPlayState' + idx,
      t('audioOfQ') + '練習）',
      (function(i){ return function(){ self.playPractice(i); }; })(idx)));
  }
  var qt = document.createElement('p'); qt.className = 'q-text jp'; if(item.spokenStem){ qt.style.display = 'none'; } else { qt.textContent = item.q; }
  card.appendChild(qt);

  var opts = document.createElement('div'); opts.className = 'options';
  var letters = ['1','2','3','4'];
  item.opts.forEach(function(opt, oi){
    var b = document.createElement('div');
    b.className = 'd1opt' + (letters[oi] === item.ans ? ' correct' : '');
    b.innerHTML = '<span class="letter">' + letters[oi] + '</span><span class="jp"></span>';
    b.querySelector('.jp').textContent = opt;
    if(letters[oi] === item.ans){
      var ck = document.createElement('span');
      ck.textContent = ' ✓ 正解';
      ck.style.cssText = 'margin-left:8px;font-weight:700;color:var(--ok)';
      b.appendChild(ck);
    }
    opts.appendChild(b);
  });
  card.appendChild(opts);

  var ansLine = document.createElement('p');
  ansLine.style.cssText = 'margin:12px 22px 0;font-weight:700';
  ansLine.appendChild(document.createTextNode('正解：' + item.ans + ' — '));
  var as = document.createElement('span'); as.className = 'jp';
  as.textContent = item.opts['1234'.indexOf(item.ans)] || '';
  ansLine.appendChild(as);
  card.appendChild(ansLine);

  var ex = document.createElement('p');
  ex.style.cssText = 'margin:8px 22px 16px';
  ex.textContent = (typeof pickExpl === 'function') ? pickExpl(item) : (item.explain || '');
  if(typeof regExpl === 'function') ex.setAttribute('data-expl-idx', regExpl(item));
  card.appendChild(ex);

  if(item.lines && item.lines.length){
    var tr = document.createElement('div'); tr.className = 'transcript jp';
    tr.style.margin = '0 22px 12px';
    tr.textContent = ''; var thd = document.createElement('strong'); thd.textContent = 'Transcript:'; tr.appendChild(thd); tr.appendChild(document.createTextNode('\n' + item.lines.map(function(l){ return (typeof l === 'string') ? l : (l.text || ''); }).join('\n')));
    card.appendChild(tr);
    if(typeof viTrHtml === 'function'){
      var holder = document.createElement('div');
      holder.innerHTML = viTrHtml(item, 'Transcript の翻訳');
      var vt = holder.firstChild;
      if(vt){ vt.style.margin = '0 22px 16px'; card.appendChild(vt); }
    }
  }
  return card;
};

ExamEngine.prototype.renderPalette = function(){
  var g = el(this.p + 'PalGrid'); if(!g) return; g.innerHTML='';
  var self = this;
  var cfg = this.cfg;
  var isReading = (cfg.type === 'dokkai');
  var segLabel = cfg.segLabel || (isReading ? 'セット' : 'セット');

  for(var i=1;i<=this.qCount;i++){
    var item = cfg.questions[i-1];
    var b = document.createElement('button');
    b.className = 'pal-btn'; b.setAttribute('aria-label','問題 '+i);
    b.innerHTML = '<span class="pnum">' + i + '</span><span class="plabel"></span><span class="pstat"></span>';
    var segName = self.segNameOf(item.seg) || (isReading ? '' : '聴解');
    b.querySelector('.plabel').textContent = segLabel + ' ' + item.seg + (segName ? ' · ' + segName : '');
    var st = b.querySelector('.pstat');
    if(this.sel[i]) b.classList.add('answered');
    if(this.flag[i]) b.classList.add('flagged');
    if(this.sel[i] && !this.submitted) st.textContent = '✓';
    if(this.flag[i]) st.textContent = '⚑' + (st.textContent ? ' ✓' : '');
    if(i===this.current) b.classList.add('current');
    if(this.submitted){
      b.classList.remove('answered');
      var ok = this.sel[i]===item.ans;
      b.classList.add(ok ? 'correct' : 'wrong');
      st.textContent = ok ? '✓' : '✗';
    }
    (function(n){ b.addEventListener('click', function(){ self.gotoQ(n); }); })(i);
    g.appendChild(b);
  }
  var done = Object.keys(this.sel).filter(function(k){return self.sel[k];}).length;
  var palCount = el(this.p + 'PalCount');
  if(palCount) palCount.textContent = this.submitted ? (t('gradedCount') + this.score() + ' / ' + this.qCount) : (t('answeredCount') + done + ' / ' + this.qCount);
  this.updateFootNav();
};

ExamEngine.prototype.updateFootNav = function(){
  var fs = el(this.p + 'FootStatus');
  var done = Object.keys(this.sel).filter(function(k){return this.sel[k];}.bind(this)).length;
  if(fs) fs.textContent = this.showingPractice !== null
    ? '練習（採点対象外） · ' + t('answeredCount') + done + ' / ' + this.qCount
    : t('showingQ') + this.current + ' / ' + this.qCount + ' · ' + t('answeredCount') + done + ' / ' + this.qCount;
};

ExamEngine.prototype.markActiveCard = function(){
  for(var i=1;i<=this.qCount;i++){
    var c = el(this.p + 'qcard-' + i);
    if(c) c.classList.toggle('current', i === this.current);
  }
  if(this.singleQ){
    for(var j=1;j<=this.qCount;j++){
      var cj = el(this.p + 'qcard-' + j);
      if(cj) cj.style.display = (j === this.current) ? '' : 'none';
    }
    var curSeg = this.cfg.questions[this.current-1] ? this.cfg.questions[this.current-1].seg : null;
    this.segNums.forEach(function(s){
      var g = el(this.p + 'SegGroup' + s);
      if(g) g.style.display = (s === curSeg) ? '' : 'none';
    }.bind(this));
  }
  if(this.practice){
    this.practice.forEach(function(pr, idx){
      var pc = el(this.p + 'pcard-' + idx);
      if(pc) pc.style.display = this.singleQ ? (this.showingPractice === idx ? '' : 'none') : '';
    }.bind(this));
    if(this.singleQ && this.showingPractice !== null){
      var prSeg = this.practice[this.showingPractice].seg;
      this.segNums.forEach(function(sg){
        var g = el(this.p + 'SegGroup' + sg);
        if(g) g.style.display = (sg === prSeg) ? '' : 'none';
      }.bind(this));
      for(var k=1;k<=this.qCount;k++){
        var ck = el(this.p + 'qcard-' + k);
        if(ck) ck.style.display = 'none';
      }
      var mats = document.querySelectorAll('#' + this.p + 'SegGroup' + prSeg + ' .seg-material');
      for(var mi=0;mi<mats.length;mi++) mats[mi].style.display = 'none';
    } else if(this.singleQ){
      var mats2 = document.querySelectorAll('#' + this.p + 'Groups .seg-material');
      for(var mj=0;mj<mats2.length;mj++) mats2[mj].style.display = '';
    }
  }
};

ExamEngine.prototype.cancelAuto = function(){
  if(this.autoTimer){ clearTimeout(this.autoTimer); this.autoTimer = null; }
  if(this.countTimer){ clearInterval(this.countTimer); this.countTimer = null; }
  var chip = el(this.p + 'CountChip');
  if(chip) chip.style.display = 'none';
};

ExamEngine.prototype.enterPractice = function(idx){
  if(!this.practice || !this.practice[idx]) return;
  this.cancelAuto();
  this.stopAudio();
  this.showingPractice = idx;
  this.pracSeen[idx] = 1;
  this.current = this.practice[idx].beforeN;
  this.markActiveCard();
  this.renderPalette();
  var pc = el(this.p + 'pcard-' + idx);
  if(pc) safeScrollToEl(pc);
  this.scheduleAuto();
};

ExamEngine.prototype.exitPractice = function(){
  this.showingPractice = null;
  this.markActiveCard();
  this.renderPalette();
  var c = el(this.p + 'qcard-' + this.current);
  if(c) safeScrollToEl(c);
  this.scheduleAuto();
};

// Mock test-mode flow: 3s silence, auto-play once, countdown, auto-advance.
// Applies to a 練習 stage (then on to its first question) and to scored
// questions carrying their own audio. Practice mode never auto-plays.
ExamEngine.prototype.scheduleAuto = function(){
  this.cancelAuto();
  if(this.mode !== 'real' || !this.started || this.submitted) return;
  var self = this;
  if(this.showingPractice !== null){
    var prIdx = this.showingPractice, pr = this.practice[prIdx];
    if(!pr || !pr.audio || (this.pracPlays[prIdx]||0) >= 1) return;
    this.armAuto(function(onEnded){ self.playPractice(prIdx, onEnded, true); }, function(){
      if(self.showingPractice === prIdx) self.exitPractice();
    });
    return;
  }
  if(!this.isDay) return;
  var item = this.cfg.questions[this.current-1];
  if(!item || !item.audio || (this.qPlays[item.n]||0) >= 1) return;
  this.armAuto(function(onEnded){ self.playQuestion(item.n, onEnded, true); }, function(){
    if(self.current === item.n && item.n < self.qCount) self.gotoQ(item.n + 1);
    else self.cancelAuto();
  }, item.n);
};

ExamEngine.prototype.armAuto = function(playFn, onEnded, guardN){
  var self = this, left = 3;
  var chip = el(this.p + 'CountChip');
  function show(msg, warn){
    if(!chip) return;
    chip.style.display = '';
    chip.textContent = msg;
    chip.style.background = warn ? '#c0392b' : 'rgba(20,54,94,.92)';
  }
  show('まもなく音声が始まります（あと ' + left + ' 秒）', false);
  this.countTimer = setInterval(function(){
    left--;
    if(left > 0) show('まもなく音声が始まります（あと ' + left + ' 秒）', false);
  }, 1000);
  this.autoTimer = setTimeout(function(){
    self.autoTimer = null;
    if(self.countTimer){ clearInterval(self.countTimer); self.countTimer = null; }
    if(self.submitted) return;
    if(guardN != null && self.current !== guardN) return;
    playFn(onEnded);
    self.countTimer = setInterval(function(){
      var a = self.player;
      if(!a || !isFinite(a.duration)){ return; }
      var remain = Math.max(0, Math.ceil(a.duration - a.currentTime));
      show('次の問題まで あと ' + remain + ' 秒', remain <= 5);
    }, 250);
  }, 3000);
};

ExamEngine.prototype.setActiveQ = function(n, scroll){
  this.showingPractice = null;
  if(n !== this.current && this.hasAudio) this.stopAudio();
  if(n !== this.current) this.cancelAuto();
  this.current = n;
  this.markActiveCard();
  this.renderPalette();
  if(this.started && !this.submitted) this.scheduleAuto();
  if(scroll){
    var e = el(this.p + 'qcard-' + n);
    if(e) safeScrollToEl(e);
  }
};

ExamEngine.prototype.updateQuestion = function(n){
  var item = this.cfg.questions[n-1];
  var fb = el(this.p + 'flagBtn' + n);
  if(fb){
    fb.classList.toggle('on', !!this.flag[n]);
    fb.textContent = this.flag[n] ? t('flagQOn') : t('flagQ');
  }
  var box = el(this.p + 'qOptions' + n);
  if(!box) return;
  box.innerHTML = '';
  var letters = ['1','2','3','4'];
  var self = this;
  item.opts.forEach(function(opt, idx){
    var b = document.createElement('button');
    b.className = 'd1opt'; b.type = 'button';
    if(self.sel[n] === letters[idx]) b.classList.add('selected');
    b.innerHTML = '<span class="letter">' + letters[idx] + '</span><span class="jp"></span>';
    b.querySelector('.jp').textContent = (item.spokenOptions && !self.submitted && !self.revealed[n]) ? '' : opt;
    (function(nn, v){ b.addEventListener('click', function(){ self.pick(nn, v); }); })(n, letters[idx]);
    box.appendChild(b);
  });
};

ExamEngine.prototype.updateSubmitHint = function(){
  var done = Object.keys(this.sel).filter(function(k){ return this.sel[k]; }.bind(this)).length;
  var hint = el(this.p + 'SubmitHint');
  if(hint) hint.textContent = done === this.qCount
    ? t('allAnsweredHead') + ' ' + this.qCount + ' / ' + this.qCount + t('submitTail')
    : t('answeredCount') + done + ' / ' + this.qCount + t('remainingNote') + (this.qCount - done) + t('unansweredQs') + t('submitAnywayNote');
};

ExamEngine.prototype.pick = function(n, v){
  if(this.submitted || this.showingPractice !== null) return;
  if(typeof v === 'undefined'){ v = n; n = this.current; }
  this.sel[n] = v;
  this.current = n;
  this.updateQuestion(n);
  this.markActiveCard();
  this.renderPalette();
  this.updateSubmitHint();
};

ExamEngine.prototype.toggleFlag = function(n){
  if(this.showingPractice !== null) return;
  if(typeof n !== 'number') n = this.current;
  this.flag[n] = !this.flag[n];
  this.current = n;
  this.updateQuestion(n);
  this.markActiveCard();
  this.renderPalette();
};

ExamEngine.prototype.gotoQ = function(n){
  if(this.singleQ && this.practice && this.started && !this.submitted){
    if(this.showingPractice !== null){
      if(n > this.current){ this.exitPractice(); return; }
      if(n < this.current){ this.showingPractice = null; this.setActiveQ(Math.max(1, this.current - 1), true); return; }
      return;
    }
    var cur = this.cfg.questions[this.current-1];
    var tgt = this.cfg.questions[Math.min(Math.max(n,1), this.qCount)-1];
    // Back from a segment's first question -> its 練習 stage.
    if(cur && n === this.current - 1){
      var prBack = this.practiceBySeg[cur.seg];
      var firstOfCur = !this.cfg.questions.some(function(q){ return q.seg === cur.seg && q.n < cur.n; });
      if(prBack && firstOfCur){ this.enterPractice(prBack.idx); return; }
    }
    // Forward into a segment whose 練習 has not been shown yet -> stage first.
    if(tgt && n > this.current){
      var prFwd = this.practiceBySeg[tgt.seg];
      var firstOfTgt = !this.cfg.questions.some(function(q){ return q.seg === tgt.seg && q.n < tgt.n; });
      if(prFwd && firstOfTgt && !this.pracSeen[prFwd.idx]){ this.enterPractice(prFwd.idx); return; }
    }
  }
  if(this.singleQ){
    if(n>this.qCount) n = this.qCount;
    if(n<1) n = 1;
  } else {
    if(n>this.qCount) n = 1;
    if(n<1) n = 1;
  }
  this.setActiveQ(n, true);
};

ExamEngine.prototype.score = function(){
  var s=0;
  for(var i=1;i<=this.qCount;i++){
    if(this.sel[i]===this.cfg.questions[i-1].ans) s++;
  }
  return s;
};

ExamEngine.prototype.askSubmit = function(){
  if(this.submitted || !this.started) return;
  var done = Object.keys(this.sel).filter(function(k){return this.sel[k];}.bind(this)).length;
  var missing = [];
  for(var i=1;i<=this.qCount;i++){ if(!this.sel[i]) missing.push(i); }
  var modalText = el(this.p + 'ModalText');
  if(modalText) modalText.textContent = done===this.qCount
    ? t('modalAllAnswered') + this.qCount + '/' + this.qCount + t('modalAllTail')
    : t('modalPartialHead') + done + '/' + this.qCount + t('modalPartialMid') + missing.join(', ') + t('modalPartialTail');
  var modal = el(this.p + 'Modal');
  modal.classList.add('show');
  modal.style.display = 'flex';
  var cf = el(this.p + 'ModalConfirm');
  if(cf){ try{ cf.focus(); }catch(e){} }
};

ExamEngine.prototype.closeModal = function(){
  var modal = el(this.p + 'Modal');
  modal.classList.remove('show');
  modal.style.display = '';
};

ExamEngine.prototype.confirmSubmit = function(){
  this.closeModal();
  this.grade(false);
};

ExamEngine.prototype.grade = function(auto){
  if(this.submitted) return;
  this.submitted = true;
  this.cancelAuto();
  clearInterval(this.timerId);
  if(this.hasAudio) this.stopAudio();

  el(this.p + 'Exam').classList.add('hidden');
  var score = this.score();
  var box = el(this.p + 'Result');
  box.classList.add('show');
  el(this.p + 'ScoreBig').textContent = score + ' / ' + this.qCount;

  var scoreTitle = '';
  if(this.cfg.scoreMessages){
    for(var si=0;si<this.cfg.scoreMessages.length;si++){
      if(score >= this.cfg.scoreMessages[si].min){ scoreTitle = this.cfg.scoreMessages[si].text; break; }
    }
  }
  el(this.p + 'ScoreTitle').textContent = scoreTitle || (t('resultWord') + this.cfg.id);

  var cfg = this.cfg;
  var self = this;
  var isReading = (cfg.type === 'dokkai');
  var segLabel = cfg.segLabel || (isReading ? 'セット' : 'セット');

  var segScore = this.segNums.map(function(s){
    var c = 0;
    cfg.questions.forEach(function(q){ if(q.seg===s && self.sel[q.n]===q.ans) c++; });
    var perSeg = cfg.questions.filter(function(q){return q.seg===s;}).length;
    var name = self.segNameOf(s);
    return segLabel + ' ' + s + (name ? ' (' + name + ')' : '') + ': ' + c + '/' + perSeg;
  });
  el(this.p + 'ScoreDetail').textContent = (auto ? t('timeUp') : '') + segScore.join('  ·  ');

  var rv = el(this.p + 'Review'); rv.innerHTML = '';
  var lastSeg = 0;
  cfg.questions.forEach(function(item){
    if(isReading && item.seg !== lastSeg){
      lastSeg = item.seg;
      var seg = cfg.segments[item.seg];
      var tcard = document.createElement('div'); tcard.className = 'review-card';
      var segName = self.segNameOf(item.seg);
      var thtml = '<div class="q-num">' + segLabel + ' ' + item.seg + (segName ? ' — ' + segName : '') + '</div>';
      thtml += '<p class="q-text jp" style="font-size:16px;margin:6px 0 8px"></p>';
      thtml += viTrHtml(seg, t('refTranslation') + segLabel + ' ' + item.seg);
      tcard.innerHTML = thtml;
      tcard.querySelector('.q-text').textContent = seg.subject || '';
      rv.appendChild(tcard);
    }

    var card = document.createElement('div'); card.className = 'review-card';
    var isOk = self.sel[item.n] === item.ans;
    var segName2 = self.segNameOf(item.seg);
    var html = '<div class="q-num">問題 ' + item.n + ' · ' + segLabel + ' ' + item.seg + (segName2 ? ' — ' + segName2 : '') + '</div>';
    html += '<p class="q-text jp" style="font-size:17px;margin:6px 0 10px"></p>';
    html += '<p style="margin:0 0 6px">' + t('yourAnswer') + '<strong>' + (self.sel[item.n] ? self.sel[item.n] + ' — ' : '未選択') + '</strong>' + (self.sel[item.n] ? '<span class="jp"></span>' : '') + '</p>';
    html += '<p style="margin:0 0 6px">' + t('correctAnswerIs') + '<strong>' + item.ans + ' — </strong><span class="jp"></span></p>';
    html += '<div class="verdict" style="font-weight:800;color:' + (isOk ? 'var(--ok)' : 'var(--bad)') + '">' + (isOk ? t('verdictOk') : t('verdictBad'));
    if(item.trap) html += t('caution') + item.trap;
    html += '</div>';
    html += '<p style="margin:8px 0 0"></p>';

    if(!isReading && item.seg !== lastSeg){
      lastSeg = item.seg;
      var segData = cfg.segments[item.seg];
      if(segData){
        if(segData.mp3) html += reviewAudioHtml(segData.mp3, t('replayListen') + segLabel.toLowerCase() + ' ' + item.seg);
        if(segData.lines){
          var tr = segData.lines.map(function(l){ return (typeof l === 'string') ? l : (l.text || ''); }).join('\n');
          html += '<div class="transcript jp"><strong>Transcript ' + segLabel.toLowerCase() + ' ' + item.seg + ':</strong>\n' + tr + '</div>';
        }
        html += viTrHtml(segData, t('translationWord') + ' ' + segLabel.toLowerCase() + ' ' + item.seg);
      }
    }

    if(!isReading && item.audio){
      html += reviewAudioHtml(item.audio, t('replayListen') + t('questionWord') + ' ' + item.n + t('audioSuffix'));
    }

    card.innerHTML = html;
    card.querySelector('.q-text').textContent = item.q;
    var spans = card.querySelectorAll('span.jp');
    if(self.sel[item.n] && spans[0]) spans[0].textContent = item.opts['1234'.indexOf(self.sel[item.n])];
    var ansSpan = spans[self.sel[item.n] ? 1 : 0];
    if(ansSpan) ansSpan.textContent = item.opts['1234'.indexOf(item.ans)];
    var ps = card.querySelectorAll('p');
    var __pe = ps[ps.length-1]; __pe.textContent = pickExpl(item); __pe.setAttribute('data-expl-idx', regExpl(item));
    if(!isReading && item.lines && item.lines.length){
      var qtr = document.createElement('div'); qtr.className = 'transcript jp';
      qtr.style.margin = '10px 0 0';
      qtr.innerHTML = '<strong>Transcript:</strong>\n' + item.lines.map(function(l){ return (typeof l === 'string') ? l : (l.text || ''); }).join('\n');
      card.appendChild(qtr);
      if(typeof viTrHtml === 'function'){
        var qholder = document.createElement('div');
        qholder.innerHTML = viTrHtml(item, 'Transcript の翻訳');
        var qvt = qholder.firstChild;
        if(qvt) card.appendChild(qvt);
      }
    }
    rv.appendChild(card);
  });

  var lb = el(this.p + 'LogBody'); lb.innerHTML = '';
  var wrong = cfg.questions.filter(function(q){ return self.sel[q.n] !== q.ans; });
  if(wrong.length === 0){
    var tr0 = document.createElement('tr');
    var td0 = document.createElement('td'); td0.colSpan = 3; td0.style.color = 'var(--ok)';
    td0.textContent = t('noMistakes') + this.qCount + t('noMistakesTail');
    tr0.appendChild(td0); lb.appendChild(tr0);
  } else {
    wrong.forEach(function(q){
      var tr = document.createElement('tr');
      var td1 = document.createElement('td'); td1.innerHTML = '<strong>' + t('questionWord') + ' ' + q.n + '</strong><br>' + t('yourChoice') + (self.sel[q.n] || '—') + t('correctIs') + q.ans;
      var td2 = document.createElement('td'); td2.textContent = q.trap;
      var td3 = document.createElement('td'); td3.textContent = pickExpl(q); td3.setAttribute('data-expl-idx', regExpl(q));
      tr.appendChild(td1); tr.appendChild(td2); tr.appendChild(td3);
      lb.appendChild(tr);
    });
  }
  this.renderPalette();
  box.scrollIntoView({behavior:'smooth', block:'center'});
};

ExamEngine.prototype.reset = function(){
  this.sel = {}; this.flag = {};
  this.current = 1; this.submitted = false; this.started = false;
  this.remain = this.cfg.timeSeconds; clearInterval(this.timerId); this.cancelAuto();
  if(this.hasAudio){
    this.plays = {};
    this.segNums.forEach(function(s){ this.plays[s] = 0; }.bind(this));
    this.qPlays = {};
    this.audioQ = 0;
    this.speaking = false;
    this.stopAudio();
  }
  this.pracPlays = {}; this.pracSeen = {}; this.showingPractice = null;
  this.revealed = {}; this.paused = false; this.audioKey = null; this.pendingSeek = null;
  var t = el(this.p+'Timer'); t.textContent = fmtT(this.remain); t.classList.remove('warn');
  el(this.p+'Result').classList.remove('show');
  el(this.p+'Review').innerHTML = '';
  var lb = el(this.p+'LogBody');
  if(lb) lb.innerHTML = '<tr><td colspan="3" style="color:var(--muted)">' + t('noDataYet') + '</td></tr>';
  var ex = el(this.p+'Exam'); ex.classList.add('hidden'); ex.style.display = '';
  var g = el(this.p+'Groups'); if(g) g.innerHTML = '';
  var h = el(this.p+'SubmitHint'); if(h) h.textContent = t('answeredCount') + '0 / ' + this.qCount + t('submitHintTail');
  var sp = el(this.p+'Start'); sp.classList.remove('hidden'); sp.style.display = '';
  var st = el(this.p+'StartStatus'); if(st) st.textContent = '';
  window.scrollTo({top:0, behavior:'smooth'});
};

// ---- Audio playback (listening days) ----
ExamEngine.prototype.refreshPlayUI = function(){
  if(!this.hasAudio) return;
  var self = this;
  this.segNums.forEach(function(s){ self.refreshOnePlayUI(s); });
  this.cfg.questions.forEach(function(q){ if(q.audio) self.refreshOneQPlayUI(q.n); });
  if(this.practice) this.practice.forEach(function(pr, idx){ if(pr.audio) self.refreshPracPlayUI(idx); });
};

ExamEngine.prototype.refreshPracPlayUI = function(idx){
  var btn = el(this.p + 'pPlayBtn' + idx), st = el(this.p + 'pPlayState' + idx);
  if(!btn || !st) return;
  if(this.speaking && this.audioQ===-(idx+1)){ btn.disabled = this.mode !== 'practice'; st.textContent = this.paused ? '一時停止中（押すと再開）' : '練習問題の音声を再生中…'; return; }
  btn.disabled = false;
  if(this.speaking){ st.textContent = this.currentAudioLabel() + t('playingNow'); return; }
  st.textContent = (this.pracPlays[idx]||0)>0 ? (t('playedTimes') + this.pracPlays[idx] + t('timesSuffix') + t('replaySuffix')) : '練習問題の音声はまだ再生していません。何回でも聞けます。';
};

ExamEngine.prototype.setPracPlayState = function(idx, msg){
  var st = el(this.p + 'pPlayState' + idx);
  if(st) st.textContent = msg;
};

// Practice audio is replayable in both modes (it is a worked example, and its
// own track announces the answer). Marked with a negative audioQ so the
// per-question play UI never confuses it with a scored question's audio.
// Practice mode: pressing the playing audio's button pauses/resumes it
// (pairs with the seek bar). Returns true when it handled the press.
ExamEngine.prototype.togglePause = function(key){
  if(this.mode !== 'practice' || !this.player || this.audioKey !== key) return false;
  if(this.paused){ this.paused = false; try{ this.player.play(); }catch(e){} }
  else { this.paused = true; try{ this.player.pause(); }catch(e){} }
  this.refreshPlayUI();
  return true;
};

ExamEngine.prototype.playPractice = function(idx, onEnded, auto){
  if(!this.practice) return;
  var item = this.practice[idx];
  if(!item || !item.audio) return;
  if(this.togglePause('prac' + idx)) return;
  if(this.speaking && this.audioQ===-(idx+1)) return;
  if(!auto) this.cancelAuto();
  this.audioQ = -(idx+1);
  this.audioSeg = 0;
  var self = this;
  this._play({
    key: 'prac' + idx,
    url: item.audio,
    onEnded: onEnded || (this.mode === 'real' && this.showingPractice === idx
      ? function(){ if(self.showingPractice === idx) self.exitPractice(); } : null),
    retryKey: this.id + '-prac' + idx,
    loadingLabel: '練習問題の音声',
    count: function(){ self.pracPlays[idx] = (self.pracPlays[idx]||0)+1; },
    setState: function(m){ self.setPracPlayState(idx, m); }
  });
};

ExamEngine.prototype.currentAudioLabel = function(){
  if(this.audioQ > 0) return '問題 ' + this.audioQ + ' の音声';
  if(this.audioQ < 0) return '練習問題の音声';
  return '音声 ' + this.audioSeg;
};

ExamEngine.prototype.refreshOnePlayUI = function(seg){
  var btn = el(this.p + 'playBtn' + seg), st = el(this.p + 'playState' + seg);
  if(!btn || !st) return;
  if(this.speaking && this.audioSeg===seg && !this.audioQ){ btn.disabled = this.mode !== 'practice'; st.textContent = this.paused ? '一時停止中（押すと再開）' : t('audioLabel') + ' ' + seg + '…'; return; }
  if(this.mode==='real' && this.plays[seg]>=1){ btn.disabled = true; st.textContent = t('audioLabel') + ' ' + seg + t('playedOnceReal'); return; }
  btn.disabled = false;
  if(this.speaking){ st.textContent = this.currentAudioLabel() + t('playingNowSeg') + seg + '.'; return; }
  st.textContent = this.plays[seg]>0 ? (t('playedTimes') + this.plays[seg] + t('timesSuffix') + (this.mode==='practice' ? t('replaySuffix') : '')) : t('notPlayedSeg') + seg + '.';
};

ExamEngine.prototype.refreshOneQPlayUI = function(n){
  var btn = el(this.p + 'qPlayBtn' + n), st = el(this.p + 'qPlayState' + n);
  if(!btn || !st) return;
  if(this.speaking && this.audioQ===n){ btn.disabled = this.mode !== 'practice'; st.textContent = this.paused ? '一時停止中（押すと再開）' : t('questionWord') + ' ' + n + t('playingQAudio'); return; }
  if(this.mode==='real' && (this.qPlays[n]||0)>=1){ btn.disabled = true; st.textContent = t('thisAudioPlayedOnce'); return; }
  btn.disabled = false;
  if(this.speaking){ st.textContent = this.currentAudioLabel() + t('playingNow'); return; }
  st.textContent = (this.qPlays[n]||0)>0 ? (t('playedTimes') + this.qPlays[n] + t('timesSuffix') + (this.mode==='practice' ? t('replaySuffix') : '')) : t('notPlayedQ');
};

ExamEngine.prototype.setPlayState = function(seg, msg){
  var st = el(this.p + 'playState' + seg);
  if(st) st.textContent = msg;
};

ExamEngine.prototype.setQPlayState = function(n, msg){
  var st = el(this.p + 'qPlayState' + n);
  if(st) st.textContent = msg;
};

ExamEngine.prototype.stopAudio = function(){
  if(this.playWatchdog){ clearTimeout(this.playWatchdog); this.playWatchdog = null; }
  if(this.player){
    var old = this.player; this.player = null;
    try{ old.onended = null; old.onerror = null; old.onplaying = null; old.pause(); try{ old.currentTime = 0; }catch(e2){} old.removeAttribute('src'); old.load(); }catch(e){}
  }
  this.speaking = false;
  this.paused = false;
  this.audioKey = null;
};

ExamEngine.prototype.playSegment = function(seg){
  if(typeof seg !== 'number') seg = this.cfg.questions[this.current-1].seg;
  if(this.togglePause('seg' + seg)) return;
  if(this.speaking && this.audioSeg===seg && !this.audioQ) return;
  if(this.mode==='real' && this.plays[seg]>=1) return;
  this.audioSeg = seg;
  this.audioQ = 0;
  var self = this;
  this._play({
    key: 'seg' + seg,
    url: this.cfg.segments[seg].mp3,
    retryKey: this.id + '-' + seg,
    loadingLabel: '音声 ' + seg,
    count: function(){ self.plays[seg]++; },
    setState: function(m){ self.setPlayState(seg, m); }
  });
};

ExamEngine.prototype.playQuestion = function(n, onEnded, auto){
  var item = this.cfg.questions[n-1];
  if(!item || !item.audio) return;
  if(this.togglePause('q' + n)) return;
  if(this.speaking && this.audioQ===n) return;
  if(!auto) this.cancelAuto();
  if(this.mode==='real' && (this.qPlays[n]||0)>=1) return;
  this.audioQ = n;
  this.audioSeg = 0;
  var self = this;
  this._play({
    key: 'q' + n,
    url: item.audio,
    retryKey: this.id + '-q' + n,
    loadingLabel: '問題 ' + n + ' の音声',
    count: function(){ self.qPlays[n] = (self.qPlays[n]||0)+1; },
    onEnded: onEnded,
    setState: function(m){ self.setQPlayState(n, m); }
  });
};

// Shared playback core for segment audio and per-question audio.
// o = {url, retryKey, loadingLabel, count(), setState(msg)}
ExamEngine.prototype._play = function(o){
  this.stopAudio();
  var a = new Audio();
  this.player = a;
  this.audioKey = o.key || null;
  this.paused = false;
  this.speaking = true; this.refreshPlayUI();
  var seekSelf = this;
  function onSeekMeta(){
    if(seekSelf.player !== a) return;
    if(seekSelf.pendingSeek && seekSelf.pendingSeek.key === o.key && isFinite(a.duration) && a.duration > 0){
      try{ a.currentTime = seekSelf.pendingSeek.frac * a.duration; }catch(e){}
      seekSelf.pendingSeek = null;
    }
    if(o.key) seekSelf.updateSeek(o.key, a);
  }
  if(a.addEventListener){
    a.addEventListener('timeupdate', function(){ if(seekSelf.player===a && o.key) seekSelf.updateSeek(o.key, a); });
    a.addEventListener('loadedmetadata', onSeekMeta);
    a.addEventListener('durationchange', onSeekMeta);
  }
  var self = this;
  var counted = false;
  a.onplaying = function(){
    if(self.player!==a) return;
    if(self.playWatchdog){ clearTimeout(self.playWatchdog); self.playWatchdog = null; }
    if(!counted){ counted = true; o.count(); }
  };
  a.onended = function(){
    if(self.player!==a) return;
    if(o.key) self.updateSeek(o.key, a);
    self.player = null; self.speaking = false; self.paused = false; self.audioKey = null;
    self.audioQ = 0;
    self.refreshPlayUI();
    if(o.onEnded) o.onEnded();
  };
  a.onerror = function(){
    if(self.player!==a || counted) return;
    if(self.playWatchdog){ clearTimeout(self.playWatchdog); self.playWatchdog = null; }
    self.player = null; self.speaking = false;
    self.refreshPlayUI();
    o.setState(t('audioLoadFail'));
  };
  var wdWaits = 0;
  function armStartWatchdog(){
    self.playWatchdog = setTimeout(function(){
      self.playWatchdog = null;
      if(self.player!==a || !self.speaking || counted) return;
      wdWaits++;
      var loading = false;
      try{ loading = (a.readyState > 0) || (a.networkState === 2) || (a.buffered && a.buffered.length > 0); }catch(e){}
      if(loading && wdWaits < 5){
        o.setState(t('loadingLabel') + o.loadingLabel + t('audioSlowNet'));
        armStartWatchdog();
        return;
      }
      if(!loading && wdWaits === 1 && typeof bjtAutoRetryOnce === 'function' && bjtAutoRetryOnce(o.retryKey)){
        self.stopAudio();
        self._play(o);
        o.setState(t('audioRetry'));
        return;
      }
      self.stopAudio();
      self.refreshPlayUI();
      o.setState(t('audioNotReady'));
    }, 8000);
  }
  bjtStartAudio(a, o.url, {
    isCurrent: function(){ return self.player===a; },
    arm: armStartWatchdog,
    onLoading: function(){ o.setState(t('loadingLabel') + o.loadingLabel + '…'); },
    onBlocked: function(){
      if(self.player!==a || counted) return;
      if(self.playWatchdog){ clearTimeout(self.playWatchdog); self.playWatchdog = null; }
      self.player = null; self.speaking = false;
      self.refreshPlayUI();
      o.setState(t('audioBlocked'));
    }
  });
};

// ---- HTML generation ----
ExamEngine.prototype.generateHTML = function(){
  var cfg = this.cfg;
  var p = this.p;
  var isReading = (cfg.type === 'dokkai');
  var dayNum = cfg.id.replace('day','');
  var suffix = this.idSuffix();

  var html = '';
  if(this.singleQ){
    html += '<style>'
      + '#examDay' + dayNum + ' .qcard{max-width:1020px;margin-left:auto;margin-right:auto}'
      + '#examDay' + dayNum + ' .seg-banner{max-width:1020px;margin-left:auto;margin-right:auto}'
      + '#examDay' + dayNum + ' .qcard img{max-height:45vh;max-height:45dvh;width:auto;max-width:100%}'
      + '</style>';
  }
  html += '<main class="wrap hidden" id="examDay' + dayNum + '">';

  html += '<div class="cbt-head"><div>';
  html += '<h1>' + cfg.title + '</h1>';
  html += '<div class="sub">' + (this.isDay ? (cfg.type==='dokkai' ? '読解' : cfg.type==='choudokkai' ? '聴読解' : '聴解') + ' · ' + this.qCount + '問' : cfg.subtitle) + '</div>';
  html += '<div class="mode-row"><span class="lbl" data-i18n="mode">モード：</span>';
  if(this.hasAudio){
    html += '<button class="mode-btn active" data-i18n="modeReal" id="modeReal' + suffix + '">本番 — 音声は1回だけ再生</button>';
    html += '<button class="mode-btn" data-i18n="modePractice" id="modePrac' + suffix + '">練習 — 聞き直し可能</button>';
  } else {
    html += '<button class="mode-btn active" data-i18n="modeRealShort" id="modeReal' + suffix + '">本番</button>';
    html += '<button class="mode-btn" data-i18n="modePracShort" id="modePrac' + suffix + '">練習</button>';
  }
  html += '</div></div>';
  html += '<div class="cbt-timer"><div class="t" id="' + p + 'Timer">' + fmtT(cfg.timeSeconds) + '</div>';
  html += '<div class="lbl" data-i18n="remainingTime">残り時間</div></div></div>';

  html += '<section class="start-panel" id="' + p + 'Start">';
  html += '<h2 data-i18n="startGuide">受験の案内 — 開始を押す前に読んでください</h2>';
  html += '<div class="start-grid"><div>';
  html += cfg.instructions || '';
  html += '<p style="margin-top:14px"><button class="btn btn-primary" id="' + p + 'StartBtn" type="button" style="font-size:16px" data-i18n="start">開始</button></p>';
  html += '<p class="start-status" id="' + p + 'StartStatus" role="status" aria-live="polite"></p>';
  html += '<p class="note js-warn" id="' + p + 'JsWarn" data-i18n="pageLoading">ページを読み込み中…</p>';
  html += '</div><div>';
  if(cfg.candidateInfo){
    html += '<div class="candidate" aria-label="試験情報">';
    var ci = cfg.candidateInfo;
    html += '<div><span data-i18n="subject">科目</span><b class="jp">' + (ci.subject||'') + '</b></div>';
    html += '<div><span data-i18n="qCount">問題数</span><b>' + (ci.questionInfo||'') + '</b></div>';
    html += '<div><span data-i18n="timeLabel">時間</span><b>' + (ci.time||'') + '</b></div>';
    if(ci.format) html += '<div><span data-i18n="formatLabel">形式</span><b class="jp">' + ci.format + '</b></div>';
    html += '</div>';
  }
  if(cfg.tips) html += '<div class="note" style="margin-top:14px">' + cfg.tips + '</div>';
  html += '</div></div></section>';

  html += '<section id="' + p + 'Exam" class="hidden"><div class="cbt-layout">';
  html += '<aside class="palette"><h3 data-i18n="qList">問題一覧</h3>';
  html += '<div class="count" id="' + p + 'PalCount">回答済み 0 / ' + this.qCount + '</div>';
  html += '<div class="pal-grid" id="' + p + 'PalGrid"></div>';
  html += '<div class="legend"><span><i style="background:var(--card)"></i><span data-i18n="unanswered">未回答</span></span>';
  html += '<span><i style="background:var(--ok);border-color:var(--ok)"></i><span data-i18n="answeredMark">選択済み</span></span>';
  html += '<span><i style="background:var(--card);outline:3px solid var(--accent);outline-offset:-1px"></i><span data-i18n="showing">表示中</span></span>';
  html += '<span data-i18n="flaggedMark">⚑ フラグ済み</span></div>';
  html += '<button class="btn btn-primary submit-wide" id="' + p + 'SubmitBtnSide" type="button" data-i18n="submit">提出</button>';
  html += '<div class="kbd-hint" data-i18n-html="kbdHint">ショートカット：<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> で答えを選択 · <kbd>←</kbd> <kbd>→</kbd> で問題を移動</div>';
  html += '</aside>';
  html += '<div class="cbt-main"><div id="' + p + 'Groups"></div>';
  html += '<div class="cbt-footnav">';
  html += '<button class="nav-btn" id="' + p + 'PrevBtn" type="button" data-i18n="prevQ">← 前の問題</button>';
  html += '<span class="foot-status" id="' + p + 'FootStatus">問題 1 / ' + this.qCount + '</span>';
  html += '<button class="nav-btn primary" id="' + p + 'NextBtn" type="button" data-i18n="nextQ">次の問題 →</button>';
  html += '</div></div></div>';
  html += '<div id="' + p + 'CountChip" style="display:none;position:fixed;right:16px;bottom:16px;z-index:60;color:#fff;padding:8px 14px;border-radius:999px;font-weight:700;font-size:14px;box-shadow:0 4px 14px rgba(0,0,0,.25)"></div>';
  html += '<div class="d1-submitbar">';
  html += '<p id="' + p + 'SubmitHint">回答済み 0 / ' + this.qCount + ' — 回答が終わったら「提出」を押して採点しましょう。</p>';
  html += '<button class="btn btn-primary" id="' + p + 'SubmitBtnBottom" type="button" style="font-size:16px;padding:14px 34px" data-i18n="submit">提出</button>';
  html += '</div></section>';

  html += '<section class="result-panel" id="' + p + 'Result">';
  html += '<div class="big" id="' + p + 'ScoreBig">0 / ' + this.qCount + '</div>';
  html += '<h2 id="' + p + 'ScoreTitle">結果</h2>';
  html += '<p id="' + p + 'ScoreDetail"></p>';
  html += '<p style="font-size:14px" data-i18n="resultDetailNote">各問題の詳細（解説付き）とミスノートはすぐ下にあります。</p>';
  html += '<button class="btn" style="background:#fff;color:#14365e;margin-top:10px" id="' + p + 'ResetBtn" data-i18n="retry">↺ もう一度</button>';
  html += '</section>';
  html += '<div id="' + p + 'Review"></div>';

  html += '<h2 class="section-title" data-i18n="mistakeNote">ミスノート</h2>';
  html += '<p class="section-sub" data-i18n="mistakeNoteSub">提出後、間違えた問題がここに自動で一覧表示されます。</p>';
  html += '<div class="card" style="padding:6px 6px"><div class="log-wrap">';
  html += '<table class="log"><thead><tr><th style="width:70px" data-i18n="questionWord">問題</th><th style="width:180px" data-i18n="logColTrap">注意点の種類</th><th data-i18n="logColPoint">覚えるポイント</th></tr></thead>';
  html += '<tbody id="' + p + 'LogBody"><tr><td colspan="3" style="color:var(--muted)">データはまだありません — 上で提出すると、ミスノートに間違えた問題が自動で入ります。</td></tr></tbody>';
  html += '</table></div></div>';

  if(cfg.footerNote) html += '<p class="footer-note">' + cfg.footerNote + '</p>';
  html += '</main>';

  html += '<div class="modal-overlay" id="' + p + 'Modal" role="dialog" aria-modal="true">';
  html += '<div class="modal"><h3 data-i18n="submitConfirm">提出しますか？</h3>';
  html += '<p id="' + p + 'ModalText"></p>';
  html += '<div class="row">';
  html += '<button class="btn btn-ghost" id="' + p + 'ModalCancel" type="button" data-i18n="continueBtn">続ける</button>';
  html += '<button class="btn btn-primary" id="' + p + 'ModalConfirm" type="button" data-i18n="submit">提出</button>';
  html += '</div></div></div>';

  return html;
};

ExamEngine.prototype.bindEvents = function(){
  var self = this;
  var p = this.p;
  var startBtn = el(p + 'StartBtn');
  if(startBtn) startBtn.addEventListener('click', function(){ self.start(); });
  var submitSide = el(p + 'SubmitBtnSide');
  if(submitSide) submitSide.addEventListener('click', function(){ self.askSubmit(); });
  var submitBottom = el(p + 'SubmitBtnBottom');
  if(submitBottom) submitBottom.addEventListener('click', function(){ self.askSubmit(); });
  var modalConfirm = el(p + 'ModalConfirm');
  if(modalConfirm) modalConfirm.addEventListener('click', function(){ self.confirmSubmit(); });
  var modalCancel = el(p + 'ModalCancel');
  if(modalCancel) modalCancel.addEventListener('click', function(){ self.closeModal(); });
  var resetBtn = el(p + 'ResetBtn');
  if(resetBtn) resetBtn.addEventListener('click', function(){ self.reset(); });
  var prevBtn = el(p + 'PrevBtn');
  if(prevBtn) prevBtn.addEventListener('click', function(){ self.gotoQ(self.current-1); });
  var nextBtn = el(p + 'NextBtn');
  if(nextBtn) nextBtn.addEventListener('click', function(){ self.gotoQ(self.current+1); });

  var suffix = this.idSuffix();
  var modeReal = el('modeReal' + suffix);
  if(modeReal) modeReal.addEventListener('click', function(){ self.setMode('real'); });
  var modePrac = el('modePrac' + suffix);
  if(modePrac) modePrac.addEventListener('click', function(){ self.setMode('practice'); });

  var jsWarn = el(p + 'JsWarn');
  if(jsWarn) jsWarn.style.display = 'none';

  document.addEventListener('keydown', function(e){
    if(currentExam!==self.id || !self.started || self.submitted) return;
    var modal = el(self.p + 'Modal');
    if(modal && (modal.classList.contains('show') || modal.style.display==='flex')) return;
    var k = e.key.toLowerCase();
    if(['1','2','3','4'].indexOf(k)>=0){ self.pick(self.current, k); }
    else if(['a','b','c','d'].indexOf(k)>=0){ self.pick(self.current, String('abcd'.indexOf(k)+1)); }
    else if(e.key==='ArrowRight'){ self.gotoQ(self.current+1); }
    else if(e.key==='ArrowLeft'){ self.gotoQ(self.current-1); }
  });
};

// ---- Static initialization ----
function initAllExams(){
  var container = el('examContainer');
  if(!container) return;

  var ids = Object.keys(window.EXAM_DAYS);
  ids.sort(function(a,b){
    var na = parseInt(a.replace('day',''),10);
    var nb = parseInt(b.replace('day',''),10);
    return na - nb;
  });

  ids.forEach(function(id){
    var cfg = window.EXAM_DAYS[id];
    var engine = new ExamEngine(cfg);
    engines[id] = engine;
    container.insertAdjacentHTML('beforeend', engine.generateHTML());
    engine.bindEvents();
  });
}

window.examEngines = engines;
window.initAllExams = initAllExams;

window.getExamEngine = function(id){ return engines[id]; };

})();
