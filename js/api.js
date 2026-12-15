/* =============================================================================
 * api.js (GitHub Pages 정적판) — 서버 API 대신 data/subject-data.json 으로 같은 응답을 계산
 *   _참고/pages_build/build_pages.py 가 front/js/api.js 자리에 복사 (모비젠 전달본은 front/js/api.js 그대로)
 *   계산 = src/subject_pipeline/api/service.py 를 그대로 옮김 · 응답 필드·순서 같음 (check/verify.html 로 대조)
 *   화면(dashboard.js)이 쓰는 함수 이름은 같음: get · base · takeLog · summary
 * ========================================================================== */
var API = (function () {
  "use strict";
  var DATA_URL = window.SUBJECT_STATIC_DATA || "data/subject-data.json";
  var base = "static";
  var cache = {}, log = [], DB = null;

  function query(params) {
    return Object.keys(params || {}).sort().filter(function (k) {
      var v = params[k]; return v != null && v !== "";
    }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])); }).join("&");
  }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function r2(v) { return Math.round(v * 100) / 100; }

  /* ---- 자료 읽기 · 색인 ------------------------------------------------------ */
  function prep(raw) {
    var S = raw.str, s = function (i) { return i < 0 ? null : S[i]; };
    var D = { ref: raw.ref, t1: {}, t2: {}, t3: {}, years: [] };
    var A = raw.attr, attr = A.nm.map(function (_, i) {
      return { nm: S[A.nm[i]], grp: s(A.grp[i]), typ: s(A.typ[i]), sel: !!(A.f[i] & 1), clsf: !!(A.f[i] & 2), spc: !!(A.f[i] & 4) };
    });
    var t1 = raw.t1;
    t1.y.forEach(function (yi, i) {
      var y = S[yi], o = { cd: S[t1.cd[i]], nm: S[t1.nm[i]], sg: s(t1.sg[i]), ed: s(t1.ed[i]), ty: s(t1.ty[i]), fn: s(t1.fn[i]),
        rg: s(t1.rg[i]), mw: s(t1.mw[i]), sc: s(t1.sc[i]), cc: t1.cc[i] };
      (D.t1[y] || (D.t1[y] = [])).push(o);
    });
    D.years = Object.keys(D.t1).sort();
    var t2 = raw.t2;
    t2.y.forEach(function (yi, i) {
      var y = S[yi], cd = S[t2.s[i]], m = D.t2[y] || (D.t2[y] = {});
      (m[cd] || (m[cd] = [])).push({ cd: cd, g: String(t2.g[i]), a: attr[t2.a[i]], n: S[t2.n[i]] });
    });
    var t3 = raw.t3;
    t3.y.forEach(function (yi, i) {
      var y = S[yi], cd = S[t3.s[i]], m = D.t3[y] || (D.t3[y] = {});
      (m[cd] || (m[cd] = [])).push({ cd: cd, t: S[t3.t[i]], n: t3.n[i], h: t3.h[i] });
    });
    return D;
  }
  function load() {
    if (!DB) DB = fetch(DATA_URL).then(function (r) {
      if (!r.ok) throw new Error("자료 파일을 읽지 못했습니다 (" + r.status + ")");
      return r.json();
    }).then(prep).catch(function (e) { DB = null; throw e; });
    return DB;
  }

  /* ---- 대상 학교 · 자료 범위 (service.pool · _t2 · _t3) -------------------- */
  function pool(D, yr, q) {
    var d = D.t1[yr] || [];
    if (q.schlCd) return d.filter(function (o) { return o.cd === q.schlCd; });
    return d.filter(function (o) {
      return (!q.edofNm || o.ed === q.edofNm) && (!q.sigunNm || o.sg === q.sigunNm) && (!q.schlTypeNm || o.ty === q.schlTypeNm);
    });
  }
  function t2of(D, yr, p, g) {
    var m = D.t2[yr] || {}, out = [];
    p.forEach(function (o) { (m[o.cd] || []).forEach(function (r) { if (!g || r.g === g) out.push(r); }); });
    return out;
  }
  function t3of(D, yr, p) {
    var m = D.t3[yr] || {}, out = [];
    p.forEach(function (o) { (m[o.cd] || []).forEach(function (r) { out.push(r); }); });
    return out;
  }
  // 학교별 선택과목 · 분류된 선택과목 · 전문교과 수 (정규화명 고유 개수 · 개설 행이 있는 학교만)
  function schoolCounts(rows) {
    var m = {};
    rows.forEach(function (r) {
      var c = m[r.cd] || (m[r.cd] = { sbjct: {}, clsf: {}, spc: {} });
      if (r.a.sel) c.sbjct[r.a.nm] = 1;
      if (r.a.clsf) c.clsf[r.a.nm] = 1;
      if (r.a.spc) c.spc[r.a.nm] = 1;
    });
    var out = {};
    Object.keys(m).forEach(function (k) {
      out[k] = { sbjct: Object.keys(m[k].sbjct).length, clsf: Object.keys(m[k].clsf).length, spc: Object.keys(m[k].spc).length };
    });
    return out;
  }
  function sumOf(c, keys) {
    var n = keys.length, s = { sbjct: 0, clsf: 0, spc: 0 };
    keys.forEach(function (k) { s.sbjct += c[k].sbjct; s.clsf += c[k].clsf; s.spc += c[k].spc; });
    return { estblSchlCnt: n, sbjctCnt: n ? s.sbjct : null, clsfSbjctCnt: n ? s.clsf : null, spcSbjctCnt: n ? s.spc : null };
  }
  function summary(nPool, rows) {
    var c = schoolCounts(rows), r = sumOf(c, Object.keys(c));
    return { schlCnt: nPool, estblSchlCnt: r.estblSchlCnt, sbjctCnt: r.sbjctCnt, clsfSbjctCnt: r.clsfSbjctCnt, spcSbjctCnt: r.spcSbjctCnt };
  }
  // 대상 학교를 구분값으로 나눈 summary → {구분값(없으면 "\u0000NA"): 합계}
  var NA = "\u0000NA";
  function grouped(p, rows, keyOf) {
    var c = schoolCounts(rows), kOf = {}, cnt = {}, out = {};
    p.forEach(function (o) { var k = keyOf(o); k = k == null ? NA : k; kOf[o.cd] = k; cnt[k] = (cnt[k] || 0) + 1; });
    Object.keys(cnt).forEach(function (k) {
      var r = sumOf(c, Object.keys(c).filter(function (cd) { return kOf[cd] === k; }));
      out[k] = { schlCnt: cnt[k], estblSchlCnt: r.estblSchlCnt, sbjctCnt: r.sbjctCnt, clsfSbjctCnt: r.clsfSbjctCnt, spcSbjctCnt: r.spcSbjctCnt };
    });
    return out;
  }
  function grpSn(D, nm) { var i = D.ref.grpOrder.indexOf(nm); return i >= 0 ? i + 1 : D.ref.grpOrder.length + 1; }
  function nunique(list) { var m = {}; list.forEach(function (x) { m[x] = 1; }); return Object.keys(m).length; }

  /* ---- 001 ~ 013 ------------------------------------------------------------ */
  var ATTR = { scale: "sc", rgn: "rg", fndn: "fn", mwmn: "mw" };
  var F = {
    "001": function (D) {
      return D.years.map(function (y) {
        var d = D.t1[y];
        return { grdrYr: y, schlCnt: d.length, mwmnDataYn: d.some(function (o) { return o.mw != null; }) ? "Y" : "N" };
      });
    },
    "002": function (D, q) {
      return pool(D, q.grdrYr, {}).slice().sort(function (a, b) { return cmp(a.nm, b.nm) || cmp(a.cd, b.cd); }).map(function (o) {
        return { schlCd: o.cd, schlNm: o.nm, sigunNm: o.sg, edofNm: o.ed, schlTypeNm: o.ty, fndnSeNm: o.fn, rgnPbadmsSeNm: o.rg,
          mwmnSchlSeNm: o.mw, clasCnt: o.cc, schlScaleNm: o.sc };
      });
    },
    "003": function (D, q) {
      var p = pool(D, q.grdrYr, q);
      return summary(p.length, t2of(D, q.grdrYr, p, q.grdrCd));
    },
    "004": function (D, q) {
      var p = pool(D, q.grdrYr, { schlTypeNm: q.schlTypeNm });
      var by = grouped(p, t2of(D, q.grdrYr, p, q.grdrCd), function (o) { return o.sg; });
      var E = { schlCnt: 0, estblSchlCnt: 0, sbjctCnt: null, clsfSbjctCnt: null, spcSbjctCnt: null };
      return Object.keys(D.ref.sggEdof).sort(cmp).map(function (sg) {
        var v = by[sg] || E;
        return { sigunNm: sg, edofNm: D.ref.sggEdof[sg], schlCnt: v.schlCnt, estblSchlCnt: v.estblSchlCnt, sbjctCnt: v.sbjctCnt,
          clsfSbjctCnt: v.clsfSbjctCnt, spcSbjctCnt: v.spcSbjctCnt };
      });
    },
    "005": function (D, q) {
      var col = ATTR[q.attrSe];
      var p = pool(D, q.grdrYr, { edofNm: q.edofNm, sigunNm: q.sigunNm, schlTypeNm: q.schlTypeNm });
      var by = grouped(p, t2of(D, q.grdrYr, p, q.grdrCd), function (o) { return o[col]; });
      return Object.keys(by).map(function (k) {
        var v = by[k];
        return { attrNm: k === NA ? null : k, schlCnt: v.schlCnt, estblSchlCnt: v.estblSchlCnt, sbjctCnt: v.sbjctCnt,
          clsfSbjctCnt: v.clsfSbjctCnt, spcSbjctCnt: v.spcSbjctCnt };
      }).sort(function (a, b) { return ((a.attrNm === null) - (b.attrNm === null)) || cmp(a.attrNm || "", b.attrNm || ""); });
    },
    "006": function (D, q) {
      var out = [];
      for (var y = +q.fromYr; y <= +q.toYr; y++) {
        var s = F["003"](D, { grdrYr: String(y), edofNm: q.edofNm, sigunNm: q.sigunNm, schlTypeNm: q.schlTypeNm, schlCd: q.schlCd, grdrCd: q.grdrCd });
        out.push({ grdrYr: String(y), schlCnt: s.schlCnt, estblSchlCnt: s.estblSchlCnt, sbjctCnt: s.sbjctCnt, clsfSbjctCnt: s.clsfSbjctCnt, spcSbjctCnt: s.spcSbjctCnt });
      }
      return out;
    },
    "007": function (D, q) {
      var p = pool(D, q.grdrYr, q), tyOf = {};
      p.forEach(function (o) { tyOf[o.cd] = o.ty; });
      var per = {};   // grp|school → 정규화명
      t2of(D, q.grdrYr, p, q.grdrCd).forEach(function (r) {
        if (!r.a.sel) return;
        var k = r.a.grp + "\u0001" + r.cd; (per[k] || (per[k] = {}))[r.a.nm] = 1;
      });
      var g = {};
      Object.keys(per).forEach(function (k) {
        var sp = k.split("\u0001"), grp = sp[0], cd = sp[1], ty = tyOf[cd] == null ? NA : tyOf[cd], gk = grp + "\u0001" + ty;
        var x = g[gk] || (g[gk] = { grp: grp, ty: ty, sch: {}, n: 0 });
        x.sch[cd] = 1; x.n += Object.keys(per[k]).length;
      });
      return Object.keys(g).map(function (k) {
        var x = g[k];
        return { sbjctGrpDispNm: x.grp, dispSn: grpSn(D, x.grp), schlTypeNm: x.ty === NA ? null : x.ty,
          estblSchlCnt: Object.keys(x.sch).length, sbjctCnt: x.n };
      }).sort(function (a, b) { return (a.dispSn - b.dispSn) || cmp(a.schlTypeNm || "", b.schlTypeNm || ""); });
    },
    "008": function (D, q) {
      var p = pool(D, q.grdrYr, q);
      var d = t2of(D, q.grdrYr, p, q.grdrCd).filter(function (r) { return r.a.sel && r.a.grp === q.sbjctGrpDispNm; });
      var m = {};
      d.forEach(function (r) {
        var k = r.g + "\u0001" + r.a.nm, x = m[k] || (m[k] = { g: r.g, nm: r.a.nm, sch: {}, nmS: {}, tyS: {} });
        x.sch[r.cd] = 1;
        (x.nmS[r.n] || (x.nmS[r.n] = {}))[r.cd] = 1;
        (x.tyS[r.a.typ] || (x.tyS[r.a.typ] = {}))[r.cd] = 1;
      });
      // 대표 = 가장 많은 학교가 쓴 값 (같으면 가나다순)
      var top = function (o) {
        return Object.keys(o).map(function (k) { return [k, Object.keys(o[k]).length]; })
          .sort(function (a, b) { return (b[1] - a[1]) || cmp(a[0], b[0]); })[0][0];
      };
      return Object.keys(m).map(function (k) {
        var x = m[k];
        return { grdrCd: x.g, sbjctNormNm: x.nm, estblSbjctNm: top(x.nmS), sbjctTypeDispNm: top(x.tyS), estblSchlCnt: Object.keys(x.sch).length };
      }).sort(function (a, b) { return cmp(a.grdrCd, b.grdrCd) || (b.estblSchlCnt - a.estblSchlCnt) || cmp(a.estblSbjctNm, b.estblSbjctNm); });
    },
    "009": function (D, q) {
      var p = pool(D, q.grdrYr, q), rows = t2of(D, q.grdrYr, p, q.grdrCd);
      if (!rows.length) return [];
      var est = {}, per = {};
      rows.forEach(function (r) {
        (est[r.g] || (est[r.g] = {}))[r.cd] = 1;
        if (!r.a.sel) return;
        var k = r.g + "\u0001" + r.a.typ; (per[k] || (per[k] = {}));
        (per[k][r.cd] || (per[k][r.cd] = {}))[r.a.nm] = 1;
      });
      var out = [];
      Object.keys(est).sort(cmp).forEach(function (g) {
        D.ref.typeOrder.forEach(function (t) {
          var x = per[g + "\u0001" + t] || {}, n = 0;
          Object.keys(x).forEach(function (cd) { n += Object.keys(x[cd]).length; });
          out.push({ grdrCd: g, currRevYr: D.ref.currRev[q.grdrYr + "|" + g] || null, sbjctTypeDispNm: t,
            estblSchlCnt: Object.keys(est[g]).length, sbjctCnt: n });
        });
      });
      return out;
    },
    "010": function (D, q) {
      var p = pool(D, q.grdrYr, q), c = schoolCounts(t2of(D, q.grdrYr, p, q.grdrCd)), t = {};
      t3of(D, q.grdrYr, p).forEach(function (r) {
        var x = t[r.cd] || (t[r.cd] = { n: null, h: null });
        if (r.n != null) x.n = (x.n || 0) + r.n;
        if (r.h != null) x.h = (x.h || 0) + r.h;
      });
      return p.slice().sort(function (a, b) { return cmp(a.nm, b.nm) || cmp(a.cd, b.cd); }).map(function (o) {
        var a = c[o.cd], b = t[o.cd];
        return { schlCd: o.cd, schlNm: o.nm, schlTypeNm: o.ty, sbjctCnt: a ? a.sbjct : null, clsfSbjctCnt: a ? a.clsf : null,
          sctcNope: b ? b.n : null, edacSjmtTkcgHr: b && b.h != null ? r2(b.h) : null };
      });
    },
    "011": function (D, q) {
      var out = [];
      for (var y = +q.fromYr; y <= +q.toYr; y++) {
        var ys = String(y), p = pool(D, ys, q), t = t3of(D, ys, p), n = nunique(t.map(function (r) { return r.cd; }));
        var sn = null, sh = null;
        t.forEach(function (r) { if (r.n != null) sn = (sn || 0) + r.n; if (r.h != null) sh = (sh || 0) + r.h; });
        out.push({ grdrYr: ys, schlCnt: p.length, tchrSchlCnt: n, sctcNope: n ? sn : null, edacSjmtTkcgHr: n && sh != null ? r2(sh) : null });
      }
      return out;
    },
    "012": function (D, q) {
      var p = pool(D, q.grdrYr, q), t = t3of(D, q.grdrYr, p);
      if (!t.length) return [];
      var g = {};
      t.forEach(function (r) {
        var x = g[r.t] || (g[r.t] = { sch: {}, solo: 0, n: null, h: null });
        x.sch[r.cd] = 1;
        if (r.n === 1) x.solo++;
        if (r.n != null) x.n = (x.n || 0) + r.n;
        if (r.h != null) x.h = (x.h || 0) + r.h;
      });
      return Object.keys(g).map(function (k) {
        var x = g[k];
        return { tkcgSbjctNm: k, schlCnt: Object.keys(x.sch).length, soloSchlCnt: x.solo, sctcNope: x.n, edacSjmtTkcgHr: x.h == null ? null : r2(x.h) };
      }).sort(function (a, b) { return ((b.sctcNope || 0) - (a.sctcNope || 0)) || cmp(a.tkcgSbjctNm, b.tkcgSbjctNm); });
    },
    "013": function (D, q) {
      var p = pool(D, q.grdrYr, { schlTypeNm: q.schlTypeNm }), sig = {};
      p.forEach(function (o) { sig[o.cd] = o.sg; });
      var rows = t2of(D, q.grdrYr, p, q.grdrCd);
      if (!rows.some(function (r) { return r.a.sel; })) return [];
      var est = {}, per = {};
      rows.forEach(function (r) {
        var sg = sig[r.cd]; if (sg == null) return;
        (est[sg] || (est[sg] = {}))[r.cd] = 1;
        if (!r.a.sel) return;
        var k = sg + "\u0001" + r.a.grp; (per[k] || (per[k] = {}));
        (per[k][r.cd] || (per[k][r.cd] = {}))[r.a.nm] = 1;
      });
      return Object.keys(per).map(function (k) {
        var sp = k.split("\u0001"), n = 0;
        Object.keys(per[k]).forEach(function (cd) { n += Object.keys(per[k][cd]).length; });
        return { sigunNm: sp[0], edofNm: D.ref.sggEdof[sp[0]] || null, estblSchlCnt: Object.keys(est[sp[0]]).length,
          sbjctGrpDispNm: sp[1], dispSn: grpSn(D, sp[1]), sbjctCnt: n };
      }).sort(function (a, b) { return cmp(a.sigunNm, b.sigunNm) || (a.dispSn - b.dispSn); });
    }
  };

  /* ---- 호출 (api.js 와 같은 모양) ------------------------------------------- */
  function get(no, params, card) {
    var q = query(params), url = base + "/" + no + (q ? "?" + q : "");
    log.push({ card: card || "", no: no, url: url, hit: !!cache[url] });
    if (!cache[url]) {
      var p = {};
      Object.keys(params || {}).forEach(function (k) { var v = params[k]; if (v != null && v !== "") p[k] = String(v); });
      cache[url] = load().then(function (D) {
        if (!F[no]) throw new Error("API " + no + " 없음");
        return F[no](D, p);
      }).catch(function (e) { delete cache[url]; throw e; });
    }
    return cache[url];
  }
  function takeLog() { var l = log; log = []; return l; }
  function summaryLog(l) {
    var m = {};
    l.forEach(function (x) { var r = m[x.card] || (m[x.card] = { card: x.card, 요청: 0, 서버: 0, 캐시: 0, API: {} }); r.요청++; if (x.hit) r.캐시++; else r.서버++; r.API[x.no] = 1; });
    return Object.keys(m).map(function (k) { var r = m[k]; r.API = Object.keys(r.API).join(","); return r; });
  }

  return { get: get, base: base, takeLog: takeLog, summary: summaryLog, _calc: function (no, p) { return load().then(function (D) { return F[no](D, p); }); } };
})();
