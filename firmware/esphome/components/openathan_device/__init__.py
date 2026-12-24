"""Official-device networking and embedded UI; optional to the reusable core."""
import gzip
import json
import os
import re
from pathlib import Path
from importlib.resources import files

from esphome import codegen as cg, config_validation as cv, final_validate as fv
from esphome.core import CORE
from esphome.components import esp32, openathan, time, wifi
from esphome.const import CONF_ID
from aioesphomeapi.posix_tz import parse_posix_tz
import tzdata

DEPENDENCIES = ["esp32", "wifi", "openathan"]
AUTO_LOAD = ["json", "mdns"]
ns = cg.esphome_ns.namespace("openathan_device")
Device = ns.class_("Device", cg.Component)
SpeakerDiscovery = ns.class_("SpeakerDiscovery", cg.Component)
CONFIG_SCHEMA = cv.Schema({
    cv.GenerateID(): cv.declare_id(Device),
    cv.GenerateID("speaker_discovery_id"): cv.declare_id(SpeakerDiscovery),
    cv.Required("openathan_id"): cv.use_id(openathan.OpenAthan),
    cv.Optional("hardware", default="atoms3r-c126-pyramid-a167"): cv.one_of(
        "atoms3r-c126-pyramid-a167", "waveshare-esp32-s3-touch-lcd-1_85c-box-v2",
        "waveshare-esp32-s3-audio-board"),
    cv.Optional("updates_enabled", default=True): cv.boolean,
}).extend(cv.COMPONENT_SCHEMA)


def speaker_discovery_enabled(full):
    node = full["esphome"]
    return (node["name"] == "openathan" and node["name_add_mac_suffix"]
            and not full.get("mdns", {}).get("disabled", False))


def validate(config):
    full = fv.full_config.get()
    if config["hardware"] in ("waveshare-esp32-s3-touch-lcd-1_85c-box-v2", "waveshare-esp32-s3-audio-board"):
        if ("openathan_provisioning_validation" in full and config["updates_enabled"] and
                "openathan_upgrade_qualification" not in full):
            raise cv.Invalid("Isolated Waveshare development requires updates_enabled false")
    if "improv_serial" not in full or "device_id" not in full["improv_serial"]:
        raise cv.Invalid("OpenAthan requires its external improv_serial USB dispatcher")
    if full["wifi"].get("networks") or "ap" in full["wifi"] or full["wifi"]["enable_on_boot"]:
        raise cv.Invalid("OpenAthan owns Wi-Fi credentials; omit networks/AP and set enable_on_boot false")
    if "web_server" in full or "captive_portal" in full or "esp32_improv" in full:
        raise cv.Invalid("OpenAthan owns provisioning and the local server")
    if not speaker_discovery_enabled(full):
        # ESPHome sizes its component table from the validated IDs.
        CORE.component_ids.discard(config["speaker_discovery_id"].id)
    return config


FINAL_VALIDATE_SCHEMA = validate


def timezone_entries():
    if tzdata.__version__ != "2026.4":
        raise cv.Invalid("OpenAthan timezone catalog requires tzdata 2026.4")
    names = sorted(set(files("tzdata").joinpath("zones").read_text().splitlines()) | {"UTC"})
    entries = []
    for name in names:
        parsed = parse_posix_tz(time.validate_tz(name))
        def rule(value):
            return {"type": int(value.type), "time_seconds": value.time_seconds, "day": value.day,
                    "month": value.month, "week": value.week, "day_of_week": value.day_of_week}
        rules = {"standard_offset": parsed.std_offset_seconds,
                 "daylight_offset": parsed.dst_offset_seconds if parsed.dst_start.type else 0,
                 "start": rule(parsed.dst_start), "end": rule(parsed.dst_end)}
        entries.append((name, json.dumps(rules, separators=(",", ":"))))
    return entries


async def to_code(config):
    cg.add_define("OPENATHAN_QURAN")
    discovery = speaker_discovery_enabled(CORE.config)
    if discovery:
        cg.add_define("USE_OPENATHAN_SPEAKER_DISCOVERY")
    # Compile SoftAP support without a configured fallback AP. Runtime product
    # policy opens it only for an unconfigured, healthy first-run device.
    cg.add_define("USE_WIFI_AP")
    esp32.request_wifi(ap=True)
    esp32.add_idf_sdkconfig_option("CONFIG_ESP_WIFI_SOFTAP_SAE_SUPPORT", False)
    esp32.add_idf_sdkconfig_option("CONFIG_LWIP_DHCPS_ADD_DNS", True)
    root = Path(__file__).resolve().parents[4]
    release = json.loads((root / "release/firmware.json").read_text())
    version = release["version"]
    public_key = (root / "release/upgrade-public-key.pem").read_text()
    if qualification := CORE.config.get("openathan_upgrade_qualification"):
        from esphome.components.openathan_upgrade_qualification import firmware_identity
        version, public_key = firmware_identity(qualification)
    elif qualification := CORE.config.get("openathan_athan_qualification"):
        version = qualification["version"]
    elif qualification := CORE.config.get("openathan_dua_qualification"):
        version = qualification["version"]
    if CORE.config["esphome"].get("project", {}).get("version") != version:
        raise cv.Invalid("Official project version must match release/firmware.json")
    cg.add_define("OPENATHAN_FIRMWARE_VERSION", version)
    cg.add_define("OPENATHAN_HARDWARE", config["hardware"])
    prefix = {"atoms3r-c126-pyramid-a167": "",
              "waveshare-esp32-s3-touch-lcd-1_85c-box-v2": "waveshare-box-v2.",
              "waveshare-esp32-s3-audio-board": "waveshare-audio-board."}[config["hardware"]]
    cg.add_define("OPENATHAN_UPGRADE_DESCRIPTOR", prefix + "upgrade.json")
    cg.add_define("OPENATHAN_UPGRADE_APPLICATION", prefix + "firmware.ota.bin")
    cg.add_define("OPENATHAN_UPDATES_ENABLED", int(config["updates_enabled"]))
    cg.add_define("OPENATHAN_BUILD_COMMIT", os.environ.get("OPENATHAN_BUILD_COMMIT", "development"))
    cg.add_define("OPENATHAN_UPGRADE_PUBLIC_KEY", public_key)
    bootloaders = json.loads((root / "release/rollback-bootloaders.json").read_text())
    if bootloaders["regionBytes"] != 32768 or not 1 <= len(bootloaders["sha256"]) <= 8 or any(
            not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value) for value in bootloaders["sha256"]):
        raise cv.Invalid("Unexpected rollback bootloader region")
    cg.add_define("OPENATHAN_ROLLBACK_BOOTLOADERS", ",".join(bootloaders["sha256"]))
    # Own confirmation after required OpenAthan services have initialized.
    cg.add_define("USE_OTA_ROLLBACK")
    esp32.add_idf_sdkconfig_option("CONFIG_APP_PROJECT_VER_FROM_CONFIG", True)
    esp32.add_idf_sdkconfig_option("CONFIG_APP_PROJECT_VER", version)
    esp32.add_idf_sdkconfig_option("CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE", True)
    esp32.add_idf_sdkconfig_option("CONFIG_MBEDTLS_CERTIFICATE_BUNDLE", True)
    esp32.add_idf_sdkconfig_option("CONFIG_MBEDTLS_CERTIFICATE_BUNDLE_DEFAULT_FULL", True)
    esp32.include_builtin_idf_component("esp_http_client")
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    if discovery:
        finder = cg.Pvariable(config["speaker_discovery_id"], var.get_speaker_discovery())
        await cg.register_component(finder, {})
    cg.add(var.set_openathan(await cg.get_variable(config["openathan_id"])))
    # Connected USB recovery scans must include networks beyond the saved SSID.
    wifi.request_wifi_scan_results()
    wifi.request_wifi_scan_results_listener()
    wifi.request_wifi_connect_state_listener()
    esp32.include_builtin_idf_component("esp_http_server")
    esp32.add_idf_sdkconfig_option("CONFIG_HTTPD_MAX_REQ_HDR_LEN", 3072)
    esp32.add_idf_sdkconfig_option("CONFIG_HTTPD_MAX_URI_LEN", 256)
    esp32.add_idf_sdkconfig_option("CONFIG_MBEDTLS_MD5_C", True)
    entries = timezone_entries()
    table = ",\n".join("{"+json.dumps(name)+","+json.dumps(rules)+"}" for name, rules in entries)
    cg.add_global(cg.RawStatement("static const esphome::openathan_device::ZoneEntry OA_ZONES[] = {\n"+table+"\n};"))
    cg.add(var.set_zones(cg.RawExpression("OA_ZONES"), len(entries)))
    root = root / "web/device-ui"
    assets = [("index.html", "text/html; charset=utf-8"),
              ("app.js", "text/javascript; charset=utf-8"),
              ("style.css", "text/css; charset=utf-8"),
              ("setup/index.html", "text/html; charset=utf-8"),
              ("setup/style.css", "text/css; charset=utf-8"),
              ("setup/app.js", "text/javascript; charset=utf-8")]
    if discovery:
        assets.append(("finder.css", "text/css; charset=utf-8"))
    for index, (name, mime) in enumerate(assets):
        data = gzip.compress((root / name).read_bytes(), mtime=0)
        symbol = f"OA_ASSET_{index}"
        cg.add_global(cg.RawStatement(f"static const uint8_t {symbol}[] = {{"+",".join(map(str,data))+"};"))
        cg.add(var.set_asset(index, cg.RawExpression(symbol), len(data), mime))
