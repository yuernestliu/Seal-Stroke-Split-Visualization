"""汉字银河的意见箱：玩的人在页面上点「拆得不对？」寄来的意见，都收在这里。

  python 网页/意见箱/后台.py                    开起来。终端里印出两个网址：汉字银河，和整理意见的管理页
  python 网页/意见箱/后台.py --公开             让别的电脑也能连上来。先看 README 的「放到网上」
  python 网页/意见箱/后台.py --收 校字.jsonl     把别人存成文件发来的意见并进来，然后退出

只用标准库，python 3.9 以上。它做三件事：

  发网页    /                 汉字银河。只发 index.html 里写到的那几个文件，文件夹里别的东西取不到
  收意见    POST /意见         收一条；同一个「号」只收一次，所以页面可以放心补寄
            GET  /意见?字=湘    别人怎么看这个字：几个人说对，几个人想怎么改。不给名字、联系方式和留言
            GET  /意见/总数     到现在有多少人、多少字、多少条
  整理      /管理             管理页。它用的 /管理/… 接口都要钥匙（第一次运行时生成，存在「意见/钥匙」里）

意见存在 意见/意见.jsonl（一行一条，只往后加），处理的结果存在 意见/处理.jsonl。两个都是文本，随时可以打开看。
不记下对方的网址，只留一个加了盐的短码，用来看出「这几条是不是同一处寄来的」。
"""
import argparse
import collections
import csv
import datetime
import gzip
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
MOST = 8 * 1024                     # 一条意见最多多少字节
FULL = 64 * 1024 * 1024             # 意见.jsonl 到这么大就不再收，免得把硬盘写满
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'}
NEED = ('号', '人', '字', '形', '类', '原', '拆')
控制符 = re.compile('[\x00-\x09\x0b-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]')      # 看不见的、能让终端或文字方向乱掉的


def now():
    return datetime.datetime.now().astimezone().isoformat(timespec='seconds')


def save(path, text):
    """先写到旁边，再整个换上：半路断电也不会留下半个文件。"""
    tmp = path.with_name(path.name + '.新')
    tmp.write_text(text, encoding='utf-8')
    if path.exists():
        os.chmod(tmp, path.stat().st_mode & 0o777)
    os.replace(tmp, path)


# ---------------------------------------------------------------- 现在的拆法
class Page:
    """汉字银河那个文件夹：发哪些文件，现在每个字怎么拆。"""

    def __init__(self, folder):
        self.dir, self.zip, self.lock = Path(folder).resolve(), {}, threading.Lock()
        index = (self.dir / 'index.html').read_text(encoding='utf-8')
        names = ['index.html', *re.findall(r'(?:src|href)="([^"/:?#]+\.(?:js|css))"', index)]
        self.files = {'/' + n: self.dir / n for n in names if (self.dir / n).is_file()}
        self.files['/'] = self.dir / 'index.html'
        self.stamp, self.now = 0, {}
        self.fresh()

    def fresh(self):
        """数据.js 变了就重读：{字: (部件, 每段归谁, 字形编号, 来源, 共几段)}。段是原图骨架在交叉处切开的一小截，页面上的一笔可能是好几段。"""
        p = self.dir / '数据.js'
        with self.lock:
            extra = self.files.get('/分层数据.js')
            m = (p.stat().st_mtime_ns, extra.stat().st_mtime_ns if extra else 0)
            if m != self.stamp:
                try:
                    t = p.read_text(encoding='utf-8')
                    rows = json.loads(t[t.index('{'):t.rindex(';')])['chars']
                    more = []
                    if extra:
                        layered = extra.read_text(encoding='utf-8')
                        more = json.loads(layered[layered.index('{'):layered.rindex(';')])['archive']
                except ValueError:                          # 正好在写：先用旧的
                    if self.now:
                        return self.now
                    raise
                bits = lambda r: ''.join(r[9][ord(x) - 35] for x in r[17]) if r[9] and len(r) > 17 and r[17] else r[9]
                self.now = {r[0]: ([rows[k][0] if isinstance(k, int) else k for k in r[8]], bits(r), r[14], r[15], len(r[17] if len(r) > 17 and r[17] else r[9])) for r in rows}
                # 只有骨架的图仍可报错，原始笔段的顺序与分层数据保持一致。
                for c, gid, lines, _, _ in more:
                    self.now.setdefault(c, ([], '', gid, 5, lines.count('!') + 1))
                self.names = set(self.now) | {x for v in self.now.values() for x in v[0]}
                self.stamp = m
            return self.now

    def read(self, path, squeeze):
        """文件内容；对方收得下压缩的，就给压缩过的（数据.js 有六兆）。"""
        s = path.stat()
        tag = f'"{int(s.st_mtime * 1000):x}-{s.st_size:x}{"z" if squeeze else ""}"'
        with self.lock:
            old = self.zip.get((path, squeeze))
            if not old or old[0] != tag:
                b = path.read_bytes()
                old = self.zip[path, squeeze] = (tag, gzip.compress(b, 6, mtime=0) if squeeze else b)
            return old


# ---------------------------------------------------------------- 一条意见合不合格
def clean(s, most, lines=False):
    if not isinstance(s, str):
        raise ValueError('该是文字')
    s.encode('utf-8')                                       # 半个字（孤立的代理码）在这里拦下
    s = 控制符.sub('', s if lines else s.replace('\n', ' ')).strip()
    if len(s) > most:
        raise ValueError('太长了')
    return s


def item(x):
    """一个构件：木、難省、*兩乳。不许有空白、等号、@：采纳以后要写进 众人校正.txt，那里拿它们当分隔。"""
    x = clean(x, 13)
    if not x or any(ord(c) <= 0x2E7F or c.isspace() for c in x.removeprefix('*')):
        raise ValueError('构件写法不对')
    return x


def check(m, page):
    """逐项看过，只留认得的几项。不合格就抛 ValueError，说明哪里不对。"""
    if not isinstance(m, dict) or any(k not in m for k in NEED):
        raise ValueError('缺项')
    for k in ('号', '人'):
        if not isinstance(m[k], str) or not re.fullmatch(r'[0-9a-fA-F-]{16,40}', m[k]):
            raise ValueError(f'{k} 不对')
    here = page.now.get(m['字']) if isinstance(m['字'], str) else None
    if not here:
        raise ValueError('没有这个字')
    if not isinstance(m['形'], str) or not re.fullmatch(r'[SX]\d{5}', m['形']):
        raise ValueError('字形编号不对')
    if m['类'] not in ('改', '对'):
        raise ValueError('类 不对')
    for k in ('原', '拆'):
        if not isinstance(m[k], list) or len(m[k]) > 8:
            raise ValueError(f'{k} 不对')
    out = {k: m[k] for k in ('号', '人', '字', '形', '类')}
    out['原'], out['拆'] = [item(x) for x in m['原']], [item(x) for x in m['拆']]
    if len(out['拆']) == 1:
        raise ValueError('至少要两个构件')
    own = m.get('归') or ''
    if not isinstance(own, str) or not re.fullmatch(r'[0-7]{0,200}', own):
        raise ValueError('归 不对')
    if own and (not out['拆'] or max(map(int, own)) >= len(out['拆']) or m['形'] == here[2] and len(own) != here[4]):
        raise ValueError('归 和构件、笔画对不上')
    out['归'] = own
    out['话'], out['名'], out['联'], out['版'] = clean(m.get('话') or '', 500, True), clean(m.get('名') or '', 40), clean(m.get('联') or '', 100), clean(m.get('版') or '', 20)
    return out


# ---------------------------------------------------------------- 箱子
class Box:
    def __init__(self, folder, page):
        self.dir, self.page, self.lock = Path(folder).resolve(), page, threading.RLock()
        self.dir.mkdir(parents=True, exist_ok=True)
        os.chmod(self.dir, 0o700)
        self.mail, self.log = self.dir / '意见.jsonl', self.dir / '处理.jsonl'
        self.key, self.salt = self.secret('钥匙'), self.secret('盐')
        self.all, self.ids, self.by, self.verdict, self.bad, self.sum = [], set(), collections.defaultdict(list), {}, [], (-1, {})
        for m in self.lines(self.mail):
            self.keep(m)
        for d in self.lines(self.log):
            self.verdict[d['字'], tuple(d['拆'])] = d

    def secret(self, name):
        p = self.dir / name
        if not p.exists():
            with os.fdopen(os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
                f.write(secrets.token_urlsafe(24) + '\n')
        return p.read_text(encoding='utf-8').strip()

    def lines(self, path):
        for s in path.read_text(encoding='utf-8').splitlines() if path.exists() else []:
            try:
                m = json.loads(s)
                m['字'], m['拆']
                yield m
            except (ValueError, KeyError, TypeError):      # 半行（写到一半断了电）：跳过，留在文件里
                self.bad += [s] if s.strip() else []

    def append(self, path, m):
        fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, 'r+b') as f:
            end = f.seek(0, 2)
            half = end and (f.seek(end - 1), f.read(1))[1] != b'\n'      # 上次只写了半行：另起一行
            f.write((b'\n' if half else b'') + json.dumps(m, ensure_ascii=False, separators=(',', ':')).encode('utf-8') + b'\n')
            f.flush()
            os.fsync(f.fileno())

    def keep(self, m):
        self.all.append(m)
        self.ids.add(m['号'])
        self.by[m['字']].append(m)

    def add(self, m, source):
        """收下一条。已经有了返回 False。"""
        with self.lock:
            if m['号'] in self.ids:
                return False
            if self.mail.exists() and self.mail.stat().st_size > FULL:
                raise OverflowError
            m = {**m, '时': now(), '源': source}
            self.append(self.mail, m)
            self.keep(m)
            return True

    def views(self, c):
        """这个字上每个人最后一次的意见。只留了话、没改拆法的不算改。"""
        last = {}
        for m in self.by.get(c, ()):
            last[m['人']] = m
        return list(last.values())

    def groups(self, c):
        """同样的拆法归到一起，人多的在前。"""
        g = collections.OrderedDict()
        for m in self.views(c):
            if m['类'] == '改':
                g.setdefault(tuple(m['拆']), []).append(m)
        return sorted(g.items(), key=lambda x: (-len(x[1]), x[1][0]['时']))

    @staticmethod
    def strokes(l):
        """这几个人都把笔画分好了的话，取说法最多的那一种：(字形编号, 每笔归谁)。"""
        n = collections.Counter((m['形'], m['归']) for m in l if m['归'])
        return n.most_common(1)[0][0] if n else ('', '')

    def crowd(self, c):
        """给玩的人看的：只有人数和拆法。构件里有页面上没有的字，先不给别人看，免得有人拿它写标语。"""
        with self.lock:
            parts, own, code, *_ = self.page.now.get(c, ([], '', '', 0))
            out = []
            for k, l in self.groups(c):
                shape, tint = self.strokes(l)
                tint = tint if shape == code else ''
                if list(k) == parts and tint in ('', own) or not all(x in self.page.names for x in k) or self.verdict.get((c, k), {}).get('办') == '不采纳':
                    continue
                out.append({'拆': list(k), '归': tint, '人数': len(l)})
            v = self.views(c)
            return {'人': len(v), '对': sum(m['类'] == '对' for m in v), '改': out[:8]}

    def totals(self):
        with self.lock:
            if self.sum[0] != len(self.all):
                self.sum = len(self.all), {'人': len({m['人'] for m in self.all}), '字': len(self.by), '改': sum(m['类'] == '改' for m in self.all), '对': sum(m['类'] == '对' for m in self.all)}
            return self.sum[1]

    # -------------------------------------------------------- 整理
    def desk(self):
        """管理页要的全部：每个有意见的字，现在怎么拆，大家想怎么改，留了什么话。"""
        with self.lock:
            out, stamp = [], self.page.stamp
            for c in self.by:
                parts, own, code, src, *_ = self.page.now.get(c, ([], '', '', 0))
                v, l, g = self.views(c), [], self.groups(c)
                g += [(k, []) for (x, k), d in self.verdict.items() if x == c and d['办'] == '采纳' and k not in dict(g)]      # 采纳过、提的人后来又改了主意的，也要列出来，好撤回
                for k, ms in g:
                    shape, tint = self.strokes(ms)
                    d = self.verdict.get((c, k))
                    same = list(k) == parts and (shape != code or tint in ('', own))
                    l.append({'拆': list(k), '形': shape, '归': tint, '人数': len(ms), '处数': len({m['源'] for m in ms}), '相同': same, '办': d['办'] if d else '', '等重建': bool(d and d['办'] != '不采纳' and datetime.datetime.fromisoformat(d['时']).timestamp() > stamp),
                              '信': [{x: m.get(x, '') for x in ('号', '时', '话', '名', '联', '人', '源', '归')} for m in ms]})
                out.append({'字': c, '现': parts, '现归': own, '形': code, '人工': src == 1, '来源': src, '人': len(v), '对': sum(m['类'] == '对' for m in v), '改': l, '时': self.by[c][-1]['时']})
            return {'字': out, '总数': self.totals(), '坏行': len(self.bad), '数据': datetime.datetime.fromtimestamp(stamp).astimezone().isoformat(timespec='seconds'), '重建': REBUILD.state()}

    def decide(self, c, parts, what):
        """采纳、不采纳、撤回。采纳就写进 众人校正.txt，撤回就从那里拿掉；重新生成以后页面才变。"""
        with self.lock:
            l = dict(self.groups(c)).get(tuple(parts))
            if what not in ('采纳', '不采纳', '撤回') or l is None and (what == '采纳' or (c, tuple(parts)) not in self.verdict):
                raise ValueError('没有这条意见')
            if what == '采纳':
                shape, tint = self.strokes(l)
                good = tint and shape == self.page.now.get(c, ('', '', ''))[2] and len(set(tint)) == len(parts)
                self.correct(c, f'{c}={" ".join(parts)}' + (f' @{shape}:{tint}' if good else ''))
                for k in list(self.verdict):                # 一个字只能采纳一种
                    if k[0] == c and k[1] != tuple(parts) and self.verdict[k]['办'] == '采纳':
                        self.rule(c, k[1], '撤回')
            elif self.verdict.get((c, tuple(parts)), {}).get('办') == '采纳':
                self.correct(c, None)
            self.rule(c, parts, what)

    def rule(self, c, parts, what):
        d = {'字': c, '拆': list(parts), '办': what, '时': now()}
        self.append(self.log, d)
        self.verdict[c, tuple(parts)] = d

    def correct(self, c, line):
        p = self.page.dir / '众人校正.txt'
        old = p.read_text(encoding='utf-8').splitlines() if p.exists() else []
        rest = [s for s in old if s.startswith('#') or re.split('[=@]', s, maxsplit=1)[0].strip() != c]
        save(p, '\n'.join(rest + ([line] if line else [])) + '\n')

    def forget(self, who):
        """有人要求删掉自己的名字和联系方式：把那台电脑寄来的都抹掉，意见本身留着。"""
        with self.lock:
            n = 0
            for m in self.all:
                if m['人'] == who and (m.get('名') or m.get('联')):
                    m['名'] = m['联'] = ''
                    n += 1
            if n:
                save(self.mail, ''.join(s + '\n' for s in [*(json.dumps(m, ensure_ascii=False, separators=(',', ':')) for m in self.all), *self.bad]))
            return n

    def table(self):
        """导出成表格。单元格以 = + - @ 开头的，前面加一个 '，免得在 Excel 里被当成公式。"""
        f = io.StringIO()
        w = csv.writer(f)
        w.writerow(['时间', '字', '字形', '类', '原来的拆法', '他的拆法', '每笔归谁', '留言', '名字', '联系方式', '哪台电脑', '哪一处', '处理'])
        safe = lambda s: "'" + s if s[:1] in ('=', '+', '-', '@', '\t', '\r') else s
        with self.lock:
            for m in self.all:
                d = self.verdict.get((m['字'], tuple(m['拆'])), {}).get('办', '') if m['类'] == '改' else ''
                w.writerow([safe(str(x)) for x in (m['时'], m['字'], m['形'], m['类'], ' '.join(m['原']), ' '.join(m['拆']) or '（不能再拆）', m['归'], m.get('话', ''), m.get('名', ''), m.get('联', ''), m['人'][:8], m['源'], d)])
        return '\ufeff' + f.getvalue()


# ---------------------------------------------------------------- 重新生成
class Rebuild:
    """采纳以后，依次跑 拆分.py、字形.mjs、写法.mjs、构建.py，页面一刷新就是新的拆法。一次只跑一个。"""

    def __init__(self):
        self.lock, self.on, self.text, self.good, self.at = threading.Lock(), False, [], None, ''

    def state(self):
        return {'在跑': self.on, '成了': self.good, '说': self.text[-12:], '时': self.at}

    def start(self, page):
        with self.lock:
            if self.on:
                return False
            self.on, self.good, self.text, self.at = True, None, [], now()
        threading.Thread(target=self.run, args=(page,), daemon=True).start()
        return True

    def run(self, page):
        good = True
        try:
            for cmd in ([sys.executable, '拆分.py'], ['node', '字形.mjs'], ['node', '写法.mjs'], [sys.executable, '构建.py']):
                self.text.append('— ' + cmd[-1])
                p = subprocess.Popen(cmd, cwd=page.dir, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace')
                for s in p.stdout:
                    self.text.append(s.rstrip()[:200])
                if p.wait():
                    good = False
                    self.text.append(f'{cmd[-1]} 没跑成，后面的没有做。页面还是原来的样子')
                    break
            if good:
                page.fresh()
        except OSError as e:
            good = False
            self.text.append(f'没跑起来：{e}')
        self.good, self.on, self.at = good, False, now()


REBUILD = Rebuild()


class Gate:
    """同一处来得太密就先挡一挡。"""

    def __init__(self, times, seconds):
        self.times, self.seconds, self.seen, self.lock = times, seconds, {}, threading.Lock()

    def ok(self, who):
        t = time.monotonic()
        with self.lock:
            if len(self.seen) > 20000:
                self.seen = {k: q for k, q in self.seen.items() if q[-1] > t - self.seconds}
            q = self.seen.setdefault(who, collections.deque())
            while q and q[0] < t - self.seconds:
                q.popleft()
            if len(q) >= self.times:
                return False
            q.append(t)
            return True


# ---------------------------------------------------------------- 接待
class Desk(BaseHTTPRequestHandler):
    protocol_version, server_version, sys_version, timeout = 'HTTP/1.0', 'yinhe', '', 20      # 一问一答就挂断：开着页面不动的人不占座位

    def log_message(self, *a):                              # 默认会把对方的地址印出来，不要
        pass

    @property
    def path1(self):
        return urllib.parse.unquote(self.path.split('?', 1)[0], errors='replace')

    def source(self):
        ip = self.client_address[0]
        if self.server.proxied:                             # 代理会把真正的来处加在最后
            ip = (self.headers.get('X-Forwarded-For') or ip).split(',')[-1].strip()
        if ':' in ip:
            ip = ':'.join(ip.split(':')[:4])                # IPv6 一家人一个前缀
        return hmac.new(self.server.box.salt.encode(), ip.encode(), hashlib.sha256).hexdigest()[:10]

    def give(self, code, body=b'', kind='application/json; charset=utf-8', **head):
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False)
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        if code not in (204, 304):
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        if self.path1.split('/')[1:2] == ['意见']:          # 页面可能是双击打开的本地文件，也可能放在别处：只有这几个公开的接口许别处来问
            self.send_header('Access-Control-Allow-Origin', '*')
        for k, v in {'Cache-Control': 'no-store', **{k.replace('_', '-'): v for k, v in head.items()}}.items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def body(self, most):
        try:
            n = int(self.headers.get('Content-Length') or -1)
        except ValueError:
            n = -1
        if not 0 <= n <= most:
            self.give(413 if n > most else 411, {'错': '太大了' if n > most else '没说多长'})
            return None
        return self.rfile.read(n)

    def key(self):
        """管理接口要钥匙。只认请求头：别的网站冒不出这个头来，也不会留在网址里。"""
        if not self.server.tries.ok(self.source() + '!') and not self.server.known(self.headers.get('X-Key')):
            self.give(429, {'错': '试得太多了，过几分钟再来'})
            return False
        if not self.server.known(self.headers.get('X-Key')):
            self.give(403, {'错': '钥匙不对'})
            return False
        self.server.tries.seen.pop(self.source() + '!', None)
        return True

    def do_OPTIONS(self):
        if self.path1.split('/')[1:2] != ['意见']:
            return self.give(405)
        more = {'Access_Control_Allow_Private_Network': 'true'} if self.headers.get('Access-Control-Request-Private-Network') else {}
        self.give(204, **{'Access_Control_Allow_Methods': 'GET, POST', 'Access_Control_Allow_Headers': 'Content-Type', 'Access_Control_Max_Age': '86400'}, **more)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        s, p = self.server, self.path1
        if p in s.page.files:
            return self.static(s.page.files[p])
        s.page.fresh()
        if p in ('/管理', '/管理/'):
            return self.static(HERE / '管理.html', Content_Security_Policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        if p == '/管理.js':
            return self.static(HERE / '管理.js')
        if p.startswith('/意见') and not s.asks.ok(self.source()):
            return self.give(429, {'错': '问得太密了，歇一会儿'})
        if p == '/意见':
            c = urllib.parse.parse_qs(self.path.partition('?')[2]).get('字', [''])[0]
            return self.give(200, s.box.crowd(c)) if c in s.page.now else self.give(404, {'错': '没有这个字'})
        if p == '/意见/总数':
            return self.give(200, s.box.totals())
        if p in ('/管理/清单', '/管理/导出', '/管理/重建') and self.key():
            if p == '/管理/清单':
                return self.give(200, s.box.desk())
            if p == '/管理/重建':
                return self.give(200, REBUILD.state())
            return self.give(200, s.box.table(), 'text/csv; charset=utf-8')
        if p not in ('/管理/清单', '/管理/导出', '/管理/重建'):
            self.give(404, {'错': '没有这一页'})

    def static(self, path, **head):
        squeeze = 'gzip' in (self.headers.get('Accept-Encoding') or '')
        try:
            tag, b = self.server.page.read(path, squeeze)
        except OSError:
            return self.give(404, {'错': '没有这一页'})
        head = {'Cache_Control': 'no-cache', 'ETag': tag, 'Vary': 'Accept-Encoding', **({'Content_Encoding': 'gzip'} if squeeze else {}), **head}
        if self.headers.get('If-None-Match') == tag:
            return self.give(304, b'', TYPES[path.suffix], **head)
        self.give(200, b, TYPES[path.suffix], **head)

    def do_POST(self):
        s, p = self.server, self.path1
        if p == '/意见':
            who = self.source()
            b = self.body(MOST)
            if b is None:
                return None
            if not s.posts.ok(who):
                return self.give(429, {'错': '寄得太密了，过几分钟再寄'})
            try:
                m = check(json.loads(b), s.page)
                new = s.box.add(m, who)
            except (ValueError, RecursionError) as e:       # 解不开的 JSON、半个字、不合格，都在这里
                return self.give(400, {'错': str(e)[:80]})
            except OverflowError:
                return self.give(507, {'错': '箱子满了'})
            if new and m['类'] == '改':
                print(f'  {now()[11:16]}　{m["字"]}：{" ".join(m["拆"]) or "不能再拆"}{"　" + m["话"][:40] if m["话"] else ""}{"　—— " + m["名"] if m["名"] else ""}', flush=True)
            return self.give(200 if new else 409, {'好': new})
        if p not in ('/管理/办', '/管理/抹掉', '/管理/重建', '/管理/收'):
            return self.give(404, {'错': '没有这一页'})
        b = self.key() and self.body(4 * 1024 * 1024 if p == '/管理/收' else MOST)      # 先验钥匙，再收正文
        if not isinstance(b, bytes):
            return None
        try:
            if p == '/管理/重建':
                return self.give(200, {'好': REBUILD.start(s.page)})
            if p == '/管理/收':
                return self.give(200, take(s.box, s.page, b.decode('utf-8')))
            m = json.loads(b)
            if p == '/管理/抹掉':
                return self.give(200, {'好': True, '抹掉': s.box.forget(m['人'])})
            s.box.decide(m['字'], m['拆'], m['办'])
            return self.give(200, {'好': True})
        except (ValueError, KeyError, TypeError) as e:
            return self.give(400, {'错': str(e)[:80]})


def take(box, page, text):
    """并进一个 .jsonl 文件（页面上「存成文件」存下来的）。"""
    n = dict.fromkeys(('收下', '已有', '不合格'), 0)
    for s in text.splitlines():
        if s.strip():
            try:
                n['收下' if box.add(check(json.loads(s), page), '文件') else '已有'] += 1
            except (ValueError, RecursionError):
                n['不合格'] += 1
    return n


class Server(ThreadingHTTPServer):
    daemon_threads, allow_reuse_address, request_queue_size = True, True, 128      # 门口能排多少人。默认只有 5 个，几十个人同时寄就会有人被挤掉

    def __init__(self, at, box, page, proxied):
        self.box, self.page, self.proxied = box, page, proxied
        self.posts, self.asks, self.tries, self.seats = Gate(60, 600), Gate(900, 600), Gate(10, 300), threading.BoundedSemaphore(80)
        super().__init__(at, Desk)

    def known(self, key):
        return hmac.compare_digest((key or '').encode('utf-8', 'replace'), self.box.key.encode())

    def process_request(self, request, address):            # 同时接待的有个上限，占着不走的 20 秒后断开
        if not self.seats.acquire(timeout=2):
            return self.shutdown_request(request)
        super().process_request(request, address)

    def process_request_thread(self, request, address):
        try:
            super().process_request_thread(request, address)
        finally:
            self.seats.release()

    def handle_error(self, request, address):
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, address)


def main():
    a = argparse.ArgumentParser(description='汉字银河的意见箱', formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    a.add_argument('--端口', type=int, default=8740)
    a.add_argument('--公开', action='store_true', help='让别的电脑也能连上来；不写就只有本机能开')
    a.add_argument('--经代理', action='store_true', help='前面有 nginx、caddy 之类时用：从 X-Forwarded-For 认来处')
    a.add_argument('--箱子', default=str(HERE / '意见'), help='意见存在哪个文件夹')
    a.add_argument('--页面', default=str(HERE.parent / '汉字银河'), help='汉字银河所在的文件夹')
    a.add_argument('--收', metavar='文件', help='把别人发来的 .jsonl 并进来，然后退出')
    o = a.parse_args()
    page = Page(o.页面)
    box = Box(o.箱子, page)
    if o.收:
        print(take(box, page, Path(o.收).read_text(encoding='utf-8')))
        return
    try:
        s = Server(('0.0.0.0' if o.公开 else '127.0.0.1', o.端口), box, page, o.经代理)
    except OSError as e:
        sys.exit(f'端口 {o.端口} 开不了（{e.strerror}）。意见箱可能已经开着；要换端口就加 --端口 8741，并在 汉字银河/设置.js 里写上新地址')
    t, at = box.totals(), f'http://127.0.0.1:{o.端口}'
    print(f'汉字银河　{at}/\n管理页　　{at}/管理#{box.key}\n意见存在　{box.mail}（已有 {len(box.all)} 条，{t["人"]} 个人）' + (f'\n有 {len(box.bad)} 行读不出来，跳过了' if box.bad else '') + ('\n别的电脑也能连上来了。网上用的话，请放在 https 后面：见 README' if o.公开 else '') + '\n\n新来的意见会印在下面。按 Ctrl+C 关掉。', flush=True)
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        print('\n关了。意见都在文件里。')


if __name__ == '__main__':
    main()
