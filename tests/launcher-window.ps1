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
    if ((Get-Content -Raw $record | ConvertFrom-Json).ids[0] -ne $owned.ids[0]) { throw "服务被重复启动" }
    Click-Button "停止服务"
    $stopping = $owned.ids[0]
    Check-Stopped
    if ((Get-Content (Join-Path $dir "closed")) -ne $stopping) { throw "未通知服务正常退出" }
    Wait-For "停止后可重新启动" { (Control "启动服务") -and !(Control "打开面板").Current.IsEnabled }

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
    if (!$ui.CloseMainWindow() -or !$ui.WaitForExit(6000)) { throw "主窗口无法关闭" }
    Check-Stopped
    if ((Get-Content (Join-Path $dir "closed")) -ne $stopping) { throw "正常关窗未通知服务退出" }
    Write-Output "PASS: window, minimize, single instance, stop, conflict, crash recovery and graceful close"

    Start-Window
    Check-Running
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
    Remove-Item -LiteralPath $building
    Wait-For "构建完成后恢复正在启动" { (Control "正在启动") -and !(Control "打开面板").Current.IsEnabled }
    if (!$ui.CloseMainWindow() -or !$ui.WaitForExit(6000)) { throw "启动中无法关闭窗口" }
    Check-Stopped
    Write-Output "PASS: closing before readiness releases the process tree and port"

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
