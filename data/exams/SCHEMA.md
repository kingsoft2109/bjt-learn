# Chuẩn JSON cho Luyện đề theo ngày (Daily Practice) — dùng chung Web + Android

## 1. File danh sách (manifest): `data/exams/days.json`

Đây là **nguồn sự thật duy nhất** về danh sách các ngày luyện tập.
Web (`gym.html` và các trang shell khác) tải file này trước để biết có những ngày nào,
Android app cũng tải file này để dựng danh sách động — không bên nào hardcode danh sách ngày nữa.

URL live: `https://kingsoft2109.github.io/bjt-learn/data/exams/days.json`

```jsonc
{
  "schemaVersion": 1,
  "kind": "bjt.dailyPracticeIndex",
  "generatedAt": "2026-12-02",
  "baseUrl": "https://kingsoft2109.github.io/bjt-learn/", // cộng với dataUrl/media để ra URL tuyệt đối
  "totalDays": 32,
  "totalQuestions": 372,
  "days": [
    {
      "day": 1,                    // số ngày, int, tăng dần
      "id": "day1",                // id ổn định, dùng làm key ở mọi nền tảng
      "tag": "ngay-1",             // hash tag trên web: gym.html#ngay-1
      "type": "choukai",           // choukai | choudokkai | dokkai
      "typeLabel": { "ja": "聴解", "vi": "Nghe hiểu", "en": "Listening" },
      "title": "第1回 — 診断テスト 聴解",   // text thuần, đã bỏ HTML
      "titleHtml": "第1回 — 診断テスト <span class=\"jp\">聴解</span>", // bản gốc cho web
      "subtitle": "…",
      "timeSeconds": 2100,
      "timeMinutes": 35,
      "questionCount": 9,          // đã được script kiểm chứng == số câu trong file ngày
      "segmentCount": 3,
      "segLabel": "セット",
      "segments": [ { "index": 1, "title": "セット1 — …", "mp3": "assets/day1-seg1.mp3" } ], // mp3 có thể null (đề đọc)
      "ansFormat": "letter",       // xem mục 3
      "media": { "audio": ["assets/…mp3"], "images": [] },  // mọi file media của ngày, để app prefetch/cache
      "dataUrl": "data/exams/day1.json",  // đường dẫn tương đối tới file dữ liệu của ngày
      "hasJs": true,               // còn tồn tại bản .js legacy cho web hay không (app bỏ qua field này)
      "sizeBytes": 12345
    }
  ]
}
```

## 2. File dữ liệu từng ngày: `data/exams/day<N>.json`

Giữ nguyên format hiện tại, các field chính:

| Field | Kiểu | Ghi chú |
|---|---|---|
| `id`, `type`, `title`, `subtitle` | string | `title` có thể chứa HTML span |
| `timeSeconds` | int | thời gian làm bài |
| `questionCount`, `segmentCount` | int | phải khớp độ dài `questions` / `segments` (script gen sẽ báo lỗi nếu lệch) |
| `segments` | object theo key `"1".."n"` | mỗi segment: `title`, `mp3` (nếu có), `desc`, và nội dung (`lines`/`body`, bản dịch `vi`/`en`/`ja`…) |
| `questions[]` | array | mỗi câu: `n` (số câu), `seg` (thuộc segment nào), `q` (đề), `opts` (đúng 4 lựa chọn), `ans`, `trap`, `explain` / `explain_en` / `explain_ja` |
| `instructions`, `tips`, `footerNote`, `candidateInfo`, `scoreMessages` | | văn bản phụ trợ của phòng thi |

## 3. ⚠️ Quy ước `ans` (đáp án) — điểm chưa đồng nhất cần biết

Dữ liệu hiện tại đang tồn tại **2 định dạng**:

- Ngày 1–20: `ans` là **chữ cái** `"A" | "B" | "C" | "D"` → manifest ghi `"ansFormat": "letter"`
- Ngày 21–32: `ans` là **số dạng chuỗi** `"1" | "2" | "3" | "4"` → manifest ghi `"ansFormat": "number"`

App (và mọi consumer mới) phải đọc `ansFormat` của từng ngày trong manifest để diễn giải `ans`:
`letter`: A=0, B=1, C=2, D=3 (index trong `opts`). `number`: `"1"` = index 0, …

**Chuẩn cho dữ liệu mới (từ ngày 33 trở đi): dùng `number`.**
Không tự ý convert ngược các ngày cũ nếu chưa test lại engine web với từng ngày.

## 4. Thêm ngày mới (quy trình chuẩn)

1. Tạo `data/exams/day33.json` theo format mục 2 (`ans` dùng `number`).
2. Chạy `python3 tools/generate-days-index.py` — script quét thư mục, validate và viết lại `days.json`.
3. Commit cả file ngày mới + `days.json`. Web tự nhận ngày mới qua manifest (không cần sửa code), app cũng vậy.
