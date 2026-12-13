/* Practice-mode tools for the inline mock engines (mock1-5, mock7-9) in
   gym.html / de-thi.html. Daily Days + mock6 use js/exam-engine.js, which
   has the same features built in; this file deliberately skips
   #examContainer so nothing is injected twice.

   Practice mode only (Dang, 13 Dec 2026):
   - a seek bar for the currently playing audio (drag freely, pause/resume);
   - a per-question "答えを見る" button revealing answer + explanation +
     transcript in place, without submitting.
   Real/test mode: the bar stays hidden, no reveal buttons are injected,
   and seeking is refused. */
(function(){
'use strict';
if(window.__bjtPracticeTools) return;

var MOCKS = [
  { pfx:'mk',  main:'examMock1' }, { pfx:'mk2', main:'examMock2' },
  { pfx:'mk3', main:'examMock3' }, { pfx:'mk4', main:'examMock4' },
  { pfx:'mk5', main:'examMock5' }, { pfx:'mk7', main:'examMock7' },
  { pfx:'mk8', main:'examMock8' }, { pfx:'mk9', main:'examMock9' }
];

function mockState(m){
  var main = document.getElementById(m.main);
  if(!main || main.classList.contains('hidden')) return null;
  return {
    mode: window[m.pfx + 'Mode'],
    started: !!window[m.pfx + 'Started'],
    finished: !!window[m.pfx + 'Finished'],
    questions: window[m.pfx + 'Questions'] || [],
    groups: window[m.pfx + 'Groups'] || []
  };
}
function activePracticeMock(){
  for(var i=0;i<MOCKS.length;i++){
    var st = mockState(MOCKS[i]);
    if(st && st.mode === 'practice' && st.started && !st.finished) return { mock:MOCKS[i], st:st };
  }
  return null;
}

/* Track every Audio the inline engines create so the seek bar can drive it. */
var lastAudio = null;
var OrigAudio = window.Audio;
if(OrigAudio){
  var TrackedAudio = function(src){
    var a = src ? new OrigAudio(src) : new OrigAudio();
    lastAudio = a;
    return a;
  };
  TrackedAudio.prototype = OrigAudio.prototype;
  window.Audio = TrackedAudio;
}

var bar = null, seekEl = null, timeEl = null, playBtn = null;
function fmtClock(sec){
  if(!isFinite(sec) || sec < 0) sec = 0;
  var m = Math.floor(sec/60), ss = Math.floor(sec%60);
  return m + ':' + (ss < 10 ? '0' : '') + ss;
}
function ensureBar(){
  if(bar) return bar;
  bar = document.createElement('div');
  bar.id = 'bjtSeekBar';
  bar.style.cssText = 'display:none;position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:70;' +
    'background:rgba(20,54,94,.95);color:#fff;padding:10px 16px;border-radius:999px;' +
    'box-shadow:0 6px 20px rgba(0,0,0,.3);align-items:center;gap:10px;max-width:94vw';
  playBtn = document.createElement('button');
  playBtn.type = 'button'; playBtn.textContent = '⏸';
  playBtn.setAttribute('aria-label', '一時停止／再開');
  playBtn.style.cssText = 'background:#fff;color:#14365e;border:0;border-radius:999px;width:34px;height:34px;font-size:15px;cursor:pointer;flex:none';
  playBtn.addEventListener('click', function(){
    if(!activePracticeMock() || !lastAudio) return;
    if(lastAudio.paused){ try{ lastAudio.play(); }catch(e){} }
    else { try{ lastAudio.pause(); }catch(e){} }
    refreshBar();
  });
  seekEl = document.createElement('input');
  seekEl.type = 'range'; seekEl.min = '0'; seekEl.max = '1000'; seekEl.value = '0'; seekEl.step = '1';
  seekEl.className = 'seek-bar';
  seekEl.setAttribute('aria-label', '音声の再生位置');
  seekEl.style.cssText = 'width:min(320px,58vw)';
  seekEl.addEventListener('input', function(){
    if(!activePracticeMock() || !lastAudio) return; /* never seek in test mode */
    var dur = lastAudio.duration;
    if(isFinite(dur) && dur > 0){
      lastAudio.currentTime = (Number(seekEl.value)/1000) * dur;
      refreshBar(true);
    }
  });
  timeEl = document.createElement('span');
  timeEl.style.cssText = 'font-variant-numeric:tabular-nums;font-size:13px;white-space:nowrap';
  timeEl.textContent = '0:00 / 0:00';
  bar.appendChild(playBtn); bar.appendChild(seekEl); bar.appendChild(timeEl);
  document.body.appendChild(bar);
  return bar;
}
function refreshBar(keepSeek){
  ensureBar();
  var ap = activePracticeMock();
  var show = !!(ap && lastAudio && (lastAudio.src || lastAudio.currentSrc));
  bar.style.display = show ? 'flex' : 'none';
  if(!show) return;
  var dur = isFinite(lastAudio.duration) ? lastAudio.duration : 0;
  if(!keepSeek && document.activeElement !== seekEl){
    seekEl.value = dur > 0 ? String(Math.round(1000 * (lastAudio.currentTime||0) / dur)) : '0';
  }
  timeEl.textContent = fmtClock(lastAudio.currentTime||0) + ' / ' + fmtClock(dur);
  playBtn.textContent = lastAudio.paused ? '▶' : '⏸';
}

/* Per-question answer reveal, injected into mock question cards. */
function fillPanel(panel, item, groups){
  panel.innerHTML = '';
  var ansLine = document.createElement('p');
  ansLine.style.cssText = 'margin:0 0 6px;font-weight:700';
  ansLine.appendChild(document.createTextNode('正解：' + item.ans + ' — '));
  var as = document.createElement('span'); as.className = 'jp';
  as.textContent = (item.opts || [])['1234'.indexOf(item.ans)] || '';
  ansLine.appendChild(as);
  panel.appendChild(ansLine);
  if(item.spokenStem || item.spokenOptions){
    var stem = document.createElement('p'); stem.className = 'jp';
    stem.style.cssText = 'margin:0 0 6px'; stem.textContent = item.q || '';
    panel.appendChild(stem);
    var ol = document.createElement('div'); ol.className = 'jp';
    ol.style.cssText = 'margin:0 0 6px;white-space:pre-line';
    ol.textContent = (item.opts||[]).map(function(o,i){ return (i+1) + '. ' + o; }).join('\n');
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
  var grp = null;
  for(var i=0;i<groups.length;i++){ if(groups[i].id === item.g) grp = groups[i]; }
  var trSrc = (item.lines && item.lines.length) ? item : (grp && grp.lines && grp.lines.length ? grp : null);
  if(trSrc){
    var tr = document.createElement('div'); tr.className = 'transcript jp';
    tr.style.margin = '6px 0 0';
    var hd = document.createElement('strong'); hd.textContent = 'Transcript:';
    tr.appendChild(hd);
    tr.appendChild(document.createTextNode('\n' + trSrc.lines.map(function(l){
      return (typeof l === 'string') ? l : (l.text || '');
    }).join('\n')));
    panel.appendChild(tr);
    if(typeof viTrHtml === 'function'){
      var holder = document.createElement('div');
      holder.innerHTML = viTrHtml(trSrc, 'Transcript の翻訳');
      if(holder.firstChild) panel.appendChild(holder.firstChild);
    }
  }
}
function scanReveals(){
  MOCKS.forEach(function(m){
    var main = document.getElementById(m.main);
    if(!main) return;
    var st = mockState(m);
    var practice = !!(st && st.mode === 'practice' && st.started && !st.finished);
    var injected = main.querySelectorAll('.pt-reveal-btn,.pt-reveal-panel');
    if(!practice){
      for(var i=0;i<injected.length;i++) injected[i].parentNode.removeChild(injected[i]);
      return;
    }
    var cards = main.querySelectorAll('.qcard');
    for(var c=0;c<cards.length;c++){
      var card = cards[c];
      if(card.classList.contains('practice-card')) continue;
      var mm = new RegExp('^' + m.pfx + 'qcard-(\\d+)$').exec(card.id || '');
      if(!mm || card.querySelector('.pt-reveal-btn')) continue;
      var item = st.questions[Number(mm[1]) - 1];
      if(!item) continue;
      (function(card, item, groups){
        var btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'pt-reveal-btn reveal-btn nav-btn';
        btn.style.cssText = 'margin:12px 22px 16px';
        btn.textContent = '答えを見る';
        var panel = document.createElement('div');
        panel.className = 'pt-reveal-panel reveal-panel';
        panel.style.cssText = 'display:none;margin:0 22px 16px;padding:12px 14px;border:1px solid var(--line);border-radius:10px';
        btn.addEventListener('click', function(ev){
          ev.stopPropagation();
          var open = panel.style.display === 'none';
          if(open) fillPanel(panel, item, groups);
          panel.style.display = open ? '' : 'none';
          btn.textContent = open ? '答えを隠す' : '答えを見る';
        });
        card.appendChild(btn); card.appendChild(panel);
      })(card, item, st.groups);
    }
  });
}

function tick(){ refreshBar(); scanReveals(); }
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick);
else tick();
setInterval(tick, 600);

window.__bjtPracticeTools = {
  trackedAudio: function(){ return lastAudio; },
  practiceActive: function(){ return !!activePracticeMock(); },
  refresh: tick
};
})();
