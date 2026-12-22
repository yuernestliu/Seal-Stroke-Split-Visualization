"""用 2026-12-16 十个部跑批的结果，生成 4-部件 和 5-拆字 的初稿（status 全部为 auto）。

用法：python 工具/初始化/从跑批生成.py <跑批目录> [--覆盖]

<跑批目录> 是 ../_资料/Cluade讨论1-26y1216/05-部首跑批，要用到其中的
  结果/全部结果.jsonl、结果/汇总.json、结果/radical_variants_*.json。
骨架图用本仓库的 2-字形/骨架图.jsonl.gz（前 13,090 行与跑批时完全相同，边编号一致）。

只生成还不存在的文件；加 --覆盖 才会改写已有文件，但仍跳过 status 不是 auto 的文件（有人动过的不碰）。

生成规则：
- 部件的「单字形」= 跑批时用作模板的那张单字字形（同字的第一张《说文》字形）的全部骨架边。
- 跑批学到的偏旁写法（人、女、言等）记为该部件的「偏旁形」。
- 跑批发现的组合变体（如「桂」里写成两个土的圭）记为「组合形」，取该组第一个字里的那部分边。
- 拆字：每个对上的构件，用它在字里所占边的墨迹外框作放置框。
  只找到主构件的字，「其余」部分按《说文》推定为另一个构件，origin 记为 remainder，需人工核对。
"""
import collections
import glob
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import xzlib as X  # noqa: E402

RUN_DATE = '2026-12-16'
USE = {'全部构件对上', '全部构件对上（偏旁变体）', '对上（组合变体）', '有模板的构件对上',
       '有模板的构件对上（偏旁变体）', '只找到主构件', '部首本字'}


def recode(o):
    """跑批结果用原图文件名指字形，换成字形代号。"""
    if isinstance(o, dict):
        return {k: recode(v) for k, v in o.items()}
    if isinstance(o, list):
        return [recode(v) for v in o]
    if isinstance(o, str) and X.ORIGINAL_NAME.match(o):
        return X.glyph_code(o)
    return o


def main():
    src = Path(sys.argv[1])
    overwrite = '--覆盖' in sys.argv
    results = [recode(json.loads(l)) for l in open(src / '结果' / '全部结果.jsonl', encoding='utf-8')]
    summary = recode(X.load_json(src / '结果' / '汇总.json'))
    radvars = []
    for p in sorted(glob.glob(str(src / '结果' / 'radical_variants_*.json'))):
        radvars += recode(X.load_json(p))
    catalog = X.load_catalog()
    sw_by = X.load_shuowen()

    # 跑批时的模板：每个字取骨架图文件里第一张该字的《说文》字形
    skel = X.load_skeletons()
    first_by_char = {}
    for gid, rec in skel.items():
        if catalog.get(gid, {}).get('source') == '說文':
            first_by_char.setdefault(rec['char'], gid)

    comps = {}          # 部件名 → {'component','kind','forms':[...]}

    def kind_of(c):
        es = sw_by.get(c, [])
        if not es:
            return 'unknown'
        e = es[0]
        parts = [x for x in e.get('semantic', []) + e.get('phonetic', []) if x != c]   # 「凡一之屬皆从一」之类不算组成
        if e.get('kind') in ('象形', '指事') or not parts:
            return 'basic'
        return 'compound'

    def ensure(c):
        if c not in comps:
            comps[c] = {'component': c, 'kind': kind_of(c), 'note': '', 'forms': []}
        return comps[c]

    def add_form(c, name, gid, edges, standard=False, note=''):
        entry = ensure(c)
        for f in entry['forms']:
            if f['source'] == {'glyph': gid, 'edges': sorted(set(edges))}:
                return f['id']
        geo = X.extract_form(skel[gid], edges)
        fid = f'{c}-{len(entry["forms"]) + 1}'
        entry['forms'].append({
            'id': fid, 'name': name, 'standard': standard, 'aspect': geo['aspect'], 'source': geo['source'],
            'status': 'auto', 'owner': '', 'reviewer': '', 'note': note, 'commands': geo['commands']})
        return fid

    def standalone(c):
        gid = first_by_char.get(c)
        if gid is None:
            return None
        if c not in comps or not comps[c]['forms']:
            add_form(c, '单字形', gid, list(range(len(skel[gid]['edges']))), standard=True,
                     note='跑批模板：该字单独成字时的字形')
        return comps[c]['forms'][0]['id']

    # 偏旁写法：只在有字用到时才建（跑批里与单字形相同、或一个字也没找回的偏旁写法不建）
    rv_by_gid = {v['glyphId']: v for v in radvars}
    rv_form = {}

    def radical_form(gid):
        v = rv_by_gid[gid]
        if gid not in rv_form:
            standalone(v['bu'])
            rv_form[gid] = add_form(
                v['bu'], '偏旁形', v['glyphId'], v['edges'],
                note=f'跑批从 {v["support"]} 个字的左边一块学出的偏旁写法，例字「{v["char"]}」')
        return rv_form[gid]

    # 组合变体：(部件, 签名) → 写法
    by_gid = {r['glyphId']: r for r in results}
    cv_form = {}
    for v in summary['variants']:
        ex = next((r for r in results if r.get('variantOf') == v['component'] and r.get('variantSig') == v['sig']
                   and r['char'] == v['chars'][0]), None)
        if ex is None:
            continue
        rest = [e for name, es in ex['parts'] if name == '其余' for e in es]
        standalone(v['component'])
        cv_form[(v['component'], v['sig'])] = add_form(
            v['component'], '组合形', ex['glyphId'], rest,
            note=f'跑批发现的组合变体，见于 {"、".join(v["chars"])}')

    written = skipped = 0
    stat = collections.Counter()
    for r in results:
        if r['status'] not in USE:
            continue
        gid = r['glyphId']
        g = skel[gid]
        entry = next((e for e in sw_by.get(r['char'], []) if e['bu'] == r['bu']), None)
        sem = set(entry.get('semantic', [])) if entry else set()
        pho = set(entry.get('phonetic', [])) if entry else set()

        def role(c):
            return '声' if c in pho else '义' if c in sem else ''

        parts = []
        if r['status'] == '部首本字':
            fid = standalone(r['char'])
            if fid is None:
                continue
            parts.append({'component': r['char'], 'form': fid,
                          **X.box_placement(g, list(range(len(g['edges'])))), 'origin': 'matched'})
        else:
            free = list(r.get('free') or [])
            for name, edges in r['parts']:
                if not edges:
                    continue
                box = X.box_placement(g, edges)
                if name != '其余':
                    if r.get('radicalVariant') and name == r['bu']:
                        fid, origin = radical_form(r['radicalVariant']), 'variant'
                    else:
                        fid, origin = standalone(name), 'matched'
                    parts.append({'component': name, 'form': fid, **box, 'role': role(name), 'origin': origin})
                    continue
                # 「其余」部分
                if r.get('variantOf') and (r['variantOf'], r.get('variantSig')) in cv_form:
                    c = r['variantOf']
                    parts.append({'component': c, 'form': cv_form[(c, r['variantSig'])], **box,
                                  'role': role(c), 'origin': 'variant'})
                elif r['status'].startswith('只找到主构件') and r.get('other') and standalone(r['other']):
                    c = r['other']
                    parts.append({'component': c, 'form': standalone(c), **box, 'role': role(c), 'origin': 'remainder',
                                  'note': '其余部分按《说文》推定，连接方式与单字形不同，待核'})
                elif len(free) == 1:
                    c = free[0]
                    parts.append({'component': c, 'form': None, **box, 'role': role(c), 'origin': 'remainder',
                                  'note': '《说文》所说构件，部件库里还没有它的写法'})
                else:
                    names = '、'.join(free) or '未知'
                    parts.append({'component': '其余', 'form': None, **box, 'origin': 'remainder',
                                  'note': f'未分开的其余部分，《说文》构件：{names}'})
        rec = {
            'glyph': gid, 'char': r['char'], 'canvas': [g['w'], g['h']],
            'parts': parts,
            'status': 'auto', 'owner': '', 'reviewer': '', 'note': '',
            'history': [{'date': RUN_DATE, 'by': '部首跑批', 'what': f'自动生成：{r["status"]}'}],
        }
        for p in rec['parts']:
            if not p.get('role'):
                p.pop('role', None)
        path = X.chai_path(gid)
        if path.exists():
            old = X.load_json(path)
            if not overwrite or old.get('status') != 'auto':
                skipped += 1
                continue
        X.save_json(path, rec)
        written += 1
        stat[r['status']] += 1

    nc = 0
    for c, entry in comps.items():
        path = X.comp_path(c)
        if path.exists():
            old = X.load_json(path)
            if not overwrite or any(f.get('status') != 'auto' for f in old.get('forms', [])):
                continue
        X.save_json(path, entry)
        nc += 1
    print('部件', nc, '个，写法', sum(len(c['forms']) for c in comps.values()), '种')
    print('拆字', written, '个（跳过已有', skipped, '）')
    for k, v in stat.most_common():
        print('  ', k, v)


if __name__ == '__main__':
    main()
