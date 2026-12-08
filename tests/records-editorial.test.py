import importlib.util
import json
import os
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1] / 'records-preview/work'
sys.path.insert(0, str(ROOT))
def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

select = load('select_content')
photos = load('fetch_photos')

class ReelsEditorial(unittest.TestCase):
    def test_nations_league_without_stats_season_or_matchday(self):
        lg = next(lg for lg in select.LEAGUES if lg['id'] == '9806')
        title, _, season = select.records_title(lg, 'scorers', {'season': '', 'league': 'ا', 'round': 0})
        self.assertIn('دوري الأمم الأوروبية (المستوى الأول)', title)
        self.assertEqual(season, '')
        self.assertNotIn('الجولة', title)

    def test_verified_stats_season_and_assists_title(self):
        title, deck, season = select.records_title({'name': 'الدوري الإنجليزي'}, 'assists', {'season': '2026/2027'})
        self.assertIn('الدوري الإنجليزي', title)
        self.assertIn('التمريرات الحاسمة', deck)
        self.assertNotIn('2026/2027', title)
        self.assertEqual(season, '2026/2027')

    def test_headlines_follow_the_case_without_spoiling_leader_or_number(self):
        lg = {'name':'الدوري الإنجليزي'}
        def title(scores, kind='scorers'):
            return select.records_title(lg, kind, {}, [{'name':'اسم الهداف', 'n':n} for n in scores])[0]
        equal = title([20,20,18]); close = title([20,19,18]); clear = title([20,15,12]); unknown = title([15,20,12]); assists = title([20,20,18], 'assists')
        self.assertRegex(equal, 'تعادل|يتقاسم')
        self.assertNotRegex(close, 'تعادل|يتقاسم')
        self.assertNotEqual(clear, equal)
        self.assertNotRegex(unknown, 'تعادل|يتقاسم')
        self.assertNotEqual(assists, equal)
        for headline in (equal, close, clear, unknown, assists):
            self.assertNotRegex(headline, r'اسم الهداف|[0-9]|يصدم')

    def test_documented_titles_hide_the_fact_and_keep_context(self):
        for topic in select.TOPICS:
            title, deck = select.topic_copy(topic)
            self.assertNotRegex(title, r'[0-9]|يصدم')
            self.assertTrue(deck)
        with self.assertRaises(RuntimeError):
            select.topic_copy({'id':'future','title':'131 هدفًا'})

    def test_automatic_rotation_passes_kind_to_live_builder(self):
        real = select.datetime.date
        class Date(real):
            @classmethod
            def today(cls):
                return next(cls(2026, 12, d) for d in range(1, 4) if cls(2026, 12, d).toordinal() % 3 == 1)
        with tempfile.TemporaryDirectory() as work, patch.object(select, 'HERE', work), patch.object(select.datetime, 'date', Date), patch.dict(os.environ, {'RECORDS_CONTENT_MODE': 'auto'}), patch.object(select, 'build_live', return_value=([{}], {'id': 'assists', 'title': 'تجربة'})) as live:
            select.main()
            live.assert_called_once_with('assists')

    def test_missing_photo_search_name_does_not_drop_a_ranked_player(self):
        with patch.object(select, 'resolve_en', return_value=None):
            cards = select.build_for_league({'name': 'البطولة'}, 'scorers', '', [
                {'player_name':'الهداف الأول', 'team_name':'النادي', 'goals':8},
                {'player_name':'بلا رقم', 'team_name':'النادي', 'goals':None},
            ])
        self.assertEqual([(c['name'], c['n']) for c in cards], [('الهداف الأول','8')])
        self.assertEqual(cards[0]['photoSearch'], '')

    def test_reject_non_football_even_with_name(self):
        self.assertFalse(photos.valid('Teddy Sheringham', 'Teddy Sheringham American football NFL match', 'match'))
        self.assertFalse(photos.valid('stadium', 'American football stadium', 'stadium'))
        self.assertTrue(photos.valid('Teddy Sheringham', 'Teddy Sheringham soccer match', 'match'))

    def test_unsafe_photo_never_downloaded_and_neutral_is_generated(self):
        with tempfile.TemporaryDirectory() as work:
            old=os.getcwd()
            try:
                os.chdir(work)
                Path('cards.json').write_text(json.dumps([{'nameEn':'Teddy Sheringham','photoKind':'match'}]), encoding='utf-8')
                wrong=lambda *args: [('https://example.invalid/nfl.jpg','','test','Teddy Sheringham NFL match')]
                with patch.object(photos, 'PROVIDERS', (wrong,)), patch.object(photos, 'save_image', side_effect=AssertionError('must not download')) as get, patch.dict(os.environ, {'PHOTO_TMP_DIR': work}):
                    photos.main()
                    get.assert_not_called()
                picked=json.loads(Path('cards-live.json').read_text(encoding='utf-8'))[0]
                self.assertTrue(picked['photoFallbackUsed'])
                with photos.Image.open(picked['photo']) as im:
                    self.assertEqual(im.size, (1080,1920))
            finally:
                os.chdir(old)

if __name__ == '__main__': unittest.main()
