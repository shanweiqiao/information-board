"""Checks for daily discovery, source grounding and the bilingual catalog."""
from contextlib import redirect_stdout
from datetime import date, timedelta
from io import StringIO
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import discover_classics as c

TODAY = date(2026, 12, 28)
TEXT = ('Comparing sentence pairs with a large language model is computationally expensive. '
        'The proposed independent query encoder learns to rank answers by semantic relevance. '
        'A single shared pool of candidate embeddings avoids repeated computation across new queries. '
        'Experiments show that on the question answering benchmark the proposed model improves '
        'retrieval accuracy by 9 points above the previous baseline.')
FIELDS = {
    'background': 'Pairwise comparison makes language model retrieval expensive.',
    'work': 'The system trains a separate encoder to represent each query.',
    'contribution': 'Reusing candidate embeddings removes redundant comparisons across questions.',
    'effect': 'Benchmark retrieval accuracy improved by 9 points compared with the baseline.',
}


def row(**kwargs):
    index = {}
    for number, word in enumerate(TEXT.split()):
        index.setdefault(word, []).append(number)
    return dict({
        'id': 'https://openalex.org/W1', 'title': 'Language Models for Semantic Search',
        'doi': 'https://doi.org/10.48550/arXiv.1701.12345',
        'cited_by_count': 2000, 'publication_year': 2018,
        'abstract_inverted_index': index,
        'authorships': [{'author_position': 'first', 'author': {'display_name': 'A. Smith'}}],
    }, **kwargs)


class Discovery(unittest.TestCase):
    def test_provenance_and_filters(self):
        paper = c.candidate(row(), TODAY.year)
        self.assertEqual(paper['abstract'], TEXT)
        self.assertEqual(paper['year'], 2017)
        self.assertEqual(paper['url'], 'https://arxiv.org/abs/1701.12345')
        self.assertEqual(c.source_url('https://doi.org/10.18653/v1/p19-1234'),
                         'https://aclanthology.org/P19-1234/')
        for change in [dict(cited_by_count=1999), dict(authorships=[]), dict(abstract_inverted_index={}),
                       dict(title='Language Models for Medical Diagnosis'), dict(title='A Survey of Language Models'),
                       dict(title='An Overview of Sailing'), dict(doi='https://example.org/paper'),
                       dict(doi='https://doi.org/10.48550/arXiv.2401.12345')]:
            self.assertIsNone(c.candidate(row(**change), TODAY.year), change)

    def test_prioritizes_era_and_skips_duplicate_versions(self):
        other = row(title='Efficient Gradient Descent for Large Models', cited_by_count=9000,
                    doi='https://doi.org/10.48550/arXiv.2001.00001', id='https://openalex.org/W2')
        duplicate = row(title='Language models for semantic search!', id='https://openalex.org/W3',
                        doi='https://doi.org/10.18653/v1/P18-1111')
        fetch = lambda group, day: [other, row(), duplicate]
        items = c.discover({'papers': []}, TODAY, [0], 2, fetch)
        self.assertEqual([p['id'] for p in items], ['W1', 'W2'])
        self.assertFalse(c.discover({'papers': items}, TODAY, [0], 3, fetch))
        self.assertGreater(len({c.search_window(TODAY + timedelta(days=n)) for n in range(20)}), 1)

    def test_rejects_incomplete_unsubstantiated_or_duplicated_fields(self):
        source = c.candidate(row(), TODAY.year)
        self.assertTrue(c.valid_fields(FIELDS, source))
        for bad in [dict(effect=''), dict(work=FIELDS['background']),
                    dict(effect=FIELDS['effect'].replace('9', '99')),
                    dict(effect='This represents a major step towards a bright future.')]:
            self.assertFalse(c.valid_fields({**FIELDS, **bad}, source))
        source['abstract'] = TEXT + ' None significantly outperform the random baseline.'
        self.assertFalse(c.valid_fields({**FIELDS, 'effect': 'None outperform the random baseline.'}, source))
        self.assertTrue(c.valid_fields({**FIELDS, 'effect': 'None significantly outperform the random baseline.'}, source))

    def test_absolute_scores_do_not_turn_into_gains(self):
        source = {'title': 'Training', 'abstract': TEXT + ' The model reached a final score of 3.14% on the dataset.'}
        self.assertTrue(c.valid_fields({**FIELDS, 'effect': 'The final score reached 3.14% on the test dataset.'}, source))
        self.assertFalse(c.valid_fields({**FIELDS, 'effect': 'The final score improved by 3.14% on the test dataset.'}, source))
        source['abstract'] = source['abstract'].replace('baseline', 'system')
        self.assertFalse(c.valid_fields(FIELDS, source))

    def test_bilingual_notes_require_matching_numbers_and_do_not_publish_abstracts(self):
        item = c.candidate(row(), TODAY.year)
        parts = ['逐对比较的代价很高。', '用独立编码器表示问题。', '不同查询复用候选表示。']
        for effect in (None, '准确率提高了 99 个点。', '准确率提高了 9 个点。'):
            with patch.object(c, 'translate_text', side_effect=[*parts, effect]):
                paper = c.translated_item(item, FIELDS, '', 0, TODAY)
            if effect != '准确率提高了 9 个点。':
                self.assertIsNone(paper)
        self.assertNotIn('abstract', paper)
        self.assertTrue(paper['generated'])
        self.assertEqual(paper['zh'], parts[1])
        self.assertEqual(paper['brief']['effect']['zh'], effect)
        snapshot = c.merge({'papers': [], 'checkedAt': '2026-12-25'}, [paper, paper], TODAY)
        self.assertEqual(snapshot['papers'], [paper])
        self.assertEqual(snapshot['lastDiscovery'], paper['addedAt'])
        self.assertEqual(snapshot['checkedAt'], '2026-12-25')

    def test_daily_queue_and_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            catalog = Path(tmp) / 'snapshot.json'
            queue = Path(tmp) / 'queue.json'
            catalog.write_text('{"papers":[]}')
            with (patch.object(c, 'CATALOG', catalog),
                  patch.object(sys, 'argv', ['discover', '--plan', '--queue', str(queue)]),
                  patch.object(c, 'search_window', return_value=(2016, 2018)),
                  patch.object(c, 'discover', side_effect=[[], [row()]]) as discover,
                  redirect_stdout(StringIO()) as out):
                c.main()
                self.assertEqual(len(json.loads(queue.read_text())), 1)
                c.save({'lastDiscovery': c.datetime.now(c.timezone.utc).date().isoformat(), 'papers': []})
                c.main()
                self.assertEqual(discover.call_count, 2)
                self.assertEqual(out.getvalue(), '1\n0\n')
