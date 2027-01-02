"""标注台：在浏览器里拆字、放部件、整理部件写法。改动直接存进 4-部件 和 5-拆字。

用法：python 工具/标注台.py [--端口 8730] [--不开浏览器]
然后在浏览器打开 http://127.0.0.1:8730 。只用 Python 标准库，不需要安装别的东西。

每次保存都先用 xzlib 里的同一套规则检查，有错误就不存，并在页面上说明哪里不对。
保存之后照常用 git 提交；一个字一个文件，多人同时改不同的字不会冲突。
"""
import json
import sys
import threading
import urllib.parse
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import xzlib as X  # noqa: E402

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

WEB = Path(__file__).resolve().parent / '标注台'
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
         '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json'}


def ok_name(name):
    """部件名：文件名用它的代号（Unicode 码位），所以任何字都行，只排除空的、带空白的和过长的。"""
    return bool(name) and len(name) <= 8 and not any(ch.isspace() or ord(ch) < 32 for ch in name)


class State:
    def __init__(self):
        self.lock = threading.Lock()
        self.catalog = X.load_catalog()
        refs = X.ROOT / '2-字形/笔段核对.json'
        self.refs = X.load_json(refs) if refs.is_file() else {}
        self.flags = {g: [r['source'], bool(r['issues']),
                          any(s.get('gap', 0) > 5 for s in r['strokes'])]
                      for g, r in self.refs.items()}
        self.shuowen = X.load_shuowen()
        self.skel_raw = {}
        import gzip
        with gzip.open(X.F_SKEL, 'rt', encoding='utf-8') as fh:
            for line in fh:
                self.skel_raw[line.split('"', 4)[3]] = line
        self.components = X.load_components()
        self.chai_meta = {}
        self.glyph_forms = {}          # 字形 → 它用到的写法
        self.usage = {}                # 写法 → 用到它的字形
        for p in X.D_CHAI.glob('*.json'):
            self._index(X.load_json(p))
        self.fits = {}                 # 字形 → [偏差, 覆盖]；先读 6-分析/字表.json，保存时重算
        table = X.D_ANA / '字表.json'
        if table.exists():
            for g, t in X.load_json(table).items():
                if t.get('fit'):
                    self.fits[g] = [t['fit']['dev'], t['fit']['cover']]

    def _index(self, r):
        g = r['glyph']
        for fid in self.glyph_forms.get(g, ()):
            self.usage.get(fid, set()).discard(g)
        fs = {p['form'] for p in r.get('parts', []) if p.get('form')}
        self.glyph_forms[g] = fs
        for fid in fs:
            self.usage.setdefault(fid, set()).add(g)
        self.chai_meta[g] = [r.get('status', ''), r.get('owner', '')]

    def skel(self, g):
        line = self.skel_raw.get(g)
        return json.loads(line) if line else None

    def forms(self):
        return X.form_index(self.components)


S = None


def draft_from_shuowen(g):
    """没有拆字记录的字：按《说文》列出构件，在墨迹范围里左右平分放初始框，等人去拖。

    《说文》不给构件、而这个字本身就是部件库里的部件时（如「一」），放它自己的标准写法。
    """
    row = S.catalog[g]
    W, H = int(row['width']), int(row['height'])
    sk = S.skel(g)
    if sk and sk['edges']:
        x0, y0, x1, y1 = X.ink_box([pt for e in sk['edges'] for pt in e[2]], sk['sw'])
    else:
        x0, y0, x1, y1 = 0, 0, W, H
    entries = S.shuowen.get(row['char'], [])
    e = next((e for e in entries if e['bu'] == row['bu']), entries[0] if entries else None)
    names = []
    if e:
        for c in e.get('semantic', []) + [p for p in e.get('phonetic', []) if p not in e.get('semantic', [])]:
            names += [(c, '声' if c in e.get('phonetic', []) else '义')] * e.get('count', {}).get(c, 1)
    if not names and row['char'] in S.components:
        names = [(row['char'], '')]
    parts = []
    n = max(1, len(names))
    for i, (c, role) in enumerate(names):
        comp = S.components.get(c)
        std = next((f for f in comp['forms'] if f.get('standard')), None) if comp else None
        bx0, bx1 = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
        p = {'component': c, 'form': std['id'] if std else None,
             'anchorX': round(bx0 / W, 4), 'anchorY': round((H - y1) / H, 4),
             'scaleX': round((bx1 - bx0) / W, 4), 'scaleY': round((y1 - y0) / H, 4), 'origin': 'manual'}
        if role:
            p['role'] = role
        if not std:
            p['note'] = '部件库里还没有这个部件的写法'
        parts.append(p)
    return {'glyph': g, 'char': row['char'], 'canvas': [W, H], 'parts': parts, 'status': 'draft',
            'owner': '', 'reviewer': '', 'note': '', 'history': []}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if self.command == 'POST':
            sys.stdout.write('%s %s\n' % (self.command, urllib.parse.unquote(self.path)))

    def send(self, code, body, ctype='application/json'):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        elif isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', TYPES.get(ctype, ctype) if ctype.startswith('.') else ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def file(self, path):
        path = path.resolve()
        if not path.is_file():
            return self.send(404, {'error': '没有这个文件'})
        self.send(200, path.read_bytes(), path.suffix)

    def do_GET(self):
        try:
            return self._get()
        except Exception as e:  # noqa: BLE001  出错也要回一个能读的答复，别让页面干等
            return self.send(500, {'errors': [f'服务出错：{type(e).__name__}: {e}']})

    def _get(self):
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        path = urllib.parse.unquote(u.path)
        if path in ('/', '/index.html'):
            return self.file(WEB / 'index.html')
        if path.startswith('/static/'):
            name = path[len('/static/'):]
            if '/' in name or '..' in name:
                return self.send(404, {'error': '没有这个文件'})
            return self.file(WEB / name)
        if path.startswith('/img/'):
            g = path[len('/img/'):-len('.png')]
            if g not in S.catalog:
                return self.send(404, {'error': '没有这个字形'})
            return self.send(200, X.read_image(g), '.png')
        if path == '/api/init':
            cat = [[r['glyph'], r['char'], r['source'], r['bu'], int(r['width']), int(r['height']), r['rank500']]
                   for r in S.catalog.values()]
            return self.send(200, {'catalog': cat, 'refs': S.flags, 'meta': S.chai_meta, 'components': S.components,
                                   'usage': {k: len(v) for k, v in S.usage.items()},
                                   'statuses': X.STATUS, 'statusZh': X.STATUS_ZH, 'roles': X.ROLES,
                                   'kinds': X.KINDS})
        if path == '/api/glyph':
            g = q.get('id', [''])[0]
            if g not in S.catalog:
                return self.send(404, {'error': f'没有字形 {g}'})
            p = X.chai_path(g)
            chai = X.load_json(p) if p.exists() else None
            return self.send(200, {'chai': chai, 'draft': None if chai else draft_from_shuowen(g),
                                   'reference': S.refs.get(g), 'skeleton': S.skel(g), 'shuowen': S.shuowen.get(S.catalog[g]['char'], [])})
        if path == '/api/fits':
            return self.send(200, S.fits)
        if path == '/api/usage':
            fid = q.get('form', [''])[0]
            gl = sorted(S.usage.get(fid, ()))
            return self.send(200, {'glyphs': [[g, S.catalog[g]['char']] for g in gl if g in S.catalog]})
        return self.send(404, {'error': '没有这个地址'})

    def body(self):
        n = int(self.headers.get('Content-Length', 0))
        return json.loads(self.rfile.read(n).decode('utf-8'))

    def do_POST(self):
        path = urllib.parse.unquote(urllib.parse.urlparse(self.path).path)
        try:
            data = self.body()
        except ValueError:
            return self.send(400, {'errors': ['请求不是合法的 JSON']})
        if not isinstance(data, dict):
            return self.send(400, {'errors': ['请求内容应为一个 JSON 对象']})
        try:
            with S.lock:
                return self._post(path, data)
        except Exception as e:  # noqa: BLE001
            return self.send(500, {'errors': [f'服务出错：{type(e).__name__}: {e}']})

    def _post(self, path, data):
        if path == '/api/glyph':
            return self.save_glyph(data)
        if path == '/api/component':
            return self.save_component(data)
        if path == '/api/form/new':
            return self.new_form(data)
        if path == '/api/fit':
            g = data.get('glyph')
            if g not in S.catalog or not isinstance(data.get('parts'), list) or not data.get('canvas'):
                return self.send(400, {'errors': ['不是完整的拆字记录']})
            return self.send(200, {'fit': X.fit_score(data, S.forms(), S.skel(g))})
        return self.send(404, {'error': '没有这个地址'})

    def save_glyph(self, r):
        g = r.get('glyph', '')
        E, W = X.check_chaizi(g, r, S.catalog, S.forms())
        if E:
            return self.send(400, {'errors': E, 'warnings': W})
        before = set(S.glyph_forms.get(g, ()))
        X.save_json(X.chai_path(g), r)
        S._index(r)
        fit = X.fit_score(r, S.forms(), S.skel(g))
        if fit:
            S.fits[g] = [fit['dev'], fit['cover']]
        touched = before | S.glyph_forms[g]
        return self.send(200, {'ok': True, 'warnings': W, 'meta': S.chai_meta[g], 'fit': fit,
                               'usage': {fid: len(S.usage.get(fid, ())) for fid in touched}})

    def save_component(self, c):
        name = c.get('component', '')
        if not ok_name(name):
            return self.send(400, {'errors': ['部件名不能为空，不能含空格，最多 8 个字']})
        skel = {f['source']['glyph']: S.skel(f['source']['glyph']) for f in c.get('forms', [])
                if (f.get('source') or {}).get('glyph') and S.skel(f['source']['glyph'])}
        E, W = X.check_component(name, c, S.catalog, skel)
        others = {fid for fid, (n, _) in S.forms().items() if n != name}
        E += [f'写法编号 {f["id"]} 已被别的部件用了' for f in c.get('forms', []) if f.get('id') in others]
        old = {f['id'] for f in S.components.get(name, {}).get('forms', [])}
        gone = [fid for fid in old - {f['id'] for f in c.get('forms', [])} if S.usage.get(fid)]
        E += [f'写法 {fid} 还有 {len(S.usage[fid])} 个字在用，不能删' for fid in gone]
        if E:
            return self.send(400, {'errors': E, 'warnings': W})
        X.save_json(X.comp_path(name), c)
        S.components[name] = c
        return self.send(200, {'ok': True, 'warnings': W, 'component': c})

    def new_form(self, d):
        """从某个字形的若干骨架边提取一种新写法，加进部件（部件不存在就新建）。"""
        name, g, edges = d.get('component', '').strip(), d.get('glyph'), d.get('edges') or []
        sk = S.skel(g)
        if not ok_name(name):
            return self.send(400, {'errors': ['请填部件名（不能含空格，最多 8 个字）']})
        if sk is None:
            return self.send(400, {'errors': [f'字形 {g} 没有骨架图']})
        try:
            geo = X.extract_form(sk, edges)
        except ValueError as e:
            return self.send(400, {'errors': [str(e)]})
        c = json.loads(json.dumps(S.components.get(name) or
                                  {'component': name, 'kind': d.get('kind') or 'unknown', 'note': '', 'forms': []}))
        nums = [int(f['id'].rsplit('-', 1)[1]) for f in c['forms'] if f['id'].rsplit('-', 1)[-1].isdigit()]
        fid = f'{name}-{max(nums, default=0) + 1}'
        c['forms'].append({'id': fid, 'name': d.get('name') or '写法', 'standard': not c['forms'],
                           'aspect': geo['aspect'], 'source': geo['source'], 'status': 'draft',
                           'owner': d.get('owner', ''), 'reviewer': '', 'note': d.get('note', ''),
                           'commands': geo['commands']})
        E, W = X.check_component(name, c, S.catalog, {g: sk})
        if E:
            return self.send(400, {'errors': E, 'warnings': W})
        X.save_json(X.comp_path(name), c)
        S.components[name] = c
        return self.send(200, {'ok': True, 'component': c, 'form': fid,
                               'placement': X.box_placement(sk, edges)})


def main():
    global S
    port = 8730
    if '--端口' in sys.argv:
        port = int(sys.argv[sys.argv.index('--端口') + 1])
    print('读取数据……')
    S = State()
    print(f'字形 {len(S.catalog)}，部件 {len(S.components)}，拆字 {len(S.chai_meta)}')
    try:
        srv = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    except OSError:
        print(f'端口 {port} 已被占用：可能标注台已经开着了。换个端口：python 工具/标注台.py --端口 {port + 1}')
        sys.exit(1)
    url = f'http://127.0.0.1:{port}/'
    print('标注台已启动：', url, '（按 Ctrl+C 退出）')
    if '--不开浏览器' not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print('\n已退出')


if __name__ == '__main__':
    main()
