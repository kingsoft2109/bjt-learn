# Trang Ngữ pháp BJT — ngu-phap.html

## File cần push vào repo kingsoft2109/bjt-learn
- `ngu-phap.html` (ở root, ngang hàng tu-vung.html)
- `data/grammar.json` — 80 thẻ, 8 nhóm x 10
- `data/grammar-exercises.json` — 80 câu trắc nghiệm, 8 nhóm x 10
- `data/grammar.js` — bản JS của 2 file JSON trên (để trang chạy cả khi mở file://, trang load file này)

## Tính năng
- Flashcard lật 3D giống tu-vung.html: mặt trước = mẫu ngữ pháp, mặt sau = cấu trúc nối + nghĩa VI + ví dụ JP + dịch VI
- 🔊 Nghe ví dụ bằng Web Speech API (ja-JP), không cần file audio
- Tìm kiếm toàn bộ 80 mẫu, xáo trộn thẻ, lọc "chỉ hiện chưa thuộc"
- Đánh dấu Đã thuộc, lưu localStorage (key: bjt-grammar-known-v1), thanh tiến độ x/80
- Quiz trắc nghiệm điền khuyết theo nhóm: chấm tức thì, hiện giải thích tiếng Việt, khóa đáp án sau khi chọn — giống hệt vocab-exercises

## Tích hợp menu (làm sau khi push, sửa ở các trang cũ)
Thêm 1 pill `文法カード` trỏ tới `ngu-phap.html` vào pillnav của:
index.html, de-thi.html, gym.html, tu-vung.html, video.html
Trang ngu-phap.html đã có sẵn pill này ở trạng thái active.

## Dữ liệu
80 mẫu chia 8 chủ đề: Kính ngữ nâng cao / Báo cáo-Họp / Điều kiện / Bị động-Sai khiến / Email thương mại / Nhượng bộ-Tương phản / Kết luận-Nhấn mạnh / Quán dụng ngữ business.
Nguồn: đề mẫu BJT chính thức, BJT 読解 実力養成問題集, 新完全マスター N1/N2, 敬語の指針.
Lưu ý: BJT không công bố syllabus chính thức.
