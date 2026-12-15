/* =============================================================================
 * calc.js — 표시 형식 · 화면 계산 (API 합계 → 평균·비율·전년 대비)
 *   자료 없음(null) 은 계산하지 않고 "—" 로 표시
 * ========================================================================== */
var Calc = (function () {
  "use strict";
  var NF = {}, COL = new Intl.Collator("ko");
  var ok = function (v) { return v != null && isFinite(v); };
  function nf(d) { return NF[d] || (NF[d] = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d })); }
  // 숫자 → 문자 (자료 없음 = —)
  function f(v, d) { return ok(v) ? nf(d == null ? 1 : d).format(v) : "—"; }
  // 증감 → +1.2개 · −0.3개 · ±0개
  function sg(v, d, u) {
    if (!ok(v)) return "—";
    if (Math.abs(v) < 0.5 * Math.pow(10, -d)) return "±0" + u;
    return (v > 0 ? "+" : "−") + nf(d).format(Math.abs(v)) + u;
  }
  // 증감 색 (늘면 빨강 · 줄면 검정 · 같거나 없으면 회색)
  function dc(v, d) { return !ok(v) || Math.abs(v) < 0.5 * Math.pow(10, -d) ? "#5b6167" : v > 0 ? "#d93a1a" : "#1e2124"; }
  function diff(a, b) { return ok(a) && ok(b) ? a - b : null; }
  // 학교당 평균 = 합 ÷ 학교 수 (학교 0 · 합 없음 = null)
  function per(sum, n) { return ok(sum) && n ? sum / n : null; }
  // 1인당 시수 = 시간 합 ÷ 교원 수
  function hrPer(hr, n) { return ok(hr) && n ? hr / n : null; }
  function cmp(a, b) { return COL.compare(a, b); }

  // 003·006 선택과목 합 → 학교당 값 {k 개설 학교 수, n 선택과목, clsf 분류된 선택과목, spc 전문교과}
  function sbj(r) {
    var k = r ? r.estblSchlCnt || 0 : 0;
    return { k: k, schl: r ? r.schlCnt || 0 : 0, n: per(r && r.sbjctCnt, k), clsf: per(r && r.clsfSbjctCnt, k), spc: per(r && r.spcSbjctCnt, k) };
  }
  // 007 교과(군) × 학교유형 → [{name, sn, v 학교당}] (분모 = 003 개설 학교 수 · 표시 순서)
  function areas(rows, k) {
    var m = {};
    (rows || []).forEach(function (r) {
      var a = m[r.sbjctGrpDispNm] || (m[r.sbjctGrpDispNm] = { name: r.sbjctGrpDispNm, sn: r.dispSn, sum: 0, byType: {} });
      a.sum += r.sbjctCnt;
      var t = r.schlTypeNm || "자료 없음"; a.byType[t] = (a.byType[t] || 0) + r.sbjctCnt;
    });
    return Object.keys(m).map(function (x) { var a = m[x]; a.v = per(a.sum, k); return a; })
      .sort(function (p, q) { return p.sn - q.sn; });
  }
  function areaMap(list) { var o = {}; (list || []).forEach(function (a) { o[a.name] = a.v; }); return o; }
  // 개설 학교 구성 (학교유형별 과목 수 비중 · 일반고·자율고 합침)
  function mix(a) {
    if (!a) return "";
    var t = {}, tot = 0;
    Object.keys(a.byType).forEach(function (k) { var g = k === "일반고" || k === "자율고" ? "일반고·자율고" : k; t[g] = (t[g] || 0) + a.byType[k]; tot += a.byType[k]; });
    if (!tot) return "";
    return ["특성화고", "특목고", "일반고·자율고"].filter(function (k) { return t[k]; })
      .map(function (k) { return k + " " + f(t[k] / tot * 100, 0) + "%"; }).join(" · ");
  }
  // 지도 구간 (현재대시보드와 같은 규칙: 4칸 폭이 값 범위를 덮는 깔끔한 간격 · 5구간)
  function bins(vals) {
    var nums = vals.filter(ok);
    if (!nums.length) return { brk: [0, 1, 2, 3, 4], bin: function () { return 0; } };
    var mn = Math.min.apply(null, nums), mx = Math.max.apply(null, nums);
    var step = [1, 2, 5, 10, 20, 25, 50].filter(function (s) { return s * 4 >= (mx - mn) * 0.9; })[0] || 50;
    var st0 = Math.floor(mn / step) * step, brk = [0, 1, 2, 3, 4].map(function (i) { return st0 + i * step; });
    return { brk: brk, bin: function (x) { var i = 0; for (var k = 1; k < 5; k++) if (x >= brk[k]) i = k; return i; } };
  }
  // 핵심 요약 문장 → 숫자 강조 조각 [{t, c, w}]
  function hl(l) {
    var out = [], re = /([+−]\d[\d,]*(?:\.\d+)?(?:%p|개교|개|명|시간|h|%)?|\d[\d,]*(?:\.\d+)?(?:%p|개교|개|명|시간|%))/g, i = 0, m;
    while ((m = re.exec(l))) {
      if (m.index > i) out.push({ t: l.slice(i, m.index), c: "#1e2124", w: 400 });
      var t = m[0]; out.push({ t: t, c: t[0] === "+" ? "#d93a1a" : t[0] === "−" ? "#063a74" : "#1e2124", w: 700 });
      i = m.index + t.length;
    }
    if (i < l.length) out.push({ t: l.slice(i), c: "#1e2124", w: 400 });
    return out;
  }

  return { ok: ok, f: f, sg: sg, dc: dc, diff: diff, per: per, hrPer: hrPer, cmp: cmp, sbj: sbj, areas: areas, areaMap: areaMap, mix: mix, bins: bins, hl: hl };
})();
