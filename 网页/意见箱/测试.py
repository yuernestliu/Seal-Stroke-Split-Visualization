"""意见箱的自查：python 网页/意见箱/测试.py　　几秒钟，只用标准库。

在临时文件夹里搭一个只有四个字的小银河和一个空箱子，开起来，把该收的、不该收的都寄一遍。
不碰正式的「意见」文件夹，也不碰真的 数据.js。改了 后台.py 就跑一次。
"""
import http.client
import json
import os
import socket
import sys
import tempfile
import threading
import time
import urllib.parse
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import 后台  # noqa: E402

不过 = []


def 看(name, ok, more=''):
    print(('  ✓ ' if ok else '  ✗ ') + name + ('' if ok else f'　　{more}'))
    if not ok:
        不过.append(name)


def 小银河(d):
    row = lambda c, parts, own, code, src, to='': [c, 1, 1, '', 0, 0, 1, 0, parts, own, 0, '', '', 0, code, src, 0, to]
    d.mkdir(parents=True)
    (d / 'index.html').write_text('<link href="页面.css"><script src="数据.js"></script><script src="https://x.y/z.js"></script><script src="../后台.py"></script>', encoding='utf-8')
    (d / '页面.css').write_text('b{}' * 400, encoding='utf-8')
    (d / '数据.js').write_text('window.U = ' + json.dumps({'chars': [row('木', [], '', 'S00001', 4, '#$%&'), row('目', [], '', 'S00002', 4, '#$'), row('相', [1, 0], '110000', 'S00003', 4), row('湘', ['*水邊', 2], '0001', 'S00004', 1), row('林', [0, 0], '01', 'S00005', 4, '#$$#')]}, ensure_ascii=False) + ';\n', encoding='utf-8')
    (d / '拆分.py').write_text('秘密', encoding='utf-8')
    (d / '众人校正.txt').write_text('# 说明一\n# 说明二\n木=別 人\n', encoding='utf-8')


def main():
    T = Path(tempfile.mkdtemp(prefix='意见箱测试-'))
    小银河(T / '页')
    page = 后台.Page(T / '页')
    box = 后台.Box(T / '箱', page)
    后台.Desk.timeout = 1.5                                  # 正式用是 20 秒，测试等不了那么久
    sys.stdout.flush()
    s = 后台.Server(('127.0.0.1', 0), box, page, True)
    s.posts = 后台.Gate(10 ** 6, 600)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    port = s.server_address[1]
    后台.print = lambda *a, **k: None

    def ask(method, path, body=None, ip='9.9.9.9', key=None, **head):
        c = http.client.HTTPConnection('127.0.0.1', port, timeout=20)
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode('utf-8', 'surrogatepass')
        h = {'X-Forwarded-For': ip, **({'X-Key': key} if key else {}), **{k.replace('_', '-'): v for k, v in head.items()}}
        c.request(method, urllib.parse.quote(path, safe='/?=&%.'), body, h)
        r = c.getresponse()
        b = r.read()
        c.close()
        try:
            j = json.loads(b)
        except ValueError:
            j = None
        return r.status, j, b, r.headers

    def raw(data, wait=4):
        c = socket.create_connection(('127.0.0.1', port), timeout=wait)
        c.sendall(data)
        out = b''
        try:
            while (x := c.recv(4096)):
                out += x
        except (TimeoutError, ConnectionError):
            pass
        c.close()
        return out

    def 信(**k):
        return {'号': str(uuid.uuid4()), '人': str(uuid.uuid4()), '字': '相', '形': 'S00003', '类': '改', '原': ['目', '木'], '拆': ['木', '目'], '归': '001111', '话': '', '名': '', '联': '', '版': '2026-12-30', **k}

    print('收意见')
    a = 信(话='木在左边', 名='甲某', 联='wx-secret-1')
    看('收下一条', ask('POST', '/意见', a)[0] == 200)
    看('同一个号再寄，不重收', ask('POST', '/意见', a)[0] == 409 and len(box.all) == 1)
    b = 信(人=a['人'], 拆=['目', '木'], 归='110000')
    ask('POST', '/意见', b)
    看('同一个人改了主意，只算最后一次', ask('GET', '/意见?字=相')[1] == {'人': 1, '对': 0, '改': []}, ask('GET', '/意见?字=相')[1])
    for _ in range(3):
        ask('POST', '/意见', 信(联='mail-secret-2'))
    ask('POST', '/意见', 信(拆=['木', '目'], 归='011111'))
    ask('POST', '/意见', 信(类='对', 拆=['目', '木'], 归='110000'))
    r = ask('GET', '/意见?字=相')
    看('同样的说法归在一起，笔画取多数', r[1] == {'人': 6, '对': 1, '改': [{'拆': ['木', '目'], '归': '001111', '人数': 4}]}, r[1])
    看('公开的接口不露名字、联系方式、留言', not any(x.encode() in r[2] for x in ('甲某', 'secret', '左边', a['人'])))
    ask('POST', '/意见', 信(拆=['木', '某某公司'], 归=''))
    看('页面上没有的构件先不给别人看', len(ask('GET', '/意见?字=相')[1]['改']) == 1 and len(box.groups('相')) == 3)
    看('不能再拆', ask('POST', '/意见', 信(拆=[], 归=''))[0] == 200)
    看('总数', ask('GET', '/意见/总数')[1] == {'人': 8, '字': 1, '改': 8, '对': 1}, ask('GET', '/意见/总数')[1])
    林 = {'字': '林', '形': 'S00005', '原': ['木', '木'], '拆': ['木', '目']}
    看('一笔由好几段拼成的，按段来收', page.now['林'][1] == '0110' and ask('POST', '/意见', 信(**林, 归='1001'))[0] == 200 and ask('POST', '/意见', 信(**林, 归='10'))[0] == 400, page.now['林'])
    独 = {'字': '木', '形': 'S00001', '原': [], '拆': ['目', '目']}
    看('原来不能拆的字，也能说它该怎么拆', ask('POST', '/意见', 信(**独, 归='0011'))[0] == 200 and ask('POST', '/意见', 信(**独, 归='001'))[0] == 400)
    看('没有的字', ask('GET', '/意见?字=猫')[0] == 404 and ask('GET', '/意见')[0] == 404)

    print('不该收的')
    n = len(box.all)
    坏 = {'缺项': {'字': '相'}, '不是一条': [1, 2], '号不对': 信(号='1; rm -rf'), '没有这个字': 信(字='猫'), '字是列表': 信(字=['相']), '字形编号': 信(形='../../x'), '类': 信(类='删'), '只有一个构件': 信(拆=['木'], 归=''), '九个构件': 信(拆=['木'] * 9, 归=''),
         '构件里有等号': 信(拆=['木', '目=人'], 归=''), '构件里有换行': 信(拆=['木', '目\n相=人 人'], 归=''), '构件里有 @': 信(拆=['木', '目@S1:0'], 归=''), '构件里有空格': 信(拆=['木', '目 人'], 归=''), '构件是空的': 信(拆=['木', ''], 归=''), '构件是网页代码': 信(拆=['木', '<img>'], 归=''),
         '归太短': 信(归='0011'), '归超出构件': 信(归='001112'), '归不是数字': 信(归='00a111'), '留言太长': 信(话='长' * 501), '名字太长': 信(名='长' * 41), '留言是数字': 信(话=12), '半个字': 信(话='\ud800')}
    for k, m in 坏.items():
        x = ask('POST', '/意见', m)[0]
        看(k, x == 400, x)
    看('不是 JSON', ask('POST', '/意见', b'{"a":')[0] == 400 and ask('POST', '/意见', b'\xff\xfe')[0] == 400 and ask('POST', '/意见', b'')[0] == 400)
    看('套了几千层', ask('POST', '/意见', b'[' * 7000)[0] == 400)
    看('太大', ask('POST', '/意见', b'x' * 9000)[0] == 413)
    看('说自己有一个 G，其实不寄', b' 413 ' in raw(b'POST /%E6%84%8F%E8%A7%81 HTTP/1.1\r\nContent-Length: 1000000000\r\n\r\n'))
    看('没说多长、负数、不是数字', all(b' 411 ' in raw(b'POST /%E6%84%8F%E8%A7%81 HTTP/1.1\r\n' + x + b'\r\n') for x in (b'', b'Content-Length: -5\r\n', b'Content-Length: x\r\n')))
    看('一条都没混进去', len(box.all) == n, len(box.all) - n)
    m = 信(话='第一行\n第二行\x1b[31m\u202e反\x00', 名='乙\n某')
    ask('POST', '/意见', m)
    看('控制符去掉，留言的换行留着，名字里的变空格', box.all[-1]['话'] == '第一行\n第二行[31m反' and box.all[-1]['名'] == '乙 某', box.all[-1])

    print('拿不到的')
    for p in ('/../后台.py', '/%2e%2e/后台.py', '/..%2f后台.py', '/拆分.py', '/众人校正.txt', '/意见/钥匙', '/箱/钥匙', '/意见/意见.jsonl', '//etc/passwd', '/etc/passwd', '/index.html/..', '/数据.js%00.html', '/后台.py', '/测试.py', '/管理.html'):
        x = ask('GET', p)[0]
        看(p, x == 404, x)
    看('白名单里只有页面写到的', sorted(page.files) == ['/', '/index.html', '/数据.js', '/页面.css'], sorted(page.files))
    r = ask('GET', '/数据.js', Accept_Encoding='gzip')
    import gzip
    看('压缩着发，解开和原来一样', gzip.decompress(r[2]) == (T / '页/数据.js').read_bytes())
    看('没变过就不重发', ask('GET', '/数据.js', Accept_Encoding='gzip', If_None_Match=r[3]['ETag'])[0] == 304)
    看('只问不取', ask('HEAD', '/')[0] == 200 and ask('HEAD', '/')[2] == b'')

    print('钥匙')
    for p, k in (('/管理/清单', 'GET'), ('/管理/导出', 'GET'), ('/管理/重建', 'GET'), ('/管理/办', 'POST'), ('/管理/抹掉', 'POST'), ('/管理/重建', 'POST'), ('/管理/收', 'POST')):
        看(f'{k} {p}', ask(k, p, None if k == 'GET' else {}, ip=f'1.1.1.{len(p)}{len(k)}')[0] == 403 and ask(k, p, None if k == 'GET' else {}, key='瞎猜'.encode().decode('latin-1'), ip=f'1.1.2.{len(p)}{len(k)}')[0] == 403)
    codes = [ask('GET', '/管理/清单', key='x' * k, ip='6.6.6.6')[0] for k in range(1, 14)]
    看('试得太多就挡住', codes[0] == 403 and codes[-1] == 429, codes)
    看('钥匙对的不受影响', ask('GET', '/管理/清单', key=box.key, ip='6.6.6.6')[0] == 200)
    看('管理接口不许别的网站来问', 'Access-Control-Allow-Origin' not in ask('GET', '/管理/清单', key=box.key)[3] and ask('OPTIONS', '/管理/清单')[0] == 405)
    r = ask('OPTIONS', '/意见', Access_Control_Request_Private_Network='true')
    看('公开接口许本地文件来问', r[0] == 204 and r[3]['Access-Control-Allow-Origin'] == '*' and r[3]['Access-Control-Allow-Private-Network'] == 'true')
    看('管理页只许用自己的脚本', "script-src 'self'" in ask('GET', '/管理')[3].get('Content-Security-Policy', ''))
    看('文件只有自己能读', [oct((T / '箱' / f).stat().st_mode & 0o777) for f in ('', '钥匙', '盐', '意见.jsonl')] == ['0o700', '0o600', '0o600', '0o600'])
    看('不留来处的网址', b'9.9.9.9' not in (T / '箱/意见.jsonl').read_bytes())

    print('整理')
    K, txt = {'key': box.key}, T / '页/众人校正.txt'
    办 = lambda parts, what, c='相': ask('POST', '/管理/办', {'字': c, '拆': parts, '办': what}, **K)[0]
    d = ask('GET', '/管理/清单', **K)[1]
    top = d['字'][0]['改'][0]
    看('人多的排在前面，带着留言和联系方式', top['拆'] == ['木', '目'] and top['人数'] == 5 and any(x['联'] == 'mail-secret-2' for x in top['信']), top)
    看('采纳', 办(['木', '目'], '采纳') == 200 and txt.read_text(encoding='utf-8') == '# 说明一\n# 说明二\n木=別 人\n相=木 目 @S00003:001111\n', txt.read_text(encoding='utf-8'))
    看('改采纳另一种，前一种自动撤下', 办([], '采纳') == 200 and txt.read_text(encoding='utf-8').endswith('木=別 人\n相=\n') and box.verdict['相', ('木', '目')]['办'] == '撤回', txt.read_text(encoding='utf-8'))
    看('撤回', 办([], '撤回') == 200 and txt.read_text(encoding='utf-8') == '# 说明一\n# 说明二\n木=別 人\n')
    看('不采纳的不再给别人看', 办(['木', '目'], '不采纳') == 200 and ask('GET', '/意见?字=相')[1]['改'] == [{'拆': [], '归': '', '人数': 1}], ask('GET', '/意见?字=相')[1])
    看('没有的意见不能采纳', 办(['人', '人'], '采纳') == 400 and 办(['木', '目'], '删库') == 400 and 办(['木', '目'], '采纳', '猫') == 400)
    ask('POST', '/意见', 信(话='=HYPERLINK("http://x","点我")', 名='+1', 联='@SUM(1)'))
    r = ask('GET', '/管理/导出', **K)[2].decode('utf-8-sig')
    看('导出的表格里没有公式', "\"'=HYPERLINK" in r and ",'+1,'@SUM(1)," in r and ',=' not in r, r[-200:])
    r = ask('POST', '/管理/抹掉', {'人': a['人']}, **K)[1]
    看('抹掉名字和联系方式，意见还在', r['抹掉'] == 1 and '甲某' not in (T / '箱/意见.jsonl').read_text(encoding='utf-8') and 'wx-secret-1' not in (T / '箱/意见.jsonl').read_text(encoding='utf-8') and '木在左边' in (T / '箱/意见.jsonl').read_text(encoding='utf-8'))
    x = 信()
    f = '\n'.join(json.dumps(m, ensure_ascii=False) for m in (x, x, a, {'字': '相'})) + '\n不是\n'
    看('并进别人发来的文件', ask('POST', '/管理/收', f.encode(), **K)[1] == {'收下': 1, '已有': 2, '不合格': 2})

    print('一起来')
    n, one, out = len(box.all), 信(), []
    L = [threading.Thread(target=lambda m=m: out.append(ask('POST', '/意见', m, ip=str(uuid.uuid4()))[0])) for m in [one] * 20 + [信() for _ in range(40)]]
    [t.start() for t in L]
    [t.join() for t in L]
    看('六十个人同时寄，一条不丢、一条不重', sorted(out) == [200] * 41 + [409] * 19 and len(box.all) == n + 41 and len((T / '箱/意见.jsonl').read_text(encoding='utf-8').splitlines()) == n + 41, (len(out), len(box.all) - n))
    idle = [socket.create_connection(('127.0.0.1', port)) for _ in range(90)]
    t = time.time()
    x = ask('GET', '/意见/总数')[0]
    看('九十个连上不说话的，过一会儿就请出去，别人还能进来', x == 200 and time.time() - t < 8, (x, time.time() - t))
    [c.close() for c in idle]
    s.posts = 后台.Gate(3, 600)
    codes = [ask('POST', '/意见', 信(), ip='7.7.7.7')[0] for _ in range(5)]
    看('同一处寄得太密先挡住，别处照常', codes == [200, 200, 200, 429, 429] and ask('POST', '/意见', 信(), ip='7.7.7.8')[0] == 200, codes)

    print('断电以后')
    with open(T / '箱/意见.jsonl', 'ab') as f:
        f.write('{"号":"写到一半'.encode())
    again = 后台.Box(T / '箱', page)
    看('重新打开，意见和处理都还在，半行跳过', len(again.all) == len(box.all) and again.verdict == box.verdict and len(again.bad) == 1 and again.key == box.key)
    again.add(后台.check(信(), page), '测')
    third = 后台.Box(T / '箱', page)
    看('半行后面再收，另起一行', len(third.all) == len(again.all) and len(third.bad) == 1)
    third.forget(third.all[5]['人'])
    看('改写文件时，读不懂的那行也留着', len(后台.Box(T / '箱', page).bad) == 1 and oct((T / '箱/意见.jsonl').stat().st_mode & 0o777) == '0o600')
    old, 后台.FULL = 后台.FULL, 10
    看('箱子满了就不再收', ask('POST', '/意见', 信(), ip='5.5.5.5')[0] == 507)
    后台.FULL = old
    os.utime(T / '页/数据.js', (1, 1))
    (T / '页/数据.js').write_text('window.U = {"chars": [["木",1', encoding='utf-8')
    看('数据.js 写到一半时，先用旧的', ask('GET', '/意见?字=相')[0] == 200)

    s.shutdown()
    import shutil
    shutil.rmtree(T)
    print(f'\n{"全部通过" if not 不过 else "没通过：" + "、".join(不过)}')
    sys.exit(bool(不过))


if __name__ == '__main__':
    main()
