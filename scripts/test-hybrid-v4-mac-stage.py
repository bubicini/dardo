import importlib.util, io, pathlib, tarfile, tempfile, unittest
spec=importlib.util.spec_from_file_location('stage',pathlib.Path(__file__).with_name('hybrid-v4-mac-stage.py')); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
def archive(entries):
    f=io.BytesIO()
    with tarfile.open(fileobj=f,mode='w:gz') as t:
        for name, kind in entries:
            info=tarfile.TarInfo(name)
            if kind=='link':
                info.type=tarfile.SYMTYPE; info.linkname='/tmp/secret'; t.addfile(info)
            else:
                info.size=1;t.addfile(info,io.BytesIO(b'x'))
    f.seek(0);return f
class Stage(unittest.TestCase):
    def run_stage(self, entries):
        with tempfile.TemporaryDirectory() as d:
            dest=pathlib.Path(d)
            count=m.stage(archive(entries),dest)
            self.assertFalse((dest/'.dardo-custody/admin.json').exists())
            self.assertEqual((dest/'helius.sqlite').stat().st_mode&0o777,0o600)
            return count
    def test_scope(self): self.assertEqual(self.run_stage([(x,'file') for x in m.REQUIRED]+[('.dardo-custody/admin.json','file')]),len(m.REQUIRED))
    def test_traversal(self):
        with self.assertRaises(ValueError): self.run_stage([(x,'file') for x in m.REQUIRED]+[('../outside','file')])
    def test_link(self):
        with self.assertRaises(ValueError): self.run_stage([(x,'link' if x=='helius.sqlite' else 'file') for x in m.REQUIRED])
    def test_missing(self):
        with self.assertRaises(ValueError): self.run_stage([(x,'file') for x in m.REQUIRED if x!='helius.sqlite'])
    def test_duplicate(self):
        with self.assertRaises(ValueError): self.run_stage([(x,'file') for x in m.REQUIRED]+[('helius.sqlite','file')])
    def test_sidecar(self):
        with self.assertRaises(ValueError): self.run_stage([(x,'file') for x in m.REQUIRED]+[(m.PREFIX+'oracle.sqlite-wal','file')])
if __name__=='__main__':unittest.main()
