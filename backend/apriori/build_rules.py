"""Apriori training/evaluation and an explicit, atomic Supabase publish command.

Python 3.10+, standard library only. No frontend environment files are loaded.
"""
import argparse
from collections import Counter
import csv
from itertools import combinations
import json
import math
import os
from pathlib import Path
import random
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


def baskets(transactions):
    return [frozenset(items) for items in transactions if items]


def mine_rules(transactions, min_support=0.02, min_confidence=0.2,
               min_lift=1.0, max_size=3, min_count=2):
    """Level-wise Apriori with subset pruning; one consequent per rule."""
    if not (0 < min_support <= 1 and 0 < min_confidence <= 1
            and math.isfinite(min_lift) and min_lift >= 1
            and 2 <= max_size <= 4 and min_count >= 1):
        raise ValueError("Invalid support, confidence, lift, itemset size or count")
    data = baskets(transactions)
    if not data:
        return []
    threshold = max(min_count, math.ceil(len(data) * min_support - 1e-12))
    counts = Counter((item,) for basket in data for item in basket)
    counts = {items: count for items, count in counts.items() if count >= threshold}
    previous = set(counts)
    for size in range(2, max_size + 1):
        candidates = set()
        ordered = sorted(previous)
        for index, left in enumerate(ordered):
            for right in ordered[index + 1:]:
                if left[:-1] != right[:-1]:
                    continue
                candidate = left + (right[-1],)
                if all(subset in previous for subset in combinations(candidate, size - 1)):
                    candidates.add(candidate)
                    if len(candidates) > 100000:
                        raise ValueError("Too many candidates; increase minimum support")
        if not candidates:
            break
        observed = Counter()
        for basket in data:
            for candidate in combinations(sorted(basket), size):
                if candidate in candidates:
                    observed[candidate] += 1
        level = {items: count for items, count in observed.items() if count >= threshold}
        counts.update(level)
        previous = set(level)
        if not previous:
            break

    rules = []
    for itemset, count in counts.items():
        if len(itemset) < 2:
            continue
        for consequent in itemset:
            antecedent = tuple(item for item in itemset if item != consequent)
            confidence = count / counts[antecedent]
            lift = confidence / (counts[(consequent,)] / len(data))
            if confidence >= min_confidence and lift > min_lift:
                rules.append({"antecedent_ids": list(antecedent), "consequent_ids": [consequent],
                              "support": count / len(data), "confidence": confidence, "lift": lift})
    return sorted(rules, key=lambda rule: (-rule["lift"], -rule["confidence"],
                                          rule["antecedent_ids"], rule["consequent_ids"]))


def recommend(rules, context, limit=3):
    context = set(context)
    found = []
    for rule in rules:
        if rule["antecedent_ids"] and set(rule["antecedent_ids"]) <= context:
            for item in rule["consequent_ids"]:
                if item not in context and item not in found:
                    found.append(item)
    return found[:limit]


def evaluate(transactions, seed=23, k=3, **options):
    """Random 80/20 split. Only training baskets build rules and popularity."""
    if k < 1:
        raise ValueError("k must be positive")
    data = baskets(transactions)
    random.Random(seed).shuffle(data)
    split = max(1, min(len(data) - 1, int(len(data) * 0.8))) if len(data) > 1 else len(data)
    training, testing = data[:split], data[split:]
    rules = mine_rules(training, **options)
    popularity = Counter(item for basket in training for item in basket)
    baseline = sorted(popularity, key=lambda item: (-popularity[item], item))
    hits = {"apriori": 0, "popular": 0}
    covered = {"apriori": 0, "popular": 0}
    queries = 0
    for basket in testing:
        if len(basket) < 2:
            continue
        for item in sorted(basket):
            target = basket - {item}
            predictions = {"apriori": recommend(rules, [item], k),
                           "popular": [value for value in baseline if value != item][:k]}
            queries += 1
            for model, values in predictions.items():
                hits[model] += len(set(values) & target)
                covered[model] += bool(values)
    return {"training_baskets": len(training), "test_baskets": len(testing), "queries": queries,
            "k": k, "seed": seed,
            "models": {model: {"precision_at_k": hits[model] / (queries * k) if queries else 0,
                               "query_coverage": covered[model] / queries if queries else 0}
                       for model in hits}}


def read_csv(path):
    grouped = {}
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not {"transaction_id", "product_id"} <= set(reader.fieldnames or []):
            raise ValueError("CSV requires transaction_id and product_id columns")
        for row in reader:
            transaction, product = (row.get("transaction_id") or "").strip(), (row.get("product_id") or "").strip()
            if not transaction or not product:
                raise ValueError("Transaction and product IDs cannot be empty")
            grouped.setdefault(transaction, set()).add(product)
    return list(grouped.values())


class Supabase:
    def __init__(self, url, key):
        parsed = urlsplit(url)
        if (parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1"})):
            raise ValueError("Use an HTTPS Supabase URL (HTTP only on localhost)")
        if not parsed.hostname or parsed.path not in {"", "/"} or parsed.query or parsed.fragment or parsed.username:
            raise ValueError("SUPABASE_URL must be the project root URL")
        if not key or key.startswith("sb_publishable_"):
            raise ValueError("A server-only service_role or sb_secret key is required")
        self.url = url.rstrip("/")
        self.headers = {"apikey": key, "Content-Type": "application/json"}
        if not key.startswith("sb_secret_"):
            self.headers["Authorization"] = "Bearer " + key

    def request(self, resource, params=None, body=None):
        url = self.url + "/rest/v1/" + resource
        if params:
            url += "?" + urlencode(params)
        request = Request(url, headers=self.headers, method="POST" if body is not None else "GET",
                          data=json.dumps(body).encode() if body is not None else None)
        try:
            with urlopen(request, timeout=30) as response:
                return json.load(response)
        except HTTPError as error:
            # Do not print response bodies, credentials or order data.
            raise RuntimeError("Supabase HTTP " + str(error.code) + "; check key, migrations and permissions") from None
        except URLError:
            raise RuntimeError("Cannot connect to Supabase") from None

    def pages(self, resource, params):
        after = None
        while True:
            query = {**params, "order": "id.asc", "limit": "200"}
            if after is not None:
                query["id"] = "gt." + after
            rows = self.request(resource, query)
            if not rows:
                return
            yield from rows
            cursor = rows[-1]["id"]
            if after is not None and cursor <= after:
                raise RuntimeError("Pagination did not advance")
            after = cursor

    def transactions(self):
        active = {row["id"] for row in self.pages("products", {"select": "id", "is_active": "eq.true"})}
        result = []
        for order in self.pages("orders", {"select": "id,order_items(product_id)", "status": "in.(completed,delivered)"}):
            basket = {row["product_id"] for row in order["order_items"] if row["product_id"] in active}
            if basket:
                result.append(basket)
        return result

    def publish(self, rules, allow_empty=False):
        if not rules and not allow_empty:
            raise ValueError("No rules: existing rules kept. Use --allow-empty only to clear them deliberately")
        if len(rules) > 10000:
            raise ValueError("More than 10000 rules; increase thresholds before publishing")
        return self.request("rpc/replace_association_rules", body={"p_rules": rules})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--input", type=Path, help="Offline CSV; never published")
    source.add_argument("--supabase", action="store_true", help="Read received orders using server credentials")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--publish", action="store_true", help="Explicitly replace rules using migration 17")
    parser.add_argument("--allow-empty", action="store_true")
    parser.add_argument("--min-support", type=float, default=0.02)
    parser.add_argument("--min-confidence", type=float, default=0.2)
    parser.add_argument("--min-lift", type=float, default=1.0)
    parser.add_argument("--min-count", type=int, default=2)
    parser.add_argument("--max-size", type=int, default=3)
    parser.add_argument("--seed", type=int, default=23)
    args = parser.parse_args()
    if args.publish and not args.supabase:
        parser.error("--publish requires --supabase; offline/demo transactions cannot be published")
    try:
        client = Supabase(os.environ.get("SUPABASE_URL", ""), os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")) if args.supabase else None
        transactions = client.transactions() if client else read_csv(args.input)
        options = dict(min_support=args.min_support, min_confidence=args.min_confidence,
                       min_lift=args.min_lift, max_size=args.max_size, min_count=args.min_count)
        report = {"source": "supabase" if client else "csv", "transaction_count": len(transactions),
                  "thresholds": options, "evaluation": evaluate(transactions, args.seed, **options),
                  "rules": mine_rules(transactions, **options)}
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        if args.publish:
            print("Published rules:", client.publish(report["rules"], args.allow_empty))
        print(json.dumps({key: value for key, value in report.items() if key != "rules"}, ensure_ascii=False))
        print("Rules:", len(report["rules"]))
    except (ValueError, RuntimeError, OSError) as error:
        parser.exit(1, str(error) + "\n")


if __name__ == "__main__":
    main()
