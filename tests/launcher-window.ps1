param([string]$Exe = ".\Turnlog.exe")
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WindowTest {
    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hwnd);

    // Locate the test launcher's registered notification icon, including when
    // Windows places it in the overflow area. Never move the user's mouse.
    [StructLayout(LayoutKind.Sequential)]
    struct IconKey { public int size; public IntPtr hwnd; public int id; public Guid guid; }
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left, top, right, bottom; }
    delegate bool Visitor(IntPtr hwnd, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint tid, Visitor visit, IntPtr param);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("shell32.dll")] static extern int Shell_NotifyIconGetRect(ref IconKey key, out Rect rect);
    public static IntPtr TrayOwner(IntPtr form) {
        uint pid;
        var owner = IntPtr.Zero;
        EnumThreadWindows(GetWindowThreadProcessId(form, out pid), delegate(IntPtr hwnd, IntPtr param) {
            var key = new IconKey { size = Marshal.SizeOf(typeof(IconKey)), hwnd = hwnd, id = 1 };
            Rect rect;
            if (Shell_NotifyIconGetRect(ref key, out rect) < 0) return true;
            owner = hwnd;
            return false;
        }, IntPtr.Zero);
        return owner;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string type, string title);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr menu);
    [DllImport("user32.dll")] static extern uint GetMenuItemID(IntPtr menu, int item);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern int GetMenuString(IntPtr menu, int item, System.Text.StringBuilder name, int size, int flags);
    public static bool SelectExit(uint processId, IntPtr owner) {
        IntPtr popup = IntPtr.Zero;
        while ((popup = FindWindowEx(IntPtr.Zero, popup, "#32768", null)) != IntPtr.Zero) {
            uint pid;
            GetWindowThreadProcessId(popup, out pid);
            if (pid != processId) continue;
            var menu = SendMessage(popup, 0x1e1, IntPtr.Zero, IntPtr.Zero); // MN_GETHMENU
            var text = new System.Text.StringBuilder(64);
            for (int i = 0; i < GetMenuItemCount(menu); i++) {
                GetMenuString(menu, i, text, text.Capacity, 0x400);
                if (text.ToString() != "退出 Turnlog") continue;
                // Dismiss the popup, then dispatch its actual WM_COMMAND to
                // the icon owner instead of sending keystrokes to the desktop.
                uint command = GetMenuItemID(menu, i);
                return PostMessage(owner, 0x1f, IntPtr.Zero, IntPtr.Zero)
                    && PostMessage(owner, 0x111, (IntPtr)command, IntPtr.Zero);
            }
        }
        return false;
    }
}
'@
$binary = (Resolve-Path -LiteralPath $Exe).Path
# Don't signal a running tray-only version of the launcher on this desktop.
$types = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($binary)).GetTypes()
if (-not ($types | Where-Object { $_.IsSubclassOf([Windows.Forms.Form]) })) {
    throw "Turnlog.exe 缺少主窗口"
}

function Wait-For([string]$label, [scriptblock]$condition) {
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        if (& $condition) { return }
        Start-Sleep -Milliseconds 70
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "等待超时：$label"
}

function Control([string]$name) {
    $root = [Windows.Automation.AutomationElement]::FromHandle($script:ui.MainWindowHandle)
    $match = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::NameProperty, $name)
    return $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $match)
}

function Click-Button([string]$name) {
    $button = Control $name
    if (!$button -or !$button.Current.IsEnabled) { throw "按钮不可用：$name" }
    # On some desktops the .NET UIA client reports WinForms buttons as panes
    # without InvokePattern. Send BM_CLICK to the exact native button instead.
    $native = $button.Current
    if ($native.ProcessId -ne $script:ui.Id -or $native.ClassName -notlike "WindowsForms*.BUTTON.*" -or
        ![WindowTest]::PostMessage($native.NativeWindowHandle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)) {
        throw "无法点击按钮：$name"
    }
}

function Start-Window {
    $script:ui = Start-Process $copy -ArgumentList "--no-browser" -PassThru
    Wait-For "显示主窗口" {
        $script:ui.Refresh()
        $script:ui.MainWindowHandle -ne 0 -and $script:ui.MainWindowTitle -like "Turnlog*"
    }
    $script:form = $script:ui.MainWindowHandle
}

function Hide-ToTray([switch]$DirectClose) {
    # The caption button sends WM_SYSCOMMAND/SC_CLOSE. CloseMainWindow sends
    # a direct WM_CLOSE, which WinForms reports as TaskManagerClosing.
    $sent = if ($DirectClose) { $script:ui.CloseMainWindow() }
            else { [WindowTest]::PostMessage($script:form, 0x112, [IntPtr]0xF060, [IntPtr]::Zero) }
    if (!$sent) { throw "无法点击主窗口的关闭按钮" }
    Wait-For "主窗口隐藏到托盘" { ![WindowTest]::IsWindowVisible($script:form) }
    if ($script:ui.HasExited -or ![WindowTest]::IsWindow($script:form)) { throw "点击 × 销毁了窗口或退出了进程" }
    $script:tray = [WindowTest]::TrayOwner($script:form)
    if ($script:tray -eq [IntPtr]::Zero) { throw "关窗后未保留托盘图标" }
    if ($script:owned) {
        if ($script:children | Where-Object { $_.HasExited }) { throw "关窗后服务进程已退出" }
        $client = [Net.Sockets.TcpClient]::new()
        try { $client.Connect("127.0.0.1", $script:owned.port) } finally { $client.Dispose() }
    }
}

function Restore-FromTray {
    # .NET Framework NotifyIcon callback with WM_LBUTTONDBLCLK.
    if (![WindowTest]::PostMessage($script:tray, 0x800, [IntPtr]1, [IntPtr]0x203)) { throw "无法双击托盘图标" }
    Wait-For "托盘恢复原窗口" { [WindowTest]::IsWindowVisible($script:form) }
    $script:ui.Refresh()
    if ($script:ui.MainWindowHandle -ne $script:form) { throw "未复用原窗口" }
}

function Exit-FromTray {
    # WM_RBUTTONUP opens the real context menu while the form is hidden.
    if (![WindowTest]::PostMessage($script:tray, 0x800, [IntPtr]1, [IntPtr]0x205)) { throw "无法右击托盘图标" }
    Wait-For "选择退出 Turnlog" { [WindowTest]::SelectExit($script:ui.Id, $script:tray) }
    if (!$script:ui.WaitForExit(6000) -or $script:ui.ExitCode -ne 0) { throw "托盘退出未关闭启动器" }
}

function Check-Running {
    Wait-For "服务就绪" { (Control "服务运行中") -and (Control "打开面板").Current.IsEnabled -and (Control "停止服务") }
    $root = [Windows.Automation.AutomationElement]::FromHandle($script:ui.MainWindowHandle)
    $address = $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
        Where-Object { $_.Current.ClassName -like "WindowsForms*.EDIT.*" }
    $url = "http://127.0.0.1:3178/"
    if (!$address -or $address.Current.IsOffscreen -or ($address.Current.Name -ne $url -and
        $address.GetCurrentPropertyValue([Windows.Automation.ValuePattern]::ValueProperty) -ne $url)) {
        throw "未显示服务地址"
    }
    $script:owned = Get-Content -Raw -LiteralPath $record | ConvertFrom-Json
    $script:children = @(Get-Process -Id $script:owned.ids)
    if ($script:children.Count -ne 2) { throw "未找到两级测试进程" }
}

function Check-Stopped {
    Wait-For "回收服务及子进程" { !(Get-Process -Id $script:owned.ids -ErrorAction SilentlyContinue) }
    $probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $script:owned.port)
    try { $probe.Start() } finally { $probe.Stop() }
    $script:owned = $null
    $script:children = @()
}

$dir = Join-Path ([IO.Path]::GetTempPath()) ("Turnlog GUI " + [guid]::NewGuid())
$copy = Join-Path $dir "Turnlog.exe"
$record = Join-Path $dir "owned.json"
try {
    New-Item -ItemType Directory -Path (Join-Path $dir "launcher") | Out-Null
    Copy-Item -LiteralPath $binary -Destination $copy
    # Isolate the GUI from real data, port 3178 and the default browser.
    # The grandchild intentionally outlives stdin, as a build worker could.
    @'
const fs = require("node:fs");
const {spawn} = require("node:child_process");
process.stdin.once("data", () => {
  if (fs.existsSync("conflict")) process.exit(5);
  if (process.argv.includes("--self-test")) {
    console.log("TURNLOG_READY http://127.0.0.1:30000/");
    return;
  }
  const child = spawn(process.execPath, ["-e", "setInterval(()=>{},10000)"], {stdio:"ignore",windowsHide:true});
  const server = require("node:net").createServer();
  server.listen(0, "127.0.0.1", () => {
    fs.writeFileSync("owned.json", JSON.stringify({ids:[process.pid,child.pid],port:server.address().port}));
    if (fs.existsSync("building")) {
      console.log("TURNLOG_BUILDING");
      const wait = setInterval(() => {
        if (fs.existsSync("building")) return;
        clearInterval(wait);
        console.log("TURNLOG_STARTING");
      }, 50);
    } else console.log("TURNLOG_READY http://127.0.0.1:3178/");
  });
});
process.stdin.once("end", () => {
  if (process.argv.includes("--self-test")) process.exit(1);
  fs.writeFileSync("closed", String(process.pid));
  process.exit(0);
});
'@ | Set-Content -Encoding ASCII -LiteralPath (Join-Path $dir "launcher\service.cjs")

    Start-Window
    Check-Running
    $window = [Windows.Automation.AutomationElement]::FromHandle($ui.MainWindowHandle)
    $pattern = $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern)
    $pattern.SetWindowVisualState([Windows.Automation.WindowVisualState]::Minimized)
    Wait-For "最小化" { $pattern.Current.WindowVisualState -eq "Minimized" }
    $second = Start-Process $copy -ArgumentList "--no-browser" -PassThru
    if (!$second.WaitForExit(3000) -or $second.ExitCode -ne 0) { throw "重复启动未复用实例" }
    Wait-For "恢复原窗口" { $pattern.Current.WindowVisualState -eq "Normal" }
    Hide-ToTray
    Restore-FromTray
    Hide-ToTray -DirectClose
    $second = Start-Process $copy -ArgumentList "--no-browser" -PassThru
    if (!$second.WaitForExit(3000) -or $second.ExitCode -ne 0) { throw "隐藏后重复启动未复用实例" }
    Wait-For "重复启动恢复隐藏的窗口" { [WindowTest]::IsWindowVisible($form) }
    if ((Get-Content -Raw $record | ConvertFrom-Json).ids[0] -ne $owned.ids[0]) { throw "服务被重复启动" }
    Click-Button "停止服务"
    $stopping = $owned.ids[0]
    Check-Stopped
    if ((Get-Content (Join-Path $dir "closed")) -ne $stopping) { throw "未通知服务正常退出" }
    Wait-For "停止后可重新启动" { (Control "启动服务") -and !(Control "打开面板").Current.IsEnabled }
    Hide-ToTray
    Restore-FromTray
    if (!(Control "服务已停止")) { throw "隐藏窗口后改变了服务状态" }

    $conflict = Join-Path $dir "conflict"
    New-Item -ItemType File -Path $conflict | Out-Null
    Click-Button "启动服务"
    Wait-For "端口冲突时允许重试" { (Control "启动失败") -and !(Control "打开面板").Current.IsEnabled }
    Remove-Item -LiteralPath $conflict
    Click-Button "启动服务"
    Check-Running
    $service = $children | Where-Object { $_.Id -eq $owned.ids[0] }
    $service.Kill()
    Wait-For "服务异常退出后可重启" {
        (Control "服务意外退出") -and (Control "启动服务") -and !(Control "打开面板").Current.IsEnabled
    }
    Check-Stopped
    Click-Button "启动服务"
    Check-Running
    $stopping = $owned.ids[0]
    Hide-ToTray
    Exit-FromTray
    Check-Stopped
    if ((Get-Content (Join-Path $dir "closed")) -ne $stopping) { throw "托盘退出未通知服务关闭" }
    Write-Output "PASS: minimize, hide, tray/EXE restore, stop, conflict, recovery and graceful tray exit"

    Start-Window
    Check-Running
    Hide-ToTray
    $ui.Kill()
    if (!$ui.WaitForExit(5000)) { throw "测试窗口未退出" }
    Check-Stopped
    Write-Output "PASS: forced GUI exit releases the process tree and port"

    Remove-Item -LiteralPath $record
    $building = Join-Path $dir "building"
    New-Item -ItemType File -Path $building | Out-Null
    Start-Window
    Wait-For "显示正在构建" { (Control "正在构建") -and (Test-Path $record) }
    $owned = Get-Content -Raw $record | ConvertFrom-Json
    $children = @(Get-Process -Id $owned.ids)
    if ((Control "打开面板").Current.IsEnabled) { throw "尚未就绪时不应打开浏览器" }
    Hide-ToTray
    Remove-Item -LiteralPath $building
    Restore-FromTray
    Wait-For "构建完成后恢复正在启动" { (Control "正在启动") -and !(Control "打开面板").Current.IsEnabled }
    Hide-ToTray
    Exit-FromTray
    Check-Stopped
    Write-Output "PASS: hiding during startup preserves workers until tray exit"

    $ui = Start-Process $copy -ArgumentList "--self-test" -PassThru
    if (!$ui.WaitForExit(7000) -or $ui.ExitCode -ne 1) { throw "自检应报告服务关闭失败" }
    Write-Output "PASS: self-test detects an unsuccessful service shutdown"
} finally {
    foreach ($process in @($second, $ui)) {
        if ($process -and !$process.HasExited) { $process.Kill(); $process.WaitForExit() }
    }
    foreach ($child in $children) {
        # Job teardown can still be finishing after the UI process exits.
        if (!$child.WaitForExit(3000) -and $child.ProcessName -eq "node") { $child.Kill() }
    }
    Remove-Item -LiteralPath $dir -Recurse -Force
}
