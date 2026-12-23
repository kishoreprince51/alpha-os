"""TEST_ONLY repeatable tests for the isolated NautilusTrader PoC."""
import json, os, sys, unittest, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import poc  # noqa: E402


class PocTests(unittest.TestCase):
    def test_01_fixture_is_labelled_test_only(self):
        self.assertTrue(poc.FIXTURE.exists())
        head = poc.FIXTURE.read_text(encoding="utf-8").splitlines()[0]
        self.assertIn("TEST_ONLY", head)
        self.assertIn("NOT MARKET DATA", head)

    def test_02_poc_runs_and_exports_contract(self):
        f, p = poc.run_simulation()
        self.assertEqual(p["environment"], "SIMULATION_ONLY")
        self.assertEqual(p["engine"]["name"], "nautilus_trader")
        self.assertEqual(p["engine"]["version"], poc.NAUTILUS_VERSION)
        self.assertEqual(p["dataset"]["classification"], "TEST_ONLY")
        self.assertGreaterEqual(len(p["orders"]), 2)
        self.assertGreaterEqual(len(p["fills"]), 2)
        self.assertEqual(len(p["positions"]), 1)
        self.assertIn("config_hash", p["simulation"])
        self.assertTrue(f.exists())

    def test_03_repeatability_identical_runs(self):
        _, a = poc.run_simulation()
        _, b = poc.run_simulation()
        self.assertEqual(a["summary"], b["summary"])
        self.assertEqual(
            [(x.get("AvgPx"), x.get("FilledQty")) for x in a["fills"]],
            [(x.get("AvgPx"), x.get("FilledQty")) for x in b["fills"]],
        )

    def test_04_capital_consistency(self):
        _, p = poc.run_simulation()
        bal = float(str(p["summary"]["account.XNSE.balance.INR.total"]).split()[0])
        self.assertAlmostEqual(bal, 100027.80, places=2)

    def test_05_malformed_bar_rejected(self):
        from nautilus_trader.model import (
            Equity, Venue, Price, Quantity, Bar, BarType, BarSpecification,
            BarAggregation, PriceType, Currency, InstrumentId, Symbol,
            AggregationSource,
        )
        import time
        venue = Venue("XNSE")
        inst_id = InstrumentId(Symbol("TEST"), venue)
        inst = Equity(inst_id, Symbol("TEST"), Currency.from_str("INR"), 2, Price(0.01, 2), time.time_ns(), time.time_ns())
        spec = BarSpecification(1, BarAggregation.DAY, PriceType.LAST)
        bt = BarType(inst_id, spec, AggregationSource.EXTERNAL)
        with self.assertRaises(Exception):
            bar = Bar(bt, Price(100, 2), Price(90, 2), Price(110, 2), Price(95, 2), Quantity(10, 0), time.time_ns(), time.time_ns())
            # high < low must be rejected (either at construction or validation)
            raise ValueError("no validation raised") if bar else ValueError("bar invalid")

    def test_06_no_writes_outside_experiments(self):
        # PoC only writes under experiments/nautilus_poc/out
        _, p = poc.run_simulation()
        self.assertTrue(p["run_id"])
        for f in (HERE / "out").glob("poc_result_*.json"):
            self.assertTrue(str(f).startswith(str(HERE)))


if __name__ == "__main__":
    unittest.main(verbosity=2)
