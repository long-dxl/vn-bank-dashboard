'use strict';
/* Bank dashboard — chuẩn hoá dữ liệu Wealbee, tính chỉ báo, sinh insight, vẽ SVG. */

// ---------- helpers ----------
const $ = (q, r = document) => r.querySelector(q);
const $$ = (q, r = document) => [...r.querySelectorAll(q)];
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) e.append(k);
  return e;
}
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs = {}, style) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (style) e.setAttribute('style', style);
  return e;
}
const getp = (o, path) => path.split('.').reduce((a, p) => (a == null ? undefined : a[p]), o);
function pick(o, keys) {
  if (!o) return null;
  for (const k of keys) { const v = getp(o, k); if (v !== undefined && v !== null && v !== '') return v; }
  return null;
}
const ENUM = { buy: 'Mua', sell: 'Bán', registration: 'Đăng ký', result: 'Đã thực hiện', cash: 'Tiền', stock: 'Cổ phiếu', rights: 'Quyền mua', organization: 'Tổ chức', individual: 'Cá nhân', proprietary: 'Tự doanh', fund: 'Quỹ', insider: 'Nội bộ', related: 'Người liên quan', related_person: 'Người liên quan', other: 'Khác' };
const num = v => {
  if (v == null) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && isFinite(+v)) return +v;
  return null;
};
const toDate = v => {
  if (!v || typeof v !== 'string' && typeof v !== 'number') return null;
  const d = new Date(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00:00' : v);
  return isNaN(d) ? null : d;
};
const dkey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const avg = a => { const x = a.filter(v => v != null); return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null; };
const median = a => { const x = a.filter(v => v != null && isFinite(v)).sort((p, q) => p - q); if (!x.length) return null; const m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
const std = a => { const m = avg(a); if (m == null || a.length < 2) return null; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };

const nfCache = {};
const nf = d => nfCache[d] || (nfCache[d] = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d }));
const fmtNum = (v, d = 0) => (v == null || !isFinite(v) ? '—' : nf(d).format(v));
const fmtPct = (v, d = 1, sign = true) => (v == null || !isFinite(v) ? '—' : (sign && v > 0 ? '+' : '') + nf(d).format(v * 100) + '%');
const fmtShares = v => (v == null || !isFinite(v) ? '—' : Math.abs(v) >= 1e6 ? nf(1).format(v / 1e6) + ' triệu cp' : nf(0).format(v) + ' cp');
const fmtX = (v, d = 2) => (v == null || !isFinite(v) ? '—' : nf(d).format(v) + 'x');
function fmtVnd(v) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e12) return nf(1).format(v / 1e12) + ' nghìn tỷ';
  if (a >= 1e9) return nf(a >= 1e11 ? 0 : 1).format(v / 1e9) + ' tỷ';
  if (a >= 1e6) return nf(1).format(v / 1e6) + ' triệu';
  return nf(0).format(v);
}
const fmtDate = d => (d ? d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—');
const safeUrl = u => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);

// ---------- dataset access ----------
let DATA = null;
function rows(name) {
  const x = DATA?.datasets?.[name];
  if (!x || !x.ok) return [];
  const d = x.data;
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') {
    for (const k of ['data', 'items', 'holders', 'shareholders', 'positions', 'holdings', 'results', 'rows'])
      if (Array.isArray(d[k])) return d[k];
  }
  return [];
}
const obj = name => { const x = DATA?.datasets?.[name]; return x && x.ok && x.data && !Array.isArray(x.data) ? x.data : null; };

// ---------- normalisation ----------
const DATE_KEYS = ['date', 'trading_date', 'session_date', 'day', 'time', 'as_of', 'period_date'];
function normSeries(list, closeKeys) {
  const out = [];
  for (const r of list) {
    const date = toDate(pick(r, DATE_KEYS));
    const close = num(pick(r, closeKeys));
    if (!date || close == null) continue;
    out.push({
      date, close,
      adj: num(pick(r, ['adj_close', 'close_adjusted', 'adjusted_close', 'close_adj', 'adjusted.close'])) ?? close,
      volume: num(pick(r, ['volume', 'total_volume', 'match_volume', 'matched_volume', 'vol'])),
      value: num(pick(r, ['value', 'total_value', 'match_value', 'matched_value', 'trading_value'])),
    });
  }
  out.sort((a, b) => a.date - b.date);
  return out.filter((p, i) => i === 0 || dkey(p.date) !== dkey(out[i - 1].date));
}

function periodEnd(p) {
  const m = /^(\d{4})Q([1-4])$/.exec(p || '');
  return m ? new Date(+m[1], +m[2] * 3, 0) : null;
}
const periodIdx = p => { const m = /^(\d{4})Q([1-4])$/.exec(p || ''); return m ? +m[1] * 4 + (+m[2] - 1) : null; };
const QCOLS = ['quarter', 'current_quarter', 'current', 'value', 'q'];
const PCOLS = ['quarter_prior_year', 'prior_year_quarter', 'same_quarter_last_year', 'prior_year', 'previous_year', 'last_year', 'quarter_prior_year', 'prior'];
const YCOLS = ['ytd'];
const YPCOLS = ['ytd_prior_year'];
const SCOLS = ['start_of_year'];
const ECOLS = ['end_of_period', 'end', 'closing', 'period_end', 'current', 'value'];
function cell(st, section, fields, cols) {
  for (const f of fields) {
    const v = getp(st, section + '.' + f);
    if (v == null) continue;
    if (typeof v !== 'object') { const n = num(v); if (n != null) return n; continue; }
    const n = num(pick(v, cols));
    if (n != null) return n;
  }
  return null;
}
const F = {
  toi: ['revenue', 'total_operating_income', 'operating_income'],
  nii: ['gross_profit', 'net_interest_income'],
  np: ['net_profit', 'profit_after_tax'],
  npParent: ['net_profit_parent', 'net_profit_attributable_to_parent', 'profit_after_tax_parent'],
  pbt: ['profit_before_tax', 'pretax_profit'],
  nfi: ['net_fee_income'],
  provision: ['credit_provision_expense', 'provision_expense', 'credit_provision', 'provision_for_credit_losses', 'provisions'],
  opex: ['operating_expense', 'operating_expenses'],
  equity: ['equity', 'total_equity', 'owners_equity'],
  equityParent: ['equity_parent'],
  assets: ['total_assets'],
  loans: ['loans_to_customers', 'customer_loans', 'loans', 'loans_and_advances_to_customers'],
  deposits: ['customer_deposits', 'deposits_from_customers', 'deposits'],
  capital: ['share_capital', 'charter_capital', 'paid_in_capital', 'contributed_capital', 'owner_contributed_capital'],
};
function normStatements(list) {
  const byP = new Map();
  for (const st of list) {
    if (!st || st.status === 'withdrawn') continue;
    const period = st.period || (typeof st.id === 'string' ? st.id.split('.').pop() : null);
    if (periodIdx(period) == null) continue;
    const prev = byP.get(period);
    if (!prev || String(st.updated_at || '') > String(prev.updated_at || '')) byP.set(period, st);
  }
  const IS = 'income_statement', BS = 'balance_sheet', DBS = 'detail.balance_sheet';
  const real = [...byP.entries()].map(([period, st]) => {
    const c = (sec, f, cols) => cell(st, sec, F[f], cols);
    const npP = c(IS, 'npParent', QCOLS), np = c(IS, 'np', QCOLS);
    const months = num(st.months_ytd) || ((periodIdx(period) % 4) + 1) * 3;
    const r = {
      period, end: periodEnd(period), idx: periodIdx(period), raw: st, synthetic: false, months,
      label: period.replace(/^(\d{4})Q(\d)$/, 'Q$2/$1'),
      toi: c(IS, 'toi', QCOLS), nii: c(IS, 'nii', QCOLS), nfi: c(IS, 'nfi', QCOLS), np, npParent: npP ?? np,
      toiPrior: c(IS, 'toi', PCOLS), niiPrior: c(IS, 'nii', PCOLS),
      npPrior: c(IS, 'npParent', PCOLS) ?? c(IS, 'np', PCOLS),
      ytdNP: c(IS, 'npParent', YCOLS) ?? c(IS, 'np', YCOLS),
      ytdNPtot: c(IS, 'np', YCOLS), ytdNPtotPrior: c(IS, 'np', YPCOLS),
      ytdTOI: c(IS, 'toi', YCOLS), ytdOpex: c(IS, 'opex', YCOLS), ytdProv: c(IS, 'provision', YCOLS),
      equity: c(BS, 'equity', ECOLS),
      equityParent: c(BS, 'equityParent', ECOLS) ?? c(BS, 'equity', ECOLS),
      equityStart: c(BS, 'equityParent', SCOLS) ?? c(BS, 'equity', SCOLS),
      assets: c(BS, 'assets', ECOLS),
      loans: c(DBS, 'loans', ECOLS) ?? c(BS, 'loans', ECOLS),
      deposits: c(DBS, 'deposits', ECOLS) ?? c(BS, 'deposits', ECOLS),
      npl: num(pick(st, ['detail.npl_ratio', 'npl_ratio'])),
      capital: c(BS, 'capital', ECOLS), status: st.status,
    };
    r.yoy = r.npPrior > 0 && r.npParent != null ? r.npParent / r.npPrior - 1 : null;
    r.toiYoy = r.toiPrior > 0 && r.toi != null ? r.toi / r.toiPrior - 1 : null;
    r.ytdYoy = r.ytdNPtotPrior > 0 && r.ytdNPtot != null ? r.ytdNPtot / r.ytdNPtotPrior - 1 : null;
    r.annNP = r.ytdNP != null ? r.ytdNP * 12 / months : null;
    const eqs = [r.equityParent, r.equityStart].filter(v => v != null);
    r.roe = r.annNP != null && eqs.length ? r.annNP / avg(eqs) : null;
    r.cir = r.ytdOpex != null && r.ytdTOI ? r.ytdOpex / r.ytdTOI : null;
    r.ldr = r.loans && r.deposits ? r.loans / r.deposits : null;
    r.creditCost = r.ytdProv != null && r.loans ? r.ytdProv * 12 / months / r.loans : null;
    return r;
  });
  // Quý năm trước dựng từ cột "cùng kỳ" (số trình bày lại trong báo cáo hiện tại)
  const have = new Set(real.map(r => r.idx));
  const synth = [];
  for (const r of real) {
    const idx = r.idx - 4;
    if (have.has(idx) || r.npPrior == null) continue;
    have.add(idx);
    const y = Math.floor(idx / 4), qn = (idx % 4) + 1, period = `${y}Q${qn}`;
    synth.push({ period, idx, end: periodEnd(period), label: `Q${qn}/${y}`, synthetic: true, toi: r.toiPrior, nii: r.niiPrior, npParent: r.npPrior });
  }
  return [...real, ...synth].sort((a, b) => a.idx - b.idx);
}

function normFlows(list) {
  const out = [];
  for (const r of list) {
    const date = toDate(pick(r, DATE_KEYS));
    if (!date) continue;
    const buy = num(pick(r, ['buy_value', 'foreign_buy_value', 'buy_val', 'total_buy_value', 'buy.value']));
    const sell = num(pick(r, ['sell_value', 'foreign_sell_value', 'sell_val', 'total_sell_value', 'sell.value']));
    let net = num(pick(r, ['net_value', 'net_buy_value', 'net_val', 'foreign_net_value', 'net.value']));
    if (net == null && buy != null && sell != null) net = buy - sell;
    const bv = num(pick(r, ['buy_volume', 'foreign_buy_volume', 'buy_vol', 'buy.volume']));
    const sv_ = num(pick(r, ['sell_volume', 'foreign_sell_volume', 'sell_vol', 'sell.volume']));
    let netVol = num(pick(r, ['net_volume', 'net_buy_volume', 'net_vol', 'net.volume']));
    if (netVol == null && bv != null && sv_ != null) netVol = bv - sv_;
    out.push({ date, buy, sell, net, netVol, room: num(pick(r, ['room_remaining', 'foreign_room', 'current_room', 'room', 'remaining_room'])) });
  }
  out.sort((a, b) => a.date - b.date);
  return out;
}

// ---------- analytics ----------
const sma = (a, n) => a.map((_, i) => (i < n - 1 ? null : avg(a.slice(i - n + 1, i + 1))));
function rsi(a, n = 14) {
  if (a.length <= n) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = a[i] - a[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  for (let i = n + 1; i < a.length; i++) {
    const d = a[i] - a[i - 1];
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
const ret = (a, n) => (a.length > n && a[a.length - 1 - n] ? a[a.length - 1] / a[a.length - 1 - n] - 1 : null);

function analyse() {
  const px = normSeries(rows('prices'), ['close', 'close_price', 'price', 'c']);
  const vni = normSeries(rows('vnindex'), ['close', 'close_index', 'index', 'value', 'close_price']);
  const q = normStatements(rows('statements'));
  const flows = normFlows(rows('foreign_flows'));
  const A = { px, vni, q, flows, realQ: q.filter(r => !r.synthetic) };
  A.lastQ = [...A.realQ].reverse().find(r => r.npParent != null);
  if (!px.length) return A;

  const closes = px.map(p => p.adj);
  A.scale = median(px.map(p => p.close)) < 1000 ? 1000 : 1;
  A.last = px[px.length - 1];
  A.prev = px[px.length - 2];
  A.chg = A.prev ? A.last.close / A.prev.close - 1 : null;
  A.ma20 = sma(closes, 20); A.ma50 = sma(closes, 50); A.ma200 = sma(closes, 200);
  A.rsi = rsi(closes.slice(-300));
  A.r1m = ret(closes, 21); A.r3m = ret(closes, 63); A.r1y = ret(closes, 252);
  const y0 = px.findIndex(p => p.date.getFullYear() === A.last.date.getFullYear());
  A.ytd = y0 > 0 ? A.last.adj / px[y0 - 1].adj - 1 : null;
  const yr = px.slice(-252);
  A.hi52 = Math.max(...yr.map(p => p.adj)); A.lo52 = Math.min(...yr.map(p => p.adj));
  A.fromHi = A.last.adj / A.hi52 - 1;
  const dr = closes.slice(-61).map((v, i, a) => (i ? Math.log(v / a[i - 1]) : null)).slice(1);
  A.vol60 = std(dr) * Math.sqrt(252);
  let peak = -Infinity;
  A.dd = px.map(p => { peak = Math.max(peak, p.adj); return { x: p.date, y: p.adj / peak - 1 }; });
  A.maxdd1y = Math.min(...A.dd.slice(-252).map(p => p.y));
  A.vol20 = avg(px.slice(-20).map(p => p.volume)); A.vol60avg = avg(px.slice(-60).map(p => p.volume));
  A.liq20 = avg(px.slice(-20).map(p => p.value ?? (p.volume != null ? p.volume * p.close * A.scale : null)));

  if (vni.length) {
    const vm = new Map(vni.map(p => [dkey(p.date), p.close]));
    const pairs = px.slice(-253).map(p => [p.adj, vm.get(dkey(p.date))]).filter(p => p[1] != null);
    const rs = pairs.slice(1).map((p, i) => [p[0] / pairs[i][0] - 1, p[1] / pairs[i][1] - 1]);
    if (rs.length > 60) {
      const ma = avg(rs.map(r => r[0])), mb = avg(rs.map(r => r[1]));
      const cov = rs.reduce((s, r) => s + (r[0] - ma) * (r[1] - mb), 0) / (rs.length - 1);
      const vb = rs.reduce((s, r) => s + (r[1] - mb) ** 2, 0) / (rs.length - 1);
      A.beta = cov / vb;
    }
    A.vni1y = ret(vni.map(p => p.close), 252); A.vniLast = vni[vni.length - 1];
  }

  // Số cổ phiếu lưu hành: API chưa trả trực tiếp → ước từ cổ đông lớn ở ngày số liệu mới nhất
  // (số cp / tỷ lệ sở hữu), rồi nhân các đợt chia cổ phiếu có ngày GDKHQ sau ngày đó.
  const co = obj('company') || {};
  let shares = num(pick(co, ['shares_outstanding', 'outstanding_shares', 'listed_shares'])), src = shares ? 'company' : null;
  if (!shares) {
    const ok = rows('shareholders').filter(r => toDate(r.as_of) && num(r.ownership_pct) >= 1 && num(r.shares) > 0);
    const newest = ok.reduce((m, r) => (r.as_of > m ? r.as_of : m), '');
    const est = median(ok.filter(r => r.as_of === newest).map(r => r.shares / (r.ownership_pct / 100)));
    if (est) {
      const lastKey = dkey(A.last.date);
      const after = rows('dividends').filter(d => d.type === 'stock' && num(d.stock_ratio) > 0 && d.ex_date > newest && d.ex_date <= lastKey);
      shares = after.reduce((s2, d) => s2 * (1 + d.stock_ratio), est);
      src = 'shareholders'; A.sharesAsOf = toDate(newest); A.sharesAdj = after.length;
      A.sharesRights = rows('dividends').some(d => d.type === 'rights' && d.ex_date > newest && d.ex_date <= lastKey);
    }
  }
  if (!shares && A.lastQ?.capital) { shares = A.lastQ.capital / 10000; src = 'capital'; }
  A.shares = shares; A.sharesSrc = src;

  const lq = A.lastQ;
  if (shares) {
    A.mcap = A.last.close * A.scale * shares;
    A.pe = lq?.annNP > 0 ? A.mcap / lq.annNP : null;
    A.pb = lq?.equityParent ? A.mcap / lq.equityParent : null;
    // P/B lịch sử: giá đã điều chỉnh × số cp hiện tại / vốn chủ kỳ gần nhất đã công bố (cuối kỳ + 30 ngày).
    const eqPts = [];
    const first = A.realQ[0];
    if (first?.equityStart) eqPts.push({ avail: new Date(first.end.getFullYear(), 0, 30), eq: first.equityStart });
    for (const r of A.realQ) if (r.equityParent) eqPts.push({ avail: new Date(+r.end + 30 * 864e5), eq: r.equityParent });
    eqPts.sort((a, b) => a.avail - b.avail);
    let j = -1;
    A.pbHist = [];
    for (const p of px) {
      while (j + 1 < eqPts.length && eqPts[j + 1].avail <= p.date) j++;
      if (j < 0) continue;
      A.pbHist.push({ x: p.date, y: p.adj * A.scale * shares / eqPts[j].eq });
    }
    A.pbFrom = A.pbHist[0]?.x;
    const hist = A.pbHist.slice(-756).map(p => p.y);
    A.pbMed = median(hist);
    A.pbPct = A.pb != null && hist.length ? hist.filter(v => v <= A.pb).length / hist.length : null;
  }

  if (flows.length) {
    const f20 = flows.slice(-20);
    A.f20 = f20.reduce((s, r) => s + (r.net ?? 0), 0);
    A.f20days = f20.filter(r => (r.net ?? r.netVol ?? 0) > 0).length;
    A.f60 = flows.slice(-60).reduce((s, r) => s + (r.net ?? 0), 0);
    A.fUnitVol = flows.every(r => r.net == null) && flows.some(r => r.netVol != null);
    if (A.fUnitVol) A.f20 = f20.reduce((s, r) => s + (r.netVol ?? 0), 0);
    const lf = flows[flows.length - 1];
    A.roomLeft = lf.room;
    A.roomPct = lf.room != null && shares ? lf.room / shares : null;
  }
  const news = rows('news');
  A.news = { n: news.length, pos: news.filter(x => x.sentiment === 'positive').length, neg: news.filter(x => x.sentiment === 'negative').length };
  return A;
}

// ---------- insights ----------
function insights(A) {
  const out = [];
  const add = (tone, title, text) => out.push({ tone, title, text });
  if (!A.px?.length) return out;
  const L = A.last.adj, m50 = A.ma50.at(-1), m200 = A.ma200.at(-1);
  if (m200 != null) {
    const above = L > m200, golden = m50 != null && m50 > m200;
    add(above && golden ? 'good' : !above && !golden ? 'bad' : 'neutral', 'Xu hướng',
      `Giá ${above ? 'trên' : 'dưới'} MA200 ${fmtPct(L / m200 - 1)}; MA50 ${golden ? 'nằm trên' : 'nằm dưới'} MA200` +
      (above && golden ? ', xu hướng tăng dài hạn còn giữ.' : !above && !golden ? ', xu hướng giảm chưa đảo chiều.' : ', tín hiệu đang giằng co.'));
  }
  if (A.rsi != null) {
    const r = A.rsi;
    add(r >= 70 || r <= 30 ? 'warn' : 'neutral', 'Động lượng',
      `RSI 14 phiên ${fmtNum(r, 0)}` + (r >= 70 ? ', vùng quá mua, dễ rung lắc ngắn hạn.' : r <= 30 ? ', vùng quá bán, có thể hồi kỹ thuật.' : ', chưa ở vùng cực đoan.') +
      ` Giá 1 tháng ${fmtPct(A.r1m)}, 3 tháng ${fmtPct(A.r3m)}.`);
  }
  if (A.r1y != null && A.vni1y != null) {
    const ex = A.r1y - A.vni1y;
    add(ex > 0.03 ? 'good' : ex < -0.03 ? 'bad' : 'neutral', 'So với thị trường',
      `12 tháng ${TK} ${fmtPct(A.r1y)} so với VN-Index ${fmtPct(A.vni1y)}, ${ex >= 0 ? 'vượt' : 'kém'} ${fmtNum(Math.abs(ex) * 100, 1)} điểm %.` +
      (A.beta != null ? ` Beta 1 năm ${fmtNum(A.beta, 2)}.` : ''));
  }
  if (A.f20 != null) {
    const pos = A.f20 > 0;
    add(pos ? 'good' : 'bad', 'Khối ngoại',
      `20 phiên gần nhất ${pos ? 'mua' : 'bán'} ròng ${A.fUnitVol ? fmtNum(Math.abs(A.f20)) + ' cp' : fmtVnd(Math.abs(A.f20)) + ' đồng'}, mua ròng ${A.f20days}/20 phiên.` +
      (A.roomLeft != null ? ` Room ngoại còn ${fmtNum(A.roomLeft / 1e6, 0)} triệu cp${A.roomPct != null ? ` (~${fmtPct(A.roomPct, 1, false)} vốn)` : ''}.` : ''));
  }
  const lq = A.lastQ;
  if (lq?.yoy != null) {
    add(lq.yoy > 0.1 ? 'good' : lq.yoy < 0 ? 'bad' : 'neutral', 'Lợi nhuận',
      `LNST công ty mẹ ${lq.label} đạt ${fmtVnd(lq.npParent)} đồng, ${fmtPct(lq.yoy)} so cùng kỳ` +
      (lq.ytdYoy != null ? `; lũy kế ${lq.months} tháng ${fmtPct(lq.ytdYoy)}` : '') +
      (lq.toiYoy != null ? `; tổng thu nhập hoạt động quý ${fmtPct(lq.toiYoy)}.` : '.'));
  }
  if (lq?.roe != null) {
    const r = lq.roe;
    add(r >= 0.18 ? 'good' : r < 0.12 ? 'bad' : 'neutral', 'Hiệu quả vốn',
      `ROE năm hoá từ ${lq.months} tháng ${fmtPct(r, 1, false)}` + (r >= 0.18 ? ', thuộc nhóm cao của ngành ngân hàng.' : r < 0.12 ? ', thấp so với mặt bằng ngân hàng niêm yết.' : ', ở mức trung bình khá.') +
      (lq.cir != null ? ` CIR ${fmtPct(lq.cir, 1, false)}${lq.cir < 0.3 ? ', chi phí vận hành gọn' : ''}.` : ''));
  }
  const nq = A.realQ.filter(r => r.npl != null);
  if (nq.length) {
    const a = nq[0], b = nq[nq.length - 1], d = b.npl - a.npl;
    add(d > 0.001 || b.npl > 0.02 ? 'warn' : d > 0.0003 ? 'neutral' : b.npl <= 0.015 ? 'good' : 'neutral', 'Chất lượng tài sản',
      (nq.length > 1
        ? `Nợ xấu ${d > 0 ? 'tăng' : 'giảm'} từ ${fmtPct(a.npl, 2, false)} (${a.label}) ${d > 0 ? 'lên' : 'xuống'} ${fmtPct(b.npl, 2, false)} (${b.label})`
        : `Nợ xấu ${fmtPct(b.npl, 2, false)} (${b.label})`)
      + (b.creditCost != null ? `; chi phí tín dụng năm hoá ${fmtPct(b.creditCost, 2, false)} dư nợ.` : '.'));
  }
  const lq2 = A.realQ.filter(r => r.loans);
  if (lq2.length > 1) {
    const a = lq2[0], b = lq2[lq2.length - 1];
    add('neutral', 'Tăng trưởng tín dụng',
      `Cho vay khách hàng ${fmtVnd(b.loans)} đồng, ${fmtPct(b.loans / a.loans - 1)} từ cuối ${a.label}` +
      (b.deposits && a.deposits ? `; tiền gửi ${fmtPct(b.deposits / a.deposits - 1)}` : '') + (b.ldr != null ? `; cho vay/tiền gửi ${fmtPct(b.ldr, 0, false)}.` : '.'));
  }
  if (A.pb != null && A.pbMed != null) {
    const cheap = A.pbPct <= 0.3, rich = A.pbPct >= 0.7;
    add(cheap ? 'good' : rich ? 'warn' : 'neutral', 'Định giá',
      `P/B ${fmtX(A.pb)} so với trung vị ${fmtX(A.pbMed)} từ ${A.pbFrom ? `${String(A.pbFrom.getMonth() + 1).padStart(2, '0')}/${A.pbFrom.getFullYear()}` : '—'} (cao hơn ${fmtNum(A.pbPct * 100, 0)}% số phiên)` +
      (A.pe != null ? `; P/E theo LNST năm hoá ${fmtX(A.pe, 1)}.` : '.') + (cheap ? ' Đang ở vùng thấp của giai đoạn này.' : rich ? ' Đang ở vùng cao của giai đoạn này.' : ''));
  }
  if (A.vol60 != null) {
    add(A.fromHi < -0.2 ? 'warn' : 'neutral', 'Rủi ro',
      `Biến động năm hoá (60 phiên) ${fmtPct(A.vol60, 0, false)}; giá cách đỉnh 52 tuần ${fmtPct(A.fromHi)}, sụt sâu nhất 1 năm ${fmtPct(A.maxdd1y)}.`);
  }
  if (A.vol20 != null && A.vol60avg) {
    const r = A.vol20 / A.vol60avg - 1;
    if (Math.abs(r) > 0.25)
      add('neutral', 'Thanh khoản', `Khối lượng TB 20 phiên ${r > 0 ? 'tăng' : 'giảm'} ${fmtPct(Math.abs(r), 0, false)} so với TB 60 phiên, ${r > 0 ? 'dòng tiền đang quay lại' : 'dòng tiền đang chững'}.`);
  }
  const ins = rows('insider_trades').filter(r => {
    const d = toDate(pick(r, ['disclosed_on', 'registration_start', 'published_at', 'date']));
    return d && (A.last.date - d) / 864e5 <= 90;
  });
  if (ins.length) {
    const vol = side => ins.filter(r => r.side === side).reduce((s, r) => s + (num(r.registered_volume) ?? num(r.executed_volume) ?? 0), 0);
    const bv = vol('buy'), sv2 = vol('sell');
    const top = ins.slice().sort((a, b) => (num(b.registered_volume) ?? 0) - (num(a.registered_volume) ?? 0))[0];
    add(bv > sv2 ? 'good' : sv2 > bv ? 'warn' : 'neutral', 'Người nội bộ',
      `90 ngày qua có ${ins.length} thông báo: đăng ký/thực hiện mua ${fmtShares(bv)}, bán ${fmtShares(sv2)}.` +
      (top?.holder_name ? ` Lớn nhất: ${top.holder_name}${top.position ? ' – ' + top.position : ''} ${top.side === 'buy' ? 'mua' : 'bán'} ${fmtShares(num(top.registered_volume) ?? 0)}.` : ''));
  }
  if (A.news?.n) {
    const { n, pos, neg } = A.news;
    add(pos > neg * 1.5 ? 'good' : neg > pos * 1.5 ? 'bad' : 'neutral', 'Tin tức', `${n} sự kiện tin 30 ngày nhắc ${TK}: ${pos} tích cực, ${neg} tiêu cực, còn lại trung tính.`);
  }
  return out;
}

function verdict(list) {
  const G = { 'Cơ bản': ['Lợi nhuận', 'Hiệu quả vốn', 'Chất lượng tài sản', 'Tăng trưởng tín dụng', 'Định giá'],
    'Kỹ thuật': ['Xu hướng', 'Động lượng', 'So với thị trường', 'Rủi ro', 'Thanh khoản'],
    'Dòng tiền & tin': ['Khối ngoại', 'Người nội bộ', 'Tin tức'] };
  const val = x => (x.tone === 'good' ? 1 : x.tone === 'bad' ? -1 : x.tone === 'warn' ? -0.5 : 0);
  const sc = {}, parts = [];
  for (const [g, names] of Object.entries(G)) {
    const items = list.filter(x => names.includes(x.title));
    sc[g] = items.reduce((s, x) => s + val(x), 0);
    const good = items.filter(x => x.tone === 'good').map(x => x.title.toLowerCase());
    const bad = items.filter(x => x.tone === 'bad' || x.tone === 'warn').map(x => x.title.toLowerCase());
    if (items.length) parts.push(`${g} ${sc[g] > 0 ? 'tích cực' : sc[g] < 0 ? 'yếu' : 'trung tính'}` +
      (good.length || bad.length ? ` (${[good.length ? '+ ' + good.join(', ') : '', bad.length ? '− ' + bad.join(', ') : ''].filter(Boolean).join('; ')})` : ''));
  }
  const f = sc['Cơ bản'] ?? 0, t = sc['Kỹ thuật'] ?? 0;
  const title = f > 0 && t < 0 ? 'Cơ bản tốt, giá đang yếu' : f > 0 && t >= 0 ? 'Nghiêng tích cực'
    : f <= 0 && t < 0 ? 'Nghiêng thận trọng' : f < 0 && t > 0 ? 'Giá đi trước cơ bản' : 'Trung tính, chờ tín hiệu rõ hơn';
  return { title, text: parts.join('. ') + '.' };
}

// ---------- charts ----------
const tip = () => $('#tip');
function showTip(evt, head, items) {
  const t = tip();
  t.replaceChildren(h('div', { class: 'h', text: head }));
  for (const it of items) {
    const key = h('i'); key.style.background = it.color;
    t.append(h('div', { class: 'r' }, key, h('b', { text: it.value }), h('span', { text: it.name })));
  }
  t.hidden = false;
  const r = t.getBoundingClientRect();
  let x = evt.clientX + 14, y = evt.clientY + 14;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - 14;
  t.style.left = x + 'px'; t.style.top = y + 'px';
}
const hideTip = () => { tip().hidden = true; };

function niceTicks(a, b, n = 5) {
  if (!isFinite(a) || !isFinite(b)) return [0, 1];
  if (a === b) { a -= Math.abs(a) * 0.1 || 1; b += Math.abs(b) * 0.1 || 1; }
  const step0 = (b - a) / n, mag = 10 ** Math.floor(Math.log10(step0)), e = step0 / mag;
  const step = (e >= 7.5 ? 10 : e >= 3.5 ? 5 : e >= 1.5 ? 2 : 1) * mag;
  const t = [];
  for (let v = Math.floor(a / step) * step; v <= Math.ceil(b / step) * step + step * 1e-9; v += step) t.push(+v.toFixed(10));
  return t;
}
function legend(card, items) {
  const L = $('.legend', card);
  L.replaceChildren(...items.map(it => { const i = h('i', { class: it.sq ? 'sq' : '' }); i.style.background = it.color; return h('span', {}, i, document.createTextNode(it.name)); }));
}
function tableToggle(card, cols, data) {
  $('.tbl-toggle', card)?.remove(); $('table.view', card)?.remove();
  const btn = h('button', { class: 'tbl-toggle', type: 'button', text: 'Xem bảng số liệu' });
  let tbl = null;
  btn.onclick = () => {
    if (tbl) { tbl.remove(); tbl = null; btn.textContent = 'Xem bảng số liệu'; return; }
    tbl = h('table', { class: 'view' });
    tbl.append(h('thead', {}, h('tr', {}, ...cols.map((c, i) => h('th', { class: i ? 'n' : '', text: c })))));
    const tb = h('tbody');
    for (const r of data) tb.append(h('tr', {}, ...r.map((v, i) => h('td', { class: i ? 'n' : '', text: v }))));
    tbl.append(tb); btn.after(tbl); btn.textContent = 'Ẩn bảng';
  };
  $('.chart', card).after(btn);
}

function lineChart(card, cfg) {
  const host = $('.chart', card);
  host.replaceChildren();
  const series = cfg.series.map(s => ({ ...s, pts: s.pts.filter(p => p.y != null && isFinite(p.y)) })).filter(s => s.pts.length);
  if (!series.length) { host.append(h('div', { class: 'empty', text: cfg.empty || 'Chưa có dữ liệu' })); return; }
  const W = Math.max(300, host.clientWidth), H = cfg.height || 260;
  const m = { t: 14, r: cfg.endLabels ? 62 : 16, b: 26, l: 54 };
  const all = series.flatMap(s => s.pts);
  const x0 = Math.min(...all.map(p => +p.x)), x1 = Math.max(...all.map(p => +p.x));
  let lo = Math.min(...all.map(p => p.y), ...(cfg.refs || []).map(r => r.y));
  let hi = Math.max(...all.map(p => p.y), ...(cfg.refs || []).map(r => r.y));
  if (cfg.zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  const ticks = niceTicks(lo, hi, 5); lo = ticks[0]; hi = ticks[ticks.length - 1];
  const X = v => m.l + (+v - x0) / (x1 - x0 || 1) * (W - m.l - m.r);
  const Y = v => m.t + (1 - (v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
  const svg = sv('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': cfg.label || '' });
  const tl = ticks.map(t => cfg.yFmt(t)), full = new Set(tl).size < tl.length;
  ticks.forEach((t, i) => {
    svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: t === 0 && cfg.zero ? 'axis-line' : 'grid-line' }));
    const tx = sv('text', { x: m.l - 8, y: Y(t) + 4, 'text-anchor': 'end', class: 'tick' }); tx.textContent = full ? cfg.yFmt(t, true) : tl[i]; svg.append(tx);
  });
  const span = (x1 - x0) / 864e5, nX = Math.max(2, Math.floor((W - m.l - m.r) / 100));
  for (let i = 0; i <= nX; i++) {
    const t = new Date(x0 + (x1 - x0) * i / nX);
    const tx = sv('text', { x: X(t), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === nX ? 'end' : 'middle', class: 'tick' });
    tx.textContent = span > 400 ? `${String(t.getMonth() + 1).padStart(2, '0')}/${t.getFullYear()}` : `${String(t.getDate()).padStart(2, '0')}/${String(t.getMonth() + 1).padStart(2, '0')}`;
    svg.append(tx);
  }
  for (const r of cfg.refs || []) {
    svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: Y(r.y), y2: Y(r.y), class: 'ref' }));
    const tx = sv('text', { x: W - m.r - 2, y: Y(r.y) - 6, 'text-anchor': 'end', class: 'reflabel' }); tx.textContent = r.label; svg.append(tx);
  }
  const base = Y(Math.min(Math.max(0, lo), hi));
  for (const s of series) {
    const d = s.pts.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ',' + Y(p.y).toFixed(1)).join('');
    if (cfg.area) svg.append(sv('path', { d: `${d}L${X(s.pts.at(-1).x).toFixed(1)},${base}L${X(s.pts[0].x).toFixed(1)},${base}Z` }, `fill:${s.color};fill-opacity:.1;stroke:none`));
    svg.append(sv('path', { d }, `fill:none;stroke:${s.color};stroke-width:2;stroke-linejoin:round;stroke-linecap:round`));
  }
  // end markers + labels (chỉ series đầu và các series được đánh dấu)
  const ends = [];
  for (const s of series) {
    const p = s.pts.at(-1);
    svg.append(sv('circle', { cx: X(p.x), cy: Y(p.y), r: 4 }, `fill:${s.color};stroke:var(--surface);stroke-width:2`));
    if (cfg.endLabels && s.endLabel !== false) ends.push({ y: Y(p.y), text: cfg.yFmt(p.y, true) });
  }
  ends.sort((a, b) => a.y - b.y);
  let lastY = -Infinity;
  for (const e of ends) {
    if (e.y - lastY < 14) continue; // không chồng nhãn: nhãn trùng thì để tooltip lo
    const tx = sv('text', { x: W - m.r + 8, y: e.y + 4, class: 'endlabel' }); tx.textContent = e.text; svg.append(tx); lastY = e.y;
  }
  // crosshair
  const xs = series[0].pts.map(p => p.x);
  const maps = series.map(s => new Map(s.pts.map(p => [+p.x, p.y])));
  const xh = sv('line', { y1: m.t, y2: H - m.b, class: 'xhair', visibility: 'hidden' });
  const dots = series.map(s => { const c = sv('circle', { r: 4, visibility: 'hidden' }, `fill:${s.color};stroke:var(--surface);stroke-width:2`); return c; });
  svg.append(xh, ...dots);
  const hit = sv('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b }, 'fill:transparent');
  svg.append(hit);
  let cur = xs.length - 1;
  const show = (i, evt) => {
    cur = Math.max(0, Math.min(xs.length - 1, i));
    const x = xs[cur], cx = X(x);
    xh.setAttribute('x1', cx); xh.setAttribute('x2', cx); xh.setAttribute('visibility', 'visible');
    const items = [];
    series.forEach((s, k) => {
      const y = maps[k].get(+x);
      if (y == null) { dots[k].setAttribute('visibility', 'hidden'); return; }
      dots[k].setAttribute('cx', cx); dots[k].setAttribute('cy', Y(y)); dots[k].setAttribute('visibility', 'visible');
      items.push({ color: s.color, name: s.name, value: cfg.yFmt(y, true) });
    });
    const r = svg.getBoundingClientRect();
    showTip(evt || { clientX: r.left + cx, clientY: r.top + m.t + 10 }, fmtDate(x), items);
  };
  const nearest = px => { let lo2 = 0, hi2 = xs.length - 1; const t = x0 + (px - m.l) / (W - m.l - m.r) * (x1 - x0); while (hi2 - lo2 > 1) { const mid = (lo2 + hi2) >> 1; if (+xs[mid] < t) lo2 = mid; else hi2 = mid; } return Math.abs(+xs[lo2] - t) < Math.abs(+xs[hi2] - t) ? lo2 : hi2; };
  const leave = () => { xh.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); hideTip(); };
  hit.addEventListener('pointermove', e => { const r = svg.getBoundingClientRect(); show(nearest(e.clientX - r.left), e); });
  hit.addEventListener('pointerleave', leave);
  svg.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') { show(cur - 1); e.preventDefault(); } if (e.key === 'ArrowRight') { show(cur + 1); e.preventDefault(); } });
  svg.addEventListener('focus', () => show(cur)); svg.addEventListener('blur', leave);
  host.append(svg);
}

function roundedBar(x, y0, y1, w) {
  const r = Math.min(4, w / 2, Math.abs(y1 - y0));
  const d = y1 < y0 ? r : -r;
  return `M${x},${y0}L${x},${y1 + d}Q${x},${y1} ${x + r},${y1}L${x + w - r},${y1}Q${x + w},${y1} ${x + w},${y1 + d}L${x + w},${y0}Z`;
}
function barChart(card, cfg) {
  const host = $('.chart', card);
  host.replaceChildren();
  const cats = cfg.cats;
  if (!cats.length) { host.append(h('div', { class: 'empty', text: cfg.empty || 'Chưa có dữ liệu' })); return; }
  const W = Math.max(300, host.clientWidth), H = cfg.height || 240, m = { t: 14, r: 12, b: 26, l: 54 };
  const vals = cfg.series.flatMap(s => s.vals).filter(v => v != null);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 5);
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const Y = v => m.t + (1 - (v - lo) / (hi - lo || 1)) * (H - m.t - m.b);
  const band = (W - m.l - m.r) / cats.length, ns = cfg.series.length;
  const bw = Math.max(2, Math.min(24, (band - 2) / ns - (ns > 1 ? 2 : 0)));
  const svg = sv('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': cfg.label || '' });
  for (const t of ticks) {
    svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: t === 0 ? 'axis-line' : 'grid-line' }));
    const tx = sv('text', { x: m.l - 8, y: Y(t) + 4, 'text-anchor': 'end', class: 'tick' }); tx.textContent = cfg.yFmt(t); svg.append(tx);
  }
  const every = Math.ceil(cats.length / Math.max(2, Math.floor((W - m.l - m.r) / 64)));
  cats.forEach((c, i) => {
    const cx = m.l + band * (i + 0.5);
    if ((cats.length - 1 - i) % every === 0) { const tx = sv('text', { x: cx, y: H - 6, 'text-anchor': 'middle', class: 'tick' }); tx.textContent = c; svg.append(tx); }
    const gw = ns * bw + (ns - 1) * 2;
    cfg.series.forEach((s, k) => {
      const v = s.vals[i]; if (v == null) return;
      const x = cx - gw / 2 + k * (bw + 2);
      const color = s.colorFn ? s.colorFn(v) : s.color;
      const p = sv('path', { d: roundedBar(x, Y(0), Y(v), bw), class: 'bar', tabindex: 0 }, `fill:${color}`);
      const items = cfg.series.map(ss => ({ color: ss.colorFn ? ss.colorFn(ss.vals[i] ?? 0) : ss.color, name: ss.name, value: cfg.yFmt(ss.vals[i], true) }));
      // vùng bắt chuột rộng hơn cột
      const hitR = sv('rect', { x: cx - band / 2, y: m.t, width: band, height: H - m.t - m.b }, 'fill:transparent');
      const on = e => { p.classList.add('hot'); const r = svg.getBoundingClientRect(); showTip(e.clientX ? e : { clientX: r.left + cx, clientY: r.top + Y(v) }, cfg.tipHead ? cfg.tipHead(i) : c, items); };
      const off = () => { p.classList.remove('hot'); hideTip(); };
      if (k === 0) { hitR.addEventListener('pointermove', on); hitR.addEventListener('pointerleave', off); svg.append(hitR); }
      p.addEventListener('focus', on); p.addEventListener('blur', off);
      svg.append(p);
    });
  });
  // đưa hit-rect lên trên cột để hover ổn định
  $$('rect', svg).forEach(r => svg.append(r));
  host.append(svg);
  if (cfg.endLabel) {
    const i = cats.length - 1, v = cfg.series[0].vals[i];
    if (v != null) { const tx = sv('text', { x: m.l + band * (i + 0.5), y: v >= 0 ? Y(v) - 6 : Y(v) + 14, 'text-anchor': 'end', class: 'endlabel' }); tx.textContent = cfg.yFmt(v, true); svg.append(tx); }
  }
}

// ---------- render ----------
let RANGE = 252, A = null;
let TK = (new URLSearchParams(location.search).get('t') || 'MBB').toUpperCase().replace(/[^A-Z0-9]/g, '');
let BANKS = [], REQ = 0;
const S1 = 'var(--s1)', S2 = 'var(--s2)', S3 = 'var(--s3)';

function tile(label, value, delta, cls) {
  return h('div', { class: 'tile' }, h('div', { class: 'label', text: label }), h('div', { class: 'v', text: value }), delta ? h('div', { class: 'd ' + (cls || ''), text: delta }) : null);
}

function renderHeader() {
  const head = $('#px-head');
  head.replaceChildren();
  if (A.last) {
    const up = A.chg >= 0;
    head.append(document.createTextNode(fmtNum(A.last.close * A.scale)), h('span', { class: 'chg ' + (up ? 'up' : 'down'), text: `${up ? '▲' : '▼'} ${fmtPct(A.chg, 2)}` }));
  }
  const name = pick(obj('company') || {}, ['name', 'company_name', 'short_name']);
  $('#eyebrow').textContent = `${pick(obj('company') || {}, ['exchange']) || ''}${name ? ' · ' + name : ''}`;
  const at = DATA.fetched_at ? new Date(DATA.fetched_at) : null;
  $('#sub').textContent = A.last
    ? `Phiên ${fmtDate(A.last.date)} · dữ liệu tải lúc ${at ? at.toLocaleString('vi-VN') : '—'}${A.lastQ ? ' · BCTC mới nhất ' + A.lastQ.label : ''}`
    : 'Chưa có dữ liệu giá.';
}

function renderTiles() {
  const T = $('#tiles'); T.replaceChildren();
  if (!A.last) return;
  const c = (v, goodUp = true) => (v == null ? '' : (v >= 0) === goodUp ? 'up' : 'down');
  const lq = A.lastQ;
  T.append(
    tile('Giá đóng cửa', fmtNum(A.last.close * A.scale), `Cách đỉnh 52 tuần ${fmtPct(A.fromHi)}`),
    tile('Hiệu suất 1 năm', fmtPct(A.r1y), A.vni1y != null ? `VN-Index ${fmtPct(A.vni1y)}` : `YTD ${fmtPct(A.ytd)}`, c(A.r1y)),
    tile('P/E (LNST năm hoá)', fmtX(A.pe, 1), lq?.annNP ? `LNST năm hoá ${fmtVnd(lq.annNP)}` : 'Thiếu số LNST'),
    tile('P/B', fmtX(A.pb), A.pbMed != null ? `Trung vị giai đoạn ${fmtX(A.pbMed)}` : ''),
    tile('ROE năm hoá', fmtPct(lq?.roe, 1, false), lq ? `Lũy kế ${lq.months} tháng tới ${lq.label}` : ''),
    tile('LNST quý so cùng kỳ', fmtPct(lq?.yoy), lq ? `${lq.label}: ${fmtVnd(lq.npParent)}` : '', c(lq?.yoy)),
    tile('Nợ xấu (NPL)', fmtPct(lq?.npl, 2, false), lq?.ldr != null ? `Cho vay/tiền gửi ${fmtPct(lq.ldr, 0, false)}` : ''),
    tile('Khối ngoại 20 phiên', A.f20 == null ? '—' : (A.fUnitVol ? fmtNum(A.f20) + ' cp' : fmtVnd(A.f20)), A.f20 != null ? `Mua ròng ${A.f20days}/20 phiên` : '', c(A.f20)),
    tile('Vốn hoá', fmtVnd(A.mcap), A.shares ? `≈ ${fmtNum(A.shares / 1e9, 2)} tỷ cp${A.sharesSrc === 'shareholders' ? ` (ước tính từ cổ đông lớn ${fmtDate(A.sharesAsOf)}${A.sharesAdj ? ` + ${A.sharesAdj} đợt chia cp` : ''}${A.sharesRights ? ', chưa gồm phát hành quyền mua' : ''})` : ''}` : 'Không ước tính được số cp'),
    tile('Room ngoại còn', A.roomLeft != null ? fmtNum(A.roomLeft / 1e6, 0) + ' tr cp' : '—', A.roomPct != null ? `~${fmtPct(A.roomPct, 2, false)} số cp` : ''),
  );
}

function renderInsights() {
  const list = insights(A);
  const v = verdict(list);
  $('#verdict-title').textContent = list.length ? v.title : '—';
  $('#verdict-text').textContent = list.length ? v.text : 'Chưa đủ dữ liệu để sinh insight.';
  const ICON = { good: '▲', bad: '▼', warn: '!', neutral: '•' };
  const TONE = { good: 'Tích cực', bad: 'Tiêu cực', warn: 'Cần lưu ý', neutral: 'Trung tính' };
  $('#insights').replaceChildren(...list.map(x => h('li', {}, h('span', { class: 'ic ' + x.tone, text: ICON[x.tone], 'aria-hidden': 'true' }),
    h('div', {}, h('b', { text: x.title }), h('span', { class: 'tone', text: TONE[x.tone] }), h('div', { text: x.text })))));
}

function card(name) { return $(`[data-chart="${name}"]`); }
function renderCharts() {
  const n = RANGE;
  const px = A.px.slice(-n);
  const off = A.px.length - px.length;
  const k = A.scale / 1000; // hiển thị nghìn đồng
  const fK = (v, full) => fmtNum(v, full ? 2 : (v < 100 ? 1 : 0));
  // price
  {
    const c = card('price');
    const s = [
      { name: 'Giá đóng cửa', color: S1, pts: px.map(p => ({ x: p.date, y: p.close * k })) },
      { name: 'MA50', color: S2, pts: px.map((p, i) => ({ x: p.date, y: A.ma50[off + i] != null ? A.ma50[off + i] * (p.close / p.adj) * k : null })), endLabel: false },
      { name: 'MA200', color: S3, pts: px.map((p, i) => ({ x: p.date, y: A.ma200[off + i] != null ? A.ma200[off + i] * (p.close / p.adj) * k : null })), endLabel: false },
    ];
    legend(c, s); lineChart(c, { series: s, yFmt: fK, endLabels: true, height: 300, label: `Giá ${TK} và đường trung bình` });
    tableToggle(c, ['Ngày', 'Giá', 'MA50', 'MA200'], px.slice(-30).reverse().map((p, i0) => { const i = off + px.length - 1 - i0; return [fmtDate(p.date), fK(p.close * k, 1), fK(A.ma50[i] != null ? A.ma50[i] * (p.close / p.adj) * k : null, 1), fK(A.ma200[i] != null ? A.ma200[i] * (p.close / p.adj) * k : null, 1)]; }));
  }
  // relative
  {
    const c = card('relative');
    const vm = new Map(A.vni.map(p => [dkey(p.date), p.close]));
    const pairs = px.map(p => [p.date, p.adj, vm.get(dkey(p.date))]).filter(p => p[2] != null);
    const b0 = pairs[0];
    const s = b0 ? [
      { name: TK, color: S1, pts: pairs.map(p => ({ x: p[0], y: p[1] / b0[1] * 100 })) },
      { name: 'VN-Index', color: S2, pts: pairs.map(p => ({ x: p[0], y: p[2] / b0[2] * 100 })) },
    ] : [];
    legend(c, s); lineChart(c, { series: s, yFmt: (v, f) => fmtNum(v, f ? 1 : 0), endLabels: true, refs: s.length ? [{ y: 100, label: 'Mốc 100' }] : [], empty: 'Chưa có dữ liệu VN-Index', label: `${TK} so với VN-Index` });
    if (pairs.length) tableToggle(c, ['Ngày', TK, 'VN-Index'], pairs.slice(-20).reverse().map(p => [fmtDate(p[0]), fmtNum(p[1] / b0[1] * 100, 1), fmtNum(p[2] / b0[2] * 100, 1)]));
  }
  // drawdown
  {
    const c = card('drawdown');
    const pts = A.dd.slice(-n).map(p => ({ x: p.x, y: p.y * 100 }));
    lineChart(c, { series: [{ name: 'Sụt từ đỉnh', color: S1, pts }], area: true, zero: true, yFmt: (v, f) => fmtNum(v, f ? 1 : 0) + '%', endLabels: true, label: 'Drawdown' });
    tableToggle(c, ['Ngày', 'Sụt từ đỉnh'], pts.slice(-20).reverse().map(p => [fmtDate(p.x), fmtNum(p.y, 1) + '%']));
  }
  // P/B
  {
    const c = card('pb');
    const pts = (A.pbHist || []).slice(-n);
    lineChart(c, { series: [{ name: 'P/B', color: S1, pts }], refs: A.pbMed ? [{ y: A.pbMed, label: `Trung vị giai đoạn ${fmtX(A.pbMed)}` }] : [], yFmt: (v, f) => fmtNum(v, f ? 2 : 1) + 'x', endLabels: true, empty: 'Thiếu số cổ phiếu hoặc vốn chủ để tính P/B', label: 'P/B lịch sử' });
    if (pts.length) tableToggle(c, ['Ngày', 'P/B'], pts.slice(-20).reverse().map(p => [fmtDate(p.x), fmtX(p.y)]));
  }
}

function renderFlows() {
  {
    const c = card('foreign');
    const f = A.flows.slice(-60);
    const useVol = A.fUnitVol;
    const vals = f.map(r => (useVol ? r.netVol : r.net));
    const div = useVol ? 1 : 1e9;
    legend(c, f.length ? [{ name: 'Mua ròng', color: 'var(--pos)', sq: true }, { name: 'Bán ròng', color: 'var(--neg)', sq: true }] : []);
    barChart(c, {
      cats: f.map(r => `${String(r.date.getDate()).padStart(2, '0')}/${String(r.date.getMonth() + 1).padStart(2, '0')}`),
      series: [{ name: useVol ? 'Ròng (cp)' : 'Ròng (tỷ đồng)', vals: vals.map(v => (v == null ? null : v / div)), colorFn: v => (v >= 0 ? 'var(--pos)' : 'var(--neg)') }],
      yFmt: (v, f2) => (v == null ? '—' : fmtNum(v, f2 && !useVol ? 1 : 0)), tipHead: i => fmtDate(f[i].date),
      empty: 'Chưa có dữ liệu khối ngoại', label: 'Khối ngoại ròng',
    });
    tableToggle(c, ['Ngày', useVol ? 'Ròng (cp)' : 'Ròng (tỷ đồng)'], f.slice().reverse().map((r, i) => [fmtDate(r.date), fmtNum((useVol ? r.netVol : r.net) / div, useVol ? 0 : 1)]));
  }
}

function renderFundamentals() {
  const q = A.q.slice(-12), real = A.realQ;
  const bn = v => (v == null ? null : v / 1e9);
  const fT = (v, f) => (v == null ? '—' : fmtNum(v, 0) + (f ? ' tỷ' : ''));
  {
    const c = card('earnings');
    const s = [
      { name: 'Tổng thu nhập hoạt động', color: S1, vals: q.map(r => bn(r.toi)) },
      { name: 'LNST công ty mẹ', color: S2, vals: q.map(r => bn(r.npParent)) },
    ];
    legend(c, q.length ? s.map(x => ({ ...x, sq: true })) : []);
    barChart(c, { cats: q.map(r => r.label), series: s, yFmt: fT, height: 260, empty: 'Chưa có BCTC', label: 'Thu nhập và lợi nhuận theo quý' });
    tableToggle(c, ['Kỳ', 'Tổng TNHĐ (tỷ)', 'Thu nhập lãi thuần (tỷ)', 'LNST mẹ (tỷ)', 'Nguồn'],
      q.slice().reverse().map(r => [r.label, fmtNum(bn(r.toi)), fmtNum(bn(r.nii)), fmtNum(bn(r.npParent)), r.synthetic ? 'Cột cùng kỳ' : 'BCTC kỳ']));
  }
  {
    const c = card('growth');
    const g = real.filter(r => r.yoy != null || r.toiYoy != null);
    const s = [
      { name: 'Tổng thu nhập hoạt động', color: S1, vals: g.map(r => (r.toiYoy == null ? null : r.toiYoy * 100)) },
      { name: 'LNST công ty mẹ', color: S2, vals: g.map(r => (r.yoy == null ? null : r.yoy * 100)) },
    ];
    legend(c, g.length ? s.map(x => ({ ...x, sq: true })) : []);
    barChart(c, { cats: g.map(r => r.label), series: s, yFmt: (v, f) => (v == null ? '—' : fmtNum(v, f ? 1 : 0) + '%'), empty: 'Chưa đủ kỳ để so cùng kỳ', label: 'Tăng trưởng so cùng kỳ' });
    if (g.length) tableToggle(c, ['Kỳ', 'TNHĐ so cùng kỳ', 'LNST so cùng kỳ'], g.slice().reverse().map(r => [r.label, fmtPct(r.toiYoy), fmtPct(r.yoy)]));
  }
  {
    const c = card('npl');
    const g = real.filter(r => r.npl != null);
    barChart(c, { cats: g.map(r => r.label), series: [{ name: 'Tỷ lệ nợ xấu', color: S1, vals: g.map(r => r.npl * 100) }], yFmt: (v, f) => (v == null ? '—' : fmtNum(v, f ? 2 : 1) + '%'), endLabel: true, empty: 'Chưa có số nợ xấu', label: 'Nợ xấu' });
    if (g.length) tableToggle(c, ['Kỳ', 'NPL', 'Chi phí tín dụng năm hoá'], g.slice().reverse().map(r => [r.label, fmtPct(r.npl, 2, false), fmtPct(r.creditCost, 2, false)]));
  }
  {
    const host = $('#bank .tbl'); host.replaceChildren();
    if (!real.length) { host.append(h('div', { class: 'empty', text: 'Chưa có BCTC.' })); return; }
    const cols = ['Chỉ tiêu', ...real.map(r => r.label)];
    const line = (name, f) => [name, ...real.map(f)];
    const data = [
      line('Tổng thu nhập hoạt động (tỷ)', r => fmtNum(bn(r.toi))),
      line('Thu nhập lãi thuần (tỷ)', r => fmtNum(bn(r.nii))),
      line('Lãi thuần dịch vụ (tỷ)', r => fmtNum(bn(r.nfi))),
      line('LNST công ty mẹ (tỷ)', r => fmtNum(bn(r.npParent))),
      line('LNST so cùng kỳ', r => fmtPct(r.yoy)),
      line('ROE năm hoá (lũy kế)', r => fmtPct(r.roe, 1, false)),
      line('CIR (lũy kế)', r => fmtPct(r.cir, 1, false)),
      line('Nợ xấu (NPL)', r => fmtPct(r.npl, 2, false)),
      line('Chi phí tín dụng năm hoá', r => fmtPct(r.creditCost, 2, false)),
      line('Cho vay khách hàng (nghìn tỷ)', r => fmtNum(r.loans / 1e12, 0)),
      line('Tiền gửi khách hàng (nghìn tỷ)', r => fmtNum(r.deposits / 1e12, 0)),
      line('Cho vay / tiền gửi', r => fmtPct(r.ldr, 0, false)),
      line('Tổng tài sản (nghìn tỷ)', r => fmtNum(r.assets / 1e12, 0)),
      line('Vốn chủ sở hữu (nghìn tỷ)', r => fmtNum(r.equityParent / 1e12, 1)),
    ];
    const t = h('table');
    t.append(h('thead', {}, h('tr', {}, ...cols.map((c, i) => h('th', { class: i ? 'n' : '', text: c })))));
    const tb = h('tbody');
    for (const r of data) tb.append(h('tr', {}, ...r.map((v, i) => h('td', { class: i ? 'n' : '', text: v }))));
    t.append(tb); host.append(t);
  }
}

// Bảng chung cho dữ liệu có hình dạng chưa biết trước
const LABELS = {
  'holder.name': 'Quỹ/CTCK', 'holder.type': 'Loại', asset_group: 'Nhóm TS', weight_pct: 'Tỷ trọng DM', ownership_pct: 'Tỷ lệ',
  stock_ratio: 'Tỷ lệ CP', disclosed_on: 'Ngày CBTT', registration_end: 'Hạn GD', holder_name: 'Người GD',
  name: 'Tên', holder_name: 'Cổ đông', shareholder: 'Cổ đông', holder: 'Tên', shares: 'Số cp', quantity: 'Số cp', volume: 'Khối lượng',
  ratio: 'Tỷ lệ', percent: 'Tỷ lệ', ownership: 'Tỷ lệ', pct: 'Tỷ lệ', ownership_pct: 'Tỷ lệ', as_of: 'Ngày số liệu', date: 'Ngày',
  type: 'Loại', holder_type: 'Loại', fund_name: 'Quỹ/CTCK', firm: 'CTCK', fund: 'Quỹ', value: 'Giá trị', market_value: 'Giá trị',
  weight: 'Tỷ trọng', period: 'Kỳ', ex_date: 'Ngày GDKHQ', ex_right_date: 'Ngày GDKHQ', record_date: 'Ngày chốt', payment_date: 'Ngày trả',
  pay_date: 'Ngày trả', cash_per_share: 'Tiền/cp', rate: 'Tỷ lệ', amount: 'Giá trị', ratio_text: 'Tỷ lệ', year: 'Năm',
  side: 'Chiều', kind: 'Loại', person: 'Người GD', insider: 'Người GD', insider_name: 'Người GD', position: 'Chức vụ', relation: 'Quan hệ',
  registered_volume: 'KL đăng ký', executed_volume: 'KL thực hiện', from_date: 'Từ ngày', to_date: 'Đến ngày', published_at: 'Công bố',
  change: 'Thay đổi', change_shares: 'Thay đổi cp',
};
function fmtCell(k, v) {
  if (v == null || v === '') return '—';
  if (typeof v === 'number') {
    if (/_pct$/.test(k)) return fmtNum(v, 2) + '%';
    if (/ratio|percent|weight|ownership|rate/.test(k)) return fmtNum(Math.abs(v) <= 1.5 ? v * 100 : v, 2) + '%';
    if (/value|amount|cash/.test(k) && Math.abs(v) >= 1e6) return fmtVnd(v);
    return fmtNum(v, Number.isInteger(v) ? 0 : 2);
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v)) return fmtDate(toDate(v.slice(0, 10)));
  if (typeof v === 'string' && ENUM[v]) return ENUM[v];
  if (typeof v === 'boolean') return v ? 'Có' : 'Không';
  if (typeof v === 'object') return pick(v, ['name', 'label', 'title']) ?? '—';
  return String(v);
}
function genericTable(id, list, cols, emptyMsg, sortKey, limit = 40) {
  const host = $(`#${id} .tbl`);
  host.replaceChildren();
  const ds = { 'tbl-shareholders': 'shareholders', 'tbl-holdings': 'holdings', 'tbl-dividends': 'dividends', 'tbl-insider': 'insider_trades' }[id];
  const st = DATA.datasets?.[ds];
  if (st && !st.ok) { host.append(h('div', { class: 'empty', text: `Không tải được (${st.error?.code || st.error?.status}).` })); return; }
  if (!list.length) { host.append(h('div', { class: 'empty', text: emptyMsg })); return; }
  cols = cols.filter(k => list.some(r => getp(r, k) != null));
  const data = list.slice();
  if (sortKey) data.sort((a, b) => {
    const x = getp(a, sortKey), y = getp(b, sortKey);
    if (typeof x === 'number' || typeof y === 'number') return (num(y) ?? -Infinity) - (num(x) ?? -Infinity);
    return String(y ?? '').localeCompare(String(x ?? ''));
  });
  const isNum = k => list.some(r => typeof getp(r, k) === 'number');
  const t = h('table');
  t.append(h('thead', {}, h('tr', {}, ...cols.map(k => h('th', { class: isNum(k) ? 'n' : '', text: LABELS[k] || k.replace(/_/g, ' ') })))));
  const tb = h('tbody');
  for (const r of data.slice(0, limit)) {
    const tr = h('tr');
    cols.forEach(k => {
      const v = getp(r, k);
      const url = safeUrl(pick(r, ['url', 'source_url', 'link']));
      const td = h('td', { class: isNum(k) ? 'n' : '' });
      if (k === cols[0] && url) td.append(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: fmtCell(k, v) }));
      else td.textContent = fmtCell(k, v);
      tr.append(td);
    });
    tb.append(tr);
  }
  t.append(tb); host.append(t);
}

function renderTables() {
  genericTable('tbl-shareholders', rows('shareholders'), ['name', 'holder_type', 'shares', 'ownership_pct', 'as_of'], 'Chưa có dữ liệu cổ đông lớn.', 'shares', 15);
  genericTable('tbl-holdings', rows('holdings'), ['holder.name', 'holder.type', 'asset_group', 'value', 'weight_pct', 'shares', 'as_of'], `Chưa có quỹ hay CTCK nào công bố nắm ${TK}.`, 'value', 25);
  genericTable('tbl-dividends', rows('dividends'), ['ex_date', 'type', 'cash_per_share', 'stock_ratio', 'payment_date'], 'Chưa có dữ liệu cổ tức.', 'ex_date');
  genericTable('tbl-insider', rows('insider_trades'), ['disclosed_on', 'holder_name', 'position', 'side', 'kind', 'registered_volume', 'executed_volume', 'registration_end'], 'Không có giao dịch nội bộ trong 2 năm.', 'disclosed_on', 30);

  const ul = $('#news .news'); ul.replaceChildren();
  const st = DATA.datasets?.news;
  const news = rows('news').slice().sort((a, b) => String(b.last_published_at || b.published_at || '').localeCompare(String(a.last_published_at || a.published_at || '')));
  if (st && !st.ok) { ul.append(h('li', { class: 'empty', text: `Không tải được tin (${st.error?.code || st.error?.status}).` })); return; }
  if (!news.length) { ul.append(h('li', { class: 'empty', text: `Không có tin về ${TK} trong 30 ngày.` })); return; }
  const SENT = { positive: 'Tích cực', negative: 'Tiêu cực', neutral: 'Trung tính' };
  for (const n of news.slice(0, 15)) {
    const url = safeUrl(pick(n, ['url', 'sources.0.url', 'link']));
    const title = pick(n, ['title', 'headline']) || '(không tiêu đề)';
    const when = toDate(pick(n, ['last_published_at', 'published_at', 'first_published_at']));
    const meta = [when ? when.toLocaleString('vi-VN') : null, SENT[n.sentiment], n.source_count ? `${n.source_count} nguồn` : null, pick(n, ['sources.0.outlet'])].filter(Boolean).join(' · ');
    const li = h('li', {}, url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: title }) : h('b', { text: title }), h('div', { class: 'meta', text: meta }));
    const sum = pick(n, ['summary']);
    if (sum) li.append(h('div', { class: 'sum', text: sum }));
    ul.append(li);
  }
}

function renderStatus() {
  const box = $('#ds-status'); box.replaceChildren();
  const bad = Object.entries(DATA.datasets || {}).filter(([, v]) => !v.ok);
  if (bad.length) box.append(h('p', { class: 'err', text: 'Bộ dữ liệu không tải được: ' + bad.map(([k, v]) => `${k} (${v.error?.status ?? ''} ${v.error?.code ?? ''})`).join(', ') }));
  const me = obj('me');
  if (me) {
    const plan = pick(me, ['plan.name', 'plan', 'account.plan']);
    const env = pick(me, ['environment', 'key.environment', 'livemode']);
    box.append(h('p', { text: `Khoá: ${env === true ? 'live' : env || '—'}${plan && typeof plan === 'string' ? ' · gói ' + plan : ''}` }));
  }
}

function showBanner(html) { const b = $('#banner'); b.hidden = !html; b.replaceChildren(); if (html) b.append(...html); }

function renderAll() {
  A = analyse();
  renderHeader(); renderTiles(); renderInsights();
  if (A.px.length) renderCharts(); else $$('[data-chart="price"],[data-chart="relative"],[data-chart="drawdown"],[data-chart="pb"]').forEach(c => { $('.chart', c).replaceChildren(h('div', { class: 'empty', text: 'Chưa có dữ liệu giá' })); });
  renderFlows(); renderFundamentals(); renderTables(); renderStatus();
}

function setTicker(t) {
  TK = t;
  $$('.tk').forEach(e => { e.textContent = TK; });
  document.title = `${TK} · Dashboard phân tích ngân hàng`;
  const sel = $('#ticker'); if (sel.value !== TK) sel.value = TK;
}

async function loadBanks() {
  try {
    const r = await fetch('/api/banks');
    const list = await r.json();
    if (!Array.isArray(list) || !list.length) return;
    BANKS = list;
    const sel = $('#ticker');
    sel.replaceChildren(...list.map(b => {
      const c = b.coverage || {};
      const note = c.first_period && c.first_period === c.latest_period ? ' · 1 quý BCTC' : '';
      return h('option', { value: b.ticker, text: `${b.ticker} · ${b.name || ''} (${b.exchange || ''})${note}` });
    }));
    if (!list.some(b => b.ticker === TK)) setTicker('MBB');
    sel.value = TK;
  } catch (e) { /* giữ ô chọn mặc định */ }
}

async function load(force) {
  const my = ++REQ;
  const btn = $('#refresh'), sel = $('#ticker');
  btn.disabled = true; btn.textContent = force ? 'Đang gọi API…' : 'Đang tải…';
  const slow = setTimeout(() => { if (my === REQ) showBanner([h('b', { text: `Đang tải dữ liệu ${TK} từ Wealbee… ` }), document.createTextNode('Lần đầu mở một mã mất khoảng 30–60 giây vì API giới hạn 30 lượt gọi mỗi phút.')]); }, 700);
  try {
    const r = await fetch(`/api/data?t=${encodeURIComponent(TK)}` + (force ? '&refresh=1' : ''));
    const res = await r.json();
    if (my !== REQ) return; // người dùng đã chọn mã khác
    if (res.error) { showBanner([h('b', { text: 'Không mở được mã này. ' }), document.createTextNode(res.error === 'not_a_bank' ? `${res.ticker} không nằm trong danh sách ngân hàng.` : String(res.error))]); return; }
    DATA = res;
    if (DATA.no_key) {
      showBanner([h('b', { text: 'Chưa có API key. ' }), document.createTextNode('Mở file '), h('code', { text: '~/mbb-dashboard/.env' }), document.createTextNode(', dán khoá sau '), h('code', { text: 'WEALBEE_API_KEY=' }), document.createTextNode(', lưu file rồi bấm “Tải lại từ API”.')]);
      $('#sub').textContent = 'Đang chờ API key.';
      return;
    }
    const auth = Object.values(DATA.datasets).find(v => v.error?.status === 401);
    if (auth) showBanner([h('b', { text: 'Khoá bị từ chối (401). ' }), document.createTextNode('Kiểm tra lại khoá trong .env: còn hạn, chưa thu hồi, chép đủ ký tự.')]);
    else showBanner(null);
    renderAll();
  } catch (e) {
    if (my === REQ) showBanner([h('b', { text: 'Không kết nối được server local. ' }), document.createTextNode(String(e))]);
  } finally {
    clearTimeout(slow);
    if (my === REQ) { btn.disabled = false; btn.textContent = 'Tải lại từ API'; }
  }
}

$$('.filters button').forEach(b => b.addEventListener('click', () => {
  $$('.filters button').forEach(x => x.classList.toggle('on', x === b));
  RANGE = +b.dataset.range; if (A?.px?.length) renderCharts();
}));
$('#refresh').addEventListener('click', () => load(true));
$('#ticker').addEventListener('change', e => {
  setTicker(e.target.value);
  history.replaceState(null, '', `?t=${TK}`);
  $('#sub').textContent = `Đang tải ${TK}…`;
  load(false);
});
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => DATA && !DATA.no_key && renderAll(), 150); });
setTicker(TK);
loadBanks().then(() => load(false));
