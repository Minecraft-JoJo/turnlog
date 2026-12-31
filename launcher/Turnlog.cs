using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal sealed class Turnlog : Form
{
    private static readonly Color Ink = Color.FromArgb(240, 243, 252);
    private static readonly Color Muted = Color.FromArgb(168, 181, 203);
    private static readonly Color Green = Color.FromArgb(102, 221, 182);
    private static readonly Color Alert = Color.FromArgb(255, 196, 119);
    private readonly Label status = new Label();
    private readonly Label hint = new Label();
    private readonly Button open = new Button();
    private readonly Button toggle = new Button();
    private readonly MenuItem trayOpen;
    private readonly EventWaitHandle reopen;
    private readonly bool test, autoOpen;
    private readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 150 };
    private readonly NotifyIcon tray = new NotifyIcon();
    private ServiceProcess service;
    private ServicePhase displayedPhase;
    private DateTime deadline;
    private bool passed;

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [STAThread]
    private static int Main(string[] args)
    {
        bool test = Array.IndexOf(args, "--self-test") >= 0;
        try
        {
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool first;
            string name = @"Local\Turnlog-Window-" + AppDomain.CurrentDomain.BaseDirectory.Replace('\\', '|');
            using (var reopen = new EventWaitHandle(false, EventResetMode.AutoReset, test ? null : name, out first))
            {
                if (!first && !test) { reopen.Set(); return 0; }
                using (var form = new Turnlog(reopen, test, Array.IndexOf(args, "--no-browser") < 0))
                {
                    Application.Run(form);
                    return test && !form.passed ? 1 : 0;
                }
            }
        }
        catch (Exception error)
        {
            if (!test) MessageBox.Show(error.Message, "Turnlog", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private Turnlog(EventWaitHandle reopen, bool test, bool autoOpen)
    {
        this.reopen = reopen;
        this.test = test;
        this.autoOpen = autoOpen;
        SuspendLayout();
        Text = "Turnlog · 本机服务";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(452, 236);
        BackColor = Color.FromArgb(25, 31, 43);
        ForeColor = Ink;
        Font = new Font("Microsoft YaHei UI", 10);
        if (test) { ShowInTaskbar = false; Opacity = 0; }

        Controls.Add(new PictureBox { Image = Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom,
            Bounds = new Rectangle(24, 22, 36, 36) });
        Controls.Add(new Label { Text = "Turnlog", Font = new Font("Segoe UI", 18, FontStyle.Bold),
            Bounds = new Rectangle(68, 17, 154, 42), TextAlign = ContentAlignment.MiddleLeft });
        status.SetBounds(222, 20, 206, 38);
        status.TextAlign = ContentAlignment.MiddleRight;
        status.Font = new Font(Font, FontStyle.Bold);
        Controls.Add(status);

        var bar = new Panel { BackColor = Color.FromArgb(16, 20, 30), Bounds = new Rectangle(24, 76, 404, 46) };
        bar.Controls.Add(new Label { Text = "本机地址", ForeColor = Muted, Bounds = new Rectangle(12, 0, 78, 46),
            TextAlign = ContentAlignment.MiddleLeft });
        bar.Controls.Add(new TextBox { Text = ServiceProcess.Address, AccessibleName = "本机地址",
            BackColor = bar.BackColor, ForeColor = Ink, BorderStyle = BorderStyle.None, ReadOnly = true,
            Font = new Font("Consolas", 12), Bounds = new Rectangle(98, 13, 292, 24) });
        bar.TabIndex = 2;
        Controls.Add(bar);
        hint.SetBounds(22, 125, 410, 48);
        hint.TextAlign = ContentAlignment.MiddleLeft;
        hint.Font = new Font("Microsoft YaHei UI", 9.5f);
        hint.ForeColor = Muted;
        Controls.Add(hint);

        StyleButton(open, "打开面板", 24, 238, Color.FromArgb(52, 95, 255), 0);
        StyleButton(toggle, "停止服务", 274, 154, Color.FromArgb(49, 60, 80), 1);
        open.Click += delegate { OpenPanel(); };
        toggle.Click += delegate {
            if (service == null) StartService();
            else StopService("服务已停止", "点击「启动服务」可重新打开本机面板。", Muted);
        };

        tray.Icon = Icon;
        tray.ContextMenu = new ContextMenu();
        tray.ContextMenu.MenuItems.Add("显示启动器", delegate { RestoreWindow(); });
        trayOpen = tray.ContextMenu.MenuItems.Add("打开面板", delegate { OpenPanel(); });
        tray.ContextMenu.MenuItems.Add("退出 Turnlog", delegate { Application.Exit(); });
        tray.DoubleClick += delegate { RestoreWindow(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e) {
            // WinForms reports a direct WM_CLOSE as TaskManagerClosing. Keep
            // both window-close paths separate from Application.Exit and shutdown.
            if (!tray.Visible || (e.CloseReason != CloseReason.UserClosing &&
                e.CloseReason != CloseReason.TaskManagerClosing)) return;
            e.Cancel = true;
            Hide();
        };
        timer.Tick += delegate { UpdateService(); };
        Shown += delegate {
            tray.Visible = !test;
            timer.Start();
            StartService();
        };
        ResumeLayout(false);
    }

    private void StyleButton(Button button, string text, int x, int width, Color color, int index)
    {
        button.Text = text;
        button.SetBounds(x, 170, width, 42);
        button.TabIndex = index;
        button.FlatStyle = FlatStyle.Flat;
        button.FlatAppearance.BorderSize = 0;
        button.BackColor = color;
        button.ForeColor = Color.White;
        button.Cursor = Cursors.Hand;
        Controls.Add(button);
    }

    private void RestoreWindow()
    {
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    private void OpenPanel()
    {
        if (test || service == null || service.Phase != ServicePhase.Ready || service.HasExited) return;
        try { Process.Start(new ProcessStartInfo(ServiceProcess.Address) { UseShellExecute = true }); }
        catch { hint.Text = "无法打开默认浏览器，请复制上方地址手动访问。"; }
    }

    private void Display(string state, string message, Color color, bool canOpen)
    {
        status.Text = state;
        status.ForeColor = color;
        tray.Text = "Turnlog · " + state;
        hint.Text = message;
        toggle.Text = service == null ? "启动服务" : "停止服务";
        open.Enabled = trayOpen.Enabled = canOpen;
        open.BackColor = canOpen ? Color.FromArgb(52, 95, 255) : Color.FromArgb(38, 47, 64);
    }

    private void StartService()
    {
        try
        {
            service = new ServiceProcess(test);
            deadline = DateTime.UtcNow.AddMinutes(3);
            ShowPhase(ServicePhase.Starting);
        }
        catch (Exception error) { StopService("启动失败", error.Message, Alert); }
    }

    private void StopService(string state, string message, Color color)
    {
        if (service != null) service.Dispose();
        service = null;
        Display(state, message, color, false);
        if (test) Close();
    }

    private void UpdateService()
    {
        if (reopen.WaitOne(0)) RestoreWindow();
        if (service == null) return;
        ServicePhase phase = service.Phase;
        if (service.HasExited) {
            StopService(displayedPhase == ServicePhase.Ready ? "服务意外退出" : "启动失败", service.Failure(), Alert);
        } else if (phase != ServicePhase.Ready && DateTime.UtcNow > deadline) {
            StopService("启动超时", "请在项目目录运行 npm run build 后重试。", Alert);
        } else if (phase != displayedPhase) {
            ShowPhase(phase);
        }
    }

    private void ShowPhase(ServicePhase phase)
    {
        displayedPhase = phase;
        if (phase == ServicePhase.Ready) {
            Display("服务运行中", "点 × 后服务继续运行。右键托盘图标可退出 Turnlog。", Green, true);
            if (test) {
                service.Dispose();
                passed = service.StoppedCleanly;
                Close();
            } else if (autoOpen) OpenPanel();
        } else if (phase == ServicePhase.Building) {
            Display("正在构建", "正在准备首次启动所需的文件，请稍候。", Muted, false);
        } else {
            Display("正在启动", "服务准备就绪后即可打开面板。", Muted, false);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) {
            timer.Dispose();
            tray.Dispose();
            if (service != null) service.Dispose();
        }
        base.Dispose(disposing);
    }
}
