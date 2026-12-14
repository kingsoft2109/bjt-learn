/* Palette grouping (Dang, 14 Dec 2026): the compact 問題一覧 showed bare
   numbers, so it was impossible to tell which Part/section a question
   belonged to, and the 練習 screen still highlighted a scored question
   number. This decorator regroups every .pal-grid (mock engines in
   de-thi.html / gym.html and the shared Day engine) under Part + section
   headers, marks the current section, and shows 練習 as an unnumbered
   chip instead of a numbered question. Buttons keep their listeners. */
(function(){
'use strict';
var SEC_NAMES = {
  1: ['場面把握','発言聴解','総合聴解'],
  2: ['状況把握','資料聴読解','総合聴読解'],
  3: ['語彙・文法','表現読解','総合読解']
};
var PART_JP = {1:'聴解',2:'聴読解',3:'読解'};
/* Section index (0-2) for a scored question number. 80-question mocks use
   the real BJT structure; Mock 01 is the 40-question short form. */
function secIdx(part, n, maxN){
  if(maxN > 40){
    var base = (part - 1) * 25 + (part === 3 ? 5 : 0);
    var r = n - base; /* 1..25 within part (part 3: 51..80 -> 1..30) */
    if(part === 3) return r <= 10 ? 0 : (r <= 20 ? 1 : 2);
    return r <= 5 ? 0 : (r <= 15 ? 1 : 2);
  }
  if(part === 1) return n <= 3 ? 0 : (n <= 6 ? 1 : 2);
  if(part === 2) return n <= 15 ? 0 : (n <= 21 ? 1 : 2);
  return n <= 28 ? 0 : (n <= 32 ? 1 : 2);
}
function visible(el){
  return el && el.offsetParent !== null && getComputedStyle(el).display !== 'none';
}
function practiceShowing(palette){
  /* A visible practice card in the same exam section, or a footer status
     announcing the unscored 練習 screen. */
  var sec = palette.closest('section') || document;
  var cards = sec.querySelectorAll('.practice-card');
  for(var i=0;i<cards.length;i++){ if(visible(cards[i])) return cards[i]; }
  var foots = sec.querySelectorAll('[id$="FootStatus"]');
  for(var j=0;j<foots.length;j++){
    if(/^練習（採点対象外）/.test(foots[j].textContent || '')) return foots[j];
  }
  return null;
}
function groupPalette(grid){
  var palette = grid.closest('.palette') || grid.parentElement;
  var title = palette ? palette.querySelector('h3') : null;
  var titleText = title ? title.textContent : '';
  var partM = titleText.match(/第([123])部/);
  var btns = Array.prototype.slice.call(grid.querySelectorAll(':scope > .pal-btn, :scope .pal-sec-grid > .pal-btn'));
  if(!btns.length) return;
  var prac = practiceShowing(palette);
  var nums = btns.map(function(b){ return parseInt((b.querySelector('.pnum')||{}).textContent, 10) || 0; });
  var maxN = Math.max.apply(null, nums);
  var curBtn = null;
  btns.forEach(function(b){ if(b.classList.contains('current')) curBtn = b; });

  /* Build the grouping signature; skip work when nothing changed. */
  var sigParts = [titleText.replace(/·.*$/, ''), prac ? 'prac' : 'q'];
  btns.forEach(function(b){
    sigParts.push((b.querySelector('.pnum')||{}).textContent + (b.classList.contains('current')?'*':'') +
      (b.classList.contains('answered')?'a':'') + (b.classList.contains('correct')?'c':'') +
      (b.classList.contains('wrong')?'w':'') + (b.disabled?'d':''));
  });
  var sig = sigParts.join('|');
  if(grid.dataset.palSig === sig) return;
  grid.dataset.palSig = sig;

  var frag = document.createDocumentFragment();
  var curSecLabel = null;

  if(partM){
    var part = parseInt(partM[1], 10);
    /* Part strip: all three parts, current one highlighted. */
    var strip = document.createElement('div');
    strip.className = 'pal-part-strip';
    [1,2,3].forEach(function(p){
      var s = document.createElement('span');
      s.className = 'pal-part-chip' + (p === part ? ' pal-part-now' : '');
      s.textContent = '第' + p + '部 ' + PART_JP[p];
      strip.appendChild(s);
    });
    frag.appendChild(strip);

    var groups = [[],[],[]];
    btns.forEach(function(b, i){ groups[secIdx(part, nums[i], maxN)].push(b); });
    /* Which section is 練習 for? Read it off the practice card label. */
    var pracSec = -1;
    if(prac){
      var txt = prac.textContent || '';
      var m = txt.match(/第([123])セクション/);
      if(m) pracSec = parseInt(m[1], 10) - 1;
      else {
        SEC_NAMES[part].forEach(function(nm, i){ if(txt.indexOf(nm) >= 0) pracSec = i; });
      }
      if(pracSec < 0 && curBtn) pracSec = secIdx(part, parseInt(curBtn.querySelector('.pnum').textContent, 10), maxN);
    }
    groups.forEach(function(gb, si){
      if(!gb.length) return;
      var head = document.createElement('div');
      head.className = 'pal-sec-head';
      var isCur = prac ? (si === pracSec)
        : gb.some(function(b){ return b === curBtn; });
      if(isCur){ head.classList.add('pal-sec-now'); curSecLabel = '第' + (si+1) + 'セクション ' + SEC_NAMES[part][si]; }
      head.innerHTML = '<span class="pal-sec-name"></span>' +
        (isCur ? '<span class="pal-now-chip">現在</span>' : '');
      head.querySelector('.pal-sec-name').textContent =
        '第' + part + '部 ' + PART_JP[part] + ' · 第' + (si+1) + 'セクション ' + SEC_NAMES[part][si];
      frag.appendChild(head);
      var row = document.createElement('div');
      row.className = 'pal-sec-grid';
      if(prac && si === pracSec){
        var chip = document.createElement('span');
        chip.className = 'pal-prac-chip current';
        chip.textContent = '練習';
        chip.title = '練習（採点対象外）';
        row.appendChild(chip);
      }
      gb.forEach(function(b){
        if(prac) b.classList.remove('current');
        row.appendChild(b);
      });
      frag.appendChild(row);
    });
    if(title && curSecLabel){
      var want = '問題一覧 — 第' + part + '部（' + PART_JP[part] + '）· ' + curSecLabel + (prac ? ' · 練習' : '');
      if(title.textContent !== want) title.textContent = want;
    }
  } else {
    /* Daily Days / shared engine: group by セット (plabel carries it). */
    var order = [], byKey = {};
    btns.forEach(function(b){
      var lb = (b.querySelector('.plabel') || {}).textContent || '';
      var key = lb || 'セット';
      if(!byKey[key]){ byKey[key] = []; order.push(key); }
      byKey[key].push(b);
    });
    var pracKey = null;
    if(prac){
      var ptxt = prac.textContent || '';
      order.forEach(function(k){
        var fmt = k.split('·').pop().trim();
        if(fmt && ptxt.indexOf(fmt) >= 0) pracKey = k;
      });
      if(!pracKey && curBtn){
        order.forEach(function(k){ if(byKey[k].indexOf(curBtn) >= 0) pracKey = k; });
      }
    }
    order.forEach(function(k){
      var gb = byKey[k];
      var head = document.createElement('div');
      head.className = 'pal-sec-head';
      var isCur = prac ? (k === pracKey) : gb.some(function(b){ return b === curBtn; });
      if(isCur) head.classList.add('pal-sec-now');
      head.innerHTML = '<span class="pal-sec-name"></span>' +
        (isCur ? '<span class="pal-now-chip">現在</span>' : '');
      head.querySelector('.pal-sec-name').textContent = k;
      frag.appendChild(head);
      var row = document.createElement('div');
      row.className = 'pal-sec-grid';
      if(prac && k === pracKey){
        var chip = document.createElement('span');
        chip.className = 'pal-prac-chip current';
        chip.textContent = '練習';
        chip.title = '練習（採点対象外）';
        row.appendChild(chip);
      }
      gb.forEach(function(b){
        if(prac) b.classList.remove('current');
        row.appendChild(b);
      });
      frag.appendChild(row);
    });
  }
  grid.innerHTML = '';
  grid.appendChild(frag);
}
var scheduled = false;
function regroupAll(){
  if(scheduled) return;
  scheduled = true;
  requestAnimationFrame(function(){
    scheduled = false;
    document.querySelectorAll('.pal-grid').forEach(function(g){
      try{ groupPalette(g); }catch(e){}
    });
  });
}
document.addEventListener('DOMContentLoaded', function(){
  regroupAll();
  new MutationObserver(regroupAll).observe(document.body,
    {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:['class','style']});
});
})();
