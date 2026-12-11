/* ============ MEDIA BASE URL (Cloudflare R2) ============
   Từ 11/12/2026 media (video/audio/ảnh/PDF trong assets/) không còn nằm
   trong repo GitHub Pages (vượt trần 1 GB) mà ở Cloudflare R2 bucket
   bjt-media, giữ nguyên key assets/... Dữ liệu JSON vẫn ghi đường dẫn
   tương đối "assets/..." (hợp đồng dùng chung web + Android); phía web
   ghép tiền tố mediaBaseUrl khi tải bằng bjtMediaUrl().

   Nguồn cấu hình chính là data/config.json (Android cũng đọc file này).
   Giá trị mặc định dưới đây là bản sao của config hiện tại để media tải
   đúng ngay cả trước khi fetch config xong hoặc khi fetch lỗi; khi đổi
   domain media (vd mua tên miền riêng), sửa data/config.json là đủ cho
   các lần tải sau, đồng thời cập nhật giá trị mặc định này. */
(function(){
  var base = 'https://pub-de05ee4ef22c4464aedf23f869201289.r2.dev/';
  window.BJT_MEDIA_BASE = base;
  window.bjtMediaUrl = function(path){
    if(!path || typeof path !== 'string') return path;
    if(/^(https?:|blob:|data:)/i.test(path)) return path;
    if(path.indexOf('assets/') === 0) return window.BJT_MEDIA_BASE + path;
    return path;
  };
  /* Chuỗi HTML trong JSON (trường mat) chứa <img src="assets/...">:
     viết lại tiền tố trước khi chèn innerHTML. */
  window.bjtMediaHtml = function(html){
    if(!html || typeof html !== 'string') return html;
    return html.replace(/(src|href)=(["'])assets\//g,
      '$1=$2' + window.BJT_MEDIA_BASE + 'assets/');
  };
  try{
    fetch('data/config.json').then(function(r){
      if(!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function(cfg){
      if(cfg && typeof cfg.mediaBaseUrl === 'string' && /^https:\/\//.test(cfg.mediaBaseUrl)){
        window.BJT_MEDIA_BASE = cfg.mediaBaseUrl.replace(/\/?$/, '/');
      }
    }).catch(function(){ /* giữ giá trị mặc định */ });
  }catch(e){}
  /* Thẻ media hardcode trong HTML dùng data-media-src / data-media-href
     để trình duyệt không tải đường dẫn tương đối cũ trước khi JS chạy. */
  function applyDomMedia(){
    var els = document.querySelectorAll('[data-media-src]');
    for(var i = 0; i < els.length; i++){
      els[i].src = window.bjtMediaUrl(els[i].getAttribute('data-media-src'));
    }
    var links = document.querySelectorAll('a[data-media-href]');
    for(var j = 0; j < links.length; j++){
      links[j].href = window.bjtMediaUrl(links[j].getAttribute('data-media-href'));
    }
  }
  if(document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', applyDomMedia);
  }else{
    applyDomMedia();
  }
})();
