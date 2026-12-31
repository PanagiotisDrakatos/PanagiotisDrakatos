"""Regression checks against the SVG already present in this checkout."""
from pathlib import Path
import re
import unittest

from profile_numbers import Badges, read_metrics


class ProfileNumbers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.svg = Path("github-metrics.svg").read_bytes()
        cls.stats = read_metrics(cls.svg)

    def test_scopes(self):
        for scope in ("issues", "pulls"):
            self.assertIn("open", self.stats[scope])
            self.assertIn("closed", self.stats[scope])
        self.assertIn("merged", self.stats["pulls"])
        self.assertNotIn("merged", self.stats["issues"])

    def test_change_only_merged(self):
        value = self.stats["pulls"]["merged"]
        for label, expected in (("0", 0), ("1,234", 1234)):
            data, num = re.subn(rb'[\d, ]+(?=\s*<small>merged</small>)',
                                (label + " ").encode(), self.svg)
            self.assertEqual(num, 1)
            actual = read_metrics(data)
            self.assertEqual(actual["pulls"]["merged"], expected)
            actual["pulls"]["merged"] = value
            self.assertEqual(actual, self.stats)

    def test_missing_field_does_not_publish_zero(self):
        with self.assertRaises(ValueError):
            read_metrics(self.svg.replace(b"<small>merged</small>", b"<small>unknown</small>"))

    def test_optional_plugin(self):
        changed = self.svg.replace(b"reputation points", b"unavailable")
        self.assertIsNone(read_metrics(changed)["values"]["reputation"])

    def test_badges(self):
        page = Badges()
        page.feed('<a><img data-hovercard-type="achievement" alt="Achievement: Example">'
                  '<span class="achievement-tier-label">x2</span></a>' * 2)
        self.assertEqual(page.badges, {"Example": 2})


if __name__ == "__main__":
    unittest.main()
