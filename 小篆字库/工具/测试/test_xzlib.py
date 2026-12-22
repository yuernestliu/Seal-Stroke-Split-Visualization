"""xzlib 的基本约定测试。运行：python -m unittest discover -s 工具/测试"""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import xzlib as X  # noqa: E402

SKEL = {  # 一个 20×40 的假字：左边一竖，右边一横一竖
    'glyphId': 'T', 'char': '测', 'w': 20, 'h': 40, 'sw': 2.0,
    'nodes': [], 'edges': [[0, 1, [[4, 2], [4, 38]]], [2, 3, [[10, 10], [18, 10]]], [4, 5, [[14, 10], [14, 30]]]],
}


class Placement(unittest.TestCase):
    def test_unit_box_corners(self):
        p = {'anchorX': 0.1, 'anchorY': 0.2, 'scaleX': 0.5, 'scaleY': 0.25}
        self.assertEqual(X.place_point(0, 0, p, 100, 200), (10, 160))     # 左下角：Y 向上，屏幕上在下方
        self.assertEqual(X.place_point(1, 1, p, 100, 200), (60, 110))

    def test_negative_scale_mirrors(self):
        p = {'anchorX': 0.6, 'anchorY': 0.0, 'scaleX': -0.5, 'scaleY': 1.0}
        x0, _ = X.place_point(0, 0.5, p, 100, 100)
        x1, _ = X.place_point(1, 0.5, p, 100, 100)
        self.assertEqual((x0, x1), (60, 10))                               # 左右翻转：u=0 落在右边

    def test_rotation_180_equals_double_flip(self):
        a = {'anchorX': 0.7, 'anchorY': 0.9, 'scaleX': 0.5, 'scaleY': 0.6, 'rotationDeg': 180}
        b = {'anchorX': 0.7, 'anchorY': 0.9, 'scaleX': -0.5, 'scaleY': -0.6}
        for u, v in [(0, 0), (1, 0), (0.3, 0.8)]:
            pa, pb = X.place_point(u, v, a, 50, 80), X.place_point(u, v, b, 50, 80)
            self.assertAlmostEqual(pa[0], pb[0], places=9)
            self.assertAlmostEqual(pa[1], pb[1], places=9)


class Extraction(unittest.TestCase):
    def test_form_fills_unit_box_and_places_back(self):
        f = X.extract_form(SKEL, [1, 2])
        vals = [v for c in f['commands'] for v in c[1:]]
        self.assertGreaterEqual(min(vals), 0)
        self.assertLessEqual(max(vals), 1)
        self.assertEqual(f['source'], {'glyph': 'T', 'edges': [1, 2]})
        # 用同一组边的外框放回去，端点应回到原处
        p = X.box_placement(SKEL, [1, 2])
        ends = [X.place_point(c[-2], c[-1], p, 20, 40) for c in f['commands']]
        for want in [(18, 10), (14, 30)]:
            self.assertTrue(any(abs(e[0] - want[0]) < 0.05 and abs(e[1] - want[1]) < 0.05 for e in ends), (want, ends))

    def test_fit_is_good_when_composition_reproduces_glyph(self):
        f = X.extract_form(SKEL, [0, 1, 2])
        forms = {'测-1': ('测', {'id': '测-1', **f})}
        rec = {'canvas': [20, 40], 'parts': [{'form': '测-1', **X.box_placement(SKEL, [0, 1, 2])}]}
        fit = X.fit_score(rec, forms, SKEL)
        self.assertLess(fit['dev'], 0.1)
        self.assertGreater(fit['cover'], 0.99)


class Checks(unittest.TestCase):
    CAT = {'T': {'char': '测', 'width': '20', 'height': '40'}}

    def good(self):
        return {'glyph': 'T', 'char': '测', 'canvas': [20, 40], 'status': 'draft', 'owner': '甲', 'reviewer': '', 'note': '',
                'parts': [{'component': '测', 'form': '测-1', 'anchorX': 0, 'anchorY': 0, 'scaleX': 1, 'scaleY': 1,
                           'origin': 'manual'}]}

    def forms(self):
        return {'测-1': ('测', {'id': '测-1'})}

    def test_good_record_passes(self):
        E, _ = X.check_chaizi('T', self.good(), self.CAT, self.forms())
        self.assertEqual(E, [])

    def test_errors_are_caught(self):
        cases = [
            ('status', 'reviewed'),            # 已复核要有复核人
            ('canvas', [21, 40]),               # 与原图尺寸不一致
            ('char', '别'),                     # 与目录不一致
        ]
        for k, v in cases:
            r = self.good()
            r[k] = v
            E, _ = X.check_chaizi('T', r, self.CAT, self.forms())
            self.assertTrue(E, (k, v))
        r = self.good()
        r['parts'][0]['form'] = '别-1'
        self.assertTrue(X.check_chaizi('T', r, self.CAT, self.forms())[0])
        r = self.good()
        del r['parts'][0]['scaleY']
        self.assertTrue(X.check_chaizi('T', r, self.CAT, self.forms())[0])

    def test_component_needs_one_standard(self):
        f = X.extract_form(SKEL, [0])
        c = {'component': '测', 'kind': 'basic', 'forms': [
            {'id': '测-1', 'standard': True, 'status': 'auto', **f},
            {'id': '测-2', 'standard': True, 'status': 'auto', **f}]}
        self.assertTrue(X.check_component('测', c)[0])
        c['forms'][1]['standard'] = False
        self.assertEqual(X.check_component('测', c)[0], [])


class Format(unittest.TestCase):
    def test_dumps_roundtrip(self):
        obj = {'a': [1, 2.5, 'x'], 'b': {'c': [['M', 0.1, 0.2]] * 40}, 'd': '中文'}
        self.assertEqual(json.loads(X.dumps(obj)), obj)


class Codes(unittest.TestCase):
    def test_glyph_code(self):
        self.assertEqual(X.glyph_code('13118_松_Z_說文‧木部'), 'S13118')
        self.assertEqual(X.glyph_code('07008_侠_Z_小篆'), 'X07008')
        self.assertEqual(X.glyph_code('07008_侠_Z_說文‧人部'), 'S07008')
        with self.assertRaises(ValueError):
            X.glyph_code('松.png')

    def test_comp_code_roundtrip(self):
        for name in ['木', '𠔁', '㞣', '其余']:
            self.assertEqual(X.comp_name(X.comp_code(name)), name)
        self.assertEqual(X.comp_code('木'), 'U+6728')
        self.assertEqual(X.comp_code('𠔁'), 'U+20501')
        self.assertEqual(X.comp_path('木').name, 'U+6728.json')


class RealData(unittest.TestCase):
    """仓库里的数据：每个拆字都能合成、所有写法都在单位框内。"""

    @classmethod
    def setUpClass(cls):
        cls.comps = X.load_components()
        cls.forms = X.form_index(cls.comps)

    def test_images_and_refs_read_from_zip(self):
        if not X.F_IMG.exists():
            self.skipTest('没有原图 zip')
        png = X.read_image('S13118')
        self.assertEqual(png[:8], b'\x89PNG\r\n\x1a\n')
        self.assertEqual(X.read_ref('0-字库/原始字形.zip/S13118.png'), png)

    def test_seed_example(self):
        p = X.chai_path('S13118')
        if not p.exists():
            self.skipTest('没有 松 的拆字记录')
        r = X.load_json(p)
        placed = X.compose(r, self.forms)
        self.assertEqual([q['component'] for q, _ in placed], ['木', '公'])


if __name__ == '__main__':
    unittest.main()
