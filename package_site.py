"""Make the static Astro page portable to a directory on a static host."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

site = Path(__file__).resolve().parent / "dist"
(site / ".nojekyll").touch()
page = site / "index.html"
page.write_text(page.read_text().replace('"/_astro/', '"./_astro/'))
for css in (site / "_astro").glob("*.css"):
    css.write_text(css.read_text().replace("url(/_astro/", "url(./"))
with ZipFile(site.parent / "melody-book-review.zip", "w", ZIP_DEFLATED) as archive:
    for path in sorted(site.rglob("*")):
        if path.is_file():
            archive.write(path, path.relative_to(site))
