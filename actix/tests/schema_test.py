"""Executable SQLite schema checks; no Rust toolchain or third-party modules needed."""
import pathlib
import sqlite3
import unittest

class SchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.executescript((pathlib.Path(__file__).parents[1] / 'db.sql').read_text())
    def tearDown(self):
        self.db.close()
    def test_idempotent_bootstrap(self):
        self.db.executescript((pathlib.Path(__file__).parents[1] / 'db.sql').read_text())
        self.assertEqual(self.db.execute('select version from schema_version').fetchone(), (1,))
        self.assertEqual(self.db.execute('pragma foreign_key_check').fetchall(), [])
    def test_order_tables_retained(self):
        names = {r[0] for r in self.db.execute("select name from sqlite_master where type='table'")}
        self.assertTrue({'orders', 'order_items', 'order_status_history'} <= names)
    def test_integer_money_constraints(self):
        self.db.execute("insert into stores(id,owner_id,name,store_code,phone) values('s','u','Store','S','+21612345678')")
        for price in [-1, 0, 1000000000]:
            with self.assertRaises(sqlite3.IntegrityError):
                self.db.execute("insert into products(id,store_id,name,selling_price) values('p','s','Product',?)", (price,))
        self.db.execute("insert into products(id,store_id,name,selling_price) values('p','s','Product',1001)")
        self.assertEqual(self.db.execute('select selling_price from products').fetchone(), (1001,))
    def test_cross_store_foreign_key_is_rejected(self):
        self.db.execute("insert into stores(id,owner_id,name,store_code,phone) values('s','u','Store','S','+21612345678')")
        self.db.execute("insert into products(id,store_id,name,selling_price) values('p','s','Product',1001)")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("insert into stock_batches(id,store_id,product_id,cost_price,initial_quantity,current_quantity) values('b','other','p',500,10,10)")

if __name__ == '__main__':
    unittest.main()
