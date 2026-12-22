"""Dependency-free checks for the deliverables and their assets."""
from html.parser import HTMLParser
import base64
import re
import unittest

from build import ROOT, assemble, inject


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.tabs = []
        self.urls = []
        self.scripts = 0

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if "id" in values:
            self.ids.append(values["id"])
        if "data-tab" in values:
            self.tabs.append(values["data-tab"])
        if "src" in values or "href" in values:
            self.urls.append(values.get("src", values.get("href")))
        self.scripts += int(tag == "script")


class DeliveryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = assemble()
        cls.page = Page()
        cls.page.feed(cls.html.decode("utf-8"))

    def test_android_and_web_are_identical(self):
        for file in ("N55.html", "android/app/src/main/assets/N55.html"):
            with self.subTest(file=file):
                self.assertEqual(self.html, (ROOT / file).read_bytes(), "Run python3 build.py")

    def test_all_tabs_are_unique_and_linked(self):
        self.assertEqual(len(self.page.ids), len(set(self.page.ids)))
        self.assertEqual(len(set(self.page.tabs)), 5)
        for tab in self.page.tabs:
            self.assertIn(tab, self.page.ids)

    def test_assets_are_embedded(self):
        self.assertEqual(self.page.scripts, 4)
        self.assertTrue(all(url.startswith("data:") for url in self.page.urls))
        car, = [val for val in self.page.urls if val.startswith("data:image/png;base64,")]
        self.assertEqual(base64.b64decode(car.split(",")[1]), (ROOT / "M135i.png").read_bytes())

    def test_missing_and_duplicate_markers_stop_build(self):
        for text in ("", "++"):
            with self.assertRaises(ValueError):
                inject(text, "+", "ok")

    def test_documentation_paths(self):
        for path in (ROOT / "README.md", ROOT / "android/README.md"):
            for ref in re.findall(r'\]\(([^)#]+)', path.read_text(encoding="utf-8")):
                if "://" not in ref:
                    self.assertTrue((path.parent / ref).is_file(), ref)
