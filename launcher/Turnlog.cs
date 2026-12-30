using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading;
using System.Windows.Forms;

internal static class Turnlog
{
    private const string Address = "http://127.0.0.1:3178/";
    private static volatile bool ready;

    [STAThread]
    private static int Main(string[] args)
    {
        bool test = args.Length == 1 && args[0] == "--self-test";
        try
        {
            bool first;
            using (var reopen = new EventWaitHandle(false, EventResetMode.AutoReset,
                test ? null : @"Local\Turnlog-3178-Open", out first))
            {
                if (!first && !test) { reopen.Set(); return 0; }
                return Run(reopen, test);
            }
        }
        catch (Exception error)
        {
            if (!test) MessageBox.Show(error.Message, "Turnlog", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string FindNode()
    {
        foreach (string dir in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            string folder = dir.Trim().Trim('"');
            if (!Path.IsPathRooted(folder)) continue;
            string file = Path.Combine(folder, "node.exe");
            if (File.Exists(file)) return file;
        }
        throw new Exception("未找到 Node.js。请安装 Node.js 24 LTS 并将它加入 PATH。");
    }

    private static string Failure(int code)
    {
        switch (code)
        {
            case 2: return "Node.js 版本不受支持，请安装 Node.js 24 LTS。";
            case 3: return "缺少项目依赖，请在 Turnlog 目录运行 npm ci 后重试。";
            case 4: return "首次构建失败，请在 Turnlog 目录运行 npm run build 查看原因。";
            case 5: return "本机端口 3178 已被占用。请释放该端口后重新打开 Turnlog。";
            default: return "面板启动失败或意外退出。请在 Turnlog 目录运行 npm run build 后重试。";
        }
    }

    private static int Run(EventWaitHandle reopen, bool test)
    {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        if (!File.Exists(Path.Combine(root, @"launcher\service.cjs")))
            throw new Exception("请将 Turnlog.exe 保留在完整的 Turnlog 项目目录中。");

        var info = new ProcessStartInfo(FindNode(), @"launcher\service.cjs" + (test ? " --self-test" : "")) {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true
        };
        using (var node = new Process { StartInfo = info })
        using (var icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath))
        using (var menu = new ContextMenu())
        using (var tray = new NotifyIcon { Icon = icon, Text = "Turnlog 正在启动…", ContextMenu = menu })
        using (var timer = new System.Windows.Forms.Timer { Interval = 200 })
        {
            node.OutputDataReceived += delegate(object sender, DataReceivedEventArgs line) {
                if (test && line.Data != null && line.Data.StartsWith("TURNLOG_READY http://127.0.0.1:"))
                    ready = true;
                if (line.Data == "TURNLOG_READY " + Address) ready = true;
            };
            node.Start();
            try
            {
                node.BeginOutputReadLine();
                EventHandler open = delegate {
                    if (!ready || node.HasExited || test) return;
                    try { Process.Start(new ProcessStartInfo(Address) { UseShellExecute = true }); }
                    catch { MessageBox.Show("无法打开默认浏览器，请手动访问 " + Address, "Turnlog"); }
                };
                var show = menu.MenuItems.Add("打开面板", open);
                show.Enabled = false;
                menu.MenuItems.Add("退出 Turnlog", delegate { Application.ExitThread(); });
                tray.DoubleClick += open;
                tray.Visible = !test;
                var deadline = DateTime.UtcNow.AddMinutes(3);
                timer.Tick += delegate {
                    if (node.HasExited || (!ready && DateTime.UtcNow > deadline)) {
                        Application.ExitThread();
                        return;
                    }
                    if (!ready) return;
                    if (test) { Application.ExitThread(); return; }
                    bool requested = reopen.WaitOne(0);
                    if (!show.Enabled || requested) {
                        show.Enabled = true;
                        tray.Text = "Turnlog · 双击打开面板";
                        open(null, EventArgs.Empty);
                    }
                };
                timer.Start();
                Application.Run();
                if (node.HasExited) throw new Exception(Failure(node.ExitCode));
                if (!ready && DateTime.UtcNow > deadline) throw new Exception("启动超时，请检查 npm run build。");
            }
            finally
            {
                tray.Visible = false;
                if (!node.HasExited) {
                    node.StandardInput.Close();
                    if (!node.WaitForExit(5000)) { node.Kill(); node.WaitForExit(); }
                }
            }
            return test && (!ready || node.ExitCode != 0) ? 1 : 0;
        }
    }
}
