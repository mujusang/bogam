#!/usr/bin/env python3
"""가온나래 동의보감 — data.js 재생성

공공데이터포털 지식재산처 「한국전통 처방정보」(15057537)와 「한국전통 병증정보」(15059476)에서
동의보감 출전 처방 전체를 받아 data.js를 만든다. 두 API 모두 이용허락범위 제한 없음.

준비: 환경변수 DATA_GO_KR_API_KEY (일반 인증키, 일 10,000회)
실행: python3 tools/build_bogam_data.py [--cache .cache] [--refresh]
  · 첫 실행은 처방 목록 24회 + 병증 3,900여 회를 호출합니다(약 5분).
  · 받은 원본은 --cache 폴더에 쌓이고, 다음 실행은 캐시를 씁니다.
  · --refresh 를 주면 캐시를 무시하고 새로 받습니다.

용량: API에 분량이 없으므로 자체 43방의 약재별 중앙값 → herbs.js 기본값 → 1돈(3.75g) 순으로 채운 참고값입니다.
"""
import argparse
import json
import os
import re
import statistics
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

PRE = "https://apis.data.go.kr/1430000/PreInfoService/getPreFieldSearch"
DIS = "https://apis.data.go.kr/1430000/NatDisInfoService/getNatDisFieldSearch"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def key():
    k = os.environ.get("DATA_GO_KR_API_KEY") or ""
    if not k:
        sys.exit("DATA_GO_KR_API_KEY 가 없습니다.")
    return k


def get_xml(url, tries=4):
    last = None
    for t in range(tries):
        try:
            r = urllib.request.urlopen(urllib.request.Request(url), timeout=60).read().decode("utf-8")
            if "<resultCode>00</resultCode>" in r:
                return r
            last = r[:200]
        except Exception as e:  # noqa: BLE001
            last = str(e)
        time.sleep(1.5 * (t + 1))
    raise RuntimeError(last)


def base_of(nm):
    m = re.match(r"^(.*?)\((.*?)\)([A-Z]*)$", nm)
    return m.group(1) if m else nm


def fetch_formulas(cache, refresh):
    path = os.path.join(cache, "formulas.json")
    if os.path.exists(path) and not refresh:
        return json.load(open(path, encoding="utf-8"))
    k = key()
    items, page, total = [], 1, None
    while True:
        url = PRE + "?" + urllib.parse.urlencode(
            {"serviceKey": k, "pageNo": page, "numOfRows": 200, "psrc": "동의보감"}, safe="")
        xml = get_xml(url)
        if total is None:
            total = int(re.search(r"<totalCount>(\d+)</totalCount>", xml).group(1))
        blocks = re.findall(r"<item>(.*?)</item>", xml, re.S)
        if not blocks:
            break
        for b in blocks:
            def g(tag):
                m = re.search(rf"<{tag}>(.*?)</{tag}>", b, re.S)
                return m.group(1).strip() if m else None
            items.append({"preCd": g("preCd"), "preNm": g("preNm"), "preMed": g("preMed"),
                          "preSrcBook": g("preSrcBook"), "preSrcBookDt": g("preSrcBookDt")})
        print(f"  처방 {len(items)}/{total}", flush=True)
        if len(items) >= total:
            break
        page += 1
        time.sleep(0.15)
    json.dump({"total": total, "items": items}, open(path, "w"), ensure_ascii=False)
    return {"total": total, "items": items}


def fetch_diseases(items, cache, refresh):
    path = os.path.join(cache, "disease.jsonl")
    names, seen = [], set()
    for i in items:
        b = base_of(i["preNm"])
        if b not in seen:
            seen.add(b)
            names.append(b)
    done = set()
    if os.path.exists(path):
        if refresh:
            os.remove(path)
        else:
            for line in open(path, encoding="utf-8"):
                try:
                    o = json.loads(line)
                    if not o.get("err"):
                        done.add(o["n"])
                except ValueError:
                    pass
    todo = [n for n in names if n not in done]
    print(f"  병증: 이름 {len(names)} · 남은 {len(todo)}", flush=True)
    if not todo:
        return
    k = key()

    def one(n):
        url = DIS + "?" + urllib.parse.urlencode(
            {"serviceKey": k, "pageNo": 1, "numOfRows": 300, "dpre": n}, safe="")
        try:
            xml = get_xml(url)
            tot = int(re.search(r"<totalCount>(\d+)</totalCount>", xml).group(1))
            blocks, page = [], 1
            while True:
                blocks += re.findall(r"<item>(.*?)</item>", xml, re.S)
                if len(blocks) >= tot or not blocks:
                    break
                page += 1
                xml = get_xml(DIS + "?" + urllib.parse.urlencode(
                    {"serviceKey": k, "pageNo": page, "numOfRows": 300, "dpre": n}, safe=""))
            rec = []
            for b in blocks:
                nm = re.search(r"<disNm>(.*?)</disNm>", b, re.S)
                cd = re.search(r"<disCd>(.*?)</disCd>", b, re.S)
                rec.append({"cd": cd.group(1).strip() if cd else "", "nm": nm.group(1).strip() if nm else ""})
            return n, rec
        except Exception:  # noqa: BLE001
            return n, None

    out = open(path, "a", encoding="utf-8")
    cnt = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(one, n) for n in todo]
        for f in as_completed(futs):
            n, rec = f.result()
            out.write(json.dumps({"n": n, "dis": rec} if rec is not None else {"n": n, "err": 1},
                                 ensure_ascii=False) + "\n")
            cnt += 1
            if cnt % 100 == 0:
                out.flush()
                print(f"  병증 {cnt}/{len(todo)}", flush=True)
    out.close()


def load_disease(path):
    out = {}
    for line in open(path, encoding="utf-8"):
        try:
            o = json.loads(line)
        except ValueError:
            continue
        if o.get("dis") is not None:
            out[o["n"]] = o["dis"]
    return out


def curated_doses():
    """자체 43방의 약재별 1첩 용량 중앙값"""
    per = {}
    for fn in ("formulas.js", "formulas2.js"):
        s = open(os.path.join(ROOT, fn), encoding="utf-8").read()
        for m in re.finditer(r'\{ n:"([^"]+)", h:"([^"]+)",(.*?)\n  herbs:\[(.*?)\],\n', s, re.S):
            for n, g in re.findall(r'\["([^"]+)",([\d.]+)\]', m.group(4)):
                per.setdefault(n, []).append(float(g))
    return {k: round(statistics.median(v), 2) for k, v in per.items()}


def herb_defaults():
    s = open(os.path.join(ROOT, "herbs.js"), encoding="utf-8").read()
    return {m.group(1): (m.group(2), float(m.group(4)))
            for m in re.finditer(r'\["([^"]+)","([^"]+)","([^"]+)",(\d+(?:\.\d+)?)\]', s)}


ALIAS = {
    "백복령": "복령", "복신": "복령", "적복령": "복령", "백복신": "복령",
    "일당귀": "당귀", "당귀신": "당귀", "당귀미": "당귀",
    "자감초": "감초", "생감초": "감초", "구감초": "감초",
    "적작약": "백작약", "산사육": "산사", "귤피": "진피",
    "대조": "대추", "포건강": "건강", "육계": "계피", "관계": "계피", "계심": "계피",
    "포부자": "부자",
}


def build(items, dis_by_name):
    med = curated_doses()
    hdef = herb_defaults()

    def dose_for(kr):
        k = re.sub(r"\(.*?\)$", "", kr.strip())
        k = ALIAS.get(k, k)
        if k in med:
            return med[k]
        if k in hdef:
            return hdef[k][1]
        return 3.75

    def hanja_for(kr):
        k = kr.strip()
        if k in hdef:
            return hdef[k][0]
        k2 = ALIAS.get(k, k)
        return hdef[k2][0] if k2 in hdef else ""

    herbs, herb_idx, dis, dis_idx, recs = [], {}, [], {}, []

    def herb_id(kr, hj):
        if kr not in herb_idx:
            herb_idx[kr] = len(herbs)
            herbs.append(kr + "|" + (hj or hanja_for(kr)))
        return herb_idx[kr]

    def dis_id(cd, nm):
        k = cd or nm
        if k not in dis_idx:
            dis_idx[k] = len(dis)
            dis.append(nm)
        return dis_idx[k]

    for i in items:
        m = re.match(r"^(.*?)\((.*?)\)([A-Z]*)$", i["preNm"])
        n, h, v = (m.group(1), m.group(2), m.group(3)) if m else (i["preNm"], "", "")
        hs = []
        if i["preMed"]:
            for tok in i["preMed"].split(","):
                tok = tok.strip()
                mm = re.match(r"^(.*?)\((.*?)\)([A-Z]*)$", tok)
                kr, hj = (mm.group(1).strip(), mm.group(2).strip()) if mm else (tok, "")
                hs.append([herb_id(kr, hj), dose_for(kr)])
        books = ",".join(p.strip() for p in (i["preSrcBook"] or "").split(",")
                         if not p.strip().startswith("동의보감"))
        ds = [dis_id(d["cd"], d["nm"]) for d in dis_by_name.get(n, [])]
        recs.append([i["preCd"], n, h, v, books, hs, ds])
    return recs, herbs, dis


def emit(recs, herbs, dis, out_path):
    def js(s):
        return json.dumps(s, ensure_ascii=False)
    lines = [
        "/* 가온나래 동의보감 — 동의보감 출전 처방 전수 데이터 (자동 생성, tools/build_bogam_data.py)",
        "   출처: 지식재산처_한국전통 처방정보(공공데이터포털 15057537) · 병증정보(15059476). 이용허락범위 제한 없음.",
        "   형식: f = [처방코드, 한글명, 한자명, 변형표시, 원방출전, [[약재idx, g], ...], [병증idx, ...]] */",
        "window.BOGAM = {",
        '  v: "%s",' % time.strftime("%Y%m%d"),
        "  count: %d," % len(recs),
        "  h: [",
        ",\n".join("    " + js(h) for h in herbs),
        "  ],",
        "  d: [",
        ",\n".join("    " + js(x) for x in dis),
        "  ],",
        "  f: [",
    ]
    rows = []
    for r in recs:
        rows.append("[" + ",".join([
            js(r[0]), js(r[1]), js(r[2]), js(r[3]), js(r[4]),
            "[" + ",".join("[%d,%g]" % (a, b) for a, b in r[5]) + "]",
            "[" + ",".join(str(x) for x in r[6]) + "]",
        ]) + "]")
    lines.append(",\n".join(rows))
    lines.append("  ]")
    lines.append("};")
    open(out_path, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("  data.js:", os.path.getsize(out_path), "bytes")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.join(ROOT, ".cache"))
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    print("1) 처방 목록")
    data = fetch_formulas(a.cache, a.refresh)
    print("2) 주치병증")
    fetch_diseases(data["items"], a.cache, a.refresh)
    dis_by_name = load_disease(os.path.join(a.cache, "disease.jsonl"))
    print("3) data.js 생성")
    recs, herbs, dis = build(data["items"], dis_by_name)
    emit(recs, herbs, dis, os.path.join(ROOT, "data.js"))
    print("완료: 처방 %d건 · 약재 %d종 · 병증 %d종" % (len(recs), len(herbs), len(dis)))


if __name__ == "__main__":
    main()
