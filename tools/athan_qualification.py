#!/usr/bin/env python3
"""Private signed candidate Athan feed; never connects to or installs on a device."""
import argparse
from http.server import BaseHTTPRequestHandler
import json
from pathlib import Path
import re
import ssl
import tempfile
import time

import athan_catalog as catalog
import release
from release_artifacts import digest, json_bytes, read_file, read_json, require
from upgrade_qualification import (
    initialize as initialize_trust, lan_address, private_directory, tls_server, write_private,
)

HARDWARE = "waveshare-esp32-s3-audio-board"
MARKER = "OPENATHAN_ATHAN_QUALIFICATION_V1"
FAULTS = ("none", "signature", "hash", "truncate", "catalog-disconnect", "stall")


def initialize(directory, address, port=8443):
    result = initialize_trust(directory, address, port, HARDWARE)
    write_private(directory / "athan-control.json", json_bytes(dict(fault="none", delay=0)))
    return result


def stage(directory, commit, bundle):
    """Validate the exact source registry and unsigned candidate before test signing."""
    directory = private_directory(directory)
    require(re.fullmatch(r"[0-9a-f]{40}", commit), "Use an exact candidate source commit")
    config = read_json(read_file(directory / "feed.json", 4096))
    require(config["hardware"] == HARDWARE, "Use the AUDIO-Board Athan qualification feed")
    require(not (directory / "athan-stage.json").exists(), "Initialize a fresh feed for another candidate")
    registry = release.source_file(commit, "release/athan-recordings.json")
    doc = catalog.registry_payload(registry, candidate=True)
    payload = read_file(bundle / "catalog.payload.json", 24576)
    require(payload == catalog.canonical(doc), "Candidate payload differs from source registry")
    catalog.verify_assets(bundle, doc, "catalog.payload.json")
    public = read_file(directory / "public-key.pem", 4096)
    production = catalog.public_key(release.source_file(commit, "release/upgrade-public-key.pem"))
    # Also reject the checkout's production trust if a source commit changes it.
    require(catalog.public_key(public).public_numbers() not in (
        production.public_numbers(), catalog.public_key(catalog.PUBLIC_KEY.read_bytes()).public_numbers()
    ), "Use separate private qualification signing trust")
    envelope = catalog.sign(payload, read_file(directory / "signing-key.pem", 4096), public)
    require(catalog.verify_envelope(envelope, public) == doc, "Signed candidate differs")
    destination = directory / doc["version"]
    require(not destination.exists(), "Candidate versions are immutable; initialize a fresh feed")
    # Validate copied bytes before making the staged version visible.
    with tempfile.TemporaryDirectory(prefix=".athan-stage-", dir=directory) as temporary:
        copied = Path(temporary) / "media"
        copied.mkdir(mode=0o700)
        write_private(copied / "catalog.json", envelope)
        for item in doc["recordings"]:
            write_private(copied / item["file"], read_file(bundle / item["file"], item["bytes"]))
        catalog.verify_assets(copied, doc, "catalog.json")
        copied.rename(destination)
    record = dict(schema=1, candidate_commit=commit, version=doc["version"],
                  registry_sha256=digest(registry), payload_sha256=digest(payload),
                  recordings=[dict(id=item["id"], bytes=item["bytes"], sha256=item["sha256"])
                              for item in doc["recordings"]])
    write_private(directory / "athan-stage.json", json_bytes(record))
    return record


def offer(directory, fault="none", delay=0):
    directory = private_directory(directory)
    require(fault in FAULTS and 0 <= delay <= 10, "Invalid private Athan fault or delay")
    read_file(directory / "athan-stage.json", 8192)
    temporary = directory / "athan-control.tmp"
    write_private(temporary, json_bytes(dict(fault=fault, delay=delay)))
    temporary.replace(directory / "athan-control.json")


def handler(directory):
    record = read_json(read_file(directory / "athan-stage.json", 8192))
    version = record["version"]
    public = read_file(directory / "public-key.pem", 4096)
    doc = catalog.verify_envelope(read_file(directory / version / "catalog.json", 32768), public)
    catalog.verify_assets(directory / version, doc, "catalog.json")
    routes = {"/releases/latest/download/catalog.json": "catalog.json"}
    routes.update({f"/releases/download/{version}/{name}": name
                   for name in ("catalog.json", *(item["file"] for item in doc["recordings"]))})
    sizes = {item["file"]: item["bytes"] for item in doc["recordings"]}
    sizes["catalog.json"] = 32768

    class Feed(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            name = routes.get(self.path)
            if name is None:
                self.send_error(404)
                return
            try:
                control = read_json(read_file(directory / "athan-control.json", 4096))
                fault, delay = control["fault"], control["delay"]
                require(fault in FAULTS and 0 <= delay <= 10, "Invalid feed control")
                descriptor = name == "catalog.json"
                data = read_file(directory / version / name, sizes[name])
                if descriptor and fault == "signature":
                    wrapper = json.loads(data)
                    wrapper["signature"] = ("00" if wrapper["signature"][:2] != "00" else "01") + wrapper["signature"][2:]
                    data = json_bytes(wrapper)
                if not descriptor and fault == "hash":
                    data = data[:-1] + bytes([data[-1] ^ 1])
                self.send_response(200)
                self.send_header("Content-Type", "application/json" if descriptor else "audio/mpeg")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                if fault == "stall":
                    time.sleep(delay)
                cut = (descriptor and fault == "catalog-disconnect") or (not descriptor and fault == "truncate")
                outgoing = data[:len(data) // 2] if cut else data
                for start in range(0, len(outgoing), 4096):
                    self.wfile.write(outgoing[start:start + 4096])
                    self.wfile.flush()
                    if delay and fault != "stall":
                        time.sleep(delay)
            except (OSError, ValueError, KeyError, TypeError):
                pass
            self.close_connection = True
    return Feed


def server(directory, address=None, port=None):
    directory = private_directory(directory)
    config = read_json(read_file(directory / "feed.json", 4096))
    require(config["hardware"] == HARDWARE, "Use the AUDIO-Board Athan qualification feed")
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(directory / "server.pem", directory / "server-key.pem")
    return tls_server((address or lan_address(config["address"]), config["port"] if port is None else port),
                      directory, context, handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    init = commands.add_parser("init")
    init.add_argument("--directory", type=Path, required=True)
    init.add_argument("--address", required=True)
    init.add_argument("--port", type=int, default=8443)
    media = commands.add_parser("stage")
    media.add_argument("--directory", type=Path, required=True)
    media.add_argument("--commit", required=True)
    media.add_argument("--bundle", type=Path, required=True)
    control = commands.add_parser("offer")
    control.add_argument("--directory", type=Path, required=True)
    control.add_argument("--fault", choices=FAULTS, default="none")
    control.add_argument("--delay", type=float, default=0)
    serve = commands.add_parser("serve")
    serve.add_argument("--directory", type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.command == "init":
            print(json.dumps(initialize(args.directory, args.address, args.port), indent=2))
        elif args.command == "stage":
            print(json.dumps(stage(args.directory, args.commit, args.bundle), indent=2))
        elif args.command == "offer":
            offer(args.directory, args.fault, args.delay)
        else:
            with server(args.directory) as feed:
                print("Private Athan feed ready; no device action is initiated", flush=True)
                feed.serve_forever()
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
