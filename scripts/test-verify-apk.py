import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location("verify_apk", Path(__file__).with_name("verify-apk.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

release_spec = importlib.util.spec_from_file_location("release", Path(__file__).with_name("check-android-release.py"))
release = importlib.util.module_from_spec(release_spec)
release_spec.loader.exec_module(release)


class AndroidReleaseTest(unittest.TestCase):
    def test_signed_update(self):
        def output(code, cert, app="io.github.agammann.blossom"):
            return [f"Signer #1 certificate SHA-256 digest: {cert}\n",
                    f"package: name='{app}' versionCode='{code}' versionName='1.0.{code - 1}'\n"]

        old = output(5, "a" * 64)
        new = output(6, "a" * 64)
        with patch("subprocess.check_output", side_effect=old + new):
            release.check(Path("old.apk"), Path("new.apk"))
        for reason, candidate in [
            ("certificate changed", output(6, "b" * 64)),
            ("versionCode", old),
            ("versionCode", output(4, "a" * 64)),
            ("package", output(6, "a" * 64, "wrong.package")),
            ("debuggable", [new[0], new[1] + "application-debuggable\n"]),
            ("exactly one", [new[0] * 2, new[1]]),
        ]:
            with self.subTest(reason=reason), patch("subprocess.check_output", side_effect=old + candidate):
                with self.assertRaisesRegex(ValueError, reason):
                    release.check(Path("old.apk"), Path("new.apk"))

    def test_first_release_is_scoped_to_the_published_debug_apk(self):
        old = (4, "1.0.3", "a" * 64, True)
        new = (5, "1.0.4", "b" * 64, False)
        with patch.object(release, "inspect_apk", side_effect=[old, new]):
            with self.assertRaisesRegex(ValueError, "First signing key"):
                release.check(Path(__file__), Path("new.apk"), new[2])


class ApkContentsTest(unittest.TestCase):
    def test_fresh_package_exact_assets_and_tampering(self):
        with tempfile.TemporaryDirectory(prefix="apk-fixture-") as directory:
            root = Path(directory); web = root / "dist"; web.mkdir()
            (web / "index.html").write_text("<h1>synthetic fixture</h1>")
            (web / "offline.bin").write_bytes(bytes(range(256)))
            apk = root / "fixture.apk"
            for corrupt in (False, True):
                with ZipFile(apk, "w") as archive:
                    for file in web.iterdir():
                        archive.writestr("assets/web/" + file.name, b"wrong" if corrupt and file.name == "offline.bin" else file.read_bytes())
                if corrupt:
                    with self.assertRaisesRegex(ValueError, "differs"):
                        module.verify(apk, web, "assets/web/")
                else:
                    self.assertEqual(module.verify(apk, web, "assets/web/")["asset_count"], 2)
    def test_missing_asset_is_rejected(self):
        with tempfile.TemporaryDirectory(prefix="apk-fixture-") as directory:
            root = Path(directory); web = root / "dist"; web.mkdir()
            (web / "index.html").write_text("fixture")
            apk = root / "fixture.apk"
            with ZipFile(apk, "w") as archive:
                archive.writestr("unrelated", "fixture")
            with self.assertRaises(KeyError):
                module.verify(apk, web, "assets/web/")

if __name__ == "__main__":
    unittest.main()
