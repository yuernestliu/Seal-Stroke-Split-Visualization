"""改动两个阈值，看位置推导和构件同一性的结论是否稳定。"""
import io, json, os, sys, contextlib, tempfile
import analyze

rows = []
for deg in (130, 135, 140, 145, 150, 155, 160):
    for tsw in (1.0, 1.6, 2.2):
        analyze.COLLINEAR_DEG, analyze.TANGENT_SW = deg, tsw
        out = tempfile.mkdtemp()
        sys.argv = ['analyze.py', '图', 'annotation.json', out]
        with contextlib.redirect_stdout(io.StringIO()):
            analyze.main()
        r = json.load(open(os.path.join(out, 'results.json'), encoding='utf8'))
        ok = sum(c['ok'] for c in r['positionChecks'])
        topo = sum(x['sameTopology'] for g in r['identity'] for x in g['rows'])
        typed = sum(x['sameTypedNodes'] for g in r['identity'] for x in g['rows'])
        n = sum(len(g['rows']) for g in r['identity'])
        rows.append({'collinearDeg': deg, 'tangentSW': tsw, 'positionOK': f'{ok}/{len(r["positionChecks"])}',
                     'sameTopology': f'{topo}/{n}', 'sameTypedNodes': f'{typed}/{n}'})
        print(rows[-1])
json.dump(rows, open('结果/sensitivity.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
