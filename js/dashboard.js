/* =============================================================================
 * dashboard.js — 화면 동작 (필터·클릭·카드 그리기) · 동작 기준 = 현재대시보드
 *   상태(S) → load() 로 필요한 API 병렬 호출(캐시) → draw() 로 카드 그리기 (API 응답만 사용)
 *   API 는 합계·건수만 → 학교당 평균·1인당 시수·전년 대비는 Calc 로 계산
 *   클릭 동작은 그릴 때 act(함수) 로 등록 → data-a 로 찾아 실행 · ⓘ 안내는 info() 로 등록 → data-tip
 *   현재대시보드와 다른 점 (2026-12-01 승인): 학교 특성 카드에 남녀구분 버튼 추가 (자료 없는 학년도는 "자료 없음")
 * ========================================================================== */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var esc = Charts.esc, f = Calc.f, sg = Calc.sg, per = Calc.per;

  // 학급수 기준 고정 문구 — 학교기본정보(월) 2023~2025 를 받으면 이 문구만 고친다 (API 는 출처를 돌려주지 않음)
  var CLAS_NOTE = "2023~2025 학급수는 개설과목현황 기준(기준시점 미확인), 2026은 학교기본정보 4월 기준";

  var TYPES = ["일반고", "자율고", "특목고", "특성화고"];
  var TT = ["일반", "진로", "융합", "전문", "기타"];
  var TYC = { 일반: "#063a74", 진로: "#6f93b8", 융합: "#a9c2dc", 전문: "#c9a46a", 기타: "#aab4be" };
  var PAL = ["#dbe6f1", "#a9c2dc", "#6f93b8", "#1c589c", "#052b57"];
  var SZL = { 규모1: "12학급 이하", 규모2: "13~22학급", 규모3: "23~28학급", 규모4: "29~33학급", 규모5: "34학급 이상" };
  // 학교 특성 구분 (attrSe) · keys = 표시 순서 · all = 학교가 없어도 줄 표시
  var ATTR = [
    { k: "scale", label: "규모", keys: ["규모1", "규모2", "규모3", "규모4", "규모5"], all: true },
    { k: "rgn", label: "지역유형", keys: ["특별/광역시", "시", "읍지역", "면지역", "특수지역"] },
    { k: "fndn", label: "설립", keys: ["공립", "사립", "국립"] },
    { k: "mwmn", label: "남녀구분", keys: ["남자", "여자", "남여공학"] }
  ];
  var DEF = { tab: 1, unit: "sg", g: 0, stype: "", region: "", school: "", pre: null, dept: "", dept2: "", q: "", attrMode: "scale", attrSel: "" };
  var S = Object.assign({ y: "" }, DEF);
  var META = { years: [], mwmn: {} };
  var ACT = {}, actN = 0, TIPS = {}, tipN = 0, seq = 0, LAST = null, LIST = null, lastSch = null, MAP_EL = null, pickedInList = false;

  // 학교 목록에서 선택한 줄을 목록 상자 가운데로 (머리 줄 아래 보이는 영역 기준 · 맨 앞/뒤 학교는 끝에 붙음)
  //   목록 상자 스크롤만 움직임 (scrollIntoView 는 페이지 전체도 움직여서 쓰지 않음)
  function centerRow(box) {
    var el = box && box.querySelector(".lst-r.on:not(.hd)"); if (!el) return;
    var hd = box.querySelector(".lst-r.hd"), hh = hd ? hd.offsetHeight : 0;
    var er = el.getBoundingClientRect(), br = box.getBoundingClientRect();
    box.scrollTop += (er.top - br.top) + er.height / 2 - (hh + (box.clientHeight - hh) / 2);
  }

  function act(fn) { var k = "a" + (++actN); ACT[k] = fn; return k; }
  function set(p) { Object.assign(S, p); render(); }
  function info(title, rows) { var k = "t" + (++tipN); TIPS[k] = { title: title, rows: rows }; return '<button type="button" class="info" data-tip="' + k + '" aria-label="' + esc(title) + ' 설명">i</button>'; }
  function cardH(title, tip, side) { return '<div class="card-h"><span class="card-t">' + esc(title) + "</span>" + tip + (side != null ? '<span class="card-s">' + esc(side) + "</span>" : "") + "</div>"; }
  // 탭 이동 · ① 선택과목·지역 현황 탭은 지역·학교유형 단위 화면 (학교 필터 없음, 2026-12-07)
  //   학교를 고른 채로 ① 탭에 오면 학교 선택을 해제하고 고르기 전 지역·학교유형으로 되돌림
  function goTab(t) {
    if (t === 1 && S.school) {
      var p = S.pre || { region: S.region, stype: S.stype };
      set({ tab: 1, school: "", dept2: "", pre: null, region: p.region || "", stype: p.stype || "" });
    } else set({ tab: t });
  }
  function regionP(region, unit) { if (!region) return {}; return (unit || S.unit) === "office" ? { edofNm: region } : { sigunNm: region }; }
  function typeP(t) { return t ? { schlTypeNm: t } : {}; }
  var A = function () { return Object.assign.apply(null, [{}].concat([].slice.call(arguments))); };

  // ---- 학교 선택 / 해제 (선택 전 지역·학교유형을 pre 에 기억했다가 해제 시 되돌림)
  function pick(code) {
    if (!code) { set(S.pre ? { school: "", dept2: "", region: S.pre.region || "", stype: S.pre.stype || "", pre: null } : { school: "", dept2: "", pre: null }); return; }
    var s = LAST && LAST.sc.filter(function (q) { return q.schlCd === code; })[0]; if (!s) return;
    var pre = S.school && S.pre ? S.pre : { region: S.region, stype: S.stype };
    set({ school: code, dept2: "", pre: pre, region: (S.unit === "office" ? s.edofNm : s.sigunNm) || "", stype: TYPES.indexOf(s.schlTypeNm) >= 0 ? s.schlTypeNm : "" });
  }

  /* ===========================================================================
   * 데이터 받기 — 지금 상태에 필요한 API 만 호출 (같은 조건은 api.js 캐시)
   * ======================================================================== */
  function load() {
    var y = S.y, py = String(+y - 1), hasPrev = META.years.indexOf(py) >= 0, gp = S.g ? { grdrCd: String(S.g) } : {};
    var Y0 = META.years[0], Y1 = META.years[META.years.length - 1];
    // 같은 조건은 한 번만: 학년도 값(003)은 연도별(006) 한 번에서 꺼내 씀 · 경기도 비교값은 직전 화면과 같은 주소로 불러 캐시 재사용
    var rowOf = function (rows, yy) { return (rows || []).filter(function (r) { return r.grdrYr === yy; })[0] || null; };
    var rng = { fromYr: Y0, toYr: Y1 };
    return API.get("002", { grdrYr: y }, "필터·학교 목록").then(function (sc) {
      var sch = S.school ? sc.filter(function (q) { return q.schlCd === S.school; })[0] || null : null;
      var scopeP = A(regionP(S.region), typeP(S.stype)), tgtP = sch ? { schlCd: sch.schlCd } : scopeP, stP = typeP(S.stype);
      var J = {
        trend: API.get("006", A({}, rng, tgtP, gp), "KPI·연도별 추이"),
        grade: API.get("009", A({ grdrYr: y }, tgtP), "학년별 구성·교육과정"),
        curA: API.get("007", A({ grdrYr: y }, tgtP, gp), "교과(군)별")
      };
      if (S.tab === 1) {
        J.prevA = hasPrev ? API.get("007", A({ grdrYr: py }, tgtP, gp), "핵심 요약") : null;
        if (S.region) { J.gAllT = API.get("006", A({}, rng, stP, gp), "핵심 요약"); J.gAllA = API.get("007", A({ grdrYr: y }, stP, gp), "교과(군)별"); }
        J.map = API.get("004", A({ grdrYr: y }, stP, gp), "지도");
        // 교과(군) 막대 고정 축: 31개 시·군 중 가장 큰 학교당 값 (013 한 번)
        J.axis = API.get("013", A({ grdrYr: y }, stP, gp), "교과(군)별 고정 축");
        J.attr = API.get("005", A({ grdrYr: y, attrSe: S.attrMode }, scopeP, gp), "학교 특성별");
        if (S.dept) J.dept = API.get("008", A({ grdrYr: y, sbjctGrpDispNm: S.dept }, tgtP, gp), "교과(군)별 과목 목록");
      } else {
        var P = sch && S.pre ? S.pre : { region: S.region, stype: S.stype }, listP = A(regionP(P.region), typeP(P.stype));
        J.list = API.get("010", A({ grdrYr: y }, listP, gp), "학교별 목록");
        J.listPrev = hasPrev ? API.get("010", A({ grdrYr: py }, listP, gp), "학교별 목록") : null;
        J.allT = API.get("006", A({}, rng, gp), "핵심 요약");
        J.tTr = API.get("011", A({}, rng, tgtP), "교원 KPI·추이");
        J.tAllT = API.get("011", rng, "핵심 요약");
        J.tSub = API.get("012", A({ grdrYr: y }, tgtP), "담당과목별");
        J.tRef = API.get("012", { grdrYr: y }, "담당과목별");
        if (S.dept2) J.dept = API.get("008", A({ grdrYr: y, sbjctGrpDispNm: S.dept2 }, tgtP, gp), "교과(군)별 과목 목록");
        J.P = P;
      }
      var keys = Object.keys(J);
      return Promise.all(keys.map(function (k) { return J[k]; })).then(function (vals) {
        var R = { sc: sc, regs: regsOf(sc), sch: sch, hasPrev: hasPrev, py: py };
        keys.forEach(function (k, i) { R[k] = vals[i]; });
        R.cur = rowOf(R.trend, y); R.prev = hasPrev ? rowOf(R.trend, py) : null;
        if (R.gAllT) R.gAll = rowOf(R.gAllT, y);
        if (R.allT) R.all = rowOf(R.allT, y);
        if (R.tAllT) R.tAll = [rowOf(R.tAllT, y)];
        return R;
      });
    });
  }

  // 필터의 시·군 · 교육지원청 목록 = 그 학년도 학교 목록(002)의 값 (현재대시보드와 같은 방식)
  function regsOf(sc) {
    var m = {};
    sc.forEach(function (s) { if (s.sigunNm && !m[s.sigunNm]) m[s.sigunNm] = { sigunNm: s.sigunNm, edofNm: s.edofNm }; });
    return Object.keys(m).map(function (k) { return m[k]; });
  }

  function render() {
    var my = ++seq;
    $("app").classList.add("busy");
    if (window.__drawn) API.takeLog();   // 첫 그리기는 001 호출까지 포함
    return load().then(function (R) {
      if (my !== seq) return;
      LAST = R; draw(R);
      // 이번 그리기의 API 호출 기록 (?apistat 이면 콘솔에 카드별 표)
      window.__apiLog = API.takeLog(); window.__drawn = (window.__drawn || 0) + 1;
      if (/[?&]apistat/.test(location.search) && window.console) console.table(API.summary(window.__apiLog));
      $("error").hidden = true; $("app").hidden = false;
    }).catch(function (e) {
      if (my !== seq) return;
      $("error").textContent = "자료를 불러오지 못했습니다 · " + (e && e.message ? e.message : e);
      $("error").hidden = false;
    }).then(function () {
      if (my !== seq) return;
      $("app").classList.remove("busy"); $("loading").hidden = true;
    });
  }

  /* ===========================================================================
   * 공통 계산 · 필터 막대
   * ======================================================================== */
  function scopeList(R) {
    var rOf = function (s) { return S.unit === "office" ? s.edofNm : s.sigunNm; };
    return R.sc.filter(function (s) { return (!S.stype || s.schlTypeNm === S.stype) && (!S.region || rOf(s) === S.region); });
  }
  function curOf(R) { var m = {}; (R.grade || []).forEach(function (r) { if (r.currRevYr) m[r.grdrCd] = r.currRevYr; }); return function (g) { return m[String(g)] || "—"; }; }
  function curTxt(R) { var cu = curOf(R); return S.g ? cu(S.g) + " 개정" : [1, 2, 3].map(function (g) { return g + "학년 " + cu(g); }).join(" · "); }
  function prevLabel(R) { return R.hasPrev ? "전년 대비" : "전년 대비 (" + R.py + " 자료 없음)"; }
  function sizeTxt(s) { return s.schlScaleNm ? s.schlScaleNm + "(" + s.clasCnt + "학급)" : "규모 자료 없음"; }
  function schMeta(s) {
    return [s.schlNm, s.sigunNm, s.fndnSeNm || "설립 자료 없음", s.rgnPbadmsSeNm || "지역유형 자료 없음", s.mwmnSchlSeNm || "남녀구분 자료 없음", sizeTxt(s)].join(" · ");
  }

  function drawBar(R, scope) {
    var cmp = Calc.cmp, sel = function (v, k) { return String(v) === String(k) ? " selected" : ""; };
    var SGs = R.regs.map(function (r) { return r.sigunNm; }).sort(cmp);
    var OFs = R.regs.map(function (r) { return r.edofNm; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(cmp);
    var schOpts = scope.slice().sort(function (a, b) { return cmp(a.schlNm, b.schlNm); }).map(function (s) { return [s.schlCd, s.schlNm]; });
    var F = [
      ["y", "학년도", S.y, META.years.slice().reverse().map(function (y) { return [y, y]; })],
      ["unit", "지역 단위", S.unit, [["office", "교육지원청"], ["sg", "시·군"]]],
      ["region", S.unit === "office" ? "교육지원청" : "시·군", S.region, [["", "경기도 전체"]].concat((S.unit === "office" ? OFs : SGs).map(function (x) { return [x, x]; }))],
      ["stype", "학교유형", S.stype, [["", "전체"]].concat(TYPES.map(function (t) { return [t, t]; }))],
      ["school", "학교", S.school, [["", "전체"]].concat(schOpts)],
      ["g", "학년", S.g, [["0", "전체"], ["1", "1학년"], ["2", "2학년"], ["3", "3학년"]]]
    ].filter(function (x) { return x[0] !== "school" || S.tab === 2; });   // 학교 필터는 ② 학교·교원 현황 탭에만
    $("filters").innerHTML = F.map(function (x) {
      return "<label><span>" + esc(x[1]) + '</span><select data-f="' + x[0] + '">' +
        x[3].map(function (o) { return '<option value="' + esc(o[0]) + '"' + sel(x[2], o[0]) + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></label>";
    }).join("");

    var X = function (o) { return act(function () { set(Object.assign({ school: "", dept2: "", pre: null }, o)); }); };
    var chip = function (label, a, xl) { return '<span class="chip">' + esc(label) + (a ? '<button type="button" data-a="' + a + '" aria-label="' + xl + '">×</button>' : "") + "</span>"; };
    var c = [chip(S.y + "학년도")];
    if (S.g) c.push(chip(S.g + "학년", X({ g: 0 }), "학년 해제"));
    if (S.stype) c.push(chip(S.stype, X({ stype: "" }), "학교유형 해제"));
    c.push(S.region ? chip(S.region, X({ region: "" }), "지역 해제") : chip("경기도 전체"));
    if (R.sch) c.push(chip(R.sch.schlNm, X({}), "학교 선택 해제"));
    $("chips").innerHTML = c.join("");

    var line = (S.region || "경기도 전체") + " · " + (S.stype || "전체 학교") + " " + scope.length + "교 · " + S.y + "학년도 1·2학기 · " + (S.g ? S.g + "학년" : "전체 학년") + " (" + curTxt(R) + ")";
    $("scope-info").innerHTML = info("적용 범위", [["범위", line], ["교육과정", curTxt(R)]]);
    $("tabs").innerHTML = [[1, "선택과목 · 지역 현황"], [2, "학교 · 교원 현황"]].map(function (t) {
      return '<button type="button" class="tab' + (S.tab === t[0] ? " on" : "") + '" data-a="' + act(function () { goTab(t[0]); }) + '">' + t[1] + "</button>";
    }).join("");
  }

  function kp(R, label, value, unit, d, dd, du, tipRows, cls) {
    var scp = R.sch ? R.sch.schlNm + " · " + R.sch.sigunNm : (S.region || "경기도 전체") + (S.stype ? " · " + S.stype : "") + " · " + R.scopeN + "개교";
    return '<div class="kpi' + (cls ? " " + cls : "") + '"><div class="kpi-l">' + esc(label) + info(label, tipRows) + "</div>" +
      '<div class="kpi-v"><b>' + value + "</b><span>" + unit + "</span></div>" +
      '<div class="kpi-c"><b>' + S.y + '학년도</b><span title="' + esc(scp) + '">' + esc(scp) + "</span></div>" +
      '<div class="kpi-d"><span>' + prevLabel(R) + '</span><b style="color:' + Calc.dc(R.hasPrev ? d : null, dd) + '">' + (R.hasPrev ? sg(d, dd, du) : "—") + "</b></div></div>";
  }
  function sumCard(title, tipRows, lines) {
    return '<div class="sum"><div class="sum-h">' + title + info(title, tipRows) + "</div>" + lines.map(function (l) {
      return '<div class="sum-l"><span>' + Calc.hl(l).map(function (g) { return '<span style="color:' + g.c + "; font-weight:" + g.w + '">' + esc(g.t) + "</span>"; }).join("") + "</span></div>";
    }).join("") + "</div>";
  }
  // 008 과목 목록 → 학년별 묶음 (개설 학교 많은 15과목 · 나머지는 개수만)
  function subGroups(rows, one) {
    var CAP = 15;
    return ["1", "2", "3"].map(function (g) {
      var it = (rows || []).filter(function (r) { return r.grdrCd === g; });
      if (!it.length) return "";
      return '<div class="subs-g"><b>' + g + "학년</b><div>" + it.slice(0, CAP).map(function (r) {
        return '<span class="sj">' + esc(r.estblSbjctNm) + (one ? "" : "<small>" + r.estblSchlCnt + "교</small>") + "</span>";
      }).join("") + (it.length > CAP ? '<span class="sj-more">외 ' + f(it.length - CAP, 0) + "과목</span>" : "") + "</div></div>";
    }).join("");
  }

  /* ===========================================================================
   * 그리기
   * ======================================================================== */
  function draw(R) {
    ACT = {}; actN = 0; TIPS = {}; tipN = 0;
    var scope = scopeList(R); R.scopeN = scope.length;
    drawBar(R, scope);
    var ls = document.querySelector(".lst"), lsTop = ls ? ls.scrollTop : 0;
    $("app").innerHTML = S.tab === 1 ? tab1(R) : tab2(R);
    if (S.tab === 1) mountMap(R);
    else {
      var l2 = document.querySelector(".lst");
      if (l2) l2.scrollTop = lsTop;
      // 목록 밖(학교 필터 등)에서 학교를 고르면 선택한 학교를 목록 가운데로 (목록에서 직접 누른 경우는 위치 유지)
      if (lastSch !== S.school && S.school && !pickedInList) setTimeout(function () { centerRow(document.querySelector(".lst")); }, 60);
    }
    lastSch = S.school; pickedInList = false;
  }

  // ---- ① 선택과목 · 지역 현황 ------------------------------------------------------
  function tab1(R) {
    var y = S.y, g = S.g, cur = Calc.sbj(R.cur), prev = R.prev ? Calc.sbj(R.prev) : null, dlt = Calc.diff;
    var AR = Calc.areas(R.curA, cur.k), Am = Calc.areaMap(AR), PA = R.prevA && prev ? Calc.areaMap(Calc.areas(R.prevA, prev.k)) : null;
    var gAll = R.gAll ? Calc.sbj(R.gAll) : null, GA = gAll ? Calc.areaMap(Calc.areas(R.gAllA, gAll.k)) : null;
    var h = "";

    // KPI · 핵심 요약
    var k1 = kp(R, "학교당 개설 선택과목 수", f(cur.n, 1), "개", dlt(cur.n, prev && prev.n), 1, "개", [["산식", "학교별 개설 선택과목 수의 평균 (분모 = 개설 행이 있는 학교 수)"], ["선택과목", "공통과목 제외 (보통교과 선택 + 전문교과 + 기타)"], ["학기 전체", "1·2학기 중 한 번 이상 개설된 과목"]]);
    var k2 = kp(R, "학교당 개설 전문교과 수", f(cur.spc, 1), "개", dlt(cur.spc, prev && prev.spc), 1, "개", [["범위", "2015 전문교과Ⅰ·Ⅱ · 2022 전문교과"], ["주의", "2022 개정에서 특목고 과목이 보통교과 선택으로 옮겨져 전문교과가 줄어 보일 수 있음"]]);
    var nm = (S.region || "경기도") + (S.stype ? " " + S.stype : ""), L1 = [];
    if (!cur.k) L1.push(nm + " " + y + "학년도 개설과목 자료가 없습니다.");
    else {
      var ud = function (d, u, dd) { return d == null ? "" : Math.abs(d) < 0.05 ? " 전년과 같습니다" : " 전년보다 " + f(Math.abs(d), dd) + u + (d > 0 ? " 늘었습니다" : " 줄었습니다"); };
      L1.push(nm + " " + y + "학년도 학교당 개설 선택과목은 " + f(cur.n, 1) + "개로" + (prev && prev.k ? ud(dlt(cur.n, prev.n), "개", 1) : " 집계되었습니다") + ".");
      if (gAll && gAll.k) { var df = cur.n - gAll.n; L1.push("경기도 평균(" + f(gAll.n, 1) + "개)보다 " + f(Math.abs(df), 1) + "개 " + (df >= 0 ? "많습니다" : "적습니다") + "."); }
      var ars = AR.filter(function (a) { return a.name !== "기타" && a.name !== "전문교과" && a.v != null; }).sort(function (p, q) { return q.v - p.v; });
      if (ars.length) L1.push("개설 과목이 가장 많은 교과(군)은 " + ars[0].name + "(" + f(ars[0].v, 1) + "개), " + (ars[1] ? ars[1].name + "(" + f(ars[1].v, 1) + "개) 순입니다." : "입니다."));
      if (PA) { var up = ars.map(function (a) { return [a.name, a.v - (PA[a.name] || 0)]; }).sort(function (p, q) { return q[1] - p[1]; }); if (up.length && up[0][1] >= 0.05) L1.push("전년 대비 가장 많이 늘어난 교과(군)은 " + up[0][0] + "(+" + f(up[0][1], 1) + "개)입니다."); }
      L1.push("전문교과는 학교당 " + f(cur.spc, 1) + "개" + (prev && prev.k ? ", 전년 대비 " + sg(dlt(cur.spc, prev.spc), 1, "개") : "") + "입니다.");
    }
    h += '<div class="row">' + k1 + k2 + sumCard("핵심 요약", [["방식", "정해진 규칙으로 위 필터 조건의 숫자를 문장으로 만듦 (해석·판정 없음)"], ["내용", "개설 선택과목 수와 전년 대비 · 경기도 평균 비교(지역 선택 시) · 많이 개설된 교과(군) · 가장 늘어난 교과(군) · 전문교과"]], L1) + "</div>";

    // 왼쪽: 지도 · 학교 특성
    var scopeName = (S.region || "경기도 전체") + (S.stype ? " · " + S.stype : "");
    var mapT = (S.unit === "office" ? "교육지원청별" : "시·군별") + " 학교당 개설 선택과목 수";
    var mapC = '<div class="card">' + '<div class="card-h"><span class="card-t">' + mapT + "</span>" +
      info(mapT, [["산식", (S.unit === "office" ? "교육지원청" : "시·군") + " 안 학교별 개설 선택과목 수의 평균"], ["선택과목", "공통과목을 제외한 개설 과목 (보통교과 선택 + 전문교과 + 기타) · 같은 과목 여러 분반 = 1과목"], ["색", "값의 많고 적음만 표시 (양호·취약 판정 아님)"]]) +
      (S.region ? '<button type="button" class="btn-x" data-a="' + act(function () { set({ region: "", school: "", pre: null }); }) + '">' + esc(S.region) + " ×</button>" : "") + "</div>" +
      '<div class="map-box" id="map-slot"></div>' + mapLegend(R) + '<div class="note" style="text-align:center">지역을 누르면 선택 · 다시 누르면 해제</div></div>';

    var attrC = attrCard(R, scopeName);

    // 오른쪽: 연도별 · 교과(군) · 학년별
    var hl = META.years.indexOf(y);
    var trendC = '<div class="card">' + cardH("연도별 학교당 개설 선택과목 수", info("연도별 학교당 개설 선택과목 수", [["범위", META.years[0] + "~" + META.years[META.years.length - 1] + "학년도 · 위 필터 조건 동일"], ["표시", "선택한 학년도는 하늘색"]]), scopeName + " · " + META.years[0] + "~" + META.years[META.years.length - 1]) +
      "<div>" + Charts.line({ pts: (R.trend || []).map(function (r) { return { label: r.grdrYr, v: per(r.sbjctCnt, r.estblSchlCnt) }; }), d: 1, W: 900, H: 330, L: 44, R: 16, inset: 80, hl: hl }) + "</div></div>";

    // 교과(군) 막대 고정 축 = max(지금 범위, 경기도 평균, 31개 시·군 학교당 값)
    var amx = 1;
    AR.forEach(function (a) { amx = Math.max(amx, a.v || 0, GA ? GA[a.name] || 0 : 0); });
    // 013: 시·군 × 교과(군) 합 ÷ 그 시·군 개설 학교 수 (응답 하나로 계산)
    (R.axis || []).forEach(function (r) { var v = per(r.sbjctCnt, r.estblSchlCnt); if (v > amx) amx = v; });
    var areaRows = AR.filter(function (a) { return a.v != null; }).map(function (a) {
      var on = S.dept === a.name, gv = GA ? GA[a.name] || 0 : null, c = a.name === "전문교과" ? "#c9a46a" : a.name === "기타" ? "#aab4be" : "#5b87b9";
      var click = act(function () { set({ dept: on ? "" : a.name }); }), hasMix = a.name === "전문교과" || a.name === "기타";
      return '<div class="area' + (on ? " on" : "") + '"><div class="area-r" data-a="' + click + '"><b>' + esc(a.name) + "</b>" +
        '<div class="bar-bg"><i style="width:' + Math.min(100, a.v / amx * 100).toFixed(2) + "%; background:" + c + '"></i>' +
        (gv != null ? '<span class="avg" title="경기도 평균 ' + f(gv, 1) + '개" style="left:' + Math.min(100, gv / amx * 100).toFixed(2) + '%"></span>' : "") + "</div>" +
        '<span class="v">' + f(a.v, 1) + '개</span><span class="ar">' + (on ? "▲" : "▼") + "</span></div>" +
        (hasMix ? '<div class="area-mix" data-a="' + click + '">개설 학교 구성 · ' + esc(Calc.mix(a)) + "</div>" : "") +
        (on ? '<div class="subs">' + (subGroups(R.dept, false) || '<div class="none">과목 자료 없음</div>') + "</div>" : "") + "</div>";
    }).join("");
    var areaC = '<div class="card">' + cardH("교과(군)별 학교당 평균 개설 선택과목 수", info("교과(군)별 학교당 평균 개설 선택과목 수", [["교과(군)", "교육과정 과목분류 기준표(2015·2022 총론)의 화면표시그룹"], ["기타", "기준표에 없는 과목 (학교 자율 개설, 능력단위명 등)"], ["분모", "개설 행이 있는 학교 수 (KPI 와 같음)"], ["점선", "시·군을 선택하면 같은 조건의 경기도 평균"], ["막대 길이", "31개 시·군 중 가장 큰 값을 끝으로 하는 고정 축 · 지역을 바꿔도 길이로 바로 비교"], ["클릭", "교과(군)을 누르면 학년별로 개설 학교가 많은 15과목 표시 (나머지는 개수만)"], ["구성", "전문교과·기타는 개설 학교유형 비중 표시 (과목 수 기준)"]]), scopeName) +
      "<div>" + (areaRows || '<div class="none">해당 조건의 개설과목 자료가 없습니다</div>') + "</div>" +
      '<div class="leg"><span><i style="background:#5b87b9"></i>보통교과 선택</span><span><i style="background:#c9a46a"></i>전문교과</span><span><i style="background:#aab4be"></i>기타</span>' +
      (S.region ? '<span><i style="width:0; height:12px; border-left:2px dashed #1e2124"></i>경기도 평균</span>' : "") + '<span style="color:#5b6167">교과(군)을 누르면 과목 목록</span></div></div>';

    var gradeC = gradeCard(R);
    h += '<div class="row"><div class="col" style="flex:1 1 520px; min-width:0">' + mapC + attrC + '</div><div class="col" style="flex:1 1 520px; min-width:0">' + trendC + areaC + gradeC + "</div></div>";
    return h;
  }

  function mapLegend(R) {
    var v = mapValues(R);
    return '<div class="map-leg"><span style="color:#5b6167">적음</span>' + v.brk.map(function (b, i) {
      return '<span><i style="background:' + PAL[i] + '"></i><span class="num">' + (i < 4 ? b + "–" + v.brk[i + 1] : b + " 이상") + "</span></span>";
    }).join("") + '<span style="color:#5b6167">많음</span></div>';
  }
  // 004 시·군 합 → 지역별 학교당 값 (교육지원청 단위는 시·군 합을 묶어 더함)
  function mapValues(R) {
    if (R._mv) return R._mv;
    var acc = {}, groups = {};
    (R.map || []).forEach(function (r) {
      var key = S.unit === "office" ? r.edofNm : r.sigunNm; groups[r.sigunNm] = r.edofNm;
      var a = acc[key] || (acc[key] = { s: null, k: 0 });
      if (r.sbjctCnt != null) a.s = (a.s || 0) + r.sbjctCnt; a.k += r.estblSchlCnt;
    });
    var rv = {}; Object.keys(acc).forEach(function (k) { rv[k] = per(acc[k].s, acc[k].k); });
    var b = Calc.bins(Object.keys(rv).map(function (k) { return rv[k]; })), mv = {};
    Object.keys(rv).forEach(function (k) { mv[k] = rv[k] == null ? { color: "#f4f5f6", label: "데이터 없음" } : { color: PAL[b.bin(rv[k])], label: "학교당 개설 선택과목 " + f(rv[k], 1) + "개" }; });
    return (R._mv = { mv: mv, brk: b.brk, groups: S.unit === "office" ? groups : {} });
  }
  function mountMap(R) {
    var slot = $("map-slot"); if (!slot) return;
    if (!MAP_EL) MAP_EL = document.createElement("gg-map");
    var v = mapValues(R), setA = function (k, val) { if (MAP_EL.getAttribute(k) !== val) MAP_EL.setAttribute(k, val); };
    setA("data-groups", JSON.stringify(v.groups)); setA("data-values", JSON.stringify(v.mv)); setA("data-selected", S.region || "");
    slot.appendChild(MAP_EL);
  }

  function attrCard(R, scopeName) {
    var y = S.y, AM = ATTR.filter(function (a) { return a.k === S.attrMode; })[0];
    var tabs = '<div class="seg" role="group" aria-label="비교 기준">' + ATTR.map(function (a) {
      var on = a.k === AM.k; return '<button type="button" class="' + (on ? "on" : "") + '" aria-pressed="' + on + '" data-a="' + act(function () { set({ attrMode: a.k, attrSel: "" }); }) + '">' + a.label + "</button>";
    }).join("") + "</div>";
    var rows = R.attr || [], by = {}, none = 0;
    rows.forEach(function (r) { if (r.attrNm == null) none += r.schlCnt; else by[r.attrNm] = r; });
    var noData = AM.k === "mwmn" && META.mwmn[y] === "N";
    var keys = AM.keys.filter(function (k) { return AM.all || (by[k] && by[k].schlCnt); })
      .concat(Object.keys(by).filter(function (k) { return AM.keys.indexOf(k) < 0 && by[k].schlCnt; }).sort(Calc.cmp));
    var vals = keys.map(function (k) { var r = by[k]; return r ? per(r.sbjctCnt, r.estblSchlCnt) : null; });
    var atx = Math.max.apply(null, [1].concat(vals.filter(Calc.ok)));
    var body = noData ? '<div class="none">' + y + "학년도 남녀구분 자료 없음 (학교개황 " + y + " 자료 없음)</div>" : keys.map(function (k, i) {
      var r = by[k], n = r ? r.schlCnt : 0, est = r ? r.estblSchlCnt : 0, on = S.attrSel === k;
      return '<div class="attr' + (on ? " on" : "") + '" data-a="' + act(function () { set({ attrSel: on ? "" : k }); }) + '"><div><b>' + esc(k) + "</b><small>" +
        (AM.k === "scale" ? SZL[k] + " · " : "") + n + "교" + (est && est < 5 ? " · 학교 수 적음" : "") + "</small></div>" +
        '<div class="bar-bg"><i style="width:' + ((vals[i] || 0) / atx * 100).toFixed(2) + '%"></i></div><span class="v">' + (vals[i] == null ? "—" : f(vals[i], 1) + "개") + "</span></div>";
    }).join("");
    var tip = info("학교 특성별 학교당 개설 선택과목 수", [
      ["규모", "학급수 기준 · 규모1 12학급 이하 · 규모2 13~22 · 규모3 23~28 · 규모4 29~33 · 규모5 34학급 이상 · " + CLAS_NOTE],
      ["지역유형", "교원의주당수업시간(상세과목) 카드의 지역행정구분 (1 특별/광역시 · 2 시 · 3 읍지역 · 4 면지역 · 5 특수지역) · 학년도별"],
      ["설립", "교원의주당수업시간(상세과목) 카드의 설립구분명"],
      ["남녀구분", "학교개황 카드의 남녀학교구분 (남자 · 여자 · 남여공학) · 학년도별 · 2026학년도 자료 없음"],
      ["범위", "학년도 · 지역 · 학교유형 · 학년 필터 적용"],
      ["주의", '개설 학교가 5개교 미만인 구분은 "학교 수 적음" 표시']]);
    return '<div class="card" style="flex:1 1 auto"><div class="col" style="gap:8px">' + cardH("학교 특성별 학교당 개설 선택과목 수", tip, scopeName) + tabs + "</div>" +
      "<div>" + (body || '<div class="none">자료 없음</div>') + "</div></div>";
  }

  function gradeCard(R) {
    var cu = curOf(R), G = {};
    (R.grade || []).forEach(function (r) { var x = G[r.grdrCd] || (G[r.grdrCd] = { k: r.estblSchlCnt, t: {} }); x.t[r.sbjctTypeDispNm] = per(r.sbjctCnt, r.estblSchlCnt) || 0; });
    var gr = ["1", "2", "3"].filter(function (g) { return G[g]; }).map(function (g) { var tot = TT.reduce(function (s, t) { return s + (G[g].t[t] || 0); }, 0); return { g: g, t: G[g].t, tot: tot }; });
    var gmx = Math.max.apply(null, [1].concat(gr.map(function (x) { return x.tot; })));
    var rows = gr.filter(function (x) { return !S.g || x.g === String(S.g); }).map(function (x) {
      return '<div class="grade"><div><b>' + x.g + "학년</b><small>" + cu(x.g) + ' 개정</small></div><div class="stk">' + TT.map(function (t) {
        var n = x.t[t] || 0, lab = (t === "전문" ? "전문교과" : t === "기타" ? "기타" : t + "선택") + " " + f(n, 1) + "개";
        return '<div title="' + esc(lab) + '" style="width:' + (n / gmx * 100).toFixed(2) + "%; background:" + TYC[t] + "; color:" + (t === "일반" || t === "진로" ? "#ffffff" : "#1e2124") + '">' + (n >= gmx * 0.08 ? f(n, 1) : "") + "</div>";
      }).join("") + '</div><span class="v">' + f(x.tot, 1) + "개</span></div>";
    }).join("");
    return '<div class="card" style="flex:1 1 auto; justify-content:space-between; gap:10px">' + cardH("학년별 개설 선택과목 구성", info("학년별 개설 선택과목 구성", [["내용", "학년별 학교당 개설 선택과목 수를 과목유형으로 나눔 (분모 = 그 학년에 개설 행이 있는 학교 수)"], ["교육과정", "학년도·학년에 따라 2015 또는 2022 개정 적용"], ["주의", "학년마다 교육과정이 달라 학년끼리 단순 비교하지 않음"]]), "학교당 평균") +
      (rows || '<div class="none">자료 없음</div>') + '<div class="leg">' + TT.map(function (t) { return '<span><i style="background:' + TYC[t] + '"></i>' + (t === "전문" ? "전문교과" : t === "기타" ? "기타(기준표 외)" : t + "선택") + "</span>"; }).join("") + "</div></div>";
  }

  // ---- ② 학교 · 교원 현황 ------------------------------------------------------------
  function tAgg(r) { return r && r.tchrSchlCnt && r.sctcNope ? { n: r.sctcNope, h: r.edacSjmtTkcgHr, hh: Calc.hrPer(r.edacSjmtTkcgHr, r.sctcNope) } : null; }

  function tab2(R) {
    var y = S.y, sch = R.sch, dd = sch ? 0 : 1, dl = Calc.diff;
    var cur = Calc.sbj(R.cur), prev = R.prev ? Calc.sbj(R.prev) : null;
    var tRow = function (yy) { return (R.tTr || []).filter(function (r) { return r.grdrYr === yy; })[0]; };
    var tc = tAgg(tRow(y)), tpv = R.hasPrev ? tAgg(tRow(R.py)) : null;
    var h = "";

    // 머리 줄
    var r2Title = sch ? sch.schlNm : (S.region || "경기도 전체") + (S.stype ? " " + S.stype : "");
    var r2Sub = sch ? [sch.sigunNm, sch.schlTypeNm || "학교유형 자료 없음", sch.fndnSeNm || "설립 자료 없음", sch.rgnPbadmsSeNm || "지역유형 자료 없음", sch.mwmnSchlSeNm || "남녀구분 자료 없음", sizeTxt(sch), y + "학년도"].join(" · ")
      : cur.k + "개교 평균 · " + y + "학년도";
    h += '<div class="r2h"><b>' + esc(r2Title) + "</b><span>" + esc(r2Sub) + "</span>" + (sch ? '<button type="button" data-a="' + act(function () { pick(""); }) + '">학교 선택 해제</button>' : "") + "</div>";

    // KPI · 핵심 요약
    var ks = kp(R, sch ? "개설 선택과목 수" : "학교당 개설 선택과목 수", f(cur.n, dd), "개", dl(cur.n, prev && prev.n), dd, "개", [["산식", "공통과목 제외 개설 과목 수 (보통교과 선택 + 전문교과 + 기타)"], ["기준", "학년도 전체(1·2학기 중 한 번 이상) · 학년 필터 적용"]], "k2") +
      kp(R, "수업 교원 수", f(tc ? tc.n : null, 0), "명", tc && tpv ? tc.n - tpv.n : null, 0, "명", [["산식", "담당과목별 교원인원수 합계"], ["자료", "교원 주당수업시간(상세과목) · 연 1회"]], "k2") +
      kp(R, "교원 1인당 주당 수업시수", f(tc ? tc.hh : null, 1), "시간", tc && tpv ? tc.hh - tpv.hh : null, 1, "시간", [["산식", "교과담당시간 합계 ÷ 교원 수"], ["자료", "교원 주당수업시간(상세과목) · 연 1회"]], "k2");
    var ga = Calc.sbj(R.all), ta = tAgg((R.tAll || [])[0]), L2 = [], cmpOn = !!(sch || S.region || S.stype);
    var nm = sch ? sch.schlNm : (S.region || "경기도") + (S.stype ? " " + S.stype : "") + " 학교 평균";
    if (!cur.k) L2.push(nm + " " + y + "학년도 개설과목 자료가 없습니다.");
    else L2.push(nm + " " + y + "학년도 개설 선택과목은 " + f(cur.n, dd) + "개" + (prev && prev.k ? ", 전년 대비 " + sg(dl(cur.n, prev.n), dd, "개") : "") + (cmpOn && ga.k ? " (경기도 평균 " + f(ga.n, 1) + "개)" : "") + "입니다.");
    if (tc) { var tdf = ta ? tc.hh - ta.hh : null; L2.push("수업 교원 " + f(tc.n, 0) + "명, 교원 1인당 주당 수업시수 " + f(tc.hh, 1) + "시간" + (tdf != null && cmpOn ? "으로 경기도 평균(" + f(ta.hh, 1) + "시간)보다 " + (Math.abs(tdf) < 0.05 ? "차이가 없습니다" : f(Math.abs(tdf), 1) + "시간 " + (tdf > 0 ? "많습니다" : "적습니다")) : "입니다") + "."); }

    // 담당과목별 교원
    var ref = {}; (R.tRef || []).forEach(function (r) { ref[r.tkcgSbjctNm] = Calc.hrPer(r.edacSjmtTkcgHr, r.sctcNope); });
    var tr = (R.tSub || []).filter(function (r) { return r.sctcNope; }).map(function (r) { return { name: r.tkcgSbjctNm, n: r.sctcNope, h: Calc.hrPer(r.edacSjmtTkcgHr, r.sctcNope), rf: ref[r.tkcgSbjctNm], one: r.soloSchlCnt }; })
      .sort(function (p, q) { return q.n - p.n || Calc.cmp(p.name, q.name); });
    var over = tr.filter(function (r) { return r.rf != null && r.h != null && r.h - r.rf >= 0.05; }).sort(function (p, q) { return (q.h - q.rf) - (p.h - p.rf); });
    if (over.length) L2.push("같은 담당과목 경기도 평균보다 수업시수가 가장 많은 담당과목은 " + over.slice(0, 2).map(function (r) { return r.name + "(+" + f(r.h - r.rf, 1) + "h)"; }).join(", ") + "입니다.");
    if (sch) { var one = tr.filter(function (r) { return r.n === 1; }).length; if (one) L2.push("교원이 1명뿐인 담당과목이 " + one + "개 있습니다."); }
    h += '<div class="row">' + ks + sumCard("핵심 요약", [["방식", "정해진 규칙으로 숫자를 문장으로 만듦 (해석·판정 없음)"], ["내용", "개설 선택과목 · 교원 수와 1인당 수업시수의 경기도 평균 비교 · 평균보다 시수가 많은 담당과목 · 교원 1명 담당과목"]], L2) + "</div>";

    // 학교별 목록 (학교를 고르면 고르기 전 조건 목록 유지)
    var P = R.P, rg = P.region || "";
    var prevBy = {}; (R.listPrev || []).forEach(function (r) { prevBy[r.schlCd] = r; });
    var scInfo = {}; R.sc.forEach(function (s) { scInfo[s.schlCd] = s; });
    LIST = (R.list || []).map(function (r) {
      var hh = Calc.hrPer(r.edacSjmtTkcgHr, r.sctcNope), p = prevBy[r.schlCd], ph = p ? Calc.hrPer(p.edacSjmtTkcgHr, p.sctcNope) : null;
      return { r: r, s: scInfo[r.schlCd], hh: hh, d: R.hasPrev ? Calc.diff(hh, ph) : null };
    }).sort(function (a, b) { return Calc.cmp(a.r.schlNm, b.r.schlNm); });
    var listC = '<div class="card" style="flex:1.15 1 500px; padding:14px 16px; gap:10px"><div class="card-h"><span class="card-t">' + esc((rg ? rg + " " : "") + "학교별 선택과목 · 교원 현황") + "</span>" +
      info("학교별 선택과목 · 교원 현황", [["개설 선택과목", "해당 학년도 1·2학기 중 한 번 이상 개설된 선택과목 수 (학년 필터 적용)"], ["교원 수", "교원 주당수업시간(상세과목) 카드의 교원인원수 합계"], ["시수", "교과담당시간 ÷ 교원 수"], ["규모", "학급수 기준 규모1~5 · " + CLAS_NOTE], ["학교 특성", "학교명에 마우스를 올리면 설립 · 지역유형 · 남녀구분 · 규모 표시 (남녀구분은 학교개황, 2026학년도 자료 없음)"], ["정렬", "학교명 가나다순 (순위 아님)"]]) +
      '<button type="button" class="btn-all" data-a="' + act(function () { pick(""); }) + '">전체 학교 보기</button></div>' +
      '<div style="display:flex; align-items:center; gap:10px"><input id="q" class="q" value="' + esc(S.q) + '" placeholder="학교명 검색" aria-label="학교명 검색"></div>' +
      '<div class="lst"><div class="lst-r hd"><span>학교명</span><span>개설 선택과목</span><span>교원 수</span><span>주당 평균 수업시수</span><span>전년대비(h)</span></div><div id="l-rows">' + listRows() + "</div></div>" +
      '<div class="note">※ 학교를 누르면 이 화면의 지표가 해당 학교 기준으로 바뀌고, 다시 누르면 해제됩니다</div></div>';

    // 연도별 개설 선택과목 수 (006 · ① 탭 카드와 같은 값 · 학교를 고르면 그 학교의 개설 선택과목 수)
    var hl = META.years.indexOf(y), yrs = META.years[0] + "~" + META.years[META.years.length - 1];
    var sbjT = sch ? "연도별 개설 선택과목 수" : "연도별 학교당 개설 선택과목 수";
    var trendSC = '<div class="card" style="flex:1.15 1 500px; gap:6px">' + cardH(sbjT, info(sbjT, [["산식", sch ? "그 학교의 개설 선택과목 수" : "학교별 개설 선택과목 수의 평균 (분모 = 개설 행이 있는 학교 수)"], ["범위", yrs + "학년도 · 학교를 고르면 그 학교, 아니면 위 필터 범위"], ["표시", "선택한 학년도는 하늘색"]]), (sch ? sch.schlNm : r2Title) + " · " + yrs) +
      '<div class="ch-box">' + Charts.line({ pts: (R.trend || []).map(function (r) { return { label: r.grdrYr, v: per(r.sbjctCnt, r.estblSchlCnt) }; }), d: dd, W: 700, H: 220, L: 44, R: 16, inset: 70, hl: hl }) + "</div></div>";   // 왼쪽 카드가 좁아 W 를 줄여 오른쪽 그래프와 높이를 맞춤

    // 연도별 교원 시수
    var trend2C = '<div class="card" style="flex:1.6 1 600px; gap:6px">' + cardH("연도별 교원 1인당 주당 수업시수 추이", info("연도별 교원 1인당 주당 수업시수 추이", [["산식", "교과담당시간 ÷ 교원 수 (교원 주당수업시간 · 상세과목)"], ["범위", "학교를 고르면 그 학교, 아니면 범위 안 학교 합계 기준"], ["표시", "선택한 학년도는 하늘색"]])) +
      '<div class="ch-box">' + Charts.line({ pts: (R.tTr || []).map(function (r) { var t = tAgg(r); return { label: r.grdrYr, v: t ? t.hh : null }; }), d: 1, color: "#1c589c", W: 900, H: 220, L: 44, R: 16, inset: 80, hl: hl }) + "</div></div>";

    // 담당과목별 교원 표
    var cmpT = !!sch, grid = sch ? "minmax(110px,1.1fr) 64px minmax(170px,2fr) 72px" : "minmax(110px,1.1fr) 64px minmax(170px,2.4fr)";
    var tmx = Math.max.apply(null, [20].concat(tr.map(function (r) { return Math.max(r.h || 0, r.rf || 0); }))) * 1.05;
    var tRows = tr.map(function (r) {
      var df = r.rf != null && r.h != null ? r.h - r.rf : null, same = df == null || Math.abs(df) < 0.05;
      var isOne = sch ? r.n === 1 : r.one > 0;
      return '<div class="tbl-r" style="grid-template-columns:' + grid + '"><span class="tch-n"><span>' + esc(r.name) + "</span>" + (isOne ? '<span class="one">' + (sch ? "1인 교과" : "1인 교과/" + r.one + "개 학교") + "</span>" : "") + "</span>" +
        '<span class="num" style="text-align:right">' + f(r.n, 0) + "명</span>" +
        '<div class="tch-b"><div><i style="width:' + ((r.h || 0) / tmx * 100).toFixed(2) + '%"></i><b>' + f(r.h, 1) + "h</b></div>" +
        (cmpT ? '<div><i class="rf" style="width:' + ((r.rf || 0) / tmx * 100).toFixed(2) + '%"></i><small>' + f(r.rf, 1) + "h</small></div>" : "") + "</div>" +
        (cmpT ? '<span style="display:flex; align-items:center; justify-content:center"><span class="dt" style="background:' + (same ? "#f1f3f5" : df > 0 ? "#fde8e4" : "#e6eef7") + "; color:" + (same ? "#5b6167" : df > 0 ? "#c4321b" : "#063a74") + '">' + sg(df, 1, "h") + "</span></span>" : "") + "</div>";
    }).join("");
    var tchC = '<div class="card">' + '<div class="card-h"><span class="card-t">담당과목별 교원 현황</span>' +
      info("담당과목별 교원 현황", [["기준", "담당과목명별 교원 수와 1인당 주당 수업시수 (교과담당시간 ÷ 교원 수)"], ["비교", "학교를 선택하면 경기도 전체 같은 담당과목 평균과 비교"], ["1인 교과", "학교에 그 담당과목 교원이 1명인 경우 · 학교 미선택 시 해당 학교 수 표시"]]) +
      '<span class="card-s l">' + y + "학년도 · " + tr.length + "개 담당과목</span></div>" +
      '<div class="tbl scr"><div class="tbl-h" style="grid-template-columns:' + grid + '"><span>담당과목</span><span style="text-align:right">교원 수</span><span>교원 1인당 주당 수업시수</span>' + (cmpT ? '<span style="text-align:center">평균 대비</span>' : "") + "</div>" +
      (tRows || '<div class="none">해당 학년도 교원 자료가 없습니다</div>') + "</div>" +
      '<div class="leg"><span><i style="width:14px; height:8px; background:#1c589c"></i>' + esc(sch ? sch.schlNm.replace(/고등학교$/, "고") + " 교원 1인당 평균 주당 수업시수" : "교원 1인당 평균 주당 수업시수") + "</span>" +
      (cmpT ? '<span><i style="width:14px; height:6px; background:#bfd0e3"></i>경기도 평균</span>' : "") + "</div></div>";

    // 교과(군)별 선택과목 운영
    var AR = Calc.areas(R.curA, cur.k).filter(function (a) { return a.v != null; });
    var a2Rows = AR.map(function (a) {
      var on = S.dept2 === a.name;
      return '<div style="border-top:1px solid #e3e6e8"><div class="tbl-r a2-r' + (on ? " on" : "") + '" data-a="' + act(function () { set({ dept2: on ? "" : a.name }); }) + '" style="border-top:0"><span style="font-weight:700">' + esc(a.name) + '</span><span class="num" style="text-align:right">' + f(a.v, dd) + '개</span><span class="ar">' + (on ? "▲" : "▼") + "</span></div>" +
        (on ? '<div class="subs t2">' + (subGroups(R.dept, !!sch) || '<div class="none">과목 자료 없음</div>') + "</div>" : "") + "</div>";
    }).join("");
    var a2C = '<div class="card a2">' + '<div class="card-h"><span class="card-t">교과(군)별 선택과목 운영</span>' +
      info("교과(군)별 선택과목 운영", [["개설 과목 수", "해당 학년도 1·2학기 중 한 번 이상 개설된 선택과목 수 (학년 필터 적용)"], ["클릭", "교과(군)을 누르면 학년별 과목 목록"]]) +
      '<span class="card-s l">' + y + "학년도 · 1·2학기 · " + (S.g ? S.g + "학년" : "전체 학년") + "</span></div>" +
      '<div class="tbl"><div class="tbl-h"><span>교과(군)</span><span style="text-align:right">' + (sch ? "개설 과목 수" : "학교당 개설 과목 수") + "</span><span></span></div>" +
      (a2Rows || '<div class="none">해당 조건의 개설과목 자료가 없습니다</div>') +
      '<div class="tbl-r tot"><span>합계</span><span class="num" style="text-align:right">' + f(cur.n, dd) + "개</span><span></span></div></div></div>";

    // 배치: [연도별 선택과목 | 연도별 교원 시수] 위 · [학교별 목록 | 담당과목별 · 교과(군)별] 아래 (2026-12-07)
    h += '<div class="row">' + trendSC + trend2C + "</div>";
    h += '<div class="row">' + listC + '<div class="col" style="flex:1.6 1 600px; min-width:0">' + tchC + a2C + "</div></div>";
    return h;
  }

  // 학교별 목록 줄 (검색어만 바뀌면 이 부분만 다시 그림)
  function listRows() {
    var q = S.q, sch = S.school;
    var rows = (LIST || []).filter(function (x) { return !q || x.r.schlNm.indexOf(q) >= 0; });
    if (!rows.length) return '<div class="none">' + (q ? "검색 결과가 없습니다" : "해당 조건의 학교가 없습니다") + "</div>";
    return rows.map(function (x) {
      var r = x.r, on = sch === r.schlCd, d = x.d;
      return '<div class="lst-r' + (on ? " on" : "") + '" data-a="' + act(function () { pickedInList = true; pick(on ? "" : r.schlCd); }) + '">' +
        '<span class="nm"><b title="' + esc(x.s ? schMeta(x.s) : r.schlNm) + '">' + esc(r.schlNm) + "</b><i>" + esc(r.schlTypeNm || "—") + "</i></span>" +
        '<span class="c" style="font-weight:700">' + (r.sbjctCnt == null ? "—" : r.sbjctCnt + "개") + "</span>" +
        '<span class="c">' + (r.sctcNope == null ? "—" : f(r.sctcNope, 0)) + "</span>" +
        '<span class="c">' + (x.hh == null ? "—" : f(x.hh, 1) + "h") + "</span>" +
        '<span class="c" style="color:' + (d == null ? "#9aa3ad" : d > 0.05 ? "#d93a1a" : d < -0.05 ? "#063a74" : "#1e2124") + '">' + (LAST && LAST.hasPrev ? sg(d, 1, "h") : "—") + "</span></div>";
    }).join("");
  }

  /* ===========================================================================
   * 이벤트 (위임) · 시작
   * ======================================================================== */
  function onFilter(name, v) {
    if (name === "y") set({ y: v });
    else if (name === "g") set({ g: +v || 0 });
    else if (name === "unit") set({ unit: v, region: "", school: "", pre: null });
    else if (name === "region") set({ region: v, school: "", pre: null });
    else if (name === "stype") set({ stype: v, school: "", pre: null });
    else if (name === "school") pick(v);
  }
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-a]"); if (!el) return;
    var fn = ACT[el.getAttribute("data-a")]; if (fn) { e.preventDefault(); fn(); }
  });
  document.addEventListener("change", function (e) { var el = e.target; if (el.matches && el.matches("select[data-f]")) onFilter(el.getAttribute("data-f"), el.value); });
  document.addEventListener("input", function (e) { if (e.target.id === "q") { S.q = e.target.value; var box = $("l-rows"); if (box) box.innerHTML = listRows(); } });
  // 지도 클릭 (gg-map 'sigungu-select') → 지역 선택 · 다시 누르면 해제
  document.addEventListener("sigungu-select", function (e) {
    var n = e.detail && e.detail.name; if (!n) return;
    var r = n === "여주군" ? "여주시" : n;
    set({ region: S.region === r ? "" : r, school: "", pre: null });
  });
  // ⓘ 안내 상자 (마우스 · 키보드 초점)
  function tipShow(el) {
    var t = TIPS[el.getAttribute("data-tip")], box = $("tipbox"); if (!t) return;
    box.innerHTML = '<div class="tt">' + esc(t.title) + "</div>" + t.rows.map(function (r) { return '<div class="tr"><b>' + esc(r[0]) + "</b><span>" + esc(r[1]) + "</span></div>"; }).join("");
    box.hidden = false;
    var rc = el.getBoundingClientRect(), w = box.offsetWidth, right = rc.left > window.innerWidth / 2;
    var left = right ? rc.right + 6 - w : rc.left - 6;
    box.style.left = Math.max(8, Math.min(left, window.innerWidth - w - 8)) + window.scrollX + "px";
    box.style.top = rc.bottom + 6 + window.scrollY + "px";
  }
  function tipHide() { $("tipbox").hidden = true; }
  document.addEventListener("mouseover", function (e) { var el = e.target.closest && e.target.closest(".info"); if (el) tipShow(el); });
  document.addEventListener("mouseout", function (e) { if (e.target.closest && e.target.closest(".info")) tipHide(); });
  document.addEventListener("focusin", function (e) { if (e.target.classList && e.target.classList.contains("info")) tipShow(e.target); });
  document.addEventListener("focusout", function (e) { if (e.target.classList && e.target.classList.contains("info")) tipHide(); });
  window.addEventListener("scroll", tipHide, { passive: true });
  // 필터 초기화: 탭·학교 특성 구분 버튼은 그대로 (현재대시보드와 같음)
  $("reset").addEventListener("click", function () { set(Object.assign({}, DEF, { tab: S.tab, attrMode: S.attrMode, y: META.years[META.years.length - 1] })); });

  API.get("001", null, "학년도 목록").then(function (rows) {
    META.years = rows.map(function (r) { return r.grdrYr; });
    rows.forEach(function (r) { META.mwmn[r.grdrYr] = r.mwmnDataYn; });
    if (!META.years.length) throw new Error("결과 테이블에 학년도가 없습니다");
    S.y = META.years[META.years.length - 1];
    return render();
  }).catch(function (e) {
    $("loading").hidden = true;
    $("error").textContent = "자료를 불러오지 못했습니다 · " + (e && e.message ? e.message : e);
    $("error").hidden = false;
  });
})();
