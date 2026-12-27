import QtQuick
pragma ComponentBehavior: Bound
import PrismQML as Fluent

// 应用类型切换条：值对齐上游 src/lib/api/types.ts 的 AppId 字符串。
// items 由 ProvidersPage 传入 [{ key, text }]；选中变化发 appChanged(key)。
Fluent.SegmentedControl {
    id: root

    property var appItems: []

    items: appItems
    onItemClicked: function (index) {
        if (index >= 0 && index < appItems.length)
            appChanged(appItems[index].key);
    }

    signal appChanged(string key)
}