import importlib.util, io, json, pathlib, tarfile, unittest
spec = importlib.util.spec_from_file_location('material', pathlib.Path(__file__).with_name('v4-governance-material.py'))
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
valid = json.dumps(list(range(64))).encode()
paths = list(m.KEYS)
def make(rows):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode='w:gz') as tar:
        for name, data in rows:
            member = tarfile.TarInfo(name)
            if data is None:
                member.type = tarfile.SYMTYPE; member.linkname = '/tmp/test'; tar.addfile(member)
            else:
                member.size = len(data); tar.addfile(member, io.BytesIO(data))
    out.seek(0); return out
class TestMaterial(unittest.TestCase):
    def test_only_two(self):
        result=json.loads(m.read_material(make([(x,valid) for x in paths]+[('.dardo-custody/other-keypair.json',b'ignored')])));self.assertEqual(set(result),{'admin','risk'})
    def test_missing(self):
        with self.assertRaises(ValueError):m.read_material(make([(paths[0],valid)]))
    def test_duplicate(self):
        with self.assertRaises(ValueError):m.read_material(make([(x,valid) for x in paths]+[(paths[0],valid)]))
    def test_link(self):
        with self.assertRaises(ValueError):m.read_material(make([(paths[0],None),(paths[1],valid)]))
    def test_invalid(self):
        with self.assertRaises(ValueError):m.read_material(make([(paths[0],b'[true]'),(paths[1],valid)]))
    def test_traversal(self):
        with self.assertRaises(ValueError):m.read_material(make([(x,valid) for x in paths]+[('../x',b'x')]))
if __name__=='__main__':unittest.main()
