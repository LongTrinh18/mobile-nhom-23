"""Generate isolated synthetic baskets; never writes orders to Supabase."""
import argparse
import csv
from pathlib import Path
import random
from uuid import NAMESPACE_URL, uuid5

NAMES = ("tee", "jeans", "jacket", "blouse", "skirt", "cardigan", "accessory")
IDS = {name: str(uuid5(NAMESPACE_URL, "cloud-apriori-demo/" + name)) for name in NAMES}


def generate(count=300, seed=23):
    if count < 1:
        raise ValueError("count must be positive")
    rng = random.Random(seed)
    result = []
    for _ in range(count):
        first, second, third = ("tee", "jeans", "jacket") if rng.random() < 0.55 else ("blouse", "skirt", "cardigan")
        basket = {IDS[first]}
        if rng.random() < 0.8:
            basket.add(IDS[second])
        if rng.random() < 0.25:
            basket.add(IDS[third])
        if rng.random() < 0.12:
            basket.add(IDS["accessory"])
        result.append(basket)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--count", type=int, default=300)
    parser.add_argument("--seed", type=int, default=23)
    args = parser.parse_args()
    transactions = generate(args.count, args.seed)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["transaction_id", "product_id"])
        for index, basket in enumerate(transactions, 1):
            for product in sorted(basket):
                writer.writerow(["demo-" + str(index), product])
    print("Synthetic baskets:", len(transactions), "(offline only)")


if __name__ == "__main__":
    main()
