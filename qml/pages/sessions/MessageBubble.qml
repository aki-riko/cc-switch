import QtQuick
import QtQuick.Layouts
pragma ComponentBehavior: Bound
import PrismQML as Fluent
import "../../components" as Components
import "../../lib/api.js" as Api
import "./imageCache.js" as ImageCache

// 单条消息气泡。结构对齐上游 src/types.ts SessionMessage/SessionBlock：
// blocks 里渲染 text / thinking / tool_call / tool_result 四类；
// 旧格式（无 blocks 只有 content）按纯文本显示（上游 messageText 同款兜底）。
// 简化项：tool_call 不展开 inputPreview 弹层、代码块/ diff 不高亮、
// tool_result 只显预览与状态徽标——但字段名与块类型是真实的。
// PKG-sessions：根气泡容器 → Components.AppCard。判据：它是每条消息的外框卡片
// （radius.medium＋role 相关底色＋常态 1px 描边），语义即卡片容器而非装饰 ⇒ 换。
// color/border.width/border.color 经 Card 的 alias（Card.qml:34-35）直转内部 card.*
// ⇒ flashHighlight 换色换粗机制不变。autoHeight:true 让高度按内容自撑，
// 替代调用方 implicitHeight: childrenRect.height 的手算（见 SessionsPage 侧同步删除）。
Components.AppCard {
    id: root

    property var message: ({})
    readonly property string role: (message && message.role) || ""
    readonly property bool isUser: role === "user"
    // V1.1 图片块取图需要会话上下文（get_session_image 入参 providerId/sourcePath）
    property string sessionProviderId: ""
    property string sessionSourcePath: ""

    autoHeight: true
    color: isUser ? Fluent.Enums.stateColor.selected
                  : Fluent.Enums.stateColor.bgMedium
    // 常态描边 1px；命中跳转到达时（flashHighlight，V1.3 J 批）换 2px 强调色。
    // **宽度只在这两个值之间切换、不加外边距** ⇒ implicitHeight 不变、布局尺寸不受影响
    // （Rectangle 的 border 画在自身边界内，不改 size hint）。上游 SessionReader.tsx:766-771
    // 用 ring-2（box-shadow，不参与布局），语义等价物即"边框加粗但不占额外空间"。
    // 颜色映射依据：上游 --ring ＝ 主题橙 #F97316（src/index.css:32-33 注释「焦点环＝主题色」，
    // 暗色版 :63-64 降饱和），语义＝强调色 ⇒ 本端取 Fluent.Enums.accentColor
    // （仓内既有先例 auth/LoginDialog.qml:302、mcp/McpPage.qml:479、prompts/PromptsPage.qml:201）。
    property bool flashHighlight: false
    border.width: flashHighlight ? 2 : 1
    border.color: flashHighlight ? Fluent.Enums.accentColor
                                 : Fluent.Enums.stateColor.borderLight

    ColumnLayout {
        anchors.fill: parent
        // 边距交 AppCard 的 contentPadding（默认 spacing.l，Card.qml:26）承担——
        // 与原手算 anchors.margins: spacing.l 等值 ⇒ 视觉不变。autoHeight 时
        // Card 按 childrenRect+contentPadding*2 自撑高（Card.qml:89-91）。
        spacing: Fluent.Enums.spacing.s

        // 角色行 + 时间
        RowLayout {
            spacing: Fluent.Enums.spacing.s
            Fluent.Label {
                text: root.isUser ? "用户" : ((root.message.role === "assistant" ? "助手" : root.role) || "")
                font.pixelSize: Fluent.Enums.typography.captionCompact
                font.bold: true
                customTextColor: Fluent.Enums.secondaryForeground
            }
            Fluent.Label {
                visible: root.message.ts !== undefined
                text: root.message.ts !== undefined
                      ? Qt.formatDateTime(new Date(root.message.ts), "yyyy-MM-dd HH:mm")
                      : ""
                font.pixelSize: Fluent.Enums.typography.captionCompact
                customTextColor: Fluent.Enums.tertiaryForeground
            }
        }

        Repeater {
            model: root.message.blocks !== undefined ? root.message.blocks : []

            delegate: ColumnLayout {
                id: blockDelegate
                required property int index
                required property var modelData
                readonly property var block: modelData
                spacing: Fluent.Enums.spacing.xs

                // 正文
                Fluent.Label {
                    visible: blockDelegate.block.type === "text"
                    Layout.fillWidth: true
                    wrapMode: Text.WordWrap
                    text: blockDelegate.block.type === "text" ? (blockDelegate.block.text || "") : ""
                    font.pixelSize: Fluent.Enums.typography.body
                }

                // 思考（简化：单行摘要样式）
                // card-exempt: small 圆角内嵌块，非卡片容器——四类内容块（思考/图片/
                // 工具调用/工具结果）共用同一 track 底色＋内嵌缩进形态，是气泡**内部**
                // 的分段装饰；换 Card 会引入 header/padding 层级与描边 ⇒ 观感变化，
                // 按红线 22 保留手拼。
                Rectangle {
                    visible: blockDelegate.block.type === "thinking"
                    Layout.fillWidth: true
                    implicitHeight: thinkCol.implicitHeight + Fluent.Enums.spacing.m
                    radius: Fluent.Enums.radius.small
                    color: Fluent.Enums.stateColor.track
                    ColumnLayout {
                        id: thinkCol
                        anchors.fill: parent
                        anchors.margins: Fluent.Enums.spacing.s
                        spacing: Fluent.Enums.spacing.xs
                        Fluent.Label {
                            text: "思考"
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.secondaryForeground
                        }
                        Fluent.Label {
                            Layout.fillWidth: true
                            wrapMode: Text.WordWrap
                            text: blockDelegate.block.type === "thinking" ? (blockDelegate.block.text || "") : ""
                            font.pixelSize: Fluent.Enums.typography.caption
                            elide: Text.ElideRight
                            maximumLineCount: 3
                        }
                    }
                }

                // 图片（V1.1）：ImageBlock.image 经 get_session_image 取回 base64 → data URL。
                // 上游 SessionImage.tsx:62 是「进视口才取 + Blob URL + 缓存」；QML 侧最小实现：
                // 首次可见即取一次并缓存到 _imageCache（键 = mediaType+size+alt/path），
                // local_file 型在 QML 里无路径可渲染来源差异，显示路径占位（对齐上游 PathChip 语义）。
                // card-exempt: small 圆角内嵌块，非卡片容器——四类内容块（思考/图片/
                // 工具调用/工具结果）共用同一 track 底色＋内嵌缩进形态，是气泡**内部**
                // 的分段装饰；换 Card 会引入 header/padding 层级与描边 ⇒ 观感变化，
                // 按红线 22 保留手拼。
                Rectangle {
                    id: imageBox
                    visible: blockDelegate.block.type === "image"
                    Layout.fillWidth: true
                    implicitHeight: imgCol.implicitHeight + Fluent.Enums.spacing.m
                    radius: Fluent.Enums.radius.small
                    color: Fluent.Enums.stateColor.track
                    property string dataUrl: ""
                    property string loadError: ""
                    readonly property var imageRef:
                        (blockDelegate.block.type === "image" && blockDelegate.block.image)
                            ? blockDelegate.block.image : null

                    ColumnLayout {
                        id: imgCol
                        anchors.fill: parent
                        anchors.margins: Fluent.Enums.spacing.s
                        spacing: Fluent.Enums.spacing.xs

                        Image {
                            visible: imageBox.dataUrl !== ""
                            Layout.alignment: Qt.AlignHCenter
                            source: imageBox.dataUrl
                            cache: false
                            fillMode: Image.PreserveAspectFit
                            sourceSize.width: 320
                        }

                        Fluent.Label {
                            visible: imageBox.dataUrl === ""
                            text: {
                                if (imageBox.loadError !== "") return "图片：" + imageBox.loadError;
                                var ref = imageBox.imageRef;
                                if (ref === null) return "";
                                if (ref.source && ref.source.kind === "local_file")
                                    return "图片文件：" + (ref.source.path || "");
                                return "图片（" + (ref.mediaType || "") + "）";
                            }
                            wrapMode: Text.WordWrap
                            Layout.fillWidth: true
                            elide: Text.ElideRight
                            maximumLineCount: 2
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.secondaryForeground
                        }
                    }

                    Connections {
                        target: imageBox.imageRef
                        function onMediaTypeChanged() { imageBox._load(); }
                    }

                    Component.onCompleted: imageBox._load()

                    function _load() {
                        var ref = imageBox.imageRef;
                        if (ref === null) return;
                        // 本地文件型不在 QML 里读盘（上游走 ImageSource 校验），只显示路径
                        if (ref.source && ref.source.kind === "local_file") return;
                        var key = (ref.mediaType || "") + "|" + (ref.size || 0) + "|"
                                  + ((ref.alt !== undefined) ? ref.alt : "");
                        var cached = ImageCache.get(key);
                        if (cached !== undefined) { imageBox.dataUrl = cached; return; }
                        Api.invoke("get_session_image", { providerId: root.sessionProviderId,
                                                           sourcePath: root.sessionSourcePath,
                                                           image: ref })
                            .then(function (payload) {
                                // 契约形状（docs/backend/INVENTORY.md B 类 §2）：
                                // get_session_image → { mediaType, base64 }。不再兜底别的键名。
                                if (payload === null || payload === undefined) return;
                                var b64 = payload.base64 !== undefined ? payload.base64 : "";
                                if (b64 === "") return;
                                var mime = payload.mediaType ? payload.mediaType
                                                             : (ref.mediaType || "");
                                var url = "data:" + mime + ";base64," + b64;
                                ImageCache.put(key, url);   // 同图只取一次（对齐上游 imageCache）
                                if (imageBox.imageRef === ref) imageBox.dataUrl = url;
                            })
                            .catch(function () { /* 取不到就保持占位文案 */ });
                    }
                }

                // 工具调用
                // card-exempt: small 圆角内嵌块，非卡片容器——四类内容块（思考/图片/
                // 工具调用/工具结果）共用同一 track 底色＋内嵌缩进形态，是气泡**内部**
                // 的分段装饰；换 Card 会引入 header/padding 层级与描边 ⇒ 观感变化，
                // 按红线 22 保留手拼。
                Rectangle {
                    visible: blockDelegate.block.type === "tool_call"
                    Layout.fillWidth: true
                    implicitHeight: toolCol.implicitHeight + Fluent.Enums.spacing.m
                    radius: Fluent.Enums.radius.small
                    color: Fluent.Enums.stateColor.track
                    ColumnLayout {
                        id: toolCol
                        anchors.fill: parent
                        anchors.margins: Fluent.Enums.spacing.s
                        spacing: Fluent.Enums.spacing.xs
                        Fluent.Label {
                            text: "工具：" + (blockDelegate.block.type === "tool_call" ? (blockDelegate.block.title || blockDelegate.block.rawName || "") : "")
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.secondaryForeground
                        }
                        Fluent.Label {
                            visible: blockDelegate.block.type === "tool_call" && (blockDelegate.block.inputPreview || "") !== ""
                            Layout.fillWidth: true
                            text: blockDelegate.block.type === "tool_call" ? (blockDelegate.block.inputPreview || "") : ""
                            font.pixelSize: Fluent.Enums.typography.caption
                            font.family: Fluent.Enums.fontMonospace
                            elide: Text.ElideRight
                        }
                    }
                }

                // 工具结果
                // card-exempt: small 圆角内嵌块，非卡片容器——四类内容块（思考/图片/
                // 工具调用/工具结果）共用同一 track 底色＋内嵌缩进形态，是气泡**内部**
                // 的分段装饰；换 Card 会引入 header/padding 层级与描边 ⇒ 观感变化，
                // 按红线 22 保留手拼。
                Rectangle {
                    visible: blockDelegate.block.type === "tool_result"
                    Layout.fillWidth: true
                    implicitHeight: resCol.implicitHeight + Fluent.Enums.spacing.m
                    radius: Fluent.Enums.radius.small
                    color: (blockDelegate.block.type === "tool_result" && blockDelegate.block.status === "error")
                           ? Fluent.Enums.stateColor.pressedStrong
                           : Fluent.Enums.stateColor.track
                    ColumnLayout {
                        id: resCol
                        anchors.fill: parent
                        anchors.margins: Fluent.Enums.spacing.s
                        spacing: Fluent.Enums.spacing.xs
                        Fluent.Label {
                            text: "结果：" + (blockDelegate.block.type === "tool_result" ? (blockDelegate.block.status || "") : "")
                                  + (blockDelegate.block.type === "tool_result" && blockDelegate.block.truncated ? "（截断 " + blockDelegate.block.lineCount + " 行）" : "")
                            font.pixelSize: Fluent.Enums.typography.captionCompact
                            customTextColor: Fluent.Enums.secondaryForeground
                        }
                        Fluent.Label {
                            visible: blockDelegate.block.type === "tool_result"
                            Layout.fillWidth: true
                            text: blockDelegate.block.type === "tool_result" ? (blockDelegate.block.preview || "") : ""
                            font.pixelSize: Fluent.Enums.typography.caption
                            font.family: Fluent.Enums.fontMonospace
                            elide: Text.ElideRight
                            maximumLineCount: 4
                        }
                    }
                }
            }
        }

        // 旧格式兜底：无 blocks 时显示 content 纯文本
        Fluent.Label {
            visible: root.message.blocks === undefined && (root.message.content || "") !== ""
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
            text: root.message.content || ""
            font.pixelSize: Fluent.Enums.typography.body
        }
    }
}