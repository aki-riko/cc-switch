// coding: utf-8
#include "backend_factory.h"

// 由 cxx-qt 为 src/lib.rs 生成（include_prefix = crate 名，连字符保留）。
#include "cc-switch-prismqml-host/src/bridge.cxxqt.h"

#include <cstddef>

std::size_t bridge_backend_new() {
    return reinterpret_cast<std::size_t>(new BridgeBackend());
}