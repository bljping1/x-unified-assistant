"""把插件里的发帖写法、计数函数和「我的风格」同步到网页版（改了插件后运行一次）。"""
from pathlib import Path
root = Path(__file__).resolve().parent
ext = root.parent / 'extension' / 'suite'
studio = (ext / 'studio.js').read_text(encoding='utf-8')
head = studio.split('export function mountStudio')[0]
(root / 'src' / 'studio-shared.js').write_text('// 由 web/sync-shared.py 从 extension/suite/studio.js 生成，勿手改。\n' + head, encoding='utf-8')
(root / 'src' / 'style-default.js').write_text('// 由 web/sync-shared.py 从 extension/suite/reply-style-default.js 生成，勿手改。\n' + (ext / 'reply-style-default.js').read_text(encoding='utf-8'), encoding='utf-8')
print('synced')
