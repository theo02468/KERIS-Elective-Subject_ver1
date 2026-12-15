/* =============================================================================
 * charts.js — 그리기 도우미 (계산 없음 · 받은 값으로 HTML·SVG 문자열만 만듦)
 *   Charts.esc   : HTML 이스케이프
 *   Charts.line  : 연도별 꺾은선 (현재대시보드 v8-charts line 과 같은 모양 · 선택 학년도 하늘색 띠)
 * ========================================================================== */
var Charts = (function () {
  "use strict";
  var NAVY = "#063a74", GRID = "#e3e6e8", SOFT = "#5b6167", INK = "#1e2124", MUTE = "#9aa3ad";
  var esc = function (s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
  var ok = function (v) { return v != null && isFinite(v); };

  function ticks(lo, hi, n) {
    var span = (hi - lo) || Math.abs(hi) || 1, raw = span / (n || 4), mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var st = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).filter(function (s) { return s >= raw * 0.999; })[0] || raw;
    var a = Math.floor(lo / st + 1e-9) * st, b = Math.ceil(hi / st - 1e-9) * st, t = [];
    for (var x = a; x <= b + st / 2; x += st) t.push(+x.toFixed(6));
    return { t: t, d: st >= 1 ? 0 : st >= 0.1 ? 1 : 2 };
  }
  function txt(x, y, s, o) {
    o = o || {};
    return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" font-size="' + (o.size || 12) + '" fill="' + (o.fill || SOFT) + '"' +
      (o.anchor ? ' text-anchor="' + o.anchor + '"' : "") + (o.weight ? ' font-weight="' + o.weight + '"' : "") +
      (o.halo ? ' stroke="#ffffff" stroke-width="3" paint-order="stroke"' : "") + ">" + esc(s) + "</text>";
  }

  /* o = { pts:[{label, v}], d 소수 자리, hl 강조 위치, color, W, H, L, R, inset } */
  function line(o) {
    var W = o.W || 680, H = o.H || 250, L = o.L || 56, R = o.R || 20, T = 42, B = H - 28, IN = o.inset == null ? 18 : o.inset;
    var pts = o.pts, vals = pts.map(function (p) { return p.v; }).filter(ok);
    if (!vals.length) return '<div class="none">자료 없음</div>';
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.1 || 1;
    var tk = ticks(Math.max(0, lo - pad), hi + pad, 4); lo = tk.t[0]; hi = tk.t[tk.t.length - 1];
    var n = pts.length;
    var X = function (i) { return n === 1 ? (L + W - R) / 2 : L + IN + i * ((W - R - L - IN * 2) / (n - 1)); };
    var Y = function (v) { return B - (v - lo) / ((hi - lo) || 1) * (B - T); };
    var col = o.color || NAVY, k = [], fmt = function (v, d) { return Calc.f(v, d); };
    if (o.hl != null && o.hl >= 0 && o.hl < n) {
      var bw = n > 1 ? (W - R - L - IN * 2) / (n - 1) * 0.62 : 60, xc = X(o.hl), half = Math.max(12, Math.min(bw / 2, xc - L + 4, W - xc - 2));
      k.push('<rect x="' + (xc - half).toFixed(1) + '" y="' + (T - 8) + '" width="' + (half * 2).toFixed(1) + '" height="' + (B - T + 32) + '" fill="#e3edf8" rx="3"/>');
    }
    tk.t.forEach(function (t) {
      k.push('<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" stroke="' + GRID + '"/>');
      k.push(txt(L - 8, Y(t) + 4, fmt(t, tk.d), { anchor: "end" }));
    });
    var d = "", pen = false;
    pts.forEach(function (p, i) { if (!ok(p.v)) { pen = false; return; } d += (pen ? "L" : "M") + X(i).toFixed(1) + " " + Y(p.v).toFixed(1) + " "; pen = true; });
    if (d) k.push('<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2.4"/>');
    pts.forEach(function (p, i) {
      k.push(txt(X(i), B + 18, p.label, { anchor: "middle" }));
      if (!ok(p.v)) { k.push(txt(X(i), B - 8, "자료 없음", { anchor: "middle", size: 11.5 })); return; }
      k.push('<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="' + (i === o.hl ? 5 : 3.6) + '" fill="#ffffff" stroke="' + col + '" stroke-width="2"><title>' + esc(p.label + " · " + fmt(p.v, o.d)) + "</title></circle>");
      if (n <= 12) k.push(txt(X(i), Y(p.v) - 9, fmt(p.v, o.d), { anchor: "middle", fill: INK, weight: 700, halo: true }));
    });
    k.push('<line x1="' + L + '" x2="' + (W - R) + '" y1="' + B + '" y2="' + B + '" stroke="' + MUTE + '"/>');
    return '<svg viewBox="0 0 ' + W + " " + H + '" style="width:100%; height:auto; display:block" role="img">' + k.join("") + "</svg>";
  }

  return { esc: esc, line: line };
})();
