# 第三方翻译组件

- Bergamot Translator 0.4.9，按 MPL 2.0 分发。运行文件来自 [npm 发布包](https://www.npmjs.com/package/@browsermt/bergamot-translator/v/0.4.9)，对应[源代码](https://github.com/browsermt/bergamot-translator/tree/8cc5d0495479c9ec56eafafd6bcd7fb5b929ca98)和[许可证](vendor/bergamot/LICENSE.txt)。
- Firefox Translations 简体中文到英语模型 2.1，按 MPL 2.0 分发。[模型项目和源码](https://github.com/mozilla/firefox-translations-models/tree/e7957fc407441a5e3e35bbcbf9d60d9b35764618)提供模型训练与发布说明。[许可证](models/LICENSE.txt)随包提供。
- OpenCC-JS 1.4.2 用于繁体转简体。[发布包](https://www.npmjs.com/package/opencc-js/v/1.4.2)、[源代码](https://github.com/nk2028/opencc-js)、[MIT 许可证](vendor/OPENCC-LICENSE.txt)和[字典来源及 Apache 2.0 许可证](vendor/OPENCC-THIRD-PARTY.md)。

模型文件与 Mozilla Remote Settings 发布的文件一致。可以用 SHA-256 核验。

| 文件 | 官方文件 | SHA-256 |
| --- | --- | --- |
| `models/model.bin` | [模型权重](https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/715efbde-c974-4696-981a-83c0c5f82ad5.bin) | `5cd149601802fc8a18124a1c1306144dbbedc058630c4ddb2d53aa76fa9c7c06` |
| `models/lex.bin` | [候选词表](https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/ae5f53d2-59ec-4a94-944d-999e50d6a65c.bin) | `8524dd4c93ffd7f0ae7be32f77a7c14fea7cdbbebe34ea6ad0ec368d5ddd8b13` |
| `models/vocab.spm` | [分词词表](https://firefox-settings-attachments.cdn.mozilla.net/main-workspace/translations-models/17ff5d42-6d4c-42f8-ad3c-b8042b5bafa7.spm) | `dff594318ab7d8b7b60b844ab98ebe6b932ae8045fab15235404c787715965b3` |
