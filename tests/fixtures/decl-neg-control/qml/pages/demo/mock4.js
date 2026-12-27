.pragma library

// E) 正样本：声明写在函数体末尾，同函数的读取在前——与 providers 的 _unreadable 同形
function installHandlers(Api) {
    Api.registerMock("demo", function () {
        if (_innerFixture !== "") throw new Error(_innerFixture);
        return true;
    });
    var _innerFixture = "";
}
