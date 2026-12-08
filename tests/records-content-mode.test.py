import importlib.util
import json
import os
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

file = Path(__file__).resolve().parents[1] / 'records-preview/work/select_content.py'
sys.path.insert(0, str(file.parent))
spec = importlib.util.spec_from_file_location('records_content', file)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class RecordsContentMode(unittest.TestCase):
    def test_manual_live_kind_is_passed_through(self):
        with patch.object(module, 'build_live', side_effect=lambda kind: ([{}], {'id': kind})):
            for mode in ('scorers', 'assists'):
                self.assertEqual(module.resolve_manual_content(mode)[1]['id'], mode)

    def test_documented_topic_writes_separate_section(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, {'RECORDS_CONTENT_MODE': 'documented_topic'}), patch.object(module, 'HERE', d), patch.object(module, 'build_live', side_effect=AssertionError('must not fetch live data')):
            module.main()
            self.assertEqual(json.loads((Path(d) / 'section.json').read_text())['kind'], 'topic')

    def test_manual_failure_does_not_substitute_another_video(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, {'RECORDS_CONTENT_MODE': 'assists'}), patch.object(module, 'HERE', d), patch.object(module, 'build_live', side_effect=RuntimeError('no result')):
            with self.assertRaisesRegex(SystemExit, 'no other content substituted'):
                module.main()
            self.assertFalse((Path(d) / 'section.json').exists())

    def test_invalid_mode_is_not_auto(self):
        with self.assertRaisesRegex(ValueError, 'Unknown Records'):
            module.resolve_manual_content('stadiums')


if __name__ == '__main__':
    unittest.main()
