"""解析维基文库《說文解字》（大徐本）原文，抽出每个字头的构形分析。

用法：python shuowen_parse.py <维基文库原文目录(01.txt…14.txt)> <输出 json>

每条记录：
  char, bu（所在部）, juan（卷）, text（释文原文）
  semantic  从某（义符），可有多个
  phonetic  某声（声符）
  sheng     省形 / 省声 的成分
  fan, dao  从反某、从到某
  count     从二某、从三某 的数目
  xiang     是否出现「象形 / 象……之形」
  pos       《说文》明说的位置：[构件, 参照构件, 上/中/下]
  kind      粗分：形声 / 会意 / 象形 / 指事或其他 / 未解析
只做字面解析，不判断许慎的分析对不对。
"""
import html, json, os, re, sys

TABLE_ROW = re.compile(r"\{\{\+\|(?P<ch>[^}]+)\}\}.*?\{\{yw\|(?P<text>[^}]*)\}\}")
YW = re.compile(r"\{\{yw\|([^}]*)\}\}")
HEAD = re.compile(r'^(?P<ch>.+?)(?:（\[\[File:[^\]]*\]\]）)?：(?P<text>.*)$')
NUM = {'二': 2, '三': 3, '四': 4}


def chars(s):
    return [c for c in s if not c.isspace()]


def parse_analysis(text):
    t = text
    # 只看第一段构形说明：从第一个「从 / 象」开始，到「讀若」「凡」「《」或「一曰」之前
    m = re.search(r'[从從象]', t)
    out = {'semantic': [], 'phonetic': [], 'sheng': [], 'fan': [], 'dao': [], 'count': {}, 'xiang': False, 'pos': []}
    if not m:
        return out
    seg = t[m.start():]
    seg = re.split(r'讀若|凡.{1,3}之屬|《|一曰|臣鉉等', seg)[0]
    out['xiang'] = bool(re.search(r'象形|象.{1,8}之?形|象其', seg))
    for sent in re.split(r'[。；]', seg):
        for part in re.split(r'[，]', sent):
            p = part.strip()
            # X亦聲
            for a in re.finditer(r'(.)亦聲', p):
                out['phonetic'].append(a.group(1))
            # 「从A从B」「从A、B」「从A B聲」「从A省」「从反A」「从二A」
            for a in re.finditer(r'[从從]([反到倒])?([二三四])?([^从從，。、聲省]+(?:、[^从從，。、聲省]+)*)(省)?(聲)?', p):
                mod, num, body, sheng, sheng2 = a.groups()
                items = [x for x in body.split('、') if x]
                flat = []
                for it in items:
                    flat.extend(chars(it))
                if not flat:
                    continue
                if sheng2 and len(flat) >= 2:
                    # 从A B聲：最后一个是声符
                    sem, ph = flat[:-1], flat[-1]
                    out['semantic'].extend(sem)
                    out['phonetic'].append(ph)
                    if sheng:
                        out['sheng'].append(ph)
                    continue
                if sheng2 and len(flat) == 1:
                    out['phonetic'].append(flat[0])
                    continue
                # 只取紧跟「从」的成分字；「从木，一在其下」之类后半句不会进到这里
                comp = flat[:1] if mod or num else flat[:2] if len(flat) == 2 and not sheng else flat[:1]
                if len(flat) > 2 and not mod and not num:
                    comp = flat[:1]
                for c in comp:
                    if mod in ('到', '倒'):
                        out['dao'].append(c)
                    elif mod == '反':
                        out['fan'].append(c)
                    out['semantic'].append(c)
                    if num:
                        out['count'][c] = NUM[num]
                    if sheng:
                        out['sheng'].append(c)
            # 单独的「A聲 / A省聲」（前面没有从）
            if not re.search(r'[从從]', p):
                for a in re.finditer(r'(.)(省)?聲', p):
                    if a.group(1) == '亦':
                        continue
                    if a.group(1) not in out['phonetic']:
                        out['phonetic'].append(a.group(1))
                        if a.group(2):
                            out['sheng'].append(a.group(1))
    # 《说文》明说的位置：「一在其下」「从日在木中」
    out['pos'] = []
    for a in re.finditer(r'(.)在其([上下中])', seg):
        host = out['semantic'][0] if out['semantic'] else None
        if a.group(1) not in '之其' and host:
            out['pos'].append([a.group(1), host, a.group(2)])
            out['semantic'].append(a.group(1))
    for a in re.finditer(r'[从從](.)在(.)([上下中])', seg):
        out['pos'].append([a.group(1), a.group(2), a.group(3)])
        out['semantic'].extend([a.group(1), a.group(2)])
    for k in ('semantic', 'phonetic', 'sheng', 'fan', 'dao'):
        seen, keep = set(), []
        for c in out[k]:
            if c not in seen and c not in '之其也者':
                seen.add(c); keep.append(c)
        out[k] = keep
    return out


def kind_of(a):
    if a['phonetic']:
        return '形声'
    if len(a['semantic']) >= 2 or a['count'] or a['fan'] or a['dao']:
        return '会意'
    if a['xiang'] and not a['semantic']:
        return '象形'
    if a['semantic']:
        return '指事或其他'
    return '未解析'


def main():
    src, out = sys.argv[1], sys.argv[2]
    recs = []
    for v in range(1, 15):
        txt = open(os.path.join(src, f'{v:02d}.txt'), encoding='utf8').read()
        bu = None
        for line in txt.splitlines():
            line = html.unescape(line.strip())
            h = re.match(r'^==\s*(.+?)部\s*==$', line)
            if h:
                bu = re.sub(r'-\{|\}-', '', h.group(1)); continue
            if bu is not None and line.startswith('|') and '{{yw|' in line:
                # 卷一开头（一部到屮部）是表格：| {{+|'''字'''}} || [[File:…]] || {{+|字}} || {{yw|说解}}{{*|反切}} || {{+|部首}}
                t = TABLE_ROW.search(line)
                if t:
                    ch = re.sub(r"'''|-\{|\}-", '', t.group('ch')).strip()
                    text = ''.join(YW.findall(line)).strip()   # 说解被徐铉注 {{*|…}} 隔成几段，拼回去
                    if len(ch) == 1:
                        a = parse_analysis(text)
                        recs.append({'char': ch, 'bu': bu, 'juan': v, 'text': text, **a, 'kind': kind_of(a)})
                continue
            if not line or bu is None or line.startswith(('{', '|', '}', '[', '=')):
                continue
            m = HEAD.match(line)
            if not m:
                continue
            ch = m.group('ch').strip()
            if len(ch) != 1:
                continue
            a = parse_analysis(m.group('text'))
            recs.append({'char': ch, 'bu': bu, 'juan': v, 'text': m.group('text'), **a, 'kind': kind_of(a)})
    json.dump(recs, open(out, 'w', encoding='utf8'), ensure_ascii=False, indent=0)
    from collections import Counter
    print('entries', len(recs), 'bu', len({r['bu'] for r in recs}))
    print(Counter(r['kind'] for r in recs))


if __name__ == '__main__':
    main()
