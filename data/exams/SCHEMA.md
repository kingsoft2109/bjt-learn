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

## 5. Câu 練習 + audio/ảnh/transcript riêng từng câu (Đợt 0, 13/12/2026)

Engine (`js/exam-engine.js`) hỗ trợ đầy đủ các trường dưới đây cho Day (và mock6).
Day chưa có dữ liệu mới vẫn chạy như cũ; mọi trường đều optional.

### 5.1 Câu 練習 đầu mỗi set: `practice[]` (top-level, cạnh `questions`)

Mỗi phần tử là 1 câu mẫu không tính điểm, hiện ở màn hình riêng trước câu đầu
của set: chế độ luyện tập bấm tay/tua/nghe lại tùy ý; chế độ thi thử tự phát
sau 3 giây lặng rồi tự chuyển sang câu đầu của set (câu 練習 đọc không audio
thì bấm "次の問題" để qua).

```jsonc
"practice": [
  {
    "seg": 1,                    // BẮT BUỘC với Day: set mà câu 練習 đứng trước
                                 // (legacy mock6: "section" + "beforeN")
    "title": "練習 — 場面把握",   // optional, mặc định "練習"
    "desc": "絵を見て、4つの文を聞いてください。…", // chỉ dẫn chính thức của dạng
    "q": "写真の内容と合っているものはどれですか。",  // (hoặc "question")
    "opts": ["…","…","…","…"],  // (hoặc "options"); luôn in chữ, đáp án công bố
    "ans": "2",                  // "1".."4" (hoặc "answer")
    "explain": "…", "explain_en": "…", "explain_ja": "…", "trap": "…",
    "audio": "assets/day40-ren1.mp3",   // audio riêng của câu 練習 (đọc cả đáp án)
    "img": "assets/day40-ren1.jpg",     // ảnh riêng (場面把握/発言聴解/状況把握)
    "visual": "<table>…</table>",       // tài liệu HTML (資料/総合聴読解), hoặc "mat"
    "subject": "件名：…", "body": "…",  // bài đọc (読解)
    "lines": ["…","…"], "vi": ["…"], "en": ["…"], "ja": ["…"], // transcript 3 ngữ
    "spokenOptions": true, "spokenStem": true  // như câu thường
  }
]
```

### 5.2 Trường riêng từng câu trong `questions[]`

| Field | Ý nghĩa |
|---|---|
| `audio` | MP3 riêng của câu (thi thử: 3s lặng → tự phát 1 lần → đếm ngược → tự chuyển) |
| `img` | Ảnh riêng của câu (trần 45% chiều cao màn hình) |
| `visual` / `mat` | Tài liệu HTML riêng của câu (bảng/biểu đồ/email…) |
| `subject` / `body` | Bài đọc riêng của câu (読解) |
| `lines` + `vi`/`en`/`ja` | Transcript riêng của câu (hiện ở review + nút xem đáp án) |
| `spokenOptions` / `spokenStem` | Ẩn chữ lựa chọn / câu hỏi như đề thật |

Transcript theo set (`segments[N].lines`) vẫn được dùng làm fallback khi câu
chưa có `lines` riêng. Audio theo set (`segments[N].mp3`) giữ nguyên cho Day cũ.

### 5.3 Format của set: `segments[N].format`

Ghi rõ 1 trong 9 dạng (`場面把握` `発言聴解` `総合聴解` `状況把握` `資料聴読解`
`総合聴読解` `語彙・文法` `表現読解` `総合読解`) khi soạn mới — engine ưu tiên
trường này cho banner + chỉ dẫn chính thức, thay vì đoán từ tiêu đề.
`segNames` nhận cả object `{"1":"…"}` lẫn mảng `["…", …]` (0-based); với Day,
tên hiện trên giao diện luôn là format, không lộ chủ đề tình huống.

### 5.4 Chế độ luyện tập (練習) — mock + Day

- Audio có **thanh tua** (kéo tới lui tùy ý) + bấm nút phát để tạm dừng/tiếp tục.
- Mỗi câu có nút **答えを見る**: hiện đáp án + giải thích + transcript ngay tại
  câu, không cần nộp bài.
- Chế độ thi thử (本番) không có thanh tua, không xem đáp án giữa chừng.
