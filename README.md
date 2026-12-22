# Dashboard phân tích cổ phiếu ngân hàng Việt Nam

Dashboard chạy trên máy bạn để phân tích cổ phiếu 27 ngân hàng thương mại niêm yết trên HOSE, HNX và UPCoM. Dữ liệu lấy từ [Wealbee Data API](https://wealbee.com/developers).

Mỗi mã có một trang gồm:

- **Kết luận nhanh**: các nhận định sinh tự động, chia theo ba nhóm cơ bản, kỹ thuật, dòng tiền và tin tức.
- **Thẻ chỉ số**: giá, hiệu suất 1 năm, P/E, P/B, ROE năm hoá, LNST so cùng kỳ, nợ xấu, khối ngoại, vốn hoá, room ngoại.
- **Biểu đồ**: giá và MA50/MA200, so sánh với VN-Index, mức sụt từ đỉnh, P/B lịch sử, khối ngoại mua/bán ròng, thu nhập và lợi nhuận theo quý, tăng trưởng so cùng kỳ, nợ xấu.
- **Bảng**: chỉ số ngân hàng theo quý (CIR, chi phí tín dụng, cho vay/tiền gửi…), cổ đông lớn, quỹ và tự doanh đang nắm, cổ tức, giao dịch nội bộ, tin tức 30 ngày.

> Các nhận định được tính tự động từ dữ liệu, dùng để tham khảo. Đây không phải khuyến nghị đầu tư.

## Ảnh chụp

Ảnh dưới đây chụp với **dữ liệu minh hoạ**. Mã DEMO và mọi con số đều là giả lập, không phải số thật của ngân hàng nào. Khi chạy bằng khoá của bạn, dashboard sẽ hiện số thật lấy từ Wealbee.

**Tổng quan: kết luận nhanh, thẻ chỉ số, giá và đường trung bình**

![Tổng quan dashboard (dữ liệu minh hoạ)](docs/overview.png)

**Kết quả kinh doanh và chỉ số ngân hàng theo quý**

![Kết quả kinh doanh (dữ liệu minh hoạ)](docs/fundamentals.png)

## Cài đặt

Bạn cần Python 3.9 trở lên. Không phải cài thêm thư viện nào, vì code chỉ dùng thư viện chuẩn của Python.

```bash
git clone https://github.com/long-dxl/vn-bank-dashboard.git
cd vn-bank-dashboard
cp .env.example .env
```

1. Lấy khoá API miễn phí: vào [wealbee.com/developers](https://wealbee.com/developers), chọn **Console**, rồi **Khoá API**.
2. Mở file `.env` và dán khoá vào sau `WEALBEE_API_KEY=`.
3. Chạy server rồi mở http://127.0.0.1:8765 trên trình duyệt.

```bash
python3 server.py
```

Chọn ngân hàng ở ô góc phải, hoặc mở thẳng một mã bằng đường dẫn, ví dụ `http://127.0.0.1:8765/?t=VCB`.

## Cách hoạt động

- `server.py` đọc khoá từ `.env`, gọi Wealbee rồi lưu dữ liệu vào `data/` trong 6 giờ. Muốn lấy số mới ngay thì bấm **Tải lại từ API**. Khoá chỉ nằm ở server và không bao giờ được gửi xuống trình duyệt.
- Gói miễn phí giới hạn 30 request mỗi phút. Lần đầu mở một mã cần khoảng 11 request, mất 30–60 giây; server tự chờ khi gần chạm giới hạn.
- `static/` chứa giao diện HTML/CSS/JS thuần, không có thư viện ngoài. Biểu đồ được vẽ trực tiếp bằng SVG.
- Chạy `python3 server.py --inspect VCB` để xem cấu trúc các trường dữ liệu API trả về cho một mã. Lệnh này không in khoá.

## Cách tính một số chỉ số

- **P/E và ROE** dùng LNST lũy kế từ đầu năm rồi năm hoá: lũy kế × 12 / số tháng. Lý do là Wealbee hiện chỉ có BCTC từ năm 2026.
- **Số cổ phiếu lưu hành** là số ước tính, vì API không trả trực tiếp. Cách ước tính: lấy số cổ phiếu chia cho tỷ lệ sở hữu của cổ đông lớn ở ngày số liệu mới nhất, rồi nhân thêm các đợt chia cổ tức bằng cổ phiếu sau ngày đó. Đợt phát hành quyền mua chưa được tính vì API không có tỷ lệ phát hành.
- **P/B lịch sử** chia vốn hoá cho vốn chủ của kỳ gần nhất đã công bố. Dashboard giả định BCTC được công bố sau ngày cuối quý 30 ngày.
- **Các quý của năm 2025** trong biểu đồ lấy từ cột "cùng kỳ năm trước" trong BCTC 2026.

## Lưu ý về điều khoản dữ liệu

Gói miễn phí của Wealbee chỉ cho dùng nội bộ, không cho hiển thị lại dữ liệu cho người khác. Mỗi người nên chạy dashboard bằng khoá của chính mình. Nếu muốn đưa dashboard lên mạng cho người khác xem, bạn cần gói có quyền hiển thị lại; xem [điều khoản API](https://wealbee.com/api-terms.html).

Repo này chỉ chứa code. File `.env` và thư mục `data/` đã được loại khỏi git bằng `.gitignore`.
