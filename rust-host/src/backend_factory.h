// coding: utf-8
#pragma once

#include <cstddef>

// 创建下游 Bridge QObject（堆上、无其他所有者）；cxx-qt 0.10 没有 Rust 侧
// QObject 构造入口，与 prism-host examples/consumer_factory.cpp 同型。
std::size_t bridge_backend_new();