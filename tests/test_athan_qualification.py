"""Private candidate feed and build isolation; synthetic fixtures never reach hardware."""
import asyncio
import importlib.util
import json
import os
from pathlib import Path
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import athan_catalog as catalog
import athan_qualification as qualification
import check_feasibility
import release_artifacts as artifacts
from release_fixtures import esp_image, firmware


class AthanQualificationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.directory = self.root / "feed"
        qualification.initialize(self.directory, "192.168.1.2")
        path = ROOT / "firmware/esphome/components/openathan_athan_qualification/__init__.py"
        spec = importlib.util.spec_from_file_location("athan_qualification_config", path)
        self.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.module)
        self.bundle = self.root / "candidate"
        self.bundle.mkdir()
        self.recordings = []
        for role in ("normal", "fajr"):
            data = b"HOST-ONLY-NOT-PLAYABLE-" + role.encode()
            self.recordings.append(dict(id=role + "-one", role=role, name="Synthetic " + role,
                bytes=len(data), sha256=artifacts.digest(data), file=role + ".mp3",
                attribution="Synthetic fixture", source="https://example.org/audio",
                license="https://example.org/license", approved=False, review="Not approved",
                permission="https://example.org/pending", source_sha256=artifacts.digest(data),
                transformation="Host fixture only"))
            (self.bundle / (role + ".mp3")).write_bytes(data)
        self.registry = catalog.canonical(dict(schema=1, version="v1.0.0", recordings=self.recordings))
        self.payload = catalog.canonical(catalog.registry_payload(self.registry, candidate=True))
        (self.bundle / "catalog.payload.json").write_bytes(self.payload)
        self.sources = {"release/athan-recordings.json": self.registry,
                        "release/upgrade-public-key.pem": catalog.PUBLIC_KEY.read_bytes()}

    def stage(self):
        with patch.object(qualification.release, "source_file", side_effect=lambda commit, path: self.sources[path]):
            return qualification.stage(self.directory, "a" * 40, self.bundle)

    def test_candidate_stage_keeps_approval_gates_and_separate_trust(self):
        before = self.registry
        with self.assertRaisesRegex(ValueError, "Unapproved"):
            catalog.registry_payload(self.registry)
        record = self.stage()
        self.assertEqual(record["registry_sha256"], artifacts.digest(before))
        self.assertEqual(self.registry, before)
        self.assertTrue(all(item["approved"] is False for item in json.loads(self.registry)["recordings"]))
        envelope = (self.directory / "v1.0.0/catalog.json").read_bytes()
        public = (self.directory / "public-key.pem").read_bytes()
        doc = catalog.verify_envelope(envelope, public)
        self.assertEqual(catalog.canonical(doc), self.payload)
        with self.assertRaisesRegex(ValueError, "signature"):
            catalog.verify_envelope(envelope, catalog.PUBLIC_KEY.read_bytes())
        self.assertTrue(all(path.stat().st_mode & 0o777 == 0o600 for path in (self.directory / "v1.0.0").iterdir()))
        self.assertEqual(self.directory.stat().st_mode & 0o777, 0o700)
        with self.assertRaisesRegex(ValueError, "fresh feed"):
            self.stage()

    def test_stage_rejects_changed_assets_metadata_and_production_trust(self):
        normal = self.bundle / "normal.mp3"
        original = normal.read_bytes()
        normal.write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "mismatch"):
            self.stage()
        normal.write_bytes(original)
        payload = self.bundle / "catalog.payload.json"
        payload.write_bytes(self.payload + b" ")
        with self.assertRaisesRegex(ValueError, "differs"):
            self.stage()
        payload.write_bytes(self.payload)
        (self.directory / "public-key.pem").write_bytes(catalog.PUBLIC_KEY.read_bytes())
        with self.assertRaisesRegex(ValueError, "separate"):
            self.stage()
        self.assertFalse((self.directory / "v1.0.0").exists())

    def test_stage_rejects_extra_symlink_and_invalid_metadata(self):
        extra = self.bundle / "private.pem"
        extra.write_text("private")
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            self.stage()
        extra.unlink()
        normal = self.bundle / "normal.mp3"
        normal.rename(self.root / "normal.mp3")
        normal.symlink_to(self.root / "normal.mp3")
        with self.assertRaisesRegex(ValueError, "Invalid asset"):
            self.stage()
        normal.unlink()
        (self.root / "normal.mp3").rename(normal)
        self.sources["release/athan-recordings.json"] = self.registry.replace(b'normal.mp3', b'../bad.mp3')
        with self.assertRaisesRegex(ValueError, "filename"):
            self.stage()

    def test_private_origin_and_audio_board_isolated_admission(self):
        self.assertEqual(self.module.origin("https://192.168.1.2:8443"), "https://192.168.1.2:8443")
        for origin in ("http://192.168.1.2:8443", "https://127.0.0.1:8443", "https://github.com:8443",
                       "https://192.168.1.2:8443/", "https://x@192.168.1.2:8443", "https://192.168.1.2:08443",
                       "https://192.168.1.2:8443?", "https://192.168.1.2:8443#"):
            with self.subTest(origin=origin), self.assertRaises(self.module.cv.Invalid):
                self.module.origin(origin)
        valid = dict(openathan_provisioning_validation={},
                     openathan_device=dict(hardware=qualification.HARDWARE, updates_enabled=False),
                     esphome=dict(name="openathan-test", name_add_mac_suffix=True, project=dict(version="v0.0.1")))
        config = dict(version="v0.0.1")
        with patch.object(self.module.fv, "full_config") as full:
            full.get.return_value = valid
            self.assertEqual(self.module.validate(config), config)
            for override in (
                dict(openathan_device=dict(hardware=qualification.HARDWARE, updates_enabled=True)),
                dict(openathan_device=dict(hardware="atoms3r-c126-pyramid-a167", updates_enabled=False)),
                dict(openathan_device=dict(hardware="waveshare-esp32-s3-touch-lcd-1_85c-box-v2", updates_enabled=False)),
                dict(esphome=dict(name="openathan", name_add_mac_suffix=True)),
                *(dict(**{name: {}}) for name in ("openathan_upgrade_qualification", "openathan_quran_qualification", "openathan_dua_qualification")),
            ):
                full.get.return_value = {**valid, **override}
                with self.subTest(override=override), self.assertRaises(self.module.cv.Invalid):
                    self.module.validate(config)
            full.get.return_value = {key: value for key, value in valid.items() if key != "openathan_provisioning_validation"}
            with self.assertRaises(self.module.cv.Invalid):
                self.module.validate(config)

    def test_embedded_trust_requires_separate_p256_public_key_and_ca(self):
        config = dict(origin="https://192.168.1.2:8443", ca_file=str(self.directory / "ca.pem"),
                      public_key_file=str(self.directory / "public-key.pem"))
        with patch.object(self.module.cg, "add_define") as define:
            asyncio.run(self.module.to_code(config))
            self.assertEqual(define.call_count, 4)
        for path in (self.directory / "signing-key.pem", self.directory / "server.pem", catalog.PUBLIC_KEY):
            with self.subTest(path=path), self.assertRaises(self.module.cv.Invalid):
                asyncio.run(self.module.to_code({**config, "public_key_file": str(path)}))
        for path in (self.directory / "server.pem", self.directory / "ca-key.pem"):
            with self.subTest(path=path), self.assertRaises(self.module.cv.Invalid):
                asyncio.run(self.module.to_code({**config, "ca_file": str(path)}))

    def test_capacity_and_release_exclude_new_component_and_marker(self):
        build = self.root / "build"
        (build / "src/esphome/core").mkdir(parents=True)
        component = build / "src/esphome/components/openathan_athan_qualification"
        component.mkdir(parents=True)
        (build / "build").mkdir()
        commands = build / "build/compile_commands.json"
        commands.write_text("/openathan_athan_qualification/qualification.cpp")
        definitions = build / "src/esphome/core/defines.h"
        valid = ('#define OPENATHAN_ATHAN_QUALIFICATION\n#define OPENATHAN_PROVISIONING_TEST_STORAGE\n'
                 '#define OPENATHAN_UPDATES_ENABLED 0\n#define OPENATHAN_HARDWARE "waveshare-esp32-s3-audio-board"\n')
        app = esp_image(qualification.MARKER.encode() + b"x" * 128)
        definitions.write_text(valid)
        self.assertEqual(check_feasibility.inspect_build_profile(build, app), (True, True))
        for invalid in (valid.replace("UPDATES_ENABLED 0", "UPDATES_ENABLED 1"),
                        valid.replace("OPENATHAN_PROVISIONING_TEST_STORAGE", "OTHER"),
                        valid.replace(qualification.HARDWARE, "atoms3r-c126-pyramid-a167"),
                        valid + "#define OPENATHAN_DUA_QUALIFICATION\n",
                        valid.replace("#define OPENATHAN_ATHAN_QUALIFICATION\n", "")):
            definitions.write_text(invalid)
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                check_feasibility.inspect_build_profile(build, app)
        definitions.write_text(valid)
        commands.write_text("[]")
        with self.assertRaisesRegex(ValueError, "separate component"):
            check_feasibility.inspect_build_profile(build, app)
        with self.assertRaisesRegex(ValueError, "Qualification firmware"):
            artifacts.reject_test_material(app)
        definitions.write_text("")
        with self.assertRaisesRegex(ValueError, "exclude"):
            check_feasibility.inspect_build_profile(build, firmware()[1])

    def tls_feed(self):
        self.stage()
        feed = qualification.server(self.directory, "127.0.0.1", 0)
        thread = threading.Thread(target=feed.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(feed.server_close)
        self.addCleanup(lambda: thread.join(timeout=2))
        self.addCleanup(feed.shutdown)
        return feed.server_address

    def fetch(self, address, path, hostname="192.168.1.2", trusted=True):
        context = ssl.create_default_context(cafile=str(self.directory / "ca.pem") if trusted else None)
        with socket.create_connection(address, timeout=3) as raw:
            with context.wrap_socket(raw, server_hostname=hostname) as connection:
                connection.sendall(f"GET {path} HTTP/1.0\r\nHost: {hostname}\r\n\r\n".encode())
                data = b""
                while chunk := connection.recv(8192):
                    data += chunk
        return data.split(b"\r\n\r\n", 1)

    def test_real_tls_routes_trust_faults_and_private_file_exclusion(self):
        address = self.tls_feed()
        prefix = "/releases/download/v1.0.0/"
        header, envelope = self.fetch(address, "/releases/latest/download/catalog.json")
        self.assertIn(b"200 OK", header)
        public = (self.directory / "public-key.pem").read_bytes()
        doc = catalog.verify_envelope(envelope, public)
        for item in doc["recordings"]:
            _, media = self.fetch(address, prefix + item["file"])
            self.assertEqual(artifacts.digest(media), item["sha256"])
        for path in ("/signing-key.pem", "/ca-key.pem", "/server-key.pem", "/athan-stage.json",
                     prefix + "../signing-key.pem", prefix + "normal.mp3?other", prefix + "%2e%2e/signing-key.pem",
                     "/releases/download/v0.0.1/normal.mp3", "/v1.0.0/normal.mp3"):
            self.assertIn(b"404", self.fetch(address, path)[0])
        with self.assertRaises(ssl.SSLCertVerificationError):
            self.fetch(address, prefix + "normal.mp3", "wrong.example")
        with self.assertRaises(ssl.SSLCertVerificationError):
            self.fetch(address, prefix + "normal.mp3", trusted=False)
        for fault in qualification.FAULTS:
            qualification.offer(self.directory, fault)
            _, envelope = self.fetch(address, prefix + "catalog.json")
            _, media = self.fetch(address, prefix + "normal.mp3")
            if fault in ("signature", "catalog-disconnect"):
                with self.assertRaises((ValueError, json.JSONDecodeError)):
                    catalog.verify_envelope(envelope, public)
            else:
                catalog.verify_envelope(envelope, public)
            self.assertEqual(artifacts.digest(media) == doc["recordings"][0]["sha256"], fault not in ("hash", "truncate"))
        qualification.offer(self.directory, "none")
        # An idle TCP connection must not hold accept() and block valid HTTPS clients.
        with socket.create_connection(address, timeout=3):
            self.assertIn(b"200 OK", self.fetch(address, prefix + "normal.mp3")[0])

    def test_generated_profile_isolated_and_ordinary_profiles_exclude_adapter(self):
        source = self.root / "source"
        tracked = subprocess.check_output(["git", "ls-files", "--cached", "--others", "--exclude-standard", "--",
            "firmware", "lib", "release", "third_party", "web/device-ui"], cwd=ROOT, text=True).splitlines()
        for relative in tracked:
            original = ROOT / relative
            if original.is_file():
                target = source / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(original, target)
        config = self.root / "qualification.yaml"
        (self.root / "secrets.yaml").write_text(
            "athan_qualification_origin: https://192.168.1.2:8443\n"
            f"athan_qualification_ca_file: {self.directory / 'ca.pem'}\n"
            f"athan_qualification_public_key_file: {self.directory / 'public-key.pem'}\n")
        for profile in ("waveshare-audio-board/athan-qualification", "waveshare-audio-board/production",
                        "waveshare-audio-board/development", "openathan", "waveshare/production"):
            config.write_text(f"packages:\n  product: !include {source}/firmware/esphome/{profile}.yaml\n")
            build = self.root / profile.replace("/", "-")
            run = subprocess.run([sys.executable, "-m", "esphome", "compile", "--only-generate", str(config)],
                                 env={**os.environ, "ESPHOME_BUILD_PATH": str(build)}, capture_output=True, text=True)
            self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
            private = profile.endswith("athan-qualification")
            isolated = private or profile.endswith("development")
            generated = build / ("openathan-test" if isolated else "openathan")
            defines = (generated / "src/esphome/core/defines.h").read_text()
            component = generated / "src/esphome/components/openathan_athan_qualification"
            self.assertEqual(component.exists(), private)
            self.assertEqual("#define OPENATHAN_ATHAN_QUALIFICATION\n" in defines, private)
            if private:
                self.assertIn("#define OPENATHAN_PROVISIONING_TEST_STORAGE\n", defines)
                self.assertIn("#define OPENATHAN_UPDATES_ENABLED 0\n", defines)
            else:
                self.assertNotIn("OPENATHAN_ATHAN_QUALIFICATION_", defines)
                self.assertNotIn("OpenAthan private qualification CA", defines)


if __name__ == "__main__":
    unittest.main()
