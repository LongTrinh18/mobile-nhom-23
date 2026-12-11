from itertools import combinations
from pathlib import Path
import random
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from build_rules import Supabase, evaluate, mine_rules, read_csv, recommend
from demo_transactions import generate


class AprioriTests(unittest.TestCase):
    def test_exact_metrics_and_duplicate_variants_count_once(self):
        rules = mine_rules([["a", "a", "b"], ["a", "b"], ["a"], ["c"], ["c"]])
        ab = next(rule for rule in rules if rule["antecedent_ids"] == ["a"])
        self.assertEqual(ab["consequent_ids"], ["b"])
        self.assertAlmostEqual(ab["support"], 2 / 5)
        self.assertAlmostEqual(ab["confidence"], 2 / 3)
        self.assertAlmostEqual(ab["lift"], 5 / 3)
        self.assertEqual(len(rules), 2)

    def test_apriori_matches_brute_force_on_small_random_baskets(self):
        rng = random.Random(42)
        for _ in range(20):
            data = [{item for item in "abcde" if rng.random() < 0.5} for _ in range(12)]
            data = [basket for basket in data if basket]
            expected = {}
            for size in (2, 3):
                for itemset in combinations("abcde", size):
                    count = sum(set(itemset) <= basket for basket in data)
                    if count < max(2, len(data) * 0.1):
                        continue
                    for consequent in itemset:
                        antecedent = tuple(item for item in itemset if item != consequent)
                        confidence = count / sum(set(antecedent) <= basket for basket in data)
                        lift = confidence / (sum(consequent in basket for basket in data) / len(data))
                        if confidence >= 0.2 and lift > 1:
                            expected[(antecedent, consequent)] = (count / len(data), confidence, lift)
            actual = mine_rules(data, min_support=0.1)
            self.assertEqual({(tuple(rule["antecedent_ids"]), rule["consequent_ids"][0]) for rule in actual}, set(expected))
            for rule in actual:
                values = expected[(tuple(rule["antecedent_ids"]), rule["consequent_ids"][0])]
                for key, value in zip(("support", "confidence", "lift"), values):
                    self.assertAlmostEqual(rule[key], value)

    def test_independent_items_and_sparse_history_do_not_create_evidence(self):
        self.assertEqual(mine_rules([["a", "b"]] * 3), [])
        self.assertEqual(mine_rules([["a", "b"]]), [])
        self.assertEqual(mine_rules([]), [])
        for options in ({"min_support": 0}, {"min_confidence": 2}, {"min_lift": float("nan")}, {"max_size": 5}):
            with self.assertRaises(ValueError):
                mine_rules([["a", "b"]], **options)

    def test_recommendation_requires_every_antecedent_and_excludes_basket(self):
        rules = [{"antecedent_ids": ["a", "b"], "consequent_ids": ["c", "a"]}]
        self.assertEqual(recommend(rules, ["a"]), [])
        self.assertEqual(recommend(rules, ["a", "b"]), ["c"])

    def test_csv_deduplicates_lines_without_combining_orders(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "input.csv"
            source.write_text("transaction_id,product_id\n1,a\n1,a\n1,b\n2,a\n", encoding="utf-8")
            self.assertEqual(read_csv(source), [{"a", "b"}, {"a"}])
            source.write_text("bad,columns\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                read_csv(source)

    def test_evaluation_splits_before_training_and_uses_training_popularity(self):
        transactions = generate()
        shuffled = list(transactions)
        random.Random(23).shuffle(shuffled)
        real_miner = mine_rules
        with patch("build_rules.mine_rules", wraps=real_miner) as miner:
            result = evaluate(transactions)
            self.assertEqual(miner.call_args.args[0], shuffled[:240])
        self.assertEqual((result["training_baskets"], result["test_baskets"]), (240, 60))
        self.assertGreater(result["queries"], 0)
        self.assertEqual(result, evaluate(transactions))
        for model in result["models"].values():
            self.assertTrue(0 <= model["precision_at_k"] <= 1)
            self.assertTrue(0 <= model["query_coverage"] <= 1)
        self.assertEqual(evaluate([])["queries"], 0)

    def test_server_export_is_paginated_and_reads_only_received_orders(self):
        client = Supabase("https://project.supabase.co", "sb_secret_TEST")
        requests = []
        def request(resource, params):
            requests.append((resource, params))
            if resource == "products":
                return [] if "id" in params else [{"id": "a"}]
            if "id" not in params:
                return [{"id": "1", "order_items": [{"product_id": "a"}, {"product_id": "inactive"}]}]
            if params["id"] == "gt.1":
                return [{"id": "2", "order_items": [{"product_id": "a"}, {"product_id": "a"}]}]
            return []
        client.request = request
        self.assertEqual(client.transactions(), [{"a"}, {"a"}])
        orders = [params for resource, params in requests if resource == "orders"]
        self.assertEqual(len(orders), 3, "a short server page is not treated as EOF")
        self.assertTrue(all(params["status"] == "in.(completed,delivered)" for params in orders))
        self.assertTrue(all(params["select"] == "id,order_items(product_id)" for params in orders))

    def test_keys_and_publish_are_server_only_and_empty_runs_preserve_rules(self):
        client = Supabase("https://project.supabase.co", "sb_secret_TEST")
        self.assertNotIn("Authorization", client.headers)
        with patch.object(client, "request", return_value=0) as request:
            with self.assertRaises(ValueError):
                client.publish([])
            request.assert_not_called()
            client.publish([], allow_empty=True)
            request.assert_called_once_with("rpc/replace_association_rules", body={"p_rules": []})
        for url, key in (("http://untrusted.example", "secret"), ("https://p.supabase.co/rest/v1", "secret"),
                         ("https://p.supabase.co", "sb_publishable_TEST")):
            with self.assertRaises(ValueError):
                Supabase(url, key)

    def test_cli_never_publishes_offline_or_synthetic_input(self):
        result = subprocess.run([sys.executable, str(Path(__file__).with_name("build_rules.py")),
                                 "--input", "demo.csv", "--output", "unused.json", "--publish"],
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("--publish requires --supabase", result.stderr)


if __name__ == "__main__":
    unittest.main()
