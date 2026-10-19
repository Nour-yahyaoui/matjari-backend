import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location(
    'check_docs', pathlib.Path(__file__).parents[1] / 'scripts/check_docs.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class DocumentationTests(unittest.TestCase):
    def test_documentation_links_and_example_syntax(self):
        errors, files, examples, _ = module.validate()
        self.assertGreater(files, 0)
        self.assertGreater(examples, 0)
        self.assertEqual(errors, [], '\n'.join(errors))
