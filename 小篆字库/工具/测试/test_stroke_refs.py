"""检查旧笔段参考与字库之间的对应。"""
import csv
import json
import unittest
import zipfile
from pathlib import Path


class ReferenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[2]
        cls.refs = json.loads((root/'2-字形/笔段核对.json').read_text(encoding='utf8'))
        with (root/'0-字库-[冻结]/目录.csv').open(encoding='utf8') as f:
            cls.catalog = {r['glyph']: r for r in csv.DictReader(f)}
        cls.std = zipfile.ZipFile(root/'2-字形/标准字库.zip')
        cls.addClassCleanup(cls.std.close)

    def test_unique_glyph_and_stroke_ids(self):
        self.assertEqual({r['id'] for r in self.refs.values()}, set(range(1, 501)))
        for g, r in self.refs.items():
            meta = json.loads(self.std.read(str(r['id'])+'/字形.json'))
            self.assertEqual(meta['sourceGlyphId'], g)
            self.assertEqual(r['char'], self.catalog[g]['char'])
            self.assertEqual([r['width'], r['height']], [int(self.catalog[g][k]) for k in ('width', 'height')])
            self.assertEqual([s['sid'] for s in r['strokes']], meta['processing']['split']['displayOrder'])
            for s in r['strokes']:
                self.assertTrue(s['lines'])
                self.assertEqual('template' in s, r['id'] <= 100)
                self.assertEqual(bool(s.get('template')), 'gap' in s)

    def test_non_contiguous_label_ids(self):
        strokes = self.refs['S25222']['strokes']
        self.assertEqual(next(s['label'] for s in strokes if s['sid']=='S10'), 11)

    def test_usable_paths(self):
        for g, r in self.refs.items():
            if not r['issues']:
                self.assertGreaterEqual(r['cover'], .97, g)
                self.assertLessEqual(r['far'], 5, g)
                for s in r['strokes']:
                    self.assertTrue(all(len(set(map(tuple, line))) > 1 for line in s['lines']), g)
