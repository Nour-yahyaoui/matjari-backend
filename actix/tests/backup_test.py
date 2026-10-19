import importlib.util
import pathlib
import sqlite3
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('backup', pathlib.Path(__file__).parents[1] / 'scripts/backup.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class BackupTests(unittest.TestCase):
    def test_online_snapshot_includes_wal_and_does_not_overwrite(self):
        with tempfile.TemporaryDirectory() as folder:
            source, dest = pathlib.Path(folder) / 'live.sqlite', pathlib.Path(folder) / 'snapshot.sqlite'
            with sqlite3.connect(source) as db:
                db.execute('PRAGMA journal_mode=WAL')
                db.execute('CREATE TABLE example(value INTEGER)')
                db.execute('INSERT INTO example VALUES(12345)')
                db.commit()
                module.backup(source, dest)
                with sqlite3.connect(dest) as restored:
                    self.assertEqual(restored.execute('SELECT value FROM example').fetchone(), (12345,))
                self.assertEqual(dest.stat().st_mode & 0o777, 0o600)
                with self.assertRaises(ValueError):
                    module.backup(source, dest)
                with self.assertRaises(ValueError):
                    module.backup(source, source)
