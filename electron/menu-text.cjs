// The words of the desktop app's own menus and dialogs, in the editor's languages
// (English, Simplified Chinese, Japanese). The page tells the main process which
// language it shows (see setUiLanguage in preload.cjs), and the menu is rebuilt.
// A missing text falls back to English. {name} placeholders are filled by fill().

const TEXT = {
  en: {
    file: 'File', newProject: 'New project', newFromTemplate: 'New from template…', openFile: 'Open file…',
    projects: 'Projects, templates & history…', saveNow: 'Save checkpoint now', saveVersion: 'Save version…',
    saveTemplate: 'Save project as template…', saveFile: 'Save to file…', download: 'Download video…', exit: 'Exit', close: 'Close',
    edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut', copy: 'Copy', paste: 'Paste', delete: 'Delete', selectAll: 'Select all',
    view: 'View', reload: 'Reload', forceReload: 'Force reload', devTools: 'Toggle developer tools', resetZoom: 'Actual size',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', fullscreen: 'Toggle full screen',
    window: 'Window', minimize: 'Minimize', zoom: 'Zoom',
    help: 'Help', connectAi: 'Connect to AI apps (MCP)…', guide: 'User guide', report: 'Report a problem', github: 'DrawFlow on GitHub',
    openTitle: 'Open a DrawFlow project', saveTitle: 'Save the project as a file', projectFiles: 'DrawFlow project',
    connectTitle: 'Connect to AI apps',
    fromSource: 'This works in the installed app.', fromSourceDetail: 'From source, follow mcp/README.md instead.',
    portable: 'AI apps need the installed version of DrawFlow.',
    portableDetail: 'The portable version runs from a temporary folder. Install DrawFlow with the Setup file, then choose this again.',
    and: ' and ', connectApps: 'Connect {names}', copySettings: 'Copy settings', cancel: 'Cancel',
    ask: 'Let your AI app make whiteboard videos with DrawFlow?', noApp: 'No AI app found on this computer.',
    askDetail: 'DrawFlow will be added to the settings of {names}. Nothing else in those settings changes, and a copy of each file is kept.\n\nFor any other app, use Copy settings and paste them into its MCP settings.',
    noAppDetail: 'Claude Desktop, Cursor and Windsurf are connected automatically once installed. For any other MCP app, use Copy settings and paste them into its MCP settings.',
    copied: 'Settings copied.', copiedDetail: "Paste them into your AI app's MCP settings, then restart the app.",
    couldNotRead: '{name}: could not read {file} ({error})',
    someFailed: 'Some apps could not be connected.', someFailedDetail: '{list}\n\nNothing was changed in those files. Fix the file, or use Copy settings.',
    connected: 'Connected.', connectedDetail: 'Restart {names}, then ask for a video, for example:\n\n"Make a 9:16 whiteboard video about how a seed becomes a tree."',
  },
  'zh-CN': {
    file: '文件', newProject: '新建项目', newFromTemplate: '从模板新建…', openFile: '打开文件…',
    projects: '项目、模板和历史…', saveNow: '立即保存检查点', saveVersion: '保存版本…',
    saveTemplate: '把项目另存为模板…', saveFile: '保存到文件…', download: '下载视频…', exit: '退出', close: '关闭',
    edit: '编辑', undo: '撤销', redo: '重做', cut: '剪切', copy: '复制', paste: '粘贴', delete: '删除', selectAll: '全选',
    view: '视图', reload: '重新加载', forceReload: '强制重新加载', devTools: '切换开发者工具', resetZoom: '实际大小',
    zoomIn: '放大', zoomOut: '缩小', fullscreen: '切换全屏',
    window: '窗口', minimize: '最小化', zoom: '缩放',
    help: '帮助', connectAi: '连接 AI 应用（MCP）…', guide: '用户指南', report: '报告问题', github: 'GitHub 上的 DrawFlow',
    openTitle: '打开 DrawFlow 项目', saveTitle: '把项目保存为文件', projectFiles: 'DrawFlow 项目',
    connectTitle: '连接 AI 应用',
    fromSource: '这个功能在安装版中可用。', fromSourceDetail: '从源代码运行时，请按 mcp/README.md 操作。',
    portable: 'AI 应用需要安装版的 DrawFlow。',
    portableDetail: '便携版从临时文件夹运行。请用安装程序安装 DrawFlow，然后再选择这一项。',
    and: ' 和 ', connectApps: '连接 {names}', copySettings: '复制设置', cancel: '取消',
    ask: '让你的 AI 应用用 DrawFlow 制作白板视频？', noApp: '这台电脑上没有找到 AI 应用。',
    askDetail: 'DrawFlow 将被添加到 {names} 的设置中。这些设置中的其他内容不会改变，并且每个文件都会保留一份副本。\n\n对于其他应用，请使用“复制设置”并粘贴到它的 MCP 设置中。',
    noAppDetail: '安装后会自动连接 Claude Desktop、Cursor 和 Windsurf。对于其他 MCP 应用，请使用“复制设置”并粘贴到它的 MCP 设置中。',
    copied: '设置已复制。', copiedDetail: '把它们粘贴到你的 AI 应用的 MCP 设置中，然后重启该应用。',
    couldNotRead: '{name}：无法读取 {file}（{error}）',
    someFailed: '有些应用无法连接。', someFailedDetail: '{list}\n\n这些文件没有任何改动。请修复文件，或使用“复制设置”。',
    connected: '已连接。', connectedDetail: '重启 {names}，然后请它做一个视频，例如：\n\n“做一个 9:16 的白板视频，讲种子如何长成大树。”',
  },
  ja: {
    file: 'ファイル', newProject: '新しいプロジェクト', newFromTemplate: 'テンプレートから新規作成…', openFile: 'ファイルを開く…',
    projects: 'プロジェクト・テンプレート・履歴…', saveNow: '今すぐチェックポイントを保存', saveVersion: 'バージョンを保存…',
    saveTemplate: 'プロジェクトをテンプレートとして保存…', saveFile: 'ファイルに保存…', download: '動画をダウンロード…', exit: '終了', close: '閉じる',
    edit: '編集', undo: '元に戻す', redo: 'やり直す', cut: '切り取り', copy: 'コピー', paste: '貼り付け', delete: '削除', selectAll: 'すべて選択',
    view: '表示', reload: '再読み込み', forceReload: '強制再読み込み', devTools: '開発者ツールの切り替え', resetZoom: '実際のサイズ',
    zoomIn: '拡大', zoomOut: '縮小', fullscreen: '全画面表示の切り替え',
    window: 'ウィンドウ', minimize: '最小化', zoom: 'ズーム',
    help: 'ヘルプ', connectAi: 'AI アプリに接続（MCP）…', guide: 'ユーザーガイド', report: '問題を報告', github: 'GitHub の DrawFlow',
    openTitle: 'DrawFlow プロジェクトを開く', saveTitle: 'プロジェクトをファイルとして保存', projectFiles: 'DrawFlow プロジェクト',
    connectTitle: 'AI アプリに接続',
    fromSource: 'これはインストール版で使えます。', fromSourceDetail: 'ソースから動かす場合は mcp/README.md に従ってください。',
    portable: 'AI アプリにはインストール版の DrawFlow が必要です。',
    portableDetail: 'ポータブル版は一時フォルダーから動きます。セットアップファイルで DrawFlow をインストールしてから、もう一度選んでください。',
    and: '、', connectApps: '{names} に接続', copySettings: '設定をコピー', cancel: 'キャンセル',
    ask: 'AI アプリで DrawFlow を使ってホワイトボード動画を作れるようにしますか？', noApp: 'このコンピューターに AI アプリが見つかりません。',
    askDetail: 'DrawFlow が {names} の設定に追加されます。設定のほかの部分は変わらず、各ファイルのコピーも残ります。\n\nほかのアプリでは「設定をコピー」を使い、その MCP 設定に貼り付けてください。',
    noAppDetail: 'Claude Desktop、Cursor、Windsurf はインストールすると自動で接続されます。ほかの MCP アプリでは「設定をコピー」を使い、その MCP 設定に貼り付けてください。',
    copied: '設定をコピーしました。', copiedDetail: 'AI アプリの MCP 設定に貼り付けて、アプリを再起動してください。',
    couldNotRead: '{name}：{file} を読み込めませんでした（{error}）',
    someFailed: '接続できなかったアプリがあります。', someFailedDetail: '{list}\n\nこれらのファイルは何も変更されていません。ファイルを直すか、「設定をコピー」を使ってください。',
    connected: '接続しました。', connectedDetail: '{names} を再起動してから、動画を頼んでみてください。例：\n\n「種が木になるまでの 9:16 のホワイトボード動画を作って」',
  },
};

/** The language to start in before the page says: the system's, if it is one of ours. */
function systemLanguage(locale) {
  const l = String(locale || '').toLowerCase();
  if (l.startsWith('zh')) return 'zh-CN';
  if (l.startsWith('ja')) return 'ja';
  return 'en';
}

/** The text for a key in a language, with {placeholders} filled in. */
function fill(lang, key, vars = {}) {
  const raw = (TEXT[lang] && TEXT[lang][key]) || TEXT.en[key] || key;
  return raw.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

module.exports = { TEXT, systemLanguage, fill };
