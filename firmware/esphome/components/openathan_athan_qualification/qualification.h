#pragma once
#include "esphome/core/defines.h"
#if !defined(OPENATHAN_ATHAN_QUALIFICATION) || !defined(OPENATHAN_PROVISIONING_TEST_STORAGE) || !defined(OPENATHAN_UPDATES_ENABLED) || OPENATHAN_UPDATES_ENABLED
#error "Athan qualification requires isolated storage and disabled firmware updates"
#endif
#if defined(OPENATHAN_DUA_QUALIFICATION) || defined(OPENATHAN_UPGRADE_QUALIFICATION) || defined(OPENATHAN_QURAN_QUALIFICATION)
#error "Athan qualification cannot be mixed with other qualification adapters"
#endif
#include <cstdint>
#include <string>
#include <esp_http_client.h>
#include "esphome/components/json/json_util.h"

namespace esphome::openathan_athan_qualification {
inline constexpr const char *RELEASE_BASE = OPENATHAN_ATHAN_QUALIFICATION_ORIGIN "/releases/";
inline constexpr const char *JOURNAL_NAMESPACE = "oa_athan_test";
bool allowed_url(const std::string &url);
void configure_tls(esp_http_client_config_t &config);
void worker_finished(uint32_t bytes);
void snapshot(JsonObject root);
}
